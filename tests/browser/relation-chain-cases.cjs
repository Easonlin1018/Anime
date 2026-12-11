"use strict";

const assert = require("node:assert/strict");
const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const { backup, rowsKey, families, unrelated, deleted, suggestion } = require("./fixtures/relation-chain-cases.cjs");

const { origin } = new URL(process.argv[2] || "http://127.0.0.1:43250/");
assert.match(origin,/^(?:http:\/\/127\.0\.0\.1:\d+|https:\/\/anime-series-storage-qa\.belovedquail1\.chatgpt\.site)$/u,
    "Use only the isolated integration preview for this synthetic-data test.");
const release = "series-storage-integration-20";
const historyKey = "anime_tracker_watch_history_v1";
const card = (page,row) => page.locator(`.anime-item[data-anime-id="${row.id}"]`);
const nav = page => page.locator('[data-v11-page="anime"]');
const waiting = families[1].find(row => row.category === "waiting");

async function ready(page) {
    await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady && window.AnimeLiveCategoryAudit,
        null,{timeout:25000});
    await page.evaluate(() => window.animeUiReady);
    assert.equal(await page.locator('[name="anime-shell-release"]').getAttribute("content"),release);
}

async function state(page) {
    return page.evaluate(({ rowsKey,historyKey }) => ({
        rows:JSON.parse(localStorage.getItem(rowsKey) || "[]"),
        history:JSON.parse(localStorage.getItem(historyKey) || "[]")
    }),{rowsKey,historyKey});
}

function assertTracking(actual, expected) {
    const projected = list => Object.fromEntries(list.map(row => [row.id,[
        row.category,row.watched,row.note ?? row.notes,row.rating,row.favorite,row.anilistId,row.deletedAt ?? null,row.deletedFromCategory
    ]]));
    assert.deepEqual(projected(actual.rows),projected(expected.rows));
    assert.deepEqual(actual.history,expected.history);
}

async function inspect(page) {
    const categories = await page.evaluate(() => {
        const result = {};
        for (const category of ["watching","backlog","review","waiting","completed"]) {
            const panel = document.getElementById("list-" + category);
            result[category] = [...panel.querySelectorAll(".anime-item[data-anime-id]")].map(card => ({
                id:card.dataset.animeId,
                key:card.closest("[data-groupkey]")?.dataset.groupkey || null,
                detail:Boolean(card.querySelector("button[data-open-detail]:not([disabled])")),
                meta:Boolean(card.querySelector(".anime-meta"))
            }));
        }
        return result;
    });
    const actual = Object.entries(categories).flatMap(([category,cards]) => cards.map(item => [item.id,category,item]));
    const expected = backup[rowsKey].filter(row => row.id !== deleted.id);
    assert.deepEqual(actual.map(item => item.slice(0,2)).sort(),expected.map(row => [row.id,row.category]).sort());
    const index = new Map(actual.map(([id,category,entry]) => [id,{category,...entry}]));
    for (const card of index.values()) assert.ok(card.detail && card.meta);
    const keys = families.map(family => {
        const keys = new Set(family.map(row => index.get(row.id).key));
        assert.equal(keys.size,1);
        const [key] = keys;
        assert.ok(key);
        return key;
    });
    assert.notEqual(keys[0],keys[1]);
    for (const row of [...unrelated,...suggestion]) assert.ok(!keys.includes(index.get(row.id).key));
    const groupSizes = Object.fromEntries(Object.entries(categories).map(([category,cards]) => [
        category, keys.map(key => cards.filter(item => item.key === key).length)
    ]));
    assert.deepEqual(groupSizes,{watching:[0,0],backlog:[2,4],review:[0,0],waiting:[0,1],completed:[0,1]});
    return { keys, groupSizes };
}

async function checkInteraction(page, snapshot) {
    const [cakeKey, romanceKey] = snapshot.keys;
    const cake = page.locator(`#list-backlog details[data-groupkey="${cakeKey}"]`);
    const romance = page.locator(`#list-backlog details[data-groupkey="${romanceKey}"]`);
    const forthcoming = page.locator(`#list-waiting [data-groupkey="${romanceKey}"]`);
    await cake.locator("summary").click();
    for (const row of families[0]) await card(page,row).waitFor({state:"visible"});
    await cake.locator("summary").click();
    assert.equal(await cake.evaluate(group => group.open),false);
    const waitingCard = card(page,waiting);
    await waitingCard.waitFor({state:"visible"});
    await forthcoming.locator('a[data-series-category="backlog"]').click();
    assert.equal(await romance.evaluate(group => group.open),true);
    for (const row of families[1].filter(row => row.category === "backlog")) {
        await card(page,row).waitFor({state:"visible"});
    }
    await romance.locator('a[data-series-category="waiting"]').click();
    await waitingCard.waitFor({state:"visible"});
    await waitingCard.locator("button[data-open-detail]").click();
    const modal = page.locator("#v11-detail-modal");
    await modal.waitFor({state:"visible"});
    await modal.locator("[data-close-modal]").click();

    // The weak one-way relation is available as a confirmation suggestion.
    // Opening the details reads it without changing series membership.
    await card(page,suggestion[1]).locator("button[data-open-detail]").click();
    await modal.waitFor({state:"visible"});
    const suggested = modal.locator(`[data-v11-series-target] option[value="anchor:${suggestion[0].id}"]`);
    assert.match(await suggested.textContent(),/^建議/u);
    await modal.locator("[data-close-modal]").click();

    const search = page.locator("#anime-list-search");
    await search.fill("完結篇");
    await page.locator("#anime-list-summary").getByText(/^顯示 1／/u).waitFor();
    await waitingCard.waitFor({state:"visible"});
    assert.equal(await page.locator("#list-backlog .anime-item").count(),0);
    await search.fill("");
    await page.locator("#anime-list-summary").getByText(new RegExp(`^顯示 ${backup[rowsKey].length - 1}／`,"u")).waitFor();
    assert.deepEqual(await inspect(page),snapshot);
}

async function checkWholeCollectionAudit(page, groupKey) {
    const [audit] = await Promise.all([page.waitForEvent("popup"),
        page.locator('#integration-preview-banner a[href="/category-audit/"]').click()]);
    await audit.waitForLoadState("domcontentloaded");
    const status = audit.locator("#audit-status");
    const stored = audit.locator("#audit-stored");
    const summary = audit.getByText(/上一版漏分 0 組，新版隔離重跑恢復 0 組/u);
    await stored.click();
    await status.getByText(/實際 App(?: DOM)? 驗收通過/u).waitFor();
    assert.match(await summary.innerText(), /實際 App 自動恢復 0 組，仍漏分 0 組/u);
    const waitingGroup = card(page,waiting).locator("xpath=ancestor::*[@data-groupkey][1]");
    await waitingGroup.evaluate(node => { node.dataset.groupkey = "synthetic-split-dom-key"; });
    try {
        await stored.click();
        await status.getByText(/1 組可信前後作未在實際 DOM 分成同一系列/u).waitFor();
        assert.match(await summary.innerText(), /實際 App 自動恢復 0 組，仍漏分 1 組/u);
    } finally {
        await waitingGroup.evaluate((node,key) => { node.dataset.groupkey = key; },groupKey);
        await audit.close();
    }
}

async function main() {
    const browser = await chromium.launch({channel:"msedge"});
    try {
        const context = await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
        const outside = [], writes = [], errors = [];
        context.on("response",response => { if (new URL(response.url()).origin !== origin) outside.push(response.url()); });
        context.on("request",request => { if (!["GET","HEAD"].includes(request.method()) || request.postData()) writes.push(request.method()); });
        context.on("page",page => page.on("pageerror",error => errors.push(error.message)));

        const page = await context.newPage();
        assert.equal((await page.goto(origin + "/",{waitUntil:"domcontentloaded"})).status(),200);
        await page.locator("#prepare").click();
        await page.locator("#status").getByText("離線資源已就緒",{exact:false}).waitFor({timeout:55000});
        await page.locator("#open-app").click();
        await page.waitForURL(origin + "/Anime/");
        await ready(page);
        await page.locator('[data-v11-page="data"]').click();
        await page.locator("#v11-import-file").setInputFiles({
            name:"synthetic-relation-chain-cases.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(backup))
        });
        await page.locator('[data-import-mode="merge"]').click();
        await page.locator("#toast-msg").getByText("匯入完成",{exact:false}).waitFor();
        const initial = await state(page);
        assertTracking(initial,{rows:backup[rowsKey],history:backup.watchHistory});
        await nav(page).click();
        const before = await inspect(page);
        await checkInteraction(page,before);
        await checkWholeCollectionAudit(page,before.keys[1]);
        assertTracking(await state(page),initial);

        await page.reload({waitUntil:"domcontentloaded"});
        await ready(page);
        assert.deepEqual(await inspect(page),before);
        const freshTab = await context.newPage();
        await page.close();
        await context.setOffline(true);
        const response = await freshTab.goto(origin + "/Anime/",{waitUntil:"domcontentloaded"});
        assert.equal(response.status(),200);
        assert.equal(response.fromServiceWorker(),true);
        await ready(freshTab);
        assert.deepEqual(await inspect(freshTab),before);
        await card(freshTab,waiting).waitFor({state:"visible"});
        assertTracking(await state(freshTab),initial);
        assert.deepEqual(outside,[]);
        assert.deepEqual(writes,[]);
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({origin,browser:browser.version(),release,restoredFamilies:[2,6],
            perCategory:before.groupSizes, waitingCardVisible:true, waitingLinkOperable:true,
            userFieldsAndHistoryPreserved:true, weakRelationSuggestion:true, search:true, offline:true,
            actualDomAudit:{alreadyGroupedInV5:2,incorrectGroupDetected:true},uploadRequests:0}));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
