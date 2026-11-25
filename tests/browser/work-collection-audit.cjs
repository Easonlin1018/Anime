"use strict";

// Reads the private source only on this machine. The browser gets a read-only
// copy in a fresh profile served by an explicitly allowed loopback origin.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const { chromium } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const raw = require("../../tools/integration-preview/raw-continuation-audit.js");
const category = require("../../tools/integration-preview/category-audit-model.js");
const relation = require("../../tools/integration-preview/series-relation-audit-model.js");
const oldCore = require("../../releases/series-storage-integration-5/v11-core.js");
const newCore = require("../../releases/series-storage-integration-6/v11-core.js");
const {normalize} = require("../../tools/integration-preview/provider-evidence.js");

const [backupPath, workPath, proofPath, beforeUrl, afterUrl, reportDir] = process.argv.slice(2);
assert.ok([backupPath,workPath,proofPath,beforeUrl,afterUrl,reportDir].every(Boolean),
    "Provide backup, Work evidence, public evidence, two loopback URLs, and a private report directory.");
const digest = value => createHash("sha256").update(value).digest("hex");
const readJson = filename => JSON.parse(fs.readFileSync(filename,"utf8").replace(/^\uFEFF/u,""));
const baseline = new URL(beforeUrl).origin, target = new URL(afterUrl).origin;
for (const origin of [baseline,target]) assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/u);
assert.notEqual(baseline,target);
const privateOutput = path.resolve(reportDir);
assert.equal(path.relative(path.resolve(__dirname,"../.."),privateOutput).startsWith(".."),true,
    "Private report must be outside the Git checkout");
const work = readJson(workPath);
const sourceBytes = fs.readFileSync(backupPath), sourceHash = digest(sourceBytes);
assert.equal(sourceHash,work.fileHashes.backup,"The backup does not match Work's pinned SHA-256");
const backup = JSON.parse(sourceBytes.toString("utf8").replace(/^\uFEFF/u,""));
const rowsKey = "anime_list_v8_8", historyKey = "anime_tracker_watch_history_v1";
const rows = backup[rowsKey];
const proof = normalize(readJson(proofPath));
const oldKeys = oldCore.projectAnimeSeries(rows).map(oldCore.getAnimeSeriesKey);
const original = raw.analyze(rows,{beforeKeys:oldKeys,providerEvidence:proof});
const expected = work.independentGraph;
const expectedIds = expected.candidates.map(group => group.chain.map(String).sort().join(",")).sort();
assert.equal(original.totals.candidates,expected.reciprocalComponents);
assert.equal(original.totals.beforeSplitCandidates,expected.splitCandidates);
assert.equal(original.totals.beforeSplitWorks,expected.candidateMembers);
assert.deepEqual(original.components.filter(group => group.before.split).map(group => group.mediaIds.slice().sort().join(",")).sort(),expectedIds);
assert.equal(rows.length,expected.active + expected.deleted);
const fields = {
    [rowsKey]:JSON.stringify(rows),
    [historyKey]:JSON.stringify(backup.watchHistory),
    anime_tracker_works_v1:JSON.stringify(backup.works),
    manga_read_history_v1:JSON.stringify(backup.manga_read_history_v1)
};

async function collect(browser, origin, withProof) {
    const context = await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
    let externalRequests = 0, externalResponses = 0;
    const nonReads = [], errors = [];
    context.on("request",request => {
        if (!["GET","HEAD"].includes(request.method()) || request.postData()) nonReads.push(request.method());
    });
    context.on("response",response => {
        if (response.url().startsWith("http") && new URL(response.url()).origin !== origin) externalResponses++;
    });
    context.on("page",page => page.on("pageerror",error => errors.push(error.message)));
    await context.route(/^https?:/u,route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        externalRequests++;
        return route.abort("blockedbyclient");
    });
    await context.addInitScript(({origin,fields}) => {
        if (location.origin !== origin || !location.pathname.startsWith("/Anime/")) return;
        const set = Storage.prototype.setItem;
        if (localStorage.getItem("anime_list_v8_8") === null) {
            for (const [key,value] of Object.entries(fields)) set.call(localStorage,key,value);
        }
        Object.defineProperty(navigator,"locks",{value:undefined});
        window.__workAuditWriteAttempts = 0;
        for (const method of ["setItem","removeItem","clear"]) {
            const existing = Storage.prototype[method];
            Storage.prototype[method] = function (...args) {
                if (this === localStorage) {
                    window.__workAuditWriteAttempts++;
                    throw new DOMException("Work audit clone is read only","QuotaExceededError");
                }
                return existing.apply(this,args);
            };
        }
    },{origin,fields});
    try {
        const home = await context.newPage();
        assert.equal((await home.goto(origin + "/",{waitUntil:"domcontentloaded"})).status(),200);
        if (withProof) {
            await home.locator("#provider-evidence").setInputFiles(proofPath);
            await home.locator("#provider-evidence-status").getByText(/已在這台裝置保存/u).waitFor();
        }
        await home.locator("#prepare").click();
        await home.locator("#status").getByText(/離線資源已就緒/u).waitFor({timeout:55000});
        await home.locator("#open-app").click();
        async function measure(page) {
            await page.waitForFunction(() => navigator.serviceWorker.controller && window.animeUiReady && window.AnimeLiveCategoryAudit);
            await page.evaluate(() => window.animeUiReady);
            const { snapshot, stored, togglesBefore, togglesAfter, attempts } = await page.evaluate(async keys => {
                const toggles = () => [...document.querySelectorAll("details.series-group")].map(group => [group.id,group.open]);
                const before = toggles();
                const snapshot = await window.AnimeLiveCategoryAudit.snapshot();
                return { snapshot, stored:Object.fromEntries(keys.map(key => [key,localStorage.getItem(key)])),
                    togglesBefore:before,togglesAfter:toggles(),attempts:window.__workAuditWriteAttempts };
            },Object.keys(fields));
            assert.equal(snapshot.version.verified,true,JSON.stringify(snapshot.version.errors));
            for (const [key,value] of Object.entries(fields)) {
                assert.ok(stored[key] === value,"Read-only copy changed at " + key);
            }
            assert.equal(digest(JSON.stringify(snapshot.rows)),digest(JSON.stringify(rows)));
            assert.deepEqual(togglesBefore,togglesAfter);
            return {version:snapshot.version, cards:snapshot.cards, expanded:snapshot.expandedCards, trace:snapshot.trace,
                filters:snapshot.filters, proofSha:snapshot.providerProof?.sha256 || null, attempts,
                hashes:Object.fromEntries(Object.entries(stored).map(([key,value])=>[key,digest(value)]))};
        }
        const initial = await measure(home);
        if (withProof) {
            const [audit] = await Promise.all([home.waitForEvent("popup"),
                home.locator('#integration-preview-banner a[href="/category-audit/"]').click()]);
            await audit.waitForLoadState("domcontentloaded");
            await audit.locator("#audit-stored").click();
            const report = audit.locator("#raw-continuation-report");
            const summary = new RegExp(`原始雙向候選 ${expected.reciprocalComponents} 組。上一版拆組 ${expected.splitCandidates} 組、${expected.candidateMembers} 部。新版投影仍拆組 0 組`,"u");
            await report.getByText(summary).waitFor();
            await audit.locator("#audit-status").getByText(/實際 App DOM 驗收通過.*系列完整性待核實/u).waitFor();
            await audit.close();
        }
        await home.reload({waitUntil:"domcontentloaded"});
        const reloaded = await measure(home);
        const offline = await context.newPage();
        await home.close();
        await context.setOffline(true);
        const response = await offline.goto(origin + "/Anime/",{waitUntil:"domcontentloaded"});
        assert.equal(response.status(),200);
        assert.equal(response.fromServiceWorker(),true);
        const reopened = await measure(offline);
        for (const replay of [reloaded,reopened]) {
            const cardFingerprint = views => views.expanded.map(card =>
                [card.id,card.category,card.seriesKey,card.complete,card.operable,card.visible].join("|")).sort();
            assert.deepEqual(cardFingerprint(replay),cardFingerprint(initial));
            assert.deepEqual(replay.hashes,initial.hashes);
            assert.equal(replay.proofSha,initial.proofSha);
        }
        assert.equal(externalResponses,0);
        assert.deepEqual(nonReads,[]);
        assert.deepEqual(errors,[]);
        return {...initial,reloadMatched:true,offlineMatched:true,blockedExternalRequests:externalRequests,
            blockedWrites:[initial.attempts,reloaded.attempts,reopened.attempts]};
    } finally { await context.close(); }
}

function summarize(view, core) {
    const models = category.audit(rows,view.cards,{core,expandedCards:view.expanded});
    const trace = new Map(view.trace.map(work => [work.id,work]));
    const graph = core.describeAnimeSeriesProjection(rows).relationAudit;
    const splits = relation.analyze(rows,graph,{before:view.expanded,after:view.expanded,live:view.expanded},
        {projectedKeys:rows.map(work => trace.get(String(work.id))?.seriesKey)});
    const cardMap = new Map(), expandedMap = new Map();
    for (const [set, map] of [[view.cards,cardMap],[view.expanded,expandedMap]]) {
        for (const card of set) {
            if (!map.has(card.id)) map.set(card.id,[]);
            map.get(card.id).push(card);
        }
    }
    const perWork = rows.map(row => {
        const id = String(row.id), before = cardMap.get(id) || [], after = expandedMap.get(id) || [];
        return {id,anilistId:row.anilistId ?? null,title:row.title,originalCategory:row.category,
            deleted:Boolean(row.deletedAt || row.category === "_deleted"),originalSeriesKey:row.seriesKey || null,
            projectedSeriesKey:trace.get(id)?.seriesKey || null,before,after};
    });
    return {models,splits,perWork};
}

async function main() {
    const browser = await chromium.launch({channel:"msedge"});
    try {
        // Phase 1 reads v5 directly and keeps the Work baseline even if the new run fails.
        const before = await collect(browser,baseline,false);
        const beforeResult = summarize(before,oldCore);
        const sourceHashes = { backup:sourceHash,work:digest(fs.readFileSync(workPath)),publicEvidence:digest(fs.readFileSync(proofPath)) };
        assert.equal(newCore.configureAnimeContinuationEvidence(proof),proof.entries.length);
        const after = await collect(browser,target,true);
        const afterResult = summarize(after,newCore);
        const projectAfter = newCore.projectAnimeSeries(rows).map(newCore.getAnimeSeriesKey);
        const domKeys = afterResult.perWork.map(work => work.after.length === 1 ? work.after[0].seriesKey : null);
        const projection = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:projectAfter,providerEvidence:proof});
        const dom = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:domKeys,providerEvidence:proof});
        const targetGroups = dom.components.filter(group => group.before.split);
        assert.equal(after.proofSha,sourceHashes.publicEvidence);
        assert.equal(afterResult.models.totals.active,expected.active);
        assert.equal(afterResult.models.totals.deleted,expected.deleted);
        assert.equal(afterResult.models.totals.actual,expected.active);
        assert.deepEqual(Object.fromEntries(afterResult.models.counts.map(entry=>[entry.category,entry.actual])),
            work.expectedDisplayCounts);
        assert.equal(afterResult.models.totals.errors,0,JSON.stringify(afterResult.models.issues.map(issue=>[issue.anilistId,issue.type])));
        assert.equal(afterResult.splits.incorrectMerges.length,0);
        assert.equal(afterResult.splits.stillSplit.length,0);
        assert.equal(targetGroups.filter(group => group.after.status === "grouped").length,expected.splitCandidates);
        assert.ok(targetGroups.every(group => group.pairs.every(pair => pair.status === "verified" && pair.publicReciprocal)));
        assert.equal(afterResult.perWork.filter(work => work.deleted && work.after.length).length,0);
        assert.equal(digest(fs.readFileSync(backupPath)),sourceHash);
        assert.deepEqual(before.hashes,after.hashes);
        const report = {sourceHashes,browser:browser.version(),phase1:original.totals,
            projected:projection,dom,baseline:{...before,...beforeResult},verified:{...after,...afterResult},
            protectedSourceUnchanged:true,iPhoneSafariVerified:false};
        fs.mkdirSync(privateOutput,{recursive:true});
        fs.writeFileSync(path.join(privateOutput,"work-collection-dom-report.json"),JSON.stringify(report,null,2));
        const clean = value => String(value ?? "—").replace(/\|/g,"\\|").replace(/\r?\n/g," ");
        const cardsLine = work => work.after.map(card => `${card.category} / ${card.seriesKey || "獨立"} / ${card.complete && card.visible && card.operable ? "可操作" : "異常"}`).join("、") || "無卡片";
        const markdown = [
            "# 真實收藏唯讀驗收",
            "",
            `來源備份 SHA-256 \`${sourceHash}\`，驗收前後相同。Chrome 引擎環境為 Edge ${browser.version()}。iPhone Safari 尚未實測。`,
            "",
            `候選清冊 v5 為 ${original.totals.candidates} 組，${original.totals.beforeSplitCandidates} 組拆分共 ${original.totals.beforeSplitWorks} 部。原有 10 組在 v6 實際 DOM 同組 ${targetGroups.filter(group=>group.after.status==="grouped").length} 組。`,
            "",
            `有效作品 ${afterResult.models.totals.active}、完整實際卡片 ${afterResult.models.totals.actual}、刪除標記 ${afterResult.models.totals.deleted}。分類或卡片異常 ${afterResult.models.totals.errors}、誤併 ${afterResult.splits.incorrectMerges.length}。`,
            "",
            ...afterResult.models.counts.map(group => `- ${group.category}，預期 ${group.expected} 張、實際 ${group.actual} 張`),
            "",
            "## Work 的十組候選",
            ...targetGroups.flatMap(group => ["",`### ${group.mediaIds.join("、")}`,`投影有 ${group.before.seriesKeys.length} 個舊鍵，實際 DOM ${group.after.seriesKeys.length} 個新鍵。證據狀態 ${group.after.status}。`,
                ...group.pairs.map(pair => `- ${dom.members[pair.left].mediaId}／${dom.members[pair.right].mediaId}，${pair.status}，${pair.reason}`)]),
            "",
            "## 全部有效作品 DOM",
            "",
            "| AniList | 原始分類 | v5 投影鍵 | v5 卡片數與位置 | v6 投影鍵 | v6 卡片數與位置 |",
            "|---|---|---|---|---|---|",
            ...afterResult.perWork.flatMap((work,index) => {
                if (work.deleted) return [];
                const old = beforeResult.perWork[index];
                return [[work.anilistId,work.originalCategory,old.projectedSeriesKey,`${old.after.length}：${cardsLine(old)}`,
                    work.projectedSeriesKey,`${work.after.length}：${cardsLine(work)}`].map(clean).reduce((line,value)=>line+" "+value+" |","|")];
            }),
            "",
            "## 待核實",
            "",
            ...dom.components.filter(group => group.pairs.some(pair=>pair.status==="pending")).map(group =>
                `- ${group.mediaIds.join("、")}，部分關聯證據不足，${[...new Set(group.pairs.filter(pair=>pair.status==="pending").map(pair=>pair.reason))].join("、")}`),
            ...dom.oneWay.map(pair => `- ${dom.members[pair.left].mediaId}／${dom.members[pair.right].mediaId}，原始備份只有單向關聯`),
            "",
            "## 資料完整性",
            "",
            ...Object.entries(after.hashes).map(([key,hash]) => `- \`${key}\`，v5／v6／重新整理／離線重開皆為 \`${hash}\``),
            ""
        ].join("\n");
        fs.writeFileSync(path.join(privateOutput,"work-collection-dom-report.md"),markdown);
        console.log(JSON.stringify({browser:browser.version(),sourceHash,phase1:original.totals,restored:targetGroups.length,
            actualCards:afterResult.models.totals.actual,categories:afterResult.models.counts,errors:afterResult.models.totals.errors,
            groupedWithPendingEvidence:dom.components.filter(group=>group.pairs.some(pair=>pair.status==="pending")).length,
            oneWay:dom.oneWay.length,offline:true,protectedSourceUnchanged:true,reportDir:privateOutput}));
    } finally { await browser.close(); }
}

main().catch(error => {console.error(error); process.exitCode=1;});
