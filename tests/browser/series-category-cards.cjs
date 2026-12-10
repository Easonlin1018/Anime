"use strict";

const assert = require("node:assert/strict");
const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const fixture = require("../../tools/integration-preview/fixture.cjs");

const origin = new URL(process.argv[2] || "http://127.0.0.1:43243").origin;
assert.match(origin, /^(?:http:\/\/127\.0\.0\.1:\d+|https:\/\/anime-series-storage-qa\.belovedquail1\.chatgpt\.site)$/u,
    "Run this synthetic data test only on the isolated integration preview.");

const rowsKey = "anime_list_v8_8";
const historyKey = "anime_tracker_watch_history_v1";
const categories = new Map([
    [103572, { category:"completed", watched:12 }],
    [109261, { category:"completed", watched:12 }],
    [131520, { category:"backlog", watched:0 }],
    [163327, { category:"review", watched:12, reviewWatched:2 }],
    [177191, { category:"watching", watched:3 }],
    [211709, { category:"waiting", watched:0 }]
]);
const unrelated = "合成獨立作品 望遠鏡";
const active = "合成獨立作品 星河連載";
const completed = [103572, 109261];
const upcoming = 211709;
const viewing = 177191;
const backup = {
    ...fixture,
    [rowsKey]: [
        ...fixture[rowsKey].map(row => ({ ...row, ...categories.get(row.anilistId) })),
        { id:"independent-waiting", title:unrelated, category:"waiting", categorySource:"manual", watched:0, episodes:12 },
        { id:"independent-watching", title:active, category:"watching", categorySource:"manual", watched:0, episodes:12 }
    ]
};

const card = (scope, id) => scope.locator(`.anime-item[data-anime-id="${id}"]`);
const syntheticCard = (scope, id) => card(scope, `synthetic-${id}`);
const section = (page, category) => page.locator(`#list-${category}`);

async function snapshot(page) {
    return page.evaluate(({ rowsKey, historyKey }) => ({
        rows:JSON.parse(localStorage.getItem(rowsKey)), history:JSON.parse(localStorage.getItem(historyKey))
    }), { rowsKey, historyKey });
}

async function appReady(page) {
    await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady, null, { timeout:25000 });
    await page.evaluate(() => window.animeUiReady);
    assert.equal(await page.locator('meta[name="anime-shell-release"]').getAttribute("content"), "series-storage-integration-19");
}

async function assertCategoryCards(page) {
    const waiting = section(page, "waiting");
    await syntheticCard(waiting, upcoming).waitFor({ state:"visible" });
    assert.match(await syntheticCard(waiting, upcoming).innerText(), /春夏秋冬/u);
    await card(waiting, "independent-waiting").getByText(unrelated).waitFor({ state:"visible" });
    await card(section(page, "watching"), "independent-watching").getByText(active).waitFor({ state:"visible" });

    const series = await syntheticCard(waiting, upcoming).evaluate(node => node.closest("[data-groupkey]").dataset.groupkey);
    const wrappers = page.locator(`[data-groupkey="${series}"][data-series-category]`);
    assert.deepEqual((await wrappers.evaluateAll(nodes => nodes.map(node => node.dataset.seriesCategory))).sort(),
        ["backlog", "completed", "review", "waiting"]);
    const assertMembers = async (category, ids) => {
        const group = section(page, category).locator(`[data-groupkey="${series}"]`);
        const current = await group.locator(".anime-item[data-anime-id]").evaluateAll(nodes => nodes.map(node => node.dataset.animeId).sort());
        assert.deepEqual(current, ids.map(id => `synthetic-${id}`).sort());
    };
    await assertMembers("waiting", [upcoming]);
    await assertMembers("completed", completed);
    await assertMembers("backlog", [131520]);
    await assertMembers("review", [163327]);
    assert.equal(await syntheticCard(page.locator('[data-v11-page-group="anime"]'), viewing).count(), 0);
    return series;
}

async function verifyNavigation(page, series) {
    const waiting = section(page, "waiting").locator(`[data-groupkey="${series}"]`);
    const seriesLink = (source, category) => source.locator(`[data-v11-series-link="anime"][data-series-category="${category}"]`);
    const completedLink = seriesLink(waiting, "completed");
    assert.match(await completedLink.innerText(), /已追完.*2 部/u);
    const target = decodeURIComponent((await completedLink.getAttribute("href")).slice(1));
    const group = page.locator(`[id="${target}"]`);
    assert.equal(await group.evaluate(node => Boolean(node.closest("#list-completed"))), true);
    await completedLink.click();
    assert.equal(await group.evaluate(node => node.open), true);
    for (const id of completed) await syntheticCard(group, id).waitFor({ state:"visible" });
    await seriesLink(group, "waiting").click();
    await waiting.locator('[data-v11-series-link="currently-watching"]').click();
    const watchPage = page.locator('[data-v11-page-group="currently-watching"]');
    await syntheticCard(watchPage, viewing).waitFor({ state:"visible" });
    assert.equal(await syntheticCard(watchPage, viewing).count(), 1);
    assert.equal(await syntheticCard(watchPage, upcoming).count(), 0);

    const back = syntheticCard(watchPage, viewing).locator("xpath=ancestor::*[@id][starts-with(@id,'watch-series-')]");
    await seriesLink(back, "waiting").click();
    await syntheticCard(waiting, upcoming).waitFor({ state:"visible" });
}

async function verifySearchAndFilter(page) {
    const search = page.locator("#anime-list-search");
    const waitCard = syntheticCard(section(page, "waiting"), upcoming);
    const filter = page.locator('[data-filter="status"]');
    await search.fill("春夏秋冬");
    await page.locator("#anime-list-summary").getByText(/^顯示 1／/u).waitFor();
    await waitCard.waitFor({ state:"visible" });
    assert.equal(await syntheticCard(section(page, "completed"), completed[0]).count(), 0);
    assert.equal(await card(section(page, "waiting"), "independent-waiting").count(), 0);
    await search.fill("");
    await card(section(page, "waiting"), "independent-waiting").waitFor({ state:"visible" });

    await page.locator("#collection-tools > summary").click();
    await page.locator(".v11-filter-panel summary").click();
    await filter.selectOption("waiting");
    await waitCard.waitFor({ state:"visible" });
    assert.equal(await page.locator('#list-completed .anime-item, #list-waiting [data-series-category="completed"][data-v11-series-link]').count(), 0);
    await search.fill(unrelated);
    await page.locator("#anime-list-summary").getByText(/^顯示 1／/u).waitFor();
    assert.equal(await waitCard.count(), 0);
    await card(section(page, "waiting"), "independent-waiting").waitFor({ state:"visible" });
    await search.fill("");
    await waitCard.waitFor({ state:"visible" });

    await page.reload({ waitUntil:"domcontentloaded" });
    await appReady(page);
    assert.equal(await filter.inputValue(), "waiting");
    await waitCard.waitFor({ state:"visible" });
    assert.equal(await syntheticCard(section(page, "completed"), completed[0]).count(), 0);
    await page.locator("#collection-tools > summary").click();
    await page.locator(".v11-filter-panel summary").click();
    await filter.selectOption("");
    await assertCategoryCards(page);
}

async function main() {
    const browser = await chromium.launch({ channel:"msedge" });
    try {
        const context = await browser.newContext({ isMobile:true, hasTouch:true, viewport:{ width:390, height:844 } });
        const externalResponses = [], writes = [], exceptions = [];
        context.on("request", request => {
            if (request.method() !== "GET" && request.method() !== "HEAD") writes.push(request.method());
        });
        context.on("response", response => {
            if (new URL(response.url()).origin !== origin) externalResponses.push(response.url());
        });
        context.on("page", page => page.on("pageerror", error => exceptions.push(error.message)));
        const page = await context.newPage();
        assert.equal((await page.goto(origin + "/", { waitUntil:"domcontentloaded" })).status(), 200);
        await page.locator("#prepare").click();
        await page.locator("#status").filter({ hasText:"離線資源已就緒" }).waitFor({ timeout:55000 });
        await page.locator("#open-app").click();
        await page.waitForURL(origin + "/Anime/");
        await appReady(page);
        await page.locator('[data-v11-page="data"]').click();
        await page.locator("#v11-import-file").setInputFiles({
            name:"synthetic-series-category-cards.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(backup))
        });
        await page.locator('[data-import-mode="merge"]').click();
        await page.locator("#toast-msg").filter({ hasText:"匯入完成" }).waitFor();
        const original = await snapshot(page);
        assert.equal(original.rows.length, backup[rowsKey].length);
        const previous = original.rows.find(row => row.anilistId === upcoming);
        assert.equal(previous.category, "waiting");
        assert.equal(previous.categorySource, "manual");
        assert.equal(previous.watched, 0);
        await page.locator('[data-v11-page="anime"]').click();
        const series = await assertCategoryCards(page);
        await verifyNavigation(page, series);
        await verifySearchAndFilter(page);
        assert.deepEqual(await snapshot(page), original);

        const reopened = await context.newPage();
        await page.close();
        await context.setOffline(true);
        const response = await reopened.goto(origin + "/Anime/", { waitUntil:"domcontentloaded" });
        assert.equal(response.status(), 200);
        assert.equal(response.fromServiceWorker(), true);
        await appReady(reopened);
        assert.equal(await assertCategoryCards(reopened), series);
        await verifyNavigation(reopened, series);
        assert.deepEqual(await snapshot(reopened), original);
        assert.deepEqual(externalResponses, []);
        assert.deepEqual(writes, []);
        assert.deepEqual(exceptions, []);
        console.log(JSON.stringify({ origin, browser:browser.version(), aniListWaitingCard:upcoming,
            categoryCards:true, seriesLinks:true, currentlyWatchingExclusive:true, search:true, categoryFilter:true,
            reload:true, offlineNewTab:true, originalDataPreserved:true, outsideResponses:0, uploadRequests:0 }));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
