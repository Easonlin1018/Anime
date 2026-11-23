"use strict";

const frames = {
    before: "/category-audit/renderer-before.html",
    after: "/category-audit/renderer-after.html"
};
const labels = {
    waiting:"等待開播", completed:"已追完", watching:"正在連載", backlog:"補番中",
    review:"複習中", "currently-watching":"正在看"
};
const issueLabels = {
    missing:"缺少卡片", duplicate:"重複顯示", misplaced:"顯示在錯誤分類",
    hidden:"卡片無法直接看見", "incomplete-card":"缺少完整卡片",
    "deleted-card":"已刪除作品仍有卡片", "unexpected-card":"卡片找不到原始作品",
    "duplicate-source-id":"備份中有重複本機 ID", "invalid-category":"原始分類無法辨識",
    "missing-source-id":"資料缺少本機 ID"
};

const status = document.getElementById("audit-status");
const report = document.getElementById("audit-report");
const stored = document.getElementById("audit-stored");
const input = document.getElementById("audit-file");
const backup = document.getElementById("audit-backup");
let running = false;

const label = category => Object.hasOwn(labels,category) ? labels[category]
    : category == null ? "不顯示" : String(category);
const visibilityReason = reason => reason === "closed-series" ? "已收合的系列群組"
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

function collectCards(src, rows) {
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
                frame.contentWindow.postMessage({type:"ANIME_CATEGORY_AUDIT_RENDER",rows},"*",[channel.port2]);
            } catch (error) { finish(error); }
        }, {once:true});
        channel.port1.onmessage = event => {
            const {cards,error} = event.data || {};
            if (Array.isArray(cards)) finish(null,cards);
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
    for (const title of ["分類","預期","實際完整卡片","可直接看見"]) {
        const cell = element("th",title);
        cell.scope = "col";
        headers.append(cell);
    }
    const head = element("thead"), body = element("tbody");
    head.append(headers);
    for (const {category,expected,actual,visible,complete} of result.counts) {
        const row = element("tr");
        const title = element("th",label(category));
        title.scope = "row";
        row.append(title,element("td",expected),element("td",complete ?? actual),element("td",visible));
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
    const locations = group.categories.map(label).join("、");
    const members = element("ul");
    for (const member of group.members) {
        const actual = (member.actualCategories || []).map(label).join("、") || "沒有卡片";
        members.append(element("li",`${member.title || "未命名作品"} · 本機 ID ${member.id || "無"} · AniList ${member.anilistId || "未提供"} · 預期 ${label(member.expectedCategory ?? member.category)} · 實際 ${actual}`));
    }
    row.append(element("strong",`${group.members[0]?.title || group.key} · ${locations}`),members);
    return row;
}

function hiddenEntry(card) {
    const {id,anilistId,title,category,hiddenBy} = card;
    return element("li",`${title || "未命名作品"} · 本機 ID ${id || "無"} · AniList ${anilistId || "未提供"} · ${label(category)} · ${visibilityReason(hiddenBy)}`);
}

function revisionReport(title, result) {
    const section = element("section");
    const {active,deleted,errors,affected} = result.totals;
    section.append(element("h2",title),element("p",
        `有效作品 ${active} 部，刪除標記 ${deleted} 筆，${errors} 項異常（涉及 ${affected} 筆作品），跨分類系列 ${result.crossCategorySeries.length} 組。`));
    section.append(cardCounts(result));
    section.append(details("完整異常明細", result.issues, issueEntry, errors > 0));
    section.append(details("位於收合群組的卡片", result.hiddenCards || [], hiddenEntry));
    section.append(details("所有跨分類系列", result.crossCategorySeries, groupEntry));
    return section;
}

function differenceReport(before, after, comparison) {
    const section = element("section");
    section.append(element("h2","修復前後差異"));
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

function disableControls(disabled) {
    running = disabled;
    input.disabled = disabled;
    stored.disabled = disabled;
    backup.disabled = disabled || !input.files[0];
}

async function run(source) {
    if (running) return;
    disableControls(true);
    report.replaceChildren();
    status.textContent = "正在裝置內核對所有作品的分類與卡片…";
    try {
        const rows = await source();
        if (!rows.length) throw Error("目前沒有作品可以核對。");
        const snapshots = await Promise.all([collectCards(frames.before,rows),collectCards(frames.after,rows)]);
        const model = window.AnimeCategoryAudit;
        const [before,after] = snapshots.map(cards => model.audit(rows,cards,{core:window.AnimeTrackerV11}));
        report.append(differenceReport(before,after,model.compare(before,after)),
            revisionReport("修復後",after),revisionReport("修復前",before));
        status.textContent = after.totals.errors
            ? `掃描完成。全收藏仍有 ${after.totals.errors} 項異常，請查看明細。`
            : `已核對全收藏的 ${after.totals.active} 部有效作品，修復後共 0 項分類或卡片異常。`;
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
