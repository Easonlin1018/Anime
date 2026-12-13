"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");
const V = require("../../releases/series-storage-integration-36/v11-core.js");

const account = {id:"00000000-0000-4000-8000-000000000001"};
const otherAccount = {id:"00000000-0000-4000-8000-000000000002"};
const project = "https://sync-test.example";
const bindingKey = "sync:local-library-v1";
const seed = [
    V.migrateAnime({id:"a",title:"同步收藏甲",category:"watching",watched:7,currentEpisode:7,totalEpisodes:12},"2026-12-01T03:00:00.000Z"),
    V.migrateAnime({id:"b",title:"同步收藏乙",category:"backlog",watched:0,currentEpisode:0,totalEpisodes:12},"2026-12-01T03:00:00.000Z")
];

async function openDevice(browser, server, startWith = seed, {identity = account, alternate = null} = {}) {
    let activeAccount = identity;
    const context = await browser.newContext();
    await context.route(url => url.hostname !== "127.0.0.1",route => route.abort());
    const page = await context.newPage();
    await page.exposeFunction("testCloud", async ({op,request}) => {
        if (op === "session") return {data:{session:activeAccount ? {user:activeAccount} : null},error:null};
        if (op === "user") return {data:{user:activeAccount},error:null};
        if (op === "logout") {
            activeAccount = null;
            return {error:null};
        }
        expect(activeAccount).not.toBeNull();
        const cloud = activeAccount.id === identity.id ? server : alternate;
        expect(cloud).not.toBeNull();
        if (op === "read") {
            expect(request).toBe(activeAccount.id);
            cloud.reads++;
            return {data:cloud.record,error:null};
        }
        if (op !== "write") throw Error("Unexpected operation");
        expect(request.expected_user_id).toBe(activeAccount.id);
        if (request.expected_revision !== (cloud.record?.revision ?? 0)) {
            return {data:{status:"conflict",revision:cloud.record?.revision ?? 0},error:null};
        }
        cloud.writes++;
        cloud.record = {revision:request.expected_revision + 1,payload:request.incoming_payload};
        if (cloud.loseReply) {
            cloud.loseReply = false;
            return {data:null,error:{message:"Reply lost after save"}};
        }
        return {data:{status:"saved",revision:cloud.record.revision},error:null};
    });
    await page.addInitScript(({seed,key,project,bindingKey}) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key,JSON.stringify(seed));
        window.ANIME_SYNC_CONFIG = {supabaseUrl:project,anonKey:"test-key"};
        const send = (op,request) => window.testCloud({op,request});
        window.supabase = {createClient:url => ({
            auth:{getUser:() => send("user"), getSession:() => send("session"), signOut:() => send("logout")},
            from:() => ({select:() => ({eq:(_column,id) => ({abortSignal:() => ({maybeSingle:() => send("read",id)})})})}),
            rpc:(_name,request) => ({abortSignal:async () => {
                const binding = await window.animeStorageVault.get(bindingKey);
                if (binding?.origin !== new URL(url).origin || binding?.userId !== request.expected_user_id) {
                    throw Error("Cloud write preceded library binding");
                }
                return send("write",request);
            }})
        })};
    },{seed:startWith,key:V.STORAGE_KEY,project,bindingKey});
    page.on("dialog",dialog => {
        if (dialog.type() !== "prompt") {
            (server.confirmations ||= []).push(dialog.message());
            return server.cancelConfirmation ? dialog.dismiss() : dialog.accept();
        }
        (server.prompts ||= []).push(dialog.message());
        return server.choice ? dialog.accept(server.choice) : dialog.dismiss();
    });
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.locator(".app-nav-secondary summary").click();
    await page.getByRole("button",{name:"設定／同步"}).click();
    await page.locator("#v11-sync-controls summary").click();
    return {context,page,signInAs:user => { activeAccount = user; }};
}

async function synchronize(page, message = /同步完成/) {
    await page.getByRole("button",{name:"立即同步"}).click();
    await expect(page.locator("#v11-sync-status")).toHaveText(message);
}

async function edit(page, change) {
    await page.evaluate(operation => window.withAnimeStorageWrite(() => {
        const key = "anime_list_v8_8";
        const records = JSON.parse(localStorage.getItem(key));
        const index = records.findIndex(row => row.id === operation.id);
        if (typeof operation.progress === "number") {
            records[index] = window.AnimeTrackerV11.correctAnimeDetailProgress(records[index],{currentEpisode:operation.progress},operation.at).anime;
        } else {
            records[index] = {...records[index],note:operation.note,notes:operation.note,updatedAt:operation.at};
        }
        localStorage.setItem(key,JSON.stringify(records));
        if (operation.history) localStorage.setItem("anime_tracker_watch_history_v1",JSON.stringify(operation.history));
        window.requestAnimeAutoSync();
    }),change);
}

test("two isolated sessions converge after offline edits and a lost acknowledgment",async ({browser}) => {
    const server = {record:null,reads:0,writes:0};
    const a = await openDevice(browser,server);
    const b = await openDevice(browser,server,[]);
    try {
        await a.page.locator("#v11-auto-sync").check();
        await edit(a.page,{id:"a",progress:7,at:"2026-12-01T03:00:00.000Z"});
        await expect(a.page.locator("#v11-sync-status")).toHaveText(/首次同步/);
        expect(server.writes).toBe(0);
        await a.page.locator("#v11-auto-sync").uncheck();
        await synchronize(a.page);
        await synchronize(b.page);
        await b.context.setOffline(true);
        await edit(a.page,{id:"a",progress:5,at:"2026-12-02T03:00:00.000Z"});
        await synchronize(a.page);
        const once = {id:"offline-history",animeId:"b",at:"2026-12-02T05:00:00.000Z",delta:1};
        await edit(b.page,{id:"b",note:"我離線補了筆記",at:"2026-12-02T05:00:00.000Z",history:[once]});
        await synchronize(b.page,/目前離線/);
        await b.context.setOffline(false);
        server.loseReply = true;
        await synchronize(b.page,/尚未完成同步/);
        await expect(b.page.locator("#v11-sync-status")).not.toContainText("Reply lost");
        await b.page.locator("#v11-sync-diagnostics summary").click();
        await expect(b.page.locator("#v11-sync-error")).toHaveText("Reply lost after save");
        const writesAfterLoss = server.writes;
        await synchronize(b.page);
        await synchronize(a.page);
        expect(server.writes).toBe(writesAfterLoss);
        for (const {page} of [a,b]) {
            const stored = await page.evaluate(key => ({items:JSON.parse(localStorage.getItem(key)),
                history:JSON.parse(localStorage.getItem("anime_tracker_watch_history_v1"))}),V.STORAGE_KEY);
            expect(stored.items.find(row => row.id === "a").currentEpisode).toBe(5);
            expect(stored.items.find(row => row.id === "b").notes).toBe("我離線補了筆記");
            expect(stored.history.filter(entry => entry.id === once.id)).toHaveLength(1);
        }
    } finally {
        await Promise.all([a.context.close(),b.context.close()]);
    }
});

test("same-field cloud conflict requires an explicit choice",async ({browser}) => {
    const server = {record:null,reads:0,writes:0,prompts:[]};
    const a = await openDevice(browser,server);
    const b = await openDevice(browser,server,[]);
    try {
        await synchronize(a.page);
        await synchronize(b.page);
        await edit(a.page,{id:"b",note:"裝置甲筆記",at:"2026-12-03T03:00:00.000Z"});
        await synchronize(a.page);
        await edit(b.page,{id:"b",note:"裝置乙筆記",at:"2026-12-03T04:00:00.000Z"});
        const beforeChoice = server.writes;
        await synchronize(b.page,/兩邊資料仍保留/);
        expect(server.prompts[0]).toMatch(/裝置乙筆記.*\n.*裝置甲筆記/u);
        expect(server.writes).toBe(beforeChoice);
        server.choice = "1";
        await synchronize(b.page);
        await synchronize(a.page);
        expect(server.writes).toBe(beforeChoice+1);
        expect(server.record.payload[V.STORAGE_KEY].find(row => row.id === "b").notes).toBe("裝置乙筆記");
    } finally {
        await Promise.all([a.context.close(),b.context.close()]);
    }
});

test("account switching cannot send or apply the locally bound library, even with an old checkpoint",async ({browser}) => {
    const server = {record:null,reads:0,writes:0};
    const alternate = {record:null,reads:0,writes:0};
    const otherSeed = seed.map(row => ({ ...row,title:"另一帳號的 " + row.title }));
    const a = await openDevice(browser,server,seed,{alternate});
    const b = await openDevice(browser,alternate,otherSeed,{identity:otherAccount});
    const boundElsewhere = /收藏已綁定其他雲端帳號或專案/;
    const stored = page => page.evaluate(({key,bindingKey}) => window.animeStorageVault.get(bindingKey)
        .then(binding => ({binding,raw:localStorage.getItem(key)})),{key:V.STORAGE_KEY,bindingKey});
    try {
        await synchronize(b.page);
        const oldKeys = [account,otherAccount].map(user => "sync:revision-v1:" + project + ":" + user.id);
        await a.page.evaluate(async keys => {
            for (const key of keys) await window.animeStorageVault.put(key,{revision:50,payload:{animeList:[]}});
        },oldKeys);

        await a.page.locator("#v11-auto-sync").check();
        await edit(a.page,{id:"a",note:"甲帳號私有筆記",at:"2026-12-08T03:00:00.000Z"});
        await expect(a.page.locator("#v11-sync-status")).toHaveText(/首次同步/);
        expect([server.reads,server.writes]).toEqual([0,0]);
        expect((await stored(a.page)).binding).toBeUndefined();
        server.cancelConfirmation = true;
        await synchronize(a.page,/已取消首次同步/);
        expect(server.confirmations.at(-1)).toContain(account.id);
        expect((await stored(a.page)).binding).toBeUndefined();
        expect(server.writes).toBe(0);
        server.cancelConfirmation = false;
        await synchronize(a.page);
        const aBefore = await stored(a.page);
        expect(aBefore.binding).toEqual({origin:project,userId:account.id});
        expect(aBefore.raw).toContain("甲帳號私有筆記");

        await a.page.getByRole("button",{name:"登出",exact:true}).click();
        await expect(a.page.locator("#v11-sync-status")).toHaveText(/已登出/);
        expect(await stored(a.page)).toEqual(aBefore);

        a.signInAs(otherAccount);
        const secondBefore = structuredClone({record:alternate.record,reads:alternate.reads,writes:alternate.writes});
        await a.page.evaluate(() => window.requestAnimeAutoSync());
        await expect(a.page.locator("#v11-sync-status")).toHaveText(boundElsewhere);
        await synchronize(a.page,boundElsewhere);
        expect({record:alternate.record,reads:alternate.reads,writes:alternate.writes}).toEqual(secondBefore);
        expect(await stored(a.page)).toEqual(aBefore);

        a.signInAs(account);
        const aCloudBefore = [server.reads,server.writes];
        await a.page.evaluate(() => { window.ANIME_SYNC_CONFIG.supabaseUrl = "https://other-project.example"; });
        await synchronize(a.page,boundElsewhere);
        expect([server.reads,server.writes]).toEqual(aCloudBefore);
        expect(await stored(a.page)).toEqual(aBefore);
        await a.page.evaluate(url => { window.ANIME_SYNC_CONFIG.supabaseUrl = url; },project);
        await synchronize(a.page);
        const aAfter = await stored(a.page);
        expect(aAfter.binding).toEqual(aBefore.binding);
        expect(JSON.parse(aAfter.raw)).toEqual(JSON.parse(aBefore.raw));
        expect((await stored(b.page)).binding).toEqual({origin:project,userId:otherAccount.id});
    } finally {
        await Promise.all([a.context.close(),b.context.close()]);
    }
});
