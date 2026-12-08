"use strict";

// Reads the private source only on this machine. The browser gets a read-only
// copy in a fresh profile served by an explicitly allowed loopback origin.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const raw = require("../../tools/integration-preview/raw-continuation-audit.js");
const category = require("../../tools/integration-preview/category-audit-model.js");
const relation = require("../../tools/integration-preview/series-relation-audit-model.js");
const {normalize} = require("../../tools/integration-preview/provider-evidence.js");

const args = process.argv.slice(2);
const [backupPath, workPath, proofPath, beforeUrl, afterUrl, reportDir, previousUrl,
    candidateRelease, candidateSha, ...comparisonOptions] = args;
assert.ok([backupPath,workPath,proofPath,beforeUrl,afterUrl,reportDir,previousUrl].every(Boolean),
    "Provide backup, Work evidence, public evidence, v5 loopback URL, candidate loopback URL, private report directory, and comparison loopback URL.");
assert.ok([7,9,10,11].includes(args.length),
    "For a newer candidate, append its release and full Git SHA. The comparison then uses v7.");
const optionCounts = new Map();
for (const option of comparisonOptions) {
    const match = /^--(allow-unproven-legacy-splits|expect-public-evidence-additions)=([1-9][0-9]*)$/u.exec(option);
    assert.ok(match, "Use --allow-unproven-legacy-splits=N or --expect-public-evidence-additions=N with a positive integer.");
    const [,name,value] = match;
    const count = Number(value);
    assert.ok(!optionCounts.has(name) && Number.isSafeInteger(count), "Each expected count must be specified at most once and within the supported range.");
    optionCounts.set(name,count);
}
const expectedLegacySplits = optionCounts.get("allow-unproven-legacy-splits") ?? 0;
const expectedPublicEvidenceAdditions = optionCounts.get("expect-public-evidence-additions") ?? 0;
const repo = path.resolve(__dirname,"../..");
const releasePrefix = "series-storage-integration-";
const releases = {
    baseline:releasePrefix + "5",
    comparison:releasePrefix + (candidateRelease ? "7" : "6"),
    candidate:candidateRelease ?? releasePrefix + "7"
};
if (args.length >= 9) {
    assert.match(candidateRelease,/^series-storage-integration-(?:[89]|[1-9][0-9]+)$/u,
        "An explicit candidate must be newer than the pinned v7 comparison.");
    assert.match(candidateSha,/^[0-9a-f]{40}$/u,"An explicit candidate requires its full Git SHA.");
    const checkoutSha = execFileSync("git",["rev-parse","HEAD"],{cwd:repo,encoding:"utf8"}).trim();
    assert.equal(checkoutSha,candidateSha,"Run the audit from the exact candidate checkout.");
}
const releaseLabel = release => release.replace(releasePrefix,"v");
const [beforeLabel,comparisonLabel,candidateLabel] = Object.values(releases).map(releaseLabel);
const digest = value => createHash("sha256").update(value).digest("hex");
const readJson = filename => JSON.parse(fs.readFileSync(filename,"utf8").replace(/^\uFEFF/u,""));
const baseline = new URL(beforeUrl).origin, target = new URL(afterUrl).origin, previous = new URL(previousUrl).origin;
const origins = new Set([baseline,target,previous]);
assert.equal(origins.size,3);
for (const origin of origins) assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/u);
const privateOutput = path.resolve(reportDir);
assert.equal(path.relative(repo,privateOutput).startsWith(".."),true,
    "Private report must be outside the Git checkout");
const loadCore = release => require(`../../releases/${release}/v11-core.js`);
const oldCore = loadCore(releases.baseline);
const previousCore = loadCore(releases.comparison);
const newCore = loadCore(releases.candidate);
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

async function collect(browser, origin, release, {withProof = false, inspectReport = false, expectedSha} = {}) {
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
        const response = await home.goto(origin + "/",{waitUntil:"domcontentloaded"});
        assert.equal(response.status(),200);
        if (expectedSha) assert.equal(response.headers()["x-anime-preview-commit"],expectedSha);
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
            assert.equal(snapshot.version.shell,release);
            if (expectedSha) assert.equal(snapshot.version.revision,expectedSha);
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
        let auditStatus = null;
        if (inspectReport) {
            const [audit] = await Promise.all([home.waitForEvent("popup"),
                home.locator('#integration-preview-banner a[href="/category-audit/"]').click()]);
            await audit.waitForLoadState("domcontentloaded");
            await audit.locator("#audit-stored").click();
            const report = audit.locator("#raw-continuation-report");
            const summary = new RegExp(`原始雙向候選 ${expected.reciprocalComponents} 組。上一版拆組 \\d+ 組、\\d+ 部。新版投影仍拆組 0 組`,"u");
            await report.getByText(summary).waitFor();
            auditStatus = await audit.locator("#audit-status").innerText();
            await audit.close();
        }
        await home.reload({waitUntil:"domcontentloaded"});
        const reloaded = await measure(home);
        const offline = await context.newPage();
        await home.close();
        await context.setOffline(true);
        const offlineResponse = await offline.goto(origin + "/Anime/",{waitUntil:"domcontentloaded"});
        assert.equal(offlineResponse.status(),200);
        assert.equal(offlineResponse.fromServiceWorker(),true);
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
        return {...initial,auditStatus,reloadMatched:true,offlineMatched:true,blockedExternalRequests:externalRequests,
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

function keysFromDom(view) {
    return view.perWork.map(work => work.after.length === 1 ? work.after[0].seriesKey : null);
}

function groupingPairs(view) {
    const byGroup = new Map();
    for (const work of view.perWork) {
        if (work.deleted || work.after.length !== 1 || !work.after[0].seriesKey) continue;
        const key = work.after[0].seriesKey;
        if (!byGroup.has(key)) byGroup.set(key,[]);
        byGroup.get(key).push(work);
    }
    const pairs = new Map();
    for (const group of byGroup.values()) {
        for (let left = 0; left < group.length; left++) {
            for (const right of group.slice(left + 1)) {
                const members = [group[left],right];
                pairs.set(JSON.stringify(members.map(work => work.id).sort()),
                    members.map(({id,anilistId,title}) => ({id,anilistId,title})));
            }
        }
    }
    return pairs;
}

function compareGrouping(from, to) {
    const before = groupingPairs(from), after = groupingPairs(to);
    const only = (left,right) => [...left].filter(([key]) => !right.has(key)).map(([,pair]) => pair);
    return { before:before.size, after:after.size, dropped:only(before,after), added:only(after,before) };
}

function corroboratePairs(pairs, independentAudit, evidence) {
    const reverseType = { PREQUEL:"SEQUEL", SEQUEL:"PREQUEL", PARENT:"SIDE_STORY",
        SIDE_STORY:"PARENT", ALTERNATIVE:"ALTERNATIVE" };
    const byMedia = new Map(evidence.entries.map(entry => [String(entry.id),entry]));
    const members = new Map(independentAudit.members.map(member => [member.id,member]));
    const blocked = new Set(independentAudit.members.filter(member => !member.deleted && member.identity.status === "blocked")
        .flatMap(member => member.mediaIds));
    const links = new Map();
    function add(from,to,type,basis) {
        if (from === to || blocked.has(from) || blocked.has(to)) return;
        if (!links.has(from)) links.set(from,[]);
        links.get(from).push({from,to,type,basis});
    }
    for (const [from,entry] of byMedia) {
        for (const {node,relationType:type} of entry.relations.edges) {
            const to = String(node.id);
            const reciprocal = byMedia.get(to)?.relations.edges.some(edge =>
                edge.relationType === reverseType[type] && String(edge.node.id) === from);
            if (reciprocal) add(from,to,type,"public-reciprocal");
        }
    }
    for (const group of independentAudit.components) {
        for (const pair of group.pairs) {
            if (pair.status !== "verified") continue;
            for (const edge of pair.directions) {
                if (edge.reason || edge.media !== "anime") continue;
                const from = independentAudit.members[edge.sourceIndex].mediaId;
                const to = independentAudit.members[edge.targetIndex].mediaId;
                add(from,to,edge.relation,"verified-stored-reciprocal");
            }
        }
    }
    function findPath(from,to) {
        const paths = new Map([[from,[]]]);
        const queue = [from];
        for (const next of queue) {
            for (const link of links.get(next) || []) {
                const continuation = link.type === "PREQUEL" || link.type === "SEQUEL";
                // An extra or edition can be a leaf, never a bridge between two continuation chains.
                if (paths.has(link.to) || !continuation && next !== from && link.to !== to) continue;
                const path = [...paths.get(next),link];
                if (link.to === to) return path;
                paths.set(link.to,path);
                queue.push(link.to);
            }
        }
        return null;
    }
    return pairs.map(pair => {
        const [left,right] = pair.map(work => members.get(work.id));
        const path = left?.identity.status === "verified" && right?.identity.status === "verified"
            ? findPath(left.mediaId,right.mediaId) : null;
        return {pair,path};
    });
}

function classifyLegacySplits(pairs, previous, candidate, independentAudit) {
    const sourceOf = view => new Map(view.trace.map(row => [String(row.id),row.seriesKeySource]));
    const previousSource = sourceOf(previous), candidateSource = sourceOf(candidate);
    const storedById = new Map(rows.map(row => [String(row.id),row]));
    const auditById = new Map(independentAudit.members.map(member => [member.id,member]));
    const pinnedIds = new Set(proof.entries.map(entry => String(entry.id)));
    const workChains = expected.candidates.map(group => new Set(group.chain.map(String)));
    return corroboratePairs(pairs,independentAudit,proof).map(({pair,path}) => {
        const ids = pair.map(work => work.id);
        const members = ids.map(id => auditById.get(id));
        const hasUnverifiedLegacyEndpoint = ids.some((id,index) => {
            const member = members[index];
            return previousSource.get(id) === "legacy-group" && candidateSource.get(id) === "local-record"
                && member?.identity.status === "pending" && member.mediaIds.length === 1
                && !pinnedIds.has(member.mediaIds[0]);
        });
        const hasManualGrouping = ids.some(id => storedById.get(id)?.seriesMembership != null
            || storedById.get(id)?.seriesKeySource === "manual-series"
            || previousSource.get(id) === "manual-series" || candidateSource.get(id) === "manual-series");
        const hasRequiredWorkPair = workChains.some(chain =>
            members.every(member => member?.mediaIds.some(id => chain.has(id))));
        const hasActiveReciprocalPath = independentAudit.components.some(component => {
            const memberIds = new Set(component.members.map(member => member.id));
            return ids.every(id => memberIds.has(id));
        });
        const unsupportedByPinnedEvidence = members.every(Boolean) && hasUnverifiedLegacyEndpoint
            && !hasManualGrouping && !hasRequiredWorkPair && !hasActiveReciprocalPath && !path;
        return {pair,hasUnverifiedLegacyEndpoint,hasManualGrouping,hasRequiredWorkPair,
            hasActiveReciprocalPath,independentProviderPath:path,unsupportedByPinnedEvidence};
    });
}

async function main() {
    const {chromium} = require(process.env.POSTER_PLAYWRIGHT || "playwright");
    const browser = await chromium.launch({channel:"msedge"});
    try {
        const [before,prior,withoutProof,after] = await Promise.all([
            collect(browser,baseline,releases.baseline),
            collect(browser,previous,releases.comparison,{withProof:true}),
            collect(browser,target,releases.candidate,{expectedSha:candidateSha}),
            collect(browser,target,releases.candidate,{expectedSha:candidateSha,withProof:true,inspectReport:true})
        ]);
        const beforeResult = summarize(before,oldCore);
        const sourceHashes = { backup:sourceHash,work:digest(fs.readFileSync(workPath)),publicEvidence:digest(fs.readFileSync(proofPath)) };
        assert.equal(previousCore.configureAnimeContinuationEvidence(proof),proof.entries.length);
        const priorResult = summarize(prior,previousCore);
        const withoutProofResult = summarize(withoutProof,newCore);
        assert.equal(newCore.configureAnimeContinuationEvidence(proof),proof.entries.length);
        const afterResult = summarize(after,newCore);
        const projectAfter = newCore.projectAnimeSeries(rows).map(newCore.getAnimeSeriesKey);
        const projection = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:projectAfter,providerEvidence:proof});
        const dom = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:keysFromDom(afterResult),providerEvidence:proof});
        const priorDom = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:keysFromDom(priorResult),providerEvidence:proof});
        const withoutProofDom = raw.analyze(rows,{beforeKeys:oldKeys,afterKeys:keysFromDom(withoutProofResult)});
        const targetGroups = dom.components.filter(group => group.before.split);
        const groupedCount = audit => audit.components.filter(group => group.before.split && group.after.status === "grouped").length;
        const groupingDiff = compareGrouping(priorResult,afterResult);
        const withoutProofDiff = compareGrouping(withoutProofResult,afterResult);
        const addedPairEvidence = corroboratePairs(groupingDiff.added,dom,proof);
        const legacySplitEvidence = classifyLegacySplits(groupingDiff.dropped,prior,after,dom);
        const unsupportedLegacySplits = legacySplitEvidence.filter(entry => entry.unsupportedByPinnedEvidence).length;
        const storedPairEvidence = corroboratePairs(withoutProofDiff.added,withoutProofDom,{entries:[]});
        const publicEvidenceAdditions = corroboratePairs(withoutProofDiff.added,dom,proof).map(({pair,path}, index) => {
            const storedPath = storedPairEvidence[index].path;
            const requiresPinnedPublicEvidence = !storedPath && Boolean(path?.some(link => link.basis === "public-reciprocal"));
            return {pair,path,storedPath,requiresPinnedPublicEvidence};
        });
        const corroboratedPublicAdditions = publicEvidenceAdditions.filter(entry => entry.requiresPinnedPublicEvidence).length;
        const restored = { prior:groupedCount(priorDom), withoutProof:groupedCount(withoutProofDom), after:groupedCount(dom) };
        const report = {sourceHashes,browser:browser.version(),releases,candidateSha:after.version.revision,phase1:original.totals,
            projected:projection,dom,priorDom,withoutProofDom,baseline:{...before,...beforeResult},
            prior:{...prior,...priorResult},withoutProof:{...withoutProof,...withoutProofResult},verified:{...after,...afterResult},
            groupingDiff,withoutProofDiff,addedPairEvidence,legacySplitEvidence,expectedLegacySplits,unsupportedLegacySplits,
            publicEvidenceAdditions,expectedPublicEvidenceAdditions,corroboratedPublicAdditions,restored,
            protectedSourceUnchanged:digest(fs.readFileSync(backupPath)) === sourceHash,iPhoneSafariVerified:false};
        fs.mkdirSync(privateOutput,{recursive:true});
        fs.writeFileSync(path.join(privateOutput,"work-collection-dom-report.json"),JSON.stringify(report,null,2));
        const clean = value => String(value ?? "—").replace(/\|/g,"\\|").replace(/\r?\n/g," ");
        const cardsLine = work => work.after.map(card => `${card.category} / ${card.seriesKey || "獨立"} / ${card.complete && card.visible && card.operable ? "可操作" : "異常"}`).join("、") || "無卡片";
        const markdown = [
            "# 真實收藏唯讀驗收",
            "",
            `來源備份 SHA-256 \`${sourceHash}\`，驗收前後相同。Chrome 引擎環境為 Edge ${browser.version()}。iPhone Safari 尚未實測。`,
            `基準為 ${releases.baseline}，比對為 ${releases.comparison}。候選 ${releases.candidate} 的 App 修訂為 \`${after.version.revision}\`。`,
            "",
            `候選清冊 ${beforeLabel} 為 ${original.totals.candidates} 組，${original.totals.beforeSplitCandidates} 組拆分共 ${original.totals.beforeSplitWorks} 部。加載公開證據後，${comparisonLabel} 有 ${restored.prior} 組、${candidateLabel} 有 ${restored.after} 組在實際 DOM 恢復。只用備份內證據的 ${candidateLabel} 恢復 ${restored.withoutProof} 組。`,
            "",
            `有效作品 ${afterResult.models.totals.active}、完整實際卡片 ${afterResult.models.totals.actual}、刪除標記 ${afterResult.models.totals.deleted}。分類或卡片異常 ${afterResult.models.totals.errors}、誤併 ${afterResult.splits.incorrectMerges.length}。`,
            `${comparisonLabel} → ${candidateLabel} 實際同組的作品配對由 ${groupingDiff.before} 變為 ${groupingDiff.after}，離開同組 ${groupingDiff.dropped.length} 對、加入同組 ${groupingDiff.added.length} 對。`,
            `${candidateLabel} 加載公開證據前後分別有 ${withoutProofDiff.before} 與 ${withoutProofDiff.after} 對；差異 ${withoutProofDiff.added.length + withoutProofDiff.dropped.length} 對。`,
            "",
            ...afterResult.models.counts.map(group => `- ${group.category}，預期 ${group.expected} 張、實際 ${group.actual} 張`),
            "",
            "## Work 的十組候選",
            ...targetGroups.flatMap(group => ["",`### ${group.mediaIds.join("、")}`,`${beforeLabel} ${group.before.seriesKeys.length} 個系列鍵，${comparisonLabel} ${priorDom.components.find(entry => entry.key === group.key).after.seriesKeys.length} 個系列鍵，${candidateLabel} ${group.after.seriesKeys.length} 個系列鍵。證據狀態 ${group.after.status}。`,
                `${beforeLabel} ${group.before.seriesKeys.map(clean).join("、")}。`,
                `${candidateLabel} ${group.after.seriesKeys.map(clean).join("、")}。`,
                ...group.pairs.map(pair => `- ${dom.members[pair.left].mediaId}／${dom.members[pair.right].mediaId}，${pair.status}，${pair.reason}`)]),
            "",
            "## 全部有效作品 DOM",
            "",
            `| AniList | 原始分類 | ${beforeLabel} 投影鍵 | ${beforeLabel} 卡片數與位置 | ${comparisonLabel} 投影鍵 | ${comparisonLabel} 卡片數與位置 | ${candidateLabel} 投影鍵 | ${candidateLabel} 卡片數與位置 |`,
            "|---|---|---|---|---|---|---|---|",
            ...afterResult.perWork.flatMap((work,index) => {
                if (work.deleted) return [];
                const old = beforeResult.perWork[index];
                const previous = priorResult.perWork[index];
                return [[work.anilistId,work.originalCategory,old.projectedSeriesKey,`${old.after.length}：${cardsLine(old)}`,
                    previous.projectedSeriesKey,`${previous.after.length}：${cardsLine(previous)}`,
                    work.projectedSeriesKey,`${work.after.length}：${cardsLine(work)}`].map(clean).reduce((line,value)=>line+" "+value+" |","|")];
            }),
            "",
            "## 同組作品變動",
            "",
            `明確預期的舊版拆分 ${expectedLegacySplits} 對。原有組合缺少固定證據支持的拆分 ${unsupportedLegacySplits} 對。`,
            `明確預期補充公開證據後新增 ${expectedPublicEvidenceAdditions} 對，其中 ${corroboratedPublicAdditions} 對具固定公開雙向證據且沒有同等的備份內可驗路徑。`,
            "",
            ...groupingDiff.dropped.map(pair => `- 離開同組：${pair.map(work => work.anilistId ?? "—").join("／")}`),
            ...addedPairEvidence.map(({pair,path}) => `- 加入同組：${pair.map(work => work.anilistId ?? "—").join("／")}。獨立關聯證據 ${path
                ? path.map(link => `${link.from} ${link.type} ${link.to} (${link.basis})`).join("、") : "不足"}。`),
            "",
            "## 待核實",
            "",
            ...dom.components.filter(group => group.pairs.some(pair=>pair.status==="pending")).map(group =>
                `- ${group.mediaIds.join("、")}，部分關聯證據不足，${[...new Set(group.pairs.filter(pair=>pair.status==="pending").map(pair=>pair.reason))].join("、")}`),
            ...dom.oneWay.map(pair => `- ${dom.members[pair.left].mediaId}／${dom.members[pair.right].mediaId}，原始備份只有單向關聯`),
            "",
            "## 資料完整性",
            "",
            ...Object.entries(after.hashes).map(([key,hash]) => `- \`${key}\`，${beforeLabel}／${comparisonLabel}／${candidateLabel}／重新整理／離線重開皆為 \`${hash}\``),
            ""
        ].join("\n");
        fs.writeFileSync(path.join(privateOutput,"work-collection-dom-report.md"),markdown);
        console.log(JSON.stringify({browser:browser.version(),releases,candidateSha:after.version.revision,sourceHash,phase1:original.totals,restored,
            actualCards:afterResult.models.totals.actual,categories:afterResult.models.counts,errors:afterResult.models.totals.errors,
            groupingDiff:{before:groupingDiff.before,after:groupingDiff.after,dropped:groupingDiff.dropped.length,added:groupingDiff.added.length},
            expectedLegacySplits,unsupportedLegacySplits,expectedPublicEvidenceAdditions,corroboratedPublicAdditions,
            groupedWithPendingEvidence:dom.components.filter(group=>group.pairs.some(pair=>pair.status==="pending")).length,
            oneWay:dom.oneWay.length,reportStatus:after.auditStatus,offline:true,protectedSourceUnchanged:report.protectedSourceUnchanged,reportDir:privateOutput}));
        assert.equal(after.proofSha,sourceHashes.publicEvidence);
        for (const run of [prior,withoutProof,after]) assert.deepEqual(before.hashes,run.hashes);
        assert.equal(report.protectedSourceUnchanged,true);
        assert.equal(afterResult.models.totals.active,expected.active);
        assert.equal(afterResult.models.totals.deleted,expected.deleted);
        assert.equal(afterResult.models.totals.actual,expected.active);
        assert.deepEqual(Object.fromEntries(afterResult.models.counts.map(entry=>[entry.category,entry.actual])),
            work.expectedDisplayCounts);
        assert.equal(afterResult.models.totals.errors,0,JSON.stringify(afterResult.models.issues.map(issue=>[issue.anilistId,issue.type])));
        assert.equal(afterResult.splits.incorrectMerges.length,0);
        assert.equal(afterResult.splits.stillSplit.length,0);
        assert.equal(restored.after,expected.splitCandidates);
        assert.equal(restored.withoutProof,expected.splitCandidates);
        assert.ok(targetGroups.every(group => group.pairs.every(pair => pair.status === "verified" && pair.publicReciprocal)));
        assert.equal(afterResult.perWork.filter(work => work.deleted && work.after.length).length,0);
        assert.match(after.auditStatus,/實際 App(?: DOM)? 驗收通過/u);
        assert.equal(groupingDiff.dropped.length,expectedLegacySplits,
            "The number of historical pairs split differs from the explicit expectation; see the private report.");
        assert.equal(unsupportedLegacySplits,expectedLegacySplits,
            "Some splits lack an uncorroborated legacy endpoint or affect a required Work, active reciprocal, pinned provider, or manual pair; see the private report.");
        assert.equal(withoutProofDiff.dropped.length,0,
            "Independent provider evidence must not remove a previously grouped pair; see the private report.");
        assert.equal(withoutProofDiff.added.length,expectedPublicEvidenceAdditions,
            "The number of pairs added by independent provider evidence differs from the explicit expectation; see the private report.");
        assert.equal(corroboratedPublicAdditions,expectedPublicEvidenceAdditions,
            "Some evidence-dependent additions lack a pinned reciprocal public path or are already supported by stored evidence; see the private report.");
        assert.ok(addedPairEvidence.every(item => item.path),"An added work pair lacks a verified provider path; see the private report.");
    } finally { await browser.close(); }
}

main().catch(error => {console.error(error); process.exitCode=1;});
