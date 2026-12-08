"use strict";

const frames = {
    legacy: "/category-audit/renderer-legacy.html",
    before: "/category-audit/renderer-before.html",
    after: "/category-audit/renderer-after.html"
};
const labels = {
    waiting:"等待開播", completed:"已追完", watching:"正在連載", backlog:"補番中",
    review:"複習中", "currently-watching":"正在看"
};
const issueLabels = {
    missing:"缺少卡片", duplicate:"重複顯示", misplaced:"顯示在錯誤分類",
    "waiting-not-direct":"等待卡片在原始畫面無法直接操作",
    hidden:"展開後無法看見卡片", "incomplete-card":"展開後缺少完整卡片",
    "inoperable-card":"展開後無法操作卡片",
    "deleted-card":"已刪除作品仍有卡片", "unexpected-card":"卡片找不到原始作品",
    "duplicate-source-id":"備份中有重複本機 ID", "invalid-category":"原始分類無法辨識",
    "missing-source-id":"資料缺少本機 ID"
};

const status = document.getElementById("audit-status");
const report = document.getElementById("audit-report");
const stored = document.getElementById("audit-stored");
const input = document.getElementById("audit-file");
const backup = document.getElementById("audit-backup");
const traceIds = document.getElementById("audit-trace-ids");
const expectedRelease = document.querySelector('meta[name="anime-audit-expected"]').content;
const containers = {
    waiting:"#list-waiting", watching:"#list-watching", backlog:"#list-backlog",
    review:"#list-review", completed:"#list-completed", "currently-watching":"#v11-currently-list"
};
let running = false;
let openedApp;

const label = category => Object.hasOwn(labels,category) ? labels[category]
    : category == null ? "不顯示" : String(category);
const visibilityReason = reason => reason === "closed-series" ? "已收合的系列群組"
    : reason === "page-hidden" ? "分頁未開啟"
    : reason === "not-visible" ? "畫面不可見" : reason;

function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
}

function readRecords(text) {
    const payload = JSON.parse(text.replace(/^\uFEFF/u,""));
    let rows = Array.isArray(payload) ? payload : payload?.anime_list_v8_8;
    if (typeof rows === "string") rows = JSON.parse(rows);
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
        throw Error("找不到可讀取的 Anime Tracker 作品清單。");
    }
    return rows;
}

function isPreviewApp(candidate) {
    try {
        return candidate && !candidate.closed && candidate.location.origin === location.origin
            && ["/Anime/","/Anime/index.html"].includes(candidate.location.pathname);
    } catch { return false; }
}

function openPreviewApp() {
    if (isPreviewApp(window.opener)) return window.opener;
    if (isPreviewApp(openedApp)) return openedApp;
    openedApp = window.open("/Anime/", "anime-integration-live");
    return openedApp;
}

async function staleEvidence(app) {
    if (!isPreviewApp(app)) return {};
    const doc = app.document;
    const workers = app.navigator.serviceWorker;
    const controller = workers?.controller;
    const scripts = [...doc.scripts].filter(script => script.src && new URL(script.src).origin === location.origin);
    const ui = scripts.find(script => new URL(script.src).pathname.endsWith("/v11-ui.js"));
    const cards = [];
    for (const [category,selector] of Object.entries(containers)) {
        const container = doc.querySelector(selector);
        for (const card of container?.querySelectorAll(".anime-item") || []) {
            const title = card.querySelector(".anime-display-title");
            const control = card.querySelector("button[data-open-detail]");
            const collapsed = card.closest("details:not([open])");
            const pageHidden = card.closest("[hidden]");
            const style = app.getComputedStyle(card);
            const visible = !collapsed && !pageHidden && style.display !== "none"
                && style.visibility === "visible" && card.getClientRects().length > 0;
            cards.push({id:card.dataset.animeId || control?.dataset.openDetail,category,container:selector,
                title:title?.textContent || "",complete:Boolean(title && control && card.querySelector(".anime-meta")
                    && card.querySelector(".btn-group button")),visible,operable:Boolean(control && !control.disabled),
                seriesKey:card.closest("[data-groupkey]")?.dataset.groupkey || null,
                hiddenBy:collapsed ? "closed-series" : pageHidden ? "page-hidden" : visible ? "" : "not-visible"});
        }
    }
    const [cacheNames,registration] = await Promise.all([
        Promise.race([app.caches?.keys().catch(() => []),pause(1200)]),
        Promise.race([workers?.getRegistration("/Anime/").catch(() => undefined),pause(1200)])
    ]);
    const workersByState = {};
    for (const state of ["active","waiting","installing"]) {
        const worker = registration?.[state];
        if (worker) workersByState[state] = {scriptURL:worker.scriptURL,state:worker.state};
    }
    return {cards,version:{
        shell:doc.querySelector('meta[name="anime-shell-release"]')?.content,
        ui:ui?.src,
        controller:controller?.scriptURL,
        cacheVersion:doc.documentElement?.dataset.swCacheVersion,
        cacheNames,
        registration:workersByState,
        assets:scripts.map(script => ({url:script.src,status:"未驗證雜湊"}))
    }};
}

const pause = delay => new Promise(resolve => setTimeout(resolve,delay));

async function collectLive(app) {
    if (!app) return {error:"Safari 未開啟 App 分頁。請允許彈出視窗，或從整合 App 開啟這份稽核。"};
    try {
        const end = Date.now() + 15000;
        while (Date.now() < end && !app.closed) {
            if (isPreviewApp(app)) {
                const hook = app.AnimeLiveCategoryAudit;
                if (typeof hook?.snapshot === "function") {
                    // All data stays in the two same-origin preview documents.
                    return await Promise.race([
                        Promise.resolve().then(() => hook.snapshot()),
                        pause(15000).then(async () => ({ ...await staleEvidence(app),error:"實際 App 的版本或 DOM 資料逾時。" }))
                    ]);
                }
                if (app.document.readyState === "complete" && app.animeUiReady) {
                    const ready = await Promise.race([Promise.resolve(app.animeUiReady).then(() => true),pause(1200)]);
                    const release = app.document.querySelector('meta[name="anime-shell-release"]')?.content;
                    if (ready && release !== expectedRelease && !app.AnimeLiveCategoryAudit) break;
                }
            }
            await pause(200);
        }
        return {...await staleEvidence(app),error:"實際分頁無法提供完整的版本和卡片證據。請查看已讀到的版本，再從驗收首頁更新。"};
    } catch (error) {
        return {error:"無法讀取實際 App 分頁。 " + error.message};
    }
}

function collectCards(src, rows, providerEvidence) {
    return new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        const channel = new MessageChannel();
        const timer = setTimeout(() => finish(Error("無法讀取分類畫面。請維持連線並重新掃描。")),25000);
        function finish(error, cards) {
            clearTimeout(timer);
            channel.port1.close();
            frame.remove();
            if (error) reject(error);
            else resolve(cards);
        }

        frame.className = "reader-frame";
        frame.setAttribute("aria-hidden","true");
        frame.tabIndex = -1;
        frame.setAttribute("sandbox","allow-scripts");
        frame.referrerPolicy = "no-referrer";
        frame.addEventListener("error", () => finish(Error("分類畫面無法載入。")), {once:true});
        frame.addEventListener("load", () => {
            try {
                // Sandboxing gives the renderer an opaque origin. Only its transferred port can reply.
                frame.contentWindow.postMessage({type:"ANIME_CATEGORY_AUDIT_RENDER",rows,providerEvidence},"*",[channel.port2]);
            } catch (error) { finish(error); }
        }, {once:true});
        channel.port1.onmessage = event => {
            const {cards,expandedCards,expansionVerified,trace,error} = event.data || {};
            if (Array.isArray(cards)) finish(null,{cards,expandedCards,expansionVerified,trace});
            else finish(Error(typeof error === "string" ? error : "收到不完整的分類畫面。"));
        };
        frame.src = src;
        document.body.append(frame);
    });
}

function cardCounts(result) {
    const region = element("div");
    region.className = "table-scroll";
    const table = element("table");
    table.append(element("caption","各分類的作品數量"));
    const headers = element("tr");
    const columns = ["分類","預期","原畫面可見",result.expandedChecked ? "展開後完整卡片" : "原畫面完整卡片"];
    if (result.expandedChecked) columns.push("展開後可見");
    for (const title of columns) {
        const cell = element("th",title);
        cell.scope = "col";
        headers.append(cell);
    }
    const head = element("thead"), body = element("tbody");
    head.append(headers);
    for (const {category,expected,actual,visible,expandedVisible} of result.counts) {
        const row = element("tr");
        const title = element("th",label(category));
        title.scope = "row";
        row.append(title,element("td",expected),element("td",visible),element("td",actual));
        if (result.expandedChecked) row.append(element("td",expandedVisible ?? visible));
        body.append(row);
    }
    table.append(head,body);
    region.append(table);
    return region;
}

function details(title, items, renderEntry, open = false) {
    const box = element("details");
    box.open = open;
    box.append(element("summary",`${title}（${items.length}）`));
    if (!items.length) {
        box.append(element("p","沒有紀錄。"));
        return box;
    }
    const list = element("ol");
    for (const item of items) list.append(renderEntry(item));
    box.append(list);
    return box;
}

function issueEntry(issue) {
    const {type,id,anilistId,title,expectedCategory,actualCategories,hiddenBy,actualCount} = issue;
    const row = element("li");
    const locations = (actualCategories || []).map(label).join("、") || "沒有卡片";
    row.append(element("strong",issueLabels[type] || type));
    row.append(element("div",`${title || "未命名作品"} · 本機 ID ${id || "無"} · AniList ${anilistId || "未提供"}`));
    row.append(element("div",`預期在「${label(expectedCategory)}」，實際為${locations}${actualCount == null ? "" : `（${actualCount} 張）`}`));
    if (hiddenBy?.length) row.append(element("div",`顯示狀態 ${[].concat(hiddenBy).map(visibilityReason).join("、")}`));
    return row;
}

function groupEntry(group) {
    const row = element("li");
    const locations = (group.categories || []).map(label).join("、");
    const members = element("ul");
    for (const member of group.members) {
        const actual = (member.actualCategories || []).map(label).join("、") || "沒有卡片";
        members.append(element("li",`${member.title || "未命名作品"} · 本機 ID ${member.id || "無"} · AniList ${member.anilistId || "未提供"} · 預期 ${label(member.expectedCategory ?? member.category)} · 實際 ${actual}`));
    }
    row.append(element("strong",`${group.members[0]?.title || group.key}${locations ? " · " + locations : ""}`),members);
    return row;
}

function collapsedEntry(card) {
    const {id,anilistId,title,category} = card;
    return element("li",`${title || "未命名作品"} · 本機 ID ${id || "無"} · AniList ${anilistId || "未提供"} · ${label(category)} · 展開後可見且可操作`);
}

function revisionReport(title, result, incorrectMerges = []) {
    const section = element("section");
    const {active,deleted,errors,affected} = result.totals;
    section.append(element("h2",title),element("p",
        `有效作品 ${active} 部，刪除標記 ${deleted} 筆，${errors} 項異常（涉及 ${affected} 筆作品），預期跨分類系列 ${result.crossCategorySeries.length} 組。`));
    if (!result.expandedChecked) section.append(element("p","此畫面尚未驗證展開後的完整卡片與操作。"));
    section.append(cardCounts(result));
    const misplaced = new Set(["misplaced","invalid-category"]);
    const missingOrDuplicate = new Set(["missing","duplicate","incomplete-card","duplicate-source-id","missing-source-id","deleted-card","unexpected-card"]);
    const incorrectKeys = new Set(incorrectMerges.map(group => group.key));
    section.append(details("正常分組",(result.normalGroups || []).filter(group => !incorrectKeys.has(group.renderedKey)),groupEntry));
    section.append(details("正常收合",result.normalCollapsed || [],collapsedEntry));
    section.append(details("正常跨分類",(result.normalCrossCategorySeries || []).filter(group => !incorrectKeys.has(group.renderedKey)),groupEntry));
    section.append(details("分類錯置",result.issues.filter(issue => misplaced.has(issue.type)),issueEntry,errors > 0));
    section.append(details("卡片缺失或重複",result.issues.filter(issue => missingOrDuplicate.has(issue.type)),issueEntry,errors > 0));
    section.append(details("等待開播原始畫面異常",result.issues.filter(issue => issue.type === "waiting-not-direct"),issueEntry,errors > 0));
    section.append(details("展開後的顯示或操作異常",result.issues.filter(issue =>
        !misplaced.has(issue.type) && !missingOrDuplicate.has(issue.type) && issue.type !== "waiting-not-direct"),issueEntry,errors > 0));
    return section;
}

function differenceReport(before, after, comparison, title = "修復前後差異") {
    const section = element("section");
    section.append(element("h2",title));
    section.append(element("p",`異常 ${before.totals.errors} → ${after.totals.errors} 項，受影響作品 ${before.totals.affected} → ${after.totals.affected} 筆。`));
    const counts = element("ul");
    for (const entry of comparison.counts) {
        const {category,before:old,after:current} = entry;
        counts.append(element("li",`${label(category)}的完整卡片 ${old.actual} → ${current.actual} 張（預期 ${current.expected} 張）`));
    }
    section.append(counts);
    section.append(details("已修復",comparison.resolved,issueEntry));
    section.append(details("仍待處理",comparison.persisting,issueEntry,comparison.persisting.length > 0));
    section.append(details("修復後新增異常",comparison.introduced,issueEntry,comparison.introduced.length > 0));
    return section;
}

function liveVersion(version = {}, failure, filters) {
    const section = element("section");
    const registration = version.registration || {};
    const values = [
        ["要求版本",expectedRelease],
        ["驗收工具修訂",version.revision],
        ["實際 HTML",version.shell],
        ["實際 App JavaScript",version.ui],
        ["控制 Service Worker",version.controller],
        ["控制端回報版本",version.cacheVersion],
        ["已啟用 Worker",registration.active],
        ["等待啟用 Worker",registration.waiting],
        ["安裝中 Worker",registration.installing]
    ];
    const valuesList = element("dl");
    for (const [name,value] of values) {
        valuesList.append(element("dt",name),element("dd",typeof value === "object" && value
            ? [value.scriptURL,value.state].filter(Boolean).join(" · ") || "未取得"
            : value || "未取得"));
    }
    section.append(element("h2","實際 App 的版本與快取"),valuesList);
    if (failure) section.append(element("p",failure));
    if (filters?.active) {
        section.append(element("p",`實際畫面有套用搜尋或篩選${filters.details?.length ? `（${filters.details.join("、")}）` : ""}。`));
    }
    if (Array.isArray(version.errors) && version.errors.length) {
        section.append(details("版本檢查異常",version.errors,error => element("li",String(error)),true));
    }
    section.append(details("實際資源與 SHA-256",version.assets || [],asset => {
        const row = element("li");
        row.append(element("div",asset.url || asset.file || "未標示資源"),
            element("div",`狀態 ${asset.status || "未取得"}`),
            element("code",`實際 ${asset.sha256 || "未取得"}`),element("br"),
            element("code",`預期 ${asset.expectedSha256 || "未取得"}`));
        return row;
    },true));
    section.append(details("此站快取",version.cacheNames || [],name => element("li",String(name))));
    return section;
}

function collectionChanges(expected, live) {
    const fields = {
        category: row => row.category ?? null,
        anilistId: row => String(row.anilistId ?? row.aniListId ?? ""),
        seriesMembership: row => JSON.stringify([row.seriesMembership?.mode || "automatic",row.seriesMembership?.anchor || null]),
        watched: row => String(row.watched ?? row.currentEpisode ?? 0),
        currentEpisode: row => String(row.currentEpisode ?? row.watched ?? 0),
        categorySource: row => row.categorySource ?? null,
        note: row => row.note || row.notes || "",
        notes: row => row.notes || row.note || "",
        rating: row => String(row.rating ?? ""),
        deletedAt: row => row.deletedAt || null
    };
    const sortIds = rows => {
        const lookup = new Map();
        for (const row of rows) {
            const id = String(row.id ?? "");
            if (!lookup.has(id)) lookup.set(id,[]);
            lookup.get(id).push(row);
        }
        return lookup;
    };
    const source = sortIds(expected), saved = sortIds(live);
    const changes = [];
    for (const id of new Set([...source.keys(),...saved.keys()])) {
        const oldRows = source.get(id) || [], liveRows = saved.get(id) || [];
        const first = oldRows[0] || liveRows[0];
        if (oldRows.length !== liveRows.length) {
            changes.push({id,title:first?.title,reason:`備份 ${oldRows.length} 筆，實際 App ${liveRows.length} 筆`});
        } else if (oldRows.length === 1) {
            const changedFields = Object.entries(fields).filter(([,value]) => value(oldRows[0]) !== value(liveRows[0]));
            if (changedFields.length) {
                changes.push({id,title:first?.title,reason:`資料欄位不同（${changedFields.map(([key]) => key).join("、")}）`});
            }
        }
    }
    return changes;
}

function cardLocation(card) {
    const container = card.container || card.containerId || containers[card.category] || "沒有分類容器";
    return `${label(card.category)} ${container}｜${card.visible ? "直接可見" : visibilityReason(card.hiddenBy || "not-visible")}｜${card.complete ? "完整卡片" : "不完整卡片"}｜${card.operable === true ? "有可操作控制" : card.operable === false ? "控制不可操作" : "操作未驗證"}｜DOM 群組鍵 ${card.seriesKey || "無"}`;
}

const relationReasons = {
    "duplicate-card":"同一作品出現多張卡片",
    "missing-complete-card":"找不到完整卡片",
    "no-dom-series-key":"卡片沒有可核對的 DOM 群組鍵",
    "split-dom-series-keys":"可信連通群被分到不同的 DOM 群組鍵",
    "ignored-manual-separation":"實際分組忽略了手動單獨顯示",
    "mixed-projected-series":"實際 DOM 共用了群組鍵，但投影屬於不同系列",
    "grouped-conflicting-identity":"有衝突或重複的 AniList 身分仍被自動歸入系列",
    "manual-choice":"有明確的手動分組設定",
    "no-confirmed-continuation-in-collection":"收藏中沒有可確認的前後作",
    "no-confirmed-identity":"缺少可確認的 AniList 身分",
    "deleted-record":"刪除紀錄不參與分組",
    "ambiguous-local-id":"本機 ID 重複或無法辨識",
    "conflicting-provider-identity":"作品的 AniList 身分欄位互相衝突",
    "duplicate-provider-identity":"多筆有效紀錄指向同一 AniList ID",
    "unverified-provider-identity":"現有資料不足以確認 AniList 身分",
    "no-verified-provider-identity":"沒有可確認的 AniList 身分",
    "confirmed-provider-identity":"AniList 身分欄位已確認",
    "catalogue-corroborated-identity":"既有 AniList 資料可核對身分",
    "independent-provider-identity":"公開 AniList 資料可核對身分",
    "independently-verified-legacy-provider-identity":"公開 AniList 資料已核對舊紀錄及雙向關聯",
    "reciprocal-stored-legacy-provider-identity":"兩筆舊紀錄互相核對 AniList 作品名稱與身分",
    "provider-labelled-legacy-identity":"舊紀錄明確標示 AniList 來源",
    "reciprocal-provider-evidence":"舊紀錄的來源及雙向前後作關聯一致",
    "provider-continuation":"AniList 前後作關聯可用",
    "reciprocal-stored-provider-continuation":"兩筆備份的 AniList 關聯可雙向核對",
    "independently-verified-provider-continuation":"公開 AniList 資料已核對前後作關聯",
    "independent-reciprocal-evidence-required":"缺少可互相核對的 AniList 雙向關聯",
    "invalid-relation-target":"關聯缺少有效的 AniList 目標 ID",
    "non-anime-relation-target":"關聯目標不是動畫",
    "deleted-source-record":"來源作品已刪除",
    "blocked-source-identity":"來源有 ID 衝突，關聯未採用",
    "blocked-target-identity":"目標有 ID 衝突，關聯未採用",
    "unverified-source-identity":"來源作品的 AniList 身分未確認",
    "unverified-target-identity":"目標作品的 AniList 身分未確認",
    "reciprocal-evidence-required":"舊紀錄還需要另一方向的關聯佐證",
    "unverified-target-media-type":"無法確認收藏外的關聯目標為動畫"
};
const rawEvidenceReasons = {
    "verified-public-provider-identity":"官方 AniList 的 ID 與作品資料一致",
    "legacy-identity-needs-corroboration":"舊遷移身分待獨立佐證",
    "legacy-relations-not-independently-verified":"還缺少獨立的官方雙向關聯",
    "manual-series-override":"尊重使用者設定的系列歸屬",
    "conflicting-provider-id":"AniList ID 聲明互相矛盾",
    "provider-title-not-corroborated":"保存的標題與官方資料無法互相佐證",
    "provider-format-contradiction":"保存格式與官方資料矛盾",
    "provider-date-contradiction":"保存播出日期與官方資料矛盾",
    "typed-reciprocal-provider-relations":"已核對雙向動畫前後作關聯",
    "cross-matched-stored-provider-titles":"備份中雙向的 AniList 標題和格式相符",
    "unverified-provider-identity":"至少一部作品的身分證據不足"
};
const relationReason = reason => rawEvidenceReasons[reason] || relationReasons[reason] || reason || "未提供原因";
const evidenceLabels = {
    "stored-relation":"備份保存的關聯", "provider-snapshot":"已核實的 AniList 資料", "provider-catalogue":"舊版內附的 AniList 資料",
    "independent-provider":"獨立公開的 AniList 資料"
};

function relationEdgeEntry(edge) {
    const type = edge.relationType || edge.type || "關聯";
    const evidence = [].concat(edge.evidence || []).map(value => evidenceLabels[value] || value).join("、");
    const reason = relationReason(edge.reason);
    return element("li",`AniList ${edge.sourceId || "無"} → ${edge.targetId || "無"} · ${type} · ${edge.accepted ? "接受" : "拒絕"} · ${reason}${typeof evidence === "string" && evidence ? `（${evidence}）` : ""}`);
}

function relationGroupEntry(group) {
    const box = element("li");
    const name = group.members[0]?.title || group.key;
    box.append(element("strong",`${name} · ${group.members.length} 部`));
    if (group.basis === "app-projection") box.append(element("p","這組由 App 既有分組（例如手動系列或舊版系列資料）確認。"));
    const stages = [["before","上一版 DOM"],["after","新版隔離 DOM"],["live","實際 App DOM"]];
    for (const [key,stage] of stages) {
        const measure = group.measures[key] || {};
        const reasons = [...new Set((measure.issues || []).map(issue => relationReason(issue.reason)))];
        box.append(element("p",`${stage}｜${measure.grouped == null ? "未能驗證" : measure.grouped ? "同組" : "未完整同組"}${reasons.length ? `｜${reasons.join("、")}` : ""}`));
    }
    const workList = element("ul");
    for (const work of group.members) {
        const member = element("li",`${work.title || "未命名作品"} · AniList ${work.mediaId || "未確認"} · 本機 ID ${work.id || "無"}${work.manual ? " · 手動設定" : ""}`);
        const location = element("ul");
        for (const [key,stage] of stages) {
            const cards = group.measures[key]?.evidence?.find(entry => entry.member.index === work.index)?.cards;
            if (cards) location.append(element("li",`${stage} ${cards.length ? cards.map(cardLocation).join("｜") : "沒有卡片"}`));
        }
        if (location.childElementCount) member.append(location);
        workList.append(member);
    }
    box.append(workList);
    return box;
}

function incorrectMergeEntry(group) {
    const entry = element("li");
    entry.append(element("strong",group.key),element("p",group.reasons.map(relationReason).join("、")));
    const workList = element("ul");
    for (const work of group.members) {
        workList.append(element("li",`${work.title || "未命名作品"} · 本機 ID ${work.id} · AniList ${work.mediaId || "未確認"} · 投影群組鍵 ${work.projectedKey || "無"} · ${cardLocation(work.card)}`));
    }
    entry.append(workList);
    return entry;
}

function relationSection(result, graph) {
    const section = element("section");
    section.id = "anime-series-relation-report";
    section.append(element("h2","可信 AniList 前後作與實際畫面群組"));
    section.append(element("p",`共有 ${result.components.length} 組至少包含兩部收藏作品的 PREQUEL／SEQUEL 連通群。${result.manual.length ? `其中 ${result.manual.length} 組有手動設定，手動設定的成員仍列在明細。` : ""}`));
    const isolated = result.beforeMeasured && result.afterMeasured
        ? `上一版漏分 ${result.originallySplit.length} 組，新版隔離重跑恢復 ${result.simulatedRecovered.length} 組。`
        : "隔離重跑未取得足夠資料，無法計算上一版漏分與恢復數。";
    const current = result.liveMeasured ? (result.beforeMeasured
        ? `實際 App 自動恢復 ${result.recovered.length} 組，仍漏分 ${result.stillSplit.length} 組。`
        : `實際 App 仍漏分 ${result.stillSplit.length} 組。`)
        : "尚未取得可比對的實際 App 畫面。";
    section.append(element("p",isolated + current));
    section.append(details("實際 App 已恢復的系列",result.recovered,relationGroupEntry,result.recovered.length > 0));
    section.append(details("真正漏分",result.stillSplit,relationGroupEntry,result.stillSplit.length > 0));
    section.append(details("錯誤合併",result.incorrectMerges,incorrectMergeEntry,result.incorrectMerges.length > 0));
    section.append(details("因卡片缺失或重複而無法核對的系列",result.unverified,relationGroupEntry,result.unverified.length > 0));
    section.append(details("全部可信前後作連通群",result.components,relationGroupEntry));
    section.append(details("有手動設定的連通群",result.manual,relationGroupEntry));
    section.append(details("仍獨立或未能完整分組的作品",result.ungrouped,work =>
        element("li",`${work.title || "未命名作品"} · AniList ${work.mediaId || "未確認"} · 本機 ID ${work.id || "無"} · ${work.reasons.map(relationReason).join("、")}`)));
    section.append(details("已接受的關聯",graph.edges.filter(edge => edge.accepted),relationEdgeEntry));
    section.append(details("被拒絕的關聯",graph.edges.filter(edge => !edge.accepted),relationEdgeEntry));
    return section;
}

function traceReport(rows, live, comparisons, graph) {
    const section = element("section");
    section.append(element("h2","逐筆 AniList 資料與 DOM 追蹤"));
    const wanted = [...new Set(traceIds.value.split(/[^0-9]+/u).filter(Boolean))];
    if (!wanted.length) {
        section.append(element("p","輸入要追蹤的 AniList ID 後重跑，可核對單一作品的資料到卡片。"));
        return section;
    }
    const core = window.AnimeTrackerV11;
    const liveTrace = Array.isArray(live.trace) ? live.trace : [];
    const format = (heading,cards,id) => {
        const matches = (cards || []).filter(card => String(card.id) === id);
        return `${heading} ${matches.length ? matches.map(cardLocation).join("；") : "未找到作品卡片"}`;
    };
    const identityByIndex = new Map(graph.identities.map(identity => [identity.index,identity]));
    const liveIdentities = new Map((live.relationAudit?.identities || []).map(identity => [String(identity.localId),identity]));
    for (const needle of wanted) {
        const matches = [...rows.entries()].filter(([index,row]) => {
            const identity = identityByIndex.get(index);
            const ids = [identity?.mediaId, core.getConfirmedAnimeAniListId(row), row.anilistId, row.sourceId];
            return ids.some(id => String(id ?? "") === needle);
        });
        if (!matches.length) {
            section.append(element("p",`AniList ${needle} 未出現在這次選取的資料。`));
            continue;
        }
        for (const [index,row] of matches) {
            const id = String(row.id ?? "");
            const trace = liveTrace.find(entry => String(entry.id) === id);
            const identity = identityByIndex.get(index);
            const liveIdentity = liveIdentities.get(id);
            const box = element("details");
            box.append(element("summary",`${row.title || "未命名作品"} · AniList ${needle} · 本機 ID ${id || "無"}`));
            const list = element("ul");
            list.append(element("li",`輸入資料 ${label(row.category)}｜觀看 ${row.watched ?? row.currentEpisode ?? "無資料"} 集｜原始系列鍵 ${row.seriesKey || "無"}`));
            list.append(element("li",`AniList 身分 ${identity?.accepted ? "已確認" : "未確認"}｜${relationReason(identity?.reason)}`));
            if (trace) {
                list.append(element("li",`實際 App 原始分類 ${label(trace.rawCategory)}｜投影分類 ${label(trace.projectedCategory)}｜原始系列鍵 ${trace.rawSeriesKey || "無"}｜投影系列鍵 ${trace.seriesKey || "無"}｜正在看 ${trace.currentlyWatching ? "是" : "否"}`));
            } else list.append(element("li","實際 App 未提供作品投影紀錄。"));
            if (liveIdentity) list.append(element("li",`實際 App AniList 身分 ${liveIdentity.accepted ? "已確認" : "未確認"}｜${relationReason(liveIdentity.reason)}`));
            for (const [name,snapshot] of comparisons) {
                const source = snapshot.trace?.find(entry => String(entry.id) === id);
                list.append(element("li",format(name,snapshot.expandedCards || snapshot.cards,id) + (source ? `｜投影系列鍵 ${source.seriesKey || "無"}` : "")));
            }
            list.append(element("li",format("實際 App DOM（原始畫面）",live.cards,id)));
            if (live.expansionVerified === true) {
                list.append(element("li",format("實際 App DOM（展開檢查）",live.expandedCards,id)));
            }
            const edges = graph.edges.filter(edge => edge.sourceIndex === index || edge.targetIndex === index);
            box.append(list,details("這部作品收到或指向的前後作關聯",edges,relationEdgeEntry));
            if (liveIdentity) {
                const appliedEdges = (live.relationAudit?.edges || []).filter(edge =>
                    edge.sourceIndex === liveIdentity.index || edge.targetIndex === liveIdentity.index);
                box.append(details("實際 App 的前後作關聯判定",appliedEdges,relationEdgeEntry));
            }
            section.append(box);
        }
    }
    return section;
}

function disableControls(disabled) {
    running = disabled;
    input.disabled = disabled;
    stored.disabled = disabled;
    backup.disabled = disabled || !input.files[0];
    traceIds.disabled = disabled;
}

const rawStatusNames = {
    "confirmed-split":"確認漏分", "pending-verification":"待核實", "reasonable-split":"合理拆組",
    "grouped":"同組", "unmeasured":"證據不足以比對"
};

function rawCandidateSection(projected, rendered, proof) {
    const section = element("section");
    section.id = "raw-continuation-report";
    section.append(element("h2","原始備份獨立關聯清冊"));
    section.append(element("p",`原始雙向候選 ${projected.totals.candidates} 組。上一版拆組 ${projected.totals.beforeSplitCandidates} 組、${projected.totals.beforeSplitWorks} 部。新版投影仍拆組 ${projected.totals.afterSplitCandidates} 組。`));
    section.append(element("p",proof ? `本機已載入 ${proof.evidence.entries.length} 筆公開 AniList 證據 · SHA-256 ${proof.sha256}`
        : "已用備份中可核對的 AniList 欄位掃描。其他候選可在驗收首頁載入公開資料佐證。"));
    const byKey = new Map((rendered?.components || []).map(group => [group.key,group]));
    const groups = projected.components.slice().sort((a,b) => Number(b.before.split) - Number(a.before.split));
    section.append(details("全部雙向候選與逐筆身分",groups,group => {
        const row = element("li");
        row.append(element("strong",`${group.members[0].title || "系列"} · ${group.mediaIds.join("、")}`),
            element("p",`上一版 ${rawStatusNames[group.before.status]}｜新版投影 ${rawStatusNames[group.after.status]}｜實際 DOM ${rawStatusNames[byKey.get(group.key)?.after.status || "unmeasured"]}`));
        if (group.pairs.some(pair => pair.status === "pending")) row.append(element("p","部分關聯仍待核實。"));
        const members = element("ul");
        for (const work of group.members) members.append(element("li",
            `${work.title} · AniList ${work.mediaId || "無"} · ${label(work.category)}｜原始 ${work.originalKey || "無"}｜前 ${work.beforeKey || "無"}｜後 ${work.afterKey || "無"}｜${relationReason(work.identity.reason)}`));
        row.append(members);
        const pairs = element("ul");
        for (const pair of group.pairs) {
            const left = projected.members[pair.left], right = projected.members[pair.right];
            const directions = [...new Set(pair.directions.map(edge => `${projected.members[edge.sourceIndex]?.mediaId || "？"} ${edge.relation}→${edge.targetId || "？"}`))];
            pairs.append(element("li",`${left.mediaId}／${right.mediaId} · ${pair.status === "verified" ? "接受" : pair.status === "blocked" ? "拒絕" : "待核實"} · ${relationReason(pair.reason)} · ${directions.join("、")}`));
        }
        row.append(pairs);
        return row;
    }));
    section.append(details("另外列出的單向關聯",projected.oneWay,pair => element("li",
        `AniList ${projected.members[pair.left].mediaId}／${projected.members[pair.right].mediaId} · 目前原始備份只有單向證據`)));
    return section;
}

async function run(source) {
    if (running) return;
    const app = openPreviewApp();
    disableControls(true);
    report.replaceChildren();
    status.textContent = "正在裝置內核對所有作品的分類與卡片…";
    try {
        const rows = await source();
        if (!rows.length) throw Error("目前沒有作品可以核對。");
        const live = await collectLive(app);
        const publicEvidence = live.providerProof?.evidence;
        const runtimes = await Promise.all(Object.values(frames)
            .map(frame => collectCards(frame,rows,publicEvidence).catch(error => ({error}))));
        const model = window.AnimeCategoryAudit;
        const core = window.AnimeTrackerV11;
        core.configureAnimeContinuationEvidence(publicEvidence);
        const expanded = snapshot => snapshot.expansionVerified === true && Array.isArray(snapshot.expandedCards)
            ? snapshot.expandedCards : null;
        const audit = snapshot => {
            if (!Array.isArray(snapshot.cards)) return null;
            const expandedCards = expanded(snapshot);
            return {
                ...model.audit(rows,snapshot.cards,{core,expandedCards:expandedCards || undefined}),
                expandedChecked:Boolean(expandedCards)
            };
        };
        const [legacy,before,after] = runtimes.map(audit);
        const liveExpanded = live.auditProtocol === 3 ? expanded(live) : null;
        const verifiedLive = Boolean(liveExpanded && Array.isArray(live.cards) && Array.isArray(live.rows)
            && !live.error && live.version?.verified === true && live.version.shell === expectedRelease);
        const changes = Array.isArray(live.rows) ? collectionChanges(rows,live.rows) : [];
        const unfiltered = live.filters?.active === false;
        const actual = verifiedLive && unfiltered && !changes.length ? audit(live) : null;
        const {relationAudit:graph,projected} = core.describeAnimeSeriesProjection(rows);
        const liveKeys = new Map((live.trace || []).map(work => [String(work.id),work.seriesKey]));
        const relationReport = window.AnimeSeriesRelationAudit.analyze(rows,graph,{
            before:expanded(runtimes[1]), after:expanded(runtimes[2]),
            live:actual ? liveExpanded : null
        },{projectedKeys:projected.map(item => liveKeys.get(String(item.id)) || core.getAnimeSeriesKey(item))});
        const toKeyIndex = entries => {
            const keyById = new Map((entries || []).map(work => [String(work.id),work.seriesKey]));
            return rows.map(row => keyById.get(String(row.id)) ?? null);
        };
        const beforeKeys = runtimes[1].trace ? toKeyIndex(runtimes[1].trace) : undefined;
        const afterKeys = runtimes[2].trace ? toKeyIndex(runtimes[2].trace) : undefined;
        const independent = window.AnimeRawContinuationAudit;
        const rawProjected = independent.analyze(rows,{beforeKeys,afterKeys,providerEvidence:publicEvidence});
        const rawDom = actual ? independent.analyze(rows,{beforeKeys,afterKeys:toKeyIndex(liveExpanded),providerEvidence:publicEvidence}) : null;
        const provenSplit = rawDom?.components.filter(group => group.after.status === "confirmed-split") || [];
        const pendingSplit = rawDom?.components.filter(group => group.after.status === "pending-verification") || [];
        const groupedWithPending = rawDom?.components.filter(group =>
            group.after.status === "grouped" && group.pairs.some(pair => pair.status === "pending")) || [];
        const pendingOneWay = rawDom?.oneWay.filter(pair =>
            !afterKeys || !afterKeys[pair.left] || afterKeys[pair.left] !== afterKeys[pair.right]) || [];
        report.append(liveVersion(live.version,live.error,live.filters));
        if (actual) report.append(revisionReport("實際 App DOM",actual,relationReport.incorrectMerges));
        report.append(relationSection(relationReport,graph));
        report.append(rawCandidateSection(rawProjected,rawDom,live.providerProof));
        if (changes.length) report.append(details("選取資料與實際 App 資料不同",changes,entry =>
            element("li",`${entry.title || "未命名作品"} · 本機 ID ${entry.id || "無"} · ${entry.reason}`),true));
        const waiting = new Map();
        for (const card of live.cards || []) {
            if (card.category !== "waiting") continue;
            const id = String(card.id);
            if (!waiting.has(id)) waiting.set(id,[]);
            waiting.get(id).push(card);
        }
        const unready = rows.filter(row => {
            if (!actual || row.category !== "waiting" || row.deletedAt) return false;
            const cards = waiting.get(String(row.id)) || [];
            return cards.length !== 1 || cards[0].visible !== true || cards[0].complete !== true || cards[0].operable !== true;
        });
        if (unready.length) report.append(details("實際 App 無法直接操作的等待開播卡片",unready,row =>
            element("li",`${row.title || "未命名作品"} · 本機 ID ${row.id ?? "無"} · AniList ${row.anilistId ?? "無"}`),true));

        if (legacy && after) report.append(differenceReport(legacy,after,model.compare(legacy,after),"早期連結式畫面與新版差異"));
        if (before && after) report.append(differenceReport(before,after,model.compare(before,after)));
        if (after) report.append(revisionReport("新版隔離重跑",after));
        if (before) report.append(revisionReport("上一版隔離重跑",before));
        if (legacy) report.append(revisionReport("早期連結式畫面重跑",legacy));
        const replayErrors = runtimes.flatMap(entry => entry.error ? [entry.error.message] : []);
        if (replayErrors.length) report.append(details("隔離重跑錯誤",replayErrors,error => element("li",error),true));
        report.append(traceReport(rows,live,[["早期 DOM",runtimes[0]],["上一版 DOM",runtimes[1]],["新版 DOM",runtimes[2]]],graph));

        if (!verifiedLive) {
            status.textContent = "實際 App 驗收未通過。版本、資源或展開後的 DOM 證據不完整，隔離重跑結果只供比對。";
        } else if (!unfiltered) {
            status.textContent = "實際 App 驗收未通過。請先在 App 清除搜尋和進階篩選，再重新掃描。";
        } else if (!actual) {
            status.textContent = "實際 App 驗收未通過。選取的收藏與實際 App 的副本不同，請查看明細。";
        } else if (actual.totals.errors || unready.length) {
            status.textContent = `實際 App 驗收失敗。DOM 有 ${actual.totals.errors} 項異常，${unready.length} 張等待開播卡片無法直接操作。`;
        } else if (relationReport.stillSplit.length) {
            status.textContent = relationReport.projectedSplits.length
                ? `實際 App 驗收失敗。${relationReport.stillSplit.length} 組應在一起的系列未在實際 DOM 分成同一組。`
                : `實際 App 驗收失敗。${relationReport.stillSplit.length} 組可信前後作未在實際 DOM 分成同一系列。`;
        } else if (relationReport.incorrectMerges.length) {
            status.textContent = `實際 App 驗收失敗。${relationReport.incorrectMerges.length} 組實際 DOM 錯誤合併。`;
        } else if (provenSplit.length) {
            status.textContent = `實際 App 驗收失敗。獨立清冊確認有 ${provenSplit.length} 組仍漏分。`;
        } else if (replayErrors.length || !expanded(runtimes[2]) || after?.totals.errors || relationReport.replaySplit.length) {
            status.textContent = "實際 App 驗收未通過。資料副本或隔離重跑與這次的驗收條件不一致，請查看明細。";
        } else {
            status.textContent = pendingSplit.length || groupedWithPending.length || pendingOneWay.length
                ? `實際 App DOM 驗收通過。已核對 ${actual.totals.active} 部有效作品。系列完整性待核實，另有 ${pendingSplit.length} 組拆組、${groupedWithPending.length} 組已同組但證據不完整，以及 ${pendingOneWay.length} 條單向關聯要確認。`
                : `實際 App 驗收通過。已核對 ${actual.totals.active} 部有效作品，實際 DOM 共 0 項分類或卡片異常。`;
        }
    } catch (error) {
        status.textContent = "無法完成分類稽核。 " + error.message;
    } finally {
        disableControls(false);
    }
}

input.addEventListener("change", () => { backup.disabled = !input.files[0]; });
stored.addEventListener("click", () => run(() => {
    const saved = localStorage.getItem("anime_list_v8_8");
    if (saved == null) throw Error("這台裝置尚未儲存驗收副本。請選擇本機備份或先在驗收 App 匯入。");
    return readRecords(saved);
}));
backup.addEventListener("click", () => run(async () => readRecords(await input.files[0].text())));
disableControls(false);
status.textContent = "請選擇驗收副本或本機備份。";
