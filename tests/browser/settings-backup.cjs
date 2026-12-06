"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { after, before, test } = require("node:test");
const { resolve } = require("node:path");
const { chromium, firefox, webkit } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const { buildPreview, respond } = require("../../tools/integration-preview/serve.cjs");

const appPath = "/Anime/";
const listKey = "anime_list_v8_8";
const historyKey = "anime_tracker_watch_history_v1";
const pendingKey = "anime_tracker_startup_pending_v1";
const rollbackSource = process.env.ANIME_ROLLBACK_V7_WORKTREE;
const pinnedV7 = "1cce7d843a227ddb02cf1804e3e0cb8047a7245f";
const keys = {
    eventSettings:"anime_event_settings_v10",
    filters:"anime_tracker_filters_v11",
    animeListSort:"anime_list_sort_v10_6",
    notificationPermissionAsked:"anime_notification_prompted_v11",
    preferences:"anime_tracker_preferences_v11"
};
const originalSettings = {
    eventSettings:{region:"臺中"}, filters:{status:["waiting"]}, animeListSort:"recent-added",
    notificationPermissionAsked:false, preferences:{layout:"spacious"}
};
const incomingSettings = {
    eventSettings:{region:"高雄"}, filters:{status:["completed"]}, animeListSort:"name",
    notificationPermissionAsked:true, preferences:{layout:"compact",showExtras:true}
};
const defaults = {eventSettings:{},filters:{},animeListSort:"watching-first",notificationPermissionAsked:false,preferences:{}};
const row = (id,title, fields = {}) => ({id,title,category:"backlog",episodes:12,...fields});
const originalRow = row("qa-settings-original","合成作品原稿");
const incomingRow = row("qa-settings-incoming","合成作品匯入");

let server, browser, origin, activePreview;

before(async () => {
    activePreview = buildPreview();
    server = createServer((request,response) => {
        const result = respond(activePreview,request.method,new URL(request.url,origin));
        response.writeHead(result.status,result.headers);
        response.end(result.body);
    });
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    origin = `http://127.0.0.1:${server.address().port}`;
    const engine = process.env.ANIME_BROWSER || "chromium";
    const browsers = {chromium,firefox,webkit};
    if (!browsers[engine]) throw Error(`Unsupported ANIME_BROWSER: ${engine}`);
    const options = process.env.POSTER_EDGE_EXECUTABLE && engine === "chromium"
        ? {executablePath:process.env.POSTER_EDGE_EXECUTABLE} : {};
    browser = await browsers[engine].launch(options);
});

after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

function backup(record, values) {
    const { preferences, ...settings } = values;
    return {schemaVersion:11,[listKey]:[record],settings,preferences};
}

async function openApp(context) {
    const page = await context.newPage();
    const response = await page.goto(origin + appPath);
    assert.equal(response.status(),200);
    return readyApp(page);
}

async function readyApp(page) {
    page.on("dialog", dialog => dialog.accept());
    await page.evaluate(async () => {
        await window.animeUiReady;
        if (!navigator.serviceWorker.controller || window.__ANIME_STARTUP_STORAGE__?.recoveryPending) {
            throw Error("App did not finish controlled startup");
        }
    });
    await page.locator('[data-v11-page="data"]').click();
    return page;
}

async function profile(t, values = originalSettings) {
    const context = await browser.newContext({acceptDownloads:true});
    t.after(() => context.close());
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const initializer = await context.newPage();
    await initializer.goto(origin);
    await initializer.evaluate(({ keys, values, listKey, originalRow }) => {
        localStorage.setItem(listKey,JSON.stringify([originalRow]));
        Object.entries(values).forEach(([name,value]) => {
            const stored = typeof value === "boolean" ? String(Number(value))
                : typeof value === "string" ? value : JSON.stringify(value);
            localStorage.setItem(keys[name],stored);
        });
    },{keys,values,listKey,originalRow});
    return {context,page:await preparePreview(initializer)};
}

async function preparePreview(page) {
    await page.locator("#prepare").click();
    await page.locator("#status").getByText(`離線資源已就緒 · ${activePreview.release}`,{exact:false}).waitFor();
    await page.locator("#open-app").click();
    await page.waitForURL(origin + appPath);
    await page.waitForLoadState("domcontentloaded");
    assert.equal(await page.locator('meta[name="anime-shell-release"]').getAttribute("content"),activePreview.release);
    return readyApp(page);
}

async function importBackup(page, data, { mode = "replace", success = true } = {}) {
    await page.locator("#v11-import-file").setInputFiles({
        name:"synthetic-settings.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))
    });
    await page.locator(`[data-import-mode="${mode}"]`).click();
    if (success) await page.locator("#v11-import-modal").waitFor({state:"hidden"});
    await page.getByText(success ? "匯入完成：已處理" : "資料尚未儲存：",{exact:false}).waitFor();
}

function persistedSettings(page) {
    return page.evaluate(({keys,defaults}) => ({
        eventSettings:JSON.parse(localStorage.getItem(keys.eventSettings)) ?? defaults.eventSettings,
        filters:JSON.parse(localStorage.getItem(keys.filters)) ?? defaults.filters,
        animeListSort:localStorage.getItem(keys.animeListSort) ?? defaults.animeListSort,
        notificationPermissionAsked:localStorage.getItem(keys.notificationPermissionAsked) === "1",
        preferences:JSON.parse(localStorage.getItem(keys.preferences)) ?? defaults.preferences
    }),{keys,defaults});
}

function persistedIds(page) {
    return page.evaluate(key => JSON.parse(localStorage.getItem(key)).map(record => record.id),listKey);
}

async function exportBackup(page) {
    const [download] = await Promise.all([page.waitForEvent("download"),page.locator("#v11-export").click()]);
    return JSON.parse(await readFile(await download.path(),"utf8"));
}

test("complete JSON import and re-export preserve explicit settings and preferences", {timeout:30000}, async t => {
    const { page,context } = await profile(t);
    await importBackup(page,backup(incomingRow,incomingSettings));
    assert.deepEqual(await persistedIds(page),[incomingRow.id]);
    assert.deepEqual(await persistedSettings(page),incomingSettings);
    assert.equal(await page.locator('[data-filter="status"]').inputValue(),"completed");

    const exported = await exportBackup(page);
    const { preferences, ...settings } = incomingSettings;
    assert.deepEqual(exported.settings,settings);
    assert.deepEqual(exported.preferences,preferences);

    await page.close();
    const reopened = await openApp(context);
    assert.deepEqual(await persistedSettings(reopened),incomingSettings);
    const previous = reopened.locator("[data-restore-id]");
    await previous.click();
    await reopened.getByText("還原完成",{exact:true}).waitFor();
    assert.deepEqual(await persistedIds(reopened),[originalRow.id]);
    assert.deepEqual(await persistedSettings(reopened),originalSettings);
});

test("legacy imports preserve omitted preferences and an explicit modern reset applies", {timeout:30000}, async t => {
    const { page } = await profile(t,incomingSettings);
    await importBackup(page,[incomingRow]);
    assert.deepEqual(await persistedIds(page),[incomingRow.id]);
    assert.deepEqual(await persistedSettings(page),incomingSettings);

    await importBackup(page,backup(originalRow,defaults));
    assert.deepEqual(await persistedIds(page),[originalRow.id]);
    assert.deepEqual(await persistedSettings(page),defaults);
});

test("a partial merge imports supplied settings and keeps other local values", {timeout:30000}, async t => {
    const { page } = await profile(t);
    await importBackup(page,{
        [listKey]:[incomingRow],schemaVersion:11,settings:{animeListSort:"name"},preferences:{showExtras:true}
    },{mode:"merge"});
    assert.deepEqual((await persistedIds(page)).sort(),[incomingRow.id,originalRow.id].sort());
    assert.deepEqual(await persistedSettings(page),{
        ...originalSettings,animeListSort:"name",preferences:{...originalSettings.preferences,showExtras:true}
    });
});

test("current IndexedDB restore points export individually and as a portable archive", {timeout:30000}, async t => {
    const { page } = await profile(t);
    await importBackup(page,backup(incomingRow,incomingSettings));
    await importBackup(page,backup(originalRow,defaults));
    const stored = await page.evaluate(async () => {
        const vault = window.animeStorageVault;
        const keys = (await vault.keys()).filter(key => key.startsWith("point:"));
        return Promise.all(keys.map(key => vault.get(key)));
    });
    assert.equal(stored.length,2);
    const current = await persistedSettings(page);
    const download = async selector => {
        const [file] = await Promise.all([page.waitForEvent("download"),page.locator(selector).click()]);
        return JSON.parse(await readFile(await file.path(),"utf8"));
    };
    const one = await download(`[data-restore-archive-id="${stored[0].id}"]`);
    const all = await download("[data-export-restore-archive]");
    const byId = Object.fromEntries(stored.map(point => [point.id,point]));
    assert.deepEqual(one,[byId[stored[0].id]]);
    assert.deepEqual(Object.fromEntries(all.map(point => [point.id,point])),byId);
    await page.locator("#v11-import-file").setInputFiles({
        name:"restore-archive.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(all))
    });
    await page.getByText("匯入失敗",{exact:false}).waitFor();
    assert.equal(await page.locator("#v11-import-modal").isHidden(),true);
    assert.deepEqual(await persistedIds(page),[originalRow.id]);
    assert.deepEqual(await persistedSettings(page),current);
});

test("one damaged legacy archive does not prevent exporting intact restore points individually", {timeout:30000}, async t => {
    const {page} = await profile(t);
    await importBackup(page,backup(incomingRow,incomingSettings));
    const modern = page.locator("[data-restore-archive-id]");
    await modern.waitFor();
    const modernId = await modern.getAttribute("data-restore-archive-id");
    const older = { id:"qa-intact-older-restore", createdAt:"2025-01-01T00:00:00.000Z",
        reason:"舊版合成還原點", animeCount:1, data:backup(originalRow,originalSettings) };
    await page.evaluate(async point => {
        const vault = window.animeStorageVault;
        const key = window.AnimeTrackerV11.RESTORE_KEY;
        await vault.put("legacy:00-damaged-point-fixture",{key,raw:"{"});
        await vault.put("legacy:99-intact-point-fixture",{key,raw:JSON.stringify([point])});
    },older);

    const downloadOne = async id => {
        const [download] = await Promise.all([
            page.waitForEvent("download",{timeout:5000}),
            page.locator(`[data-restore-archive-id="${id}"]`).click()
        ]);
        return JSON.parse(await readFile(await download.path(),"utf8"));
    };
    assert.equal((await downloadOne(modernId))[0].id,modernId);
    await page.locator('[data-v11-page="anime"]').click();
    await page.locator('[data-v11-page="data"]').click();
    assert.deepEqual(await downloadOne(older.id),[older]);
    const warning = page.waitForEvent("console", {predicate:event => event.text().includes("無法匯出還原點")});
    await page.locator("[data-export-restore-archive]").click();
    await warning;
    assert.deepEqual(await persistedIds(page),[incomingRow.id]);
});

test("an export reads the sort persisted by a second tab", {timeout:30000}, async t => {
    const { page,context } = await profile(t);
    const second = await openApp(context);
    await second.locator('[data-v11-page="anime"]').click();
    await second.locator("#anime-list-sort").selectOption("name");
    assert.equal((await persistedSettings(second)).animeListSort,"name");
    assert.equal((await exportBackup(page)).settings.animeListSort,"name");
});

test("merging a filter preserves a concurrent sort change omitted from the file", {timeout:30000}, async t => {
    const { page,context } = await profile(t);
    const second = await openApp(context);
    await second.locator('[data-v11-page="anime"]').click();
    await page.evaluate(() => {
        const vault = window.animeStorageVault;
        const put = vault.put.bind(vault);
        vault.put = async (key,value) => {
            if (key.startsWith("point:")) await new Promise(resolve => { window.finishRestorePoint = resolve; });
            return put(key,value);
        };
    });

    const data = {[listKey]:[incomingRow],schemaVersion:11,settings:{filters:incomingSettings.filters}};
    await page.locator("#v11-import-file").setInputFiles({
        name:"synthetic-concurrent-settings.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))
    });
    await page.locator('[data-import-mode="merge"]').click();
    await page.waitForFunction(() => typeof window.finishRestorePoint === "function");
    await second.locator("#anime-list-sort").selectOption("name");
    assert.equal((await persistedSettings(second)).animeListSort,"name");
    await page.evaluate(() => window.finishRestorePoint());
    await page.locator("#v11-import-modal").waitFor({state:"hidden"});

    assert.deepEqual((await persistedIds(page)).sort(),[incomingRow.id,originalRow.id].sort());
    assert.deepEqual(await persistedSettings(page),{
        ...originalSettings,filters:incomingSettings.filters,animeListSort:"name"
    });
});

test("a late collection write failure rolls back settings already written by the same transaction", {timeout:30000}, async t => {
    const { page } = await profile(t);
    await page.evaluate(key => {
        const setItem = Storage.prototype.setItem;
        let injected = false;
        window.settingsTestWrites = [];
        Storage.prototype.setItem = function (name,value) {
            if (this === localStorage && name === key && !injected) {
                injected = true;
                throw new DOMException("Synthetic late collection write failure","QuotaExceededError");
            }
            if (this === localStorage && !injected) window.settingsTestWrites.push(name);
            return setItem.call(this,name,value);
        };
    },listKey);
    await importBackup(page,backup({...incomingRow,note:"synthetic long note ".repeat(200)},incomingSettings),{success:false});
    const writes = await page.evaluate(() => window.settingsTestWrites);
    assert.ok(writes.includes(keys.eventSettings),"the fixture exercises rollback after a settings write");
    assert.deepEqual(await persistedIds(page),[originalRow.id]);
    assert.deepEqual(await persistedSettings(page),originalSettings);
    assert.equal(await page.evaluate(key => localStorage.getItem(key),pendingKey),null);
});

test("startup recovers the interrupted collection and settings transaction together", {timeout:30000}, async t => {
    const { context,page } = await profile(t);
    await page.evaluate(async ({ keys, listKey, pendingKey, incomingRow }) => {
        const id = "qa-interrupted-settings-transaction";
        const originals = Object.fromEntries([listKey,keys.eventSettings,keys.preferences].map(key => [key,localStorage.getItem(key)]));
        await window.animeStorageVault.put("pending:" + id,{originals});
        localStorage.setItem(pendingKey,JSON.stringify({vault:1,id,state:0}));
        localStorage.setItem(listKey,JSON.stringify([incomingRow]));
        localStorage.setItem(keys.eventSettings,JSON.stringify({region:"基隆"}));
        localStorage.setItem(keys.preferences,JSON.stringify({layout:"partially written"}));
    },{keys,listKey,pendingKey,incomingRow});
    await page.close();

    const resumed = await openApp(context);
    assert.deepEqual(await persistedIds(resumed),[originalRow.id]);
    assert.deepEqual(await persistedSettings(resumed),originalSettings);
    assert.equal(await resumed.evaluate(key => localStorage.getItem(key),pendingKey),null);
});

test("completed settings and collection survive a same-origin rollback to the pinned v7 shell", {
    timeout:60000, skip:!rollbackSource && "Set ANIME_ROLLBACK_V7_WORKTREE to a clean checkout of the pinned v7 handoff"
}, async t => {
    const candidate = activePreview;
    const previous = require(resolve(rollbackSource,"tools/integration-preview/serve.cjs")).buildPreview();
    assert.equal(previous.revision,pinnedV7);
    assert.equal(previous.release,"series-storage-integration-7");
    assert.notEqual(candidate.release,previous.release);
    t.after(() => { activePreview = candidate; });

    const {page,context} = await profile(t);
    const record = {...incomingRow,watched:2,rating:8,note:"保留合成回滾筆記"};
    const history = [{id:"qa-rollback-history",animeId:record.id,episode:2,type:"normal",delta:1,at:"2025-10-01T00:00:00.000Z"}];
    await importBackup(page,{...backup(record,incomingSettings),watchHistory:history});
    const readStored = page => page.evaluate(storageKeys => Object.fromEntries(
        storageKeys.map(key => [key,localStorage.getItem(key)])),[...Object.values(keys),listKey,historyKey,pendingKey]);
    const restoreKeys = page => page.evaluate(() => window.animeStorageVault.keys());
    const before = await readStored(page);
    assert.equal(before[pendingKey],null,"complete recovery before changing the active shell");
    assert.deepEqual(await persistedSettings(page),incomingSettings);
    assert.deepEqual(JSON.parse(before[historyKey]),history);
    const originalBackupKeys = await restoreKeys(page);
    const restorePoints = originalBackupKeys.filter(key => key.startsWith("point:")).length;
    assert.ok(restorePoints >= 1);
    await page.close();

    activePreview = previous;
    const reopened = await context.newPage();
    const served = await reopened.goto(origin);
    assert.equal(served.headers()["x-anime-preview-commit"],previous.revision);
    await preparePreview(reopened);
    assert.deepEqual(await readStored(reopened),before);
    assert.deepEqual(await restoreKeys(reopened),originalBackupKeys);
    const exported = await exportBackup(reopened);
    const {preferences,...settings} = incomingSettings;
    assert.deepEqual(exported.settings,settings);
    assert.deepEqual(exported.preferences,preferences);
    assert.deepEqual(exported.watchHistory,history);
    assert.equal(exported[listKey][0].watched,record.watched);
    assert.equal(exported[listKey][0].rating,record.rating);
    assert.equal(exported[listKey][0].notes,record.note);
    t.diagnostic(JSON.stringify({from:candidate.revision,to:previous.revision,browser:browser.version(),restorePoints}));
});
