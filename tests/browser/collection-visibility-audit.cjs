"use strict";

const assert = require("node:assert/strict");
const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const { backup, rowsKey, families } = require("./fixtures/relation-chain-cases.cjs");
const { origin } = new URL(process.argv[2] || "http://127.0.0.1:43261/");
assert.match(origin, /^(?:http:\/\/127\.0\.0\.1:\d+|https:\/\/anime-series-storage-qa\.belovedquail1\.chatgpt\.site)$/u,
    "Only a disposable context on the isolated preview is allowed.");
const historyKey = "anime_tracker_watch_history_v1";
const testRelease = "series-storage-integration-11";
const pairIds = [178789, 217434];
const cake = families[0];
const romance = families[1];
const romanceWaiting = romance.find(row => row.category === "waiting");

// AniList confirms these two external IDs are adjacent TV installments.
// The local IDs, identical display title, notes and categories are synthetic.
const at = "2026-11-14T12:00:00.000Z";
const mushoku = pairIds.map((anilistId,index) => ({
    id:"visibility-audit-" + anilistId, anilistId, source:"anilist", sourceId:String(anilistId),
    title:"無職轉生 第三季", titleManuallyEdited:true, groupTitle:"無職轉生", format:"TV",
    category:index ? "waiting" : "completed", categorySource:"manual", categoryManuallyEdited:true,
    rating:index ? null : 8, notes:"分類稽核測試筆記", watched:index ? 0 : 12, episodes:12, totalEpisodes:12,
    createdAt:at, updatedAt:at, year:index ? 2027 : 2026,
    startDate:index ? {year:2027} : {year:2026,month:7,day:4},
    relations:[{relationType:index ? "PREQUEL" : "SEQUEL", node:{
        id:pairIds[1-index], type:"ANIME", format:"TV"
    }}]
}));
const fixture = { ...backup, [rowsKey]:[...backup[rowsKey], ...mushoku] };
const active = fixture[rowsKey].filter(row => !row.deletedAt && row.category !== "_deleted");
const card = (page,id) => page.locator(`.anime-item[data-anime-id="${id}"]`);
const series = (page,id) => card(page,id).locator("xpath=ancestor::*[@data-groupkey][1]");
const rawStorage = page => page.evaluate(({rowsKey,historyKey}) =>
    [localStorage.getItem(rowsKey),localStorage.getItem(historyKey)], {rowsKey,historyKey});
const groupState = page => page.locator("details.series-group").evaluateAll(groups =>
    groups.map(group => [group.id,group.open]));

async function openReport(page) {
    const [audit] = await Promise.all([
        page.waitForEvent("popup"),
        page.locator('#integration-preview-banner a[href="/category-audit/"]').click()
    ]);
    await audit.waitForLoadState("domcontentloaded");
    return audit;
}

async function scan(audit, verdict) {
    await audit.locator("#audit-stored").click();
    const status = audit.locator("#audit-status");
    await status.getByText(/實際 App(?: DOM)? 驗收|無法完成分類稽核/u).waitFor({timeout:45000});
    assert.match(await status.innerText(),verdict);
    return audit.locator("#audit-report");
}

async function perturb(page, audit, scenario, id, contextId) {
    await page.evaluate(({scenario,id,contextId}) => {
        const locate = id => document.querySelector(`.anime-item[data-anime-id="${id}"]`);
        const node = locate(id);
        if (!node) throw Error("Scenario card missing");
        const marker = document.createComment("synthetic audit perturbation");
        switch (scenario) {
            case "waiting-collapse": {
                const details = document.createElement("details");
                details.className = "series-group";
                const summary = document.createElement("summary");
                summary.textContent = "Synthetic waiting collapse";
                node.before(details);
                details.append(summary,node);
                window.restoreAuditPerturbation = () => { details.before(node); details.remove(); };
                break;
            }
            case "missing":
                node.replaceWith(marker);
                window.restoreAuditPerturbation = () => marker.replaceWith(node);
                break;
            case "hidden":
                node.style.display = "none";
                window.restoreAuditPerturbation = () => { node.style.removeProperty("display"); };
                break;
            case "disabled": {
                const details = node.querySelector("button[data-open-detail]");
                details.disabled = true;
                window.restoreAuditPerturbation = () => { details.disabled = false; };
                break;
            }
            case "duplicate": {
                const clone = node.cloneNode(true);
                node.after(clone);
                window.restoreAuditPerturbation = () => clone.remove();
                break;
            }
            case "misplaced":
                node.before(marker);
                document.getElementById("list-completed").appendChild(node);
                window.restoreAuditPerturbation = () => marker.replaceWith(node);
                break;
            case "split": {
                const group = node.closest("[data-groupkey]");
                const original = group.dataset.groupkey;
                group.dataset.groupkey = "synthetic-unexpected-split";
                window.restoreAuditPerturbation = () => { group.dataset.groupkey = original; };
                break;
            }
            case "merge": {
                const sourceGroup = node.closest("[data-groupkey]");
                const targetGroup = locate(contextId).closest("[data-groupkey]");
                const members = [...sourceGroup.querySelectorAll(".anime-item")];
                const originMarkers = members.map(() => document.createComment("synthetic merge position"));
                members.forEach((member,index) => {
                    member.before(originMarkers[index]);
                    targetGroup.querySelector(".series-content").appendChild(member);
                });
                window.restoreAuditPerturbation = () => members.forEach((member,index) => originMarkers[index].replaceWith(member));
                break;
            }
            default: throw Error("Unknown test scenario");
        }
    },{scenario,id,contextId});
    try {
        const report = await scan(audit,/實際 App 驗收失敗/u);
        const heading = { "waiting-collapse":"等待開播原始畫面異常", missing:"卡片缺失或重複", hidden:"展開後的顯示或操作異常", disabled:"展開後的顯示或操作異常",
            duplicate:"卡片缺失或重複", misplaced:"分類錯置", split:"真正漏分", merge:"錯誤合併" }[scenario];
        // Match the report section that contains both its heading and the
        // relevant record, not merely another occurrence outside that section.
        const section = report.locator("details").filter({has:audit.locator("summary").filter({hasText:heading})})
            .filter({hasText:id}).first();
        await section.waitFor({state:"attached"});
        assert.match(await section.textContent(),new RegExp(id,"u"));
    } finally {
        await page.evaluate(() => window.restoreAuditPerturbation());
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
        await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady && window.AnimeLiveCategoryAudit);
        await page.evaluate(() => window.animeUiReady);
        assert.equal(await page.locator('[name="anime-shell-release"]').getAttribute("content"),testRelease);
        await page.locator('[data-v11-page="data"]').click();
        await page.locator("#v11-import-file").setInputFiles({
            name:"synthetic-collection-visibility-audit.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(fixture))
        });
        await page.locator('[data-import-mode="merge"]').click();
        await page.locator("#toast-msg").getByText("匯入完成",{exact:false}).waitFor();
        await page.locator('[data-v11-page="anime"]').click();
        const initialStorage = await rawStorage(page);
        const stored = JSON.parse(initialStorage[0]);
        assert.deepEqual(stored.filter(row => pairIds.includes(row.anilistId)).map(row => [row.id,row.anilistId,row.category]).sort(),
            mushoku.map(row => [row.id,row.anilistId,row.category]).sort());
        assert.equal(await card(page,mushoku[0].id).count(),1);
        assert.equal(await card(page,mushoku[1].id).count(),1);
        const pairKeys = await Promise.all(mushoku.map(row => series(page,row.id).getAttribute("data-groupkey")));
        assert.ok(pairKeys[0]);
        assert.equal(pairKeys[0],pairKeys[1]);
        await page.locator("details.series-group").evaluateAll(groups => { for (const group of groups) group.open = false; });
        const originalGroups = await groupState(page);
        assert.ok(originalGroups.length >= 2 && originalGroups.every(([,open]) => !open));
        assert.equal(await card(page,cake[0].id).isVisible(),false);

        const audit = await openReport(page);
        const report = await scan(audit,/實際 App(?: DOM)? 驗收通過/u);
        for (const heading of ["正常分組","正常收合","正常跨分類","真正漏分","錯誤合併","分類錯置","卡片缺失或重複"]) {
            assert.match(await report.textContent(),new RegExp(heading,"u"));
        }
        const clean = await page.evaluate(() => window.AnimeLiveCategoryAudit.snapshot());
        assert.equal(clean.auditProtocol,3);
        assert.equal(clean.expansionVerified,true);
        assert.equal(clean.expandedCards.length,active.length);
        assert.ok(clean.expandedCards.every(card => card.visible && card.complete && card.operable));
        const closedCard = clean.cards.find(card => card.id === cake[0].id);
        assert.equal(closedCard.visible,false);
        assert.equal(closedCard.hiddenBy,"closed-series");
        const liveReport = report.locator("section").filter({has:audit.getByRole("heading",{name:"實際 App DOM",exact:true})});
        const collapsed = liveReport.locator("details").filter({has:audit.locator("summary").filter({hasText:"正常收合"})});
        const collapsedCount = clean.cards.filter(card => card.hiddenBy === "closed-series").length;
        assert.equal(await collapsed.locator("li").count(),collapsedCount);
        assert.match(await collapsed.textContent(),/展開後可見且可操作/u);
        assert.deepEqual(await groupState(page),originalGroups);
        assert.equal(await card(page,cake[0].id).isVisible(),false);
        assert.ok(clean.expandedCards.some(card => card.id === mushoku[1].id && card.category === "waiting"));
        assert.ok(clean.expandedCards.some(card => card.id === mushoku[0].id && card.category === "completed"));
        for (const [scenario,id,contextId] of [
            ["missing",cake[0].id], ["hidden",cake[0].id], ["disabled",cake[0].id], ["duplicate",mushoku[1].id],
            ["waiting-collapse",mushoku[1].id], ["misplaced",mushoku[1].id], ["split",romanceWaiting.id], ["merge",cake[0].id,romance[0].id]
        ]) {
            await perturb(page,audit,scenario,id,contextId);
            assert.deepEqual(await groupState(page),originalGroups,scenario);
            assert.deepEqual(await rawStorage(page),initialStorage,scenario);
        }
        await scan(audit,/實際 App(?: DOM)? 驗收通過/u);
        assert.deepEqual(await rawStorage(page),initialStorage);
        assert.deepEqual(outside,[]);
        assert.deepEqual(writes,[]);
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({origin,browser:browser.version(),activeWorks:active.length,
            collapsedGroups:originalGroups.length, normallyCollapsedCards:collapsedCount, preservedToggles:true, distinctAniListIds:pairIds,
            sameSeriesKey:pairKeys[0], testedScenarios:["after-expansion missing","after-expansion hidden",
                "inoperative","duplicate","hidden waiting before expansion","incorrect category","split","incorrect merge"], userDataWrites:0, remoteRequests:0}));
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
