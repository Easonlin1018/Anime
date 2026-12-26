(async function () {
    "use strict";
    if (window.animeUiReady) await window.animeUiReady;
    const V = window.AnimeTrackerV11;
    if (!V) return;
    const parse = (key, fallback) => { try { const value=JSON.parse((window.getAnimeStartupStoredItem ? window.getAnimeStartupStoredItem(key) : localStorage.getItem(key)) || ""); return value ?? fallback; } catch { return fallback; } };
    const esc = value => typeof window.escapeHtml === "function" ? window.escapeHtml(String(value ?? "")) : String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
    const mediaLabels = { anime:"🎬 動畫", manga:"📚 漫畫", novel:"📖 小說" };
    const readingLabels = { planning:"準備閱讀", reading:"閱讀中", completed:"已讀完", paused:"暫停", dropped:"棄讀" };
    const statusLabels = { releasing:"連載中", finished:"已完結", hiatus:"休刊", cancelled:"已取消", not_yet_released:"尚未出版", unknown:"未知" };
    const suggestionPanels = new WeakMap();
    const mangaTranslations = new Map();
    const mangaDisplayName = item => V.mangaTitleLocalization(item)?.title || item.title;
    let works = V.migrateWorks(typeof animeList === "undefined" ? [] : animeList, parse(V.WORKS_KEY, []));
    let mangaHistory = parse(V.MANGA_HISTORY_KEY, []);
    let filters = {};
    let query = "";
    let catalogRequest = null;
    let mangaScheduleEditor = null;
    let mangaDeleteUndo = null;
    const mangaTitleAttempts = new Map();
    const mangaTitleBatchSize = 4;
    let mangaTitleRefresh = null;
    let mangaTitleBatchTimer;
    let mangaTitleRetryTimer;
    const chapterCacheKey = "anime_tracker_manga_chapter_cache_v1";
    const chapterRefreshInterval = 4 * 60 * 60 * 1000;
    const chapterRetryInterval = 15 * 60 * 1000;
    const chapterBatchSize = 6;
    const chapterChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel(chapterCacheKey) : null;
    let chapterCache = { entries:{},retryAt:0,revision:0 };
    let chapterDatabase;
    let chapterWorksRaw;
    let chapterWorks = [];
    let chapterRefresh = null;
    let chapterBatchTimer;
    const publisherScheduleCacheKey = "manga-publisher-schedule-catalog-v1";
    const publisherScheduleChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel(publisherScheduleCacheKey) : null;
    const scheduleGeneration = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
    let publisherSchedules = [];
    let publisherScheduleGeneration = -1;
    let publisherScheduleCacheRead = false;
    let publisherScheduleRefresh = null;
    let publisherScheduleRetryAt = 0;

    function applyPublisherSchedules(snapshot) {
        const generation = scheduleGeneration(snapshot?.acceptedGeneration);
        if (generation <= publisherScheduleGeneration) return;
        const records = V.parseMangaPublisherSchedules(snapshot);
        if (!records) return;
        publisherScheduleGeneration = generation;
        publisherSchedules = records;
        repaintMangaScheduleRows();
        window.refreshMangaSchedulePages?.();
    }

    async function loadPublisherSchedules() {
        try { applyPublisherSchedules(await window.animeStorageVault?.get(publisherScheduleCacheKey)); }
        catch { /* The optional catalog leaves manual scheduling available. */ }
    }

    function refreshPublisherSchedules() {
        if (publisherScheduleRefresh || document.hidden || (publisherScheduleCacheRead && Date.now() < publisherScheduleRetryAt)) return;
        publisherScheduleRefresh = (async () => {
            if (!publisherScheduleCacheRead) {
                publisherScheduleCacheRead = true;
                await loadPublisherSchedules();
            }
            if (navigator.onLine === false || window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return;
            publisherScheduleRetryAt = Date.now() + 5 * 60_000;
            const vault = window.animeStorageVault;
            if (!vault) return;
            // Order overlapping requests across tabs before either fetch reaches the network.
            const started = await vault.update(publisherScheduleCacheKey,snapshot => {
                const next = Math.max(scheduleGeneration(snapshot?.requestGeneration),scheduleGeneration(snapshot?.acceptedGeneration)) + 1;
                if (!Number.isSafeInteger(next)) throw new Error("漫畫排程快取版本超出範圍。");
                return { ...snapshot,requestGeneration:next };
            });
            const generation = started.requestGeneration;
            const response = await fetch("manga-next-chapter-schedules.json",{ mode:"same-origin",credentials:"same-origin",redirect:"error",
                cache:"no-cache",signal:globalThis.AbortSignal?.timeout?.(7000) });
            if (!response.ok) return;
            const text = await response.text();
            let raw = null;
            if (text.length <= 262144) {
                try { raw = JSON.parse(text); } catch { /* Invalid responses never become evidence. */ }
            }
            if (!V.parseMangaPublisherSchedules(raw) || window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return;
            // Only an accepted response supersedes a request. A valid empty feed is a withdrawal.
            const accepted = await vault.update(publisherScheduleCacheKey,snapshot =>
                generation > scheduleGeneration(snapshot?.acceptedGeneration) ? {
                    schemaVersion:raw.schemaVersion,records:raw.records,
                    requestGeneration:snapshot.requestGeneration,acceptedGeneration:generation
                } : snapshot);
            if (accepted.acceptedGeneration === generation) publisherScheduleChannel?.postMessage(generation);
            applyPublisherSchedules(accepted);
            publisherScheduleRetryAt = Date.now() + 60 * 60_000;
        })().catch(() => {}).finally(() => { publisherScheduleRefresh = null; });
    }

    function projectedMangaSchedule(manga,now) {
        return V.projectMangaPublisherSchedule(manga,publisherSchedules,now);
    }

    function openChapterDatabase() {
        if (!chapterDatabase) {
            chapterDatabase = new Promise((resolve,reject) => {
                const request = indexedDB.open(chapterCacheKey,1);
                request.onupgradeneeded = () => request.result.createObjectStore("cache");
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            }).catch(error => {
                chapterDatabase = null;
                throw error;
            });
        }
        return chapterDatabase;
    }

    async function reloadChapterCache() {
        if (typeof indexedDB === "undefined") return;
        try {
            const database = await openChapterDatabase();
            const cache = await new Promise((resolve,reject) => {
                const request = database.transaction("cache").objectStore("cache").get("current");
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            if (!Number.isSafeInteger(cache?.revision) || cache.revision <= chapterCache.revision
                || !cache.entries || typeof cache.entries !== "object" || Array.isArray(cache.entries)) return;
            const entries = Object.entries(cache.entries).filter(([key,entry]) =>
                /^(?:anilist:|wikidata:Q)[1-9]\d*$/u.test(key) && Number.isFinite(entry?.nextCheck));
            chapterCache = { entries:Object.fromEntries(entries),retryAt:Number.isFinite(cache.retryAt) ? cache.retryAt : 0,
                revision:cache.revision };
            repaintMangaChapters();
        } catch { /* Counts remain usable in memory if the optional cache is unavailable. */ }
    }

    async function saveChapterCache() {
        if (typeof indexedDB === "undefined") return;
        try {
            const database = await openChapterDatabase();
            await new Promise((resolve,reject) => {
                const transaction = database.transaction("cache","readwrite");
                transaction.oncomplete = resolve;
                transaction.onabort = () => reject(transaction.error);
                transaction.objectStore("cache").put(chapterCache,"current");
            });
            chapterChannel?.postMessage("updated");
        } catch { /* This cache must not consume the collection's localStorage quota. */ }
    }

    function mangaChapterCacheEntry(manga) {
        const target = V.mangaChapterLookupTarget(manga);
        const entry = target && chapterCache.entries[target.key];
        const id = V.normalizeAniListMediaId(entry?.anilistId);
        return id && (!target.anilistId || target.anilistId === id)
            && Number.isSafeInteger(entry.publishedChapters) && entry.publishedChapters > 0
            && /^[1-9]\d*$/u.test(entry.mangaBakaId) ? entry : null;
    }

    function mangaChapterContent(manga, detail) {
        const entry = mangaChapterCacheEntry(manga);
        if (!entry) return detail && V.mangaChapterLookupTarget(manga) ? "最新話數未確認" : "";
        const count = `已出 ${entry.publishedChapters} 話`;
        const source = `<a href="https://mangabaka.org/series/${entry.mangaBakaId}" target="_blank" rel="noopener noreferrer">MangaBaka</a>`;
        if (!detail) return `${count} <span class="tiny-note">· ${source}</span>`;
        const checked = new Date(entry.checkedAt);
        const date = Number.isFinite(checked.getTime()) ? ` · ${esc(checked.toLocaleDateString("zh-TW"))} 查詢` : "";
        return `${count}<div class="tiny-note">來源 ${source}${date}
            · <a href="https://mangabaka.org/about/data-license" target="_blank" rel="noopener noreferrer">資料授權</a></div>`;
    }

    function mangaChapterMarkup(manga, detail = false) {
        const content = mangaChapterContent(manga,detail);
        const key = V.mangaChapterLookupTarget(manga)?.key || "";
        return `<div class="manga-card-published" data-manga-publication="${esc(manga.id)}" data-publication-key="${esc(key)}"${detail ? " data-publication-detail" : ""}${content ? "" : " hidden"}>${content}</div>`;
    }

    function storedMangas() {
        try {
            const raw = localStorage.getItem(V.WORKS_KEY);
            if (chapterWorksRaw !== raw) {
                chapterWorksRaw = raw;
                chapterWorks = [];
                const saved = JSON.parse(raw || "[]");
                if (Array.isArray(saved)) {
                    chapterWorks = saved.filter(work => !work?.deletedAt && Array.isArray(work?.mediaEntries))
                        .flatMap(work => work.mediaEntries.filter(entry => entry?.mediaType === "manga" && !entry.deletedAt));
                }
            }
            return chapterWorks;
        } catch { return []; }
    }

    function repaintMangaChapters() {
        window.LibraryStudio?.publicationChanged();
        const nodes = document.querySelectorAll("[data-manga-publication]");
        if (!nodes.length) return;
        const entries = new Map(storedMangas().map(entry => [String(entry.id),entry]));
        nodes.forEach(node => {
            const manga = entries.get(node.dataset.mangaPublication);
            const key = V.mangaChapterLookupTarget(manga)?.key;
            const content = key && node.dataset.publicationKey === key
                ? mangaChapterContent(manga,node.hasAttribute("data-publication-detail")) : "";
            node.hidden = !content;
            if (node.innerHTML !== content) node.innerHTML = content;
        });
    }

    function chapterRefreshAvailable() {
        return navigator.onLine !== false && !document.hidden && window.__ANIME_STARTUP_STORAGE__?.persisted !== false;
    }

    async function queryMangaChapters() {
        await reloadChapterCache();
        if (!chapterRefreshAvailable() || chapterCache.retryAt > Date.now()) return;
        const targets = new Map();
        const currentKeys = new Set();
        for (const manga of storedMangas()) {
            const target = V.mangaChapterLookupTarget(manga);
            if (!target) continue;
            currentKeys.add(target.key);
            if ((chapterCache.entries[target.key]?.nextCheck || 0) <= Date.now()) targets.set(target.key,target);
        }
        if (!targets.size) return;
        let changed = false;
        try {
            const batch = [...targets.values()].slice(0,chapterBatchSize);
            for (const target of batch) {
                if (!chapterRefreshAvailable()) break;
                const stillTracked = () => storedMangas().some(manga => V.mangaChapterLookupTarget(manga)?.key === target.key);
                if (!stillTracked()) continue;
                const stored = chapterCache.entries[target.key];
                try {
                    const id = target.anilistId || await V.lookupWikidataMangaAniListId(target.wikidataId);
                    if (!stillTracked()) continue;
                    if (stored?.publishedChapters && stored.anilistId !== id) {
                        chapterCache.entries[target.key] = { nextCheck:Date.now() + chapterRetryInterval };
                        changed = true;
                        repaintMangaChapters();
                    }
                    const observed = id && await V.fetchMangaChapterCount(id);
                    if (!stillTracked()) continue;
                    const now = Date.now();
                    chapterCache.entries[target.key] = observed
                        ? { ...observed,anilistId:id,checkedAt:now,nextCheck:now + chapterRefreshInterval }
                        : { nextCheck:now + 24 * 60 * 60 * 1000 };
                    changed = true;
                    if (observed || stored?.publishedChapters) repaintMangaChapters();
                } catch (error) {
                    changed = true;
                    if (error?.status === 429 || error?.status >= 500) {
                        const delay = Math.max(chapterRetryInterval,Number(error.retryAfterMs) || 0);
                        chapterCache.retryAt = Date.now() + delay;
                        break;
                    }
                    chapterCache.entries[target.key] = { ...chapterCache.entries[target.key],nextCheck:Date.now() + chapterRetryInterval };
                }
                if (target !== batch.at(-1)) await new Promise(resolve => setTimeout(resolve,1200));
            }
            if (targets.size > chapterBatchSize && chapterRefreshAvailable() && chapterCache.retryAt <= Date.now()) {
                clearTimeout(chapterBatchTimer);
                chapterBatchTimer = setTimeout(refreshMangaChapters,30_000);
            }
        } finally {
            if (changed) {
                chapterCache.entries = Object.fromEntries(Object.entries(chapterCache.entries)
                    .filter(([key]) => currentKeys.has(key)));
                chapterCache.revision = Math.max(Date.now(),chapterCache.revision + 1);
                await saveChapterCache();
            }
        }
    }

    function refreshMangaChapters() {
        if (chapterRefresh || !chapterRefreshAvailable()) return;
        const locks = navigator.locks;
        const refresh = locks?.request
            ? locks.request(chapterCacheKey,{ifAvailable:true},lock => lock ? queryMangaChapters() : undefined)
            : queryMangaChapters();
        chapterRefresh = refresh.catch(error => console.warn("漫畫話數更新暫時無法執行",error))
            .finally(() => { chapterRefresh = null; });
    }

    function mangaTitlePageIsVisible() {
        return document.querySelector('[data-v11-page-group="manga"]')?.hidden === false;
    }

    function storedMangaWorks() {
        const saved = JSON.parse(localStorage.getItem(V.WORKS_KEY) || "[]");
        return Array.isArray(saved) ? saved : [];
    }

    function mangaTitleTargetKey(target) {
        return JSON.stringify([target.workId,target.mediaId,target.sourceProvider,target.sourceId,target.title,target.sourceToken]);
    }

    async function updateStoredMangaTitles(mediaId) {
        const now = Date.now();
        for (const [key,retryAt] of mangaTitleAttempts) if (retryAt <= now) mangaTitleAttempts.delete(key);
        const targets = storedMangaWorks().flatMap(work =>
            Array.isArray(work?.mediaEntries) ? work.mediaEntries.flatMap(entry => {
                if (mediaId && String(entry?.id) !== mediaId) return [];
                const target = V.mangaLocalizationTarget(work,entry);
                return target && !mangaTitleAttempts.has(mangaTitleTargetKey(target)) ? [target] : [];
            }) : []);
        if (!targets.length) return;
        const batch = targets.slice(0,mangaTitleBatchSize);
        for (const target of batch) mangaTitleAttempts.set(mangaTitleTargetKey(target), now + 30 * 60 * 1000);
        const pendingCatalog = new Set();
        const pendingSources = new Set();
        try {
            const found = await V.lookupStoredMangaTitles(batch,{pending:pendingSources});
            if (!found.length) return;
            const items = found.map(match => ({ ...match.item, catalogOnly:match.catalogOnly }));
            const titles = await localizeMangaTitles(items,undefined,pendingCatalog);
            const patches = found.map((match,index) => ({ ...match,item:titles[index] }));
            const saved = await window.withAnimeStorageWrite(() => {
                const result = V.applyStoredMangaTitles(storedMangaWorks(),patches);
                if (!result.changed) return false;
                commitMangaWorks(result.works);
                return true;
            });
            if (saved) {
                repaintStoredMangaTitles(works);
                repaintMangaScheduleRows();
            }
        } finally {
            const retryIn = 60_000;
            for (const target of batch) {
                if (target.sourceProvider === "anilist" && pendingCatalog.has(target.sourceId)) pendingSources.add("anilist:" + target.sourceId);
                if (pendingSources.has(target.sourceProvider + ":" + target.sourceId)) {
                    mangaTitleAttempts.set(mangaTitleTargetKey(target),Date.now() + retryIn);
                }
            }
            const hasMore = mediaId || targets.length > batch.length;
            if (mangaTitlePageIsVisible() && hasMore) {
                clearTimeout(mangaTitleBatchTimer);
                mangaTitleBatchTimer = setTimeout(() => refreshStoredMangaTitles(),12_000);
            }
            if (mangaTitlePageIsVisible() && pendingSources.size) {
                clearTimeout(mangaTitleRetryTimer);
                mangaTitleRetryTimer = setTimeout(() => refreshStoredMangaTitles(),retryIn);
            }
        }
    }

    function refreshStoredMangaTitles(mediaId = "") {
        if (mangaTitleRefresh || !chapterRefreshAvailable() || (!mediaId && !mangaTitlePageIsVisible())) return;
        const locks = navigator.locks;
        const refresh = locks?.request
            ? locks.request("anime-manga-title-refresh",{ifAvailable:true}, lock => lock ? updateStoredMangaTitles(mediaId) : undefined)
            : updateStoredMangaTitles(mediaId);
        mangaTitleRefresh = refresh.catch(() => {
            // Display names are optional; an unavailable source or a full store leaves the collection usable.
        }).finally(() => { mangaTitleRefresh = null; });
    }

    function repaintStoredMangaTitles(saved) {
        const entries = new Map(saved.flatMap(work => work?.deletedAt || !Array.isArray(work?.mediaEntries) ? []
            : work.mediaEntries.filter(item => item?.mediaType === "manga" && !item.deletedAt)
                .map(item => [JSON.stringify([String(work.workId),String(item.id)]),item])));
        const findEntry = (workId,mediaId) => entries.get(JSON.stringify([workId,mediaId]));
        document.querySelectorAll("#cross-media-list .cross-media-title button[data-open-work][data-media-id]").forEach(button => {
            const manga = findEntry(button.dataset.openWork,button.dataset.mediaId);
            if (!manga || button.textContent === mangaDisplayName(manga)) return;
            button.textContent = mangaDisplayName(manga);
            const card = button.closest(".manga-card");
            card.querySelector("[data-delete-manga]")?.setAttribute("aria-label","刪除漫畫 " + mangaDisplayName(manga));
            updateMangaOriginalName(card,button.parentElement,manga);
        });
        appendContinueReading(document.getElementById("v11-continue-reading"));

        const modal = document.getElementById("v11-detail-modal");
        const form = modal?.querySelector(".cross-media-manga-form");
        if (modal?.hidden !== false || !form) return;
        const manga = findEntry(form.dataset.workId,form.dataset.mediaId);
        const heading = document.getElementById("v11-detail-title");
        if (!manga || !heading || heading.textContent === mangaDisplayName(manga)) return;
        heading.textContent = mangaDisplayName(manga);
        const summary = modal.querySelector(".manga-detail-summary > div");
        if (summary) updateMangaOriginalName(summary,summary.querySelector(".manga-detail-progress"),manga);
        const input = form.elements.title;
        if (input && input !== document.activeElement && input.value === input.defaultValue) {
            input.defaultValue = input.value = mangaDisplayName(manga);
        }
    }

    function updateMangaOriginalName(container, after, manga) {
        const current = container.querySelector(".manga-original-name");
        const caption = mangaOriginalName(manga);
        if (current) current.outerHTML = caption;
        else if (caption) after?.insertAdjacentHTML("afterend",caption);
    }

    function persist() {
        window.assertAnimeStorageWriteLock?.();
        window.assertAnimeStartupWritable?.();
        works = V.migrateWorks(typeof animeList === "undefined" ? [] : animeList, works);
        localStorage.setItem(V.WORKS_KEY, JSON.stringify(works));
        localStorage.setItem(V.MANGA_HISTORY_KEY, JSON.stringify(mangaHistory));
    }
    function syncAnime(persistReferences = false) { works = V.migrateWorks(typeof animeList === "undefined" ? [] : animeList, works); if (persistReferences && window.__ANIME_STARTUP_STORAGE__?.persisted !== false) persist(); }
    function activeMediaEntries(work) { return (work?.mediaEntries || []).filter(entry => !entry.deletedAt); }
    function findWork(workId) { return works.find(work => String(work.workId) === String(workId)); }
    function findWorkByMediaId(mediaId, includeDeleted = false, type = null) {
        return works.find(work => (includeDeleted ? work.mediaEntries : activeMediaEntries(work))
            .some(entry => (!type || entry.mediaType === type) && String(entry.id) === String(mediaId)));
    }
    function findMedia(mediaId, includeDeleted = false) {
        const work = findWorkByMediaId(mediaId,includeDeleted,"manga");
        if (work?.deletedAt && !includeDeleted) return null;
        const entries = includeDeleted ? work?.mediaEntries ?? [] : activeMediaEntries(work);
        return entries.find(entry => entry.mediaType === "manga" && String(entry.id) === String(mediaId)) || null;
    }
    function mediaTypes(work) { return new Set(activeMediaEntries(work).map(entry => entry.mediaType)); }
    function mediaBadges(work) { return ["anime","manga","novel"].filter(type => mediaTypes(work).has(type)).map(type => `<span class="v11-badge cross-media-badge" aria-label="${mediaLabels[type]}">${mediaLabels[type]}</span>`).join(""); }

    // Public publication metadata stays out of backups, sync and the user's
    // progress. Resolve the target again after each request, including deletes.
    const volumeCacheKey = "novel-publication-v1";
    const volumeInterval = 6 * 60 * 60_000;
    const volumeRetry = 15 * 60_000;
    let volumeCache = {};
    let volumeRefresh, volumeTimer, volumeQueued = false;

    function novelPublicationText(book,record,detail) {
        if (!record) return navigator.onLine === false ? "離線 · 卷數待查" : "正在查詢日版卷數…";
        if (record.status === "conflict") return "來源不一致 · 卷數待確認";
        if (record.status === "unverified") return "作品來源待確認";
        if (record.status !== "known" || !Number.isSafeInteger(record.published) || record.published < 1) {
            return record.failed ? "卷數暫時查不到，稍後自動重試" : "日版卷數待確認";
        }
        const count = record.published;
        const scope = ["本篇","文庫","文庫本篇"].includes(record.scope) ? record.scope : "";
        const stale = record.failed || Date.now() >= record.nextCheck;
        const progress = Number(book.currentVolume) || 0;
        const rest = !stale && progress > 0 && progress < count && (!book.totalVolumes || book.totalVolumes >= count)
            ? " · 未讀 " + (count - progress) + " 卷" : "";
        const label = "日版" + scope + "已出 " + count + " 卷" + rest;
        if (!detail) return label + (progress > count ? "（資料待更新）" : stale ? "（上次查到）" : "");
        const wiki = Number.isSafeInteger(record.revision) && record.revision > 0;
        const link = wiki ? "https://ja.wikipedia.org/wiki/Special:PermanentLink/" + record.revision : book.sourceUrl;
        const date = record.asOf ? "資料截至 " + esc(record.asOf) : "來源未註明日期";
        const checked = new Date(record.checkedAt).toLocaleDateString("zh-TW");
        return label + '<br><small>' + date + ' · ' + checked + ' 查詢' +
            (stale ? ' · 待更新' : '') + ' · <a class="novel-source" target="_blank" rel="noopener noreferrer" href="' +
            esc(link) + '">' + (wiki ? "日文維基百科" : "Wikidata") + '</a></small>';
    }

    function novelPublicationMarkup(book,detail = false) {
        const source = V.verifiedNovelSource(book);
        if (!source) return "";
        return `<p class="novel-publication" data-novel-publication="${source.id}" data-volume-media="${esc(book.id)}"${detail ? " data-volume-detail" : ""}></p>`;
    }

    function repaintNovelVolumes(targets) {
        window.LibraryStudio?.publicationChanged();
        for (const el of document.querySelectorAll("[data-novel-publication]")) {
            const id = el.dataset.novelPublication;
            const book = targets.get(id);
            const text = book && String(book.id) === el.dataset.volumeMedia
                ? novelPublicationText(book,volumeCache[id],el.hasAttribute("data-volume-detail")) : "";
            if (el.innerHTML !== text) el.innerHTML = text;
            el.hidden = !text;
        }
    }

    function volumeTargets() {
        try { return V.novelVolumeTargets(storedMangaWorks()); }
        catch { return new Map(); }
    }

    async function queryNovelVolumes() {
        const vault = window.animeStorageVault;
        try {
            const cache = await vault?.get(volumeCacheKey);
            for (const [id,value] of Object.entries(cache || {})) {
                if (!/^Q[1-9]\d*$/u.test(id) || !Number.isSafeInteger(value?.checkedAt) || value.checkedAt > Date.now()
                    || !Number.isSafeInteger(value.nextCheck) || value.nextCheck > Date.now() + volumeInterval) continue;
                if (!volumeCache[id] || value.nextCheck > volumeCache[id].nextCheck) volumeCache[id] = value;
            }
        } catch { /* Publication data can also be held in memory. */ }
        const targets = volumeTargets();
        repaintNovelVolumes(targets);
        if (!chapterRefreshAvailable() || window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return;
        const due = [...targets.keys()].filter(id => !(volumeCache[id]?.nextCheck > Date.now()));
        if (!due.length) return;
        const ids = due.slice(0,8);
        let results;
        try { results = await V.lookupNovelVolumes(ids); }
        catch { /* Keep the last observation and back off on transport failure. */ }
        const live = volumeTargets();
        const now = Date.now();
        for (const id of ids) {
            if (!live.has(id) || live.get(id).id !== targets.get(id).id || live.get(id).createdAt !== targets.get(id).createdAt) continue;
            const row = results?.get(id), old = volumeCache[id];
            if (!row || (row.partial && (!row.published || old?.published > row.published))) {
                volumeCache[id] = { checkedAt:now,...old,failed:true,nextCheck:now + volumeRetry };
            } else {
                volumeCache[id] = { ...row,checkedAt:now,nextCheck:now + (row.partial ? volumeRetry : volumeInterval) };
            }
        }
        volumeCache = Object.fromEntries(Object.entries(volumeCache).filter(([id]) => live.has(id)));
        try { await vault?.put(volumeCacheKey,volumeCache); }
        catch { /* Never fail a shelf save on account of optional metadata. */ }
        repaintNovelVolumes(volumeTargets());
        if (due.length > ids.length && results) volumeTimer = setTimeout(refreshNovelVolumes,30_000);
    }

    function refreshNovelVolumes() {
        if (volumeRefresh) { volumeQueued = true; return; }
        clearTimeout(volumeTimer);
        const task = navigator.locks?.request ? navigator.locks.request(volumeCacheKey,queryNovelVolumes) : queryNovelVolumes();
        volumeRefresh = task.catch(() => {}).finally(() => {
            volumeRefresh = null;
            if (volumeQueued) { volumeQueued = false; refreshNovelVolumes(); }
        });
    }

    let novelRequest = null;
    const novelDom = id => document.getElementById("novel-" + id);

    function addNovelPage() {
        const section = document.createElement("section");
        section.id = "novels-section";
        section.className = "section v11-page novel-page";
        section.dataset.v11PageGroup = "novels";
        section.hidden = true;
        section.innerHTML = `<div class="section-title">輕小說</div>
            <form id="novel-catalog-form" class="novel-search">
                <input type="search" name="title" aria-label="日本輕小說書名" placeholder="輸入中文、日文或英文書名" required maxlength="100" enterkeyhint="search">
                <button type="submit">搜尋</button>
            </form>
            <p class="tiny-note" id="novel-catalog-status" role="status"></p>
            <div class="novel-grid" id="novel-catalog-results" hidden></div>
            <h2 class="novel-heading">我的書架</h2>
            <div class="novel-grid" id="novel-list"></div>`;
        document.querySelector(".container").append(section);
        const form = novelDom("catalog-form");
        form.addEventListener("input",clearNovelSearch);
        form.addEventListener("submit",searchNovels);
        section.addEventListener("click",event => {
            const button = event.target.closest("[data-add-novel]");
            if (button) void collectNovel(button);
        });
        section.addEventListener("error",event => {
            const image = event.target;
            if (!image.matches?.(".novel-cover img")) return;
            image.hidden = true;
            image.nextElementSibling.hidden = false;
        },true);
        clearNovelSearch();
        renderNovelPage();
    }

    function clearNovelSearch() {
        novelRequest?.controller.abort();
        novelRequest = null;
        novelDom("catalog-results").hidden = true;
        novelDom("catalog-results").replaceChildren();
        novelDom("catalog-status").textContent = navigator.onLine === false
            ? "目前離線，可以查看已收藏的小說。"
            : "搜尋日本輕小說，選一本就能加入書架。";
    }

    async function localizeNovelBooks(books, signal) {
        const controller = new AbortController();
        const cancel = () => controller.abort();
        signal.addEventListener("abort",cancel,{once:true});
        const timer = setTimeout(cancel,3500);
        try {
            return await Promise.all(books.map(async book => {
                if (book.titleSource !== "original") return book;
                // Only a public catalog label may leave the app, never a search term or a local title.
                const translated = await translatePublicMangaTitle(book.originalTitle,controller.signal);
                const title = V.toTraditionalChinese(translated).trim();
                if (!title || title === book.title || title.length > 200 || !/\p{Script=Han}/u.test(title)) return book;
                return {...book,title,titleSource:"machine",aliases:[book.title,...book.aliases]};
            }));
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort",cancel);
        }
    }

    async function searchNovels(event) {
        event.preventDefault();
        const input = event.currentTarget.elements.title;
        const title = input.value.trim();
        if (novelRequest?.pending && title === novelRequest.title) return;
        clearNovelSearch();
        const status = novelDom("catalog-status");
        if (!V.normalizeText(title)) {
            status.textContent = "請輸入輕小說書名。";
            return input.focus();
        }
        if (navigator.onLine === false) return;
        const request = novelRequest = {title, controller:new AbortController(), pending:true, books:[]};
        const signal = request.controller.signal;
        status.textContent = "正在搜尋日本輕小說…";
        try {
            const books = await V.searchWikidataNovels(title,{signal});
            if (request !== novelRequest) return;
            request.books = await localizeNovelBooks(books,signal);
            if (request !== novelRequest) return;
            renderNovelResults();
            status.textContent = books.length ? "找到 " + books.length + " 筆日本輕小說書目"
                : "找不到符合的日本輕小說。可以試試較短的書名或日文原名。";
        } catch (error) {
            if (request !== novelRequest) return;
            status.textContent = /429|rate limited/i.test(error.message)
                ? "書目來源暫時限制查詢，請稍後再試。"
                : "暫時無法搜尋書目，請確認網路後再試。";
        } finally { request.pending = false; }
    }

    function novelCard(book,action,onShelf) {
        const source = V.verifiedNovelSource(book);
        const image = source && V.trustedCommonsCover(book.coverUrl);
        const original = book.originalTitle && book.originalTitle !== book.title ? book.originalTitle : "";
        const caption = book.titleSource === "machine" ? "機器翻譯" : book.titleSource === "original" ? "原文書名" : "";
        const byline = [book.author,book.publisher].filter(Boolean).join(" · ");
        return `<article class="v11-card novel-card">
            <div class="novel-cover" aria-hidden="true">${image ? `<img src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
                <span aria-hidden="true"${image ? " hidden" : ""}>${esc(book.title)}</span></div>
            <div class="novel-info"><h3>${esc(book.title)}</h3>
                ${original ? `<p class="novel-original" lang="ja">${esc(original)}</p>` : ""}
                ${byline ? `<p class="novel-byline">${esc(byline)}</p>` : ""}
                ${onShelf ? `<p class="novel-progress">${book.currentVolume ? "讀到第 " + esc(book.currentVolume) + " 冊" : "尚未閱讀"}${book.totalVolumes ? (book.novelManualFields?.totalVolumes ? " · 自訂共 " : " · 共 ") + esc(book.totalVolumes) + " 冊" : ""}</p>` : ""}
                ${onShelf ? novelPublicationMarkup(book) : book.publishedVolumes ? `<p class="novel-publication">日版已出 ${esc(book.publishedVolumes)} 卷</p>` : ""}
                ${caption ? `<small>${caption} · </small>` : ""}
                ${source ? `<a class="novel-source" href="${esc(book.sourceUrl)}" target="_blank" rel="noopener noreferrer">Wikidata</a>` : ""}
            </div>${action}</article>`;
    }

    function novelOpenAction(workId,mediaId,text) {
        return `<button type="button" class="novel-action" data-open-type="novel" data-open-work="${esc(workId)}" data-media-id="${esc(mediaId)}">${text}</button>`;
    }

    function renderNovelResults() {
        const box = novelDom("catalog-results");
        if (!box || !novelRequest) return;
        box.innerHTML = novelRequest.books.map((book,index) => {
            const {status,workId,mediaId} = V.findNovelCandidate(works,book);
            const prior = findWork(workId);
            let action;
            if (status === "new") {
                action = `<button type="button" class="novel-action" data-add-novel="${index}">加入收藏</button>`;
            } else if (prior && !prior.deletedAt && status !== "deleted" && activeMediaEntries(prior).some(entry => entry.id === mediaId)) {
                action = novelOpenAction(workId,mediaId,status === "existing" ? "已收藏 · 查看" : "查看同名收藏");
            } else {
                action = `<button type="button" class="novel-action" disabled>${status === "deleted" ? "已刪除" : "收藏身分待確認"}</button>`;
            }
            return novelCard(book,action,false);
        }).join("");
        box.hidden = !novelRequest.books.length;
    }

    function renderNovelPage() {
        const list = novelDom("list");
        if (!list) return;
        renderNovelResults();
        const entries = works.filter(work => !work.deletedAt && work.category !== "_deleted").flatMap(work =>
            activeMediaEntries(work).filter(book => book.mediaType === "novel" && book.category !== "_deleted")
                .map(book => ({workId:work.workId,book})));
        entries.sort((a,b) => Date.parse(b.book.updatedAt) - Date.parse(a.book.updatedAt));
        list.innerHTML = entries.map(({workId,book}) =>
            novelCard(book,novelOpenAction(workId,book.id,"查看與編輯"),true)).join("") ||
            '<p class="novel-empty">書架還是空的。搜尋書名，收藏第一本輕小說。</p>';
        if (entries.length) {
            repaintNovelVolumes(V.novelVolumeTargets(works));
            refreshNovelVolumes();
        }
    }

    async function collectNovel(button) {
        const request = novelRequest;
        const book = request?.books[Number(button.dataset.addNovel)];
        if (!book || button.disabled) return;
        button.disabled = true;
        try {
            const result = await window.runAnimeStorageWrite(() => {
                if (request !== novelRequest || !button.isConnected || button.closest("[hidden]")) return;
                const match = V.addSearchedNovel(works,book);
                if (match.status === "added") commitMangaWorks(match.works);
                return match;
            });
            if (request !== novelRequest || result === undefined) return;
            const status = novelDom("catalog-status");
            if (result === false) {
                status.textContent = "無法儲存，請確認本機儲存空間後再試。";
            } else if (result.status === "added") {
                if (book.publishedVolumes && !volumeCache[book.sourceId]) {
                    volumeCache[book.sourceId] = { status:"known", published:book.publishedVolumes, asOf:book.volumesAsOf,
                        checkedAt:Date.now(),nextCheck:0 };
                }
                novelDom("catalog-form").reset();
                clearNovelSearch();
                renderNovelPage();
                status.textContent = `已將《${book.title}》加入書架。`;
                novelDom("list").querySelector(".novel-action")?.focus({preventScroll:true});
                window.requestAnimeAutoSync?.({persistedOnly:true});
            } else {
                renderNovelPage();
                status.textContent = "收藏狀態已更新，請查看書架。";
            }
        } finally { button.disabled = false; }
    }

    function addShell() {
        const nav = document.querySelector(".v11-nav");
        if (!nav || document.getElementById("manga-catalog")) return;
        const section = document.createElement("section");
        section.className = "section v11-page cross-media-page";
        section.dataset.v11PageGroup = "manga";
        section.hidden = true;
        addMangaScheduleDialog();
        section.innerHTML = `<div class="section-title">漫畫 <button type="button" class="manga-manual-fallback" data-novel-shortcut>輕小說書架</button></div>
            <details id="manga-catalog" class="collection-tools"${works.some(work => !work.deletedAt && activeMediaEntries(work).some(entry => entry.mediaType === "manga")) ? "" : " open"}>
                <summary class="collection-tools-title">搜尋並加入漫畫</summary>
                <div class="collection-tools-body">
                    <form id="manga-catalog-form" class="manga-catalog-form">
                        <input name="title" type="search" required maxlength="100" aria-label="漫畫名稱" placeholder="輸入漫畫名稱">
                        <button type="submit">搜尋漫畫</button>
                    </form>
                    <div id="manga-catalog-status" class="tiny-note" role="status" hidden></div>
                    <button type="button" id="manga-catalog-manual" class="manga-manual-fallback" hidden>改用手動新增</button>
                    <form id="manga-catalog-manual-form" class="manga-catalog-form" hidden>
                        <input name="title" required maxlength="100" aria-label="新增漫畫名稱" placeholder="漫畫名稱">
                        <button type="submit">加入收藏</button>
                    </form>
                    <div id="manga-catalog-results" class="manga-catalog-results" hidden></div>
                </div>
            </details>
            <h2 class="manga-collection-heading">我的收藏</h2>
            <input id="cross-media-search" type="search" aria-label="搜尋漫畫收藏" placeholder="搜尋我的漫畫收藏">
            <details class="collection-tools"><summary class="collection-tools-title">篩選漫畫與其他媒體</summary>
                <div class="collection-tools-body cross-media-filters"><select data-work-filter="mediaType" aria-label="媒體類型"><option value="">全部媒體</option><option value="anime">動畫</option><option value="manga">漫畫</option><option value="novel">小說</option></select><select data-work-filter="readingStatus" aria-label="閱讀狀態"><option value="">全部閱讀狀態</option>${Object.entries(readingLabels).map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select><select data-work-filter="mangaStatus" aria-label="連載狀態"><option value="">全部連載狀態</option>${Object.entries(statusLabels).map(([value,label])=>`<option value="${value}">${label}</option>`).join("")}</select><label><input type="checkbox" data-work-filter="hasAnime"> 有動畫</label><label><input type="checkbox" data-work-filter="hasManga"> 有漫畫</label><label><input type="checkbox" data-work-filter="hasNovel"> 有小說</label><label><input type="checkbox" data-work-filter="reminder"> 有更新提醒</label></div>
            </details>
            <div id="manga-library-feedback" class="manga-library-feedback" hidden>
                <div role="status" tabindex="-1"></div>
                <button type="button" data-undo-manga-delete hidden>復原刪除</button>
            </div>
            <div id="manga-catalog-feedback" class="manga-library-feedback" hidden>
                <div role="status"></div>
                <button type="button" data-reveal-added-manga hidden>顯示於收藏</button>
                <button type="button" data-open-added-manga hidden>查看新作品</button>
            </div>
            <div id="cross-media-list"></div>
            <details class="collection-tools"><summary class="collection-tools-title">閱讀統計</summary><div id="cross-media-stats" class="collection-tools-body"></div></details>`;
        document.querySelector(".container")?.append(section);
        addNovelPage();
        section.querySelector("[data-novel-shortcut]").addEventListener("click",() => nav.querySelector('[data-v11-page="novels"]').click());
        const animeToolbar = document.querySelector(".anime-list-toolbar");
        animeToolbar?.insertAdjacentHTML("afterend", '<div id="cross-media-search-results" class="cross-media-search-results" hidden></div>');
        document.addEventListener("click", delegatedClick);
        document.addEventListener("change", delegatedChange);
        const catalogForm = section.querySelector("#manga-catalog-form");
        catalogForm.addEventListener("submit", searchMangaCatalog);
        catalogForm.addEventListener("input", clearCatalogSearch);
        section.querySelector("#manga-catalog-manual").addEventListener("click", openManualManga);
        section.querySelector("#manga-catalog-manual-form").addEventListener("submit", createManualManga);
        section.querySelector("[data-reveal-added-manga]").addEventListener("click", revealFilteredManga);
        section.querySelector("[data-open-added-manga]").addEventListener("click", event => {
            const { workId,mediaId } = event.currentTarget.dataset;
            openWorkDetail(workId,mediaId);
        });
        section.querySelector("#manga-catalog-results").addEventListener("click", event => {
            const button = event.target.closest("[data-catalog-manga]");
            if (button) void addCatalogManga(button);
            const link = event.target.closest("[data-link-catalog-manga]");
            if (link) void updateCatalogManga(link,"link");
            const restore = event.target.closest("[data-restore-catalog-manga]");
            if (restore) void updateCatalogManga(restore,"restore");
        });
        document.getElementById("cross-media-search").addEventListener("input", event => { query=event.target.value; renderMangaPage(); });
        nav.addEventListener("click", event => {
            if (!event.target.closest('[data-v11-page="manga"]')) return;
            renderMangaPage();
            refreshMangaChapters();
        });
    }

    function catalogMessage(message = "", offerManual = false) {
        const status = document.getElementById("manga-catalog-status");
        status.textContent = message;
        status.hidden = !message;
        const manual = document.getElementById("manga-catalog-manual-form");
        if (!offerManual) manual.hidden = true;
        document.getElementById("manga-catalog-manual").hidden = !offerManual || !manual.hidden;
    }

    function openManualManga() {
        const form = document.getElementById("manga-catalog-manual-form");
        form.elements.title.value = document.getElementById("manga-catalog-form").elements.title.value.trim();
        form.hidden = false;
        document.getElementById("manga-catalog-manual").hidden = true;
        form.elements.title.focus();
    }

    function focusMangaCard(workId, mediaId) {
        const title = [...document.querySelectorAll("#cross-media-list .cross-media-title [data-open-work]")]
            .find(button => button.dataset.openWork === String(workId) && button.dataset.mediaId === String(mediaId));
        if (!title) return false;
        title.closest(".manga-card").scrollIntoView({ block:"nearest" });
        title.focus({ preventScroll:true });
        return true;
    }

    function revealFilteredManga(event) {
        const { workId,mediaId } = event.currentTarget.dataset;
        const collectionSearch = document.getElementById("cross-media-search");
        collectionSearch.value = query = "";
        filters = {};
        document.querySelectorAll("[data-work-filter]").forEach(control => {
            if (control.type === "checkbox") control.checked = false;
            else control.value = "";
        });
        renderMangaPage();
        if (!focusMangaCard(workId,mediaId)) return;
        const feedback = document.getElementById("manga-catalog-feedback");
        feedback.hidden = true;
    }

    function finishCatalogAdd(workId, mediaId, message) {
        clearCatalogSearch();
        document.getElementById("manga-catalog-form").reset();
        document.getElementById("manga-catalog").open = false;
        const feedback = document.getElementById("manga-catalog-feedback");
        const visible = focusMangaCard(workId,mediaId);
        feedback.querySelector('[role="status"]').textContent = visible ? message : `${message}，目前的搜尋或篩選未顯示這部作品。`;
        const actions = feedback.querySelectorAll("button");
        actions.forEach(button => {
            button.dataset.workId = workId;
            button.dataset.mediaId = mediaId;
            button.hidden = visible;
        });
        feedback.hidden = false;
        if (!visible) actions[0].focus();
        refreshMangaChapters();
    }

    function mangaLibraryMessage(message, allowUndo = false) {
        const feedback = document.getElementById("manga-library-feedback");
        const status = feedback.querySelector('[role="status"]');
        status.textContent = message;
        feedback.querySelector("[data-undo-manga-delete]").hidden = !allowUndo;
        feedback.hidden = false;
        status.focus();
    }

    function canLinkManualManga(match) {
        return match.status === "possible" && V.isSourceFreeMangaEntry(findMedia(match.mediaId));
    }

    function clearCatalogSearch() {
        catalogRequest?.controller.abort();
        catalogRequest = null;
        catalogMessage();
        renderCatalogResults();
    }

    function mangaOriginalName(item) {
        const localized = V.mangaTitleLocalization(item);
        if (!localized || localized.title === item.title) return "";
        const caption = localized.kind === "translation" ? "機器翻譯 · 原名" : "原名";
        return `<div class="tiny-note manga-original-name">${caption} ${esc(item.title)}</div>`;
    }

    async function localizeMangaTitles(candidates, callerSignal, storedPending) {
        if (callerSignal?.aborted || !candidates.some(candidate => !V.mangaTitleLocalization(candidate))) return candidates;
        const missing = candidates.filter(candidate => candidate.sourceProvider === "anilist" && !V.mangaTitleLocalization(candidate));
        const ids = missing.map(candidate => candidate.sourceId);
        let wikiTitles = new Map();
        if (ids.length && storedPending) {
            try {
                const result = await V.lookupStoredMangaCatalogLabels(ids,{signal:callerSignal});
                wikiTitles = result.titles;
                for (const id of result.pending) storedPending.add(id);
            } catch {
                for (const id of ids) storedPending.add(id);
            }
        } else if (ids.length) {
            wikiTitles = await V.lookupWikidataMangaTitles(ids,{signal:callerSignal}).catch(() => new Map());
        }
        if (callerSignal?.aborted) return candidates;
        const controller = new AbortController();
        const abort = () => controller.abort();
        const timer = setTimeout(abort,2200);
        callerSignal?.addEventListener("abort",abort,{once:true});
        const pending = new Map();
        try {
            return await Promise.all(candidates.map(async candidate => {
                if (V.mangaTitleLocalization(candidate)) return candidate;
                const wikiTitle = candidate.sourceProvider === "anilist" && wikiTitles.get(candidate.sourceId);
                if (wikiTitle) return V.withMangaTitleLocalization(candidate,wikiTitle,"catalog");
                if (candidate.catalogOnly || (candidate.sourceProvider === "anilist" && storedPending?.has(candidate.sourceId))) return candidate;
                const input = candidate.mangaTranslationInput;
                if (!input) return candidate;
                if (mangaTranslations.has(input)) {
                    return V.withMangaTitleLocalization(candidate,mangaTranslations.get(input),"translation");
                }
                if (!pending.has(input)) pending.set(input,translatePublicMangaTitle(input,controller.signal));
                const translated = await pending.get(input);
                const localized = V.withMangaTitleLocalization(candidate,translated,"translation");
                if (V.mangaTitleLocalization(localized)) {
                    mangaTranslations.set(input,translated);
                    if (mangaTranslations.size > 64) mangaTranslations.delete(mangaTranslations.keys().next().value);
                }
                return localized;
            }));
        } finally {
            clearTimeout(timer);
            callerSignal?.removeEventListener("abort",abort);
        }
    }

    async function translatePublicMangaTitle(input, signal) {
        try {
            const query = new URLSearchParams({client:"gtx",sl:"auto",tl:"zh-TW",dt:"t",q:input});
            const response = await fetch("https://translate.googleapis.com/translate_a/single?" + query,{
                signal, credentials:"omit", referrerPolicy:"no-referrer"
            });
            if (!response.ok) return "";
            const segments = (await response.json())?.[0];
            signal.throwIfAborted();
            return Array.isArray(segments) ? segments.filter(segment => typeof segment?.[0] === "string")
                .map(segment => segment[0]).join("") : "";
        } catch {
            return "";
        }
    }

    function renderCatalogResults() {
        const box = document.getElementById("manga-catalog-results");
        const candidates = catalogRequest?.candidates || [];
        box.hidden = candidates.length === 0;
        box.innerHTML = candidates.map((candidate,index) => {
            const match = V.findMangaCandidate(works,candidate);
            const name = mangaDisplayName(candidate);
            const metadata = [candidate.sourceProvider === "anilist" ? "AniList" : "Wikidata",
                candidate.author,candidate.year,candidate.status === "unknown" ? "" : statusLabels[candidate.status],
                candidate.totalChapters ? `全 ${candidate.totalChapters} 話` : "",
                candidate.totalVolumes ? `全 ${candidate.totalVolumes} 冊`
                    : candidate.publishedVolumes ? `來源記錄 ${candidate.publishedVolumes} 冊${candidate.publishedVolumesAsOf ? `（${candidate.publishedVolumesAsOf}）` : ""}` : "",
                candidate.chapterCountDisputed ? "來源話數不同" : "",
                candidate.volumeCountDisputed ? "來源冊數不同" : ""].filter(Boolean).join(" · ");
            const image = mangaCover(candidate.coverUrl);
            const action = match.status === "new" ? "加入收藏" : match.status === "existing" ? "查看收藏"
                : match.status === "possible" && match.mediaId ? "核對同名收藏" : "";
            const link = canLinkManualManga(match);
            const restore = match.status === "deleted" && findMedia(match.mediaId,true)?.deletedAt && !findWork(match.workId)?.deletedAt;
            const blocked = match.status === "deleted" ? "這部作品曾刪除"
                : match.status === "possible" ? "有多筆同名收藏" : "來源有衝突，請先核對收藏";
            const primary = action ? `<button type="button" data-catalog-manga="${index}"${match.status === "new" ? " data-guide-addable" : ""} aria-label="${action} ${esc(name)}">${action}</button>`
                : `<span class="tiny-note">${blocked}</span>`;
            const extra = link ? `<button type="button" data-link-catalog-manga="${index}" aria-label="加入來源 ${esc(name)}">加入來源</button>`
                : restore ? `<button type="button" data-restore-catalog-manga="${index}" aria-label="恢復收藏 ${esc(name)}">恢復收藏</button>` : "";
            const detail = link ? '<div class="tiny-note">同一部漫畫可加入來源並保留原進度。</div>' : "";
            return `<article class="manga-catalog-row">${image}<div>
                <strong>${esc(name)}</strong>${mangaOriginalName(candidate)}${metadata ? `<div class="tiny-note">${esc(metadata)}</div>` : ""}${detail}</div>
                <div class="manga-catalog-actions">${primary}${extra}</div></article>`;
        }).join("");
    }

    function mangaCover(url) {
        try {
            const cover = new URL(url);
            const commons = ["https://commons.wikimedia.org","https://upload.wikimedia.org"].includes(cover.origin);
            const anilist = cover.origin === "https://s4.anilist.co" && /^\/file\/anilistcdn\/media\/manga\/cover\//u.test(cover.pathname);
            if ((!commons && !anilist) || cover.username || cover.password) return "";
            return `<img class="manga-catalog-cover" src="${esc(cover.href)}" alt="" width="44" height="62" loading="lazy" referrerpolicy="no-referrer">`;
        } catch { return ""; }
    }

    function reconcileMangaCatalog(candidates, wikidata) {
        return candidates.map(candidate => {
            const id = V.normalizeAniListMediaId(candidate.sourceId);
            const matches = wikidata.filter(item => id && V.normalizeAniListMediaId(item.anilistMangaId) === id);
            if (matches.length !== 1) return candidate;
            const [existing] = matches;
            const record = V.withWikidataMangaIdentity(candidate,existing);
            const shared = record.wikidataMangaId === existing.sourceId && V.mangaTitleLocalization(existing);
            const linked = shared ? V.withMangaTitleLocalization(record,shared.title,"catalog") : record;
            const chapterCountDisputed = Boolean(candidate.totalChapters && existing.totalChapters && candidate.totalChapters !== existing.totalChapters);
            const volumeCountDisputed = Boolean(candidate.totalVolumes && existing.totalVolumes && candidate.totalVolumes !== existing.totalVolumes);
            if (!chapterCountDisputed && !volumeCountDisputed) return linked;
            return { ...linked, chapterCountDisputed, volumeCountDisputed,
                totalChapters:chapterCountDisputed ? null : candidate.totalChapters,
                totalVolumes:volumeCountDisputed ? null : candidate.totalVolumes };
        });
    }

    function hasUnpairedWikidataManga() {
        return works.some(work => work.mediaEntries.some(entry => entry.mediaType === "manga"
            && entry.sourceProvider === "wikidata" && !V.normalizeAniListMediaId(entry.anilistMangaId)));
    }

    async function findCatalogCandidates(title, request) {
        const { signal } = request.controller;
        const normalized = V.mangaCatalogTitleKey(title);
        const matchesTitle = candidate => [candidate.title,...candidate.aliases].some(name => V.mangaCatalogTitleKey(name) === normalized);
        const anilist = await V.searchAniListManga(title,{signal}).catch(() => {
            signal.throwIfAborted();
            return [];
        });
        const exactAniList = anilist.some(matchesTitle);
        request.hadUnpairedWikidata = hasUnpairedWikidataManga();
        if (exactAniList && !request.hadUnpairedWikidata && !anilist.some(item => item.totalChapters || item.totalVolumes)) return anilist;
        let wikidata;
        try {
            wikidata = await V.searchWikidataManga(title,{signal});
            request.checkedWikidata = true;
        } catch (error) {
            if (!anilist.length || signal.aborted) throw error;
            wikidata = [];
        }
        if (!anilist.length || (!exactAniList && wikidata.some(matchesTitle))) return wikidata;
        return reconcileMangaCatalog(anilist,wikidata);
    }

    async function searchMangaCatalog(event) {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get("title") || "").trim();
        const guideResults = window.animeStarterGuide?.action("manga","search");
        clearCatalogSearch();
        if (!title) return catalogMessage("請輸入漫畫名稱。");
        if (navigator.onLine === false) return catalogMessage("目前離線，可以先手動新增。",true);
        const request = { controller:new AbortController(), candidates:[] };
        catalogRequest = request;
        catalogMessage("正在搜尋漫畫…");
        try {
            const candidates = await findCatalogCandidates(title,request);
            if (catalogRequest !== request) return;
            request.candidates = await localizeMangaTitles(candidates,request.controller.signal);
            if (catalogRequest !== request) return;
            syncAnime();
            renderCatalogResults();
            if (request.candidates.length) { catalogMessage(); guideResults?.(); }
            else catalogMessage("找不到這個名稱。可改用別名搜尋或手動新增。",true);
        } catch {
            if (catalogRequest === request) catalogMessage("漫畫搜尋暫時無法使用，可以先手動新增。",true);
        }
    }

    function commitMangaWorks(nextWorks) {
        commitAnimeStartupChanges([{ key:V.WORKS_KEY,value:JSON.stringify(nextWorks) }],animeList);
        works = nextWorks;
    }

    function updateMangaLibraryViews() {
        renderMangaPage();
        renderCatalogResults();
        if (typeof renderList === "function") renderList();
        window.refreshV11?.();
        window.requestAnimeAutoSync?.({persistedOnly:true});
    }

    function catalogActionIsCurrent(request, control) {
        return catalogRequest === request && control.isConnected && !control.closest("[hidden]")
            && document.getElementById("manga-catalog").open;
    }

    async function addCatalogManga(button) {
        const request = catalogRequest;
        const candidate = request?.candidates[Number(button.dataset.catalogManga)];
        if (!candidate || button.disabled) return;
        const guideSaved = window.animeStarterGuide?.action("manga","save");
        button.disabled = true;
        try {
            const saved = await window.runAnimeStorageWrite(() => {
                if (!catalogActionIsCurrent(request,button)) return;
                const result = V.addSearchedManga(works,candidate);
                if (result.added) {
                    if (candidate.sourceProvider === "anilist" && !request.checkedWikidata && hasUnpairedWikidataManga()) {
                        catalogMessage(request.hadUnpairedWikidata ? "舊收藏的來源暫時無法核對，請稍後重新搜尋。"
                            : "收藏剛更新，請再按一次搜尋，以核對是否已有同一部漫畫。");
                        return;
                    }
                    commitMangaWorks(result.works);
                    updateMangaLibraryViews();
                    finishCatalogAdd(result.workId,result.entry.id,`已加入《${mangaDisplayName(result.entry)}》`);
                    guideSaved?.(result.entry.id,result.workId);
                    return;
                }
                renderCatalogResults();
                if (result.workId && result.entry && ["existing","possible"].includes(result.status)) {
                    document.querySelector(`[data-catalog-manga="${Number(button.dataset.catalogManga)}"]`)?.focus({preventScroll:true});
                    openWorkDetail(result.workId,result.entry.id);
                } else catalogMessage("收藏狀態已更新，請確認搜尋結果。");
            });
            if (saved === false && catalogRequest === request) catalogMessage("漫畫尚未加入。請先確認本機儲存狀態，再試一次。");
        } finally {
            button.disabled = false;
        }
    }

    async function updateCatalogManga(button, mode) {
        const request = catalogRequest;
        const index = Number(mode === "link" ? button.dataset.linkCatalogManga : button.dataset.restoreCatalogManga);
        const candidate = request?.candidates[index];
        if (!candidate || button.disabled) return;
        const initial = V.findMangaCandidate(works,candidate);
        const entry = findMedia(initial.mediaId,true);
        const guideSaved = mode === "restore" ? window.animeStarterGuide?.action("manga","save") : null;
        if (mode === "link" && (!canLinkManualManga(initial)
            || !window.confirm(`將《${mangaDisplayName(candidate)}》的來源加入同一部舊收藏，保留原有進度及筆記嗎？`))) return;
        button.disabled = true;
        try {
            const saved = await window.runAnimeStorageWrite(() => {
                if (!catalogActionIsCurrent(request,button)) return;
                const match = V.findMangaCandidate(works,candidate);
                if (match.workId !== initial.workId || match.mediaId !== initial.mediaId) {
                    renderCatalogResults();
                    return catalogMessage("收藏狀態已更新，請重新確認。");
                }
                const target = {workId:match.workId,mediaId:match.mediaId};
                const result = mode === "link"
                    ? V.linkSearchedMangaToManualEntry(works,{...target,candidate})
                    : match.status === "deleted" && V.restoreDeletedMangaEntry(works,{...target,deletedAt:entry?.deletedAt});
                if (!result?.changed) {
                    renderCatalogResults();
                    return catalogMessage("收藏狀態已更新，請重新確認。");
                }
                commitMangaWorks(result.works);
                if (mangaDeleteUndo?.workId === target.workId && mangaDeleteUndo.mediaId === target.mediaId) {
                    mangaDeleteUndo = null;
                    document.getElementById("manga-library-feedback").hidden = true;
                }
                updateMangaLibraryViews();
                finishCatalogAdd(target.workId,target.mediaId,mode === "link" ? "來源已加入原本的收藏" : "已恢復漫畫收藏");
                guideSaved?.(target.mediaId,target.workId);
            });
            if (saved === false && catalogRequest === request) catalogMessage("收藏尚未儲存。請先確認本機儲存狀態，再試一次。");
        } finally { button.disabled = false; }
    }

    async function createManualManga(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const title = form.elements.title.value.trim();
        const button = form.querySelector('button[type="submit"]');
        const request = catalogRequest;
        if (!title || button.disabled) return;
        const guideSaved = window.animeStarterGuide?.action("manga","manual-save");
        button.disabled = true;
        try {
            const saved = await window.runAnimeStorageWrite(() => {
                if (!catalogActionIsCurrent(request,button) || form.elements.title.value.trim() !== title) return;
                const work = V.createStandaloneWork("manga",{ title, titleManuallyEdited:true, readingStatus:"planning", manuallyLinked:true, relationLocked:true });
                const [entry] = work.mediaEntries;
                saveNewMedia([...works,work],entry);
                updateMangaLibraryViews();
                form.reset();
                finishCatalogAdd(work.workId,entry.id,`已加入《${entry.title}》`);
                guideSaved?.(entry.id,work.workId);
            });
            if (saved === false && catalogActionIsCurrent(request,button)) {
                catalogMessage("漫畫尚未加入。請先確認本機儲存狀態，再試一次。",true);
            }
        } finally {
            button.disabled = false;
        }
    }
    function saveNewMedia(nextWorks, entry) {
        if (entry.mediaType !== "anime") {
            commitMangaWorks(V.migrateWorks(animeList,nextWorks));
            return;
        }
        const nextList = [...animeList, V.migrateAnime({ ...entry, category:"backlog" })];
        const next = V.migrateWorks(nextList, nextWorks);
        commitAnimeStartupChanges([
            { key:V.STORAGE_KEY, value:JSON.stringify(nextList) },
            { key:V.WORKS_KEY, value:JSON.stringify(next) }
        ], animeList);
        animeList = nextList;
        works = next;
        renderList();
        window.requestAnimeAutoSync?.({ persistedOnly:true });
    }
    function continueReadingManga() {
        const workIds = new Map();
        const mediaIds = new Map();
        const recentReading = new Map();
        const historyKey = (workId, mediaId) => JSON.stringify([String(workId),String(mediaId)]);
        for (const work of works) {
            const workId = String(work.workId);
            workIds.set(workId,(workIds.get(workId) || 0) + 1);
            for (const entry of work.mediaEntries) {
                const mediaId = String(entry.id);
                mediaIds.set(mediaId,(mediaIds.get(mediaId) || 0) + 1);
            }
        }
        for (const record of Array.isArray(mangaHistory) ? mangaHistory : []) {
            if (!(Number(record?.deltaChapters) > 0 || Number(record?.deltaVolumes) > 0)) continue;
            const time = Date.parse(record.timestamp);
            if (!Number.isFinite(time)) continue;
            const key = historyKey(record.workId,record.mediaId);
            recentReading.set(key, Math.max(recentReading.get(key) || 0,time));
        }
        return works.flatMap(work => {
            if (work.deletedAt || work.category === "_deleted" || workIds.get(String(work.workId)) !== 1) return [];
            return activeMediaEntries(work).flatMap(manga => {
                if (manga.mediaType !== "manga" || manga.category === "_deleted" || mediaIds.get(String(manga.id)) !== 1
                    || ["completed","paused","dropped"].includes(manga.readingStatus)) return [];
                const chapter = Number(manga.currentChapter) || 0;
                const volume = Number(manga.currentVolume) || 0;
                if (!(chapter > 0 || volume > 0) || (manga.totalChapters > 0 && chapter >= manga.totalChapters)
                    || (!chapter && manga.totalVolumes > 0 && volume >= manga.totalVolumes)) return [];
                const readAt = Math.max(Date.parse(manga.lastReadAt) || 0,recentReading.get(historyKey(work.workId,manga.id)) || 0);
                if (!readAt && manga.readingStatus !== "reading") return [];
                return [{ work,manga,readAt }];
            });
        }).sort((a,b) => b.readAt - a.readAt || mangaDisplayName(a.manga).localeCompare(mangaDisplayName(b.manga),"zh-Hant"));
    }

    function continueReadingSnapshot(work,manga) {
        return JSON.stringify([work.createdAt,manga.createdAt,manga.title,V.mangaScheduleSnapshot(manga)]);
    }

    function appendContinueReading(root) {
        if (!root) return 0;
        const entries = continueReadingManga();
        const focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement : null;
        const writeBlocked = window.__ANIME_STARTUP_STORAGE__?.recoveryPending;
        root.hidden = !entries.length;
        root.innerHTML = entries.length ? `<section aria-labelledby="v11-continue-reading-heading">
            <h3 id="v11-continue-reading-heading" tabindex="-1">正在讀的漫畫</h3>
            ${entries.map(({work,manga}) => {
                const name = esc(mangaDisplayName(manga));
                const workId = esc(work.workId);
                const mediaId = esc(manga.id);
                const chapter = manga.currentChapter > 0 ? `第 ${esc(manga.currentChapter)}${manga.totalChapters > 0 ? `／${esc(manga.totalChapters)}` : ""} 話` : "";
                const volume = manga.currentVolume > 0 ? `第 ${esc(manga.currentVolume)} 冊` : "";
                return `<article class="v11-card manga-continue-card">
                    <div class="cross-media-title"><button type="button" data-open-work="${workId}" data-media-id="${mediaId}">${name}</button></div>
                    <div class="manga-card-progress">閱讀進度：${[chapter,volume].filter(Boolean).join(" · ")}</div>
                    <div class="v11-toolbar"><button type="button" data-manga-progress="1" data-continue-reading-work="${workId}"
                        data-media-id="${mediaId}" data-continue-reading-snapshot="${esc(continueReadingSnapshot(work,manga))}"
                        aria-label="${name} +1 話"${writeBlocked ? " disabled" : ""}>+1 話</button></div>
                </article>`;
            }).join("")}
        </section>` : "";
        if (focused && !root.closest("[hidden]")) {
            const replacement = [...root.querySelectorAll("button[data-media-id]")].find(button =>
                !button.disabled && button.dataset.mediaId === focused.dataset.mediaId
                && button.dataset.continueReadingWork === focused.dataset.continueReadingWork
                && button.dataset.openWork === focused.dataset.openWork);
            (replacement || root.querySelector("h3"))?.focus({preventScroll:true});
        }
        return entries.length;
    }

    function renderMangaPage() {
        syncAnime();
        const box=document.getElementById("cross-media-list"); if(!box)return;
        if (document.getElementById("novels-section")?.hidden === false) renderNovelPage();
        const list=V.searchWorks(works,query,filters).filter(work=>{const entries=activeMediaEntries(work);return entries.some(entry=>entry.mediaType!=="novel"||filters.mediaType==="novel"||filters.hasNovel)&&(entries.some(entry=>entry.mediaType==="manga")||!entries.some(entry=>entry.mediaType==="anime"&&(typeof animeList!=="undefined"&&animeList.some(anime=>!anime.deletedAt&&String(anime.id)===String(entry.id)))));});
        box.innerHTML = list.map(work => {
            const manga = activeMediaEntries(work).find(entry => entry.mediaType === "manga");
            const workId = esc(work.workId);
            if (!manga) return `<article class="v11-card manga-card"><div class="cross-media-title"><button type="button" data-open-work="${workId}">${esc(work.title)}</button></div><div>${mediaBadges(work)}</div></article>`;
            const edition = [manga.author, manga.status === "unknown" ? "" : statusLabels[manga.status]].filter(Boolean).join(" · ");
            const total = manga.totalChapters ? `／${esc(manga.totalChapters)}` : "";
            const readingId = esc(manga.id);
            const name = esc(mangaDisplayName(manga));
            return `<article class="v11-card manga-card">
                <div class="cross-media-title"><button type="button" data-open-work="${workId}" data-media-id="${readingId}">${name}</button>
                    <button type="button" class="manga-remove" data-delete-manga="${readingId}" data-work-id="${workId}" aria-label="刪除漫畫 ${name}">刪除</button>
                </div>
                ${mangaOriginalName(manga)}
                <div>${mediaBadges(work)}</div>
                ${edition ? `<div>${esc(edition)}</div>` : ""}
                <div class="manga-card-progress">閱讀進度：第 ${esc(manga.currentChapter)}${total} 話</div>
                ${mangaChapterMarkup(manga)}
                ${mangaScheduleRow(work,manga)}
                <div class="v11-toolbar">
                    <button type="button" data-manga-progress="1" data-media-id="${readingId}">+1 話</button>
                    <button type="button" data-manga-progress="5" data-media-id="${readingId}">+5 話</button>
                </div>
            </article>`;
        }).join("") || (query.trim() || Object.keys(filters).length
            ? '<div class="empty">收藏中沒有符合條件的作品。</div>'
            : '<div class="empty">還沒有收藏漫畫。搜尋作品名稱就能加入。</div>');
        repaintMangaChapters();
        renderMangaStats();
        appendContinueReading(document.getElementById("v11-continue-reading"));
        refreshStoredMangaTitles();
        window.animeStarterGuide?.refresh();
    }
    function renderMangaStats() { const box=document.getElementById("cross-media-stats");if(!box)return;const s=V.mangaStats(mangaHistory,works);box.innerHTML=`<div class="v11-grid v11-stats-grid">${[["今天閱讀",s.today],["本週閱讀",s.week],["本月閱讀",s.month],["總閱讀話數",s.total],["閱讀中作品",s.reading],["完成漫畫",s.completed],["常用閱讀平台",s.topPlatform]].map(([label,value])=>`<div class="v11-card v11-stat">${label}<strong>${esc(value)}</strong></div>`).join("")}</div>`; }
    function renderSearchResults(value) {
        const box=document.getElementById("cross-media-search-results");if(!box)return;
        const needle=String(value||"").trim();if(!needle){box.hidden=true;box.innerHTML="";return;}
        const matches=V.searchWorks(works,needle).filter(work=>{const entries=activeMediaEntries(work);return !work.deletedAt&&work.category!=="_deleted"&&entries.length>0&&!entries.some(entry=>entry.mediaType==="anime" && (typeof animeList!=="undefined"&&animeList.some(anime=>!anime.deletedAt&&String(anime.id)===String(entry.id))));});
        box.hidden=!matches.length;box.innerHTML=matches.length?`<strong>跨媒體搜尋結果</strong>${matches.slice(0,12).map(work => {
            const manga = activeMediaEntries(work).find(entry => entry.mediaType === "manga");
            const title = manga ? mangaDisplayName(manga) : work.title;
            return `<button type="button" class="v11-card" data-open-work="${esc(work.workId)}">${esc(title)} ${mediaBadges(work)}</button>`;
        }).join("")}`:"";
    }

    function workTabs(work, selectedType) {
        const types=mediaTypes(work);
        return `<div class="cross-media-tabs" role="tablist" aria-label="媒體類型切換">${["anime","manga","novel"].map(type=>{const entry=activeMediaEntries(work).find(item=>item.mediaType===type);return `<button type="button" role="tab" aria-selected="${selectedType===type}" class="${selectedType===type?"active":""}" data-work-id="${esc(work.workId)}" data-media-tab="${type}" ${entry?`data-media-id="${esc(entry.id)}"`:""}>${mediaLabels[type]}${entry?"":"・尚未加入"}</button>`}).join("")}</div>`;
    }
    function enhanceAnimeDetail(anime, body) {
        syncAnime();
        const work = works.find(item => !item.deletedAt && activeMediaEntries(item)
            .some(entry => entry.mediaType === "anime" && String(entry.id) === String(anime.id)));
        if (!work || !body || body.querySelector(".cross-media-tabs")) return;
        body.insertAdjacentHTML("afterbegin", workTabs(work, "anime"));
        const form = body.closest("#v11-detail-form");
        const progress = form?.querySelector(".v11-detail-grid");
        if (!progress) return;
        progress.insertAdjacentHTML("afterend", mangaSuggestionMarkup(work, anime.id));
        startMangaSuggestions(form);
    }
    function openWorkDetail(workId, mediaId, fromHistory = false, mediaType = null) {
        syncAnime(); const work=findWork(workId);if(!work)return;
        const entries=activeMediaEntries(work);
        if (work.deletedAt || work.category === "_deleted") return;
        const matches = entries.filter(entry => String(entry.id) === String(mediaId) && (!mediaType || entry.mediaType === mediaType));
        if (mediaType && matches.length !== 1) return;
        let media = matches.length > 1 ? matches.find(entry => entry.mediaType === "manga") : matches[0];
        if(!media){media=work.mediaEntries.length===1&&work.mediaEntries[0].mediaType==="manga"?work.mediaEntries[0].deletedAt?null:work.mediaEntries[0]:entries.find(entry=>entry.mediaType==="anime")||entries.find(entry=>entry.mediaType==="manga")||entries[0];}
        if(media?.mediaType==="anime"&&typeof window.openAnimeDetail==="function")return window.openAnimeDetail(media.id,false,fromHistory);
        const modal=document.getElementById("v11-detail-modal"),body=document.getElementById("v11-detail-body");if(!modal||!body)return;
        document.getElementById("v11-detail-title").textContent = media?.mediaType === "manga" ? mangaDisplayName(media) : media?.title || work.title;
        body.innerHTML=workTabs(work,media?.mediaType||"manga")+(media?renderMediaDetail(work,media):renderMissingMedia(work,"manga"));
        if (media?.mediaType === "novel") {
            novelDrafts.set(body.querySelector(".cross-media-generic-form"),JSON.stringify(media));
            repaintNovelVolumes(volumeTargets());
            refreshNovelVolumes();
        }
        repaintMangaChapters();
        if (window.showAnimeDetailModal) window.showAnimeDetailModal({kind:"work",workId:String(work.workId),
            mediaId:media ? String(media.id) : null,mediaType:media?.mediaType},fromHistory);
        else modal.hidden = false;
        startMangaSuggestions(body);
        if (media?.mediaType === "manga") {
            refreshMangaChapters();
            refreshStoredMangaTitles(String(media.id));
        }
    }
    function renderMissingMedia(work, type) {
        if (type === "manga") {
            const anime = activeMediaEntries(work).find(entry => entry.mediaType === "anime");
            return mangaSuggestionMarkup(work, anime?.id);
        }
        return `<div class="v11-card"><h3>${mediaLabels[type]}</h3><p>${type === "anime" ? "此作品目前沒有動畫資料" : "尚未加入"}</p>
            ${type === "anime" ? `<button type="button" data-detect-anime="${esc(work.workId)}">偵測是否宣布動畫化</button>` : ""}
            <button type="button" data-manual-media="${type}" data-work-id="${esc(work.workId)}">人工新增</button></div>`;
    }
    function switchWorkTab(tab) {
        syncAnime();
        const work = findWork(tab.dataset.workId);
        if (!work) return;
        const type = tab.dataset.mediaTab;
        const entry = activeMediaEntries(work).find(item => item.mediaType === type);
        if (entry) return openWorkDetail(work.workId, entry.id, false, type);
        const body = document.getElementById("v11-detail-body");
        body.innerHTML = workTabs(work, type) + renderMissingMedia(work, type);
        body.querySelector('[aria-selected="true"]')?.focus({ preventScroll:true });
        startMangaSuggestions(body);
    }

    const suggestionMessages = {
        loading:"正在查詢原作漫畫…",
        "identity-unavailable":"缺少可驗證的動畫來源。可手動新增漫畫。",
        offline:"目前離線，連線後可重新查詢原作。",
        unavailable:"暫時無法查詢原作，稍後可以重試。",
        none:"目前沒有找到可驗證的原作關聯。",
        ready:"找到可驗證的原作漫畫。",
        linked:"這部作品已加入漫畫。",
        changed:"作品資料已有變動。請重新開啟詳細資料。"
    };
    function mangaSuggestionMarkup(work, animeId) {
        return `<section class="v11-card manga-suggestions" data-manga-suggestions data-work-id="${esc(work.workId)}" data-anime-id="${esc(animeId)}" aria-label="原作漫畫">
            <h3>原作漫畫</h3><p data-manga-suggestion-status role="status" tabindex="-1"></p>
            <div class="manga-suggestion-results" data-manga-suggestion-results></div>
            <div class="v11-toolbar manga-suggestion-actions">
                <button type="button" data-retry-manga-suggestion hidden>重新查詢</button>
                <button type="button" data-manual-media="manga" data-work-id="${esc(work.workId)}">手動新增漫畫</button>
            </div></section>`;
    }
    function startMangaSuggestions(container) {
        const panel = container.querySelector("[data-manga-suggestions]");
        if (panel) void loadMangaSuggestions(panel);
    }
    function isCurrentSuggestionPanel(panel) {
        return panel?.isConnected && panel.closest("#v11-detail-modal")?.hidden === false;
    }
    function mangaSuggestionContext(panel) {
        const { workId, animeId } = panel.dataset;
        const owner = findWork(workId);
        const work = owner?.deletedAt ? null : owner;
        const entries = activeMediaEntries(work);
        const manga = entries.find(entry => entry.mediaType === "manga");
        const ownsAnime = entries.some(entry => entry.mediaType === "anime" && String(entry.id) === animeId);
        const records = ownsAnime ? animeList.filter(entry => String(entry.id) === animeId && !entry.deletedAt && entry.category !== "_deleted") : [];
        const record = records.length === 1 ? records[0] : null;
        const sourceId = record && V.hasUniqueConfirmedAnimeAniListId(animeList, record)
            ? V.getConfirmedAnimeAniListId(record) : "";
        return { workId, animeId, manga, sourceId,
            identity:record && V.animeAniListIdentitySnapshot(record) };
    }
    function setSuggestionState(panel, state, content = "") {
        const status = panel.querySelector("[data-manga-suggestion-status]");
        status.dataset.state = state;
        status.textContent = suggestionMessages[state];
        panel.querySelector("[data-manga-suggestion-results]").innerHTML = content;
        panel.querySelector("[data-retry-manga-suggestion]").hidden = state !== "offline" && state !== "unavailable";
        panel.querySelector("[data-manual-media]").hidden = state === "linked";
    }
    function linkedMangaMarkup(workId, manga, sourceUrl = manga.sourceUrl, buttonLabel = "查看漫畫") {
        const source = wikidataLink(sourceUrl);
        return `<div class="manga-suggestion-row" data-candidate-state="existing"><div><strong>${esc(mangaDisplayName(manga))}</strong>${mangaOriginalName(manga)}
            <div class="tiny-note">第 ${esc(manga.currentChapter)} 話${manga.totalChapters ? `／共 ${esc(manga.totalChapters)} 話` : ""}${source ? ` · <a href="${esc(source)}" target="_blank" rel="noopener noreferrer">Wikidata</a>` : ""}</div></div>
            <button type="button" data-open-manga-suggestion data-work-id="${esc(workId)}" data-media-id="${esc(manga.id)}">${buttonLabel}</button></div>`;
    }
    function wikidataLink(value) {
        try {
            const url = new URL(value);
            if ((url.origin === "https://www.wikidata.org" || url.origin === "https://wikidata.org") &&
                !url.username && !url.password && /^\/wiki\/Q[1-9]\d*$/u.test(url.pathname)) return url.href;
        } catch { /* The source link is optional. */ }
        return "";
    }
    function suggestionRow(candidate, index) {
        const match = V.findMangaCandidate(works, candidate);
        const manga = match.status === "existing" && activeMediaEntries(findWork(match.workId))
            .find(entry => entry.mediaType === "manga" && String(entry.id) === String(match.mediaId));
        if (manga) return linkedMangaMarkup(match.workId, manga, candidate.sourceUrl, "開啟已收藏");
        const counts = [candidate.totalChapters ? `共 ${esc(candidate.totalChapters)} 話` : "總話數未知",
            candidate.totalVolumes ? `共 ${esc(candidate.totalVolumes)} 冊` : ""].filter(Boolean);
        const published = [
            [candidate.publishedChapters, "話", candidate.publishedChaptersAsOf],
            [candidate.publishedVolumes, "冊", candidate.publishedVolumesAsOf]
        ].filter(([count]) => Number.isSafeInteger(count) && count > 0)
            .map(([count, unit, date]) => `來源記錄 ${count} ${unit}${date ? `（${esc(date)}）` : ""}`);
        const sourceUrl = wikidataLink(candidate.sourceUrl);
        const evidenceUrl = wikidataLink(candidate.evidenceUrl);
        const source = sourceUrl ? `<a href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Wikidata</a>` : "Wikidata";
        const evidence = evidenceUrl ? `<a href="${esc(evidenceUrl)}" target="_blank" rel="noopener noreferrer">改編關聯</a>` : "";
        const action = match.status === "new" ? `<button type="button" data-add-manga-suggestion="${index}">加入漫畫</button>`
            : match.status === "possible" && match.mediaId ?
                `<button type="button" data-open-manga-suggestion data-work-id="${esc(match.workId)}" data-media-id="${esc(match.mediaId)}">核對同名收藏</button>` : "";
        const blocked = { deleted:"這部漫畫曾從收藏刪除。", conflict:"這部漫畫與既有收藏的來源資料衝突。",
            unverified:"無法驗證這筆漫畫資料。", possible:"收藏裡已有同名漫畫，請先核對。" };
        return `<div class="manga-suggestion-row" data-candidate-state="${esc(match.status)}"><div>
            <strong>${esc(mangaDisplayName(candidate))}</strong>${mangaOriginalName(candidate)}
            <div class="tiny-note">${[source, evidence, ...counts, ...published].filter(Boolean).join(" · ")}</div>
            ${blocked[match.status] ? `<div class="tiny-note">${blocked[match.status]}</div>` : ""}</div>${action}</div>`;
    }
    async function loadMangaSuggestions(panel) {
        if (!isCurrentSuggestionPanel(panel)) return;
        syncAnime();
        const context = mangaSuggestionContext(panel);
        if (context.manga) return setSuggestionState(panel, "linked", linkedMangaMarkup(context.workId, context.manga));
        if (!context.sourceId) return setSuggestionState(panel, "identity-unavailable");
        if (navigator.onLine === false) return setSuggestionState(panel, "offline");
        const request = { context, candidates:[] };
        suggestionPanels.set(panel, request);
        setSuggestionState(panel, "loading");
        const current = () => isCurrentSuggestionPanel(panel) && suggestionPanels.get(panel) === request;
        try {
            const results = await V.lookupWikidataManga(context.sourceId);
            if (!current()) return;
            const candidates = await localizeMangaTitles(results);
            if (!current()) return;
            syncAnime();
            const live = mangaSuggestionContext(panel);
            if (live.manga) return setSuggestionState(panel, "linked", linkedMangaMarkup(live.workId, live.manga));
            if (live.sourceId !== context.sourceId || live.identity !== context.identity) return setSuggestionState(panel, "changed");
            request.candidates = candidates;
            setSuggestionState(panel, candidates.length ? "ready" : "none", candidates.map(suggestionRow).join(""));
        } catch {
            if (current()) setSuggestionState(panel, navigator.onLine === false ? "offline" : "unavailable");
        }
    }
    function openSuggestedManga(button) {
        const panel = button.closest("[data-manga-suggestions]");
        if (!isCurrentSuggestionPanel(panel)) return;
        try {
            if (window.__ANIME_STARTUP_STORAGE__?.persisted !== false) hydrateForAnimeWrite();
            else syncAnime();
        } catch {
            return setSuggestionState(panel, "changed");
        }
        const { workId, mediaId } = button.dataset;
        const owner = findWork(workId);
        const target = !owner?.deletedAt && activeMediaEntries(owner)
            .find(entry => entry.mediaType === "manga" && String(entry.id) === mediaId);
        if (target) return openWorkDetail(workId, target.id);
        setSuggestionState(panel, "changed");
    }
    async function addSuggestedManga(button) {
        const panel = button.closest("[data-manga-suggestions]");
        const request = suggestionPanels.get(panel);
        const candidate = request?.candidates[Number(button.dataset.addMangaSuggestion)];
        if (!candidate || button.disabled || !isCurrentSuggestionPanel(panel)) return;
        button.disabled = true;
        try {
            await window.runAnimeStorageWrite(() => {
                if (!isCurrentSuggestionPanel(panel) || suggestionPanels.get(panel) !== request) return;
                const live = mangaSuggestionContext(panel);
                if (live.manga) return setSuggestionState(panel, "linked", linkedMangaMarkup(live.workId, live.manga));
                if (live.sourceId !== request.context.sourceId || live.identity !== request.context.identity) {
                    return setSuggestionState(panel, "changed");
                }
                const result = V.addDetectedManga(works, { workId:live.workId, animeId:live.animeId,
                    animeSourceId:live.sourceId, candidate });
                if (!result.added) {
                    if (V.findMangaCandidate(works, candidate).status === "new") return setSuggestionState(panel, "changed");
                    return setSuggestionState(panel, "ready", request.candidates.map(suggestionRow).join(""));
                }
                commitAnimeStartupChanges([{ key:V.WORKS_KEY, value:JSON.stringify(result.works) }], animeList);
                works = result.works;
                renderMangaPage();
                if (typeof renderList === "function") renderList();
                window.requestAnimeAutoSync?.({ persistedOnly:true });
                openWorkDetail(result.workId || live.workId, result.entry.id);
                showToast("已加入漫畫");
            });
        } finally {
            button.disabled = false;
        }
    }
    const novelDrafts = new WeakMap();
    function renderMediaDetail(work,media) {
        if (media.mediaType === "manga") return renderMangaDetail(work,media);
        if (media.mediaType !== "novel") return "";
        return `<form class="cross-media-generic-form" data-work-id="${esc(work.workId)}" data-media-id="${esc(media.id)}">
            ${novelPublicationMarkup(media,true)}
            <div class="v11-filter-grid">
                <label>小說名稱<input name="title" value="${esc(media.title)}" required></label>
                <label>作者<input name="author" value="${esc(media.author)}"></label>
                <label>出版社<input name="publisher" value="${esc(media.publisher)}"></label>
                <label>目前冊數<input name="currentVolume" type="number" min="0" required value="${esc(media.currentVolume)}"></label>
                <label>總冊數<input name="totalVolumes" type="number" min="1" placeholder="未知" value="${esc(media.totalVolumes??"")}"></label>
            </div>
            <label>筆記<textarea name="notes">${esc(media.notes)}</textarea></label>
            <p class="tiny-note novel-save-status" role="status"></p>
            <button>儲存小說資料</button>
        </form>`;
    }
    function novelFeedback(form,message) {
        const status = form.querySelector(".novel-save-status");
        status.textContent = message;
        status.scrollIntoView({block:"nearest"});
    }
    function saveNovelForm(form) {
        if (!form.isConnected || form.closest("[hidden]")) return;
        const owners = works.filter(work => String(work.workId) === form.dataset.workId);
        const [work] = owners;
        const matches = work?.mediaEntries.filter(item => item.mediaType === "novel" && String(item.id) === form.dataset.mediaId) || [];
        const [entry] = matches;
        if (owners.length !== 1 || work.deletedAt || work.category === "_deleted" || matches.length !== 1 ||
            entry.mediaType !== "novel" || entry.deletedAt || entry.category === "_deleted" ||
            novelDrafts.get(form) !== JSON.stringify(entry)) {
            return novelFeedback(form,"這本小說的資料已變更，請重新開啟再編輯。");
        }
        const data = new FormData(form);
        const title = data.get("title").trim();
        const currentVolume = Number(data.get("currentVolume"));
        const totalVolumes = data.get("totalVolumes") === "" ? null : Number(data.get("totalVolumes"));
        if (!title || !Number.isSafeInteger(currentVolume) || currentVolume < 0 ||
            (totalVolumes !== null && (!Number.isSafeInteger(totalVolumes) || totalVolumes < 1 || totalVolumes < currentVolume))) {
            return novelFeedback(form,"請確認小說名稱和閱讀冊數，目前冊數不能超過總冊數。");
        }
        const updatedAt = new Date().toISOString();
        const rename = title !== entry.title ? {title,titleManuallyEdited:true,titleSource:"manual"} : {};
        const edited = {...entry,...rename,currentVolume,totalVolumes,updatedAt,
            author:data.get("author"),publisher:data.get("publisher"),notes:data.get("notes")};
        if (V.verifiedNovelSource(entry)) {
            for (const key of ["totalVolumes","author","publisher"]) {
                if (edited[key] !== entry[key]) edited.novelManualFields = {...edited.novelManualFields,[key]:true};
            }
        }
        const next = {...work,...(work.mediaEntries.length === 1 && work.title === entry.title ? rename : {}),
            updatedAt,mediaEntries:work.mediaEntries.map(item => item === entry ? edited : item)};
        commitMangaWorks(works.map(item => item === work ? next : item));
        renderNovelPage();
        novelDrafts.set(form,JSON.stringify(V.normalizeMediaEntry(edited,"novel")));
        document.getElementById("v11-detail-title").textContent = form.elements.title.value = title;
        novelFeedback(form,"小說資料已儲存");
        window.requestAnimeAutoSync?.({persistedOnly:true});
    }
    function mangaLocalDateTime(value) {
        const date = new Date(value || NaN);
        if (!Number.isFinite(date.getTime())) return "";
        return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
    }
    function mangaScheduleText(manga, info = projectedMangaSchedule(manga)) {
        if (info.state === "ended") return esc(info.label);
        const at = info.nextChapterAt;
        const value = at || info.nextChapterDate;
        if (!value) return esc(info.label);
        const date = new Date(at || value + "T12:00");
        const text = date.toLocaleString("zh-TW",at ? {dateStyle:"medium",timeStyle:"short"} : {dateStyle:"medium"});
        const prefix = info.state === "expired" ? "原訂下一話" : "下一話";
        const note = ["expired","today","tomorrow"].includes(info.state) ? info.label : "";
        const suffix = [at ? "" : "時間待定",info.publisherSource?.name || "自訂",note].filter(Boolean).join(" · ");
        return `${prefix}：<time datetime="${esc(value)}">${esc(text)}</time> <span class="tiny-note">${esc(suffix)}</span>`;
    }

    function mangaPublisherScheduleSource(info) {
        const source = info.publisherSource;
        return source ? `<a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">出版方公告</a> · 核對 ${esc(source.checkedOn)}${source.market === "platform" ? "" : ` · ${esc(source.market)} 為適用地區`}` : "";
    }

    function mangaScheduleRow(work,manga,info = projectedMangaSchedule(manga),scope = "card") {
        if (info.state === "ended" && !manga.nextChapterAt && !manga.nextChapterDate) return "";
        const description = ["manga-schedule",scope,encodeURIComponent(work.workId),encodeURIComponent(manga.id)].join("-");
        return `<div class="manga-card-next">
            <button type="button" class="manga-schedule-button" data-manga-schedule="${esc(manga.id)}" data-work-id="${esc(work.workId)}"
                aria-label="設定下一話時間 ${esc(mangaDisplayName(manga))}" aria-describedby="${esc(description)}">${mangaScheduleButtonContent(manga,info,description)}</button>
            <span class="tiny-note" data-manga-publisher-schedule${info.publisherSource ? "" : " hidden"}>${mangaPublisherScheduleSource(info)}</span>
        </div>`;
    }

    function mangaScheduleButtonContent(manga,info,description) {
        const reminder = manga.reminderEnabled && info.state !== "ended" ? '<span class="tiny-note manga-reminder-status">提醒開啟</span>' : "";
        return `<span class="manga-schedule-summary" id="${esc(description)}">${mangaScheduleText(manga,info)}${reminder}</span><span class="manga-schedule-edit-label">設定</span>`;
    }

    function addMangaScheduleDialog() {
        document.body.insertAdjacentHTML("beforeend",`<dialog id="manga-schedule-dialog" class="manga-schedule-dialog" aria-labelledby="manga-schedule-title">
            <div class="v11-modal-head"><h2 id="manga-schedule-title">下一話時間</h2><button type="button" data-close-manga-schedule>關閉</button></div>
            <form class="manga-schedule-form" novalidate>
                <p data-manga-schedule-name></p>
                <div class="manga-schedule-fields">
                    <label>日期<input type="date" name="day" autofocus></label>
                    <label>時間（可留空）<input type="time" name="clock"></label>
                </div>
                <label class="manga-schedule-reminder"><input type="checkbox" name="reminder"> 加入提醒中心</label>
                <p class="tiny-note" role="alert" hidden></p>
                <div class="v11-toolbar">
                    <button type="submit">儲存時間</button>
                    <button type="button" class="manga-schedule-clear" data-clear-manga-schedule>清除日期</button>
                </div>
            </form>
        </dialog>`);
        const dialog = document.getElementById("manga-schedule-dialog");
        const form = dialog.querySelector("form");
        dialog.querySelector("[data-close-manga-schedule]").addEventListener("click",() => dialog.close());
        form.querySelector("[data-clear-manga-schedule]").addEventListener("click",() => {
            form.elements.day.value = form.elements.clock.value = "";
            form.querySelector("[role=alert]").hidden = true;
        });
        form.addEventListener("submit",saveMangaSchedule);
        dialog.addEventListener("keydown",event => {
            if (event.key === "Escape") event.stopPropagation();
        });
        dialog.addEventListener("close",() => {
            const editor = mangaScheduleEditor;
            if (dialog.open) return;
            mangaScheduleEditor = null;
            if (!editor) return;
            if (editor.opener.isConnected) {
                editor.opener.focus({preventScroll:true});
                return;
            }
            const replacement = [...document.querySelectorAll("[data-manga-schedule]")].find(button =>
                button.dataset.workId === editor.workId && button.dataset.mangaSchedule === editor.mediaId
                && button.getClientRects().length);
            (replacement || document.querySelector('.v11-nav button[aria-current="page"]'))?.focus({preventScroll:true});
        });
    }

    function mangaScheduleEntry(saved,workId,mediaId) {
        const work = saved.find(item => String(item.workId) === workId && !item.deletedAt && item.category !== "_deleted");
        return activeMediaEntries(work).find(entry => entry.mediaType === "manga" && entry.category !== "_deleted" && String(entry.id) === mediaId);
    }

    function openMangaSchedule(opener) {
        const dialog = document.getElementById("manga-schedule-dialog");
        if (dialog.open) return;
        const workId = opener.dataset.workId;
        const mediaId = opener.dataset.mangaSchedule;
        let manga;
        try { manga = mangaScheduleEntry(storedMangaWorks(),workId,mediaId); }
        catch { return showToast("無法讀取漫畫的排程。"); }
        if (!manga) return showToast("這筆漫畫已刪除或變動。");
        const form = dialog.querySelector("form");
        const time = mangaLocalDateTime(manga.nextChapterAt);
        const day = time.slice(0,10) || manga.nextChapterDate || "";
        const clock = time.slice(11);
        mangaScheduleEditor = {workId,mediaId,opener,baseline:V.mangaScheduleSnapshot(manga),day,clock,nextChapterAt:manga.nextChapterAt};
        form.elements.day.value = day;
        form.elements.clock.value = clock;
        form.elements.reminder.checked = manga.reminderEnabled === true;
        form.querySelector("[data-manga-schedule-name]").textContent = mangaDisplayName(manga);
        form.querySelector("[role=alert]").hidden = true;
        dialog.showModal();
        form.elements.day.focus({preventScroll:true});
    }

    async function saveMangaSchedule(event) {
        event.preventDefault();
        const editor = mangaScheduleEditor;
        if (!editor) return;
        const form = event.currentTarget;
        const dialog = form.closest("dialog");
        const alert = form.querySelector("[role=alert]");
        const reportError = message => { alert.textContent = message; alert.hidden = false; };
        const dayField = form.elements.day, clockField = form.elements.clock;
        const day = dayField.value, clock = clockField.value;
        if (!dayField.validity.valid || !clockField.validity.valid) {
            return reportError("請輸入有效的日期與時間。");
        }
        if (!day && clock) return reportError("請先選擇日期。");
        const local = day && clock ? day + "T" + clock : "";
        const instant = local ? new Date(local) : null;
        if (instant && mangaLocalDateTime(instant) !== local) return reportError("請輸入有效的日期與時間。");
        const nextChapterAt = instant ? (editor.day === day && editor.clock === clock
            ? editor.nextChapterAt : instant.toISOString()) : null;
        const nextChapterDate = day && !clock ? day : null;
        const reminderEnabled = form.elements.reminder.checked;
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        alert.hidden = true;
        try {
            const outcome = await window.runAnimeStorageWrite(() => {
                if (mangaScheduleEditor !== editor || !dialog.open) return;
                const change = V.updateMangaSchedule(storedMangaWorks(),{
                    workId:editor.workId,mediaId:editor.mediaId,baseline:editor.baseline,
                    nextChapterAt,nextChapterDate,reminderEnabled
                });
                if (change.changed) commitMangaWorks(change.works);
                return change;
            });
            if (mangaScheduleEditor !== editor || !dialog.open) return;
            if (!outcome) return reportError("未儲存，請稍後再試。");
            if (outcome.reason === "invalid") return reportError("請輸入有效的日期與時間。");
            if (!outcome.found || outcome.reason === "stale") {
                return reportError("這筆排程已在其他地方變更。關閉後重新開啟以取得最新資料。");
            }
            dialog.close();
            if (outcome.changed) {
                repaintMangaScheduleRows();
                window.refreshMangaSchedulePages?.();
                window.requestAnimeAutoSync?.({persistedOnly:true});
                showToast("下一話時間已儲存");
            }
        } finally {
            submit.disabled = false;
        }
    }

    function repaintMangaScheduleRows() {
        if (document.hidden) return;
        const now = new Date();
        const buttons = [...document.querySelectorAll(".manga-schedule-button")].filter(button => button.getClientRects().length);
        if (!buttons.length) return;
        const mangas = new Map();
        for (const work of works) {
            if (work.deletedAt || work.category === "_deleted") continue;
            for (const manga of activeMediaEntries(work)) {
                if (manga.mediaType === "manga" && manga.category !== "_deleted") mangas.set(JSON.stringify([String(work.workId),String(manga.id)]),manga);
            }
        }
        for (const button of buttons) {
            const manga = mangas.get(JSON.stringify([button.dataset.workId,button.dataset.mangaSchedule]));
            if (!manga) continue;
            const info = projectedMangaSchedule(manga,now);
            const html = mangaScheduleButtonContent(manga,info,button.getAttribute("aria-describedby"));
            if (button.innerHTML.trim() !== html) button.innerHTML = html;
            button.setAttribute("aria-label","設定下一話時間 " + mangaDisplayName(manga));
            const source = button.parentElement.querySelector("[data-manga-publisher-schedule]");
            const markup = mangaPublisherScheduleSource(info);
            if (source && source.innerHTML !== markup) source.innerHTML = markup;
            if (source) source.hidden = !markup;
        }
    }



    function renderMangaDetail(work, manga) {
        const adapt = V.adaptationProgress(manga);
        const history = mangaHistory.filter(record => String(record.mediaId) === String(manga.id)).slice(-20).reverse();
        const cover = mangaCover(manga.coverUrl);
        return `<div class="manga-detail-summary">${cover}<div>
            <p class="manga-detail-progress">第 ${manga.currentChapter} 話${manga.totalChapters ? ` ／ 共 ${manga.totalChapters} 話` : ""}</p>
            ${mangaOriginalName(manga)}
            ${mangaChapterMarkup(manga,true)}
            ${manga.sourceProvider === "anilist" ? `<div class="tiny-note">${esc([manga.author,manga.year,statusLabels[manga.status],"AniList"].filter(Boolean).join(" · "))}</div>` : ""}
            </div></div>
            ${mangaScheduleRow(work,manga,undefined,"detail")}
            <div class="v11-toolbar manga-progress-actions">
                <button type="button" data-manga-progress="1" data-media-id="${esc(manga.id)}">+1 話</button>
                <button type="button" data-manga-progress="5" data-media-id="${esc(manga.id)}">+5 話</button>
                <button type="button" data-manga-progress="10" data-media-id="${esc(manga.id)}">+10 話</button>
                <button type="button" data-manga-progress="-1" data-media-id="${esc(manga.id)}">-1 話</button>
                <button type="button" data-manga-volume="1" data-media-id="${esc(manga.id)}">下一卷</button>
                <button type="button" data-manga-complete="${esc(manga.id)}">標記讀完</button>
                <button type="button" data-manga-reset="${esc(manga.id)}">重設進度</button>
            </div>
            <details class="collection-tools manga-detail-edit">
                <summary class="collection-tools-title">編輯漫畫資料</summary>
                <div class="collection-tools-body">
                    <form class="cross-media-manga-form" data-work-id="${esc(work.workId)}" data-media-id="${esc(manga.id)}">
                        <div class="v11-filter-grid">
                            <label>漫畫名稱<input name="title" required value="${esc(mangaDisplayName(manga))}"></label>
                            <label>別名<input name="aliases" value="${esc(manga.aliases.join("、"))}"></label>
                            <label>作者<input name="author" value="${esc(manga.author)}"></label>
                            <label>出版社<input name="publisher" value="${esc(manga.publisher)}"></label>
                            <label>連載雜誌／平台<input name="serialization" value="${esc(manga.serialization)}"></label>
                            <label>連載狀態<select name="status">${Object.entries(statusLabels).map(([value,label])=>`<option value="${value}" ${manga.status===value?"selected":""}>${label}</option>`).join("")}</select></label>
                            <label>閱讀狀態<select name="readingStatus">${Object.entries(readingLabels).map(([value,label])=>`<option value="${value}" ${manga.readingStatus===value?"selected":""}>${label}</option>`).join("")}</select></label>
                            <label>目前話數<input name="currentChapter" type="number" min="0" value="${manga.currentChapter}"></label>
                            <label>總話數<input name="totalChapters" type="number" min="0" value="${esc(manga.totalChapters??"")}"></label>
                            <label>目前冊數<input name="currentVolume" type="number" min="0" value="${manga.currentVolume}"></label>
                            <label>總冊數<input name="totalVolumes" type="number" min="0" value="${esc(manga.totalVolumes??"")}"></label>
                            <label>上一話日期<input name="lastChapterAt" type="datetime-local" value="${esc(mangaLocalDateTime(manga.lastChapterAt))}"></label>
                            <label>動畫改編至話數<input name="animeAdaptedToChapter" type="number" min="0" value="${esc(manga.animeAdaptedToChapter??"")}"></label>
                            <label>動畫改編至冊數<input name="animeAdaptedToVolume" type="number" min="0" value="${esc(manga.animeAdaptedToVolume??"")}"></label>
                            <label>評分<input name="rating" type="number" min="0" max="10" step=".1" value="${esc(manga.rating??"")}"></label>
                        </div>
                        <label>筆記<textarea name="notes">${esc(manga.notes)}</textarea></label>
                        <button type="submit">儲存漫畫資料</button>
                    </form>
                </div>
            </details>
            <div class="v11-card"><h3>動畫改編比較</h3>${adapt.confirmed?`動畫已改編至：${adapt.animeAdaptedToChapter!==null?`第 ${adapt.animeAdaptedToChapter} 話`:`第 ${adapt.animeAdaptedToVolume} 冊`}<br>漫畫目前：第 ${manga.currentChapter} 話${adapt.remainingChapters!==null?`<br>尚未動畫化：約 ${adapt.remainingChapters} 話`:""}`:"改編進度尚未確認"}</div>
            <div class="v11-card"><h3>電子書平台</h3>${manga.ebookLinks.map(link=>`<a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${esc(link.platform)}${link.region?`・${esc(link.region)}`:""}${link.language?`・${esc(link.language)}`:""}</a>`).join("<br>")||"尚未加入已驗證的平台連結"}<button type="button" data-add-ebook="${esc(manga.id)}">人工新增平台</button></div>
            <div class="v11-toolbar"><button type="button" data-search-media-events="${esc(manga.id)}" data-work-id="${esc(work.workId)}">搜尋漫畫相關活動</button></div>
            <details class="collection-tools"><summary class="collection-tools-title">閱讀歷史</summary><div class="collection-tools-body">${history.map(record=>`<div>${esc(record.timestamp)}｜${record.deltaChapters>=0?"+":""}${record.deltaChapters} 話｜${record.deltaVolumes>=0?"+":""}${record.deltaVolumes} 冊</div>`).join("")||"尚無紀錄"}</div></details>`;
    }

    function updateProgress(mediaId, chapters, volumes=0) {
        const guide = chapters === 1 && volumes === 0 ? window.animeStarterGuide?.action("manga","progress",mediaId) : null;
        return window.runAnimeStorageWrite(() => updateMangaProgressLocked(mediaId, chapters, volumes, guide));
    }
    async function updateContinueReadingProgress(button) {
        const {continueReadingWork:workId,mediaId,continueReadingSnapshot:baseline} = button.dataset;
        try {
            return await window.withAnimeDurableStorageWrite(async commit => {
                const current = continueReadingManga().find(({work,manga}) => String(work.workId) === workId && String(manga.id) === mediaId);
                const unchanged = current && continueReadingSnapshot(current.work,current.manga) === baseline;
                if (!unchanged) {
                    appendContinueReading(document.getElementById("v11-continue-reading"));
                    return showToast("這筆漫畫已變動，請重新確認閱讀進度。");
                }
                const storedWorks = JSON.parse(localStorage.getItem(V.WORKS_KEY) || "[]");
                const originalList = JSON.parse(localStorage.getItem(V.STORAGE_KEY) || "[]");
                const owner = storedWorks.find(work => String(work.workId) === workId);
                const manga = owner?.mediaEntries?.find(entry => String(entry.id) === mediaId);
                if (!Array.isArray(originalList) || !manga) throw Error("無法安全讀取已儲存的漫畫。");

                const progress = V.updateMangaProgress([current.work],mediaId,1);
                if (!progress.changed) return showToast("閱讀進度沒有變更。");
                const {currentChapter,currentVolume,lastReadAt,readingStatus,updatedAt} = progress.media;
                const nextOwner = { ...owner,updatedAt:progress.work.updatedAt,mediaEntries:owner.mediaEntries.map(entry =>
                    entry === manga ? { ...entry,currentChapter,currentVolume,lastReadAt,readingStatus,updatedAt } : entry) };
                const nextWorks = storedWorks.map(work => work === owner ? nextOwner : work);
                const nextHistory = [...mangaHistory,progress.historyRecord];
                await commit([
                    {key:V.WORKS_KEY,value:JSON.stringify(nextWorks)},
                    {key:V.MANGA_HISTORY_KEY,value:JSON.stringify(nextHistory)}
                ],originalList);
                applyPersistedSnapshot(nextWorks,nextHistory);
                renderMangaPage();
                window.requestAnimeAutoSync?.({persistedOnly:true});
                return true;
            });
        } catch (error) {
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) window.installAnimeStartupRecoveryGuard?.();
            if (V.isStorageQuotaError(error)) window.warnAnimeStartupStorage?.("manga-reading-progress",error);
            else console.warn("漫畫閱讀進度尚未儲存",error);
            showToast("閱讀進度尚未儲存，請稍後再試。",7000);
            return false;
        }
    }
    function updateMangaProgressLocked(mediaId, chapters, volumes = 0, guideProgress = null) {
        const result = V.commitMangaProgress(localStorage,works,mangaHistory,mediaId,chapters,volumes);
        if (!result.found) return showToast("找不到漫畫資料");
        if (!result.changed) return showToast(result.reason === "at-total" ? "已達總話數" : "閱讀進度沒有變更");
        works = result.works;
        mangaHistory = result.history;
        persist();
        renderMangaPage();
        const work = findWorkByMediaId(mediaId,false,"manga");
        if (!document.getElementById("v11-detail-modal")?.hidden) openWorkDetail(work.workId,mediaId);
        guideProgress?.();
    }
    function saveMangaForm(form){
        const work = findWork(form.dataset.workId);
        const manga = activeMediaEntries(work).find(entry => entry.mediaType === "manga" && entry.category !== "_deleted"
            && String(entry.id) === form.dataset.mediaId);
        if (!manga || work.deletedAt) {
            renderMangaPage();
            return showToast("這筆漫畫已刪除或變動，無法儲存。");
        }
        const data=new FormData(form),oldChapter=manga.currentChapter,oldVolume=manga.currentVolume;
        const lastChapter = form.elements.lastChapterAt;
        const lastChanged = lastChapter.value !== lastChapter.defaultValue;
        const lastDate = lastChanged && lastChapter.value ? new Date(lastChapter.value) : null;
        if (lastDate && mangaLocalDateTime(lastDate) !== lastChapter.value) return showToast("請輸入有效的上一話日期與時間。");
        const title = String(data.get("title") || "").trim();
        if (!title) return showToast("請輸入漫畫名稱。");
        if (title !== form.elements.title.defaultValue) {
            manga.title = title;
            manga.titleManuallyEdited = true;
            delete manga.mangaTitleLocalization;
        }
        ["author","publisher","serialization","status","readingStatus","notes"].forEach(key=>manga[key]=String(data.get(key)||"").trim());
        manga.aliases=String(data.get("aliases")||"").split(/[、,，]/).map(x=>x.trim()).filter(Boolean);
        ["totalChapters","totalVolumes","animeAdaptedToChapter","animeAdaptedToVolume","rating"].forEach(key=>manga[key]=data.get(key)===""?null:Number(data.get(key)));
        if (lastChanged) manga.lastChapterAt = lastDate?.toISOString() ?? null;
        manga.updatedAt=work.updatedAt=new Date().toISOString();
        const requestedChapter=Math.max(0,Number(data.get("currentChapter"))||0),requestedVolume=Math.max(0,Number(data.get("currentVolume"))||0);
        const progress=V.commitMangaProgress(localStorage,works,mangaHistory,manga.id,requestedChapter-oldChapter,requestedVolume-oldVolume);
        if(progress.changed){works=progress.works;mangaHistory=progress.history;}else persist();
        renderMangaPage();openWorkDetail(work.workId,manga.id);showToast("漫畫資料已儲存");
    }
    function manualAdd(workId,type){
        const title=prompt(`輸入${mediaLabels[type]}名稱`);
        if(!title?.trim())return;
        return window.runAnimeStorageWrite(() => {
            if (type === "manga") {
                const existing = activeMediaEntries(findWork(workId)).find(entry => entry.mediaType === "manga");
                if (existing) return openWorkDetail(workId, existing.id);
            }
            const result=V.addMediaEntry(works,workId,{mediaType:type,title:title.trim(),titleManuallyEdited:type === "manga" || undefined,manuallyLinked:true,relationLocked:true});
            if(!result.added)return showToast("此媒體已存在");
            saveNewMedia(result.works, result.entry);
            renderMangaPage();openWorkDetail(workId,result.entry.id);
        });
    }
    async function fetchAniListRelations(id,type){const mediaId=V.normalizeAniListMediaId(id);if(!mediaId)return[];const query=`query($id:Int,$type:MediaType){Media(id:$id,type:$type){relations{edges{relationType node{id type format status chapters volumes siteUrl title{native english romaji} synonyms staff(perPage:5){edges{role node{name{full native}}}}}}}}}`;const response=await fetch("https://graphql.anilist.co",{method:"POST",headers:{"content-type":"application/json","accept":"application/json"},body:JSON.stringify({query,variables:{id:Number(mediaId),type}})});if(!response.ok)throw Error(`AniList HTTP ${response.status}`);return (await response.json())?.data?.Media?.relations?.edges||[];}
    async function detectAnime(workId){const work=findWork(workId),manga=activeMediaEntries(work).find(entry=>entry.mediaType==="manga");if(!manga)return;try{const relations=await fetchAniListRelations(manga.sourceId,"MANGA"),anime=relations.filter(edge=>String(edge?.node?.type||"").toUpperCase()==="ANIME");showToast(anime.length?`偵測到 ${anime.length} 個動畫化候選，請人工確認後新增。`:"目前尚未偵測到已宣布的動畫化資料");}catch(error){showToast(`動畫化偵測失敗：${error.message}`);}}
    function addEbook(mediaId){
        const platform=prompt("平台：BOOK☆WALKER、Readmoo、Kobo、博客來電子書、Kindle、Google Play Books 或其他","BOOK☆WALKER");if(platform===null)return;
        const url=prompt("輸入已確認的 http／https 作品網址","");if(url===null)return;
        const region=prompt("地區（可留空）","");if(region===null)return;
        const language=prompt("語言（可留空）","");if(language===null)return;
        return window.runAnimeStorageWrite(() => {
            const manga=findMedia(mediaId);if(!manga)return;
            const links=V.normalizeEbookLinks([...manga.ebookLinks,{platform,url,region,language,manuallyAdded:true}]);
            if(links.length===manga.ebookLinks.length)return showToast("網址無效，只接受 http／https");
            manga.ebookLinks=links;manga.updatedAt=new Date().toISOString();persist();
            openWorkDetail(findWorkByMediaId(mediaId,false,"manga").workId,mediaId);
        });
    }
    function setMangaCompletion(mediaId, reset) {
        return window.runAnimeStorageWrite(() => {
            const manga = findMedia(mediaId);
            if (!manga) return;
            if (reset) return updateMangaProgressLocked(manga.id, -manga.currentChapter, -manga.currentVolume);
            if (manga.totalChapters !== null) return updateMangaProgressLocked(manga.id, manga.totalChapters - manga.currentChapter);
            manga.readingStatus="completed";manga.updatedAt=new Date().toISOString();persist();
            appendContinueReading(document.getElementById("v11-continue-reading"));
            openWorkDetail(findWorkByMediaId(manga.id,false,"manga").workId,manga.id);
        });
    }
    function searchMediaEvents(workId,mediaId){const work=findWork(workId),media=work?.mediaEntries.find(entry=>String(entry.id)===String(mediaId));if(!media||typeof window.searchEventsByMedia!=="function")return showToast("活動搜尋尚未載入");window.searchEventsByMedia(work,media);}

    function deleteManga(button) {
        const {workId,deleteManga:mediaId} = button.dataset;
        const manga = findMedia(mediaId);
        if (!manga || manga.mediaType !== "manga"
            || !window.confirm(`要從收藏移除《${mangaDisplayName(manga)}》嗎？可復原到原本的閱讀進度。`)) return;
        return window.runAnimeStorageWrite(() => {
            const deletedAt = new Date().toISOString();
            const result = V.deleteMangaEntry(works,{workId,mediaId},deletedAt);
            if (!result.changed) return mangaLibraryMessage("這筆收藏已變動，請重新確認。");
            commitMangaWorks(result.works);
            mangaDeleteUndo = {workId,mediaId,deletedAt:findMedia(mediaId,true).deletedAt};
            updateMangaLibraryViews();
            mangaLibraryMessage(`已移除《${mangaDisplayName(manga)}》`,true);
        });
    }

    function undoMangaDelete() {
        const target = mangaDeleteUndo;
        if (!target) return;
        return window.runAnimeStorageWrite(() => {
            if (mangaDeleteUndo !== target) return;
            const result = V.restoreDeletedMangaEntry(works,target);
            if (!result.changed) {
                mangaDeleteUndo = null;
                return mangaLibraryMessage("這筆收藏已變動，請重新確認。");
            }
            commitMangaWorks(result.works);
            mangaDeleteUndo = null;
            updateMangaLibraryViews();
            mangaLibraryMessage("已復原漫畫收藏");
        });
    }

    function delegatedClick(event) {
        const target = event.target;
        const remove = target.closest("[data-delete-manga]");
        if (remove) return deleteManga(remove);
        if (target.closest("[data-undo-manga-delete]")) return undoMangaDelete();
        const open = target.closest("[data-open-work]");
        if (open) return openWorkDetail(open.dataset.openWork, open.dataset.mediaId, false, open.dataset.openType);
        const tab = target.closest("[data-media-tab]");
        if (tab) return switchWorkTab(tab);
        const candidate = target.closest("[data-add-manga-suggestion]");
        if (candidate) return addSuggestedManga(candidate);
        const stored = target.closest("[data-open-manga-suggestion]");
        if (stored) return openSuggestedManga(stored);
        const retry = target.closest("[data-retry-manga-suggestion]");
        if (retry) {
            const panel = retry.closest("[data-manga-suggestions]");
            panel.querySelector("[data-manga-suggestion-status]").focus({ preventScroll:true });
            return loadMangaSuggestions(panel);
        }
        const schedule = target.closest("[data-manga-schedule]");
        if (schedule) return openMangaSchedule(schedule);
        const progress = target.closest("[data-manga-progress]");
        if (progress?.hasAttribute("data-continue-reading-work")) return updateContinueReadingProgress(progress);
        if (progress) return updateProgress(progress.dataset.mediaId, Number(progress.dataset.mangaProgress));
        const volume = target.closest("[data-manga-volume]");
        if (volume) return updateProgress(volume.dataset.mediaId, 0, Number(volume.dataset.mangaVolume));
        const complete = target.closest("[data-manga-complete]");
        if (complete) return setMangaCompletion(complete.dataset.mangaComplete, false);
        const reset = target.closest("[data-manga-reset]");
        if (reset && confirm("確定重設此漫畫的閱讀進度？")) return setMangaCompletion(reset.dataset.mangaReset, true);
        const manual = target.closest("[data-manual-media]");
        if (manual) return manualAdd(manual.dataset.workId, manual.dataset.manualMedia);
        const detectAnimeButton = target.closest("[data-detect-anime]");
        if (detectAnimeButton) return detectAnime(detectAnimeButton.dataset.detectAnime);
        const ebook = target.closest("[data-add-ebook]");
        if (ebook) return addEbook(ebook.dataset.addEbook);
        const search = target.closest("[data-search-media-events]");
        if (search) return searchMediaEvents(search.dataset.workId, search.dataset.searchMediaEvents);
    }
    function delegatedChange(event){const filter=event.target.closest("[data-work-filter]");if(!filter)return;const key=filter.dataset.workFilter,value=filter.type==="checkbox"?filter.checked:filter.value;if(!value)delete filters[key];else filters[key]=value;renderMangaPage();}
    document.addEventListener("submit", event => {
        const form = event.target;
        if (form.matches(".cross-media-manga-form")) {
            event.preventDefault();
            return window.runAnimeStorageWrite(() => saveMangaForm(form));
        }
        if (!form.matches(".cross-media-generic-form")) return;
        event.preventDefault();
        return Promise.resolve(window.runAnimeStorageWrite(() => saveNovelForm(form))).then(result => {
            if (result === false && form.isConnected) novelFeedback(form,"小說資料尚未儲存，請檢查本機儲存狀態。");
        });
    });

    document.addEventListener("input",event => {
        const form = event.target.closest(".cross-media-generic-form");
        if (form) form.querySelector(".novel-save-status").textContent = "";
    });

    function mangaSchedules() {
        const now = new Date();
        return works.flatMap(work => work.deletedAt || work.category === "_deleted" ? [] : activeMediaEntries(work)
            .filter(entry => entry.mediaType === "manga" && entry.category !== "_deleted")
            .map(entry => ({work,entry,info:projectedMangaSchedule(entry,now)})))
            .filter(({info}) => info.state !== "ended");
    }
    function appendMangaReminders(container) {
        if (!container) return 0;
        const items = mangaSchedules().filter(({entry}) => entry.reminderEnabled);
        const group = info => info.state === "expired" ? 1 : info.known ? 0 : 2;
        items.sort((a,b) => group(a.info) - group(b.info) || (a.info.sortTime ?? 0) - (b.info.sortTime ?? 0));
        if (items.length) container.insertAdjacentHTML("beforeend",items.map(({work,entry,info}) =>
            `<div class="v11-card"><strong>${esc(mangaDisplayName(entry))}</strong>${mangaScheduleRow(work,entry,info,"reminder")}</div>`).join(""));
        return items.length;
    }
    function mangaCalendarItems() {
        return mangaSchedules().filter(({info}) => info.known && info.dateKey)
            .map(({work,entry,info}) => ({
                date:info.dateKey,type:"manga-chapter",label:"漫畫下一話",title:mangaDisplayName(entry),
                workId:work.workId,mediaId:entry.id, scheduleText:mangaScheduleText(entry,info)
            }));
    }
    function appendMangaStatistics(container){if(!container)return;const s=V.mangaStats(mangaHistory,works);container.insertAdjacentHTML("beforeend",`<h3>漫畫閱讀統計</h3><div class="v11-grid v11-stats-grid">${[["今天讀幾話",s.today],["本週讀幾話",s.week],["本月讀幾話",s.month],["總閱讀話數",s.total],["閱讀中作品",s.reading],["完成漫畫",s.completed],["常用閱讀平台",s.topPlatform]].map(([label,value])=>`<div class="v11-card v11-stat">${label}<strong class="v11-stat-value">${esc(value)}</strong></div>`).join("")}</div><div class="tiny-note">漫畫閱讀統計只來自 manga_read_history_v1，不會把舊 currentChapter 算成今天閱讀。</div>`);}
    function snapshot(){if(window.__ANIME_STARTUP_STORAGE__?.persisted===false)return{works:parse(V.WORKS_KEY,[]),mangaReadHistory:parse(V.MANGA_HISTORY_KEY,[])};syncAnime();return{works,mangaReadHistory:mangaHistory};}
    function replaceData(nextWorks,nextHistory){works=V.migrateWorks(typeof animeList==="undefined"?[]:animeList,nextWorks||[]);mangaHistory=Array.isArray(nextHistory)?nextHistory:[];persist();renderMangaPage();}
    // Refresh display state after the caller has committed every key; never persist here.
    function applyPersistedSnapshot(nextWorks,nextHistory){works=V.migrateWorks(typeof animeList==="undefined"?[]:animeList,nextWorks);mangaHistory=nextHistory;}
    function hydrateForAnimeWrite(){
        const read = key => {
            const raw = localStorage.getItem(key);
            const value = raw === null ? [] : JSON.parse(raw);
            if (!Array.isArray(value) || value.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
                throw Error("無法安全讀取跨媒體資料");
            }
            return value;
        };
        applyPersistedSnapshot(read(V.WORKS_KEY), read(V.MANGA_HISTORY_KEY));
    }
    function snapshotAnimeDeletion(animeId){const work=findWorkByMediaId(animeId,true,"anime"),entry=work?.mediaEntries.find(item=>item.mediaType==="anime"&&String(item.id)===String(animeId));if(!work||!entry)return null;return{workId:work.workId,mediaId:entry.id,entryDeletedAt:entry.deletedAt??null,entryUpdatedAt:entry.updatedAt??null,workUpdatedAt:work.updatedAt??null};}
    function markAnimeDeleted(animeId, deletedAt = new Date().toISOString()){const work=findWorkByMediaId(animeId,true,"anime"),entry=work?.mediaEntries.find(item=>item.mediaType==="anime"&&String(item.id)===String(animeId));if(!entry)return false;entry.deletedAt=deletedAt;entry.updatedAt=deletedAt;work.updatedAt=deletedAt;persist();renderMangaPage();return true;}
    function restoreAnime(animeId, restoredAt = new Date().toISOString()){const work=findWorkByMediaId(animeId,true,"anime"),entry=work?.mediaEntries.find(item=>item.mediaType==="anime"&&String(item.id)===String(animeId));if(!entry){syncAnime(true);return false;}entry.deletedAt=null;entry.updatedAt=restoredAt;work.updatedAt=restoredAt;persist();renderMangaPage();return true;}
    function restoreAnimeDeletionSnapshot(snapshot){if(!snapshot)return false;const work=findWork(snapshot.workId)||findWorkByMediaId(snapshot.mediaId,true,"anime"),entry=work?.mediaEntries.find(item=>item.mediaType==="anime"&&String(item.id)===String(snapshot.mediaId));if(!work||!entry)return false;entry.deletedAt=snapshot.entryDeletedAt??null;entry.updatedAt=snapshot.entryUpdatedAt??entry.updatedAt;work.updatedAt=snapshot.workUpdatedAt??work.updatedAt;persist();renderMangaPage();return true;}
    function syncAnimeReferences(){syncAnime(true);renderMangaPage();return works;}
    function eventContext(work,media){return{...media,workId:work.workId,aliases:[...new Set([...work.aliases,...media.aliases])],publisher:media.publisher};}

    // Read-only view. Do not hydrate, migrate, or persist the shelf from a library render.
    function libraryPublications() {
        const results = [];
        const novels = V.novelVolumeTargets(works);
        for (const work of works) {
            if (work.deletedAt || work.category === "_deleted") continue;
            for (const entry of activeMediaEntries(work)) {
                if (entry.category === "_deleted") continue;
                if (entry.mediaType === "manga") {
                    const target = V.verifiedStoredMangaProvider(entry);
                    const chapter = mangaChapterCacheEntry(entry);
                    const schedule = projectedMangaSchedule(entry,new Date());
                    results.push({kind:"manga",id:entry.id,source:target?.anilistId || target?.wikidataId,
                        published:chapter?.publishedChapters,stale:chapter && Date.now() - chapter.checkedAt > chapterRefreshInterval,
                        url:chapter && "https://mangabaka.org/series/" + chapter.mangaBakaId,
                        schedule:{known:schedule.known && schedule.state !== "expired",dateKey:schedule.dateKey,
                            url:schedule.publisherSource?.url}});
                } else if (entry.mediaType === "novel" && novels.get(entry.sourceId) === entry) {
                    const row = volumeCache[entry.sourceId];
                    if (row?.status === "known") results.push({kind:"novel",id:entry.id,source:entry.sourceId,
                        published:row.published,stale:Boolean(row.failed || row.nextCheck <= Date.now()),scope:row.scope,
                        url:Number.isSafeInteger(row.revision) && row.revision > 0 ?
                            "https://ja.wikipedia.org/wiki/Special:PermanentLink/" + row.revision : entry.sourceUrl});
                }
            }
        }
        return results;
    }
    window.CrossMediaTracker={libraryPublications,snapshot,replaceData,applyPersistedSnapshot,hydrateForAnimeWrite,renderMangaPage,renderNovelPage,renderSearchResults,enhanceAnimeDetail,openWorkDetail,findWorkByMediaId,snapshotAnimeDeletion,markAnimeDeleted,restoreAnime,restoreAnimeDeletionSnapshot,syncAnimeReferences,mediaBadgesForAnime(anime){const work=findWorkByMediaId(anime.id,false,"anime");return work?mediaBadges(work):'<span class="v11-badge" aria-label="動畫">🎬 動畫</span>';},appendContinueReading,appendMangaReminders,mangaCalendarItems,appendMangaStatistics,eventContext};
    // Keep derived work identities stable, without rewriting unchanged history at boot.
    if (window.__ANIME_STARTUP_STORAGE__?.persisted !== false && window.runAnimeStorageWrite) {
        window.CrossMediaTracker.initialReferencesReady = window.runAnimeStorageWrite(() => {
            const value = JSON.stringify(works);
            if (localStorage.getItem(V.WORKS_KEY) !== value) localStorage.setItem(V.WORKS_KEY, value);
            return true;
        }, { failureNotice:document.getElementById("anime-reference-warning") });
    }
    addShell();renderMangaPage();if(typeof renderList==="function")renderList();
    document.addEventListener("visibilitychange",refreshMangaChapters);
    document.addEventListener("visibilitychange",() => { if (!document.hidden) refreshNovelVolumes(); });
    window.addEventListener("online",refreshNovelVolumes);
    window.addEventListener("pageshow",refreshNovelVolumes);
    setInterval(refreshNovelVolumes,15 * 60_000);
    window.addEventListener("online",refreshMangaChapters);
    window.addEventListener("pageshow",refreshMangaChapters);
    document.addEventListener("visibilitychange",() => refreshStoredMangaTitles());
    window.addEventListener("online",() => {
        mangaTitleAttempts.clear();
        refreshStoredMangaTitles();
    });
    window.addEventListener("pageshow",() => refreshStoredMangaTitles());
    window.addEventListener("storage",event => {
        if (event.key === V.WORKS_KEY || event.key === V.MANGA_HISTORY_KEY || event.key === null) {
            repaintMangaChapters();
            refreshMangaChapters();
            try {
                hydrateForAnimeWrite();
                renderNovelPage();
                repaintStoredMangaTitles(works);
                repaintMangaScheduleRows();
                window.refreshMangaSchedulePages?.();
            } catch { /* A bad snapshot must not change the page. */ }
        }
    });
    if (chapterChannel) chapterChannel.onmessage = () => { void reloadChapterCache(); };
    setInterval(refreshMangaChapters,15 * 60 * 1000);
    function refreshMangaScheduleClock() {
        if (document.hidden) return;
        repaintMangaScheduleRows();
        window.refreshMangaSchedulePages?.(true);
        refreshPublisherSchedules();
    }
    document.addEventListener("visibilitychange",() => {
        if (!document.hidden) void loadPublisherSchedules();
        refreshMangaScheduleClock();
    });
    if (publisherScheduleChannel) publisherScheduleChannel.onmessage = () => { void loadPublisherSchedules(); };
    window.addEventListener("online",() => { publisherScheduleRetryAt = 0; refreshPublisherSchedules(); });
    setInterval(refreshMangaScheduleClock,60_000);
    void reloadChapterCache();
    refreshMangaChapters();
    refreshPublisherSchedules();
})();
