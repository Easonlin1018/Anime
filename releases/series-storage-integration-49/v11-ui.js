window.animeUiReady = (async function () {
    "use strict";
    if (window.animeStorageReady) await window.animeStorageReady;
    const V = window.AnimeTrackerV11;
    if (!V) return;
    const themeSongsApi = () => window.ThemeSongs || window.SpotifyThemes;
    const parse = (key, fallback) => { try { return JSON.parse((window.getAnimeStartupStoredItem ? window.getAnimeStartupStoredItem(key) : localStorage.getItem(key)) || "") ?? fallback; } catch { return fallback; } };
    const save = (key, value) => {
        if (!eventStorageKeys.has(key) || canWriteEventSetting(key)) localStorage.setItem(key, JSON.stringify(value));
    };
    const FILTER_KEY = "anime_tracker_filters_v11";
    const UNDO_KEY = "anime_tracker_last_undo_v11";
    const PREFS_KEY = "anime_tracker_preferences_v11";
    const NOTIFICATION_PROMPT_KEY = "anime_notification_prompted_v11";
    const NAVIGATION_KEY = "anime_tracker_navigation_v1";
    const NAVIGATION_HISTORY_KEY = "animeTrackerNavigation";
    const navigationPages = new Map([
        ["anime", "我的動漫"], ["currently-watching", "正在看"], ["manga", "漫畫"], ["novels", "輕小說"],
        ["events", "活動"], ["data", "資料管理"], ["library", "我的書房"], ["reminders", "本週待看"],
        ["planner", "行事曆"], ["stats", "統計"], ["sync", "設定／同步"]
    ]);
    const savedNavigation = parse(NAVIGATION_KEY, {});
    const navigationPositions = new Map([...navigationPages.keys()].flatMap(page => {
        const position = savedNavigation.scroll?.[page];
        if (!Number.isFinite(position?.top) || position.top < 0) return [];
        return [[page, { top:position.top, offset:Number.isFinite(position.offset) && position.offset >= 0 ? position.offset : null }]];
    }));
    let startPage = navigationPages.has(savedNavigation.startPage) ? savedNavigation.startPage : "last";
    let navigationScrollFrame = null, navigationScrollTimer = null;
    let pendingBookPage = null;
    let stopWaitingForScrollRoom = null;
    const state = { filters: parse(FILTER_KEY, {}), selected: new Set(), batchMode: false, calendarDate: new Date(), calendarView: "month", calendarSelectedDay: "", calendarTypes: new Set(["episode", "manga-chapter", "movie", "season", "event-start", "event-end"]), installPrompt: null, lastImportRestore: null };
    let watchHistory = parse(V.HISTORY_KEY, []);
    let autoSyncTimer = null;
    function readSyncLoginCallback() {
        const hash = window.location?.hash;
        if (!hash) return "";
        const params = new URLSearchParams(hash.slice(1));
        const type = params.get("type");
        if ((!type || ["magiclink","signup","email"].includes(type)) && params.get("access_token") && params.get("refresh_token")) {
            return "login";
        }
        return params.get("error_code") === "otp_expired" ? "expired" : "";
    }

    const syncLoginCallback = readSyncLoginCallback();
    let waitForManualSyncAfterLogin = Boolean(syncLoginCallback);
    let detailOpener = null;
    const detailEditSessions = new WeakMap();

    window.refreshAnimeWriterState = () => {
        const stored = (key, fallback) => {
            const raw = localStorage.getItem(key);
            const value = raw === null ? fallback : JSON.parse(raw);
            if (!value || typeof value !== "object" || Array.isArray(value) !== Array.isArray(fallback)) {
                throw Error("本機資料無法安全讀取");
            }
            return value;
        };
        watchHistory = stored(V.HISTORY_KEY, []);
        eventOverrides = readEventSetting(EVENT_OVERRIDES_KEY);
        eventAnimeOverrides = readEventSetting(EVENT_ANIME_OVERRIDES_KEY);
        window.CrossMediaTracker?.hydrateForAnimeWrite?.();
    };

    function persistAnime() {
        window.assertAnimeStorageWriteLock?.();
        window.assertAnimeStartupWritable?.();
        animeList = V.migrateList(animeList);
        const presentationMigration = window.migrateExistingAnimeRecords?.(animeList);
        if (Array.isArray(presentationMigration?.list)) animeList = presentationMigration.list;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(animeList));
        localStorage.setItem("anime_tracker_schema_version", "11");
    }
    function currentSettings() { return { eventSettings, filters: state.filters, animeListSort, notificationPermissionAsked: localStorage.getItem(NOTIFICATION_PROMPT_KEY) === "1" }; }
    function snapshot({ persistedOnly = false, forExport = false, allowEmpty = false, projectedWrites = null } = {}) {
        if (persistedOnly) {
            const storedValue = key => projectedWrites?.has(key) ? projectedWrites.get(key)
                : forExport && window.getAnimeStartupStoredItem ? window.getAnimeStartupStoredItem(key) : localStorage.getItem(key);
            const stored = (key, fallback) => {
                const raw = storedValue(key);
                if (raw === null) {
                    if (key === STORAGE_KEY) {
                        if (forExport) return JSON.parse(JSON.stringify(window.__ANIME_STARTUP_STORAGE__?.originalList || []));
                        if (allowEmpty && !window.__ANIME_STARTUP_STORAGE__?.originalList?.length) return [];
                        throw Error("找不到已儲存的作品清單，未執行上傳。");
                    }
                    return fallback;
                }
                const value = JSON.parse(raw);
                const invalid = Array.isArray(fallback)
                    ? !Array.isArray(value) || value.some(item => !item || typeof item !== "object" || Array.isArray(item))
                    : !value || typeof value !== "object" || Array.isArray(value);
                if (invalid) throw Error("本機資料無法安全讀取，未執行上傳。");
                return value;
            };
            const eventField = key => {
                const value = readEventSetting(key,storedValue);
                if (!forExport && damagedEventSettings.has(key)) throw Error("本機活動設定無法安全讀取。");
                return value;
            };
            return {
                animeList:stored(STORAGE_KEY, []), works:stored(V.WORKS_KEY, []),
                mangaReadHistory:stored(V.MANGA_HISTORY_KEY, []),
                eventOverrides:eventField(EVENT_OVERRIDES_KEY), eventAnimeOverrides:eventField(EVENT_ANIME_OVERRIDES_KEY),
                settings:{ eventSettings:eventField(EVENT_SETTINGS_KEY), filters:stored(FILTER_KEY, {}),
                    animeListSort:storedValue(ANIME_SORT_KEY) || "watching-first",
                    notificationPermissionAsked:storedValue(NOTIFICATION_PROMPT_KEY) === "1" },
                watchHistory:stored(V.HISTORY_KEY, []), reminders:{}, preferences:stored(PREFS_KEY, {})
            };
        }
        const media=window.CrossMediaTracker?.snapshot?.()||{works:parse(V.WORKS_KEY,[]),mangaReadHistory:parse(V.MANGA_HISTORY_KEY,[])}; return { animeList: window.__ANIME_STARTUP_STORAGE__?.persisted === false ? JSON.parse(JSON.stringify(window.__ANIME_STARTUP_STORAGE__.originalList || animeList)) : V.migrateList(animeList), works:media.works, mangaReadHistory:media.mangaReadHistory, eventOverrides: { ...eventOverrides }, eventAnimeOverrides:{ ...eventAnimeOverrides }, settings: currentSettings(), watchHistory: [...watchHistory], reminders: {}, preferences: parse(PREFS_KEY, {}) };
    }
    async function createRestorePoint(reason) {
        const data = V.createBackup(snapshot({ persistedOnly:true, allowEmpty:true }), { preserveStoredRecords:true });
        const createdAt = data.exportedAt;
        delete data.exportedAt;
        delete data.mediaEntries; // Already present in works.
        const signature = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data)));
        const id = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2,"0")).join("");
        if (await window.animeStorageVault.get("point:" + id)) return id;
        const point = { id, createdAt, reason,
            animeCount:data[V.STORAGE_KEY].length, data };
        await window.animeStorageVault.put("point:" + point.id, point);
        return point.id;
    }
    function auxiliaryUndoSnapshot() {
        const media = window.CrossMediaTracker?.snapshot?.() || { works:parse(V.WORKS_KEY, []), mangaReadHistory:parse(V.MANGA_HISTORY_KEY, []) };
        return {
            eventOverrides:{ ...eventOverrides },
            eventAnimeOverrides:{ ...eventAnimeOverrides },
            watchHistory:[...watchHistory],
            works:media.works,
            mangaReadHistory:media.mangaReadHistory,
            themeCache:parse("anime_theme_lookup_cache_v1", {}),
            themeUndo:parse("anime_theme_last_undo_v1", null)
        };
    }
    function restoreAuxiliaryUndo(undo) {
        if (!undo?.auxiliary) return;
        eventOverrides = undo.auxiliary.eventOverrides || {};
        eventAnimeOverrides = undo.auxiliary.eventAnimeOverrides || {};
        watchHistory = undo.auxiliary.watchHistory || [];
        save(EVENT_OVERRIDES_KEY, eventOverrides);
        save(EVENT_ANIME_OVERRIDES_KEY, eventAnimeOverrides);
        save(V.HISTORY_KEY, watchHistory);
        if (Array.isArray(undo.auxiliary.works)) save(V.WORKS_KEY, undo.auxiliary.works);
        if (Array.isArray(undo.auxiliary.mangaReadHistory)) save(V.MANGA_HISTORY_KEY, undo.auxiliary.mangaReadHistory);
        save("anime_theme_lookup_cache_v1", undo.auxiliary.themeCache || {});
        if (undo.auxiliary.themeUndo) save("anime_theme_last_undo_v1", undo.auxiliary.themeUndo);
        else localStorage.removeItem("anime_theme_last_undo_v1");
    }

    function currentDeleteAuxiliaryState() {
        return {
            eventOverrides,
            eventAnimeOverrides,
            watchHistory,
            themeCache:parse("anime_theme_lookup_cache_v1", {}),
            themeUndo:parse("anime_theme_last_undo_v1", null)
        };
    }

    function traceDeleteStep(step) {
        try { window.__ANIME_DELETE_TRACE__?.(step); } catch {}
    }

    function applyCompactAuxiliaryRestore(restoredState, undo) {
        eventOverrides = restoredState.eventOverrides || {};
        eventAnimeOverrides = restoredState.eventAnimeOverrides || {};
        watchHistory = restoredState.watchHistory || [];
        if (undo.external?.crossMedia) window.CrossMediaTracker?.restoreAnimeDeletionSnapshot?.(undo.external.crossMedia);
        save(EVENT_OVERRIDES_KEY, eventOverrides);
        save(EVENT_ANIME_OVERRIDES_KEY, eventAnimeOverrides);
        save(V.HISTORY_KEY, watchHistory);
        if (themeSongsApi()?.restoreAnimeCleanupSnapshot && undo.external?.spotify) {
            themeSongsApi().restoreAnimeCleanupSnapshot(undo.external.spotify);
        } else {
            save("anime_theme_lookup_cache_v1", restoredState.themeCache || {});
            if (restoredState.themeUndo) save("anime_theme_last_undo_v1", restoredState.themeUndo);
            else localStorage.removeItem("anime_theme_last_undo_v1");
        }
    }

    function rollbackCompactDelete(originalList, undo) {
        animeList = originalList;
        const restoredState = V.restoreAnimeAuxiliaryState(currentDeleteAuxiliaryState(), undo.auxiliary, undo.targetId);
        eventOverrides = restoredState.eventOverrides || {};
        eventAnimeOverrides = restoredState.eventAnimeOverrides || {};
        watchHistory = restoredState.watchHistory || [];
        const attempts = [
            { stage:"event-overrides", action:() => save(EVENT_OVERRIDES_KEY, eventOverrides) },
            { stage:"event-anime-overrides", action:() => save(EVENT_ANIME_OVERRIDES_KEY, eventAnimeOverrides) },
            { stage:"history", action:() => save(V.HISTORY_KEY, watchHistory) },
            { stage:"spotify", action:() => themeSongsApi()?.restoreAnimeCleanupSnapshot?.(undo.external?.spotify) },
            { stage:"cross-media", action:() => window.CrossMediaTracker?.restoreAnimeDeletionSnapshot?.(undo.external?.crossMedia) },
            { stage:"storage", action:() => localStorage.setItem(STORAGE_KEY, JSON.stringify(animeList)) },
            { stage:"render", action:() => { renderList(); renderEvents(); refreshV11(); } }
        ];
        const errors = [];
        attempts.forEach(({ stage, action }) => {
            try { action(); }
            catch (error) { errors.push({ stage, error }); }
        });
        if (errors.length) {
            const rollbackError = errors[0].error;
            rollbackError.rollbackStage = errors[0].stage;
            rollbackError.rollbackErrors = errors;
            throw rollbackError;
        }
    }

    function bootstrapAnimeStorage() {
        if (window.__ANIME_STARTUP_STORAGE__?.persisted === false) return;
        // The main startup migration has already persisted its data. Supply only
        // missing display defaults here, preserving every original tracking field.
        animeList = animeList.map(item => ({ ...V.migrateAnime(item), ...item }));
        try {
            if (localStorage.getItem("anime_tracker_schema_version") !== "11") localStorage.setItem("anime_tracker_schema_version", "11");
        } catch (error) { window.warnAnimeStartupStorage?.("v11-schema", error); }
    }
    bootstrapAnimeStorage();

    const originalSaveAndRender = saveAndRender;
    function requestAnimeAutoSync() {
        clearTimeout(autoSyncTimer);
        autoSyncTimer = null;
        if (waitForManualSyncAfterLogin || window.__ANIME_STARTUP_STORAGE__?.recoveryPending || localStorage.getItem("anime_tracker_auto_sync_v11") !== "1") return;
        autoSyncTimer = setTimeout(() => {
            autoSyncTimer = null;
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending || localStorage.getItem("anime_tracker_auto_sync_v11") !== "1") return;
            void handleSync("sync", {automatic:true});
        }, 1500);
    }
    window.requestAnimeAutoSync = requestAnimeAutoSync;
    if (window.__ANIME_STARTUP_STORAGE__?.persisted === true
        && Number(window.__ANIME_EXISTING_MEDIA_MIGRATION__?.categoryChanged) > 0) {
        requestAnimeAutoSync({ persistedOnly:true });
    }

    saveAndRender = function (options = {}) {
        originalSaveAndRender(options);
        refreshV11();
        requestAnimeAutoSync({ persistedOnly:true });
    };
    updateProgress = function (id, delta) {
        if (window.withAnimeDurableStorageWrite) {
            return Promise.resolve().then(() => window.withAnimeDurableStorageWrite(commit => updateProgressLocked(id, delta, commit)))
                .catch(error => {
                    window.warnAnimeStartupStorage?.("watch-progress", error);
                    return false;
                });
        }
        return window.runAnimeStorageWrite(() => updateProgressLocked(id, delta), { hydrate:false });
    };
    function updateProgressLocked(id, delta, durableCommit = null) {
        const guideProgress = delta === 1 ? window.animeStarterGuide?.action("anime","progress",id) : null;
        let result, storedList, previous, isReview, wasCompleted;
        let pending;
        const startup = window.__ANIME_STARTUP_STORAGE__;
        const startupDeferred = startup?.persisted === false;
        const uniqueActiveIndex = list => {
            const matches = list.map((item, index) => ({ item, index })).filter(({ item }) => item
                && String(item.id) === String(id) && !item.deletedAt && item.category !== "_deleted");
            return matches.length === 1 ? matches[0].index : -1;
        };
        const memoryIndex = uniqueActiveIndex(animeList);
        if (memoryIndex < 0) { showToast("找不到要更新的動畫，請重新整理後再試"); return false; }
        const handleFailure = error => {
            if (startup?.recoveryPending) {
                startup.persisted = false;
                if (storedList) startup.originalList = JSON.parse(JSON.stringify(storedList));
                if (typeof installAnimeStartupRecoveryGuard === "function") installAnimeStartupRecoveryGuard();
                window.warnAnimeStartupStorage?.("watch-progress-recovery", error);
            } else {
                if (V.isStorageQuotaError(error)) window.warnAnimeStartupStorage?.("watch-progress", error);
                console.warn("觀看進度尚未儲存", error);
            }
            showToast("觀看進度尚未變更：本機資料暫時無法安全儲存。原始資料與觀看歷史仍保留。", 7000);
            return false;
        };
        try {
            window.assertAnimeStartupWritable?.();
            storedList = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
            const storedHistory = JSON.parse(localStorage.getItem(V.HISTORY_KEY) || "[]");
            if (!Array.isArray(storedList) || storedList.some(item => !item || typeof item !== "object" || Array.isArray(item))
                || !Array.isArray(storedHistory) || storedHistory.some(record => !record || typeof record !== "object" || Array.isArray(record))) throw Error("本機資料無法安全讀取");
            const storedIndex = uniqueActiveIndex(storedList);
            if (storedIndex < 0) throw Error("作品的狀態已變更");
            const stored = storedList[storedIndex], memory = animeList[memoryIndex];
            if (V.getAnimeAniListIdentity(stored) !== V.getAnimeAniListIdentity(memory)
                || stored.category !== memory.category
                || (!V.getAnimeAniListIdentity(stored) && stored.title !== memory.title)) throw Error("作品的狀態已變更");
            previous = stored;
            isReview = stored.category === "review";
            wasCompleted = stored.category === "completed";
            const persistChanges = (writes, originalList) => {
                if (durableCommit) { pending = durableCommit(writes, originalList); return; }
                if (typeof commitAnimeStartupChanges !== "function") throw Error("安全儲存尚未就緒");
                try { commitAnimeStartupChanges(writes, originalList); }
                finally { if (startupDeferred && startup) startup.persisted = false; }
            };
            const commit = isReview ? V.commitAnimeReviewProgress : V.commitAnimeProgress;
            result = commit(localStorage, storedList, storedHistory, id, delta, new Date().toISOString(), persistChanges);
        } catch (error) { return handleFailure(error); }
        const publish = () => {
            if (!result.found) { showToast("找不到要更新的動畫，請重新整理後再試"); return false; }
            if (!result.changed) { showToast(result.reason === "at-total" ? "已達總集數，觀看進度不再增加" : "觀看進度沒有變更"); return false; }
            const next = animeList.slice();
            next[memoryIndex] = { ...next[memoryIndex], ...result.anime };
            animeList = next;
            watchHistory = result.history;
            refreshAnimeDetailProgress(result.anime, previous);
            if (startupDeferred && startup) {
                startup.persisted = false;
                startup.originalList = JSON.parse(JSON.stringify(result.list));
            }
            renderList();
            refreshV11();
            const guideCompleted = guideProgress?.();
            requestAnimeAutoSync({ persistedOnly:true });
            if (!guideCompleted && state.currentPage === "anime" && !V.isAnimeCurrentlyWatching(previous) && V.isAnimeCurrentlyWatching(result.anime)) {
                showToast("已記錄進度，作品已移到「正在看」。", undefined, { pageOnly:true });
            }
            if (!isReview && !wasCompleted && result.anime.category === "completed") {
                if (pending) setTimeout(() => checkAndAddSequel(result.anime, false), 0);
                else void checkAndAddSequel(result.anime, false);
            }
            return true;
        };
        return pending ? pending.then(publish, handleFailure) : publish();
    }
    deleteAnime = function (id, externalIdentity = null) {
        return window.runAnimeStorageWrite(() => deleteAnimeLocked(id, externalIdentity));
    };
    function deleteAnimeLocked(id, externalIdentity) {
        traceDeleteStep("STEP 1 findAnimeRecordIndex");
        const recordIndex = V.findAnimeRecordIndex(animeList, id, externalIdentity);
        const item = recordIndex >= 0 ? animeList[recordIndex] : null;
        if (!item || item.deletedAt) return;
        if (!confirm(`確定刪除「${item.title}」？可使用「復原上一步」恢復。`)) return;
        traceDeleteStep("STEP 2 confirm accepted");
        const targetIdentity = String(externalIdentity || V.getAnimeAniListIdentity(item));
        const now = new Date().toISOString(), originalList = animeList;
        let undo;
        try {
            const external = {
                spotify:themeSongsApi()?.snapshotAnimeCleanup?.(item) || null,
                crossMedia:window.CrossMediaTracker?.snapshotAnimeDeletion?.(item.id) || null
            };
            undo = V.createCompactDeleteUndo(item, targetIdentity, currentDeleteAuxiliaryState(), external, now);
            traceDeleteStep("STEP 3 auxiliaryUndoSnapshot built");
        } catch (error) {
            showToast("無法建立刪除復原點，因此未刪除。");
            return;
        }
        const result = V.runAnimeDeleteTransaction({
            list:animeList,
            id,
            identity:targetIdentity,
            now,
            undo,
            undoKey:UNDO_KEY,
            storage:localStorage,
            trace:step => { if (step !== "STEP 1 findAnimeRecordIndex") traceDeleteStep(step); },
            cleanup:(deleted, compactUndo, nextList) => {
                animeList = nextList;
                const cleaned = cleanupAnimeAuxiliaryReferences(deleted, deleted.deletedAt, watchHistory);
                watchHistory = cleaned.watchHistory;
                return cleaned;
            },
            persist:() => saveAndRender(),
            rollback:() => rollbackCompactDelete(originalList, undo)
        });
        if (!result.ok) {
            if (result.stage === "undo" && result.quotaExceeded) return showToast("儲存空間不足，無法建立刪除復原點，因此未刪除。");
            if (result.recoveryRequired) return showToast("刪除未完整完成，復原資料已保留。請不要繼續修改資料，先重新整理並復原上一步。");
            if (result.quotaExceeded) return showToast("儲存空間不足，刪除交易已取消，原資料已恢復。");
            if (result.stage === "lookup" || result.stage === "mark") return showToast("找不到可刪除的有效作品，請重新整理後再試");
            return showToast("刪除失敗，原資料已恢復。請重新整理後再試。");
        }
        animeList = result.list;
        traceDeleteStep("STEP 9 success toast");
        showToast("🗑️ 已刪除，可在批次工具列復原上一步");
    }

    const originalBuildAnimeItem = buildAnimeItem;
    buildAnimeItem = function (anime) {
        let html = originalBuildAnimeItem(anime);
        const mediaBadges=window.CrossMediaTracker?.mediaBadgesForAnime?.(anime)||'<span class="v11-badge" aria-label="動畫">🎬 動畫</span>';
        html=html.replace('<div class="anime-meta">',`<div class="cross-media-card-badges">${mediaBadges}</div><div class="anime-meta">`);
        const selectable = (state.currentPage || "anime") === "anime" && !V.isAnimeCurrentlyWatching(anime) && state.batchEligibleIds?.has(String(anime.id));
        const checked = selectable && state.selected.has(String(anime.id)) ? "checked" : "";
        return html.replace('<div class="anime-item">', `<div class="anime-item ${checked ? "v11-selected" : ""}" data-anime-id="${escapeHtml(anime.id)}"><input class="v11-batch-check" type="checkbox" aria-label="選取 ${escapeHtml(anime.title)}" data-select-anime="${escapeHtml(anime.id)}" ${state.batchMode && selectable ? "" : "hidden disabled"} ${checked}>`);
    };
    const originalRenderList = renderList;
    renderList = function () {
        const seriesView = V.projectAnimeSeries(animeList);
        const mainVisible = getVisibleMainAnime(animeList, seriesView);
        pruneMainSelection(mainVisible);
        originalRenderList(seriesView, mainVisible);
        const mainCount = getMainAnimeListEntries(seriesView).length;
        const summary = document.getElementById("anime-list-summary"); if (summary) summary.textContent = `顯示 ${mainVisible.length}／${mainCount} 部`;
        renderFilterChips();
        window.CrossMediaTracker?.renderSearchResults?.(animeListQuery);
        renderCurrentlyWatching(seriesView);
    };

    function getVisibleMainAnime(list = animeList, seriesView = V.projectAnimeSeries(list)) {
        const hasFilters = Object.keys(state.filters).length > 0;
        const activity = state.filters.hasEvents === true ? visibleEventCatalog() : [];
        const hasEvent = item => activity.some(event =>
            matchingAnime(event).some(match => String(match.id) === String(item.id)));
        return getMainAnimeListEntries(seriesView, animeListQuery, item =>
            !hasFilters || V.matchesAnimeFilters({ ...V.migrateAnime(item), category:getMainAnimeDisplayCategory(item) }, state.filters, hasEvent));
    }

    function pruneMainSelection(visible = getVisibleMainAnime()) {
        const counts = new Map();
        animeList.filter(item => !item.deletedAt && item.category !== "_deleted").forEach(item => {
            const id = String(item.id); counts.set(id, (counts.get(id) || 0) + 1);
        });
        const eligible = (state.currentPage || "anime") === "anime"
            ? new Set(visible.filter(item => item.id != null && counts.get(String(item.id)) === 1).map(item => String(item.id)))
            : new Set();
        state.batchEligibleIds = eligible;
        for (const id of state.selected) if (!eligible.has(id)) state.selected.delete(id);
        return eligible;
    }

    function selectVisibleMainAnime() {
        state.selected = new Set(pruneMainSelection());
        renderList();
    }

    function animeCategoryLabel(category) {
        return ({ watching:"正在連載", backlog:"補番中", waiting:"等待開播", review:"複習中", completed:"已追完" })[category] || "其他分類";
    }

    function animeCategoryOptions(selected) {
        const categories = ["watching", "backlog", "waiting", "review", "completed"];
        if (selected && !categories.includes(selected)) categories.push(selected);
        return categories.map(category => `<option value="${escapeHtml(category)}"${selected === category ? " selected" : ""}>${escapeHtml(animeCategoryLabel(category))}</option>`).join("");
    }

    function currentlyWatchingPage() {
        return '<section class="section v11-page v11-currently-page" data-v11-page-group="currently-watching" hidden><div class="section-title">▶️ 正在看</div><p class="tiny-note">依實際正常觀看進度顯示；動畫的播出分類維持原狀，複習進度另行計算。</p><div class="v11-toolbar"><button type="button" data-v11-recover-covers>恢復舊封面</button></div><div id="v11-currently-summary" class="tiny-note" role="status"></div><div id="v11-currently-list"></div><div id="v11-continue-reading"></div></section>';
    }

    function renderCurrentlyWatching(seriesView = V.projectAnimeSeries(animeList)) {
        const box = document.getElementById("v11-currently-list");
        if (!box) return;
        const allSeries = new Map();
        for (const item of seriesView) {
            if (item.deletedAt || item.category === "_deleted") continue;
            const key = V.getAnimeSeriesKey(item);
            if (!allSeries.has(key)) allSeries.set(key, []);
            allSeries.get(key).push(item);
        }
        const list = seriesView.filter(V.isAnimeCurrentlyWatching).sort((a, b) =>
            (Date.parse(b.lastWatchedAt) || 0) - (Date.parse(a.lastWatchedAt) || 0)
            || String(a.title || "").localeCompare(String(b.title || ""), "zh-Hant"));
        const displayedSeries = new Map();
        for (const item of list) {
            const key = V.getAnimeSeriesKey(item);
            if (!displayedSeries.has(key)) displayedSeries.set(key, []);
            displayedSeries.get(key).push(item);
        }
        const closedGroups = new Set(Array.from(box.querySelectorAll?.("details.series-group:not([open])") || [],
            detail => detail.dataset.groupkey));
        const summary = document.getElementById("v11-currently-summary");
        if (summary) summary.textContent = `${list.length} 部正在看`;
        const renderCard = item => {
            const id = escapeHtml(String(item.id));
            const progress = V.getNormalAnimeProgress(item);
            const total = progress.total === null ? "未知" : progress.total;
            const minus = `<button type="button" data-progress-action="decrement" data-anime-id="${id}" aria-label="${escapeHtml(item.title)} 減少 1 集">➖ 減少 1 集</button>`;
            let card = buildAnimeItem(item);
            if (card.includes('data-progress-action="increment"')) card = card.replace(/(<button\b[^>]*data-progress-action="increment")/u, match => minus + match);
            else card = card.replace('<div class="btn-group">', () => `<div class="btn-group">${minus}<button type="button" data-progress-action="increment" data-anime-id="${id}">➕ 看了 1 集</button>`);
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) card = card.replace(/(<button\b[^>]*data-progress-action="(?:increment|decrement)"[^>]*)(>)/gu, "$1 disabled$2");
            const cover = renderAnimePoster(item);
            return `<article class="v11-currently-card"><button type="button" class="v11-currently-cover" data-open-detail="${id}" aria-label="開啟 ${escapeHtml(item.title)} 詳細資料">${cover}</button><div class="v11-currently-body"><div class="v11-currently-progress">觀看進度：${progress.current} / ${escapeHtml(total)} 集 <span class="v11-badge">${escapeHtml(animeCategoryLabel(item.category))}</span></div>${card}</div></article>`;
        };
        box.innerHTML = [...displayedSeries].map(([key, members]) => {
            const all = allSeries.get(key).sort(V.compareAnimeSeriesRelease);
            if (all.length === 1) return renderCard(members[0]);
            const title = getAnimeSeriesHeading(all);
            const id = escapeHtml(animeSeriesFragment(key));
            const mainCounts = new Map();
            for (const item of all) {
                if (V.isAnimeCurrentlyWatching(item) || animeCategoryLabel(item.category) === "其他分類") continue;
                mainCounts.set(item.category, (mainCounts.get(item.category) || 0) + 1);
            }
            const mainLinks = [...mainCounts].map(([category, count]) =>
                buildAnimeSeriesLink(key, count, category, animeCategoryLabel(category))).join(" ｜ ");
            const cards = members.sort(V.compareAnimeSeriesRelease).map(renderCard).join("");
            if (members.length === 1) {
                return `<div id="${id}" data-groupkey="${escapeHtml(key)}"><p class="tiny-note">系列：${escapeHtml(title)}${mainLinks ? " ｜ " + mainLinks : ""}</p>${cards}</div>`;
            }
            return `<details class="series-group" id="${id}" data-groupkey="${escapeHtml(key)}"${closedGroups.has(key) ? "" : " open"}><summary class="series-summary">📦 ${escapeHtml(title)} <small>（${members.length} 部正在看）</small></summary><div class="series-content">${mainLinks ? `<p class="tiny-note">${mainLinks}</p>` : ""}${cards}</div></details>`;
        }).join("") || '<div class="empty">目前沒有正在看的動畫。</div>';
        window.CrossMediaTracker?.appendContinueReading?.(document.getElementById("v11-continue-reading"));
    }

    function addShell() {
        const container = document.querySelector(".container");
        const nav = document.createElement("nav"); nav.className = "v11-nav"; nav.setAttribute("aria-label", "主導覽");
        const tabs = ids => ids.map(id => `<button type="button" data-v11-page="${id}">${navigationPages.get(id)}</button>`).join("");
        nav.innerHTML = `<div class="app-nav-primary">${tabs(["anime","currently-watching","manga","novels","events","data"])}</div>
            <details class="app-nav-secondary"><summary>更多頁面</summary><div>${tabs(["reminders","planner","stats","sync"])}<button type="button" data-open-starter-guide>新手指導</button></div></details>
            <button type="button" class="library-entry" data-v11-page="library">我的書房<span class="lib-unread-badge" aria-hidden="true" hidden></span></button>`;
        container.insertBefore(nav, container.firstElementChild.nextSibling);
        const categoryJump = document.getElementById("anime-category-jump");
        if (categoryJump) categoryJump.dataset.v11PageGroup = "anime";
        [...container.children].forEach(element => {
            if (!element.classList.contains("section")) return;
            element.dataset.v11Original = "1";
            element.classList.add("v11-page");
            element.dataset.v11PageGroup ||= element.id === "events-section" ? "events" : "anime";
        });
        document.querySelector(".bottom-nav")?.setAttribute("hidden", "");
        const pages = document.createElement("div");
        pages.innerHTML = currentlyWatchingPage() + reminderPage() + calendarPage() + statsPage() + dataPage() + syncPage() +
            '<section class="section v11-page library-studio" data-v11-page-group="library" id="library-studio" hidden><p role="status">正在整理書房…</p></section>';
        container.append(...pages.children);
        const animeSettings = document.getElementById("settings-section");
        if (animeSettings) document.getElementById("v11-install").after(animeSettings);
        nav.insertAdjacentHTML("afterend", starterGuidePanel());
        starterGuideElement = document.getElementById("starter-guide-panel");
        document.body.insertAdjacentHTML("beforeend", detailModal() + importModal() + starterGuide() + '<div id="v11-offline" class="v11-offline" role="status">目前離線</div>');
        nav.addEventListener("click", event => {
            const button = event.target.closest("[data-v11-page]");
            if (!button) return;
            navigatePage(button.dataset.v11Page, button.dataset.v11Page === "sync" ? "v11-sync-controls" : null);
            const more = nav.querySelector(".app-nav-secondary[open]");
            if (more) {
                more.open = false;
                if (more.contains(button)) more.querySelector("summary")?.focus({ preventScroll:true });
            }
        });
        document.addEventListener("click", delegatedClick);
        document.addEventListener("change", delegatedChange);
        document.addEventListener("input", event => {
            const guide = starterSession;
            if (!guide || !["search","results"].includes(guide.step) || !event.target.matches(starterTargets[guide.kind].input)) return;
            guide.request = null;
            setGuideStep(guide,"search");
        });
        document.addEventListener("toggle", event => {
            if (starterSession && event.target.matches(starterTargets[starterSession.kind].section + ", .series-group")) queueStarterGuide();
        },true);
        document.addEventListener("error", handleAnimePosterError, true);
        document.addEventListener("keydown", event => {
            if (event.key === "Escape") closeV11Modals();
            if (event.key === "Tab") keepDetailFocus(event);
        });
        wireStaticControls();
        enableDebouncedSearch();
        initPageNavigation();
    }

    function reminderPage() {
        return `<section class="section v11-page" data-v11-page-group="reminders" hidden>
            <h2 class="section-title workspace-section-title">提醒中心</h2>
            <div id="v11-reminders"></div>
            <details class="collection-tools">
                <summary class="collection-tools-title">瀏覽器通知</summary>
                <div class="collection-tools-body">
                    <p>關閉網站後，瀏覽器可能不會發送通知。</p>
                    <button id="v11-notifications" type="button">開啟瀏覽器通知</button>
                </div>
            </details>
        </section>`;
    }
    function calendarPage() { return '<section class="section v11-page" data-v11-page-group="planner" hidden><div class="section-title">📅 行事曆</div><div class="v11-calendar-head"><button data-cal-nav="-1">上一月</button><button data-cal-today>回到今天</button><button data-cal-nav="1">下一月</button><select id="v11-calendar-view"><option value="month">月視圖</option><option value="week">週視圖</option></select><select id="v11-calendar-filter" multiple aria-label="行事曆類型"><option value="manga-chapter" selected>📚 漫畫下一話</option><option value="episode" selected>📺 動漫下一集</option><option value="event-start" selected>🎪 活動開始</option><option value="event-end" selected>🏁 活動結束</option><option value="movie" selected>🎬 電影上映</option><option value="season" selected>🌱 新一季</option></select></div><h3 id="v11-calendar-title"></h3><div id="v11-calendar" class="v11-month"></div><div id="v11-day-items"></div></section>'; }
    function statsPage() { return '<section class="section v11-page v11-stats-page" data-v11-page-group="stats" hidden><div class="section-title">📊 觀看統計</div><button type="button" data-library-year>到書房看年度回顧 ↗</button><div class="tiny-note">觀看統計自 v11.0 啟用後開始記錄</div><div class="v11-toolbar"><button type="button" data-stat-action="reset">重設觀看統計</button><button type="button" data-stat-action="restore">復原上一次統計重設</button></div><div id="v11-stats"></div></section>'; }
    const LAST_BACKUP_EXPORT_KEY = "anime_tracker_last_export_v1";
    function dataPage() {
        return `<section class="section v11-page" data-v11-page-group="data" hidden>
            <h2 class="section-title workspace-section-title">資料管理</h2>
            <div class="data-status-list">
                <div><span>儲存位置</span><span>這台裝置的瀏覽器</span></div>
                <button type="button" class="data-sync-row" data-v11-go-to="sync" aria-label="前往雲端同步" aria-describedby="v11-data-sync-status">
                    <span>雲端同步<span aria-hidden="true">›</span></span><span id="v11-data-sync-status"></span>
                </button>
                <div><span>主收藏最近匯出</span><span id="v11-last-export" role="status"></span></div>
                <button type="button" class="data-sync-row" data-library-backup aria-label="前往書房備份" aria-describedby="v11-data-library-status">
                    <span>書房備份<span aria-hidden="true">›</span></span><span id="v11-data-library-status">僅存於這台裝置</span>
                </button>
            </div>
            <p class="tiny-note">主收藏包含動畫、漫畫、輕小說和進度。藏書、支出與書籤可另開同步。使用書房時，請另外備份想看清單、探索和好友。</p>
            <div class="data-backup-actions">
                <button id="v11-export" type="button">匯出主收藏 JSON</button>
                <button id="v11-import" type="button">匯入主收藏 JSON</button>
                <input id="v11-import-file" type="file" accept="application/json,.json" hidden>
            </div>
            <p id="v11-import-error" class="main-import-error" role="alert" hidden></p>
            <div id="v11-restores"></div>
            <details id="v11-backup-tools" class="collection-tools">
                <summary class="collection-tools-title">進階備份工具</summary>
                <div class="collection-tools-body">
                    <button id="v11-undo-import" type="button">復原上一次匯入</button>
                    <label>驗證 JSON 備份（只讀取檔案）<input id="v11-backup-verify" type="file" accept=".json,application/json"></label>
                    <p id="v11-backup-report" role="status"></p>
                </div>
            </details>
            <details id="v11-storage-tools" class="collection-tools">
                <summary class="collection-tools-title">儲存診斷</summary>
                <div id="v11-storage-diagnostics" class="collection-tools-body" role="status"></div>
            </details>
        </section>`;
    }
    function renderDataStatus() {
        const backup = document.getElementById("v11-last-export");
        const sync = document.getElementById("v11-data-sync-status");
        if (backup) {
            let lastExport;
            try { lastExport = Date.parse(localStorage.getItem(LAST_BACKUP_EXPORT_KEY)); } catch { /* The backup remains usable. */ }
            backup.textContent = Number.isFinite(lastExport) ? new Date(lastExport).toLocaleString("zh-TW") : "尚未記錄";
        }
        if (sync) sync.textContent = hasSyncEndpoint() || window.animeSyncConfigUnavailable ? syncNotice() : "尚未設定";
    }
    function syncPage() {
        const options = [...navigationPages].map(([id, label]) => `<option value="${id}">${label}</option>`).join("");
        return `<section class="section v11-page" data-v11-page-group="sync" hidden>
            <h2 class="section-title workspace-section-title">設定／同步</h2>
            <section id="v11-sync-controls" aria-labelledby="v11-sync-title">
                <h3 id="v11-sync-title">雲端同步<span id="v11-sync-account" hidden></span></h3>
                <p class="tiny-note" id="v11-sync-scope" hidden>僅同步主收藏　<button type="button" data-library-settings>書房同步 ›</button></p>
                <div id="v11-sync-status" role="status" aria-atomic="true">正在檢查同步設定…</div>
                <p id="book-sync-login" class="tiny-note" hidden>書房沿用主站帳號。登入後可開啟藏書、購書支出和書籤同步。</p>
                <div id="v11-sync-signed" hidden>
                    <button data-sync="sync" aria-describedby="v11-sync-status v11-sync-scope" type="button">立即同步</button>
                    <div class="sync-preferences">
                        <label><input id="v11-auto-sync" type="checkbox"> 自動同步</label>
                        <button data-sync="logout" class="sync-quiet" type="button">登出</button>
                    </div>
                </div>
                <div id="v11-sync-signin" hidden>
                    <label for="v11-sync-email">主站帳號信箱</label>
                    <input id="v11-sync-email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="Email">
                    <div id="v11-sync-code-step" hidden>
                        <label for="v11-sync-code">信箱驗證碼</label>
                        <input id="v11-sync-code" type="text" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="go" autocapitalize="none" spellcheck="false" placeholder="輸入信中的數字" aria-describedby="v11-sync-code-guide">
                        <button data-sync="code" type="button">驗證並登入</button>
                    </div>
                    <button data-sync="login" type="button">寄送登入信</button>
                    <button data-sync="enter-code" class="sync-quiet" type="button" aria-controls="v11-sync-code-step">已有驗證碼</button>
                    <p id="v11-sync-code-guide" class="tiny-note">在這裡輸入信中的驗證碼，或用同一個瀏覽器開啟登入連結。</p>
                </div>
                <button data-sync="verify" class="sync-quiet" type="button" hidden>重新核對登入</button>
                <button type="button" data-sync-reload class="sync-quiet" hidden>重新載入同步工具</button>
                <button type="button" id="book-sync-back" data-v11-go-to="library" class="sync-quiet" hidden>回到我的書房</button>
                <section id="book-sync-controls" aria-labelledby="book-sync-title" hidden>
                    <h3 id="book-sync-title">書房同步</h3>
                    <p class="tiny-note">同步藏書、購書支出、缺冊目標及書籤，包含筆記與連結。提醒、探索和好友只存於本機。</p>
                    <p id="book-sync-status" role="status" aria-atomic="true">讀取書房中…</p>
                    <button type="button" data-book-sync="now" aria-describedby="book-sync-status" hidden>開啟書房同步</button>
                    <button type="button" data-book-sync="pause" class="sync-quiet" hidden>暫停書房同步</button>
                    <div class="book-sync-links">
                        <button type="button" data-sync-main class="sync-quiet">主收藏同步</button>
                        <button type="button" data-v11-go-to="library" class="sync-quiet">回到我的書房</button>
                    </div>
                </section>
            </section>
            <dialog id="book-sync-conflict" aria-labelledby="book-sync-choice" aria-describedby="book-sync-label">
                <form method="dialog">
                    <h2 id="book-sync-choice"></h2>
                    <p id="book-sync-label"></p>
                    <button value="local">保留此裝置<span></span></button>
                    <button value="remote">保留雲端<span></span></button>
                    <button value="cancel" autofocus>取消同步</button>
                </form>
            </dialog>
            <details id="v11-sync-diagnostics" class="collection-tools" hidden>
                <summary class="collection-tools-title">同步診斷</summary>
                <p id="v11-sync-error"></p>
            </details>
            <label>開啟時顯示<select id="v11-start-page"><option value="last">上次使用的頁面</option>${options}</select></label>
            <button id="v11-install" type="button" hidden>安裝 App</button>
        </section>`;
    }
    function starterGuide() {
        return `<dialog id="starter-guide" class="starter-guide" aria-labelledby="starter-guide-title">
            <header class="v11-modal-head">
                <h2 id="starter-guide-title">新手指導</h2>
                <form method="dialog"><button type="submit" autofocus>關閉</button></form>
            </header>
            <p>選一種作品，跟著畫面完成搜尋、收藏和第一次進度紀錄。</p>
            <div class="starter-guide-actions">
                <button type="button" data-guide-search="anime">搜尋動畫</button>
                <button type="button" data-guide-search="manga">搜尋漫畫</button>
            </div>
        </dialog>`;
    }
    function starterGuidePanel() {
        return `<section id="starter-guide-panel" class="starter-guide-panel" aria-label="操作指引" hidden>
            <div data-guide-status role="status" aria-atomic="true"></div>
            <div class="starter-guide-actions">
                <button type="button" data-guide-view hidden>前往剛加入的作品</button>
                <button type="button" data-guide-end>跳過指導</button>
            </div>
        </section>`;
    }

    const starterTargets = {
        anime:{ section:"#add-section", form:".app-search-row", input:"#search-input", results:"#single-anime-search-result",
            choices:"[data-add-single-anime-search-result]:not(:disabled)", progress:"[data-progress-action=increment][data-anime-id]", id:"animeId", unit:"集" },
        manga:{ section:"#manga-catalog", form:"#manga-catalog-form", input:"#manga-catalog-form input", results:"#manga-catalog-results",
            choices:"[data-catalog-manga][data-guide-addable], [data-restore-catalog-manga]", progress:"[data-manga-progress=\"1\"][data-media-id]", id:"mediaId", unit:"話" }
    };
    let starterSession = null;
    let starterGuideElement = null;
    let starterDialogOpener = null;
    let starterFrame = null;
    let starterHighlight = null;

    function setGuideStep(guide, step) {
        guide.step = step;
        queueStarterGuide();
    }

    function guideAction(kind, step, id) {
        const guide = starterSession;
        if (!guide || guide.kind !== kind || state.currentPage !== kind) return;
        const current = () => starterSession === guide;
        if (step === "search" && ["search","results"].includes(guide.step)) {
            const request = {};
            guide.request = request;
            setGuideStep(guide,"search");
            return () => {
                if (current() && guide.request === request && guide.step === "search"
                    && document.querySelector(starterTargets[kind].results)?.querySelector(starterTargets[kind].choices)) {
                    setGuideStep(guide,"results");
                }
            };
        }
        const canGuideSave = () => guide.step === "results" || (step === "manual-save" && guide.step === "search");
        if (["save","manual-save"].includes(step) && canGuideSave()) {
            const request = guide.request;
            return (savedId, workId) => {
                if (!current() || !canGuideSave() || guide.request !== request || savedId == null) return;
                guide.mediaId = String(savedId);
                guide.workId = workId;
                setGuideStep(guide,"progress");
                return true;
            };
        }
        if (step === "progress" && guide.step === "progress" && String(id) === guide.mediaId) {
            return () => {
                if (!current() || guide.step !== "progress") return;
                setGuideStep(guide,"done");
                return true;
            };
        }
    }

    function queueStarterGuide() {
        if (!starterSession || starterFrame !== null) return;
        starterFrame = requestAnimationFrame(() => {
            starterFrame = null;
            renderStarterGuide();
        });
    }
    window.animeStarterGuide = {
        action:guideAction,
        refresh:queueStarterGuide,
        pageChanged(page) { if (starterSession && starterSession.kind !== page) endStarterGuide(); },
    };

    function showStarterGuideHighlight(target) {
        if (starterHighlight === target) return;
        starterHighlight?.removeAttribute("data-starter-highlight");
        starterHighlight = target;
        target?.setAttribute("data-starter-highlight","");
    }

    function guideProgressButton(guide, scope = document, includeDisabled = false) {
        const { progress,id } = starterTargets[guide.kind];
        return [...scope.querySelectorAll(progress)].find(button => button.dataset[id] === guide.mediaId
            && (includeDisabled || !button.disabled) && !button.closest("[hidden]"));
    }

    function renderStarterGuide() {
        const guide = starterSession;
        if (!guide || state.currentPage !== guide.kind) return;
        const selectors = starterTargets[guide.kind];
        const section = document.querySelector(selectors.section);
        const panel = starterGuideElement;
        if (!section || !panel) return;
        const progress = guide.step === "progress" && guideProgressButton(guide);
        const detail = document.getElementById("v11-detail-modal");
        const doneInDetail = guide.step === "done" && detail?.hidden === false && guideProgressButton(guide,detail,true);
        const rect = progress?.getBoundingClientRect?.();
        if (guide.step === "progress" && guide.revealed === undefined) {
            guide.revealed = Boolean(rect?.height && rect.bottom >= 0 && rect.top <= window.innerHeight);
        }
        let anchor = section;
        let highlight = null;
        let before = false;
        if (doneInDetail) {
            anchor = detail.querySelector(".v11-modal-head");
        } else if (guide.step === "search" && section.open) {
            anchor = document.querySelector(selectors.form);
            highlight = anchor;
        } else if (guide.step === "results" && section.open) {
            anchor = document.querySelector(selectors.results);
            highlight = anchor;
            before = true;
        } else if (guide.revealed && rect?.height > 0) {
            anchor = progress;
            highlight = progress;
            before = true;
        }
        if (before ? panel.nextElementSibling !== anchor : panel.previousElementSibling !== anchor) {
            if (before) anchor.before(panel);
            else anchor.after(panel);
        }
        showStarterGuideHighlight(highlight);
        const prompt = {
            search:["第 1 步 · 搜尋作品", "在搜尋欄輸入作品名稱，再按下搜尋。"],
            results:["第 2 步 · 加入收藏", "在搜尋結果挑一部作品，按下加入收藏。"],
            progress:["第 3 步 · 記錄進度", guide.kind === "anime"
                ? "看完一集後，按作品的「看了 1 集」或「增加 1 集」。" : "讀完一話後，按這部作品的「+1 話」。"],
            done:["完成指導", "進度已記錄。下次可以繼續在作品卡片更新。"],
        }[guide.step];
        const status = panel.querySelector("[data-guide-status]");
        const changedStep = panel.dataset.guideStep !== guide.step;
        if (changedStep) {
            const title = document.createElement("strong");
            title.textContent = prompt[0];
            const copy = document.createElement("p");
            copy.textContent = prompt[1];
            status.replaceChildren(title,copy);
        }
        panel.dataset.guideStep = guide.step;
        panel.querySelector("[data-guide-view]").hidden = guide.step !== "progress" || Boolean(highlight);
        const exit = panel.querySelector("[data-guide-end]");
        exit.textContent = guide.step === "done" ? "結束指導" : "跳過指導";
        panel.hidden = false;
        if (doneInDetail && changedStep) {
            detail.querySelector(".v11-modal-panel").scrollTop = 0;
            exit.focus({ preventScroll:true });
        }
    }

    function endStarterGuide(returnFocus = false) {
        if (!starterSession) return;
        const { opener } = starterSession;
        starterSession = null;
        showStarterGuideHighlight(null);
        const panel = starterGuideElement;
        const detailClose = panel.closest("#v11-detail-modal:not([hidden])")?.querySelector("[data-close-modal]");
        panel.hidden = true;
        if (returnFocus) {
            const focus = detailClose || (opener?.getClientRects().length && !opener.closest("[hidden]") ? opener
                : document.querySelector(".app-nav-secondary summary"));
            focus?.focus({ preventScroll:true });
        }
    }

    function revealProgressTarget(guide) {
        let button = guideProgressButton(guide);
        for (let group = button?.closest("details:not([open])"); group; group = group.parentElement?.closest("details:not([open])")) group.open = true;
        if (!button?.getClientRects().length) {
            if (guide.kind === "anime") openAnimeDetail(guide.mediaId);
            else window.CrossMediaTracker?.openWorkDetail(guide.workId,guide.mediaId);
            button = guideProgressButton(guide,document.getElementById("v11-detail-modal"));
        }
        if (!button?.getClientRects().length) return;
        if (guide === starterSession) {
            guide.revealed = true;
            renderStarterGuide();
        }
        button.focus({ preventScroll:true });
        button.scrollIntoView({ block:"center" });
    }
    function detailModal() { return '<div id="v11-detail-modal" class="v11-modal" hidden><div class="v11-modal-panel" role="dialog" aria-modal="true" aria-labelledby="v11-detail-title"><div class="v11-modal-head"><h2 id="v11-detail-title">動漫詳細資料</h2><button data-close-modal aria-label="關閉詳細資料">關閉</button></div><div id="v11-detail-body"></div></div></div>'; }
    function importModal() { return '<div id="v11-import-modal" class="v11-modal" hidden><div class="v11-modal-panel" role="dialog" aria-modal="true"><div class="v11-modal-head"><h2>匯入預覽</h2><button data-close-modal>關閉</button></div><div id="v11-import-preview"></div><div class="v11-toolbar"><button data-import-mode="merge">合併</button><button data-import-mode="replace" class="btn-del">完全覆蓋</button></div></div></div>'; }

    const mainTitle = document.title;
    const appRoot = new URL("./",document.baseURI);
    const libraryPath = new URL("library/",appRoot).pathname;
    const isLibraryURL = () => location.pathname === libraryPath || location.pathname === libraryPath + "index.html"
        || location.pathname === libraryPath.slice(0,-1) || new URL(location.href).searchParams.get("view") === "library";
    function updateLibraryFrame() {
        const library = state.currentPage === "library";
        document.title = library ? "我的書房｜Anime Tracker" : mainTitle;
        // Keep the main navigation usable even if the storage vault failed.
        document.body.classList.toggle("library-mode",library && window.LibraryStudio?.ready === true);
    }
    window.addEventListener("anime:library-ready",updateLibraryFrame);

    function showPage(page) {
        if (page !== (state.currentPage || "anime")) {
            state.selected.clear();
            if (document.getElementById("toast-box")?.dataset?.pageOnly !== undefined) closeToast();
            // A slow file from the previous page must not open a preview here.
            if (state.mainImport) resetMainImport();
        }
        state.currentPage = page;
        globalThis.animeStarterGuide?.pageChanged(page);
        document.querySelectorAll("[data-v11-page-group]").forEach(element => element.hidden = element.dataset.v11PageGroup !== page);
        document.querySelectorAll("[data-v11-page]").forEach(button => {
            const active = button.dataset.v11Page === page;
            button.classList.toggle("active", active);
            if (active) button.setAttribute("aria-current", "page");
            else button.removeAttribute("aria-current");
        });
        updateLibraryFrame();
        window.LibraryStudio?.visibility(page === "library");
        if (page === "anime") renderList();
        if (page === "manga") window.CrossMediaTracker?.renderMangaPage();
        if (page === "novels") window.CrossMediaTracker?.renderNovelPage();
        if (page === "events" && hasLoadedEventSnapshot) {
            if (renderedEventDay !== todayDateKey()) refreshEventDay();
            else if (renderedEventAnimeList !== animeList) renderEvents();
        }
        if (page === "currently-watching") renderCurrentlyWatching(); if (page === "reminders") renderReminders(); if (page === "planner") renderCalendar(); if (page === "stats") renderStats(); if (page === "data") { renderDataStatus(); void renderRestorePoints(); void renderStorageDiagnostics(); } if (page === "sync") {
            renderSyncStatus();
            if (syncUIReady && !syncAccount && !syncStatus) void showSyncLoginStatus();
        }
    }

    function saveNavigation(patch) {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return false;
        try {
            const previous = parse(NAVIGATION_KEY, {});
            const updated = { ...previous, ...patch };
            if (patch.scroll) updated.scroll = { ...previous.scroll, ...patch.scroll };
            save(NAVIGATION_KEY, updated);
            return true;
        } catch { return false; }
    }

    function launchPage() {
        if (startPage !== "last") return startPage;
        const last = parse(NAVIGATION_KEY, {}).lastPage;
        return navigationPages.has(last) ? last : "anime";
    }

    function rememberPagePosition() {
        clearTimeout(navigationScrollTimer);
        if (navigationScrollFrame !== null || stopWaitingForScrollRoom || !state.currentPage
            || document.getElementById("v11-detail-modal")?.hidden === false) return;
        const page = state.currentPage;
        const top = Math.max(0, Math.round(window.scrollY));
        const start = pageContentTop(page);
        const position = { top, offset:start !== null && top >= start ? top - start : null };
        const previous = navigationPositions.get(page);
        if ((previous?.top || 0) === top && (previous?.offset ?? null) === position.offset) return;
        navigationPositions.set(page, position);
        saveNavigation({ scroll:{ [page]:position } });
    }

    function pageContentTop(page) {
        const content = document.querySelector(`[data-v11-page-group="${page}"]:not([hidden])`);
        return content?.getClientRects().length ? Math.round(window.scrollY + content.getBoundingClientRect().top) : null;
    }

    function navigationFragment(value = location.hash) {
        let id;
        try { id = decodeURIComponent(value.replace(/^#/, "")); } catch { return null; }
        if (!id) return null;
        if (id === "sync") id = "v11-sync-controls";
        if (id === "library") return {page:"library",id:null};
        const group = document.getElementById(id)?.closest("[data-v11-page-group]");
        if (group && navigationPages.has(group.dataset.v11PageGroup)) return { id, page:group.dataset.v11PageGroup };
        if (id.startsWith("watch-series-")) return { id, page:"currently-watching" };
        if (id.startsWith("anime-series-")) return { id, page:"anime" };
        return null;
    }

    function writeNavigationHistory(method, page, detail = null, fragment = undefined) {
        const url = new URL(location.href);
        if (fragment !== undefined) url.hash = fragment ? encodeURIComponent(fragment) : "";
        if (page === "library") {
            url.pathname = libraryPath;
            url.search = "";
            url.hash = "";
        } else if (isLibraryURL()) {
            url.pathname = appRoot.pathname;
            url.searchParams.delete("view");
        }
        try {
            const entry = { ...history.state, [NAVIGATION_HISTORY_KEY]:{ page, detail } };
            // A new visit starts at the directory. Back/Forward keep the view on the original entry.
            if (method === "pushState" && page === "library" && state.currentPage !== "library") delete entry.libraryView;
            history[method](entry, "", url);
        } catch { /* Browsers can temporarily reject History API writes. */ }
    }

    function restorePagePosition(page, id) {
        stopWaitingForScrollRoom?.();
        if (navigationScrollFrame !== null) cancelAnimationFrame(navigationScrollFrame);
        navigationScrollFrame = requestAnimationFrame(() => {
            navigationScrollFrame = null;
            const anchor = id && document.getElementById(id === "book-sync-controls" ? "v11-sync-controls" : id);
            if (anchor?.getClientRects?.().length) {
                if (anchor.tagName === "DETAILS") anchor.open = true;
                const navHeight = document.querySelector(".v11-nav")?.offsetHeight || 0;
                window.scrollTo({ top:window.scrollY + anchor.getBoundingClientRect().top - navHeight - 8, behavior:"instant" });
                return;
            }
            const position = navigationPositions.get(page);
            const scrollSavedPosition = () => {
                const start = pageContentTop(page);
                const top = start !== null && position?.offset != null ? start + position.offset : position?.top || 0;
                window.scrollTo({ top, behavior:"instant" });
                return window.scrollY >= top - 1;
            };
            if (scrollSavedPosition() || typeof ResizeObserver !== "function") return;
            // Activities and restore points can arrive after the first render and extend the page.
            const observer = new ResizeObserver(() => { if (scrollSavedPosition()) stopWaitingForScrollRoom?.(); });
            const timer = setTimeout(() => stopWaitingForScrollRoom?.(), 2000);
            stopWaitingForScrollRoom = () => {
                observer.disconnect();
                clearTimeout(timer);
                stopWaitingForScrollRoom = null;
            };
            observer.observe(document.querySelector(".container"));
        });
    }

    function displayNavigationPage(page, fragment) {
        pendingBookPage?.observer.disconnect();
        pendingBookPage = null;
        const apply = () => {
            rememberPagePosition();
            if (page !== "sync" || fragment !== "book-sync-controls") document.getElementById("book-sync-conflict")?.close("cancel");
            state.navigationFragment = fragment || null;
            showPage(page);
            saveNavigation({ lastPage:page });
            restorePagePosition(page, fragment);
        };
        if (page !== "manga" && page !== "novels") return apply();
        const selector = `[data-v11-page-group="${page}"]`;
        if (document.querySelector(selector)) return apply();
        const container = document.querySelector(".container");
        // The book pages are inserted after animeUiReady, including on a cold launch.
        const observer = new MutationObserver(() => {
            if (!container.querySelector(selector)) return;
            observer.disconnect();
            pendingBookPage = null;
            apply();
        });
        pendingBookPage = { page, observer };
        observer.observe(container, { childList:true });
    }

    function navigatePage(page, fragment = null) {
        // While a book view is loading, tapping the still-visible page cancels that request.
        const destination = pendingBookPage?.page ?? state.currentPage;
        if (!navigationPages.has(page) || (destination === page && !fragment)) return;
        const nextHash = fragment || (navigationFragment() ? "" : undefined);
        if (!pendingBookPage && fragment && state.currentPage === page && navigationFragment()?.id === fragment) {
            restorePagePosition(page, fragment);
            return;
        }
        writeNavigationHistory("pushState", page, null, nextHash);
        displayNavigationPage(page, fragment);
    }

    function restoreNavigationFromHistory() {
        const fragment = navigationFragment();
        const entry = history.state?.[NAVIGATION_HISTORY_KEY];
        const page = fragment?.page || (isLibraryURL() ? "library" : navigationPages.has(entry?.page) ? entry.page : launchPage());
        const changed = Boolean(pendingBookPage) || state.currentPage !== page || state.navigationFragment !== (fragment?.id || null);
        const detail = entry?.page === page && entry.detail;
        if (!changed && detail && !document.getElementById("v11-detail-modal").hidden
            && document.getElementById("v11-detail-form")?.dataset.id === detail.id) return;
        closeV11Modals({ fromHistory:true });
        if (changed) displayNavigationPage(page, fragment?.id);
        if (detail?.kind === "work") window.CrossMediaTracker?.openWorkDetail?.(detail.workId,detail.mediaId,true,detail.mediaType);
        else if (detail) openAnimeDetail(detail.id, detail.expandThemes, true);
    }

    function initPageNavigation() {
        if ("scrollRestoration" in history) history.scrollRestoration = "manual";
        const control = document.getElementById("v11-start-page");
        control.value = startPage;
        control.disabled = Boolean(window.__ANIME_STARTUP_STORAGE__?.recoveryPending);
        control.addEventListener("change", () => {
            const page = control.value;
            if ((page === "last" || navigationPages.has(page)) && saveNavigation({ startPage:page })) startPage = page;
            else control.value = startPage;
        });
        window.addEventListener("popstate", restoreNavigationFromHistory);
        window.addEventListener("hashchange", restoreNavigationFromHistory);
        for (const type of ["pointerdown", "wheel", "keydown"]) {
            window.addEventListener(type, () => stopWaitingForScrollRoom?.(), { passive:true });
        }
        window.addEventListener("scroll", () => {
            clearTimeout(navigationScrollTimer);
            navigationScrollTimer = setTimeout(rememberPagePosition, 160);
        }, { passive:true });
        window.addEventListener("pagehide", rememberPagePosition);
        document.addEventListener("visibilitychange", () => { if (document.hidden) rememberPagePosition(); });
        const fragment = navigationFragment();
        const returningPage = performance.getEntriesByType("navigation")[0]?.type === "back_forward"
            ? history.state?.[NAVIGATION_HISTORY_KEY]?.page : null;
        const page = syncLoginCallback ? "sync" : fragment?.page ||
            (isLibraryURL() ? "library" : navigationPages.has(returningPage) ? returningPage : launchPage());
        writeNavigationHistory("replaceState", page);
        if (page === "manga") {
            showPage("anime");
            state.currentPage = null; // This temporary view must not overwrite the saved Anime position.
        }
        displayNavigationPage(page, syncLoginCallback ? "v11-sync-controls" : fragment?.id);
    }

    function insertAnimeTools() {
        const toolbar = document.querySelector("#collection-tools .collection-tools-body"); if (!toolbar) return;
        toolbar.insertAdjacentHTML("beforeend", '<details class="v11-filter-panel"><summary>進階篩選</summary><div class="v11-filter-grid"><label>狀態<select data-filter="status"><option value="">全部</option>'+animeCategoryOptions()+'</select></label><label>平台<input data-filter="platform" placeholder="平台"></label><label>標籤<input data-filter="tags" placeholder="標籤"></label><label>年份<input data-filter="year" type="number" min="1900" max="2200"></label><label>季度<select data-filter="season"><option value="">全部</option><option>WINTER</option><option>SPRING</option><option>SUMMER</option><option>FALL</option></select></label><label><input data-filter="unfinished" type="checkbox"> 尚未看完</label><label><input data-filter="stale" type="checkbox"> 30 天未觀看</label><label><input data-filter="hasEvents" type="checkbox"> 有活動</label><label><input data-filter="hasNextSeason" type="checkbox"> 有下一季</label><label><input data-filter="reminder" type="checkbox"> 有提醒</label><label><input data-filter="rated" type="checkbox"> 有評分</label></div><div id="v11-filter-chips"></div><button data-clear-filters>全部清除</button></details><div class="v11-toolbar"><button data-batch-toggle>批次選取模式</button><button data-select-visible>選取目前結果</button><button data-select-all>全選目前主頁結果</button><button data-select-none>取消全選</button><select id="v11-batch-action"><option value="status">修改狀態</option><option value="platform">修改平台</option><option value="add-tag">新增標籤</option><option value="remove-tag">移除標籤</option><option value="reminder">啟用／停用提醒</option><option value="complete">移到已看完</option><option value="delete">刪除</option></select><select id="v11-batch-category" aria-label="批次分類">'+animeCategoryOptions("watching")+'</select><input id="v11-batch-value" placeholder="操作值" hidden><button data-run-batch>套用批次操作</button><button data-undo>復原上一步</button></div><div class="tiny-note">選取及批次操作僅限「我的動漫」目前顯示結果，切換篩選或頁面會取消隱藏作品的選取。</div>');
        refreshFilterControls();
        toolbar.insertAdjacentHTML("beforeend", '<div class="v11-toolbar"><button type="button" data-v11-recover-covers>恢復舊封面</button><button type="button" data-v11-recover-series>更新系列資料</button></div>');
    }

    function enableDebouncedSearch() {
        const input = document.getElementById("anime-list-search");
        if (!input) return;
        const replacement = input.cloneNode(true);
        input.replaceWith(replacement);
        let timer = null;
        replacement.addEventListener("input", event => {
            clearTimeout(timer);
            timer = setTimeout(() => { animeListQuery = event.target.value; renderList(); }, 180);
        });
    }

    function delegatedClick(event) {
        const guideOpener = event.target.closest("[data-open-starter-guide]");
        if (guideOpener) {
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) {
                return showToast("目前無法開始指導。請到「資料管理」檢查收藏與備份。");
            }
            const guide = document.getElementById("starter-guide");
            // Tap does not give buttons focus on Safari. Restore the actual opener on close.
            starterDialogOpener = guideOpener;
            guideOpener.focus({ preventScroll:true });
            guide.showModal();
            return;
        }
        const guideSearch = event.target.closest("[data-guide-search]");
        if (guideSearch) {
            const page = guideSearch.dataset.guideSearch;
            const selectors = starterTargets[page];
            const section = document.querySelector(selectors.section);
            const dialog = guideSearch.closest("dialog");
            const opener = starterDialogOpener;
            dialog.close();
            document.querySelector(".app-nav-secondary").open = false;
            closeToast();
            if (!section) return navigatePage(page);
            starterSession = { kind:page, step:"search", opener };
            starterDialogOpener = null;
            navigatePage(page,section.id);
            section.open = true;
            renderStarterGuide();
            document.querySelector(selectors.input)?.focus({ preventScroll:true });
            return;
        }
        if (event.target.closest("[data-guide-view]") && starterSession?.step === "progress") return revealProgressTarget(starterSession);
        const added = event.target.closest("[data-view-added-anime]");
        if (added) {
            const mediaId = added.dataset.viewAddedAnime;
            if (animeList.filter(item => String(item.id) === mediaId && !item.deletedAt && item.category !== "_deleted").length !== 1) {
                renderSingleAnimeSearchCandidate();
                return showToast("清單已有變動，請重新確認作品。");
            }
            return revealProgressTarget({ kind:"anime", mediaId });
        }
        if (event.target.closest("[data-guide-end]")) return endStarterGuide(true);
        if (event.target.closest("[data-library-settings]")) return navigatePage("sync","book-sync-controls");
        if (event.target.closest("[data-sync-main]")) return navigatePage("sync","v11-sync-controls");
        const bookAction = event.target.closest("[data-book-sync]");
        if (bookAction) return void syncBooks(bookAction.dataset.bookSync);
        const destination = event.target.closest("[data-v11-go-to]");
        if (destination) return navigatePage(destination.dataset.v11GoTo, destination.dataset.v11GoTo === "sync" ? "v11-sync-controls" : null);
        if (event.target.closest("[data-sync-reload]")) return location.reload();
        if (event.target.closest("[data-anime-first-import]")) return document.getElementById("v11-import-file").click();
        if (event.target.closest("[data-clear-collection-view]")) {
            document.getElementById("anime-list-search").value = "";
            animeListQuery = "";
            document.querySelector("[data-clear-filters]").click();
            return;
        }
        const seriesLink = event.target.closest("[data-v11-series-link]");
        if (seriesLink) {
            event.preventDefault();
            const page = seriesLink.dataset.v11SeriesLink;
            const fragment = animeSeriesFragment(seriesLink.dataset.seriesKey, seriesLink.dataset.seriesCategory);
            navigatePage(page, fragment);
            if (!document.getElementById(fragment)) showToast("目前的搜尋或篩選沒有顯示這些作品。");
            return;
        }
        const recoverCovers = event.target.closest("[data-v11-recover-covers]");
        if (recoverCovers) return restoreSavedAnimeCovers(recoverCovers);
        const recoverSeries = event.target.closest("[data-v11-recover-series]");
        if (recoverSeries) return refreshSavedAnimeSeries(recoverSeries);
        const statisticsButton = event.target.closest("[data-stat-action]");
        if (statisticsButton) return statisticsButton.dataset.statAction === "reset" ? resetWatchStatistics() : restoreLastWatchStatisticsReset();
        const progressButton = event.target.closest("[data-progress-action]");
        if (progressButton) { event.preventDefault(); event.stopPropagation(); return updateProgress(progressButton.dataset.animeId, progressButton.dataset.progressAction === "increment" ? 1 : -1); }
        const reviewButton = event.target.closest("[data-open-anime-review]");
        if (reviewButton) { event.preventDefault(); event.stopPropagation(); return editAnimeReview(reviewButton.dataset.openAnimeReview); }
        const themesButton = event.target.closest("[data-open-themes]");
        if (themesButton) { event.preventDefault(); event.stopPropagation(); return openAnimeDetail(themesButton.dataset.openThemes, true); }
        const detailButton = event.target.closest("[data-open-detail]");
        if (detailButton) { event.preventDefault(); event.stopPropagation(); return openAnimeDetail(detailButton.dataset.openDetail, false); }
        if (event.target.id === "anime-list-clear") { const input=document.getElementById("anime-list-search"); if(input)input.value=""; animeListQuery=""; renderList(); }
        const close = event.target.closest("[data-close-modal]"); if (close) return closeV11Modals();
        const card = event.target.closest(".anime-item[data-anime-id]"); if (card && !event.target.closest("button,input,a,select,textarea,.anime-card-more")) return openAnimeDetail(card.dataset.animeId);
        if (event.target.matches("[data-batch-toggle]")) { state.batchMode = !state.batchMode; if (!state.batchMode) state.selected.clear(); renderList(); }
        if (event.target.matches("[data-select-visible]")) selectVisibleMainAnime();
        if (event.target.matches("[data-select-all]")) selectVisibleMainAnime();
        if (event.target.matches("[data-select-none]")) state.selected.clear(), renderList();
        if (event.target.matches("[data-run-batch]")) runBatch();
        if (event.target.matches("[data-undo]")) undoLast();
        if (event.target.matches("[data-clear-filters]")) { state.filters = {}; persistViewFilters(); document.querySelectorAll("[data-filter]").forEach(x => x.type === "checkbox" ? x.checked = false : x.value = ""); renderList(); }
        const chip = event.target.closest("[data-remove-filter]"); if (chip) { delete state.filters[chip.dataset.removeFilter]; persistViewFilters(); renderList(); }
        const nav = event.target.closest("[data-cal-nav]"); if (nav) moveCalendar(Number(nav.dataset.calNav));
        if (event.target.closest("[data-cal-today]")) { state.calendarDate = new Date(); state.calendarSelectedDay = ""; renderCalendar(); }
        const day = event.target.closest("[data-calendar-day]"); if (day) renderDayItems(day.dataset.calendarDay);
        const restore = event.target.closest("[data-restore-id]"); if (restore) restorePoint(restore.dataset.restoreId);
        const portable = event.target.closest("[data-restore-archive-id], [data-export-restore-archive]");
        if (portable) void exportRestorePointArchive(portable.dataset.restoreArchiveId);
        const archived = event.target.closest("[data-archive-download]"); if (archived) void downloadStorageArchive(archived.dataset.archiveDownload);
        const sync = event.target.closest("[data-sync]");
        if (sync) {
            if (document.getElementById("v11-sync-status").getBoundingClientRect().top < document.querySelector(".v11-nav").getBoundingClientRect().bottom) {
                restorePagePosition("sync","v11-sync-controls");
            }
            handleSync(sync.dataset.sync);
        }
    }
    async function restoreSavedAnimeCovers(button) {
        if (button.disabled || typeof window.recoverAnimeCovers !== "function") return;
        const buttons = document.querySelectorAll("[data-v11-recover-covers]");
        for (const control of buttons) {
            control.disabled = true;
            control.textContent = "正在恢復封面…";
        }
        try {
            await window.recoverAnimeCovers(true);
        } catch (error) {
            console.warn("恢復封面失敗", error);
            showToast("恢復封面失敗，請確認連線後再試。");
        } finally {
            for (const control of buttons) {
                control.disabled = false;
                control.textContent = "恢復舊封面";
            }
        }
    }
    async function refreshSavedAnimeSeries(button) {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = "正在更新系列資料…";
        try { await window.recoverAnimeSeriesMetadata?.(true); }
        finally {
            button.disabled = false;
            button.textContent = "更新系列資料";
        }
    }
    function delegatedChange(event) {
        if (event.target.matches("[data-select-anime]")) { const id = String(event.target.dataset.selectAnime), allowed = pruneMainSelection(); event.target.checked = Boolean(event.target.checked && allowed.has(id)); event.target.checked ? state.selected.add(id) : state.selected.delete(id); event.target.closest(".anime-item")?.classList.toggle("v11-selected", event.target.checked); }
        if (event.target.matches("[data-filter]")) { const key = event.target.dataset.filter, raw = event.target.type === "checkbox" ? event.target.checked : event.target.value.trim(); if (!raw) delete state.filters[key]; else state.filters[key] = ["status","platform","tags"].includes(key) ? [raw] : raw; persistViewFilters(); renderList(); }
        if (event.target.id === "v11-calendar-view") { state.calendarView = event.target.value; renderCalendar(); }
        if (event.target.id === "v11-calendar-filter") { state.calendarTypes = new Set([...event.target.selectedOptions].map(x => x.value)); renderCalendar(); }
        if (event.target.id === "v11-batch-action") {
            const category = event.target.value === "status";
            document.getElementById("v11-batch-category").hidden = !category;
            document.getElementById("v11-batch-value").hidden = category;
        }
    }

    function persistViewFilters() {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return false;
        try { save(FILTER_KEY, state.filters); return true; }
        catch (error) { window.warnAnimeStartupStorage?.("view-filters", error); return false; }
    }

    function refreshFilterControls() {
        document.querySelectorAll("[data-filter]").forEach(input => {
            const value = state.filters[input.dataset.filter];
            if (input.type === "checkbox") input.checked = Boolean(value);
            else input.value = Array.isArray(value) ? value[0] || "" : value || "";
        });
    }

    function renderFilterChips() { const box = document.getElementById("v11-filter-chips"); if (!box) return; box.innerHTML = Object.entries(state.filters).map(([key,value]) => `<span class="v11-chip">${escapeHtml(key)}：${escapeHtml(Array.isArray(value)?value.join("、"):value===true?"是":value)}<button data-remove-filter="${escapeHtml(key)}" aria-label="清除 ${escapeHtml(key)}">×</button></span>`).join(""); }
    function batchStorageFields() {
        return [["eventOverrides", EVENT_OVERRIDES_KEY, {}], ["eventAnimeOverrides", EVENT_ANIME_OVERRIDES_KEY, {}],
            ["watchHistory", V.HISTORY_KEY, []], ["works", V.WORKS_KEY, []], ["mangaReadHistory", V.MANGA_HISTORY_KEY, []],
            ["themeCache", "anime_theme_lookup_cache_v1", {}], ["themeUndo", "anime_theme_last_undo_v1", null]];
    }
    function batchMutationTimestamp(records) {
        return new Date(Math.max(Date.now(), ...records.map(item => (Date.parse(item.updatedAt) || 0) + 1))).toISOString();
    }
    function readBatchStoredState() {
        const read = (key, fallback) => {
            const value = JSON.parse(localStorage.getItem(key) ?? JSON.stringify(fallback));
            if (fallback === null ? value !== null && (!value || typeof value !== "object" || Array.isArray(value))
                : Array.isArray(fallback) ? !Array.isArray(value) || value.some(item => !item || typeof item !== "object" || Array.isArray(item))
                    : !value || typeof value !== "object" || Array.isArray(value)) throw Error("本機資料無法安全讀取");
            return value;
        };
        const list = read(STORAGE_KEY, []);
        if (localStorage.getItem(STORAGE_KEY) === null) throw Error("找不到已儲存的作品清單");
        const auxiliary = Object.fromEntries(batchStorageFields().map(([name, key, fallback]) => [name, read(key, fallback)]));
        if (auxiliary.works.some(work => !Array.isArray(work.mediaEntries) || work.mediaEntries.some(entry => !entry || typeof entry !== "object" || Array.isArray(entry)))) throw Error("跨媒體資料無法安全讀取");
        return { list, auxiliary };
    }
    function commitBatchState(next, undo, originalList) {
        const startup = window.__ANIME_STARTUP_STORAGE__, deferred = startup?.persisted === false;
        if (typeof commitAnimeStartupChanges !== "function") throw Error("安全儲存尚未就緒");
        const writes = [{ key:UNDO_KEY, value:JSON.stringify(undo) }, { key:STORAGE_KEY, value:JSON.stringify(next.list) },
            ...batchStorageFields().map(([name, key]) => ({ key, value:JSON.stringify(next.auxiliary[name]) }))];
        try { commitAnimeStartupChanges(writes, originalList); }
        finally { if (deferred && startup) startup.persisted = false; }
        if (deferred && startup) startup.originalList = JSON.parse(JSON.stringify(next.list));
    }
    function publishBatchState(next, targetIds, deletedIds = []) {
        const targets = new Set(targetIds.map(String));
        animeList = next.list.map(raw => {
            const memory = animeList.find(item => String(item.id) === String(raw.id) && V.getAnimeAniListIdentity(item) === V.getAnimeAniListIdentity(raw));
            const display = { ...(memory && !targets.has(String(raw.id)) ? memory : V.migrateAnime(raw)), ...raw };
            if (!Array.isArray(display.aliases) || !Array.isArray(display.tags)) {
                const defaults = V.migrateAnime(raw);
                display.aliases = defaults.aliases; display.tags = defaults.tags;
            }
            return display;
        });
        eventOverrides = next.auxiliary.eventOverrides;
        eventAnimeOverrides = next.auxiliary.eventAnimeOverrides;
        watchHistory = next.auxiliary.watchHistory;
        // These APIs hydrate already committed data; they never write or migrate storage again.
        window.CrossMediaTracker?.applyPersistedSnapshot?.(next.auxiliary.works, next.auxiliary.mangaReadHistory);
        themeSongsApi()?.applyPersistedSnapshot?.(next.auxiliary.themeCache, deletedIds);
        state.selected.clear(); renderList(); renderEvents(); refreshV11();
        window.requestAnimeAutoSync?.({ persistedOnly:true });
    }
    function reportBatchStorageFailure(error, originalList) {
        const startup = window.__ANIME_STARTUP_STORAGE__;
        if (startup?.recoveryPending) {
            startup.persisted = false;
            if (originalList) startup.originalList = JSON.parse(JSON.stringify(originalList));
            if (typeof installAnimeStartupRecoveryGuard === "function") installAnimeStartupRecoveryGuard();
            window.warnAnimeStartupStorage?.("batch-recovery", error);
        } else console.warn("批次操作尚未儲存", error);
        showToast("批次操作尚未完成：本機資料暫時無法安全儲存。原始資料與復原點仍保留。", 7000);
    }
    function runBatch() {
        return window.runAnimeStorageWrite(runBatchLocked);
    }
    function runBatchLocked() {
        pruneMainSelection();
        if (!state.selected.size) return showToast("請先選取動漫");
        const ids = [...state.selected], selected = new Set(ids);
        const action = document.getElementById("v11-batch-action").value;
        const valueText = action === "status" ? document.getElementById("v11-batch-category").value : document.getElementById("v11-batch-value").value.trim();
        if (action === "delete") { const names = animeList.filter(x => selected.has(String(x.id))).map(x => x.title); if (!confirm(`將刪除 ${names.length} 部：\n${names.slice(0,10).join("、")}\n確定繼續？`)) return; }
        const eligible = pruneMainSelection();
        if (ids.some(id => !eligible.has(id))) return showToast("目前顯示結果已變更，請重新選取後再操作");
        const value = action === "reminder" ? /^(1|true|啟用|是)$/i.test(valueText) : valueText;
        let stored, next;
        try {
            window.assertAnimeStartupWritable?.();
            stored = readBatchStoredState();
            const storedVisible = new Set(getVisibleMainAnime(stored.list).map(item => String(item.id)));
            const records = ids.map(id => {
                const matches = stored.list.filter(item => String(item.id) === id && !item.deletedAt && item.category !== "_deleted");
                const memory = animeList.find(item => String(item.id) === id && !item.deletedAt && item.category !== "_deleted");
                if (matches.length !== 1 || !storedVisible.has(id) || !memory
                    || V.getAnimeAniListIdentity(matches[0]) !== V.getAnimeAniListIdentity(memory)
                    || (!V.getAnimeAniListIdentity(memory) && matches[0].title !== memory.title)) throw Error("選取作品的狀態已變更");
                return matches[0];
            });
            const now = batchMutationTimestamp(records);
            const undo = { type:"batch-scoped", at:now, action, records, auxiliary:[], themeCache:[], works:[] };
            next = { list:stored.list, auxiliary:stored.auxiliary };
            if (action === "delete") {
                for (const item of records) {
                    next.list = V.markAnimeDeletedById(next.list, item.id, now, V.getAnimeAniListIdentity(item)).list;
                    undo.auxiliary.push(V.captureAnimeAuxiliaryState(stored.auxiliary, item.id));
                    const cacheKeys = themeSongsApi()?.themeCacheKeysForAnime?.(item, next.auxiliary.themeCache) || [`source:${item.id}`];
                    cacheKeys.filter(key => Object.prototype.hasOwnProperty.call(next.auxiliary.themeCache, key)).forEach(key => undo.themeCache.push([key, next.auxiliary.themeCache[key]]));
                    next.auxiliary = V.cleanupAnimeAuxiliaryState(next.auxiliary, item.id);
                    cacheKeys.forEach(key => delete next.auxiliary.themeCache[key]);
                }
                next.auxiliary.works = next.auxiliary.works.map(work => {
                    const entries = work.mediaEntries.map(entry => {
                        if (entry.mediaType !== "anime" || !selected.has(String(entry.id))) return entry;
                        undo.works.push({ workId:work.workId, mediaId:entry.id, sourceId:entry.sourceId, before:entry });
                        return { ...entry, deletedAt:now, updatedAt:batchMutationTimestamp([entry, { updatedAt:now }]) };
                    });
                    return entries.some((entry, index) => entry !== work.mediaEntries[index]) ? { ...work, mediaEntries:entries, updatedAt:batchMutationTimestamp([work, { updatedAt:now }]) } : work;
                });
            } else {
                const fields = { status:["category", "status", "categorySource", "categoryManuallyEdited"], platform:["platform", "customPlatform"],
                    "add-tag":["tags"], "remove-tag":["tags"], reminder:["reminderEnabled"], complete:["category", "categorySource", "categoryManuallyEdited", "currentEpisode", "watched"] }[action];
                if (!fields) throw Error("不支援的批次操作");
                const updates = V.applyBatch(records, ids, action, value, now);
                const byId = new Map(updates.map((item, index) => [String(item.id), { ...records[index], updatedAt:now,
                    ...Object.fromEntries(fields.map(field => [field, item[field]])) }]));
                next.list = stored.list.map(item => records.includes(item) ? byId.get(String(item.id)) : item);
            }
            undo.afterRecords = next.list.filter(item => selected.has(String(item.id)) && records.some(record => String(record.id) === String(item.id) && V.getAnimeAniListIdentity(record) === V.getAnimeAniListIdentity(item)));
            commitBatchState(next, undo, stored.list);
        } catch (error) { reportBatchStorageFailure(error, stored?.list); return false; }
        publishBatchState(next, ids, action === "delete" ? ids : []);
        showToast("批次操作完成，可復原上一步");
        return true;
    }
    function undoScopedBatch(undo) {
        let stored, next;
        try {
            window.assertAnimeStartupWritable?.();
            stored = readBatchStoredState();
            const now = batchMutationTimestamp(stored.list.filter(item => undo.records.some(record => String(record.id) === String(item.id)))), replacements = new Map();
            for (const record of undo.records) {
                const matches = stored.list.map((item, index) => ({ item, index })).filter(({ item }) => String(item.id) === String(record.id)
                    && V.getAnimeAniListIdentity(item) === V.getAnimeAniListIdentity(record)
                    && (V.getAnimeAniListIdentity(record) || item.title === record.title));
                if (matches.length !== 1) throw Error("作品的身分已變更，無法安全復原");
                const expected = undo.afterRecords?.find(item => String(item.id) === String(record.id) && V.getAnimeAniListIdentity(item) === V.getAnimeAniListIdentity(record));
                if (!expected || JSON.stringify(matches[0].item) !== JSON.stringify(expected)) throw Error("作品已有後續變更，未覆蓋新的進度或筆記");
                replacements.set(matches[0].index, { ...record, updatedAt:now });
            }
            next = { list:stored.list.map((item, index) => replacements.get(index) || item), auxiliary:stored.auxiliary };
            for (const captured of undo.auxiliary || []) {
                const key = captured.themeCache?.key;
                next.auxiliary = V.restoreAnimeAuxiliaryState(next.auxiliary, { ...captured, watchHistory:[],
                    themeCache:key && Object.prototype.hasOwnProperty.call(next.auxiliary.themeCache, key)
                        ? { key, present:true, value:next.auxiliary.themeCache[key] } : captured.themeCache,
                    themeUndo:next.auxiliary.themeUndo !== null ? { touched:false } : captured.themeUndo });
            }
            const history = next.auxiliary.watchHistory.slice();
            const historyKey = record => record.id != null ? `id:${record.id}` : JSON.stringify([record.animeId, record.at || record.timestamp, record.delta, record.episode ?? record.reviewEpisode, record.type || "watch"]);
            const seenHistory = new Set(history.map(historyKey));
            (undo.auxiliary || []).flatMap(captured => captured.watchHistory || []).sort((a, b) => a.index - b.index).forEach(({ record, index }) => {
                if (seenHistory.has(historyKey(record))) return;
                history.splice(Math.min(Math.max(0, index), history.length), 0, record); seenHistory.add(historyKey(record));
            });
            next.auxiliary.watchHistory = history;
            for (const [key, value] of undo.themeCache || []) if (!(key in next.auxiliary.themeCache)) next.auxiliary.themeCache[key] = value;
            next.auxiliary.works = next.auxiliary.works.map(work => {
                const entries = work.mediaEntries.map(entry => {
                    const saved = (undo.works || []).find(item => String(item.workId) === String(work.workId) && String(item.mediaId) === String(entry.id) && String(item.sourceId ?? "") === String(entry.sourceId ?? ""));
                    if (!saved) return entry;
                    if (entry.deletedAt !== undo.at) throw Error("關聯作品的刪除狀態已有後續變更，未覆蓋新狀態");
                    const restored = { ...entry, updatedAt:batchMutationTimestamp([entry, { updatedAt:now }]) };
                    if (Object.prototype.hasOwnProperty.call(saved.before, "deletedAt")) restored.deletedAt = saved.before.deletedAt;
                    else delete restored.deletedAt;
                    return restored;
                });
                return entries.some((entry, index) => entry !== work.mediaEntries[index]) ? { ...work, mediaEntries:entries, updatedAt:batchMutationTimestamp([work, { updatedAt:now }]) } : work;
            });
            commitBatchState(next, null, stored.list);
        } catch (error) { reportBatchStorageFailure(error, stored?.list); return false; }
        publishBatchState(next, undo.records.map(item => String(item.id)));
        showToast("已復原上一步");
        return true;
    }
    function undoLast() {
        return window.runAnimeStorageWrite(undoLastLocked);
    }
    function undoLastLocked() {
        const undo = parse(UNDO_KEY, null);
        if (undo?.type === "batch-scoped" && Array.isArray(undo.records)) return undoScopedBatch(undo);
        if (undo?.type === "delete-compact" && undo?.record) {
            const restored = V.restoreDeleteUndoState(animeList, currentDeleteAuxiliaryState(), undo, new Date().toISOString());
            if (!restored.restored) return showToast("找不到可復原的刪除資料");
            try {
                animeList = restored.list;
                persistAnime();
                applyCompactAuxiliaryRestore(restored.state, undo);
                localStorage.removeItem(UNDO_KEY);
                renderList(); renderEvents(); refreshV11();
                return showToast("已復原上一步");
            } catch (error) {
                return showToast("復原失敗：本機儲存空間不足，復原點仍保留");
            }
        }
        if (!undo?.before) return showToast("目前沒有可復原操作");
        if (!Array.isArray(undo.after) || JSON.stringify(undo.after) !== localStorage.getItem(STORAGE_KEY)) {
            return showToast("舊版復原點無法確認目前清單狀態，已保留復原點與現有資料。");
        }
        animeList = V.migrateList(undo.before);
        if (undo.type === "delete" && undo.targetId != null) {
            animeList = V.restoreAnimeById(animeList, undo.targetId, undo.before, new Date().toISOString(), undo.targetIdentity).list;
        }
        restoreAuxiliaryUndo(undo);
        localStorage.removeItem(UNDO_KEY);
        persistAnime();
        if (Array.isArray(undo.auxiliary?.works)) window.CrossMediaTracker?.replaceData?.(undo.auxiliary.works, undo.auxiliary.mangaReadHistory || []);
        else window.CrossMediaTracker?.syncAnimeReferences?.();
        themeSongsApi()?.restoreCacheSnapshot?.(undo.auxiliary?.themeCache || {}, undo.auxiliary?.themeUndo || null);
        renderList(); renderEvents(); refreshV11(); showToast("已復原上一步");
    }

    function wireAnimeAniListIdentity(panel, localId, initialItem, form) {
        const input = panel.querySelector("input");
        const apply = panel.querySelector("[data-v11-anilist-apply]");
        const status = panel.querySelector("[role='status']");
        const modal = form.closest("#v11-detail-modal");
        const coverSnapshot = item => JSON.stringify([item.poster, item.coverImage, item.anilistCover]);
        const sameLocalId = item => item && String(item.id) === String(localId);
        const currentPanel = () => panel.isConnected && modal?.hidden === false;
        const storedRows = () => JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
        let inputRevision = 0;
        input.value = V.getAnimeCoverRecoveryId(initialItem);
        input.addEventListener("input", () => {
            inputRevision++;
            status.textContent = "";
        });
        input.addEventListener("keydown", event => {
            if (event.key === "Enter") { event.preventDefault(); apply.click(); }
        });
        apply.addEventListener("click", async () => {
            if (apply.disabled || !currentPanel()) return;
            const id = V.normalizeAniListMediaId(input.value);
            if (!id) { status.textContent = "請輸入 AniList 網址中的有效數字 ID。"; return; }
            const revision = inputRevision;
            const currentRequest = () => currentPanel() && inputRevision === revision
                && V.normalizeAniListMediaId(input.value) === id;
            apply.disabled = true;
            status.textContent = "正在從 AniList 取得作品資料…";
            try {
                const rows = storedRows();
                const matches = Array.isArray(rows) ? rows.filter(sameLocalId) : [];
                const item = matches[0];
                if (matches.length !== 1 || item.deletedAt || item.category === "_deleted"
                    || V.animeAniListIdentitySnapshot(item) !== V.animeAniListIdentitySnapshot(initialItem)) {
                    throw new Error("作品的身分或狀態已變更，請重新開啟詳細資料。");
                }
                const snapshot = V.animeAniListIdentitySnapshot(item);
                const originalCover = coverSnapshot(item);
                const media = await requestAniList(ID_QUERY, { id:Number(id) });
                if (!currentRequest()) return;
                if (media?.type !== "ANIME" || V.normalizeAniListMediaId(media.id) !== id) {
                    throw new Error("AniList 回傳的作品與輸入 ID 不符。");
                }
                const title = [media.title?.native, media.title?.english, media.title?.romaji]
                    .find(value => typeof value === "string" && value.trim());
                if (!title) throw new Error("AniList 回傳的作品缺少名稱。");
                if (revision === 0 && !V.getConfirmedAnimeAniListId(item) && !V.getAnimeCoverRecoveryTitle(item, media)) {
                    input.value = "";
                    status.textContent = "舊紀錄與 AniList 資料不一致，請輸入正確的 ID。";
                    return;
                }
                const cover = getAniListCover(media);
                const series = V.buildVerifiedAnimeSeriesMetadata(media, id);
                let applied = false;
                await window.withAnimeStorageWrite(() => {
                    if (!currentRequest()) return;
                    const latest = storedRows();
                    const original = Array.isArray(latest) ? latest.find(sameLocalId) : null;
                    const confirmedId = V.getConfirmedAnimeAniListId(original);
                    if (revision === 0 && original && !confirmedId && !V.getAnimeCoverRecoveryTitle(original, media)) {
                        throw new Error("舊紀錄的 AniList 資料已變更，請重新確認 ID。");
                    }
                    const sameLink = confirmedId === id && V.hasUniqueConfirmedAnimeAniListId(latest, original);
                    const result = V.confirmAnimeAniListIdentity(latest, localId, snapshot, id, undefined, { allowRelink:true });
                    if (!result.anime) {
                        throw new Error(result.reason === "identity-already-claimed"
                            ? "此 AniList ID 已由另一筆作品使用。"
                            : "作品的身分或狀態已變更，請重新開啟詳細資料。");
                    }
                    const sameCover = coverSnapshot(original) === originalCover;
                    const hasCover = V.getStoredAniListPosterUrls(original).length > 0;
                    const previousCoverId = confirmedId || (hasCover ? V.normalizeAniListMediaId(original.anilistCover.id) : "");
                    if (previousCoverId && previousCoverId !== id && (!sameCover || (!cover && hasCover))) {
                        throw new Error("這次無法替換目前的封面。");
                    }
                    const next = sameLink ? { ...original } : result.anime;
                    if (cover && sameCover && (sameLink || !V.getStoredAniListPosterUrls(next).length)) next.anilistCover = cover;
                    if (!sameLink && series) {
                        const malId = V.normalizeAniListMediaId(media.idMal);
                        if (malId) next.idMal = Number(malId);
                        else delete next.idMal;
                        if (next.externalIds && Object.hasOwn(next.externalIds, "malId")) {
                            const { malId:_previousMalId, ...otherExternalIds } = next.externalIds;
                            next.externalIds = otherExternalIds;
                        }
                        next.seriesMetadata = V.preserveAnimeSeriesDisplayMetadata(series, original.seriesMetadata);
                        next.relations = Array.isArray(media.relations?.edges) ? media.relations.edges : [];
                        next.anilistTitles = Object.fromEntries(["native", "romaji", "english"]
                            .filter(key => typeof media.title?.[key] === "string" && media.title[key].trim())
                            .map(key => [key, media.title[key]]));
                    }
                    const nextList = latest.map(row => row === original ? next : row);
                    const session = detailEditSessions.get(form);
                    const rebaseForm = session?.storedRecord && sameAnimeDetailData(original, session.storedRecord);
                    if (JSON.stringify(next) !== JSON.stringify(original)) {
                        commitAnimeStartupChanges([{ key:STORAGE_KEY, value:JSON.stringify(nextList) }], latest);
                        animeList = animeList.map(row => sameLocalId(row) ? { ...row, ...next } : row);
                        if (rebaseForm) {
                            session.storedRecord = JSON.stringify(next);
                            session.identity = V.getAnimeAniListIdentity(next);
                        }
                    }
                    initialItem = next;
                    applied = true;
                });
                if (!applied || !currentRequest()) return;
                status.textContent = "已套用《" + title + "》（ID " + id + "）。" + (cover ? "" : "AniList 暫無封面。");
                try {
                    renderList();
                    refreshV11();
                    window.refreshAnimeDetailPoster?.();
                    themeSongsApi()?.refreshAnime(initialItem);
                    requestAnimeAutoSync({ persistedOnly:true });
                } catch (error) { console.warn("AniList 資料已儲存，畫面暫時無法更新", error); }
            } catch (error) {
                if (currentRequest()) status.textContent = "尚未套用。" + (error.message || "資料暫時無法安全儲存。");
            } finally {
                apply.disabled = false;
            }
        });
    }

    function sameAnimeDetailData(record, snapshot) {
        const withoutCover = value => {
            const copy = { ...value };
            delete copy.anilistCover;
            delete copy.seriesMetadata;
            delete copy.seriesMembership;
            return JSON.stringify(copy);
        };
        return withoutCover(record) === withoutCover(JSON.parse(snapshot));
    }

    function showAnimeSeriesMembership(form, localId, snapshot) {
        if (!snapshot) return;
        let rows;
        try { ({ list:rows } = readMetadataSyncSnapshot()); }
        catch { return; }
        const item = JSON.parse(snapshot);
        const suggestions = new Set(V.getAnimeSeriesSuggestions(rows, localId).map(row => String(row.id)));
        const ordered = rows.filter(row => String(row.id) !== String(localId) && !row.deletedAt && row.category !== "_deleted")
            .sort((a, b) => Number(suggestions.has(String(b.id))) - Number(suggestions.has(String(a.id))) || V.compareAnimeSeriesRelease(a, b));
        const panel = document.createElement("details");
        panel.className = "v11-detail-section";
        panel.setAttribute("data-v11-series-membership", "");
        panel.innerHTML = '<summary>系列歸屬</summary><p class="tiny-note">可確認建議，或選擇收藏中的另一部作品加入其系列。這個操作只調整分組顯示。</p><label>系列選擇<select data-v11-series-target></select></label><button type="button" data-v11-series-save>儲存系列歸屬</button><p role="status"></p>';
        const select = panel.querySelector("select"), button = panel.querySelector("button");
        const status = panel.querySelector("[role='status']");
        const add = (label, value) => select.add(new Option(label, value));
        add("依資料自動分組", "automatic");
        add("單獨顯示這部作品", "separate");
        const indexes = new Map();
        const idCounts = new Map();
        for (const row of rows) idCounts.set(String(row.id), (idCounts.get(String(row.id)) || 0) + 1);
        for (const row of ordered) {
            const id = String(row.id);
            if (idCounts.get(id) !== 1) continue;
            const value = "anchor:" + id;
            indexes.set(value, row);
            const details = [row.startDate?.year || row.year, row.format, animeCategoryLabel(row.category)].filter(Boolean);
            add(`${suggestions.has(id) ? "建議 · " : ""}${row.title}${details.length ? " · " + details.join("／") : ""} · #${id}`, value);
        }
        const previous = item.seriesMembership;
        const value = previous?.mode === "link" ? "anchor:" + previous.anchor : previous?.mode;
        if (value && (indexes.has(value) || ["automatic", "separate"].includes(value))) select.value = value;
        let stamp = V.animeSeriesMemberStamp(item);
        button.addEventListener("click", async () => {
            const chosen = indexes.get(select.value);
            const anchorId = chosen ? String(chosen.id) : select.value === "separate" ? null : "";
            button.disabled = select.disabled = true;
            try {
                const { before, after } = await saveAnimeSeriesMembership(localId, stamp, anchorId, chosen && V.animeSeriesMemberStamp(chosen));
                stamp = V.animeSeriesMemberStamp(after);
                const session = detailEditSessions.get(form);
                if (session?.storedRecord && sameAnimeDetailData(before, session.storedRecord)) session.storedRecord = JSON.stringify(after);
                status.textContent = "已儲存系列歸屬。";
                renderList();
                refreshV11();
                requestAnimeAutoSync({ persistedOnly:true });
            } catch (error) { status.textContent = error.message || "系列歸屬尚未儲存。"; }
            finally { button.disabled = select.disabled = false; }
        });
        form.querySelector("[data-v11-detail-links]")?.append(panel);
    }

    function showAnimeSeriesReview(form, localId) {
        let preview;
        try { preview = getAnimeSeriesReviewRecord(localId); }
        catch { return; }
        if (!preview) return;
        const { item, review, token } = preview;
        const { metadata, manualTitle, dateConflict, formatConflict } = review;
        const displayDate = value => [value?.year, value?.month, value?.day].filter(Boolean).join("／") || "未記錄";
        const container = document.createElement("details");
        container.className = "v11-detail-section";
        const canApply = !manualTitle || dateConflict || formatConflict;
        container.innerHTML = `<summary>核對 AniList 名稱與日期</summary><p>原紀錄 ${escapeHtml(item.title)} · ${escapeHtml(displayDate(item.startDate?.year ? item.startDate : { year:item.year }))} · ${escapeHtml(item.format || "未記錄")}</p><p>AniList #${escapeHtml(metadata.id)}　${escapeHtml(metadata.title)} · ${escapeHtml(displayDate(metadata.startDate))} · ${escapeHtml(metadata.format || "未記錄")}</p><p class="tiny-note">${manualTitle ? "人工修改的標題會保留。" : "請核對是否為同一部作品，再套用名稱、首播日期或形式的修正。"} 若是不同作品，請保留原紀錄。</p>${canApply ? '<button type="button" data-v11-apply-series-metadata>確認是同一作品並修正</button>' : ""}<p role="status"></p>`;
        form.querySelector("[data-v11-detail-links]")?.append(container);
        const button = container.querySelector("[data-v11-apply-series-metadata]");
        if (!button) return;
        const status = container.querySelector("[role='status']");
        button.addEventListener("click", async () => {
            button.disabled = true;
            try {
                const result = await confirmAnimeSeriesReview(localId, token);
                if (!result) return;
                const session = detailEditSessions.get(form);
                if (session?.storedRecord && sameAnimeDetailData(result.before, session.storedRecord)) {
                    for (const field of ["title", "aliases"]) {
                        const control = form.elements.namedItem(field);
                        if (!control || !session.values.has(field)) continue;
                        const value = field === "aliases" ? (result.after.aliases || []).join("、") : String(result.after[field] ?? "");
                        if (control.value === session.values.get(field)) control.value = value;
                        session.values.set(field, value);
                    }
                    session.storedRecord = JSON.stringify(result.after);
                }
                if (form.isConnected) {
                    document.getElementById("v11-detail-title").textContent = V.getAnimeTitlePresentation(result.after).title;
                    status.textContent = "已儲存作品名稱／日期的修正。";
                }
                renderList();
                refreshV11();
                requestAnimeAutoSync({ persistedOnly:true });
            } catch (error) {
                status.textContent = error.message || "尚未儲存，請稍後再試。";
                button.disabled = false;
            }
        });
    }

    function animeDetailProgressText(item) {
        const progress = V.getNormalAnimeProgress(item);
        const review = item.category === "review";
        const watched = review ? Number(item.reviewWatched) || 0 : progress.current;
        return `${review ? "複習" : "觀看"}進度 ${watched} / ${progress.total ?? "?"} 集`;
    }

    function animeDetailHistory(id) {
        const entries = watchHistory.filter(row => String(row.animeId) === String(id)).slice(-20).reverse();
        return entries.length ? `<ul>${entries.map(row => `<li>${escapeHtml(row.at)}｜${row.delta>0?"+":""}${escapeHtml(row.delta)} 集</li>`).join("")}</ul>` : "尚無紀錄";
    }

    function refreshAnimeDetailProgress(item, previous) {
        const form = document.getElementById("v11-detail-form");
        if (form?.dataset?.id !== String(item.id) || document.getElementById("v11-detail-modal")?.hidden !== false) return;
        const progress = form.querySelector("[data-v11-detail-progress]");
        if (progress) progress.textContent = animeDetailProgressText(item);
        const history = form.querySelector("[data-v11-detail-history]");
        if (history) history.innerHTML = animeDetailHistory(item.id);
        const session = detailEditSessions.get(form);
        if (session?.storedRecord && sameAnimeDetailData(previous, session.storedRecord)) session.storedRecord = JSON.stringify(item);
    }

    function animeDetailActivities(animeId, expanded = false) {
        const related = visibleEventCatalog().filter(event => matchingAnime(event).some(match => String(match.id) === String(animeId)));
        return related.length ? `<details class="v11-detail-section" ${expanded ? "open" : ""}><summary>相關活動</summary><ul>${related.map(event=>`<li>${escapeHtml(event.title)}</li>`).join("")}</ul></details>` : "";
    }

    function openAnimeDetail(id, expandThemes = false, fromHistory = false) {
        const matches = animeList.filter(x => String(x.id) === String(id) && !x.deletedAt && x.category !== "_deleted");
        if (matches.length !== 1) return;
        const item = matches[0];
        const shortId = escapeHtml(item.id);
        const aliases = Array.isArray(item.aliases) ? item.aliases.join("、") : item.aliases || "";

        document.getElementById("v11-detail-title").textContent = V.getAnimeTitlePresentation(item).title;
        const body = document.getElementById("v11-detail-body");
        body.innerHTML = `
            <form id="v11-detail-form" data-id="${shortId}">
                <div class="v11-detail-grid">
                    <div>${renderAnimePoster(item, true)}</div>
                    <div>
                        <strong data-v11-detail-progress aria-live="polite">${escapeHtml(animeDetailProgressText(item))}</strong>
                        <div class="v11-toolbar v11-detail-progress-actions">
                            <button type="button" data-progress-action="decrement" data-anime-id="${shortId}">減少 1 集</button>
                            <button type="button" data-progress-action="increment" data-anime-id="${shortId}">增加 1 集</button>
                            <button type="button" class="btn-review" data-open-anime-review="${shortId}">評分筆記</button>
                        </div>
                    </div>
                </div>
                <div id="v11-theme-section"></div>
                <details class="v11-detail-section">
                    <summary>名稱與別名</summary>
                    <label>正式名稱<input name="title" value="${escapeHtml(item.title)}"></label>
                    <label>別名<input name="aliases" value="${escapeHtml(aliases)}"></label>
                    <p id="v11-detail-save-status" role="alert" tabindex="-1" hidden class="tiny-note"></p>
                    <button type="submit">儲存名稱與別名</button>
                </details>
                <div data-v11-detail-links>
                    <details class="v11-detail-section" data-v11-anilist-identity>
                        <summary>AniList 封面與作品 ID</summary>
                        <p class="tiny-note">輸入 AniList 作品 ID 可恢復封面或更正連結。</p>
                        <label>AniList ID <input inputmode="numeric" autocomplete="off" type="text"></label>
                        <button type="button" data-v11-anilist-apply>套用 AniList 資料</button>
                        <p role="status"></p>
                    </details>
                </div>
                <details class="v11-detail-section" data-v11-detail-other-media hidden>
                    <summary>其他媒體</summary>
                    <div data-v11-detail-media-content></div>
                </details>
                <details class="v11-detail-section"><summary>觀看歷史</summary><div data-v11-detail-history>${animeDetailHistory(item.id)}</div></details>
                <div data-v11-detail-activities>${animeDetailActivities(item.id)}</div>
            </form>`;
        const form = document.getElementById("v11-detail-form");
        const identityPanel = form.querySelector("[data-v11-anilist-identity]");
        if (identityPanel) wireAnimeAniListIdentity(identityPanel, item.id, item, form);
        let storedRecord = null;
        try {
            const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
            const targets = Array.isArray(rows) ? rows.filter(row => row && String(row.id) === String(item.id) && !row.deletedAt && row.category !== "_deleted") : [];
            if (targets.length === 1) storedRecord = JSON.stringify(targets[0]);
        } catch {}
        detailEditSessions.set(form, { values:new Map(new FormData(form)), storedRecord, identity:V.getAnimeAniListIdentity(item) });
        showAnimeSeriesReview(form, item.id);
        showAnimeSeriesMembership(form, item.id, storedRecord);
        form.addEventListener("submit", saveDetail);
        showDetailModal({ id:String(item.id), expandThemes }, fromHistory);
        themeSongsApi()?.renderForAnime(item, document.getElementById("v11-theme-section"));
        if (expandThemes) themeSongsApi()?.expand(document.getElementById("v11-theme-section"));
        const mediaContent = form.querySelector("[data-v11-detail-media-content]");
        if (mediaContent) {
            window.CrossMediaTracker?.enhanceAnimeDetail?.(item, mediaContent);
            mediaContent.parentElement.hidden = !mediaContent.childElementCount;
        }
        const modal = document.getElementById("v11-detail-modal");
        const panel = modal.querySelector(".v11-modal-panel");
        if (panel) panel.scrollTop = 0;
    }
    function saveDetail(event) {
        event.preventDefault();
        const form = event.currentTarget;
        return window.runAnimeStorageWrite(() => saveDetailLocked(form));
    }
    function saveDetailLocked(form) {
        const session = detailEditSessions.get(form);
        const status = form.querySelector('[role="alert"]');
        if (status) { status.hidden = true; status.textContent = ""; }
        const startup = window.__ANIME_STARTUP_STORAGE__, startupDeferred = startup?.persisted === false;
        let storedList, nextList, updated, memoryIndex;
        try {
            window.assertAnimeStartupWritable?.();
            if (!session?.storedRecord) throw Error("無法確認原始作品資料，請重新開啟詳細資料");
            storedList = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
            const history = JSON.parse(localStorage.getItem(V.HISTORY_KEY) || "[]");
            const validRows = value => Array.isArray(value) && value.every(row => row && typeof row === "object" && !Array.isArray(row));
            if (!validRows(storedList) || !validRows(history)) throw Error("本機資料無法安全讀取");
            const activeIndices = list => list.map((row, index) => ({ row, index })).filter(({ row }) => String(row.id) === String(form.dataset.id) && !row.deletedAt && row.category !== "_deleted").map(({ index }) => index);
            const storedIndices = activeIndices(storedList), memoryIndices = activeIndices(animeList);
            if (storedIndices.length !== 1 || memoryIndices.length !== 1) throw Error("作品的狀態已變更");
            const index = storedIndices[0], stored = storedList[index];
            memoryIndex = memoryIndices[0];
            if (!sameAnimeDetailData(stored, session.storedRecord) || V.getAnimeAniListIdentity(stored) !== session.identity) throw Error("作品已更新，請重新開啟詳細資料後再試");
            const data = new FormData(form);
            const changed = key => session.values.has(key) && data.get(key) !== null && data.get(key) !== session.values.get(key);
            updated = { ...stored };
            if (changed("title")) {
                updated.title = String(data.get("title")).trim();
                if (!updated.title) throw Error("請填寫作品名稱");
                updated.displayTitle = updated.title;
                updated.titleSource = "manual";
                updated.titleManuallyEdited = true;
            }
            if (changed("aliases")) updated.aliases = String(data.get("aliases")).split(/[、,，]/).map(value => value.trim()).filter(Boolean);
            if (JSON.stringify(updated) === JSON.stringify(stored)) { showToast("詳細資料沒有變更"); return false; }
            updated.updatedAt = new Date(Math.max(Date.now(), (Date.parse(stored.updatedAt) || 0) + 1)).toISOString();
            nextList = storedList.slice(); nextList[index] = updated;
            if (typeof commitAnimeStartupChanges !== "function") throw Error("安全儲存尚未就緒");
            try { commitAnimeStartupChanges([{ key:STORAGE_KEY, value:JSON.stringify(nextList) }], storedList); }
            finally { if (startupDeferred && startup) startup.persisted = false; }
        } catch (error) {
            if (startup?.recoveryPending) {
                startup.persisted = false;
                if (storedList) startup.originalList = JSON.parse(JSON.stringify(storedList));
                if (typeof installAnimeStartupRecoveryGuard === "function") installAnimeStartupRecoveryGuard();
                window.warnAnimeStartupStorage?.("detail-correction-recovery", error);
            } else console.warn("詳細資料尚未儲存", error);
            const message = "詳細資料尚未儲存：" + (error?.message || "本機資料暫時無法安全儲存") + "。原始資料與觀看歷史仍保留。";
            if (status) {
                status.textContent = message; status.hidden = false;
                status.scrollIntoView?.({ block:"nearest" });
                status.focus?.({ preventScroll:true });
            }
            showToast(message, 7000);
            return false;
        }
        const nextMemory = animeList.slice(); nextMemory[memoryIndex] = { ...nextMemory[memoryIndex], ...updated }; animeList = nextMemory;
        if (startupDeferred && startup) startup.originalList = JSON.parse(JSON.stringify(nextList));
        renderList(); refreshV11(); closeV11Modals();
        requestAnimeAutoSync({ persistedOnly:true });
        showToast("詳細資料已儲存");
        return true;
    }

    function showDetailModal(detail = null, fromHistory = false) {
        const modal = document.getElementById("v11-detail-modal");
        if (modal.hidden) {
            detailOpener = document.activeElement;
            rememberPagePosition();
        }
        if (detail && !fromHistory && state.currentPage) {
            const previous = history.state?.[NAVIGATION_HISTORY_KEY];
            const method = previous?.detail ? "replaceState" : "pushState";
            writeNavigationHistory(method, state.currentPage, detail);
        }
        modal.hidden = false;
        if (!modal.contains(document.activeElement)) modal.querySelector("[data-close-modal]").focus({ preventScroll:true });
    }

    function keepDetailFocus(event) {
        if (event.target.closest?.("dialog[open]")) return;
        const modal = document.getElementById("v11-detail-modal");
        if (!modal || modal.hidden) return;
        const controls = [...modal.querySelectorAll("button, input, select, textarea, a[href], summary, [tabindex]")]
            .filter(control => control.tabIndex >= 0 && !control.matches(":disabled") && control.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        const active = document.activeElement;
        if (!controls.includes(active) || active === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
        }
    }

    function closeV11Modals({ fromHistory = false } = {}) {
        const closeDetailHistory = !fromHistory && history.state?.[NAVIGATION_HISTORY_KEY]?.detail
            && !document.getElementById("v11-detail-modal")?.hidden;
        themeSongsApi()?.close();
        // A redundant hidden assignment notifies the library's detail observer
        // when Back only dismissed the release notes.
        document.querySelectorAll(".v11-modal").forEach(modal => {
            if (!modal.hidden) modal.hidden = true;
        });
        if (detailOpener?.isConnected) {
            detailOpener.focus({ preventScroll:true });
        } else if (detailOpener) {
            const trigger = ["openDetail", "openThemes", "openWork"].find(key => detailOpener.dataset[key]);
            const replacement = trigger && [...document.querySelectorAll("[data-open-detail],[data-open-themes],[data-open-work]")]
                .find(button => button.dataset[trigger] === detailOpener.dataset[trigger] &&
                    button.dataset.mediaId === detailOpener.dataset.mediaId && button.getClientRects().length);
            (replacement || document.querySelector('.v11-nav button[aria-current="page"]'))?.focus({ preventScroll:true });
        }
        detailOpener = null;
        globalThis.animeStarterGuide?.refresh();
        if (closeDetailHistory) history.back();
    }
    const ANIME_POSTER_PLACEHOLDER = "data:image/svg+xml," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="100%" height="100%" fill="#0f172a"/><text x="50%" y="50%" fill="#94a3b8" text-anchor="middle">Anime</text></svg>'
    );

    function renderAnimePoster(item, detail = false) {
        const [poster, ...remaining] = V.getAnimePosterCandidates(item, { baseUrl:globalThis.location?.href });
        const attributes = detail ? 'class="v11-poster"' : 'loading="lazy" decoding="async"';
        const label = detail ? "海報" : "封面";
        const queue = poster ? ' data-v11-poster="' + escapeHtml(JSON.stringify(remaining)) + '"' : "";
        return '<img ' + attributes + ' src="' + escapeHtml(poster || ANIME_POSTER_PLACEHOLDER)
            + '" alt="' + escapeHtml(item.title) + ' ' + label + '"' + queue + '>';
    }

    function refreshAnimeDetailPoster() {
        const modal = document.getElementById("v11-detail-modal");
        if (!modal || modal.hidden) return;
        const form = document.getElementById("v11-detail-form");
        const image = form?.querySelector(".v11-detail-grid .v11-poster");
        if (!image) return;
        const matches = animeList.filter(item => String(item.id) === String(form.dataset.id)
            && !item.deletedAt && item.category !== "_deleted");
        if (matches.length === 1) image.outerHTML = renderAnimePoster(matches[0], true);
    }

    function handleAnimePosterError(event) {
        const image = event.target;
        if (!image?.matches?.("img[data-v11-poster]")) return;
        let remaining;
        try { remaining = JSON.parse(image.getAttribute("data-v11-poster")); } catch {}
        if (Array.isArray(remaining) && remaining.length) {
            const [next, ...rest] = remaining;
            image.setAttribute("data-v11-poster", JSON.stringify(rest));
            image.src = next;
            return;
        }
        image.removeAttribute("data-v11-poster");
        image.src = ANIME_POSTER_PLACEHOLDER;
    }

    function renderReminders() {
        const now = new Date(), week = new Date(now);
        week.setDate(week.getDate()+7);
        const list = animeList.filter(item => !item.deletedAt && item.reminderEnabled && item.nextEpisodeAt)
            .sort((a,b) => Date.parse(a.nextEpisodeAt)-Date.parse(b.nextEpisodeAt));
        const box = document.getElementById("v11-reminders");
        const animeCards = list.map(item => {
            const date = new Date(item.nextEpisodeAt), diff = date-now, due = diff<=0;
            const days = Math.floor(Math.abs(diff)/86400000), hours = Math.floor(Math.abs(diff)%86400000/3600000);
            const label = due ? "已播出・待看" : diff<86400000 ? "今天更新" : diff<172800000 ? "明天更新" : date<=week ? "本週更新" : "稍後";
            return `<div class="v11-card"><strong>${escapeHtml(item.title)}</strong>
                <div class="reminder-date">下一集：<time datetime="${escapeHtml(item.nextEpisodeAt)}">${escapeHtml(date.toLocaleString("zh-TW"))}</time></div>
                <span class="v11-badge ${due?"danger":"good"}">${label}</span><span class="tiny-note">${due?"已過":"剩餘"} ${days} 天 ${hours} 小時</span>
            </div>`;
        }).join("");
        box.innerHTML = `${animeCards ? `<section class="reminder-group"><h3>動畫下一集</h3>${animeCards}</section>` : ""}
            <section class="reminder-group"><h3>漫畫下一話</h3><div data-manga-reminder-list></div></section>`;
        const manga = box.querySelector("[data-manga-reminder-list]");
        if (!window.CrossMediaTracker?.appendMangaReminders?.(manga)) manga.parentElement.remove();
        if (!box.childElementCount) box.innerHTML = '<div class="empty">目前沒有啟用提醒的作品。</div>';
    }

    function plannerItems(manga = window.CrossMediaTracker?.mangaCalendarItems?.() || []) {
        return [...V.calendarItems(animeList,visibleEventCatalog()),...manga]
            .filter(item => state.calendarTypes.has(item.type));
    }

    function moveCalendar(delta) {
        const date = state.calendarDate;
        state.calendarDate = state.calendarView === "week"
            ? new Date(date.getFullYear(),date.getMonth(),date.getDate() + 7 * delta)
            : new Date(date.getFullYear(),date.getMonth() + delta,1);
        state.calendarSelectedDay = "";
        renderCalendar();
    }

    function renderCalendar(manga = window.CrossMediaTracker?.mangaCalendarItems?.() || []) {
        const box = document.getElementById("v11-calendar");
        if (!box) return;
        const date = state.calendarDate, year = date.getFullYear(), month = date.getMonth();
        document.getElementById("v11-calendar-title").textContent = `${year} 年 ${month+1} 月`;
        const weekView = state.calendarView === "week";
        const unit = weekView ? "週" : "月";
        document.querySelector('[data-cal-nav="-1"]').textContent = "上一" + unit;
        document.querySelector('[data-cal-nav="1"]').textContent = "下一" + unit;
        const start = new Date(year,month,weekView ? date.getDate() : 1);
        start.setDate(start.getDate() - (start.getDay() + 6) % 7);
        const today = V.localCalendarDate(new Date());
        const items = plannerItems(manga);
        state.calendarScheduleKey = JSON.stringify([today,manga]);
        box.innerHTML = Array.from({length:weekView ? 7 : 42},(_,index) => {
            const day = new Date(start);
            day.setDate(day.getDate() + index);
            const key = V.localCalendarDate(day);
            const dayItems = items.filter(item => item.date === key);
            return `<div class="v11-day ${day.getMonth()!==month?"other":""} ${key===today?"today":""}" data-calendar-day="${key}" tabindex="0">
                <strong>${day.getDate()}</strong>${dayItems.slice(0,4).map(item =>
                    `<button type="button" class="v11-calendar-item" data-calendar-day="${key}"${item.type === "manga-chapter" ?
                        ` data-manga-schedule="${escapeHtml(item.mediaId)}" data-work-id="${escapeHtml(item.workId)}"
                        aria-label="設定下一話時間 ${escapeHtml(item.title)}"` : ""}>${iconType(item.type)} ${escapeHtml(item.title)}</button>`).join("")}
                </div>`;
        }).join("");
        if (state.calendarSelectedDay) renderDayItems(state.calendarSelectedDay,items);
        else document.getElementById("v11-day-items").replaceChildren();
    }

    function iconType(type) {
        return ({episode:"📺","manga-chapter":"📚",movie:"🎬",season:"🌱","event-start":"🎪","event-end":"🏁"})[type] || "•";
    }

    function renderDayItems(key,items = plannerItems()) {
        state.calendarSelectedDay = key;
        const markup = items.filter(item => item.date === key).map(item => {
            const title = `${iconType(item.type)} ${escapeHtml(item.label)}｜${escapeHtml(item.title)}`;
            if (item.type === "manga-chapter") {
                return `<button type="button" class="v11-card manga-calendar-item" data-manga-schedule="${escapeHtml(item.mediaId)}"
                    data-work-id="${escapeHtml(item.workId)}" aria-label="設定下一話時間 ${escapeHtml(item.title)}">
                    <span>${title}</span><span class="tiny-note">${item.scheduleText}</span>
                </button>`;
            }
            return `<button class="v11-card" ${item.animeId?`onclick="document.querySelector('[data-anime-id=&quot;${escapeHtml(item.animeId)}&quot;]')?.click()"`:""}>${title}</button>`;
        }).join("");
        document.getElementById("v11-day-items").innerHTML = `<h3>${escapeHtml(key)}</h3>` + markup;
    }

    function refreshMangaSchedulePages(clockOnly = false) {
        if (!clockOnly && state.currentPage === "reminders") renderReminders();
        if (state.currentPage !== "planner") return;
        const manga = window.CrossMediaTracker?.mangaCalendarItems?.() || [];
        const key = JSON.stringify([V.localCalendarDate(new Date()),manga]);
        if (!clockOnly || key !== state.calendarScheduleKey) renderCalendar(manga);
    }



    function renderStats(){const s=V.watchStats(watchHistory,animeList);const labels=[["今天觀看",s.today],["本週觀看",s.week],["本月觀看",s.month],["總觀看",s.total],["完成作品",s.completed],["正在連載",s.watching],["正在看",s.currentlyWatching],["平均評分",s.averageRating],["連續天數",s.streak],["常用平台",s.topPlatform],["常用標籤",s.topTag]];const bars=data=>`<div class="v11-chart-wrap"><div class="v11-trend">${data.map(x=>`<div class="v11-bar" style="height:${Math.max(3,x.count*10)}px" title="${x.date}: ${x.count}"></div>`).join("")}</div></div>`;const box=document.getElementById("v11-stats");box.innerHTML=`<div class="v11-grid v11-stats-grid">${labels.map(([a,b])=>`<div class="v11-card v11-stat">${a}<strong class="v11-stat-value">${escapeHtml(b)}</strong></div>`).join("")}</div><h3>最近 7 天</h3>${bars(s.trend7)}<h3>最近 30 天</h3>${bars(s.trend30)}`;window.CrossMediaTracker?.appendMangaStatistics?.(box);}
    function resetWatchStatistics(){
        if(!confirm("只會清除觀看歷史與統計，不會修改動漫進度，確定繼續嗎？"))return;
        return window.runAnimeStorageWrite(() => {
            V.resetWatchStatistics(localStorage);watchHistory=[];renderStats();showToast("觀看統計已歸零");
        });
    }
    function restoreLastWatchStatisticsReset(){
        return window.runAnimeStorageWrite(() => {
            const result=V.restoreWatchStatistics(localStorage);if(!result.restored)return showToast("目前沒有可復原的統計重設");watchHistory=result.history;renderStats();showToast(`已恢復 ${result.restoredCount} 筆觀看紀錄`);
        });
    }

    let pendingImport = null;
    function registerAppServiceWorker(){
        if (!("serviceWorker" in navigator)) return;
        const reloadVersion = "series-storage-integration-49";
        navigator.serviceWorker.addEventListener("message", event => {
            if (event.data?.type !== "ANIME_SW_CACHE_STATUS") return;
            document.documentElement.dataset.swCacheVersion = String(event.data.cacheVersion || "");
            document.documentElement.dataset.swCacheNames = JSON.stringify(event.data.cacheNames || []);
        });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return;
            const key = "anime_tracker_sw_reload_version";
            if (sessionStorage.getItem(key) === reloadVersion) return;
            sessionStorage.setItem(key, reloadVersion);
            location.reload();
        });
        async function checkAppWorker() {
            const workers = navigator.serviceWorker;
            const scope = new URL("./", document.baseURI).href;
            const script = new URL("./sw.js", scope);
            const existing = await workers.getRegistration(scope);
            const installed = existing?.active || existing?.waiting || existing?.installing;
            const installedUrl = installed ? new URL(installed.scriptURL) : null;
            // Keep updating the same worker path even if an older page first
            // registered it with a different release query.
            const reg = existing?.scope === scope && installedUrl?.origin === script.origin
                && installedUrl.pathname === script.pathname
                ? existing : await workers.register(`./sw.js?v=${reloadVersion}`, { updateViaCache:"none" });
            const notifyWaiting = () => {
                if (reg.waiting && workers.controller) showToast("新版已準備，請關閉本站分頁與主畫面 App 後重新開啟");
            };
            reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", notifyWaiting));
            notifyWaiting();
            const worker = workers.controller || reg.active || reg.waiting || reg.installing;
            document.documentElement.dataset.swScriptUrl = String(worker?.scriptURL || "");
            worker?.postMessage({ type:"GET_CACHE_STATUS" });
            await reg.update();
        }
        checkAppWorker().catch(error => console.warn("Service Worker 更新檢查失敗：", error));
    }

    function wireStaticControls(){insertAnimeTools();document.getElementById("v11-backup-verify").onchange=verifyBackupFile;document.getElementById("v11-export").onclick=exportBackup;document.getElementById("v11-import").onclick=()=>document.getElementById("v11-import-file").click();document.getElementById("v11-import-file").onchange=readImport;document.getElementById("v11-undo-import").onclick=undoImport;document.getElementById("v11-notifications").onclick=requestAnimeNotifications;document.querySelectorAll("[data-import-mode]").forEach(x=>x.onclick=()=>applyImport(x.dataset.importMode));const autoSync=document.getElementById("v11-auto-sync");autoSync.checked=localStorage.getItem("anime_tracker_auto_sync_v11")==="1";autoSync.disabled=Boolean(window.__ANIME_STARTUP_STORAGE__?.recoveryPending);autoSync.onchange=()=>changeAutoSyncSetting(autoSync);window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();state.installPrompt=event;document.getElementById("v11-install").hidden=false});document.getElementById("v11-install").onclick=async()=>{await state.installPrompt?.prompt();state.installPrompt=null};window.addEventListener("online",() => {
        onlineState();
        if (localStorage.getItem("anime_tracker_auto_sync_v11") === "1") void handleSync("sync",{automatic:true});
    });window.addEventListener("offline",onlineState);onlineState();registerAppServiceWorker();}
    function changeAutoSyncSetting(control) {
        const previous = localStorage.getItem("anime_tracker_auto_sync_v11") === "1";
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) {
            control.checked = previous; control.disabled = true;
            return false;
        }
        try {
            window.assertAnimeStartupWritable?.();
            localStorage.setItem("anime_tracker_auto_sync_v11", control.checked ? "1" : "0");
            return true;
        } catch (error) {
            control.checked = previous;
            control.disabled = Boolean(window.__ANIME_STARTUP_STORAGE__?.recoveryPending);
            window.warnAnimeStartupStorage?.("auto-sync-setting", error);
            return false;
        }
    }
    function exportBackup(){
        try {
            const backup = V.createBackup(snapshot({ persistedOnly:true, forExport:true }), { preserveStoredRecords:true });
            const blob = new Blob([JSON.stringify(backup, null, 2)], { type:"application/json" }), link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `anime_tracker_v11_${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            URL.revokeObjectURL(link.href);
            if (!window.__ANIME_STARTUP_STORAGE__?.recoveryPending) {
                try { localStorage.setItem(LAST_BACKUP_EXPORT_KEY, backup.exportedAt); } catch { /* The download was already requested. */ }
                renderDataStatus();
            }
        } catch (error) {
            console.warn("無法匯出原始備份", error);
            showToast("原始資料暫時無法安全讀取，備份尚未匯出。原有資料仍保留。", 7000);
        }
    }
    function readMainBackup(text, inspect) {
        // Identify the file by its contents, even if the user renamed it.
        let value;
        try { value = JSON.parse(text.replace(/^\uFEFF/u, "")); }
        catch { throw Error("備份不是有效的 JSON"); }
        if (window.LibraryStore?.SCHEMA && value?.schema === window.LibraryStore.SCHEMA) {
            throw Error("這是書房備份，請到「我的書房」→「備份」選擇檔案。");
        }
        if (window.LibraryReader?.packetFormat && value?.format === window.LibraryReader.packetFormat) {
            throw Error("這是好友書單，請到「我的書房」→「足跡」→「好友書單」。");
        }
        if (!Array.isArray(value) && (!value || typeof value !== "object" || !Object.hasOwn(value,V.STORAGE_KEY))) {
            throw Error("找不到動畫清單，請選擇從「資料管理」匯出的主收藏 JSON。");
        }
        return inspect(value);
    }
    function resetMainImport() {
        const notice = state.mainImport?.notice;
        state.mainImport = null;
        if (notice) {
            notice.hidden = true;
            notice.textContent = "";
        }
    }
    function reportMainImportError(notice, message) {
        if (!notice || notice.parentElement.closest("[hidden]")) {
            return showToast(escapeHtml(message), 6500, { pageOnly:true });
        }
        notice.textContent = message;
        notice.hidden = false;
        const box = notice.getBoundingClientRect();
        if (box.bottom > innerHeight || box.top < 0) notice.scrollIntoView({ block:"nearest", behavior:"instant" });
    }
    async function readImport(event) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        resetMainImport();
        const notice = document.getElementById(state.currentPage === "data" ? "v11-import-error" : "anime-first-import-error");
        const request = { notice };
        state.mainImport = request;
        const modal = document.getElementById("v11-import-modal");
        modal.hidden = true;
        pendingImport = null;
        if (file.size > 10*1024*1024) return reportMainImportError(notice, "匯入檔案不可超過 10 MB");
        try {
            const content = await file.text();
            if (request !== state.mainImport) return;
            const validation = readMainBackup(content, V.validateBackup);
            if (!validation.valid) throw Error(validation.error);
            const { preview:p, missing } = validation;
            const summary = [
                `備份格式：${p.format}`, `版本：${p.schemaVersion}`, `匯出：${p.exportedAt || "未知"}`,
                `動畫：${p.animeCount} 部`, `作品主體：${p.workCount}`, `漫畫：${p.mangaCount}`
            ];
            for (const [label,count] of [["活動修正",p.overrideCount],["觀看紀錄",p.historyCount],["漫畫閱讀紀錄",p.mangaHistoryCount]]) {
                if (!missing.includes(label)) summary.push(`${label}：${count}`);
            }
            if (p.requiresEmptyConfirmation) summary.push("備份內沒有任何作品，套用前會再次確認");
            const panel = document.getElementById("v11-import-preview");
            panel.textContent = summary.join("｜");
            if (missing.length) {
                const warning = document.createElement("p");
                warning.textContent = `未包含${missing.join("、")}。這些資料會保留在本機。`;
                panel.append(warning);
            }
            modal.querySelector('[data-import-mode="replace"]').textContent = missing.length ? "只覆蓋檔內資料" : "完全覆蓋";
            pendingImport = validation;
            modal.hidden = false;
        } catch (error) {
            if (request === state.mainImport) reportMainImportError(notice, `匯入失敗：${error.message}`);
        }
    }
    function applyImport(mode) {
        const selection = pendingImport;
        if (!selection) return;
        const { normalized:backup, preview, missing } = selection;
        if (preview.requiresEmptyConfirmation && !confirm("此備份包含 0 部作品。確定仍要繼續匯入？")) return;
        const impact = missing.length
            ? "會取代動畫清單及檔內提供的其他資料。未包含的資料會保留。"
            : "完全覆蓋會取代目前資料，檔內的空清單也會套用。";
        if (mode === "replace" && !confirm(impact + "系統會先建立還原點，確定繼續？")) return;
        return runDurableChange(async commit => {
            if (pendingImport !== selection) throw Error("匯入檔案已變更，請重新確認。");
            const { result, id } = await applyLocalBackup(backup, mode, "匯入前自動還原點", commit);
            state.lastImportRestore = id;
            if (pendingImport === selection) {
                pendingImport = null;
                closeV11Modals();
            }
            showToast(`匯入完成：已處理 ${result.importedAnimeCount} 部動畫、${result.importedWorkCount} 個作品主體`, undefined, { pageOnly:true });
        });
    }
    async function applyLocalBackup(backup, mode, reason, commit) {
        const result = V.importBackup(snapshot({ persistedOnly:true, allowEmpty:true }), backup, mode);
        const preferences = backup.preferences === undefined ? undefined : result.preferences;
        const writes = importedSettingsWrites(backup.settings ?? {}, preferences);
        const originals = new Map(writes.map(({ key }) => [key, localStorage.getItem(key)]));
        const id = await createRestorePoint(reason);
        if (writes.some(({ key }) => localStorage.getItem(key) !== originals.get(key))) {
            throw Error("設定已在其他分頁變更，請重新執行此操作。");
        }
        await applyImportedData(result, commit, writes);
        return { result, id };
    }
    function importedSettingsWrites(settings, preferences) {
        const writes = [];
        const { eventSettings:events, filters, animeListSort:sort, notificationPermissionAsked:asked } = settings;
        const object = value => value && typeof value === "object" && !Array.isArray(value);
        if (events !== undefined) {
            if (!object(events) || (events.region !== undefined && typeof events.region !== "string")) throw Error("備份的活動設定格式錯誤。");
            writes.push({ key:EVENT_SETTINGS_KEY, value:JSON.stringify(events) });
        }
        if (filters !== undefined) {
            const valid = object(filters) && ["status", "platform", "tags"].every(key => filters[key] === undefined
                || (Array.isArray(filters[key]) && filters[key].every(value => typeof value === "string")));
            if (!valid) throw Error("備份的篩選設定格式錯誤。");
            writes.push({ key:FILTER_KEY, value:JSON.stringify(filters) });
        }
        if (sort !== undefined) {
            if (![...animeListSortSelect.options].some(option => option.value === sort)) throw Error("備份的排序設定格式錯誤。");
            writes.push({ key:ANIME_SORT_KEY, value:sort });
        }
        if (asked !== undefined) {
            if (typeof asked !== "boolean") throw Error("備份的通知設定格式錯誤。");
            writes.push({ key:NOTIFICATION_PROMPT_KEY, value:asked ? "1" : "0" });
        }
        if (object(preferences)) writes.push({ key:PREFS_KEY, value:JSON.stringify(preferences) });
        return writes;
    }
    function refreshLocalSettings() {
        eventSettings = readEventSetting(EVENT_SETTINGS_KEY,window.getAnimeStartupStoredItem);
        state.filters = parse(FILTER_KEY, {});
        refreshFilterControls();
        const sort = window.getAnimeStartupStoredItem(ANIME_SORT_KEY);
        animeListSort = [...animeListSortSelect.options].some(option => option.value === sort) ? sort : "watching-first";
        animeListSortSelect.value = animeListSort;
    }
    function applyImportedData(result, durableCommit = null, settingsWrites = null, { cloudSync = false } = {}) {
        const original = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
        const normalized = V.migrateList(result.animeList);
        const nextList = window.migrateExistingAnimeRecords?.(normalized)?.list ?? normalized;
        const nextWorks = V.migrateWorks(nextList, result.works);
        if (cloudSync) V.requireCloudSyncIdentities({ [STORAGE_KEY]:nextList, works:nextWorks });
        const nextOverrides = result.eventOverrides || {};
        const nextAnimeOverrides = result.eventAnimeOverrides || {};
        if (!validEventSetting(EVENT_OVERRIDES_KEY,nextOverrides) || !validEventSetting(EVENT_ANIME_OVERRIDES_KEY,nextAnimeOverrides)) {
            throw Error("備份的活動修正格式錯誤。");
        }
        const nextHistory = result.watchHistory || [];
        const nextMangaHistory = result.mangaReadHistory || [];
        const writes = [
            [STORAGE_KEY, nextList], [V.HISTORY_KEY, nextHistory],
            [EVENT_OVERRIDES_KEY, nextOverrides], [EVENT_ANIME_OVERRIDES_KEY, nextAnimeOverrides],
            [V.WORKS_KEY, nextWorks], [V.MANGA_HISTORY_KEY, nextMangaHistory]
        ].map(([key, value]) => ({ key, value:JSON.stringify(value) }));
        if (settingsWrites) writes.push(...settingsWrites);
        const applicable = writes.filter(({key}) => !eventStorageKeys.has(key) || canWriteEventSetting(key));
        const publish = () => {
            animeList = nextList;
            eventOverrides = readEventSetting(EVENT_OVERRIDES_KEY);
            eventAnimeOverrides = readEventSetting(EVENT_ANIME_OVERRIDES_KEY);
            watchHistory = nextHistory;
            if (settingsWrites) refreshLocalSettings();
            window.CrossMediaTracker?.applyPersistedSnapshot?.(nextWorks, nextMangaHistory);
            window.CrossMediaTracker?.renderMangaPage?.();
            renderList(); renderEvents(); refreshV11();
        };
        if (durableCommit) return durableCommit(applicable, original).then(publish);
        commitAnimeStartupChanges(applicable, original);
        publish();
    }
    async function runDurableChange(operation) {
        try { return await window.withAnimeDurableStorageWrite(operation); }
        catch (error) {
            window.warnAnimeStartupStorage?.("匯入／還原", error);
            showToast(`資料尚未儲存：${escapeHtml(error.message)}。原有資料與還原點已保留。`, 7000);
            return false;
        } finally {
            void renderRestorePoints();
            void renderStorageDiagnostics();
        }
    }
    async function storedRestorePoints({ strict = false } = {}) {
        const local = strict ? JSON.parse(window.getAnimeStartupStoredItem(V.RESTORE_KEY) ?? "[]") : parse(V.RESTORE_KEY,[]);
        if (strict && (!Array.isArray(local) || local.some(point => !point?.id))) {
            throw Error("本機還原點格式有誤。");
        }
        const points = new Map((Array.isArray(local) ? local : []).filter(point => point?.id).map(point => [point.id,point]));
        const archives = [];
        try {
            const vault = window.animeStorageVault;
            for (const key of await vault.keys()) {
                try {
                    if (key.startsWith("point:")) {
                        const point = await vault.get(key);
                        if (point?.id) points.set(point.id,point);
                        else if (strict) throw Error("有還原點無法讀取，請重新開啟後再試。");
                    } else if (key.startsWith("legacy:")) {
                        archives.push(key);
                        const backup = await vault.get(key);
                        if (backup?.key !== V.RESTORE_KEY) continue;
                        const old = JSON.parse(backup.raw);
                        if (!Array.isArray(old) || strict && old.some(point => !point?.id)) {
                            throw Error("舊還原點歸檔格式有誤。");
                        }
                        for (const point of old) if (point?.id && !points.has(point.id)) points.set(point.id,point);
                    }
                } catch (error) {
                    if (strict) throw error;
                    console.warn("無法讀取部分本機備份", error);
                }
            }
        } catch (error) {
            if (strict) throw error;
            console.warn("無法讀取部分本機備份", error);
        }
        return { points, archives };
    }
    async function renderRestorePoints() {
        const box = document.getElementById("v11-restores");
        if (!box) return;
        const { points, archives } = await storedRestorePoints();
        const list = [...points.values()].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt));
        const exportAll = list.length > 1 ? "<button type=\"button\" data-export-restore-archive>匯出全部還原點 JSON</button>" : "";
        box.innerHTML = "<h3>本機還原點</h3>" + exportAll + (list.map(x =>
            `<div class="v11-card"><p class="restore-point-label">${escapeHtml(new Date(x.createdAt).toLocaleString("zh-TW"))}｜${escapeHtml(x.animeCount)} 部｜${escapeHtml(x.reason)}</p>
                <div class="data-backup-actions"><button type="button" data-restore-id="${escapeHtml(x.id)}">還原</button>
                <button type="button" data-restore-archive-id="${escapeHtml(x.id)}">匯出還原點 JSON</button></div></div>`
        ).join("") || "<p>尚無還原點</p>") + archives.map((key,index) =>
            `<button data-archive-download="${escapeHtml(key)}">下載封存的舊備份 ${index + 1}</button>`).join("");
    }
    async function exportRestorePointArchive(id) {
        try {
            // A selected point is checked independently. Bulk export must account for every point.
            const { points } = await storedRestorePoints({ strict:id === undefined });
            const selected = [...points.values()].filter(point => id === undefined || String(point.id) === id);
            if (!selected.length) throw Error("找不到可匯出的還原點。");
            const archive = selected.map(({ id, createdAt, reason, data }) => {
                const verified = V.validateBackup(data);
                if (!verified.valid || !id || !Number.isFinite(Date.parse(createdAt)) || !String(reason || "").trim()) {
                    throw Error("有還原點的格式不完整，尚未匯出。");
                }
                return { id:String(id), createdAt, reason, animeCount:verified.preview.animeCount, data };
            });
            const blob = new Blob([JSON.stringify(archive)], { type:"application/json" });
            if (blob.size > 10 * 1024 * 1024 && selected.length > 1) throw Error("還原點總量超過 10 MB，請逐份匯出。");
            const link = document.createElement("a");
            const url = URL.createObjectURL(blob);
            link.href = url;
            link.download = `anime_restore_points_${new Date().toISOString().slice(0, 10)}.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            console.warn("無法匯出還原點", error);
            showToast(escapeHtml(error.message));
        }
    }
    async function downloadStorageArchive(key) {
        try {
            if (!key.startsWith("legacy:")) return;
            const archive = await window.animeStorageVault.get(key);
            if (typeof archive?.raw !== "string") throw new Error("找不到封存的備份。");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([archive.raw], { type:"application/json" }));
            link.download = "anime_archived_backup.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch (error) { showToast(escapeHtml(error.message)); }
    }
    async function renderStorageDiagnostics() {
        const box = document.getElementById("v11-storage-diagnostics");
        if (!box) return;
        const format = bytes => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
        try {
            const { total, entries } = V.getAnimeStorageFootprint(localStorage);
            const known = new Map([
                [STORAGE_KEY,"作品清單"], [V.HISTORY_KEY,"觀看歷史"], [V.RESTORE_KEY,"舊還原點"],
                ["anime_tracker_startup_pending_v1","復原快照"], [V.WORKS_KEY,"作品關聯"],
                [V.MANGA_HISTORY_KEY,"漫畫閱讀歷史"], [UNDO_KEY,"復原上一步"]
            ]);
            const breakdown = entries.filter(entry => known.has(entry.key))
                .map(({ key, bytes }) => `${known.get(key)} ${format(bytes)}`).join("、");
            const diagnostics = [`本機 localStorage 約 ${format(total)}（依字串估算）。`, breakdown];
            try {
                const estimate = await navigator.storage?.estimate?.();
                if (Number.isFinite(estimate?.quota) && Number.isFinite(estimate.usage)) diagnostics.push(
                    `瀏覽器網站空間約剩 ${format(Math.max(0,estimate.quota - estimate.usage))}。此估計包含 IndexedDB 與快取，localStorage 可用空間由瀏覽器另行決定。`);
            } catch {}
            const latest = window.__ANIME_STARTUP_STORAGE__?.warnings?.findLast(entry => entry.name === "QuotaExceededError");
            if (latest) diagnostics.push(`本次啟動曾遇到容量不足（${known.get(latest.stage) || latest.stage}）。`);
            box.textContent = diagnostics.filter(Boolean).join(" ");
        } catch { box.textContent = "瀏覽器目前無法提供儲存空間估計。"; }
    }
    async function verifyBackupFile(event) {
        const file = event.currentTarget.files[0];
        event.currentTarget.value = "";
        if (!file) return;
        const output = document.getElementById("v11-backup-report");
        try {
            const content = await file.arrayBuffer();
            const result = readMainBackup(new TextDecoder().decode(content), V.verifyAnimeBackup);
            if (!result.valid) throw new Error(result.error);
            const p = result.preview;
            const digest = await crypto.subtle.digest("SHA-256", content);
            const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
            output.textContent = [
                `檔案可讀，共 ${p.animeCount} 筆動畫、${p.distinctIdCount} 個不同 ID、${p.tombstoneCount} 筆已刪除紀錄。`,
                `缺少 ID ${p.missingIdCount} 筆，重複 ID ${p.duplicateIdCount} 筆。`,
                result.missing.length ? `部分備份，未包含${result.missing.join("、")}。匯入時會保留本機的這些資料。` : "備份區段齊全。",
                p.hasWatchHistory ? `觀看歷史 ${p.historyCount} 筆。` : "備份未包含觀看歷史欄位。",
                p.hasWorks ? `作品關聯 ${p.workCount} 筆。` : "備份未包含作品關聯欄位。",
                p.exportedAt ? `匯出時間 ${p.exportedAt}。` : "備份未提供匯出時間。",
                `檔案 ${content.byteLength.toLocaleString()} 位元組。SHA-256 ${hash}`
            ].join(" ");
        } catch (error) { output.textContent = "無法驗證備份。 " + error.message; }
    }
    async function restorePoint(id){
        const point = (await storedRestorePoints()).points.get(id);
        if(!point||!confirm(`確定還原 ${new Date(point.createdAt).toLocaleString("zh-TW")} 的資料？目前資料會先建立還原點。`))return;
        return runDurableChange(async commit => {
            const current = (await storedRestorePoints()).points.get(id);
            if (!current) throw Error("還原點已變更，請重新選擇。");
            await applyLocalBackup(current.data, "replace", "還原前自動備份", commit);
            if (state.lastImportRestore === id) state.lastImportRestore = null;
            showToast("還原完成");
        });
    }
    function undoImport(){if(!state.lastImportRestore)return showToast("本次尚未匯入資料");return restorePoint(state.lastImportRestore);}
    async function requestAnimeNotifications(){if(window.__ANIME_STARTUP_STORAGE__?.recoveryPending)return;try{window.assertAnimeStartupWritable?.();localStorage.setItem("anime_notification_prompted_v11","1");}catch(error){window.warnAnimeStartupStorage?.("notification-setting",error);return;}if(!("Notification" in window))return showToast("此瀏覽器不支援通知");const permission=await Notification.requestPermission();showToast(permission==="granted"?"通知已開啟":"通知未授權");}
    function onlineState(){const offline=!navigator.onLine;document.getElementById("v11-offline")?.classList.toggle("show",offline);document.getElementById("work-event-btn")?.toggleAttribute("disabled",offline);if(!offline&&typeof loadEvents==="function")loadEvents();}

    let syncClient;
    let bookSyncState;
    let bookSyncProblem = "";
    let bookSyncNote = "";
    let readingBooks = 0;
    let scheduleAfterBookRead = false;
    let bookTimer;
    let queuedBooks = false;
    let bookWaitForLogin = Boolean(syncLoginCallback);

    function renderBookSync() {
        const status = document.getElementById("book-sync-status");
        if (!status) return;
        const enabled = bookSyncState?.enabled;
        const dirty = bookSyncState?.dirty;
        const signed = syncAccount && !activeAuthChange?.timedOut && syncConfigured();
        const working = syncAction === "books";
        const blocked = window.__ANIME_STARTUP_STORAGE__?.recoveryPending;
        const ready = Boolean(bookSyncState && window.LibraryStudio?.ready);
        const paused = !enabled && bookSyncState?.owner;
        const wrongOwner = signed && bookSyncState?.owner && (bookSyncState.owner.userId !== syncAccount.id ||
            bookSyncState.owner.origin !== syncClient?.origin);
        let text = paused ? "書房同步已暫停，這台裝置的變更尚未傳送。" : "尚未開啟。書房資料保存在這台裝置。";
        let link = paused ? "書房同步已暫停" : "設定書房同步";
        if (blocked || bookSyncProblem) {
            text = blocked ? "本機資料保護中，書房同步已暫停。" : bookSyncProblem;
            link = "書房同步待檢查";
        } else if (!ready) {
            text = "尚未讀取書房，請先確認本機資料。";
        } else if (working) {
            text = "正在核對藏書、支出和書籤…";
            link = "書房同步中…";
        } else if (!syncConfigured()) {
            text = "雲端服務尚未就緒，請先保留書房備份。";
            link = "書房同步設定";
        } else if (!navigator.onLine) {
            text = enabled ? "離線中。連線並登入後會再次核對。" : "目前離線，書房資料仍在本機。";
            link = enabled ? "書房待連線" : "書房同步設定";
        } else if (!signed) {
            text = "請先在上方登入原本的主站帳號。" + (enabled ? "已暫停同步。" : "");
            if (enabled) link = "書房同步待登入";
        } else if (wrongOwner) {
            text = "書房已綁定其他帳號或專案，請切回原主站帳號。";
            link = "書房同步已暫停";
        } else if (bookSyncNote) {
            text = bookSyncNote;
            link = "書房同步待確認";
        } else if (enabled) {
            const time = bookSyncState.checkedAt ? new Date(bookSyncState.checkedAt).toLocaleString("zh-TW",{hour12:false}) : "";
            text = bookWaitForLogin ? "請按「同步書房」重新核對這個帳號。" :
                dirty ? "有尚未同步的變更。" : "已開啟自動同步。";
            if (time) text += " 上次核對 " + time;
            link = bookWaitForLogin ? "書房同步待登入核對" : dirty ? "書房待同步" : "書房已同步";
        }
        status.textContent = text;
        const shortcut = document.querySelector("[data-library-sync]");
        if (shortcut) {
            shortcut.hidden = false;
            shortcut.textContent = link + " ›";
        }
        const row = document.getElementById("v11-data-library-status");
        if (row) row.textContent = enabled || paused || bookSyncProblem ? link + " · 完整備份另存" : "僅存於這台裝置";
        const now = document.querySelector('[data-book-sync="now"]');
        now.hidden = !signed || !ready;
        now.textContent = enabled ? "同步書房" : paused ? "恢復書房同步" : "開啟書房同步";
        now.disabled = Boolean(syncAction || blocked || wrongOwner || !navigator.onLine);
        const pause = document.querySelector('[data-book-sync="pause"]');
        pause.hidden = !enabled;
        pause.disabled = Boolean(syncAction || blocked || wrongOwner);
    }

    async function refreshBookSync({schedule=false} = {}) {
        const version = ++readingBooks;
        if (!window.LibraryStudio?.ready) return renderBookSync();
        // A status read finishing an older check can supersede the read started
        // by a local edit. Only the newest read may consume that edit's request.
        scheduleAfterBookRead ||= schedule;
        try {
            const info = window.LibraryCloud.inspect(await window.LibraryStudio.cloud.cloudSnapshot());
            if (version !== readingBooks) return;
            bookSyncState = info;
            bookSyncProblem = "";
            if (scheduleAfterBookRead && info.enabled) queueBookSync();
        } catch {
            if (version !== readingBooks) return;
            bookSyncState = null;
            bookSyncProblem = "書房資料或同步紀錄無法核對，請先重新開啟書房。";
        }
        scheduleAfterBookRead = false;
        renderBookSync();
    }
    function queueBookSync() {
        clearTimeout(bookTimer);
        if (bookWaitForLogin || !bookSyncState?.enabled || !syncConfigured() ||
            !navigator.onLine || !syncAccount || document.hidden || bookSyncState.owner?.userId !== syncAccount.id ||
            bookSyncState.owner?.origin !== syncClient?.origin) return;
        bookTimer = setTimeout(()=>void syncBooks("auto"),1000);
    }
    async function syncBooks(action) {
        const automatic = action === "auto";
        const db = window.LibraryStudio?.cloud;
        if (!db || !window.LibraryStudio.ready || !bookSyncState) return;
        if (syncAction) {
            if (automatic) queuedBooks = true;
            return;
        }
        if (automatic && (!bookSyncState.enabled || bookWaitForLogin || document.hidden)) return;
        if (action !== "pause" && (!syncConfigured() || !navigator.onLine || !syncAccount)) return renderBookSync();
        clearTimeout(bookTimer);
        bookSyncNote = "";
        syncAction = "books";
        renderSyncStatus();
        try {
            requireSyncWritable();
            const outcome = await navigator.locks.request("anime-tracker-cloud-sync",{ifAvailable:true},async lock => {
                if (!lock) return "busy";
                if (action === "pause") {
                    await window.LibraryCloud.pause(db,requireSyncWritable);
                    return "paused";
                }
                const {client,origin} = getSyncClient();
                const user = await verifiedSyncAccount(client);
                if (!user || user.id !== syncAccount?.id || queuedLoginCheck) {
                    queuedLoginCheck = true;
                    return "account";
                }
                const owner = {origin,userId:user.id};
                function guard(applying = false) {
                    requireSyncWritable();
                    if (queuedLoginCheck || syncAccount?.id !== user.id || new URL(window.ANIME_SYNC_CONFIG.supabaseUrl).origin !== origin ||
                        !navigator.onLine || pendingCodeLogin) throw Error("登入或連線已變更，請重新核對。");
                    if (applying && !db.canApply()) throw Error("書房仍有編輯或還原預覽，請處理完再同步。");
                }
                const verify = async()=>{
                    await requireSyncAccount(client,user);
                    guard();
                };
                const binding = await window.animeStorageVault.get(syncLibraryBindingKey);
                const consent = (local,cloud) => confirm("要開啟書房自動同步嗎？\n帳號 " + (user.email || user.id) +
                    "\n這台裝置　" + local + "\n雲端　" + cloud +
                    "\n會合併藏書、購買日期與實付金額、缺冊目標、書籤筆記及連結。登出後資料仍在本機，僅原帳號可同步。");
                const result = await window.LibraryCloud.synchronize({db,client,owner,binding,automatic,guard,verify,
                    consent,choose:window.LibraryCloud.choose});
                if (!automatic && ["uploaded","downloaded","current","merged"].includes(result)) bookWaitForLogin = false;
                return result;
            });
            bookSyncNote = ({conflict:"兩邊有不同修改，請按「同步書房」選擇要保留的內容。",
                cancelled:"已取消。兩邊資料仍保留。",retry:"書房持續更新，請稍後再同步。",
                busy:"另一分頁正在同步，請稍後再試。",account:"登入已變更，請重新核對。"})[outcome] || "";
        } catch (error) {
            const safe = /^(書房版本或內容|這台裝置已綁定|雲端尚未開通|未能核對書房|登入或連線已變更|書房仍有編輯|書房已在其他操作|書房資料超過|藏書同步資料不可)/u;
            bookSyncNote = error?.name === "QuotaExceededError" ? "空間不足，請先下載書房備份。" :
                safe.test(error?.message) ? error.message : "未完成書房同步，請檢查連線或登入後重試。";
        } finally {
            await refreshBookSync();
            syncAction = "";
            renderSyncStatus();
            resumeQueuedSync();
        }
    }

    let syncStatus = "";
    let syncProblem = "";
    const syncTimeoutMs = 15000;
    const syncLibraryBindingKey = "sync:local-library-v1";
    const syncAuthStorageKey = endpoint => "sb-" + endpoint.hostname.split(".")[0] + "-auth-token";

    let syncAccount = null;
    let syncUIReady = false;
    let syncAction = "";
    let syncCodeStep = false;
    let queuedAutoSync = false;
    let queuedLoginCheck = false;
    let offlineSyncTimer = null;
    // Some browsers restore navigator.onLine after an offline launch without
    // dispatching "online". Poll only this local flag on a visible offline sync page.
    function watchSyncReconnect() {
        clearTimeout(offlineSyncTimer);
        offlineSyncTimer = null;
        if (state.currentPage !== "sync" || document.hidden || navigator.onLine || !syncConfigured()) return;
        offlineSyncTimer = setTimeout(() => {
            if (state.currentPage !== "sync" || document.hidden) return;
            if (!navigator.onLine) return watchSyncReconnect();
            onlineState();
            syncReconnected();
        },2500);
    }
    function syncReconnected() {
        renderSyncStatus();
        if ((state.currentPage === "sync" || bookSyncState?.enabled) && !syncAccount) void showSyncLoginStatus();
        else queueBookSync();
    }
    const hasSyncEndpoint = () => Boolean(window.ANIME_SYNC_CONFIG?.supabaseUrl && window.ANIME_SYNC_CONFIG?.anonKey);
    const loginTimeout = "帳號核對逾時，請檢查連線後重試。";
    function syncConfigured() {
        return hasSyncEndpoint() && typeof window.supabase?.createClient === "function";
    }

    // Only bound identity reads. Never race a write or a consent dialog against a timer.
    async function checkWithDeadline(request) {
        let timer;
        try {
            return await Promise.race([request, new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(loginTimeout)),syncTimeoutMs);
            })]);
        } finally {
            clearTimeout(timer);
        }
    }
    async function verifiedSyncAccount(client) {
        const session = await checkWithDeadline(client.auth.getSession());
        if (session.error) throw session.error;
        if (!session.data?.session) return null;
        const {data,error} = await checkWithDeadline(client.auth.getUser());
        if (error) throw error;
        if (!data?.user?.id) return null;
        if (data.user.id !== session.data.session.user?.id) {
            pendingCodeLogin = null;
            throw Error("登入帳號已變更，請重新核對。");
        }
        return data.user;
    }

    // A delayed sign-out must never complete against a newly signed-in session.
    // Keep the SDK operation exclusive until it settles, even after a UI timeout.
    let activeAuthChange = null;
    async function syncFetch(input, options) {
        const change = activeAuthChange;
        const path = new URL(input.url || input,location.href).pathname;
        if (!change || !/\/auth\/v1\/(otp|verify|logout)$/.test(path)) return fetch(input,options);
        const signal = change.controller.signal;
        const response = await fetch(input,{...options,signal});
        // Buffer the short verification response before allowing the SDK to save
        // a session. A timeout or account change can also arrive after headers.
        if (path.endsWith("/verify")) await response.clone().arrayBuffer();
        // A transport may ignore abort and deliver a late response to the SDK.
        if (signal.aborted) throw new DOMException("Auth request cancelled","AbortError");
        return response;
    }

    async function submitAuthChange(action, send, email = "") {
        const change = {controller:new AbortController(), timedOut:false,email:email.toLowerCase()};
        activeAuthChange = change;
        const timer = setTimeout(() => {
            change.timedOut = true;
            change.controller.abort();
            waitForManualSyncAfterLogin = true;
            if (action === "logout") syncAccount = null;
            renderSyncStatus(action === "login"
                ? "寄信回覆逾時，登入信可能已寄出。請先查看信箱，再按「已有驗證碼」。"
                : action === "code" ? "驗證逾時。請重新核對登入，仍未登入再試一次。"
                : "登出回覆逾時，尚未確認是否登出。請重新核對登入。");
        },syncTimeoutMs);
        try {
            const {error} = await send();
            if (error) throw error;
            return !change.timedOut;
        } catch (error) {
            if (!change.timedOut) throw error;
            return false;
        } finally {
            clearTimeout(timer);
            activeAuthChange = null;
        }
    }

    // The SDK saves a session during verifyOtp, before the account lookup.
    // Keep it in this page until getUser confirms both the email and user ID.
    // Do not publish an unconfirmed login to a reload or to another tab.
    let pendingCodeLogin = null;
    function syncAuthStorage(storageKey) {
        return {
            getItem(key) {
                const saved = localStorage.getItem(key);
                const pending = pendingCodeLogin;
                if (saved !== null || key !== pending?.key) return saved;
                return pending.value;
            },
            removeItem(key) {
                if (pendingCodeLogin?.key === key) pendingCodeLogin = null;
                else localStorage.removeItem(key);
            },
            setItem(key,value) {
                const attempt = activeAuthChange;
                if (key === storageKey && attempt?.email) {
                    const owner = JSON.parse(value)?.user;
                    if (!owner?.id || owner.email?.toLowerCase() !== attempt.email) throw Error("登入信箱不符。");
                    if (attempt.controller.signal.aborted) throw new DOMException("Auth request cancelled","AbortError");
                    if (queuedLoginCheck || localStorage.getItem(key) !== null) {
                        queuedLoginCheck = true;
                        throw Error("登入帳號已變更。");
                    }
                    pendingCodeLogin = {key,value,id:owner.id,email:attempt.email};
                    return;
                }
                if (key === pendingCodeLogin?.key) throw Error("登入確認尚未完成。");
                localStorage.setItem(key,value);
            }
        };
    }

    async function confirmSyncLogin(client) {
        const pending = pendingCodeLogin;
        const user = await verifiedSyncAccount(client);
        if (!pending) return user;
        if (pendingCodeLogin !== pending || queuedLoginCheck || localStorage.getItem(pending.key) !== null) {
            pendingCodeLogin = null;
            queuedLoginCheck = true;
            return null;
        }
        pendingCodeLogin = null;
        if (user?.id !== pending.id || user.email?.toLowerCase() !== pending.email) {
            throw Error("登入信箱不符。");
        }
        localStorage.setItem(pending.key,pending.value);
        return user;
    }

    function getSyncClient() {
        const config = window.ANIME_SYNC_CONFIG;
        const endpoint = new URL(config.supabaseUrl);
        if (syncClient?.origin !== endpoint.origin) {
            // Keep the Supabase SDK’s default key so previously signed-in browsers still work.
            const storageKey = syncAuthStorageKey(endpoint);
            syncClient = {origin:endpoint.origin,client:window.supabase.createClient(config.supabaseUrl,config.anonKey,{auth:{storageKey,storage:syncAuthStorage(storageKey)},global:{fetch:syncFetch}})};
        }
        return syncClient;
    }

    async function showSyncLoginStatus(startup = false) {
        if (syncAction || !syncConfigured() || !navigator.onLine) return renderSyncStatus();
        const callback = startup && syncLoginCallback;
        if (callback === "expired") {
            const clean = new URL(location.href);
            clean.hash = "";
            history.replaceState(history.state,"",clean);
            renderSyncStatus("登入連結已過期。請回到有收藏的裝置重寄登入信。");
            return;
        }
        try {
            if (startup && !callback && state.currentPage !== "sync") {
                const endpoint = new URL(window.ANIME_SYNC_CONFIG.supabaseUrl);
                if (!localStorage.getItem(syncAuthStorageKey(endpoint))) return renderSyncStatus();
            }
            const {client} = getSyncClient();
            syncAction = "verify";
            renderSyncStatus("正在核對主站帳號…");
            if (callback) {
                const initialized = await checkWithDeadline(client.auth.initialize?.());
                if (initialized?.error) throw initialized.error;
            }
            const user = await confirmSyncLogin(client);
            if (queuedLoginCheck) return;
            syncAccount = user;
            if (user) queueBookSync();
            renderSyncStatus(user && callback ? "已登入此瀏覽器。看得到原收藏才按「立即同步」。若收藏在主畫面 App，請回原 App 重寄登入信，用驗證碼登入。"
                : user ? "已登入。請按「立即同步」核對收藏。" : "尚未登入。請用有收藏的帳號登入後再同步。");
        } catch (error) {
            if (queuedLoginCheck) return;
            syncAccount = null;
            renderSyncStatus(error?.message === loginTimeout ? loginTimeout :
                callback ? "登入未完成。請在原瀏覽器重新登入。" : "無法核對登入。請重試或重新登入。");
        } finally {
            syncAction = "";
            renderSyncStatus();
            resumeQueuedSync();
        }
    }

    function syncNotice() {
        if (window.animeSyncConfigUnavailable && !hasSyncEndpoint()) return "同步設定未載入，請連線後重試。收藏仍保存在這台裝置。";
        if (!hasSyncEndpoint()) return "尚未設定雲端同步。資料仍儲存在這個瀏覽器。";
        if (!syncConfigured()) return "同步工具未載入。連線後請重新載入，原有收藏已保留。";
        if (!navigator.onLine) return "目前離線。收藏保存在這台裝置，連線後可再同步。";
        return syncStatus || (syncAccount ? "已登入。請按「立即同步」核對收藏。" : "尚未登入。登入後即可立即同步。");
    }

    function renderSyncStatus(message, problem = "") {
        watchSyncReconnect();
        const box = document.getElementById("v11-sync-status");
        if (message) { syncStatus = message; syncProblem = problem; }
        document.getElementById("v11-sync-diagnostics")?.toggleAttribute("hidden",!syncProblem);
        const error = document.getElementById("v11-sync-error");
        if (error) error.textContent = syncProblem;
        if (box) box.textContent = syncNotice();
        const controls = document.getElementById("v11-sync-controls");
        if (controls) {
            const configured = syncConfigured();
            const signed = Boolean(syncAccount);
            const busy = Boolean(syncAction);
            const verifying = syncAction === "verify";
            const recovery = Boolean(activeAuthChange?.timedOut);
            const account = document.getElementById("v11-sync-account");
            account.hidden = !syncAccount?.email;
            account.textContent = syncAccount?.email ? " · " + syncAccount.email.replace(/^(.).*@/u,"$1•••@") : "";
            document.getElementById("v11-sync-signin").hidden = !configured || signed || verifying || recovery;
            const showSigned = configured && signed && !recovery;
            const bookRoute = state.currentPage === "sync" && state.navigationFragment === "book-sync-controls";
            const viewingBooks = showSigned && bookRoute;
            document.getElementById("book-sync-login").hidden = !bookRoute || showSigned || !configured;
            document.getElementById("book-sync-back").hidden = !bookRoute || showSigned;
            document.getElementById("v11-sync-signed").hidden = !showSigned || viewingBooks;
            document.getElementById("v11-sync-scope").hidden = !showSigned || viewingBooks;
            document.getElementById("book-sync-controls").hidden = !viewingBooks;
            box.hidden = viewingBooks;
            const verifyButton = controls.querySelector('[data-sync="verify"]');
            verifyButton.hidden = !configured || signed || verifying || recovery;
            const reload = controls.querySelector("[data-sync-reload]");
            reload.hidden = !recovery && (configured || !(hasSyncEndpoint() || window.animeSyncConfigUnavailable));
            reload.textContent = recovery ? "重新載入並核對登入" : "重新載入同步工具";
            reload.disabled = !navigator.onLine;
            controls.querySelector('[data-sync="sync"]').textContent = syncAction === "sync" ? "同步中…" : "立即同步";
            const emailField = document.getElementById("v11-sync-email");
            const codeField = document.getElementById("v11-sync-code");
            if (signed || !configured) {
                syncCodeStep = false;
                emailField.value = "";
                codeField.value = "";
            }
            document.getElementById("v11-sync-code-step").hidden = !syncCodeStep;
            controls.querySelector('[data-sync="enter-code"]').hidden = syncCodeStep;
            const send = controls.querySelector('[data-sync="login"]');
            send.classList.toggle("sync-quiet",syncCodeStep);
            send.textContent = syncAction === "login" ? "寄送中…" : syncCodeStep ? "重寄登入信" : "寄送登入信";
            controls.querySelector('[data-sync="code"]').textContent = syncAction === "code" ? "驗證中…" : "驗證並登入";
            for (const control of controls.querySelectorAll("[data-sync], #v11-sync-email, #v11-sync-code")) {
                control.disabled = busy || (!navigator.onLine && control.dataset.sync !== "sync") || Boolean(window.__ANIME_STARTUP_STORAGE__?.recoveryPending);
            }
            if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) box.textContent = "原始資料復原尚未完成，目前只能查看或匯出備份。";
        }
        renderDataStatus();
        renderBookSync();
    }
    function resumeQueuedSync() {
        if (queuedBooks) {
            queuedBooks = false;
            queueBookSync();
        }
        if (queuedLoginCheck) {
            queuedLoginCheck = false;
            if (navigator.onLine && syncConfigured()) {
                void showSyncLoginStatus();
                return;
            }
        }
        if (!queuedAutoSync) return;
        queuedAutoSync = false;
        requestAnimeAutoSync();
    }

    function readCloudBackup(payload) {
        const checked = V.validateBackup(payload);
        if (!checked.valid || checked.missing.length) throw Error("雲端備份格式無法核對。");
        const value = checked.normalized;
        V.requireCloudSyncIdentities(value);
        return { animeList:value[V.STORAGE_KEY], works:value.works, mangaReadHistory:value[V.MANGA_HISTORY_KEY],
            watchHistory:value.watchHistory, eventOverrides:value.eventOverrides, eventAnimeOverrides:value.eventAnimeOverrides,
            settings:value.settings, preferences:value.preferences, reminders:value.reminders };
    }

    function comparableCloudSnapshot(value) {
        if (value === null || typeof value !== "object") return JSON.stringify(value);
        if (Array.isArray(value)) return "[" + value.map(comparableCloudSnapshot).join(",") + "]";
        const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
        return "{" + keys.map(key => JSON.stringify(key) + ":" + comparableCloudSnapshot(value[key])).join(",") + "}";
    }

    function chooseCloudConflicts(conflicts,localWorks) {
        const choices = {};
        for (const conflict of conflicts) {
            const [,scope,type,id,group,field] = conflict.path;
            const novel = scope === "mediaEntries" && type === "novel" && group === "@fields";
            const volumes = novel && field === "volumes";
            const titles = novel && field === "title";
            const book = (volumes || titles) && localWorks?.flatMap(work => work.mediaEntries || [])
                .find(item => item.mediaType === "novel" && String(item.id) === String(id));
            const label = volumes || titles ? (titles ? "小說書名 · " : "小說閱讀冊數 · ") + String(book?.title || id).replace(/\s+/gu," ").slice(0,100)
                : conflict.path.map(String).join(" › ");
            const shown = side => {
                if (!side.present) return "無此欄位";
                if (titles && side.value?.title) return String(side.value.title).replace(/\s+/gu," ").slice(0,150);
                if (!volumes) return JSON.stringify(side.value);
                const total = Object.hasOwn(side.value,"totalVolumes") ? side.value.totalVolumes : side.value.volumes;
                return (side.value.currentVolume ?? 0) + "／" + (total ?? "未知") + " 冊";
            };
            const local = shown(conflict.local);
            const remote = shown(conflict.remote);
            const chosen = prompt(label + "\n1 保留此裝置：" + local + "\n2 保留雲端：" + remote, "");
            if (chosen !== "1" && chosen !== "2") return null;
            choices[conflict.id] = chosen === "1" ? "local" : "remote";
        }
        return choices;
    }

    function requireSyncWritable() {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) throw Error("資料仍在復原，目前暫停同步。");
    }

    const syncEmptyLibrary = {
        animeList:[],works:[],watchHistory:[],mangaReadHistory:[],
        eventOverrides:{},eventAnimeOverrides:{},settings:{eventSettings:{},filters:{},
            animeListSort:"watching-first",notificationPermissionAsked:false},
        preferences:{},reminders:{}
    };

    function sameCloudSnapshot(a,b) {
        if (!a || !b) return a === b;
        return comparableCloudSnapshot(V.cloudSyncComparablePayload(a)) === comparableCloudSnapshot(V.cloudSyncComparablePayload(b));
    }

    async function requireSyncAccount(client,user) {
        const active = await checkWithDeadline(client.auth.getSession());
        if (active.error || active.data?.session?.user?.id !== user.id) throw Error("登入帳號已變更，已停止同步。");
    }

    async function synchronizeCloud(client, clientId, user, automatic) {
        requireSyncWritable();
        const vault = window.animeStorageVault;
        const binding = await vault.get(syncLibraryBindingKey);
        let matchesBinding = binding?.origin === clientId && binding?.userId === user.id;
        // Do not bind an otherwise unused main collection to a different shelf account.
        const shelfOwner = await window.LibraryStore.cloudOwner(vault);
        if ((binding !== undefined && !matchesBinding) ||
            (shelfOwner && (shelfOwner.origin !== clientId || shelfOwner.userId !== user.id))) {
            return renderSyncStatus("這台裝置的收藏已綁定其他雲端帳號或專案。請使用原帳號同步，收藏仍保留在本機。");
        }
        const checkpointKey = "sync:revision-v1:" + clientId + ":" + user.id;
        const pendingKey = checkpointKey + ":pending";
        // A checkpoint and any interrupted write are useful only for the owner of this library.
        let checkpoint = matchesBinding ? await vault.get(checkpointKey) : undefined;
        let pending = matchesBinding ? await vault.get(pendingKey) : undefined;
        if (automatic && (!matchesBinding || (!checkpoint && !pending))) {
            return renderSyncStatus("首次同步請先開啟設定，核對這台裝置與雲端備份。");
        }
        let firstSyncConfirmed = Boolean(matchesBinding && (checkpoint || pending));
        const capture = () => {
            requireSyncWritable();
            const lastStoredAnime = checkpoint?.localPayload?.animeList ?? checkpoint?.payload?.animeList;
            return snapshot({persistedOnly:true,allowEmpty:!lastStoredAnime?.length});
        };
        const equalsRaw = (a,b) => comparableCloudSnapshot(a) === comparableCloudSnapshot(b);

        for (let attempt = 0; attempt < 3; attempt++) {
            const {data:cloud,error:readError} = await client.from("anime_tracker_payloads").select("revision,payload,last_mutation_id")
                .eq("user_id",user.id).abortSignal(AbortSignal.timeout(syncTimeoutMs)).maybeSingle();
            if (readError) throw readError;
            const revision = cloud ? Number(cloud.revision) : 0;
            if (!Number.isSafeInteger(revision) || (cloud && revision < 1) || (checkpoint && revision < checkpoint.revision)) {
                throw Error("雲端版本無法核對，已保留本機與雲端備份。");
            }
            const local = await window.withAnimeStorageWrite(capture,{hydrate:false});
            if (local == null) throw Error("本機收藏暫時無法讀取。");
            const remote = cloud ? readCloudBackup(cloud.payload) : null;
            const pristine = !checkpoint && sameCloudSnapshot(local,syncEmptyLibrary);
            if (!firstSyncConfirmed) {
                const details = remote ? pristine ? "將下載雲端備份到這台裝置。" : "找到雲端備份，將先比對兩邊收藏。"
                    : "目前沒有雲端備份，將以這台裝置建立。";
                const owner = user.email || user.id;
                if (!confirm("將這台裝置的收藏綁定到 " + clientId + " 的 " + owner + "。" + details
                    + " 登出後收藏仍在本機，只有原帳號能同步。要開始同步嗎？")) {
                    return renderSyncStatus("已取消首次同步。");
                }
                firstSyncConfirmed = true;
            }
            if (!remote && pristine) return renderSyncStatus("本機及雲端皆無收藏。加入作品後即可同步。");

            const pendingWasSaved = pending && cloud && revision === pending.expectedRevision + 1
                && (cloud.last_mutation_id === pending.mutationId
                    || (cloud.last_mutation_id === undefined && equalsRaw(cloud.payload,pending.backup)));
            const remoteBaseline = pendingWasSaved ? remote : checkpoint?.payload ?? null;
            const localBaseline = pendingWasSaved ? pending.localPayload : checkpoint?.localPayload ?? remoteBaseline;
            const localUnchanged = localBaseline !== null && sameCloudSnapshot(local,localBaseline);
            const sameRemoteRevision = !pendingWasSaved && checkpoint?.revision === revision
                && remoteBaseline !== null && sameCloudSnapshot(remote,remoteBaseline);

            // A read-only sync must never republish changes from local migrations or mirror fields.
            const downloadOnly = remote && (pristine || localUnchanged || sameCloudSnapshot(local,remote));
            let merge = !remote ? {payload:local,conflicts:[]} : downloadOnly ? {payload:remote,conflicts:[]}
                : V.mergeCloudPayloadThreeWay(remoteBaseline,local,remote,{localBaseline});
            if (merge.conflicts.length) {
                if (automatic) return renderSyncStatus("兩邊修改了同一資料。請按「立即同步」處理衝突。");
                const resolutions = chooseCloudConflicts(merge.conflicts,local.works);
                if (!resolutions) return renderSyncStatus("同步尚未完成。兩邊資料仍保留。");
                merge = V.mergeCloudPayloadThreeWay(remoteBaseline,local,remote,{resolutions,localBaseline});
                if (merge.conflicts.length) throw Error("仍有資料衝突需要處理。");
            }

            const merged = merge.payload;
            const upload = !remote || (!downloadOnly && !sameCloudSnapshot(merged,remote));
            const apply = !(downloadOnly && sameRemoteRevision) && !sameCloudSnapshot(merged,local);
            const settingsWrites = importedSettingsWrites(merged.settings || {},merged.preferences);
            importedSettingsWrites(local.settings || {},local.preferences);
            const verified = await checkWithDeadline(client.auth.getUser());
            if (verified.error) throw verified.error;
            if (verified.data?.user?.id !== user.id) throw Error("登入帳號已變更，已停止同步。");

            const result = await window.withAnimeDurableStorageWrite(async commit => {
                await requireSyncAccount(client,user);
                // Compare the actual stored snapshot; a concurrent edit must cause a fresh read and merge.
                if (!equalsRaw(capture(),local)) return null;
                if (!matchesBinding) {
                    requireSyncWritable();
                    await vault.put(syncLibraryBindingKey,{origin:clientId,userId:user.id});
                    matchesBinding = true;
                }
                let savedRevision = revision;
                let remoteAccepted = remote;
                if (upload) {
                    requireSyncWritable();
                    if (pending?.expectedRevision !== revision || !pending?.mutationId
                        || !equalsRaw(pending.localPayload,local) || !sameCloudSnapshot(readCloudBackup(pending.backup),merged)) {
                        const backup = V.createBackup(merged,{preserveStoredRecords:true});
                        V.requireCloudSyncIdentities(backup);
                        pending = {expectedRevision:revision,mutationId:crypto.randomUUID(),backup,localPayload:local};
                        await vault.put(pendingKey,pending);
                    }
                    const {data,error} = await client.rpc("anime_tracker_compare_and_save",{
                        expected_user_id:user.id,expected_revision:revision,incoming_payload:pending.backup,mutation_id:pending.mutationId
                    }).abortSignal(AbortSignal.timeout(syncTimeoutMs));
                    if (error) throw error;
                    if (data?.status === "conflict") return null;
                    savedRevision = Number(data?.revision);
                    if (data?.status !== "saved" || savedRevision !== revision + 1) throw Error("雲端寫入結果無法核對。");
                    remoteAccepted = readCloudBackup(pending.backup);
                }
                requireSyncWritable();
                let localAccepted = local;
                if (apply) {
                    await requireSyncAccount(client,user);
                    if (!pristine) await createRestorePoint("雲端同步前自動還原點");
                    if (!equalsRaw(capture(),local)) return null;
                    const localProjection = local.works.length ? V.preserveCloudDownloadWorkIds(merged,local) : merged;
                    await applyImportedData(localProjection,(writes,originalList) => {
                        // A view setting may change while the durable commit releases its journal.
                        // The checkpoint must reflect the writes we applied, not that newer edit.
                        const projectedWrites = new Map(writes.map(({key,value}) => [key,value]));
                        localAccepted = snapshot({persistedOnly:true,allowEmpty:true,projectedWrites});
                        return commit(writes,originalList);
                    },settingsWrites,{cloudSync:true});
                }
                requireSyncWritable();
                if (!checkpoint?.localPayload || checkpoint.revision !== savedRevision
                    || !equalsRaw(checkpoint.payload,remoteAccepted) || !equalsRaw(checkpoint.localPayload,localAccepted)) {
                    const next = {revision:savedRevision,payload:remoteAccepted,localPayload:localAccepted};
                    await vault.put(checkpointKey,next);
                    checkpoint = next;
                }
                if (pending) {
                    await vault.remove(pendingKey).catch(() => {});
                    pending = undefined;
                }
                if (!equalsRaw(capture(),localAccepted)) return null;
                return upload ? "已儲存雲端變更" : apply ? "已下載雲端備份" : "雙方資料一致";
            });
            if (result === null) continue;
            return renderSyncStatus("同步完成 · " + result);
        }
        return renderSyncStatus("資料在同步時再次更新，請稍後重試。兩邊資料仍保留。");
    }

    function revealEmailCode() {
        requestAnimationFrame(() => {
            if (!syncCodeStep || state.currentPage !== "sync" || document.hidden) return;
            const block = document.getElementById("v11-sync-code-step");
            if (!block.getClientRects().length) return;
            const rect = block.getBoundingClientRect();
            const nav = document.querySelector(".v11-nav").getBoundingClientRect();
            const bottom = window.visualViewport?.height || window.innerHeight;
            if (rect.bottom > bottom - 8 || rect.top < nav.bottom) {
                const status = document.getElementById("v11-sync-status").getBoundingClientRect();
                const offset = rect.bottom - status.top <= bottom - nav.bottom - 16 ? status.top : rect.top;
                window.scrollTo({top:window.scrollY + offset - nav.bottom - 8,behavior:"instant"});
            }
        });
    }

    async function handleSync(action, {automatic = false} = {}) {
        if (automatic && waitForManualSyncAfterLogin) return;
        if (syncAction) {
            if (automatic) queuedAutoSync = true;
            return;
        }
        if (!syncConfigured() || !navigator.onLine) return renderSyncStatus();
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return renderSyncStatus("原始資料復原尚未完成，目前只能查看或匯出備份。");
        if (action === "verify") return showSyncLoginStatus();
        if (action === "sync" && pendingCodeLogin) return renderSyncStatus("請先重新核對登入。");
        if (action === "enter-code" && !syncAccount) {
            syncCodeStep = true;
            renderSyncStatus("請輸入收信的信箱和最新一封信的驗證碼。");
            document.getElementById(document.getElementById("v11-sync-email").value ? "v11-sync-code" : "v11-sync-email").focus();
            return;
        }
        if (!["sync","login","logout","code"].includes(action)) return;
        if (syncAccount && (action === "code" || action === "login")) return;
        syncAction = action;
        try {
            const {client,origin:clientId} = getSyncClient();
            if (action === "login" || action === "code") {
                const field = document.getElementById("v11-sync-email");
                const email = field.value.trim();
                if (!email || !field.validity.valid) return renderSyncStatus("請輸入有效的信箱。");
                const codeField = document.getElementById("v11-sync-code");
                waitForManualSyncAfterLogin = true;
                if (action === "code") {
                    const token = codeField.value.trim();
                    codeField.value = "";
                    if (!/^[0-9]{6,10}$/.test(token)) return renderSyncStatus("請輸入登入信中的數字驗證碼。");
                    renderSyncStatus("正在驗證登入…");
                    const existing = await checkWithDeadline(client.auth.getSession());
                    if (existing.error) throw existing.error;
                    if (existing.data?.session || queuedLoginCheck) {
                        queuedLoginCheck = true;
                        return;
                    }
                    const accepted = await submitAuthChange("code",() => client.auth.verifyOtp({email,token,type:"email"}),email)
                        .catch(error => {
                            if (error?.status === 429) {
                                renderSyncStatus("驗證次數過多，請稍後再試。");
                            } else if (error?.code === "otp_expired" || [400,403,422].includes(error?.status)) {
                                renderSyncStatus("驗證碼錯誤、已使用或已過期。請核對最新一封信，必要時重寄。");
                            } else throw error;
                            return false;
                        });
                    if (!accepted || queuedLoginCheck) return;
                    const user = await confirmSyncLogin(client);
                    if (queuedLoginCheck) return;
                    if (!user?.email || user.email.toLowerCase() !== email.toLowerCase()) {
                        return renderSyncStatus("無法核對登入信箱。請重新核對登入。");
                    }
                    syncAccount = user;
                    bookWaitForLogin = true;
                    bookSyncNote = "";
                    return renderSyncStatus("已登入。請按「立即同步」核對收藏。");
                }
                codeField.value = "";
                pendingCodeLogin = null;
                renderSyncStatus("正在寄送登入信…");
                const redirect = new URL(location.href);
                redirect.search = "";
                redirect.hash = "";
                const sent = await submitAuthChange("login",() =>
                    client.auth.signInWithOtp({email,options:{emailRedirectTo:redirect.href}}));
                if (!sent || queuedLoginCheck) return;
                syncCodeStep = true;
                renderSyncStatus(syncStandalone ? "登入信已寄出。別點連結，回原 App 輸入驗證碼。" : "登入信已寄出。請回到這裡輸入驗證碼。");
                return revealEmailCode();
            }
            if (action === "logout") {
                renderSyncStatus("正在登出…");
                if (!await submitAuthChange("logout",() => client.auth.signOut())) return;
                syncAccount = null;
                bookWaitForLogin = true;
                bookSyncNote = "";
                return renderSyncStatus("已登出。收藏仍在這台裝置。");
            }
            renderSyncStatus("正在核對本機與雲端版本…");
            const user = await verifiedSyncAccount(client);
            if (queuedLoginCheck) return renderSyncStatus("帳號狀態已更新，請重新核對。");
            syncAccount = user;
            if (!user) return renderSyncStatus("尚未登入，收藏保存在這台裝置。");
            if (!automatic) waitForManualSyncAfterLogin = false;
            return await navigator.locks.request("anime-tracker-cloud-sync",{ifAvailable:true},lock => {
                if (!lock) return renderSyncStatus("其他分頁正在同步，請稍後再試。");
                return synchronizeCloud(client,clientId,user,automatic);
            });
        } catch (error) {
            if (error?.message === loginTimeout) return renderSyncStatus(loginTimeout);
            if (action === "code") {
                return renderSyncStatus("登入尚未確認。請檢查連線後重新核對登入。");
            }
            if (action === "login") return renderSyncStatus(error?.status === 429
                ? "寄信次數過多，請先查看信箱或稍後再試。" : "登入信未能寄出。請確認信箱或稍後再試。");
            if (action === "sync" && [401,403].includes(error?.status)) syncAccount = null;
            if (action === "logout") return renderSyncStatus("登出未完成，請稍後再試。");
            renderSyncStatus("尚未完成同步。資料仍保留在這台裝置。",String(error?.message || error));
        } finally {
            syncAction = "";
            renderSyncStatus();
            resumeQueuedSync();
        }
    }

    function refreshV11(){renderCurrentlyWatching();renderReminders();renderStats();if(!document.querySelector('[data-v11-page-group="planner"]')?.hidden)renderCalendar();window.LibraryStudio?.publicationChanged();}
    window.exportData = exportBackup;
    window.importData = readImport;
    window.openAnimeDetail = openAnimeDetail;
    window.navigateLibraryPage = navigatePage;
    window.showAnimeDetailModal = showDetailModal;
    window.addEventListener("anime:event-day-changed", () => {
        if (state.currentPage === "planner") renderCalendar();
        if (state.currentPage === "anime" && state.filters.hasEvents === true) renderList();
        const modal = document.getElementById("v11-detail-modal");
        const activities = modal?.querySelector("[data-v11-detail-activities]");
        const animeId = modal?.querySelector("#v11-detail-form")?.dataset.id;
        if (modal && !modal.hidden && activities && animeId) {
            activities.innerHTML = animeDetailActivities(animeId,activities.querySelector("details")?.open);
        }
    });

    window.refreshMangaSchedulePages = refreshMangaSchedulePages;
    window.refreshV11 = refreshV11;
    window.refreshAnimeDetailPoster = refreshAnimeDetailPoster;
    window.refreshAnimeDetailProgress = refreshAnimeDetailProgress;
    if (window.getAnimeStartupStoredItem) refreshLocalSettings();
    addShell(); renderList(); refreshV11();
    const syncCodeField = document.getElementById("v11-sync-code");
    document.getElementById("v11-sync-email").addEventListener("input",() => {
        pendingCodeLogin = null;
        syncCodeField.value = "";
    });
    syncCodeField.addEventListener("keydown",event => {
        if (event.key !== "Enter" || event.isComposing || event.repeat) return;
        event.preventDefault();
        document.querySelector('[data-sync="code"]').click();
    });
    window.addEventListener("pagehide",() => {
        pendingCodeLogin = null;
        syncCodeField.value = "";
    });
    const syncStandalone = navigator.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
    if (syncStandalone) {
        document.getElementById("v11-sync-code-guide").textContent = "主畫面 App 請用驗證碼登入。別點信中連結，以免開到其他瀏覽器。";
    }
    window.addEventListener("anime:library-ready",()=>void refreshBookSync({schedule:true}));
    window.addEventListener("anime:books-checkpoint",()=>void refreshBookSync());
    window.addEventListener("anime:books-changed",()=>{
        bookSyncNote = "";
        void refreshBookSync({schedule:true});
    });
    document.addEventListener("visibilitychange",()=>{ if (!document.hidden) queueBookSync(); });
    syncUIReady = true;
    void showSyncLoginStatus(true);
    window.addEventListener("offline", () => renderSyncStatus());
    window.addEventListener("online", syncReconnected);
    document.addEventListener("visibilitychange", () => {
        if (document.hidden || state.currentPage !== "sync") return watchSyncReconnect();
        renderSyncStatus();
        if (navigator.onLine && !syncAccount && !syncStatus) void showSyncLoginStatus();
    });
    window.addEventListener("storage", event => {
        if (!hasSyncEndpoint() || event.key !== syncAuthStorageKey(new URL(window.ANIME_SYNC_CONFIG.supabaseUrl))) return;
        // Another tab may have completed the email link, or signed out.
        pendingCodeLogin = null;
        if (event.newValue && !syncAccount) waitForManualSyncAfterLogin = true;
        if (!event.newValue || !syncAccount) bookWaitForLogin = true;
        if (syncAction === "books") document.getElementById("book-sync-conflict")?.close("cancel");
        if (syncAction === "logout" || syncAction === "code") activeAuthChange?.controller.abort();
        if (syncAction) queuedLoginCheck = true;
        else void showSyncLoginStatus();
    });
    requestAnimeAutoSync();
    document.addEventListener("visibilitychange",() => { if (!document.hidden) requestAnimeAutoSync(); });
    document.documentElement.dataset.animeUiRelease = "series-storage-integration-49";
    void window.recoverAnimeCovers?.();
    void window.recoverAnimeSeriesMetadata?.();
})();


/* Appearance belongs to this browser and is separate from collection storage. */
(function initAppearance() {
    "use strict";
    const dialog = document.getElementById("appearance-dialog");
    const launch = document.querySelector(".appearance-launch");
    if (!dialog || !launch) return;

    const root = document.documentElement;
    const choices = [...dialog.querySelectorAll("[data-preview-theme]")];
    const presets = new Set(choices.map(button => button.dataset.previewTheme).filter(id => id !== "photo"));
    const photoChoice = choices.find(button => button.dataset.previewTheme === "photo");
    const controls = document.getElementById("appearance-photo-controls");
    const fileInput = dialog.querySelector("#appearance-file");
    const remove = dialog.querySelector("[data-appearance-remove]");
    const slider = dialog.querySelector("#appearance-dim");
    const dimLabel = dialog.querySelector("output");
    const status = dialog.querySelector(".appearance-status");
    const close = dialog.querySelector("[data-appearance-close]");
    const dbName = "anime-appearance-v1";
    const cacheKey = "anime_tracker_appearance_theme";
    const maxFile = 24 * 1024 * 1024;
    const maxImage = 2 * 1024 * 1024;
    const defaults = {theme:"midnight",preset:"midnight",dim:55,photo:null,revision:""};

    let current = defaults;
    let opening;
    let renderedPhotoId;
    let photoUrl;
    let busy = false;
    let reading = 0;
    let needsRefresh = false;
    let dimPointer = null;
    let dimTimer;
    let channel;
    try { channel = new BroadcastChannel(dbName); } catch { /* Re-read on returning to the page. */ }

    function normalize(record) {
        const preset = presets.has(record?.preset) ? record.preset : defaults.preset;
        const bytes = record?.photo?.bytes;
        const jpeg = bytes instanceof ArrayBuffer && bytes.byteLength >= 3 && bytes.byteLength <= maxImage
            && new Uint8Array(bytes,0,3).every((byte,index) => byte === [0xff,0xd8,0xff][index]);
        const photo = jpeg && /^[a-z0-9-]{1,64}$/u.test(record?.photo?.id || "") ? record.photo : null;
        const theme = record?.theme === "photo" && photo ? "photo" : preset;
        const dim = Number.isInteger(record?.dim) && record.dim >= 30 && record.dim <= 75 ? record.dim : defaults.dim;
        const revision = typeof record?.revision === "string" ? record.revision : defaults.revision;
        return {theme,preset,dim,photo,revision};
    }

    function openDatabase() {
        if (!opening) {
            opening = new Promise((resolve,reject) => {
                const request = indexedDB.open(dbName,1);
                request.onupgradeneeded = () => request.result.createObjectStore("appearance");
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result;
                    db.onversionchange = () => { db.close(); opening = undefined; };
                    resolve(db);
                };
            }).catch(error => { opening = undefined; throw error; });
        }
        return opening;
    }

    async function readOrUpdate(update) {
        const db = await openDatabase();
        return new Promise((resolve,reject) => {
            const tx = db.transaction("appearance",update ? "readwrite" : "readonly");
            const store = tx.objectStore("appearance");
            const request = store.get("current");
            let result, failure;
            request.onsuccess = () => {
                const stored = normalize(request.result);
                if (!update) { result = stored; return; }
                try {
                    result = {...update(stored),revision:crypto.randomUUID()};
                    store.put(result,"current");
                } catch (error) { failure = error; tx.abort(); }
            };
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(failure || tx.error || Error("Appearance storage was interrupted"));
        });
    }

    function showPhotoControls(open) {
        controls.hidden = !open;
        photoChoice.setAttribute("aria-expanded",String(open));
    }

    function drawDim(value) {
        root.style.setProperty("--appearance-dim",String(value / 100));
        dimLabel.value = value + "%";
    }

    function render(record) {
        const previousUrl = photoUrl;
        if (record.photo?.id !== renderedPhotoId) {
            renderedPhotoId = record.photo?.id;
            photoUrl = record.photo ? URL.createObjectURL(new Blob([record.photo.bytes],{type:"image/jpeg"})) : undefined;
        }
        current = record;
        root.dataset.animeTheme = record.theme;
        root.toggleAttribute("data-has-appearance-photo",Boolean(photoUrl));
        if (photoUrl) root.style.setProperty("--appearance-photo",'url("' + photoUrl + '")');
        else root.style.removeProperty("--appearance-photo");
        if (previousUrl && previousUrl !== photoUrl) URL.revokeObjectURL(previousUrl);
        for (const button of choices) button.setAttribute("aria-pressed",String(button.dataset.previewTheme === record.theme));
        slider.value = String(record.dim);
        drawDim(record.dim);
        if (record.theme === "photo" && dialog.open) showPhotoControls(true);
        updateControlState();
    }

    function updateControlState() {
        for (const button of choices) button.disabled = busy;
        dialog.setAttribute("aria-busy",String(busy));
        fileInput.disabled = busy;
        slider.disabled = busy || !current.photo || current.theme !== "photo";
        remove.hidden = !current.photo;
        remove.disabled = busy;
        dialog.querySelector(".appearance-upload span").textContent = current.photo ? "更換照片" : "選擇照片";
    }

    function say(message) { status.textContent = message; }

    async function refresh() {
        if (busy) { needsRefresh = true; return; }
        const turn = ++reading;
        try {
            const saved = await readOrUpdate();
            if (turn === reading) render(saved);
        } catch {
            if (turn === reading && dialog.open) say("目前無法讀取外觀設定。");
        }
    }

    async function apply(update, success, task) {
        if (busy) return;
        const opener = document.activeElement;
        busy = true;
        ++reading;
        updateControlState();
        say(task ? "正在處理照片…" : "");
        try {
            const before = task ? await readOrUpdate() : null;
            const newPhoto = task ? await task() : undefined;
            const result = await readOrUpdate(stored => {
                if (before && before.revision !== stored.revision) {
                    throw new PhotoError("外觀已在另一個分頁變更，請重新選擇照片。");
                }
                return update(stored,newPhoto);
            });
            render(result);
            try { localStorage.setItem(cacheKey,result.preset); } catch { /* The database remains the source of truth. */ }
            channel?.postMessage("changed");
            say(success);
        } catch (error) {
            render(current);
            say(error instanceof PhotoError ? error.message : "外觀未儲存。請確認瀏覽器可使用裝置儲存空間。");
        } finally {
            busy = false;
            updateControlState();
            if (dialog.open && dialog.contains(opener) && !opener.hidden && !opener.disabled
                && (document.activeElement === document.body || document.activeElement === dialog)) {
                opener.focus({preventScroll:true});
            }
            if (needsRefresh) { needsRefresh = false; void refresh(); }
        }
    }

    class PhotoError extends Error {}

    function rasterType(bytes) {
        const starts = (...signature) => signature.every((byte,index) => bytes[index] === byte);
        const part = (a,b) => String.fromCharCode(...bytes.slice(a,b));
        if (starts(0xff,0xd8,0xff)) return "image/jpeg";
        if (starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)) return "image/png";
        if (part(0,4) === "RIFF" && part(8,12) === "WEBP") return "image/webp";
        if (part(4,8) === "ftyp") {
            const brands = [part(8,12)];
            for (let start = 16; start + 4 <= bytes.length; start += 4) brands.push(part(start,start + 4));
            if (brands.some(brand => brand === "avif" || brand === "avis")) return "image/avif";
            if (brands.some(brand => ["heic","heix","hevc","hevx","mif1","msf1"].includes(brand))) return "image/heic";
        }
        return "";
    }

    async function preparePhoto(file) {
        if (file.size > maxFile) throw new PhotoError("照片太大，請選擇 24 MB 以下的照片。");
        const type = rasterType(new Uint8Array(await file.slice(0,64).arrayBuffer()));
        if (!type) throw new PhotoError("請選擇 JPEG、PNG、WebP、AVIF 或此瀏覽器可開啟的 HEIC 照片。");
        const sourceUrl = URL.createObjectURL(file.slice(0,file.size,type));
        const image = new Image();
        let canvas;
        try {
            image.src = sourceUrl;
            try { await image.decode(); }
            catch { throw new PhotoError("無法開啟這張照片，請試試 JPEG 或 PNG。"); }
            if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 60_000_000) {
                throw new PhotoError("照片解析度過大，請縮小後再選擇。");
            }
            const scale = Math.min(1,1600 / Math.max(image.naturalWidth,image.naturalHeight));
            canvas = document.createElement("canvas");
            canvas.width = Math.max(1,Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1,Math.round(image.naturalHeight * scale));
            const context = canvas.getContext("2d");
            context.fillStyle = "#101426";
            context.fillRect(0,0,canvas.width,canvas.height);
            context.drawImage(image,0,0,canvas.width,canvas.height);
            const jpeg = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",0.84));
            if (!jpeg || jpeg.type !== "image/jpeg" || !jpeg.size || jpeg.size > maxImage) {
                throw new PhotoError("無法調整照片大小，請試試較小的照片。");
            }
            // Some WebKit stores cannot commit a Blob backed by the canvas encoder.
            return {id:crypto.randomUUID(),bytes:await jpeg.arrayBuffer()};
        } finally {
            URL.revokeObjectURL(sourceUrl);
            if (canvas) { canvas.width = 1; canvas.height = 1; }
        }
    }

    launch.addEventListener("click",() => {
        if (dialog.open) return;
        say("");
        showPhotoControls(current.theme === "photo");
        dialog.showModal();
        close.focus({preventScroll:true});
        void refresh();
    });
    close.addEventListener("click",() => dialog.close());
    dialog.addEventListener("close",() => launch.focus({preventScroll:true}));
    dialog.addEventListener("keydown",event => {
        if (event.key === "Escape") event.stopPropagation();
    });
    dialog.querySelector(".appearance-grid").addEventListener("click",event => {
        const button = event.target.closest("[data-preview-theme]");
        if (!button || busy) return;
        const theme = button.dataset.previewTheme;
        if (theme === "photo") {
            showPhotoControls(true);
            controls.scrollIntoView({block:"nearest"});
            if (!current.photo) {
                say("");
                fileInput.focus({preventScroll:true});
                return;
            }
            if (current.theme !== "photo") {
                void apply(stored => ({...stored,theme:stored.photo ? "photo" : stored.preset}),"已套用自訂照片。");
            } else fileInput.focus({preventScroll:true});
            return;
        }
        showPhotoControls(false);
        if (current.theme !== theme) void apply(stored => ({...stored,theme,preset:theme}),"已套用「" + button.querySelector("strong").textContent + "」。");
    });
    fileInput.addEventListener("change",() => {
        const file = fileInput.files[0];
        fileInput.value = "";
        if (!file) return;
        void apply((stored,photo) => ({...stored,theme:"photo",photo}),"已套用照片。",() => preparePhoto(file));
    });
    remove.addEventListener("click",async () => {
        await apply(stored => ({...stored,photo:null,theme:stored.preset}),"已移除照片。");
        if (dialog.open && !current.photo) fileInput.focus();
    });
    function commitDim() {
        clearTimeout(dimTimer);
        const value = Number(slider.value);
        if (busy || value === current.dim || current.theme !== "photo") return;
        void apply(stored => stored.theme === "photo" ? {...stored,dim:value} : stored,"已儲存背景遮罩。");
    }

    slider.addEventListener("pointerdown",event => {
        dimPointer = event.pointerId;
        clearTimeout(dimTimer);
    });
    const finishDim = event => {
        if (event.pointerId !== dimPointer) return;
        dimPointer = null;
        // A touch on a WebKit range control can finish without a change event.
        queueMicrotask(commitDim);
    };
    window.addEventListener("pointerup",finishDim,true);
    window.addEventListener("pointercancel",finishDim,true);
    slider.addEventListener("input",() => {
        drawDim(Number(slider.value));
        clearTimeout(dimTimer);
        if (dimPointer === null) dimTimer = setTimeout(commitDim,180);
    });
    slider.addEventListener("change",() => { if (dimPointer === null) commitDim(); });
    if (channel) channel.onmessage = () => { void refresh(); };
    document.addEventListener("visibilitychange",() => { if (!document.hidden) void refresh(); });
    window.addEventListener("pageshow",() => { void refresh(); });
    updateControlState();
    void refresh();
})();
