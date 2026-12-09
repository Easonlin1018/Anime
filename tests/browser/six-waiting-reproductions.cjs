"use strict";

const assert = require("node:assert/strict");
const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const { backup, deleted, pairs, rowsKey, standaloneWaiting } = require("./fixtures/six-waiting-reproductions.cjs");

const { origin } = new URL(process.argv[2] || "http://127.0.0.1:43245/");
assert.match(origin, /^(?:http:\/\/127\.0\.0\.1:\d+|https:\/\/anime-series-storage-qa\.belovedquail1\.chatgpt\.site)$/u,
    "Use only an isolated integration preview for this synthetic-data test.");
const expectedRelease = "series-storage-integration-18";
const trackedFields = ["category","watched","categorySource","categoryManuallyEdited","note","favorite","rating","anilistId","deletedAt"];
const historyKey = "anime_tracker_watch_history_v1";

async function readHistoricalCards(page) {
    const response = await page.goto(origin + "/category-audit/", { waitUntil:"domcontentloaded" });
    assert.equal(response.status(), 200);
    return page.evaluate(({rows,key}) => new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.src = "/category-audit/renderer-legacy.html";
        const timeout = setTimeout(() => finish(Error("Timed out running the historical category renderer")), 15000);
        const channel = new MessageChannel();
        const finish = (error,value) => {
            clearTimeout(timeout);
            channel.port1.close();
            frame.remove();
            if (error) reject(error);
            else resolve(value);
        };
        channel.port1.onmessage = event => {
            if (event.data?.error) finish(Error(event.data.error));
            else if (Array.isArray(event.data?.cards)) finish(null,event.data);
            else finish(Error("No actual historical cards returned"));
        };
        frame.addEventListener("load", () =>
            frame.contentWindow.postMessage({ type:"ANIME_CATEGORY_AUDIT_RENDER", rows:rows[key] }, "*", [channel.port2]),
        { once:true });
        document.body.append(frame);
    }), {rows:backup,key:rowsKey});
}

async function readStorage(page) {
    return page.evaluate(({rowsKey,historyKey}) => ({
        rows:localStorage.getItem(rowsKey), history:localStorage.getItem(historyKey)
    }), {rowsKey,historyKey});
}

function assertProtectedStorage(snapshot, original) {
    assert.equal(snapshot.history,original.history);
    const expected = new Map(JSON.parse(original.rows).map(row => [row.id,row]));
    const actual = new Map(JSON.parse(snapshot.rows).map(row => [row.id,row]));
    assert.deepEqual([...actual.keys()].sort(),[...expected.keys()].sort());
    for (const [id,row] of expected) {
        for (const field of [...trackedFields,"currentEpisode","reviewWatched","notes",
            "seriesMembership","deletedFromCategory","lastWatchedAt"]) {
            assert.deepEqual(actual.get(id)[field],row[field],`${id} ${field}`);
        }
    }
}

async function liveAppReady(page) {
    await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady && window.AnimeLiveCategoryAudit);
    await page.evaluate(() => window.animeUiReady);
    assert.equal(await page.locator('[name="anime-shell-release"]').getAttribute("content"), expectedRelease);
}

const mainPage = '[data-v11-page="anime"]';

async function verifyWaitingCards(page, checkDetail = false) {
    const actual = await page.evaluate(() => {
        const waiting = document.getElementById("list-waiting");
        const cards = [...waiting.querySelectorAll(".anime-item[data-anime-id]")].map(card => ({
            id:card.dataset.animeId,
            visible:Boolean(card.getClientRects().length && !card.closest("details:not([open])")),
            detail:!!card.querySelector("button[data-open-detail]:not([disabled])"),
            meta:!!card.querySelector(".anime-meta"),
            controls:!!card.querySelector(".btn-group"),
            seriesKey:card.closest("[data-groupkey]")?.dataset.groupkey ?? null
        }));
        return { cards, legacyLinks:[...waiting.querySelectorAll("a")].filter(link => /系列查看\s+1\s+部/u.test(link.textContent)).length };
    });
    assert.equal(actual.legacyLinks, 0);
    assert.equal(actual.cards.length, pairs.length + 1);
    assert.ok(actual.cards.some(card => card.id === standaloneWaiting.id));
    assert.ok(!actual.cards.some(card => card.id === deleted.id));
    for (const { row,linkedByProviderEvidence } of pairs) {
        const [card] = actual.cards.filter(card => card.id === row.id);
        assert.ok(card?.visible && card.detail && card.meta && card.controls, String(row.anilistId));
        assert.equal(Boolean(card.seriesKey),linkedByProviderEvidence,String(row.anilistId));
        if (!checkDetail) continue;
        await page.locator(`#list-waiting .anime-item[data-anime-id="${row.id}"] button[data-open-detail]`).click();
        const detail = page.locator("#v11-detail-modal");
        await detail.waitFor({state:"visible"});
        await detail.locator("[data-close-modal]").click();
    }
    return actual.cards;
}

async function run() {
    const browser = await chromium.launch({ channel:"msedge" });
    try {
        const context = await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
        const outside = [], writes = [], errors = [];
        context.on("response",response => { if (new URL(response.url()).origin !== origin) outside.push(response.url()); });
        context.on("request",request => { if (!["GET","HEAD"].includes(request.method()) || request.postData()) writes.push(request.method()); });
        context.on("page",page => page.on("pageerror",error => errors.push(error.message)));
        const historicPage = await context.newPage();
        const historical = await readHistoricalCards(historicPage);
        assert.deepEqual(historical.cards.filter(card => card.category === "waiting").map(card => card.id),[standaloneWaiting.id]);
        await historicPage.close();

        const page = await context.newPage();
        assert.equal((await page.goto(origin + "/", {waitUntil:"domcontentloaded"})).status(),200);
        await page.locator("#prepare").click();
        await page.locator("#status").getByText("離線資源已就緒", {exact:false}).waitFor({timeout:55000});
        await page.locator("#open-app").click();
        await page.waitForURL(origin + "/Anime/");
        await liveAppReady(page);
        await page.locator('[data-v11-page="data"]').click();
        await page.locator("#v11-import-file").setInputFiles({
            name:"synthetic-six-waiting.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(backup))
        });
        await page.locator('[data-import-mode="merge"]').click();
        await page.locator("#toast-msg").getByText("匯入完成", {exact:false}).waitFor();
        const initial = await readStorage(page);
        const persisted = new Map(JSON.parse(initial.rows).map(row => [row.id,row]));
        assert.deepEqual(JSON.parse(initial.history),backup.watchHistory);
        assert.equal(persisted.get(deleted.id).deletedAt,deleted.deletedAt);
        for (const row of backup[rowsKey]) {
            for (const key of trackedFields) {
                if (row[key] !== undefined) assert.equal(persisted.get(row.id)[key],row[key],`${row.id} ${key}`);
            }
        }
        const projection = await page.evaluate(rows => {
            const V = window.AnimeTrackerV11;
            return V.projectAnimeSeries(rows).map(row => ({
                id:row.id, category:row.category, seriesKey:V.getAnimeSeriesKey(row)
            }));
        }, JSON.parse(initial.rows));
        const byId = new Map(projection.map(record => [record.id,record]));
        await page.locator(mainPage).click();
        const liveCards = await verifyWaitingCards(page,true);
        const finalTrace = pairs.map(({prior,row,linkedByProviderEvidence}) => {
            const [before] = historical.cards.filter(card => card.id === row.id);
            const [after] = liveCards.filter(card => card.id === row.id);
            const projected = byId.get(row.id);
            assert.equal(before?.category,prior.category,String(row.anilistId));
            assert.equal(projected?.category,row.category,String(row.anilistId));
            assert.equal(projected?.seriesKey === byId.get(prior.id)?.seriesKey,linkedByProviderEvidence,String(row.anilistId));
            assert.equal(after?.seriesKey,linkedByProviderEvidence ? projected.seriesKey : null,String(row.anilistId));
            return { id:row.id, anilistId:row.anilistId, raw:row.category, projected:projected.category, priorCategory:prior.category,
                legacyCardCategory:before.category, liveCardCategory:"waiting", liveCardDirect:after.visible, liveCardOperable:after.detail };
        });

        const genuine = await page.evaluate(() => window.AnimeLiveCategoryAudit.snapshot());
        assert.equal(genuine.version.verified,true);
        for (const {row} of pairs) {
            const cards = genuine.cards.filter(card => card.id === row.id);
            assert.equal(cards.length,1);
            assert.equal(cards[0].category,"waiting");
            assert.equal(cards[0].complete,true);
            assert.equal(cards[0].visible,true);
        }
        const [auditPage] = await Promise.all([page.waitForEvent("popup"),
            page.locator('#integration-preview-banner a[href="/category-audit/"]').click()]);
        await auditPage.waitForLoadState("domcontentloaded");
        const auditStatus = auditPage.locator("#audit-status");
        await auditPage.locator("#audit-stored").click();
        await auditStatus.getByText(/實際 App(?: DOM)? 驗收|無法完成分類稽核/u).waitFor();
        assert.match(await auditStatus.innerText(), /實際 App(?: DOM)? 驗收通過。/u);
        await page.evaluate(ids => {
            const replacements = ids.map(id => {
                const card = document.querySelector(`#list-waiting .anime-item[data-anime-id="${id}"]`);
                const marker = document.createComment("synthetic diagnostic canary");
                card.replaceWith(marker);
                return { card,marker };
            });
            window.restoreSyntheticWaiting = () => replacements.forEach(({card,marker}) => marker.replaceWith(card));
        }, pairs.map(({row}) => row.id));
        try {
            await auditPage.locator("#audit-stored").click();
            // Replaying the input still renders correctly. The actual App
            // lost six cards, so the overall verdict must fail nevertheless.
            await auditStatus.getByText(/實際 App 驗收|無法完成分類稽核/u).waitFor();
            assert.match(await auditStatus.innerText(), /實際 App 驗收失敗。DOM 有 6 項異常，6 張等待開播卡片/u);
            const replay = auditPage.locator("#audit-report section").filter({has:auditPage.getByRole("heading",{name:"新版隔離重跑"})});
            await replay.getByText("0 項異常",{exact:false}).waitFor();
            const activeDom = auditPage.locator("#audit-report section").filter({has:auditPage.getByRole("heading",{name:"實際 App DOM"})});
            for (const {row} of pairs) {
                assert.match(await activeDom.innerText(),new RegExp(String(row.anilistId),"u"));
            }
        } finally {
            await page.evaluate(() => window.restoreSyntheticWaiting());
        }
        await auditPage.close();
        assert.deepEqual(await readStorage(page),initial);

        await page.reload({waitUntil:"domcontentloaded"});
        await liveAppReady(page);
        const reloaded = await verifyWaitingCards(page);
        assert.deepEqual(reloaded,liveCards,"each waiting card has the same projected grouping on reload");
        const stabilized = await readStorage(page);
        assertProtectedStorage(stabilized,initial);
        const offline = await context.newPage();
        await page.close();
        await context.setOffline(true);
        const offlineResponse = await offline.goto(origin + "/Anime/", {waitUntil:"domcontentloaded"});
        assert.equal(offlineResponse.status(),200);
        assert.equal(offlineResponse.fromServiceWorker(),true);
        await liveAppReady(offline);
        assert.deepEqual(await verifyWaitingCards(offline),liveCards);
        assert.equal((await offline.evaluate(() => window.AnimeLiveCategoryAudit.version())).verified,true);
        assertProtectedStorage(await readStorage(offline),stabilized);
        assert.deepEqual(outside,[]);
        assert.deepEqual(writes,[]);
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({ origin,browser:browser.version(),historicalWaiting:1,liveWaiting:7,
            traces:finalTrace,escapedLinkOnly:6,missingCardsDetected:6,storageRetained:true,offline:true }));
    } finally {
        await browser.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
