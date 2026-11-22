"use strict";

const fixtures = [
    ["五等分的新娘",[103572,109261,163327,131520,177191,211709]],
    ["總之就是很可愛",[116267,127371,141212,141208,166104]],
    ["青春豬頭少年",[101291,104157,154967,161474,171046,199340]]
];
const pendingIds = new Set([211709,101291,104157,154967]);
const status = document.getElementById("status");
const families = document.getElementById("families");
const differences = document.getElementById("differences");
let revision = 0;

function make(tag,text) {
    const node = document.createElement(tag);
    node.textContent = text ?? "";
    return node;
}

function section(target,title,lines) {
    const box = make("section");
    box.append(make("h2",title));
    const list = make("ul");
    for (const line of lines) list.append(make("li",line));
    box.append(list);
    target.append(box);
}

function showFamilies(copy) {
    const review = window.PrivateSeriesPreview.reportSeries({original:copy,edits:{}});
    const rows = review.items.filter(item => item.result !== "deleted");
    for (const [title,ids] of fixtures) {
        const members = ids.map(id => ({
            id,items:rows.filter(item => item.aniListIds.includes(String(id)))
        }));
        const related = members.flatMap(group => group.items);
        const keys = new Set(related.map(item => item.key));
        const fullyVerified = members.every(({id,items}) => items.length === 1 && items[0].evidence?.id === String(id));
        const lines = members.map(({id,items}) => {
            if (!items.length) return `AniList ${id}：沒有可核對的有效作品`;
            if (items.length > 1) return `AniList ${id}：備份有多個相符紀錄，請核對`;
            const [item] = items;
            const details = [item.row.category,item.row.year ?? item.row.startDate?.year,item.row.format].filter(Boolean).join(" · ");
            const notes = review.comparison.unresolved.find(entry => entry.index === item.index)?.reasons.join("、");
            let evidence = item.evidence?.id === String(id) ? "身分已核實" : "證據不足";
            if (notes) evidence += " · " + notes;
            if (pendingIds.has(id) && !item.evidence?.id) evidence += " · 保留備份原名與年份";
            return `AniList ${id} · ${item.row.title} · 本機 ID ${item.id} · ${details} · ${evidence}`;
        });
        section(families,title + (fullyVerified && keys.size === 1 ? ` · ${ids.length} 部同一組` : " · 逐筆核對"),lines);
    }
}

function stableString(value) {
    return JSON.stringify(value,(_key,item) => item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item);
}

function showDifferences(before,after) {
    const byId = records => new Map(records.map(item => [item.id,item]));
    const old = byId(before.records), current = byId(after.records);
    if (old.size !== before.records.length || current.size !== after.records.length) {
        section(differences,"無法逐筆比對",["其中一份備份包含重複的作品 ID。"]);
        return;
    }
    const comparisons = [
        ["分類",row => row.category],
        ["觀看進度",row => window.AnimeTrackerV11.getNormalAnimeProgress(row).current],
        ["複習進度",row => row.reviewWatched ?? 0],
        ["筆記",row => row.notes ?? row.note ?? ""],
        ["評分",row => row.rating ?? null],
        ["收藏",row => row.favorite ?? false],
        ["刪除標記",row => row.deletedAt ?? null]
    ];
    const changed = [];
    for (const [id,record] of old) {
        const updated = current.get(id);
        if (!updated) { changed.push(`作品 ID ${id}：匯出副本缺少此作品`); continue; }
        const fields = comparisons.filter(([,read]) => stableString(read(record)) !== stableString(read(updated)));
        if (fields.length) changed.push(`作品 ID ${id}：${fields.map(([label]) => label).join("、")}`);
    }
    for (const id of current.keys()) if (!old.has(id)) changed.push(`作品 ID ${id}：匯出副本增加此作品`);
    const oldHistory = before.history.map(stableString).sort();
    const newerHistory = after.history.map(stableString).sort();
    if (stableString(oldHistory) !== stableString(newerHistory)) changed.push("觀看歷史內容有差異。");
    section(differences,`匯入前後核對 · ${before.records.length} → ${after.records.length} 筆作品`,
        changed.length ? changed : ["作品 ID、分類、進度、筆記、評分、收藏、刪除標記與觀看歷史一致。"]);
}

async function render() {
    const version = ++revision;
    families.replaceChildren();
    differences.replaceChildren();
    const original = document.getElementById("original").files[0];
    const exported = document.getElementById("exported").files[0];
    if (!original) { status.textContent = "請先選擇匯入前的備份。"; return; }
    status.textContent = "正在裝置上核對…";
    try {
        const originalText = await original.text();
        const before = window.PrivateSeriesPreview.readBackup(originalText);
        const after = exported ? window.PrivateSeriesPreview.readBackup(await exported.text()) : null;
        if (version !== revision) return;
        status.textContent = `已讀取 ${before.records.length} 筆作品、${before.history.length} 筆觀看歷史。`;
        showFamilies(before);
        if (after) showDifferences(before,after);
    } catch (error) {
        if (version === revision) status.textContent = "無法核對備份：" + (error.message || String(error));
    }
}

for (const id of ["original","exported"]) document.getElementById(id).addEventListener("change",render);
