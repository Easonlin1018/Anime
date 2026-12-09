"use strict";

const assert = require("node:assert/strict");
const { groups, expected, deleted, backup } = require("./fixtures/series-category-audit.cjs");

const rowsKey = "anime_list_v8_8";
const historyKey = "anime_tracker_watch_history_v1";
const categories = ["waiting", "completed", "watching", "backlog", "review", "currently-watching"];
const nav = name => `[data-v11-page="${name}"]`;

async function appReady(page, version) {
    await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady, null, { timeout:25000 });
    await page.evaluate(() => window.animeUiReady);
    assert.equal(await page.locator('meta[name="anime-shell-release"]').getAttribute("content"), version);
}

async function snapshot(page) {
    return page.evaluate(({ rowsKey, historyKey }) => ({
        rows:localStorage.getItem(rowsKey), history:localStorage.getItem(historyKey)
    }), { rowsKey, historyKey });
}

async function verifyImportedRecords(page) {
    const original = await snapshot(page);
    const stored = JSON.parse(original.rows);
    const baselineByID = new Map(backup[rowsKey].map(row => [row.id, row]));
    assert.deepEqual(stored.map(row => row.id).sort(), [...baselineByID.keys()].sort());
    for (const row of stored) {
        const input = baselineByID.get(row.id);
        for (const key of ["category","categorySource","categoryManuallyEdited","watched","currentEpisode","reviewWatched",
            "rating","note","favorite","anilistId","deletedAt"]) {
            if (input[key] !== undefined) assert.deepEqual(row[key], input[key], `${row.id} ${key}`);
        }
    }
    assert.equal(stored.find(row => row.id === deleted.id).category, "_deleted");
    assert.deepEqual(JSON.parse(original.history), backup.watchHistory);

    const projected = await page.evaluate(rows => window.AnimeTrackerV11.projectAnimeSeries(rows).map(row =>
        [row.id, window.AnimeTrackerV11.getAnimeSeriesKey(row), row.category]), stored);
    const projectedByID = new Map(projected.map(([id, key, category]) => [id, { key, category }]));
    for (const [id, originalRow] of baselineByID) assert.equal(projectedByID.get(id).category, originalRow.category, id);
    const componentKeys = groups.map(group => [...new Set(group.map(member => projectedByID.get(member.id).key))]);
    assert.ok(componentKeys.every(component => component.length === 1), JSON.stringify(componentKeys));
    assert.equal(new Set(componentKeys.flat()).size, groups.length, "unrelated same-title works must remain distinct");
    return { original, crossCategorySeries:groups.filter(group => new Set(group.map(row => row.category)).size > 1).length };
}

async function inspectDOM(page, expectedRows = expected) {
    // Read each physical card in every category and on the currently-watching
    // page. A link does not qualify as a card. Non-waiting details may be
    // collapsed by design; waiting cards must be visible without opening one.
    const displayed = await page.evaluate(categories => categories.flatMap(category => {
        const root = document.getElementById(category === "currently-watching" ? "v11-currently-list" : "list-" + category);
        const pageVisible = !root.closest("[data-v11-page-group]")?.hidden;
        return [...root.querySelectorAll(".anime-item[data-anime-id]")].map(card => ({
            id:card.dataset.animeId, category,
            hasControls:!!card.querySelector(".anime-display-title") && !!card.querySelector(".anime-meta")
                && !!card.querySelector(".btn-group"),
            visuallyHidden:pageVisible && card.getClientRects().length === 0,
            hiddenByGroup:!!card.closest("details.series-group:not([open])"),
            groupKey:card.closest("[data-groupkey]")?.dataset.groupkey ?? null
        }));
    }), categories);
    const expectedByID = new Map(expectedRows.map(row => [row.id, row]));
    const index = new Map();
    const counts = Object.fromEntries(categories.map(category => [category, { expected:0, rendered:0 }]));
    for (const possible of expectedRows) counts[possible.expected].expected++;
    const unexpected = [];
    for (const actual of displayed) {
        if (!index.has(actual.id)) index.set(actual.id, []);
        index.get(actual.id).push(actual);
        if (actual.hasControls) counts[actual.category].rendered++;
        if (!expectedByID.has(actual.id)) unexpected.push(actual);
    }
    const missing = [], duplicates = [], misplaced = [], hidden = [], incomplete = [];
    for (const [id, { anilistId, title, expected:category }] of expectedByID) {
        const record = { id, anilistId, title, expected:category };
        const matches = index.get(id) || [];
        if (!matches.length) missing.push(record);
        if (matches.length > 1) duplicates.push({ ...record, actual:matches.map(row => row.category) });
        for (const actual of matches) {
            if (actual.category !== category) misplaced.push({ ...record, actual:actual.category });
            if (!actual.hasControls) incomplete.push({ ...record, actual:actual.category });
            if (category === "waiting" && (actual.hiddenByGroup || actual.visuallyHidden)) {
                hidden.push({ ...record, actual:actual.category, groupKey:actual.groupKey });
            }
        }
    }
    return { counts, missing, duplicates, misplaced, hidden, incomplete, unexpected };
}

function expectZeroIssues(report, phase) {
    const { counts, ...issues } = report;
    assert.ok(Object.values(issues).every(list => list.length === 0), phase + "\n" + JSON.stringify(report, null, 2));
    for (const [category, { expected, rendered }] of Object.entries(counts)) {
        assert.equal(rendered, expected, phase + ": " + category);
    }
}

async function run(context, destination, { baseline = false, expectedRelease, browserVersion, capture = async () => {} } = {}) {
    const { origin, protocol } = new URL(destination);
    assert.match(origin, /^(?:http:\/\/127\.0\.0\.1:\d+|https:\/\/anime-series-storage-qa\.belovedquail1\.chatgpt\.site)$/u,
        "Run this synthetic data test only on the isolated integration preview.");
    const offOrigin = [], writes = [], errors = [];
    context.on("response", response => {
        if (new URL(response.url()).origin !== origin) offOrigin.push(response.url());
    });
    context.on("request", request => {
        if (!["GET","HEAD"].includes(request.method()) || request.postData()) writes.push(request.method());
    });
    context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
    try {
        const page = await context.newPage();
        const response = await page.goto(origin + "/", { waitUntil:"domcontentloaded" });
        assert.equal(response.status(), 200);
        const version = expectedRelease || (baseline ? "series-storage-integration-2" : protocol === "https:"
            ? "series-storage-integration-7" : response.headers()["x-anime-preview-release"]);
        assert.match(version ?? "", /^series-storage-integration-\d+$/u, "Preview release identity is required");
        await page.locator("#prepare").click();
        await page.locator("#status").getByText("離線資源已就緒", { exact:false }).waitFor({timeout:55000});
        await page.locator("#open-app").click();
        await page.waitForURL(origin + "/Anime/");
        await appReady(page, version);
        await page.locator(nav("data")).click();
        await page.locator("#v11-import-file").setInputFiles({
            name:"synthetic-series-category-audit.json",
            mimeType:"application/json",
            buffer:Buffer.from(JSON.stringify(backup))
        });
        await page.locator('[data-import-mode="merge"]').click();
        await page.locator("#toast-msg").getByText("匯入完成", { exact:false }).waitFor();
        const initial = await verifyImportedRecords(page);
        await page.locator(nav("anime")).click();
        const report = await inspectDOM(page);

        if (baseline) {
            const details = page.locator("#list-waiting details.series-group").first();
            await details.locator("summary").click();
            const afterCollapse = await inspectDOM(page);
            assert.equal(report.misplaced.length, 1);
            assert.equal(report.misplaced[0].id, "category-audit-b-3");
            assert.ok(afterCollapse.hidden.length >= 2);
            assert.deepEqual(await snapshot(page), initial.original);
            assert.deepEqual(offOrigin, []);
            assert.deepEqual(writes, []);
            assert.deepEqual(errors, []);
            return { origin, version, browser:browserVersion, crossCategorySeries:initial.crossCategorySeries,
                initial:report, afterCollapse };
        }

        expectZeroIssues(report, "full list");
        assert.equal(await page.locator("#list-waiting details.series-group").count(), 0);
        const search = page.locator("#anime-list-search");
        const sort = page.locator("#anime-list-sort");
        const filter = page.locator('[data-filter="status"]');
        for (const order of ["progress-asc","name","watching-first"]) {
            await sort.selectOption(order);
            expectZeroIssues(await inspectDOM(page), `sorting by ${order}`);
        }
        const openFilters = async () => {
            const tools = page.locator("#collection-tools:not([open]) > summary");
            if (await tools.count()) await tools.click();
            const filters = page.locator(".v11-filter-panel:not([open]) summary");
            if (await filters.count()) await filters.click();
        };
        await openFilters();
        for (const category of categories.filter(category => category !== "currently-watching")) {
            await filter.selectOption(category);
            expectZeroIssues(await inspectDOM(page, expected.filter(row =>
                [category,"currently-watching"].includes(row.expected))), `filter ${category}`);
        }

        const waiting = expected.filter(row => ["waiting","currently-watching"].includes(row.expected));
        await filter.selectOption("waiting");
        await search.fill("空白港灣");
        await page.locator("#anime-list-summary").getByText(/^顯示 1／/u).waitFor();
        expectZeroIssues(await inspectDOM(page, waiting.filter(row =>
            row.title === "空白港灣" || row.expected === "currently-watching")), "same-title search and waiting filter");
        await search.fill("");
        await page.locator("#anime-list-summary").getByText(/^顯示 6／/u).waitFor();
        await page.reload({ waitUntil:"domcontentloaded" });
        await appReady(page, version);
        assert.equal(await filter.inputValue(), "waiting");
        expectZeroIssues(await inspectDOM(page, waiting), "persisted waiting filter after refresh");
        await openFilters();
        await filter.selectOption("");
        await page.locator(nav("currently-watching")).click();
        await page.locator("#v11-currently-list [data-anime-id=category-audit-b-2]").first().waitFor({state:"visible"});
        expectZeroIssues(await inspectDOM(page), "standalone currently-watching");
        assert.deepEqual(await snapshot(page), initial.original);
        await capture(page, "currently-watching");

        await page.locator(nav("anime")).click();
        const [audit] = await Promise.all([page.waitForEvent("popup"),
            page.locator('#integration-preview-banner a[href="/category-audit/"]').click()]);
        await audit.waitForURL(origin + "/category-audit/");
        const auditResponse = await context.request.get(origin + "/category-audit/");
        assert.equal(auditResponse.status(), 200);
        assert.match(auditResponse.headers()["content-security-policy"], /connect-src 'none'/u);
        const status = audit.locator("#audit-status");
        const reportBody = audit.locator("#audit-report");
        await audit.locator("#audit-stored").click();
        await status.getByText(/實際 App(?: DOM)? 驗收通過。已核對 22 部有效作品/u).waitFor();
        assert.match(await reportBody.innerText(), /異常 0 → 0 項/u);
        assert.ok(await reportBody.getByText(/跨分類系列 5 組/u).count() >= 2);
        await audit.locator("#audit-file").setInputFiles({
            name:"synthetic-series-category-audit.json", mimeType:"application/json",
            buffer:Buffer.from(JSON.stringify(backup))
        });
        await audit.locator("#audit-backup").click();
        await status.getByText(/實際 App(?: DOM)? 驗收通過。已核對 22 部有效作品/u).waitFor();
        assert.match(await reportBody.innerText(), /等待開播的完整卡片 6 → 6 張/u);
        assert.deepEqual(await snapshot(audit), initial.original);
        await capture(audit, "collection-audit");
        await audit.close();

        const freshTab = await context.newPage();
        await page.close();
        await context.setOffline(true);
        const offlineResponse = await freshTab.goto(origin + "/Anime/", { waitUntil:"domcontentloaded" });
        assert.equal(offlineResponse.status(), 200);
        assert.equal(offlineResponse.fromServiceWorker(), true);
        await appReady(freshTab, version);
        expectZeroIssues(await inspectDOM(freshTab), "offline fresh tab");
        assert.deepEqual(await snapshot(freshTab), initial.original);
        assert.deepEqual(offOrigin, []);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
        await capture(freshTab, "offline-collection");
        return { origin, version, browser:browserVersion, crossCategorySeries:initial.crossCategorySeries,
            uniqueActiveRecords:expected.length, ...report, sort:true, search:true, categoryFilters:true, persistedFilter:true,
            auditBeforeAfter:"0→0", auditRealApp:true, auditFileAndStoredCopy:true, offline:true, rawStorageUnchanged:true,
            noRemoteRequests:true };
    } finally {
        await context.setOffline(false);
    }
}

async function main() {
    const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
    const browser = await chromium.launch({ channel:"msedge" });
    try {
        const context = await browser.newContext({ isMobile:true, hasTouch:true, viewport:{ width:390, height:844 } });
        const result = await run(context, process.argv[2] || "http://127.0.0.1:43245/", {
            baseline:process.argv.includes("--baseline"), browserVersion:browser.version()
        });
        console.log(JSON.stringify(result));
    } finally {
        await browser.close();
    }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });

module.exports = { appReady, run };
