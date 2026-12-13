"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");
const V = require("../../releases/series-storage-integration-31/v11-core.js");

const account = {id:"00000000-0000-4000-8000-000000000001"};
const seed = [
    V.migrateAnime({id:"a",title:"同步收藏甲",category:"watching",watched:7,currentEpisode:7,totalEpisodes:12},"2026-12-01T03:00:00.000Z"),
    V.migrateAnime({id:"b",title:"同步收藏乙",category:"backlog",watched:0,currentEpisode:0,totalEpisodes:12},"2026-12-01T03:00:00.000Z")
];

async function openDevice(browser, server, startWith = seed) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.exposeFunction("testCloud", async ({op,request}) => {
        if (op === "read") {
            server.reads++;
            return {data:server.record,error:null};
        }
        if (op === "session") return {data:{session:{user:account}},error:null};
        if (op === "user") return {data:{user:account},error:null};
        if (op !== "write") throw Error("Unexpected operation");
        expect(request.expected_user_id).toBe(account.id);
        if (request.expected_revision !== (server.record?.revision ?? 0)) {
            return {data:{status:"conflict",revision:server.record?.revision ?? 0},error:null};
        }
        server.writes++;
        server.record = {revision:request.expected_revision + 1,payload:request.incoming_payload};
        if (server.loseReply) {
            server.loseReply = false;
            return {data:null,error:{message:"Reply lost after save"}};
        }
        return {data:{status:"saved",revision:server.record.revision},error:null};
    });
    await page.addInitScript(({seed,key}) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key,JSON.stringify(seed));
        window.ANIME_SYNC_CONFIG = {supabaseUrl:"https://sync-test.example",anonKey:"test-key"};
        const send = (op,request) => window.testCloud({op,request});
        window.supabase = {createClient:() => ({
            auth:{getUser:() => send("user"), getSession:() => send("session")},
            from:() => ({select:() => ({eq:() => ({abortSignal:() => ({maybeSingle:() => send("read")})})})}),
            rpc:(_name,request) => ({abortSignal:() => send("write",request)})
        })};
    },{seed:startWith,key:V.STORAGE_KEY});
    page.on("dialog",dialog => {
        if (dialog.type() !== "prompt") return dialog.accept();
        (server.prompts ||= []).push(dialog.message());
        return server.choice ? dialog.accept(server.choice) : dialog.dismiss();
    });
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.locator(".app-nav-secondary summary").click();
    await page.getByRole("button",{name:"設定／同步"}).click();
    await page.locator("#v11-sync-controls summary").click();
    return {context,page};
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
