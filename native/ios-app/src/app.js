import { registerPlugin } from "@capacitor/core";
import { guardMerge, legacyRestorePoints, pruneGeneratedLegacyWorks } from "./imports.js";

const store = registerPlugin("AnimeStore");
const V = globalThis.AnimeTrackerV11;
const categories = new Map([
    ["backlog", "補番中"], ["watching", "正在連載"], ["waiting", "等待開播"],
    ["completed", "已追完"], ["review", "複習中"]
]);
const byId = id => document.getElementById(id);
const editor = byId("editor");
const form = byId("anime-form");
const decision = byId("decision");
const viewport = window.visualViewport;
const dateTime = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeStyle: "short" });
const shapeKeys = new Set(Object.keys(V.createBackup({})).concat([V.HISTORY_KEY, "backupFormat"]));
const active = item => !item.deletedAt && item.category !== "_deleted";
const revisionIsValid = revision => Number.isSafeInteger(revision) && revision >= 0;
const nameOfCategory = key => categories.get(key) || key || "未分類";
let collection;
let projected = [];
let busy = false;
let storageBlocked = false;
let currentTab = "library";
let historyLimit = 50;
let editing = null;

function sizeDialogs() {
    document.documentElement.style.setProperty("--visible-top", `${viewport.offsetTop}px`);
    document.documentElement.style.setProperty("--visible-height", `${viewport.height}px`);
}

if (viewport) {
    viewport.addEventListener("resize", sizeDialogs);
    viewport.addEventListener("scroll", sizeDialogs);
    sizeDialogs();
}

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function button(text, action, options = {}) {
    const element = node("button", text, options.className);
    element.type = "button";
    if (options.label) element.setAttribute("aria-label", options.label);
    if (options.write) {
        element.dataset.write = "";
        element.disabled = busy || storageBlocked || !collection;
    }
    element.addEventListener("click", action);
    return element;
}

function show(message, error = false) {
    const status = byId("status");
    status.textContent = message;
    status.hidden = !message;
    status.toggleAttribute("data-error", error);
    const editorStatus = byId("editor-status");
    editorStatus.textContent = editor.open ? message : "";
    editorStatus.hidden = !editor.open || !message;
    editorStatus.toggleAttribute("data-error", error);
}

function dateLabel(value) {
    const date = new Date(value ?? NaN);
    return Number.isNaN(date.getTime()) ? "時間不詳" : dateTime.format(date);
}

function extraFields(raw) {
    if (!raw || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([key]) => !shapeKeys.has(key)));
}

function backupModel(backup, extras = {}) {
    return {
        animeList: backup[V.STORAGE_KEY], watchHistory: backup.watchHistory, works: backup.works,
        mangaReadHistory: backup[V.MANGA_HISTORY_KEY], settings: backup.settings,
        eventOverrides: backup.eventOverrides, eventAnimeOverrides: backup.eventAnimeOverrides,
        reminders: backup.reminders, preferences: backup.preferences ?? {}, extras
    };
}

function decode(snapshot) {
    const { revision, data } = snapshot;
    if (!revisionIsValid(revision)) throw Error("無法辨識資料庫版本。");
    if (data == null && revision === 0) return { revision, model: backupModel(V.createBackup({})) };
    if (typeof data !== "string") throw Error("找不到已儲存的收藏資料。");
    const checked = V.validateBackup(data);
    if (!checked.valid) throw Error(checked.error);
    const raw = JSON.parse(data.replace(/^\uFEFF/u, ""));
    return { revision, data, model: backupModel(checked.normalized, extraFields(raw)) };
}

function encode(model, exportedAt) {
    const backup = V.createBackup(model, { preserveStoredRecords: true });
    if (exportedAt) backup.exportedAt = exportedAt;
    return JSON.stringify({ ...model.extras, ...backup });
}

function enableControls() {
    const disabled = busy || storageBlocked || !collection;
    document.querySelectorAll("[data-write]").forEach(control => { control.disabled = disabled; });
    byId("retry").hidden = !storageBlocked;
    byId("cancel-edit").disabled = busy;
}

function publish(snapshot) {
    collection = snapshot;
    projected = V.projectAnimeSeries(snapshot.model.animeList).filter(active);
    storageBlocked = false;
    render();
}

async function run(action) {
    if (busy) return;
    busy = true;
    enableControls();
    try { await action(); }
    catch (error) { show(error.message || "操作未完成，請重試。", true); }
    finally {
        busy = false;
        enableControls();
        if (currentTab === "data" && collection) void renderRestores();
    }
}

async function reloadCollection() {
    try {
        publish(decode(await store.read()));
        show("");
    } catch {
        storageBlocked = true;
        throw Error("暫時無法讀取本機資料。請重新讀取後再修改作品。");
    }
}

async function recoverWrite(previous, error, attemptedData) {
    let current;
    try { current = decode(await store.read()); }
    catch {
        storageBlocked = true;
        throw Error("暫時無法確認寫入結果。請重新讀取資料後再試。");
    }
    if (current.revision !== previous.revision) {
        publish(current);
        if (attemptedData && current.data === attemptedData) return;
        if (editor.open) editor.close();
        throw Error("收藏已更新。請重新開啟作品後再試。");
    }
    throw Error(error.message || "資料未儲存，原有收藏已保留。");
}

async function save(next, reason) {
    const previous = collection;
    const data = encode(next);
    if (previous.data === data) return;
    try {
        const result = await store.commit({ expectedRevision: previous.revision, data, ...(reason ? { reason } : {}) });
        if (!revisionIsValid(result.revision) || result.revision <= previous.revision) throw Error("無法確認儲存版本。");
        publish({ revision: result.revision, data, model: next });
    } catch (error) { await recoverWrite(previous, error, data); }
}

function choose(title, detail, actions) {
    byId("decision-title").textContent = title;
    byId("decision-detail").textContent = detail;
    const controls = actions.map(([value, label]) => {
        const control = node("button", label, value === "cancel" ? "" : "primary");
        control.value = value;
        return control;
    });
    byId("decision-actions").replaceChildren(...controls);
    decision.returnValue = "";
    return new Promise(resolve => {
        decision.addEventListener("close", () => resolve(decision.returnValue), { once: true });
        decision.showModal();
    });
}

function matchingRow(id) {
    const rows = collection.model.animeList.filter(row => String(row.id) === id && active(row));
    if (rows.length !== 1) throw Error("找不到可安全編輯的作品。");
    return rows[0];
}

function openEditor(id = null) {
    try {
        const item = id === null ? null : matchingRow(id);
        const progress = V.getNormalAnimeProgress(item);
        const confirmedId = V.getConfirmedAnimeAniListId(item);
        editing = { id, revision: collection.revision };
        form.reset();
        form.elements.title.value = item?.title || "";
        form.elements.anilistId.value = confirmedId || V.normalizeAniListMediaId(item?.pendingAniListId);
        form.elements.anilistId.readOnly = Boolean(confirmedId);
        byId("anilist-help").textContent = confirmedId
            ? "已確認的 AniList 關聯會保留。"
            : "離線輸入只會保存為待確認編號。";
        form.elements.category.replaceChildren(...[...categories].map(([key, label]) => new Option(label, key)));
        if (item?.category && !categories.has(item.category)) {
            form.elements.category.add(new Option(nameOfCategory(item.category), item.category));
        }
        form.elements.category.value = item?.category || "backlog";
        form.elements.currentEpisode.value = progress.current;
        form.elements.totalEpisodes.value = progress.total ?? "";
        form.elements.currentEpisode.readOnly = item?.category === "review";
        form.elements.totalEpisodes.readOnly = item?.category === "review";
        form.elements.rating.value = item?.rating ?? "";
        form.elements.notes.value = item?.notes ?? item?.note ?? "";
        byId("editor-title").textContent = item ? "編輯作品" : "新增作品";
        byId("delete-anime").hidden = !item;
        byId("editor-status").hidden = true;
        editor.showModal();
    } catch (error) { show(error.message, true); }
}

function editsFromForm() {
    const title = form.elements.title.value.trim();
    if (!title) throw Error("請輸入作品名稱。");
    const claim = form.elements.anilistId.value.trim();
    const anilistId = V.normalizeAniListMediaId(claim);
    if (claim && !anilistId) throw Error("AniList ID 必須是有效的正整數。");
    return {
        title, anilistId, category: form.elements.category.value,
        currentEpisode: Number(form.elements.currentEpisode.value),
        totalEpisodes: form.elements.totalEpisodes.value ? Number(form.elements.totalEpisodes.value) : null,
        rating: form.elements.rating.value ? Number(form.elements.rating.value) : null,
        notes: form.elements.notes.value
    };
}

async function saveEditor() {
    if (!editing || editing.revision !== collection.revision) throw Error("收藏已更新，請重新開啟作品。");
    const previous = editing.id === null ? null : matchingRow(editing.id);
    const { title, anilistId, category, currentEpisode, totalEpisodes, rating, notes } = editsFromForm();
    const now = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt) || 0) + 1)).toISOString();
    const model = collection.model;
    let rows = model.animeList;
    let item = previous;
    if (!item) {
        item = V.migrateAnime({
            title, titleSource: "manual", titleManuallyEdited: true, category, categorySource: "manual",
            categoryManuallyEdited: true, currentEpisode, totalEpisodes, rating, notes, note: notes
        }, now);
        rows = [...rows, item];
    } else {
        if (category !== item.category) {
            const moved = V.moveAnimeCategoryById(rows, item.id, category, now);
            rows = moved.list;
            item = moved.anime;
        }
        if (title !== item.title) {
            const renamed = V.updateAnimeTitleById(rows, item.id, title, now);
            rows = renamed.list;
            item = renamed.anime;
        }
        const progress = V.getNormalAnimeProgress(item);
        const corrections = {
            ...(currentEpisode !== progress.current ? { currentEpisode } : {}),
            ...(totalEpisodes !== progress.total ? { totalEpisodes } : {})
        };
        item = V.correctAnimeDetailProgress(item, corrections, now).anime;
        if ((item.rating ?? null) !== rating) item = { ...item, rating, updatedAt: now };
        if ((item.notes ?? item.note ?? "") !== notes) item = { ...item, notes, note: notes, updatedAt: now };
        rows = rows.map(row => String(row.id) === editing.id && active(row) ? item : row);
    }
    if (!V.getConfirmedAnimeAniListId(item) && anilistId !== V.normalizeAniListMediaId(item.pendingAniListId)) {
        const { pendingAniListId, ...fields } = item;
        item = { ...fields, ...(anilistId ? { pendingAniListId: anilistId } : {}), updatedAt: now };
        rows = rows.map(row => String(row.id) === String(item.id) && active(row) ? item : row);
    }
    if (item !== previous) {
        await save({ ...model, animeList: rows, works: V.migrateWorks([item], model.works, now) });
        editor.close();
        show(previous ? "作品已儲存。" : "已新增作品。");
    } else {
        editor.close();
        show("作品資料未變更。");
    }
}

async function addProgress(id) {
    const model = collection.model;
    const item = matchingRow(id);
    const update = item.category === "review" ? V.updateAnimeReviewProgress : V.updateAnimeProgress;
    const result = update(model.animeList, item.id, 1);
    if (!result.changed) return show("已達目前總集數。");
    await save({
        ...model, animeList: result.list, watchHistory: [...model.watchHistory, result.historyRecord],
        works: V.migrateWorks([result.anime], model.works)
    });
    show("已記錄觀看進度。");
}

async function deleteEditor() {
    if (!editing || editing.revision !== collection.revision) throw Error("收藏已更新，請重新開啟作品。");
    const item = matchingRow(editing.id);
    if (await choose("刪除作品", `將從收藏移除「${item.title}」，並保留觀看歷史及還原點。`,
        [["cancel", "取消"], ["delete", "確認刪除"]]) !== "delete") return;
    const model = collection.model;
    const result = V.markAnimeDeletedById(model.animeList, item.id);
    if (!result.changed) throw Error("無法刪除此作品。");
    await save({ ...model, animeList: result.list, works: V.migrateWorks([result.anime], model.works) }, "刪除前還原點");
    editor.close();
    show("作品已刪除。");
}

function makeCard(item) {
    const card = node("article", undefined, "card");
    card.dataset.animeId = String(item.id);
    const top = node("div", undefined, "card-top");
    const presentation = V.getAnimeTitlePresentation(item);
    const title = presentation.title || "未命名作品";
    const badge = node("span", nameOfCategory(item.category), "badge");
    badge.dataset.category = item.category;
    top.append(node("h3", title), badge);
    card.append(top);
    const progress = V.getNormalAnimeProgress(item);
    const current = item.category === "review" ? Number(item.reviewWatched) || 0 : progress.current;
    const identity = V.getConfirmedAnimeAniListId(item);
    const pending = V.normalizeAniListMediaId(item.pendingAniListId) || V.getAnimeAniListIdentity(item);
    const information = [
        presentation.year, identity ? `AniList ${identity}` : pending && `待確認 AniList ${pending}`,
        `${current} / ${progress.total ?? "?"} 集`,
        item.rating != null && `評分 ${item.rating} / 10`
    ].filter(Boolean);
    card.append(node("p", information.join(" · "), "subtle"));
    if (progress.total) {
        const bar = node("progress");
        bar.max = progress.total;
        bar.value = Math.min(current, progress.total);
        bar.setAttribute("aria-label", "觀看進度");
        card.append(bar);
    }
    const notes = item.notes ?? item.note;
    if (notes) card.append(node("p", notes, "card-note"));
    const actions = node("div", undefined, "actions");
    actions.append(
        button("編輯", () => openEditor(String(item.id)), { label: `編輯 ${title}`, write: true }),
        button("+1 集", () => run(() => addProgress(String(item.id))), { label: `${title} 增加一集`, write: true })
    );
    card.append(actions);
    return card;
}

function renderLibrary() {
    const output = byId("collection");
    const empty = byId("library-empty");
    output.replaceChildren();
    if (!collection) return;
    const query = byId("search").value.trim();
    const category = byId("category-filter").value;
    const currentlyWatching = category === "currently-watching";
    const subject = V.normalizeText(query);
    const matches = new Set(V.searchFilterSort(collection.model.animeList, query, category && !currentlyWatching ? { status: [category] } : {})
        .map(item => String(item.id)));
    const allSeries = new Map();
    const series = new Map();
    let displayed = 0;
    for (const item of projected) {
        const key = V.getAnimeSeriesKey(item);
        if (!allSeries.has(key)) allSeries.set(key, []);
        allSeries.get(key).push(item);
        if (currentlyWatching && !V.isAnimeCurrentlyWatching(item)) continue;
        if (category && !currentlyWatching && item.category !== category) continue;
        if (!matches.has(String(item.id)) && !(subject && (
            V.normalizeText(V.getAnimeSeriesDisplayLabel(item)).includes(subject)
            || V.getAnimeAniListIdentity(item) === subject
            || V.normalizeAniListMediaId(item.pendingAniListId) === subject
        ))) continue;
        displayed++;
        if (!series.has(key)) series.set(key, []);
        series.get(key).push(item);
    }
    const general = node("div", undefined, "cards");
    for (const [key, items] of series) {
        const group = allSeries.get(key);
        if (group.length < 2) {
            general.append(makeCard(items[0]));
            continue;
        }
        group.sort(V.compareAnimeSeriesRelease);
        const section = node("section", undefined, "series");
        const name = V.getAnimeSeriesDisplayLabel(group[0]) || V.getAnimeTitlePresentation(group[0]).title;
        section.append(node("h2", name));
        const cards = node("div", undefined, "cards");
        items.sort(V.compareAnimeSeriesRelease).forEach(item => cards.append(makeCard(item)));
        section.append(cards);
        output.append(section);
    }
    if (general.childElementCount) output.append(general);
    byId("collection-count").textContent = `${displayed} / ${projected.length} 部`;
    empty.hidden = displayed > 0;
    empty.textContent = projected.length ? "目前沒有符合搜尋或分類的作品。" : "收藏目前是空的。可以新增作品，或從資料管理匯入備份。";
}

function renderHistory() {
    if (!collection) return;
    const { watchHistory, animeList } = collection.model;
    const titles = new Map(animeList.map(item => [String(item.id), item.title]));
    byId("history-count").textContent = `${watchHistory.length.toLocaleString("zh-TW")} 筆`;
    byId("history-empty").hidden = watchHistory.length > 0;
    byId("more-history").hidden = watchHistory.length <= historyLimit;
    const recent = [...watchHistory].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, historyLimit);
    byId("history-list").replaceChildren(...recent.map(entry => {
        const row = node("li");
        const title = entry.title || titles.get(String(entry.animeId)) || "作品";
        const episode = entry.episode ?? entry.reviewEpisode;
        row.append(node("strong", title), node("p", [
            dateLabel(entry.at), episode != null && `第 ${episode} 集`, entry.review || entry.type === "review" ? "複習" : ""
        ].filter(Boolean).join(" · "), "subtle"));
        return row;
    }));
}

let restoreRead = 0;
async function renderRestores() {
    const request = ++restoreRead;
    const output = byId("restore-points");
    const status = byId("restore-status");
    try {
        const { points } = await store.listRestorePoints();
        if (request !== restoreRead) return;
        status.textContent = points.length ? "" : "目前沒有本機還原點。";
        output.replaceChildren(...points.map(point => {
            const row = node("li", undefined, "row");
            const description = node("div");
            description.append(node("strong", point.reason), node("p", dateLabel(point.createdAt), "subtle"));
            const actions = node("div", undefined, "actions");
            actions.append(button("還原", () => run(() => restorePoint(point)), {
                label: `還原 ${point.reason}`, write: true
            }), button("匯出", () => run(() => store.shareRestorePoint({ id: point.id })), {
                label: `匯出還原點 ${point.reason}`
            }));
            row.append(description, actions);
            return row;
        }));
    } catch {
        if (request === restoreRead) status.textContent = "無法讀取本機還原點。";
    }
}

async function restorePoint(point) {
    if (await choose("還原收藏", `還原 ${dateLabel(point.createdAt)} 的「${point.reason}」前會保留目前資料。`,
        [["cancel", "取消"], ["restore", "確認還原"]]) !== "restore") return;
    const previous = collection;
    try {
        const snapshot = decode(await store.restore({ expectedRevision: previous.revision, id: point.id }));
        if (snapshot.revision <= previous.revision) throw Error("無法確認還原版本。");
        publish(snapshot);
        show("已還原收藏。");
    } catch (error) { await recoverWrite(previous, error); }
}

async function importJSON() {
    const file = await store.pickJSON();
    if (file.cancelled) return;
    if (typeof file.data !== "string") throw Error("無法讀取所選檔案。");
    let raw;
    try { raw = JSON.parse(file.data.replace(/^\uFEFF/u, "")); }
    catch { throw Error("備份不是有效的 JSON"); }
    const points = legacyRestorePoints(V, raw, (normalized, exportedAt) =>
        encode(backupModel(normalized, extraFields(normalized)), exportedAt));
    if (points) {
        if (await choose("匯入封存還原點", `將新增 ${points.length} 份還原點。現有收藏會維持原樣。`,
            [["cancel", "取消"], ["archive", "匯入還原點"]]) !== "archive") return;
        const previous = collection;
        let result;
        try { result = await store.importRestorePoints({ expectedRevision: previous.revision, points }); }
        catch (error) { await recoverWrite(previous, error); return; }
        if (!revisionIsValid(result.revision) || !revisionIsValid(result.importedCount)
            || result.importedCount > points.length) throw Error("無法確認還原點的匯入結果。");
        if (result.revision !== previous.revision) publish(decode(await store.read()));
        show(`已匯入 ${result.importedCount} 份本機還原點。`);
        return;
    }
    const version = V.validateBackup(raw);
    if (!version.valid) throw Error(version.error);
    const { animeCount, historyCount } = version.preview;
    const mode = await choose("匯入 JSON 備份",
        `備份包含 ${animeCount} 部作品與 ${historyCount} 筆歷史。取代收藏前會保留本機還原點。`,
        [["cancel", "取消"], ["merge", "合併匯入"], ["replace", "取代收藏"]]);
    if (mode !== "merge" && mode !== "replace") return;
    const model = collection.model;
    // Check raw timestamps before legacy migration can supply a default date.
    const plan = mode === "merge" ? guardMerge(V, version.normalized, model) : { backup: raw, retained: 0 };
    const imported = V.importBackup(model, plan.backup, mode);
    const works = mode === "merge" && !version.normalized.works.length
        ? pruneGeneratedLegacyWorks(V, imported, model) : imported.works;
    const next = {
        ...model, ...imported, works, settings: { ...model.settings, ...imported.settings },
        extras: { ...model.extras, ...extraFields(raw) }
    };
    await save(next, "匯入前還原點");
    const retained = plan.retained ? `保留 ${plan.retained} 筆已刪除作品。` : "";
    show(`已匯入 ${imported.importedAnimeCount} 部作品與 ${historyCount} 筆觀看歷史。${retained}`);
}

async function exportJSON() {
    // Read SQLite directly so a background writer cannot export outdated data.
    const snapshot = decode(await store.read());
    if (snapshot.revision !== collection.revision) publish(snapshot);
    const data = encode(snapshot.model);
    const date = new Date().toISOString().slice(0, 10);
    await store.shareJSON({ data, filename: `anime_tracker_v11_${date}.json` });
}

function render() {
    if (currentTab === "library") renderLibrary();
    if (currentTab === "history") renderHistory();
    enableControls();
}

function selectTab(tab) {
    currentTab = tab;
    document.querySelectorAll("[data-tab]").forEach(button => {
        const selected = button.dataset.tab === tab;
        button.setAttribute("aria-pressed", String(selected));
        byId(button.dataset.tab).hidden = !selected;
    });
    render();
    if (tab === "data" && collection) void renderRestores();
}

categories.forEach((label, category) => byId("category-filter").add(new Option(label, category)));
byId("category-filter").add(new Option("正在看", "currently-watching"), 1);
document.querySelectorAll("[data-tab]").forEach(control => control.addEventListener("click", () => selectTab(control.dataset.tab)));
document.querySelector(".brand").addEventListener("click", event => {
    event.preventDefault();
    selectTab("library");
});
byId("search").addEventListener("input", renderLibrary);
byId("category-filter").addEventListener("change", renderLibrary);
byId("add").addEventListener("click", () => openEditor());
byId("retry").addEventListener("click", () => run(reloadCollection));
byId("cancel-edit").addEventListener("click", () => editor.close());
byId("delete-anime").addEventListener("click", () => run(deleteEditor));
byId("import-json").addEventListener("click", () => run(importJSON));
byId("export-json").addEventListener("click", () => run(exportJSON));
byId("more-history").addEventListener("click", () => { historyLimit += 50; renderHistory(); });
editor.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
editor.addEventListener("close", () => { editing = null; });
form.addEventListener("submit", event => { event.preventDefault(); void run(saveEditor); });
void run(reloadCollection);
