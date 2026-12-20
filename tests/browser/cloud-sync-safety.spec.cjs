"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");
const V = require("../../releases/series-storage-integration-44/v11-core.js");

const account = {id:"00000000-0000-4000-8000-000000000001"};
const otherAccount = {id:"00000000-0000-4000-8000-000000000002"};
const project = "https://sync-test.example";
const bindingKey = "sync:local-library-v1";
const seed = [
    V.migrateAnime({id:"a",title:"同步收藏甲",category:"watching",watched:7,currentEpisode:7,totalEpisodes:12},"2026-12-01T03:00:00.000Z"),
    V.migrateAnime({id:"b",title:"同步收藏乙",category:"backlog",watched:0,currentEpisode:0,totalEpisodes:12},"2026-12-01T03:00:00.000Z")
];

async function openDevice(browser, server, startWith = seed, {identity = account, alternate = null, callback = ""} = {}) {
    let activeAccount = identity;
    let reviewAnswers = [];
    const context = await browser.newContext();
    await context.route(url => url.hostname !== "127.0.0.1",route => route.abort());
    const page = await context.newPage();
    await page.exposeFunction("testCloud", async ({op,request}) => {
        if (op === "session" || op === "user") {
            server.authChecks = (server.authChecks || 0) + 1;
            return op === "session" ? {data:{session:activeAccount ? {user:activeAccount} : null},error:null}
                : {data:{user:activeAccount},error:null};
        }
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
        (cloud.rpcRevisions ||= []).push(request.expected_revision);
        if (request.mutation_id === cloud.record?.last_mutation_id) {
            expect(request.incoming_payload).toEqual(cloud.record.payload);
            return {data:{status:"saved",revision:cloud.record.revision},error:null};
        }
        if (request.expected_revision !== (cloud.record?.revision ?? 0)) {
            return {data:{status:"conflict",revision:cloud.record?.revision ?? 0},error:null};
        }
        cloud.writes++;
        cloud.record = {revision:request.expected_revision + 1,payload:request.incoming_payload,
            last_mutation_id:request.mutation_id};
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
        if (reviewAnswers.length && /^(評分 0～10|觀看筆記／短評)/u.test(dialog.message())) {
            return dialog.accept(reviewAnswers.shift());
        }
        (server.prompts ||= []).push(dialog.message());
        return server.choice ? dialog.accept(server.choice) : dialog.dismiss();
    });
    await page.goto("/Anime/" + callback,{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.locator(".app-nav-secondary summary").click();
    await page.getByRole("button",{name:"設定／同步"}).click();
    await page.locator("#v11-sync-controls summary").click();
    return {context,page,signInAs:user => { activeAccount = user; },
        answerReview:note => { reviewAnswers = ["",note]; }};
}

async function synchronize(page, message = /同步完成/) {
    await page.evaluate(() => {
        window.__testSyncStatusWatch?.disconnect();
        const status = document.getElementById("v11-sync-status");
        window.__testSyncStatusChanges = [];
        window.__testSyncStatusWatch = new MutationObserver(() => window.__testSyncStatusChanges.push(status.textContent));
        window.__testSyncStatusWatch.observe(status,{ childList:true,subtree:true,characterData:true });
    });
    await page.getByRole("button",{name:"立即同步"}).click();
    await page.waitForFunction(({pattern,flags}) =>
        window.__testSyncStatusChanges.some(text => new RegExp(pattern,flags).test(text)),
        {pattern:message.source, flags:message.flags}, {timeout:15_000});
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


const downloadRevision = 11;
const fixtureId = "cloud-projection-fixture";
const fixtureNote = "合成收藏原始筆記";
const downloadTime = "2026-12-01T03:00:00.000Z";

function oldCloudBackup(variant = "normal") {
    const anime = V.migrateAnime({
        id:fixtureId,title:"雲端下載驗收用作品",category:"watching",currentEpisode:5,totalEpisodes:12,
        notes:fixtureNote,updatedAt:downloadTime,createdAt:downloadTime
    },downloadTime);
    const works = V.migrateWorks([anime],[],downloadTime);
    works[0].workId = "cloud-projection-work";
    // These storage keys can be inferred from the local series view.
    for (const row of [anime,works[0].mediaEntries[0]]) {
        delete row.seriesKey;
        delete row.seriesRootId;
        delete row.seriesKeySource;
    }
    if (variant === "work-note-alias" || variant === "anime-note-alias") delete works[0].mediaEntries[0].note;
    if (variant === "anime-note-alias") delete anime.note;
    const settings = variant === "old-settings" ? {} : {
        eventSettings:{},filters:{},animeListSort:"watching-first",notificationPermissionAsked:false
    };
    const payload = V.createBackup({animeList:[anime],works,settings},{preserveStoredRecords:true});
    payload.exportedAt = downloadTime;
    return {record:{revision:downloadRevision,payload},reads:0,writes:0,rpcRevisions:[]};
}

async function trackingRow(page) {
    return page.evaluate(({storageKey,fixtureId})=>{
        const row = JSON.parse(localStorage.getItem(storageKey) || "[]").find(entry=>entry.id === fixtureId);
        return row && {progress:row.currentEpisode,note:row.notes};
    },{storageKey:V.STORAGE_KEY,fixtureId});
}

async function waitForDownloadOrConflict(page,server) {
    const before = server.reads;
    await page.getByRole("button",{name:"立即同步",exact:true}).click();
    await expect.poll(()=>server.reads).toBeGreaterThan(before);
    const status = page.locator("#v11-sync-status");
    await expect(status).toHaveText(/同步完成|尚未完成同步|同步尚未完成|兩邊資料仍保留/u);
    expect(server.prompts ?? [],"normalization or disjoint edits are not a user conflict").toEqual([]);
    await expect(status).toHaveText(/同步完成/u);
}

for (const variant of ["normal","old-settings","work-note-alias"]) {
    test("pure cloud download and repeat do not issue an RPC ("+variant+")",async ({browser}) => {
        const server = oldCloudBackup(variant);
        const unchanged = structuredClone(server.record);
        const first = await openDevice(browser,server,[]);
        const second = await openDevice(browser,server,[]);
        try {
            for (const [name,device] of [["new first device",first],["new second device",second]]) {
                for (const action of ["initial download","unchanged repeat"]) {
                    await test.step(name+" "+action,async () => {
                        await waitForDownloadOrConflict(device.page,server);
                        expect(await trackingRow(device.page)).toEqual({progress:5,note:fixtureNote});
                        expect.soft(server.rpcRevisions,"attempted compare-and-save RPCs").toEqual([]);
                        expect.soft(server.record.revision,"stored revision").toBe(unchanged.revision);
                        expect.soft(JSON.stringify(server.record.payload) === JSON.stringify(unchanged.payload),
                            "the original cloud payload is byte-for-byte unchanged").toBe(true);
                    });
                }
            }
            expect(server.confirmations).toHaveLength(2);
        } finally { await Promise.all([first.context.close(),second.context.close()]); }
    });
}

async function showTrackingDetail(page) {
    await page.getByRole("button",{name:"正在看",exact:true}).click();
    await page.locator('#v11-currently-list button.v11-currently-cover[data-open-detail="'+fixtureId+'"]').click({timeout:5_000});
    const detail = page.locator("#v11-detail-modal");
    await expect(detail).toBeVisible();
    return detail;
}

async function showCloudSync(page) {
    const navigation = page.locator(".app-nav-secondary");
    if (await navigation.getAttribute("open") === null) await navigation.locator("summary").click();
    await page.getByRole("button",{name:"設定／同步",exact:true}).click();
    const sync = page.locator("#v11-sync-controls");
    if (await sync.getAttribute("open") === null) await sync.locator("summary").click();
}

async function correctProgressInApp(device,expected) {
    const detail = await showTrackingDetail(device.page);
    await detail.getByRole("button",{name:"減少 1 集",exact:true}).click();
    await expect.poll(async ()=>(await trackingRow(device.page))?.progress).toBe(expected);
    await detail.getByRole("button",{name:"關閉詳細資料",exact:true}).click();
    await showCloudSync(device.page);
}

async function editNoteInApp(device,note) {
    const detail = await showTrackingDetail(device.page);
    device.answerReview(note);
    await detail.getByRole("button",{name:"評分筆記",exact:true}).click();
    await expect.poll(async ()=>(await trackingRow(device.page))?.note).toBe(note);
    await detail.getByRole("button",{name:"關閉詳細資料",exact:true}).click();
    await showCloudSync(device.page);
}

function externalTrackingEdit(server,fields) {
    const {payload,revision} = server.record;
    const next = structuredClone(payload);
    const mirrors = next.works.flatMap(work=>work.mediaEntries);
    for (const row of [...next[V.STORAGE_KEY],...mirrors,...next.mediaEntries]) {
        if (row.id === fixtureId) Object.assign(row,fields,{updatedAt:"2026-12-02T03:00:00.000Z"});
    }
    server.record = {revision:revision+1,payload:next};
}

test("normalization on another empty device cannot conflict with a real progress write",async ({browser}) => {
    const server = oldCloudBackup("old-settings");
    const first = await openDevice(browser,server,[]);
    const second = await openDevice(browser,server,[]);
    try {
        await waitForDownloadOrConflict(first.page,server);
        await waitForDownloadOrConflict(second.page,server);
        await waitForDownloadOrConflict(second.page,server);
        expect.soft(server.rpcRevisions,"unchanged second device must only read").toEqual([]);
        const previousRevision = server.record.revision;
        const previousRPCs = server.rpcRevisions.length;
        await correctProgressInApp(first,4);
        await waitForDownloadOrConflict(first.page,server);
        expect(server.rpcRevisions.slice(previousRPCs)).toEqual([previousRevision]);
        expect(server.record.revision).toBe(previousRevision+1);
        expect(server.record.payload[V.STORAGE_KEY][0]).toMatchObject({currentEpisode:4,notes:fixtureNote});
        await waitForDownloadOrConflict(second.page,server);
        expect(await trackingRow(second.page)).toEqual({progress:4,note:fixtureNote});
        expect(server.rpcRevisions.slice(previousRPCs)).toEqual([previousRevision]);
    } finally { await Promise.all([first.context.close(),second.context.close()]); }
});

test("cloud-only note changes do not conflict with a local legacy note projection",async ({browser}) => {
    const server = oldCloudBackup("anime-note-alias");
    const first = await openDevice(browser,server,[]);
    try {
        await waitForDownloadOrConflict(first.page,server);
        expect.soft(server.rpcRevisions,"local note and series mirrors must not publish on download").toEqual([]);
        const cloudNote = "僅雲端編輯的合成筆記";
        externalTrackingEdit(server,{note:cloudNote,notes:cloudNote});
        const priorRevision = server.record.revision;
        const priorRPCs = server.rpcRevisions.length;
        await waitForDownloadOrConflict(first.page,server);
        expect(await trackingRow(first.page)).toEqual({progress:5,note:cloudNote});
        expect.soft(server.rpcRevisions.slice(priorRPCs),"remote-only edit is a download").toEqual([]);
        expect.soft(server.record.revision,"no cloud revision bump for a remote-only edit").toBe(priorRevision);

    } finally { await first.context.close(); }
});

test("a real local note edit merges with a cloud-only progress edit",async ({browser}) => {
    const server = oldCloudBackup("work-note-alias");
    const first = await openDevice(browser,server,[]);
    try {
        await waitForDownloadOrConflict(first.page,server);
        const deviceNote = "此裝置實際編輯的合成筆記";
        await editNoteInApp(first,deviceNote);
        externalTrackingEdit(server,{currentEpisode:3,watched:3});
        const priorRevision = server.record.revision;
        const priorRPCs = server.rpcRevisions.length;
        await waitForDownloadOrConflict(first.page,server);
        expect(await trackingRow(first.page)).toEqual({progress:3,note:deviceNote});
        expect(server.rpcRevisions.slice(priorRPCs),"one compare-and-save uses the newest cloud revision").toEqual([priorRevision]);
        expect(server.record.revision).toBe(priorRevision+1);
        expect(server.record.payload[V.STORAGE_KEY][0]).toMatchObject({
            currentEpisode:3,watched:3,note:deviceNote,notes:deviceNote
        });
    } finally { await first.context.close(); }
});

test("an email callback reports authentication without reading or writing the library",async ({browser}) => {
    const server = {record:null,reads:0,writes:0};
    const device = await openDevice(browser,server,[],{callback:"#access_token=synthetic&refresh_token=synthetic&type=magiclink"});
    try {
        await expect(device.page.locator("#v11-sync-status")).toHaveText(/已登入.*立即同步/);
        expect(server.authChecks).toBeGreaterThanOrEqual(2);
        expect([server.reads,server.writes]).toEqual([0,0]);
        expect(await device.page.evaluate(key=>window.animeStorageVault.get(key),bindingKey)).toBeUndefined();
    } finally {
        await device.context.close();
    }
});

test("an expired email callback clears the URL and reports expiration without syncing",async ({browser}) => {
    const server = {record:null,reads:0,writes:0};
    const device = await openDevice(browser,server,[],{callback:"#error=access_denied&error_code=otp_expired"});
    try {
        await expect(device.page.locator("#v11-sync-status")).toHaveText(/登入連結已過期/);
        expect(new URL(device.page.url()).hash).toBe("");
        expect([server.authChecks || 0,server.reads,server.writes]).toEqual([0,0,0]);
    } finally {
        await device.context.close();
    }
});
test("a fresh or previously synced device will not apply ambiguous cloud IDs",async ({browser}) => {
    const server = oldCloudBackup();
    const first = await openDevice(browser,server,[]);
    const second = await openDevice(browser,server,[]);
    const stored = page => page.evaluate(key => localStorage.getItem(key),V.STORAGE_KEY);
    try {
        await synchronize(first.page);
        const original = await stored(first.page);
        const empty = await stored(second.page);
        const corrupt = structuredClone(server.record.payload);
        const duplicate = {...corrupt[V.STORAGE_KEY][0],title:"Duplicate cloud identity"};
        corrupt[V.STORAGE_KEY].push(duplicate);
        server.record = {revision:downloadRevision+1,payload:corrupt};

        await synchronize(first.page,/尚未完成同步/);
        await synchronize(second.page,/尚未完成同步/);
        expect(await stored(first.page)).toBe(original);
        expect(await stored(second.page)).toBe(empty);
        expect(await second.page.evaluate(key=>window.animeStorageVault.get(key),bindingKey)).toBeUndefined();
        expect(server.writes).toBe(0);
    } finally {
        await Promise.all([first.context.close(),second.context.close()]);
    }
});
test("a later legacy cloud download preserves the already generated local Work ID",async ({browser}) => {
    const server = oldCloudBackup();
    server.record.payload.works = [];
    server.record.payload.mediaEntries = [];
    const device = await openDevice(browser,server,[]);
    const localWork = page => page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0].workId,V.WORKS_KEY);
    try {
        await synchronize(device.page);
        const workId = await localWork(device.page);
        expect(workId).toBeTruthy();

        const newBackup = structuredClone(server.record.payload);
        const revised = newBackup[V.STORAGE_KEY][0];
        revised.note = revised.notes = "雲端的新版筆記";
        server.record = {revision:downloadRevision+1,payload:newBackup};
        await synchronize(device.page);
        expect(await trackingRow(device.page)).toEqual({progress:5,note:"雲端的新版筆記"});
        expect(await localWork(device.page)).toBe(workId);
        expect(server.record.payload.works).toEqual([]);
        expect(server.rpcRevisions).toEqual([]);
    } finally {
        await device.context.close();
    }
});

test("a partial cloud archive cannot clear local histories, update the checkpoint or upload a replacement",async ({browser})=>{
    const server = oldCloudBackup();
    server.record.payload.watchHistory = [{id:"log-a",animeId:fixtureId,at:downloadTime,delta:1,episode:5}];
    server.record.payload[V.MANGA_HISTORY_KEY] = [{id:"log-m",mediaId:"m",workId:"w",timestamp:downloadTime,deltaChapters:1}];
    const {page,context} = await openDevice(browser,server,[]);
    const snapshot = () => page.evaluate(async ({keys,bindingKey}) => ({
        values:keys.map(key=>localStorage.getItem(key)),
        checkpoint:await window.animeStorageVault.get(bindingKey)
    }),{keys:[V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY],bindingKey});
    try {
        await synchronize(page);
        const before = await snapshot();
        expect(JSON.parse(before.values[2])).toEqual(server.record.payload.watchHistory);
        expect(JSON.parse(before.values[3])).toEqual(server.record.payload[V.MANGA_HISTORY_KEY]);
        const intact = structuredClone(server.record.payload);
        const startWrites = server.writes;
        for (const key of ["watchHistory",V.MANGA_HISTORY_KEY,"works"]) {
            const partial = structuredClone(intact);
            delete partial[key];
            server.record = {revision:server.record.revision+1,payload:partial};
            await synchronize(page,/尚未完成同步/);
            expect(await snapshot()).toEqual(before);
            expect(server.writes).toBe(startWrites);
            expect(server.record.payload).toEqual(partial);
        }
    } finally {
        await context.close();
    }
});
