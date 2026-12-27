(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.AnimeTrackerV11 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const SCHEMA_VERSION = 11;
    const STORAGE_KEY = "anime_list_v8_8";
    const HISTORY_KEY = "anime_tracker_watch_history_v1";
    const WATCH_RESET_UNDO_KEY = "anime_tracker_watch_history_reset_undo_v1";
    const RESTORE_KEY = "anime_tracker_restore_points_v1";
    const SETTINGS_KEY = "anime_tracker_settings_v11";
    const WORKS_KEY = "anime_tracker_works_v1";
    const MANGA_HISTORY_KEY = "manga_read_history_v1";
    const TOMBSTONE_DAYS = 30;

    const QUOTA_ARCHIVE_KEYS = [
        RESTORE_KEY, "anime_tracker_legacy_identity_recovery_backup_v1", "anime_tracker_duplicate_migration_backup_v1",
        "anime_tracker_duplicate_migration_backup_v2", "anime_tracker_title_series_migration_backup_v1"
    ];

    function createAnimeStorageVault(database) {
        let opened;
        function open() {
            if (!database) return Promise.reject(new Error("本機備份資料庫無法開啟。"));
            if (!opened) opened = new Promise((resolve, reject) => {
                const request = database.open("anime-tracker-storage-vault-v1", 1);
                request.onupgradeneeded = () => request.result.createObjectStore("entries");
                request.onsuccess = () => {
                    const db = request.result;
                    db.onversionchange = () => { db.close(); opened = null; };
                    resolve(db);
                };
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error("本機備份資料庫正由另一個分頁使用。"));
            }).catch(error => { opened = null; throw error; });
            return opened;
        }
        async function request(mode, operation) {
            const db = await open();
            return new Promise((resolve, reject) => {
                const tx = mode === "readwrite" ? db.transaction("entries", mode, { durability:"strict" }) : db.transaction("entries", mode);
                const action = operation(tx.objectStore("entries"));
                tx.oncomplete = () => resolve(action.result);
                tx.onabort = () => reject(tx.error || action.error || new Error("本機備份資料庫寫入失敗。"));
            });
        }
        // Related records must share one transaction, including the reads used
        // for compare-and-set. IndexedDB completes the requests in queue order.
        async function transact(keys, transform) {
            if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length) throw Error("本機資料鍵無效。");
            const db = await open();
            return new Promise((resolve, reject) => {
                const tx = transform ? db.transaction("entries", "readwrite", { durability:"strict" })
                    : db.transaction("entries", "readonly");
                const store = tx.objectStore("entries");
                const lookups = keys.map(key => store.get(key));
                let value, callbackError;
                lookups[lookups.length - 1].onsuccess = () => {
                    try {
                        const current = lookups.map(request => request.result);
                        value = transform ? transform(...current) : current;
                        if (!Array.isArray(value) || value.length !== keys.length) throw Error("本機資料筆數不符。");
                        for (let i = 0; i < keys.length; i++) {
                            if (value[i] !== current[i]) store.put(value[i],keys[i]);
                        }
                    } catch (error) {
                        callbackError = error;
                        tx.abort();
                    }
                };
                tx.oncomplete = () => resolve(value);
                tx.onabort = () => reject(callbackError || tx.error || new Error("本機備份資料庫寫入失敗。"));
            });
        }
        return {
            get:key => request("readonly", store => store.get(key)),
            update:async (key,transform) => (await transact([key],current => [transform(current)]))[0],
            getMany:keys => transact(keys),
            updateMany:(keys,transform) => transact(keys,transform),
            keys:() => request("readonly", store => store.getAllKeys()),
            put:(key, value) => request("readwrite", store => store.put(value, key)),
            remove:key => request("readwrite", store => store.delete(key))
        };
    }

    async function archiveAnimeStorageBackups(storage, vault, makeId) {
        for (const key of QUOTA_ARCHIVE_KEYS) {
            const raw = storage.getItem(key);
            if (raw === null) continue;
            let archive = "legacy:" + key;
            const previous = await vault.get(archive);
            if (previous !== undefined && previous.raw !== raw) archive += ":" + makeId();
            if (previous?.raw !== raw) await vault.put(archive, { key, raw });
            const saved = await vault.get(archive);
            if (saved?.key !== key || saved.raw !== raw || storage.getItem(key) !== raw) {
                throw new Error("舊備份尚未完整封存，原資料已保留。");
            }
            storage.removeItem(key);
        }
    }

    function getAnimeStorageFootprint(storage) {
        const entries = [];
        for (let index = 0; index < storage.length; index++) {
            const key = storage.key(index);
            if (key !== null) entries.push({ key, bytes:2 * (key.length + (storage.getItem(key)?.length || 0)) });
        }
        return { total:entries.reduce((sum, entry) => sum + entry.bytes, 0),
            entries:entries.sort((a,b) => b.bytes - a.bytes) };
    }

    const iso = value => {
        const date = value ? new Date(value) : new Date();
        return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
    };
    const numberOr = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
    const arrayOf = value => Array.isArray(value) ? value.filter(Boolean) : value ? [value] : [];
    const uuid = () => globalThis.crypto?.randomUUID?.() || `anime-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const normalizeText = value => String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "");
    const stableHash = value => { let hash = 2166136261; for (const char of String(value)) { hash ^= char.codePointAt(0); hash = Math.imul(hash, 16777619); } return (hash >>> 0).toString(36); };
    let traditionalChineseConverter = null;

    function getOpenCC() {
        if (globalThis.OpenCC?.Converter) return globalThis.OpenCC;
        if (typeof require === "function") {
            try { return require("./vendor/opencc-js-1.4.1-full.js"); }
            catch { return null; }
        }
        return null;
    }

    function toTraditionalChinese(value) {
        const text = String(value ?? "");
        if (!text) return text;
        if (!traditionalChineseConverter) {
            const opencc = getOpenCC();
            traditionalChineseConverter = opencc?.Converter
                ? opencc.Converter({ from:"cn", to:"tw" })
                : input => String(input ?? "");
        }
        try { return traditionalChineseConverter(text); }
        catch { return text; }
    }

    function hasManualAnimeTitle(item) {
        return item?.titleManuallyEdited === true || item?.titleSource === "manual" || item?.manualTitle === true;
    }

    function hasChineseTitleContext(value) {
        const text = String(value || "");
        return /\p{Script=Han}/u.test(text) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
    }

    function localizedStoredTitle(value, manual = false) {
        const text = String(value || "");
        return !manual && hasChineseTitleContext(text) ? toTraditionalChinese(text) : text;
    }

    function localizedAliasList(values) {
        const aliases = [];
        const seen = new Set();
        arrayOf(values).flat(Infinity).forEach(value => {
            const text = String(value || "").trim();
            if (!text) return;
            [text, hasChineseTitleContext(text) ? toTraditionalChinese(text) : ""].filter(Boolean).forEach(alias => {
                const key = alias.normalize("NFKC").toLocaleLowerCase();
                if (seen.has(key)) return;
                seen.add(key);
                aliases.push(alias);
            });
        });
        return aliases;
    }

    function animeRelationEdges(item) {
        if (Array.isArray(item?.relations)) return item.relations;
        if (Array.isArray(item?.relations?.edges)) return item.relations.edges;
        return [];
    }

    function animeRelationNode(edge) {
        return edge?.node || edge?.media || edge?.entry || {};
    }

    function explicitRelationNodeId(edge) {
        const node = animeRelationNode(edge);
        const values = [node.id, node.anilistId, node.aniListId].filter(hasAniListIdentityValue);
        const id = normalizeAniListMediaId(values[0]);
        return id && values.every(value => normalizeAniListMediaId(value) === id) ? id : "";
    }

    const ANIME_SERIES_TRAVERSAL_RELATIONS = new Set(["PREQUEL", "SEQUEL", "PARENT", "ALTERNATIVE"]);
    const ANIME_SERIES_COLLECT_ONLY_RELATIONS = new Set(["SIDE_STORY"]);
    const ANIME_SERIES_FORMATS = new Set(["TV", "TV_SHORT", "MOVIE", "OVA", "ONA", "SPECIAL"]);
    const animeRelationType = edge => String(edge?.relationType || edge?.relation_type || edge?.relation || "").trim().toUpperCase();

    function animeSeriesRelationMode(edge) {
        const relationType = animeRelationType(edge);
        if (ANIME_SERIES_TRAVERSAL_RELATIONS.has(relationType)) return "traverse";
        if (ANIME_SERIES_COLLECT_ONLY_RELATIONS.has(relationType)) return "collect-only";
        return "exclude";
    }

    function isSafeAnimeSeriesRelation(edge) {
        if (animeSeriesRelationMode(edge) === "exclude") return false;
        const node = animeRelationNode(edge);
        const format = String(node.format || "").toUpperCase();
        return (node.type === "ANIME" && (!format || ANIME_SERIES_FORMATS.has(format)))
            || (!node.type && ANIME_SERIES_FORMATS.has(format));
    }

    function seriesPremiereDate(date) {
        const { year, month, day } = date || {};
        if (!Number.isInteger(year) || year < 1900 || year > 9999) return null;
        const validMonth = Number.isInteger(month) && month >= 1 && month <= 12;
        const days = validMonth ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 0;
        return { year, month:validMonth ? month : null, day:Number.isInteger(day) && day >= 1 && day <= days ? day : null };
    }

    function buildVerifiedAnimeSeriesMetadata(media, expectedId) {
        const id = normalizeAniListMediaId(expectedId);
        if (!id || media?.type !== "ANIME" || normalizeAniListMediaId(media.id) !== id) return null;
        const providerTitles = [media.title?.native, media.title?.english, media.title?.romaji,
            ...arrayOf(media.synonyms)].filter(value => typeof value === "string" && value.trim());
        if (!providerTitles.length) return null;
        const chinese = providerTitles.find(hasChineseTitleContext);
        const title = chinese ? toTraditionalChinese(chinese) : providerTitles[0].trim();
        const relations = animeRelationEdges(media).filter(isSafeAnimeSeriesRelation)
            .map(edge => {
                const target = animeRelationNode(edge);
                const startDate = seriesPremiereDate(target.startDate);
                return {
                    relationType:animeRelationType(edge),
                    node:{ id:explicitRelationNodeId(edge), type:"ANIME", format:target.format || "",
                        ...(startDate ? { startDate } : {}) }
                };
            }).filter(edge => edge.node.id && edge.node.id !== id);
        return { source:"anilist", id, title, groupTitle:"",
            aliases:localizedAliasList([title, ...providerTitles]),
            startDate:seriesPremiereDate(media.startDate), format:ANIME_SERIES_FORMATS.has(media.format) ? media.format : "",
            relations };
    }

    function preserveAnimeSeriesDisplayMetadata(metadata, previous) {
        if (previous?.source !== "anilist" || previous.id !== metadata.id) return metadata;
        const title = hasChineseTitleContext(previous.title) ? previous.title : metadata.title;
        const groupTitle = typeof previous.groupTitle === "string" && previous.groupTitle.trim()
            ? previous.groupTitle : metadata.groupTitle;
        return { ...metadata, title, groupTitle,
            aliases:localizedAliasList([title, metadata.title, ...arrayOf(metadata.aliases), previous.title, ...arrayOf(previous.aliases)]) };
    }

    function getVerifiedAnimeSeriesMetadata(item) {
        const metadata = item?.seriesMetadata;
        const id = getConfirmedAnimeAniListId(item);
        return id && metadata?.source === "anilist" && metadata.id === id && Array.isArray(metadata.relations)
            && typeof metadata.title === "string" && metadata.title.trim() ? metadata : null;
    }

    function hasAnimeParentRelation(item, sourceId = getConfirmedAnimeAniListId(item)) {
        const id = normalizeAniListMediaId(sourceId);
        if (!id) return false;
        const metadata = getVerifiedAnimeSeriesMetadata(item);
        const verifiedEdges = animeRelationEdges(metadata?.id === id ? metadata : null).filter(isSafeAnimeSeriesRelation);
        const verifiedTargets = new Set(verifiedEdges.map(explicitRelationNodeId));
        const parentTarget = edge => {
            const target = explicitRelationNodeId(edge);
            return target && target !== id && animeRelationType(edge) === "PARENT" && isSafeAnimeSeriesRelation(edge) ? target : "";
        };
        // Missing snapshot links are inconclusive. A verified link for the
        // same target takes precedence over the older saved relation type.
        return verifiedEdges.some(parentTarget)
            || animeRelationEdges(item).some(edge => {
                const target = parentTarget(edge);
                return target && !verifiedTargets.has(target);
            });
    }

    function seriesTitleKey(value) {
        return normalizeText(toTraditionalChinese(String(value || "")
            .replace(/(?:\s*[（(]\s*(?:(?:19|20)\d{2}\s*年?|劇場版|電影版|MOVIE|OVA|ONA|特別篇|SPECIAL)\s*[）)])+\s*$/iu, "")));
    }

    function getAnimeSeriesMetadataReview(item) {
        const metadata = getVerifiedAnimeSeriesMetadata(item);
        if (!metadata) return null;
        const storedTitle = seriesTitleKey(item.title);
        const ownTitles = [metadata.title, ...arrayOf(metadata.aliases)].map(seriesTitleKey);
        const isSeriesLabel = metadata.groupTitle && seriesTitleKey(metadata.groupTitle) === seriesTitleKey(
            String(item.title || "").replace(/\s*[（(]\s*(?:19|20)\d{2}\s*年?\s*[）)]\s*$/u, "").replace(/系列\s*$/u, "")
        );
        const manualTitle = hasManualAnimeTitle(item);
        const titleConflict = Boolean(storedTitle && !ownTitles.includes(storedTitle) && !isSeriesLabel);
        const start = seriesPremiereDate(metadata.startDate);
        const titleYear = !manualTitle && String(item.title || "").match(/[（(]\s*((?:19|20)\d{2})\s*年?\s*[）)]\s*$/u)?.[1];
        const dateConflict = Boolean(start && ([item.year, item.startDate?.year, titleYear]
            .some(year => Number(year) > 0 && Number(year) !== start.year)
            || ["month", "day"].some(key => start[key] && Number(item.startDate?.[key]) > 0 && Number(item.startDate[key]) !== start[key])));
        const formatConflict = Boolean(metadata.format && item.format && metadata.format !== item.format);
        if (!titleConflict && !dateConflict && !formatConflict) return null;
        return { metadata, titleConflict, dateConflict, formatConflict, manualTitle };
    }

    function applyConfirmedAnimeSeriesMetadata(item, now = new Date().toISOString()) {
        const review = getAnimeSeriesMetadataReview(item);
        if (!review || item.deletedAt || item.category === "_deleted") return item;
        const { metadata, manualTitle, dateConflict, formatConflict, titleConflict } = review;
        if (manualTitle && !dateConflict && !formatConflict) return item;
        const next = { ...item, updatedAt:new Date(Math.max(Date.parse(now), (Date.parse(item.updatedAt) || 0) + 1)).toISOString() };
        if (!manualTitle && (titleConflict || dateConflict)) {
            next.title = next.displayTitle = next.canonicalTitle = metadata.title;
            next.aliases = localizedAliasList([item.title, ...arrayOf(item.aliases), ...arrayOf(metadata.aliases)]);
            next.titleSource = "series-confirmed";
        }
        if (dateConflict && metadata.startDate) {
            next.year = metadata.startDate.year;
            next.startDate = { ...metadata.startDate };
        }
        if (formatConflict) next.format = metadata.format;
        return next;
    }

    function compareAnimeSeriesRelease(a, b) {
        const legacyDate = item => {
            const match = String(item.airDate || "").match(/^((?:19|20)\d{2})(?:年|-)(\d{1,2})(?:月|-(\d{1,2}))?/u);
            return match ? seriesPremiereDate({ year:Number(match[1]), month:Number(match[2]), day:Number(match[3]) }) : null;
        };
        const key = item => {
            const oldDate = legacyDate(item);
            const explicitYear = seriesPremiereDate({ year:Number(item.year) });
            return seriesPremiereDate(getVerifiedAnimeSeriesMetadata(item)?.startDate)
                || seriesPremiereDate(item.startDate)
                || (oldDate && (!explicitYear || oldDate.year === explicitYear.year) ? oldDate : explicitYear)
                || { year:Infinity, month:null, day:null };
        };
        const first = key(a), second = key(b);
        return (first.year - second.year) || (first.month || 0) - (second.month || 0)
            || (first.day || 0) - (second.day || 0) || String(a.id).localeCompare(String(b.id));
    }

    function buildAnimeSeriesIdentity(list, blocked = new Set(), { ignoreDeletedClaims = false, identityOnly = false } = {}) {
        const records = arrayOf(list);
        const claims = new Map(), localIds = new Map();
        for (const item of records) {
            const local = String(item?.id ?? "");
            localIds.set(local, (localIds.get(local) || 0) + 1);
            if (ignoreDeletedClaims && (item?.deletedAt || item?.category === "_deleted")) continue;
            for (const id of getAnimeAniListClaims(item)) claims.set(id, (claims.get(id) || 0) + 1);
        }
        const confirmedId = item => {
            if (item?.deletedAt || item?.category === "_deleted" || localIds.get(String(item?.id ?? "")) !== 1) return "";
            const id = getConfirmedAnimeAniListId(item);
            return !blocked.has(id) && claims.get(id) === 1 ? id : "";
        };
        const confirmedRecords = new Map();
        if (!identityOnly) for (const item of records) {
            const id = confirmedId(item);
            if (id) confirmedRecords.set(id,item);
        }
        const graph = new Map();
        const traversalGraph = new Map();
        const collectOnlyGraph = new Map();
        const collectOnlyTargets = new Set();
        const ensureNode = id => {
            if (id && !graph.has(id)) {
                graph.set(id, new Set());
                traversalGraph.set(id, new Set());
                collectOnlyGraph.set(id, new Set());
            }
            return graph.get(id);
        };
        records.forEach(item => {
            const mediaId = confirmedId(item);
            if (!mediaId || identityOnly) return;
            ensureNode(mediaId);
            const metadata = getVerifiedAnimeSeriesMetadata(item);
            const edges = metadata ? animeRelationEdges(metadata) : animeRelationEdges(item);
            edges.forEach(edge => {
                if (!isSafeAnimeSeriesRelation(edge)) return;
                const relatedId = explicitRelationNodeId(edge);
                if (!relatedId || relatedId === mediaId || blocked.has(relatedId) || claims.get(relatedId) > 1) return;
                const target = confirmedRecords.get(relatedId);
                const type = animeRelationType(edge);
                if (animeContinuationType(type) && (conflictsWithOfficialContinuation(mediaId,relatedId,type)
                    || target && !matchesStoredTargetDetails(target,edge))) return;
                ensureNode(mediaId).add(relatedId);
                ensureNode(relatedId).add(mediaId);
                if (animeSeriesRelationMode(edge) === "collect-only") {
                    collectOnlyGraph.get(mediaId).add(relatedId);
                    collectOnlyTargets.add(relatedId);
                    return;
                }
                traversalGraph.get(mediaId).add(relatedId);
                traversalGraph.get(relatedId).add(mediaId);
            });
            const verifiedRoot = normalizeAniListMediaId(metadata?.prequelRootId);
            if (verifiedRoot && verifiedRoot !== mediaId && !blocked.has(verifiedRoot) && !(claims.get(verifiedRoot) > 1)
                && !conflictsWithOfficialContinuation(mediaId,verifiedRoot)
                && !hasConflictingStoredContinuation(item,confirmedRecords.get(verifiedRoot),mediaId,verifiedRoot)) {
                ensureNode(verifiedRoot);
                graph.get(mediaId).add(verifiedRoot);
                graph.get(verifiedRoot).add(mediaId);
                traversalGraph.get(mediaId).add(verifiedRoot);
                traversalGraph.get(verifiedRoot).add(mediaId);
            }
        });

        const rootById = new Map();
        const visited = new Set();
        const numericOrder = (a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b));
        const startOrder = [...graph.keys()].sort((a, b) =>
            Number(collectOnlyTargets.has(a)) - Number(collectOnlyTargets.has(b))
            || numericOrder(a, b)
        );
        startOrder.forEach(startId => {
            if (visited.has(startId)) return;
            const component = [];
            const queue = [startId];
            visited.add(startId);
            while (queue.length) {
                const current = queue.shift();
                component.push(current);
                for (const next of traversalGraph.get(current) || []) {
                    if (visited.has(next)) continue;
                    visited.add(next);
                    queue.push(next);
                }
                for (const next of collectOnlyGraph.get(current) || []) {
                    if (visited.has(next)) continue;
                    visited.add(next);
                    component.push(next);
                }
            }
            const rootId = component.slice().sort(numericOrder)[0];
            component.forEach(id => rootById.set(id, { rootId, size:component.length }));
        });

        const entries = records.map((item, index) => {
            const mediaId = confirmedId(item);
            if (mediaId) {
                const component = rootById.get(mediaId) || { rootId:mediaId, size:1 };
                return {
                    index,
                    mediaId,
                    seriesRootId:component.rootId,
                    seriesKey:component.size > 1 ? `anilist-series:${component.rootId}` : `anilist-media:${mediaId}`,
                    source:component.size > 1 ? "anilist-relations" : "anilist-media"
                };
            }
            const localId = String(item?.id ?? "");
            const unique = localId && localIds.get(localId) === 1 ? localId : [localId, index];
            return { index, mediaId:"", seriesRootId:null, seriesKey:`local-series:${JSON.stringify(unique)}`, source:"local-record" };
        });
        return { entries, graph, traversalGraph, collectOnlyGraph, rootById };
    }

    function assignAnimeSeriesIdentity(list, blocked, options) {
        const source = arrayOf(list);
        const identity = buildAnimeSeriesIdentity(source, blocked, options);
        let changedCount = 0;
        const migrated = source.map((item, index) => {
            const entry = identity.entries[index];
            if (!item || !entry) return item;
            // Retain genuine legacy evidence through startup. The display
            // projection still checks the other members before grouping it.
            if (!entry.mediaId && storedLegacySeriesKey(item)) return item;
            const changed = item.seriesKey !== entry.seriesKey
                || String(item.seriesRootId ?? "") !== String(entry.seriesRootId ?? "")
                || item.seriesKeySource !== entry.source;
            if (!changed) return item;
            changedCount++;
            return { ...item, seriesKey:entry.seriesKey, seriesRootId:entry.seriesRootId, seriesKeySource:entry.source };
        });
        return { list:migrated, changed:changedCount > 0, changedCount, entries:identity.entries };
    }

    function getAnimeSeriesKey(item) {
        if (["anilist-relations", "anilist-media", "local-record", "legacy-relations", "legacy-group", "manual-series"].includes(item?.seriesKeySource) && item.seriesKey) return String(item.seriesKey);
        const mediaId = getConfirmedAnimeAniListId(item);
        if (mediaId) return `anilist-media:${mediaId}`;
        return `local-series:${JSON.stringify(String(item?.id ?? ""))}`;
    }

    function activeSeriesRecords(list) {
        const records = arrayOf(list);
        const counts = new Map();
        for (const item of records) {
            const id = String(item.id ?? "");
            counts.set(id, (counts.get(id) || 0) + 1);
        }
        return records.filter(item => item.id != null && item.id !== "" && counts.get(String(item.id)) === 1
            && !item.deletedAt && item.category !== "_deleted");
    }

    const legacySeriesLabel = item => [item.groupTitle, item.seriesGroupTitle]
        .find(value => typeof value === "string" && value.trim())?.trim() || "";
    const legacySeriesTitle = item => seriesTitleKey(item.title);
    const seriesLocalKey = id => `local-series:${JSON.stringify(String(id))}`;
    const legacySeriesYear = item => Number(item.startDate?.year || item.year
        || String(item.airDate || "").match(/^((?:19|20)\d{2})/)?.[1]
        || String(item.title || "").match(/[（(]\s*((?:19|20)\d{2})\s*年?\s*[）)]\s*$/u)?.[1]);
    const legacyYearSuffix = /\s*[（(]\s*(?:19|20)\d{2}\s*年?\s*[）)]\s*$/u;
    const legacySeasonPattern = /\s*(?:第\s*([一二三四五六七八九十\d]+)\s*[季期]|Season\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+Season|\s+S\s*(\d+))\s*$/iu;
    const legacyPartPattern = /\s*(?:[（(]\s*)?(?:Part|Cour)\s*(\d+)\s*[）)]?\s*$/iu;
    const legacySequelMarker = /(?:∫∫|[∬∽＊*])+\s*$/u;
    const legacyMovieMarker = /(?:劇場版|電影版|映画|\bMOVIE\b)/iu;
    const legacySpecialSuffix = /\s*(?:[（(]\s*)?(OVA|ONA|特別篇|SPECIAL)\s*[）)]?\s*$/iu;
    const legacySpecialFormats = new Set(["OVA", "ONA", "SPECIAL"]);
    const legacyFormat = item => String(item.format || "").toUpperCase();
    const groupTitleKey = label => legacySeriesTitleIdentity({ title:label });

    // The poster-fix-4 identity normalizer also defines its legacy hash.
    function legacySeriesTitleIdentity(item) {
        const source = toTraditionalChinese(legacySeriesLabel(item) || item?.title || "")
            .normalize("NFKC")
            .replace(legacyYearSuffix, "")
            .replace(/^\s*(?:電影版|劇場版|映画)\s*/iu, "")
            .replace(/\s*(?:第\s*[一二三四五六七八九十百0-9]+\s*[季期]|Season\s*\d+|\d+(?:st|nd|rd|th)\s+Season|Part\s*\d+)\s*$/iu, "")
            .replace(legacySequelMarker, "")
            .trim();
        return normalizeText(source);
    }

    function storedLegacySeriesKey(item) {
        if (!item || item.seriesKeySource !== "legacy-title") return "";
        const identity = legacySeriesTitleIdentity(item);
        return identity && item.seriesKey === `legacy-series:${stableHash(identity)}` ? item.seriesKey : "";
    }

    function legacyTitleBase(title) {
        const base = String(title).normalize("NFKC").replace(legacyYearSuffix, "");
        return groupTitleKey(base.replace(legacyPartPattern, "").replace(legacySeasonPattern, "")
            .replace(/\s*(?:[（(]\s*)?(?:劇場版|電影版|映画|\bMOVIE\b)\s*[）)]?\s*$/iu, "")
            .replace(legacySpecialSuffix, ""));
    }
    function legacySeriesMediaId(item) {
        const sources = [item.source, item.dataSource].filter(hasAniListIdentityValue);
        if (sources.some(source => !isAniListSource(source))
            || ["legacy-title-year-format", "legacy-work-sourceId"].includes(item.identitySource)) return "";
        const explicit = [item.anilistId, item.aniListId, item.sourceId].filter(hasAniListIdentityValue);
        if (explicit.length) {
            const id = normalizeAniListMediaId(explicit[0]);
            return id && explicit.every(value => normalizeAniListMediaId(value) === id) ? id : "";
        }
        // v10 recorded the provider number as its local ID. Use it only
        // with corroborated relation edges in the display projection.
        return !sources.length ? normalizeAniListMediaId(item.id) : "";
    }

    function legacyRelationConfirms(to, fromId, toId, edge, type) {
        const node = animeRelationNode(edge);
        if (!isSafeAnimeSeriesRelation(edge) || !animeContinuationType(type)
            || explicitRelationNodeId(edge) !== toId || fromId === toId) return false;
        if (conflictsWithOfficialContinuation(fromId,toId,type) || !matchesStoredTargetDetails(to,edge)) return false;
        const nodeTitles = animeProviderTitles(node.title).map(seriesTitleKey).filter(Boolean);
        const originalTitles = animeProviderTitles(to.anilistTitles).map(seriesTitleKey).filter(Boolean);
        const titles = originalTitles.length ? originalTitles
            : [to.title, to.canonicalTitle, ...arrayOf(to.aliases)].map(seriesTitleKey);
        // Numeric local keys were also used for custom works, so their
        // relation title must identify the work exactly.
        return [to.anilistId, to.aniListId, to.sourceId].some(hasAniListIdentityValue)
            ? !nodeTitles.length || nodeTitles.some(title => titles.includes(title))
            : nodeTitles.some(title => titles.includes(title));
    }

    function legacyGroupWorkKey(item, key, explicit) {
        const titles = (hasManualAnimeTitle(item) ? [item.canonicalTitle] : [item.title, item.canonicalTitle, item.displayTitle])
            .filter(value => typeof value === "string");
        for (const title of titles) {
            const slot = legacyTitleSlot(item, key, title, explicit);
            if (slot) return slot;
        }
        return "";
    }

    function legacyTitleSlot(item, parent, title, explicit) {
        const core = seriesTitleKey(title);
        const base = title.normalize("NFKC").replace(legacyYearSuffix, "");
        const year = legacySeriesYear(item);
        if (!parent || !core) return "";
        const format = legacyFormat(item);
        const movie = format === "MOVIE" || legacyMovieMarker.test(base);
        // NFKC expands the official double-integral sequel marker to ∫∫.
        const marker = base.match(legacySequelMarker);
        if (marker && groupTitleKey(base) === parent && year >= 1900) {
            return `marker:${year}:${marker[0]}`;
        }
        const special = base.match(legacySpecialSuffix);
        if (year >= 1900 && (special || explicit && legacySpecialFormats.has(format)) && legacyTitleBase(title) === parent) {
            return `special:${year}:${special ? special[1].toUpperCase() : format}:${core}`;
        }
        if (core === parent && !movie) return "original";
        const part = base.match(legacyPartPattern);
        const seasonTitle = part ? base.slice(0, part.index) : base;
        const season = seasonTitle.match(legacySeasonPattern);
        if (season && groupTitleKey(seasonTitle.slice(0, season.index)) === parent) {
            const token = season.slice(1).find(Boolean);
            const digits = "零一二三四五六七八九";
            const parts = token.split("十");
            const number = Number(token) || (parts.length === 2
                ? (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 + (parts[1] ? digits.indexOf(parts[1]) : 0)
                : digits.indexOf(token));
            if (part && number > 0 && Number(part[1]) > 0) return `season:${number}:part:${Number(part[1])}`;
            return number > 1 ? `season:${number}` : "original";
        }
        if (part && Number(part[1]) > 0 && groupTitleKey(seasonTitle) === parent) return `part:${Number(part[1])}`;
        const movieTitle = seriesTitleKey(base.replace(/\s*[（(]\s*(?:劇場版|電影版|MOVIE)\s*[・·-]\s*\d{4}\s*[）)]\s*$/iu, ""))
            .replace(/^(?:電影版|劇場版|映画)/u, "");
        if (movie && year >= 1900 && (legacyTitleBase(title) === parent || explicit && movieTitle.startsWith(parent))) {
            return `movie:${year}:${movieTitle}`;
        }
        // Require an explicit matching stored group label for a full work
        // title that merely begins with the franchise name.
        if (explicit && year >= 1900 && ANIME_SERIES_FORMATS.has(format) && core.startsWith(parent)) {
            return `subtitle:${year}:${format}:${core}`;
        }
        return "";
    }

    function hasLegacySeriesIdentityConflict(item) {
        const fields = [item.anilistId, item.aniListId];
        const sources = [item.source, item.dataSource].filter(hasAniListIdentityValue);
        const hasProviderClaim = fields.some(hasAniListIdentityValue)
            || sources.some(isAniListSource) && hasAniListIdentityValue(item.sourceId);
        if (!hasProviderClaim) return false;
        if (sources.some(source => !isAniListSource(source))) return true;
        const ids = [...fields,item.sourceId].filter(hasAniListIdentityValue);
        const normalized = ids.map(normalizeAniListMediaId);
        return normalized.includes("") || new Set(normalized).size > 1;
    }

    function storedAnimeContinuationEdges(item,id) {
        const metadata = item?.seriesMetadata;
        const matchingMetadata = id && isAniListSource(metadata?.source) && normalizeAniListMediaId(metadata.id) === id;
        return [
            ...animeRelationEdges(item).map(edge => ({edge,evidence:"stored-relation"})),
            ...(matchingMetadata ? animeRelationEdges(metadata).map(edge => ({edge,evidence:"provider-snapshot"})) : [])
        ].map(entry => ({...entry,type:animeRelationType(entry.edge)}));
    }

    function continuationTargetType(edge) {
        const node = animeRelationNode(edge);
        const type = String(node.type || "").trim().toUpperCase();
        const format = String(node.format || "").trim().toUpperCase();
        if (type && type !== "ANIME" || format && !ANIME_SERIES_FORMATS.has(format)) return "incompatible";
        return type === "ANIME" || ANIME_SERIES_FORMATS.has(format) ? "anime" : "unspecified";
    }

    let officialContinuationMedia = new Map();
    const weakAniListContinuationIdentity = item =>
        ["legacy-title-year-format","legacy-work-sourceId"].includes(item.identitySource);
    const animeProviderTitles = values =>
        [values?.romaji,values?.native,values?.english].filter(value => typeof value === "string");
    function independentProviderSeriesCandidates(records, titleCandidates) {
        // Discover candidates from original provider titles and local titles
        // without provider claims. Older generated labels do not create candidates.
        const byTitle = new Map();
        for (const { index, titles } of titleCandidates) {
            const item = records[index];
            for (const title of titles) {
                const group = legacyTitleBase(title);
                const slot = legacyTitleSlot(item, group, title, false);
                if (!slot) continue;
                if (!byTitle.has(group)) byTitle.set(group, new Map());
                const groupSlots = byTitle.get(group);
                if (!groupSlots.has(index)) groupSlots.set(index, new Set());
                groupSlots.get(index).add(slot);
            }
        }
        const candidates = new Map();
        for (const members of byTitle.values()) {
            if (members.size < 2 || [...members.values()].some(slots => slots.size !== 1)) continue;
            const slots = [...members.values()].map(slot => [...slot][0]);
            if (new Set(slots).size !== members.size) continue;
            const ids = [...members.keys()].sort((a,b) => a-b);
            const original = ids.find(index => members.get(index).has("original"));
            if (original !== undefined && ids.some(index => legacySeriesYear(records[index]) < legacySeriesYear(records[original]))) continue;
            candidates.set(ids.join(","), ids);
        }
        return [...candidates.values()];
    }

    const animeContinuationType = type => type === "PREQUEL" || type === "SEQUEL";
    const oppositeAnimeContinuation = type => type === "PREQUEL" ? "SEQUEL" : "PREQUEL";
    const attachmentTypes = new Map([["PARENT","SIDE_STORY"],["SIDE_STORY","PARENT"],["ALTERNATIVE","ALTERNATIVE"]]);
    const reverseSeriesRelation = type => animeContinuationType(type) ? oppositeAnimeContinuation(type) : attachmentTypes.get(type);

    const providerSeriesTitleKey = value => toTraditionalChinese(String(value || "")).normalize("NFKC")
        .toLocaleLowerCase().trim().replace(/\s+/gu," ");

    function contradictsProviderDate(item, date) {
        const localDate = {
            year:[item.startDate?.year,item.year],
            month:[item.startDate?.month],
            day:[item.startDate?.day]
        };
        return Object.entries(localDate).some(([field,values]) => Number(date?.[field]) > 0
            && values.some(value => Number(value) > 0 && Number(value) !== Number(date[field])));
    }

    function matchesStoredTargetDetails(item, edge) {
        const format = legacyFormat(item);
        const node = animeRelationNode(edge);
        const targetFormat = String(node.format || "").trim().toUpperCase();
        return (!format || !targetFormat || targetFormat === format) && !contradictsProviderDate(item,node.startDate);
    }

    function hasConflictingStoredContinuation(first, second, firstId, secondId) {
        if (!second) return false;
        const contradicts = (source,target,sourceId,targetId) => storedAnimeContinuationEdges(source,sourceId)
            .some(({edge,type}) => animeContinuationType(type) && explicitRelationNodeId(edge) === targetId
                && !matchesStoredTargetDetails(target,edge));
        return contradicts(first,second,firstId,secondId) || contradicts(second,first,secondId,firstId);
    }

    function matchesStoredProviderTarget(item, edge) {
        const node = animeRelationNode(edge);
        const titles = new Set(animeProviderTitles(item.anilistTitles).map(providerSeriesTitleKey).filter(Boolean));
        // Use only the provider titles embedded in the relation and in the
        // target record. A display title, local ID or matching source alone
        // cannot corroborate a migrated identity.
        return continuationTargetType(edge) === "anime"
            && matchesStoredTargetDetails(item,edge)
            && animeProviderTitles(node.title).some(title => titles.has(providerSeriesTitleKey(title)));
    }
    const incompatibleOfficialIdentity = new Set([
        "provider-record-title-mismatch","provider-record-format-conflict","provider-record-date-conflict"
    ]);

    // Independent public Media facts, supplied by the host rather than read
    // from a collection. These are used only for the series display graph.
    function configureAnimeContinuationEvidence(snapshot) {
        if (snapshot == null) {
            officialContinuationMedia = new Map();
            return 0;
        }
        if (snapshot.source !== "https://graphql.anilist.co" || !Array.isArray(snapshot.entries)) {
            throw new TypeError("Invalid AniList continuation evidence");
        }
        const next = new Map();
        for (const entry of snapshot.entries) {
            const id = normalizeAniListMediaId(entry?.id);
            const format = entry?.format || null;
            const titles = new Set([...animeProviderTitles(entry?.title),
                ...arrayOf(entry?.synonyms).filter(value => typeof value === "string")].map(providerSeriesTitleKey).filter(Boolean));
            if (!id || next.has(id) || entry.type !== "ANIME" || (format && !ANIME_SERIES_FORMATS.has(format)) || !titles.size) {
                throw new TypeError("Invalid or duplicate AniList continuation entry");
            }
            const edges = new Map();
            for (const edge of animeRelationEdges(entry)) {
                const type = animeRelationType(edge);
                const other = explicitRelationNodeId(edge);
                const target = animeRelationNode(edge);
                if (other && other !== id && reverseSeriesRelation(type) && target.type === "ANIME"
                    && continuationTargetType(edge) === "anime") edges.set(`${type}:${other}`,{
                    edge:{ relationType:type, node:{id:other,type:"ANIME",format:target.format,startDate:seriesPremiereDate(target.startDate)} },
                    type,evidence:"independent-provider"
                });
            }
            const date = Object.fromEntries(["year","month","day"].map(field => [
                field,Number(entry.startDate?.[field]) || null
            ]));
            next.set(id,{ format, titles, date, edges, season:entry.season || "" });
        }
        officialContinuationMedia = next;
        return next.size;
    }

    function matchesOfficialReciprocalRelation(id, other, type) {
        const source = officialContinuationMedia.get(id), target = officialContinuationMedia.get(other);
        const forward = source?.edges.get(`${type}:${other}`), back = target?.edges.get(`${reverseSeriesRelation(type)}:${id}`);
        return forward && back
            && matchesStoredTargetDetails({format:target.format,startDate:target.date},forward.edge)
            && matchesStoredTargetDetails({format:source.format,startDate:source.date},back.edge);
    }

    function conflictsWithOfficialContinuation(id, other, type) {
        if (!officialContinuationMedia.has(id) || !officialContinuationMedia.has(other)) return false;
        const confirmed = relation => matchesOfficialReciprocalRelation(id,other,relation);
        const alternate = [...attachmentTypes.keys()].some(confirmed);
        // Missing edges are inconclusive. Only an explicit reciprocal relation
        // for this pair can reject a stored direction or a cached root.
        if (type) return !confirmed(type) && (confirmed(oppositeAnimeContinuation(type)) || alternate);
        return alternate && !confirmed("PREQUEL") && !confirmed("SEQUEL");
    }

    function corroborateLegacyProviderRecord(item) {
        const explicit = [item.anilistId,item.aniListId].filter(hasAniListIdentityValue);
        const id = normalizeAniListMediaId(explicit[0]);
        const official = officialContinuationMedia.get(id);
        if (!id || !explicit.every(value => normalizeAniListMediaId(value) === id)) return { id:"",reason:"explicit-provider-id-required" };
        if (!official) return { id,reason:"independent-provider-record-unavailable" };
        const format = legacyFormat(item);
        const savedProviderTitles = animeProviderTitles(item.anilistTitles);
        const exactDatedWork = !weakAniListContinuationIdentity(item) && !savedProviderTitles.length
            && !hasManualAnimeTitle(item) && format && official.format === format
            && official.date.year && official.date.year === legacySeriesYear(item);
        const corroboratingTitles = exactDatedWork ? [item.title,item.canonicalTitle]
            .filter(value => typeof value === "string").flatMap(title => [title,title.normalize("NFKC").replace(legacyYearSuffix,"")])
            : savedProviderTitles;
        if (!corroboratingTitles.some(title => official.titles.has(providerSeriesTitleKey(title)))) {
            return { id,reason:"provider-record-title-mismatch" };
        }
        if (format && official.format && format !== official.format) return { id,reason:"provider-record-format-conflict" };
        if (contradictsProviderDate(item,official.date)) {
            return { id,reason:"provider-record-date-conflict" };
        }
        return { id,reason:null };
    }

    function buildAnimeContinuationComponents(records, active) {
        const graph = new Map(), claims = new Map(), indexes = new Map(), blocked = new Set();
        const reviewByIndex = new Map();
        const viaById = new Map();
        const note = (index, reason) => {
            if (!reviewByIndex.has(index)) reviewByIndex.set(index, new Set());
            reviewByIndex.get(index).add(reason);
        };
        records.forEach((item, index) => {
            if (item.deletedAt || item.category === "_deleted") return;
            for (const id of getAnimeAniListClaims(item)) {
                if (!claims.has(id)) claims.set(id, []);
                claims.get(id).push(index);
            }
        });
        for (const [id, owners] of claims) {
            if (owners.length > 1) {
                blocked.add(id);
                owners.filter(index => active.has(records[index])).forEach(index => note(index, "多筆書目使用相同 AniList ID"));
            } else if (hasLegacySeriesIdentityConflict(records[owners[0]])) {
                blocked.add(id);
                if (active.has(records[owners[0]])) note(owners[0], "保存的來源與 AniList ID 有矛盾");
            } else if (!active.has(records[owners[0]])) {
                blocked.add(id);
            }
        }
        const verificationByIndex = new Map();
        const weakClaims = new Map();
        records.forEach((item,index) => {
            if (!active.has(item) || hasLegacySeriesIdentityConflict(item) || getConfirmedAnimeAniListId(item)) return;
            const verification = corroborateLegacyProviderRecord(item);
            verificationByIndex.set(index,verification);
            if (incompatibleOfficialIdentity.has(verification.reason)) blocked.add(verification.id);
            if (verification.id && weakAniListContinuationIdentity(item)) weakClaims.set(verification.id,index);
        });
        const observedRelations = new Map([...claims].filter(([,owners]) => owners.length === 1)
            .map(([id,[index]]) => [id,storedAnimeContinuationEdges(records[index],id)]));
        const reciprocalVariants = (id, other, type) => (observedRelations.get(other) || [])
            .filter(({edge,type:reverse}) => reverse === reverseSeriesRelation(type) && explicitRelationNodeId(edge) === id);
        const corroboratedLegacyRelation = (id, other, type, edge) => {
            if (!reverseSeriesRelation(type) || continuationTargetType(edge) !== "anime"
                || id === other || blocked.has(id) || blocked.has(other)) return "";
            const from = claims.get(id), to = claims.get(other);
            if (from?.length !== 1 || to?.length !== 1 || !active.has(records[from[0]]) || !active.has(records[to[0]])) return "";
            const source = records[from[0]], target = records[to[0]];
            if (!matchesStoredTargetDetails(target,edge)) return "";
            // A real provider claim or an explicitly named AniList ID is required
            // on both sides. This deliberately excludes sourceId copied from id.
            if (![source,target].every((item) => getConfirmedAnimeAniListId(item)
                || [item.anilistId,item.aniListId].some(hasAniListIdentityValue))) return "";
            const reverseEdges = reciprocalVariants(id,other,type);
            if (officialContinuationMedia.has(id) && officialContinuationMedia.has(other)) {
                if (!matchesOfficialReciprocalRelation(id,other,type)) return "";
                if ([from[0],to[0]].every(index => getConfirmedAnimeAniListId(records[index]) || !verificationByIndex.get(index)?.reason)
                    && reverseEdges.some(({edge:reverse}) => continuationTargetType(reverse) === "anime"
                        && matchesStoredTargetDetails(source,reverse))) return "independent-provider";
            }
            if (matchesStoredProviderTarget(target,edge)
                && reverseEdges.some(({edge:reverse}) => matchesStoredProviderTarget(source,reverse))) return "reciprocal-stored-provider";
            return "";
        };
        const verifiedLegacyIds = new Map();
        for (const [id,index] of weakClaims) {
            if (blocked.has(id)) continue;
            const verifiedBy = (observedRelations.get(id) || []).map(({edge,type}) =>
                corroboratedLegacyRelation(id,explicitRelationNodeId(edge),type,edge)).filter(Boolean);
            if (verifiedBy.length) {
                verifiedLegacyIds.set(id,verifiedBy.includes("independent-provider") ? "independent-provider" : verifiedBy[0]);
            } else if (!verificationByIndex.get(index)?.reason) {
                verificationByIndex.set(index,{id,reason:"independent-reciprocal-evidence-required"});
            }
        }
        const partial = new Map(), trustedIds = new Map(), identities = [], edges = [];
        records.forEach((item,index) => {
            const verification = verificationByIndex.get(index);
            const legacyProof = verifiedLegacyIds.get(verification?.id);
            const confirmed = getConfirmedAnimeAniListId(item);
            const official = verification?.id && !verification.reason && !weakAniListContinuationIdentity(item);
            const trustedId = confirmed || (legacyProof || official ? verification.id : "");
            const id = trustedId || legacySeriesMediaId(item);
            const localId = String(item.id ?? "");
            const namedId = [item.anilistId,item.aniListId].some(value => normalizeAniListMediaId(value) === id && id);
            const eligible = active.has(item) && id && !blocked.has(id);
            let reason = item.deletedAt || item.category === "_deleted" ? "deleted-record"
                : !active.has(item) ? "ambiguous-local-id"
                : hasLegacySeriesIdentityConflict(item) ? "conflicting-provider-identity"
                : incompatibleOfficialIdentity.has(verification?.reason) ? verification.reason
                : blocked.has(id || verification?.id) ? "duplicate-provider-identity"
                : (eligible && namedId) ? "unverified-provider-identity" : verification?.reason || "no-verified-provider-identity";
            if (eligible && trustedId) {
                trustedIds.set(id,index);
                reason = confirmed ? "confirmed-provider-identity"
                    : legacyProof === "independent-provider" ? "independently-verified-legacy-provider-identity"
                    : legacyProof ? "reciprocal-stored-legacy-provider-identity" : "independent-provider-identity";
            } else if (eligible && namedId && !weakAniListContinuationIdentity(item)) {
                partial.set(id,index);
                const metadata = item.seriesMetadata;
                // A stored provider snapshot can outlive its top-level
                // provenance. Require a matching named claim and a typed anime
                // continuation before letting it corroborate display identity.
                const typedProviderSnapshot = isAniListSource(metadata?.source) && normalizeAniListMediaId(metadata.id) === id
                    && animeRelationEdges(metadata).some(edge => ["PREQUEL","SEQUEL"].includes(animeRelationType(edge))
                        && continuationTargetType(edge) === "anime" && explicitRelationNodeId(edge));
                if ([item.source,item.dataSource].some(isAniListSource)
                    || typedProviderSnapshot) {
                    trustedIds.set(id,index);
                    reason = "provider-labelled-legacy-identity";
                }
            }
            identities.push({index,localId,mediaId:id || getAnimeAniListClaims(item)[0] || null,
                accepted:trustedIds.get(id) === index,reason});
        });
        const endpoints = new Map([...partial,...trustedIds]);
        const relations = new Map([...endpoints].map(([id,index]) => [id,storedAnimeContinuationEdges(records[index],id)]));
        const reciprocal = (id,neighbor,type,targetType) => relations.get(neighbor)?.some(({edge,type:reverse}) => {
            const reverseType = continuationTargetType(edge);
            const source = records[endpoints.get(id)];
            return reverse === oppositeAnimeContinuation(type)
                && explicitRelationNodeId(edge) === id && reverseType !== "incompatible"
                && !conflictsWithOfficialContinuation(neighbor,id,reverse)
                && matchesStoredTargetDetails(source,edge)
                && (targetType === "anime" || reverseType === "anime"
                    || trustedIds.has(id) && !verifiedLegacyIds.has(id)
                    || trustedIds.has(neighbor) && !verifiedLegacyIds.has(neighbor));
        });
        const corroborated = new Map();
        for (const [id,index] of partial) {
            if (trustedIds.has(id)) continue;
            const mutual = relations.get(id).some(({edge,type}) => {
                const targetType = continuationTargetType(edge);
                const relatedId = explicitRelationNodeId(edge);
                const target = records[endpoints.get(relatedId)];
                return ["PREQUEL","SEQUEL"].includes(type) && targetType !== "incompatible"
                    && !conflictsWithOfficialContinuation(id,relatedId,type)
                    && target && matchesStoredTargetDetails(target,edge) && reciprocal(id,relatedId,type,targetType);
            });
            if (mutual) {
                corroborated.set(id,index);
                Object.assign(identities[index],{accepted:true,reason:"reciprocal-provider-evidence"});
            }
        }
        const IDByIndex = new Map();
        for (const [id,index] of [...trustedIds,...corroborated]) {
            IDByIndex.set(index,id);
            indexes.set(id,index);
        }
        const ensure = id => {
            if (!graph.has(id)) graph.set(id, new Set());
            return graph.get(id);
        };
        const addVia = (id, relatedId, type, incoming = false) => {
            if (!viaById.has(id)) viaById.set(id, new Map());
            viaById.get(id).set(`${type}:${relatedId}:${incoming}`, { id:relatedId, type, incoming });
        };
        const addEdge = (id, neighbor, type) => {
            if (!neighbor || neighbor === id) return;
            ensure(id).add(neighbor);
            ensure(neighbor).add(id);
            addVia(id, neighbor, type);
            addVia(neighbor, id, type, true);
        };
        const addEdges = (id, sourceIndex, entries) => {
            if (id) ensure(id);
            for (const {edge,type,evidence} of entries) {
                if (type !== "PREQUEL" && type !== "SEQUEL") continue;
                const relatedId = explicitRelationNodeId(edge), mediaType = continuationTargetType(edge);
                const targetIndex = endpoints.get(relatedId) ?? claims.get(relatedId)?.[0] ?? null;
                let reason = "provider-continuation";
                let accepted = false;
                if (!relatedId || relatedId === id) reason = "invalid-relation-target";
                else if (mediaType === "incompatible") reason = "non-anime-relation-target";
                else if (sourceIndex !== null && (records[sourceIndex].deletedAt || records[sourceIndex].category === "_deleted")) {
                    reason = "deleted-source-record";
                }
                else if (blocked.has(id)) reason = "blocked-source-identity";
                else if (evidence !== "independent-provider"
                    && conflictsWithOfficialContinuation(id,relatedId,type)) reason = "independent-relation-conflict";
                else if (evidence !== "independent-provider" && targetIndex !== null
                    && !matchesStoredTargetDetails(records[targetIndex],edge)) reason = "stored-target-metadata-conflict";
                else if (blocked.has(relatedId)) {
                    reason = "blocked-target-identity";
                    // Preserve observed-but-conflicted chains in legacy diagnostics,
                    // without traversing these vertices in the accepted components.
                    if (mediaType === "anime") addEdge(id,relatedId,type);
                } else if (!id || sourceIndex !== null && IDByIndex.get(sourceIndex) !== id) reason = "unverified-source-identity";
                else if (targetIndex !== null && !indexes.has(relatedId)) reason = "unverified-target-identity";
                else if (evidence !== "independent-provider" && (verifiedLegacyIds.has(id) || verifiedLegacyIds.has(relatedId))
                    && !corroboratedLegacyRelation(id,relatedId,type,edge)) reason = "independent-reciprocal-evidence-required";
                else if (evidence !== "independent-provider" && (corroborated.has(id) || corroborated.has(relatedId))
                    && !reciprocal(id,relatedId,type,mediaType)) reason = "reciprocal-evidence-required";
                else if (mediaType === "unspecified" && !indexes.has(relatedId)) reason = "unverified-target-media-type";
                else {
                    accepted = true;
                    if (evidence === "independent-provider" || verifiedLegacyIds.has(id) || verifiedLegacyIds.has(relatedId)) {
                        reason = (evidence === "independent-provider"
                            || corroboratedLegacyRelation(id,relatedId,type,edge) === "independent-provider")
                            ? "independently-verified-provider-continuation" : "reciprocal-stored-provider-continuation";
                    }
                    addEdge(id,relatedId,type);
                }
                edges.push({sourceId:id,targetId:relatedId || null,sourceIndex,targetIndex,type,relationType:type,accepted,reason,evidence});
            }
        };
        // Independent facts may provide intermediate vertices missing from the
        // collection, but may not overrule rejected local endpoints or supply
        // the missing raw corroboration for a weak migrated claim.
        for (const [id, entry] of officialContinuationMedia) {
            if (claims.has(id) && !indexes.has(id)) continue;
            const facts = [...entry.edges.values()].filter(({edge,type}) => {
                const other = explicitRelationNodeId(edge);
                return matchesOfficialReciprocalRelation(id,other,type)
                    && (!claims.has(other) || indexes.has(other))
                    && (!(verifiedLegacyIds.has(id) || verifiedLegacyIds.has(other))
                        || (observedRelations.get(id) || []).some(({edge:stored,type:storedType}) =>
                            storedType === type && explicitRelationNodeId(stored) === other
                            && corroboratedLegacyRelation(id,other,type,stored)));
            });
            addEdges(id,indexes.get(id) ?? null,facts);
        }
        records.forEach((item, index) => {
            const id = identities[index].mediaId;
            // Older snapshots of a confirmed record can carry edges that a
            // later partial metadata fetch omitted.
            addEdges(id,index,relations.get(id) && endpoints.get(id) === index ? relations.get(id) : storedAnimeContinuationEdges(item,id));
            if (active.has(item) && getConfirmedAnimeAniListId(item)) {
                const metadata = getVerifiedAnimeSeriesMetadata(item);
                const root = normalizeAniListMediaId(metadata?.prequelRootId);
                if (root && !blocked.has(id) && !blocked.has(root)
                    && (!claims.has(root) || trustedIds.has(root) && !verifiedLegacyIds.has(root))
                    && !conflictsWithOfficialContinuation(id,root)
                    && !hasConflictingStoredContinuation(item,records[indexes.get(root)],id,root)) {
                    // This root was previously derived from typed AniList edges.
                    addEdge(id,root,"CONTINUATION_ROOT");
                }
            }
        });
        const connected = includeUnresolved => {
            const components = [], visited = new Set();
            const excluded = id => !includeUnresolved && blocked.has(id);
            for (const seed of graph.keys()) {
                if (visited.has(seed) || excluded(seed)) continue;
                const mediaIds = [seed];
                visited.add(seed);
                for (const id of mediaIds) {
                    for (const neighbor of graph.get(id)) {
                        if (visited.has(neighbor) || excluded(neighbor)) continue;
                        visited.add(neighbor);
                        mediaIds.push(neighbor);
                    }
                }
                if (mediaIds.length < 2) continue;
                mediaIds.sort((a,b) => Number(a) - Number(b));
                const members = [...new Set(mediaIds.flatMap(id => indexes.has(id) ? [indexes.get(id)]
                    : includeUnresolved && blocked.has(id) ? claims.get(id).filter(index => active.has(records[index])) : []))];
                if (members.length) components.push({ key:`anilist-continuation:${mediaIds[0]}`, members, mediaIds });
            }
            return components;
        };
        const anchors = connected(false);
        const components = anchors.filter(group => group.members.length > 1);
        const expectedComponents = blocked.size ? connected(true).filter(group => group.members.length > 1) : components;
        const componentById = new Map(anchors.flatMap(group => group.mediaIds.map(id => [id,group])));
        const componentByIndex = new Map();
        for (const { key, members } of components) {
            for (const index of members) componentByIndex.set(index,key);
        }

        // Reciprocal edition and side-story evidence is enough for display
        // membership, without admitting these IDs to the continuation graph.
        const attachmentIndexes = new Map(indexes);
        for (const [id,index] of partial) {
            if (indexes.has(id)) continue;
            const verified = observedRelations.get(id).some(({edge,type}) => attachmentTypes.has(type)
                && corroboratedLegacyRelation(id,explicitRelationNodeId(edge),type,edge));
            if (verified) attachmentIndexes.set(id,index);
        }
        const choiceByChild = new Map();
        const indexOf = id => attachmentIndexes.get(id);
        const compareIds = (a,b) => {
            const first = records[indexOf(a)], second = records[indexOf(b)];
            const television = item => ["TV","TV_SHORT"].includes(legacyFormat(item));
            return Number(componentById.has(b)) - Number(componentById.has(a))
                || Number(television(second)) - Number(television(first))
                || compareAnimeSeriesRelease(first,second);
        };
        const groupLabel = indexes => indexes.map(index => records[index]).sort(compareAnimeSeriesRelease)
            .map(item => getVerifiedAnimeSeriesMetadata(item)?.groupTitle || legacySeriesLabel(item)).find(Boolean) || "";
        for (const [id,index] of attachmentIndexes) {
            const stored = observedRelations.get(id) || [];
            const official = officialContinuationMedia.get(id);
            const possible = [...stored,...(official ? official.edges.values() : [])];
            for (const {edge,type,evidence} of possible) {
                const other = explicitRelationNodeId(edge);
                // An edition or side story is a terminal member. It never
                // connects two continuation chains or seeds another attachment.
                if (!(["PARENT","ALTERNATIVE"].includes(type)) || id === other || !attachmentIndexes.has(other)
                    || continuationTargetType(edge) !== "anime" || componentById.has(id)
                    || (type === "ALTERNATIVE" && compareIds(id,other) <= 0)) continue;
                const independentlyConfirmed = matchesOfficialReciprocalRelation(id,other,type);
                const storedPair = matchesStoredTargetDetails(records[indexOf(other)],edge)
                    && reciprocalVariants(id,other,type).some(({edge:reverse}) => continuationTargetType(reverse) === "anime"
                        && matchesStoredTargetDetails(records[index],reverse));
                const weak = !indexes.has(id) || !indexes.has(other) || verifiedLegacyIds.has(id) || verifiedLegacyIds.has(other)
                    || corroborated.has(id) || corroborated.has(other);
                if (evidence === "independent-provider" && !independentlyConfirmed) continue;
                if (weak ? !stored.some(({edge:original,type:originalType}) => originalType === type
                    && explicitRelationNodeId(original) === other && corroboratedLegacyRelation(id,other,type,original))
                    : !independentlyConfirmed && !storedPair) continue;
                if (!choiceByChild.has(id)) choiceByChild.set(id,new Map());
                choiceByChild.get(id).set(other,type);
            }
        }
        const attachments = new Map(), appliedAttachments = new Map();
        for (const [id,candidates] of choiceByChild) {
            const usable = [...candidates].filter(([parent]) => !choiceByChild.has(parent));
            const choices = new Set(usable.map(([parent]) => componentById.get(parent)?.key || `anilist-editions:${parent}`));
            if (choices.size > 1) {
                note(indexOf(id), "可核實的篇章關聯指向不同系列");
                continue;
            }
            if (!choices.size) continue;
            const [key] = choices;
            const [parent,type] = usable.sort(([a],[b]) => compareIds(a,b))[0];
            const main = componentById.get(parent);
            if (!attachments.has(key)) attachments.set(key,{ key, anchor:main?.members || [indexOf(parent)], children:new Set() });
            attachments.get(key).children.add(indexOf(id));
            appliedAttachments.set(id,type);
            addVia(id,parent,type);
            addVia(parent,id,reverseSeriesRelation(type));
        }
        const editionGroups = [];
        for (const {key,anchor,children} of attachments.values()) {
            const members = [...new Set([...anchor,...children])];
            if (members.length < 2) continue;
            editionGroups.push({ key,members,label:groupLabel(anchor) });
            for (const index of members) componentByIndex.set(index,key);
        }

        const membershipEvidence = records.map((item,index) => {
            const id = IDByIndex.get(index) || (componentByIndex.has(index) ? identities[index].mediaId : null);
            if (!id) return null;
            const official = officialContinuationMedia.get(id);
            const metadata = getVerifiedAnimeSeriesMetadata(item);
            const attachment = appliedAttachments.get(id);
            const component = componentByIndex.get(index);
            const ownProviderDetails = verifiedLegacyIds.has(id);
            const kind = attachment === "ALTERNATIVE" ? "alternative-edition"
                : attachment ? "satellite"
                : component ? component.startsWith("anilist-editions:") ? "edition-anchor" : "continuation"
                : "identity-only";
            const providerYear = official?.date.year || metadata?.startDate?.year;
            const providerFormat = official?.format || metadata?.format;
            return {
                id, kind, component:component || "", label:metadata?.groupTitle || legacySeriesLabel(item),
                year:providerYear || legacySeriesYear(item) || null,
                format:providerFormat || legacyFormat(item),
                yearVerified:Boolean(providerYear || (ownProviderDetails && item.startDate?.year)),
                formatVerified:Boolean(providerFormat || (ownProviderDetails && legacyFormat(item))),
                season:official?.season || item.season || "", part:"",
                via:[...(viaById.get(id)?.values() || [])]
            };
        });
        const relationAudit = { identities, edges, components:components.map(({key,members,mediaIds}) => ({
            key, memberIds:members.map(index => String(records[index].id)), memberIndexes:members, mediaIds
        })) };
        return { components, expectedComponents, editionGroups, membershipEvidence, blocked, IDByIndex, reviewByIndex, relationAudit };
    }

    function describeAnimeSeriesProjection(list) {
        const records = arrayOf(list);
        const active = new Set(activeSeriesRecords(records));
        const { components, expectedComponents:relationComponents, editionGroups, membershipEvidence,
            blocked, IDByIndex, reviewByIndex, relationAudit } = buildAnimeContinuationComponents(records, active);
        // Preserve identity reservation for synchronization and edits. Only
        // display grouping ignores claims by a different, deleted local record.
        const assigned = assignAnimeSeriesIdentity(records, blocked, { ignoreDeletedClaims:true, identityOnly:true }).list;
        const known = new Map(), aliases = new Map(), counts = new Map(), legacyGroups = new Map();
        const byLocalId = new Map();
        const competingLabels = new Map();
        const needsReview = (indexes, reason) => {
            for (const index of indexes) {
                if (!reviewByIndex.has(index)) reviewByIndex.set(index, new Set());
                reviewByIndex.get(index).add(reason);
            }
        };
        const needsLegacyNameReview = (indexes, reason) =>
            needsReview(indexes.filter(index => !IDByIndex.has(index)), reason);
        const trusted = new Map();
        for (const { key, members } of components) {
            const chronological = members.map(index => records[index]).sort(compareAnimeSeriesRelease);
            const label = chronological.map(item => getVerifiedAnimeSeriesMetadata(item)?.groupTitle).find(Boolean)
                || chronological.map(legacySeriesLabel).find(Boolean) || "";
            for (const index of members) trusted.set(index,{key,label});
        }
        for (const { key, members, label } of editionGroups) {
            for (const index of members) trusted.set(index, { key, label });
        }
        records.forEach((item, index) => {
            if (item.deletedAt || item.category === "_deleted") return;
            const candidate = legacySeriesMediaId(item);
            for (const id of new Set([candidate, ...getAnimeAniListClaims(item)].filter(Boolean))) {
                counts.set(id, (counts.get(id) || 0) + 1);
            }
            if (!active.has(item)) return;
            byLocalId.set(String(item.id), index);
            if (candidate && !blocked.has(candidate)) known.set(candidate, index);
            const title = hasManualAnimeTitle(item) ? item.canonicalTitle : item.title || item.canonicalTitle;
            const titleGroup = title && legacyTitleBase(title);
            const labels = [item.groupTitle, item.seriesGroupTitle]
                .filter(value => typeof value === "string" && value.trim())
                .map(label => [groupTitleKey(label), label.trim()])
                .filter(([key]) => key);
            const distinct = new Map(labels);
            if (distinct.size > 1 && storedLegacySeriesKey(item)) {
                const primary = groupTitleKey(legacySeriesLabel(item));
                if (distinct.has(primary)) {
                    const label = distinct.get(primary);
                    distinct.clear();
                    distinct.set(primary, label);
                }
            }
            // Some versions set one label to the work's display title.
            if (distinct.size > 1) distinct.delete(titleGroup);
            if (distinct.size > 1) {
                competingLabels.set(index, distinct);
                return;
            }
            const [group, label] = [...distinct][0] || [titleGroup, ""];
            if (!group) return;
            if (!legacyGroups.has(group)) legacyGroups.set(group, []);
            legacyGroups.get(group).push({ index, label, work:legacyGroupWorkKey(item, group, Boolean(label)) });
        });
        const merge = (indexes, key, source, label) => {
            for (const index of indexes) {
                if (!trusted.has(index)) aliases.set(index, { key, source, label });
            }
        };
        const relationKey = index => trusted.get(index)?.key || getAnimeSeriesKey(assigned[index]);
        const hasProviderClaim = index => {
            const item = records[index];
            return IDByIndex.has(index) || getAnimeAniListClaims(item).length > 0
                || [item.source, item.dataSource, item.seriesMetadata?.source].some(isAniListSource);
        };
        // A one-way link can attach an incomplete row only when its AniList
        // claim and original provider title corroborate the typed relation.
        // Keep the separate legacy fallback for reciprocal and local records.
        const verifiedLinks = new Map();
        for (const [id, index] of known) {
            if (counts.get(id) !== 1 || IDByIndex.get(index) !== id) continue;
            const from = records[index];
            for (const {edge,type} of storedAnimeContinuationEdges(from,id)) {
                const otherId = explicitRelationNodeId(edge), otherIndex = known.get(otherId);
                if (otherIndex === undefined || counts.get(otherId) !== 1
                    || IDByIndex.has(otherIndex) || !animeContinuationType(type)
                    || conflictsWithOfficialContinuation(id,otherId,type)) continue;
                const to = records[otherIndex];
                if (!getAnimeAniListClaims(to).includes(otherId) || !matchesStoredProviderTarget(to,edge)) continue;
                if (!verifiedLinks.has(otherIndex)) verifiedLinks.set(otherIndex, new Map());
                verifiedLinks.get(otherIndex).set(relationKey(index), trusted.get(index)?.label || legacySeriesLabel(from));
            }
        }
        const ambiguousLinks = new Set();
        for (const [index, choices] of verifiedLinks) {
            if (choices.size !== 1) {
                ambiguousLinks.add(index);
                needsReview([index], "已驗證的前後作指向不同系列");
                continue;
            }
            const [[key, label]] = choices;
            merge([index], key, "legacy-relations", label);
        }
        const connected = new Map();
        for (const [id, index] of known) {
            if (counts.get(id) !== 1) continue;
            const from = records[index];
            if (IDByIndex.has(index) || ambiguousLinks.has(index)) continue;
            for (const {edge,type} of storedAnimeContinuationEdges(from,id)) {
                const otherId = explicitRelationNodeId(edge), otherIndex = known.get(otherId);
                if (otherIndex === undefined || counts.get(otherId) !== 1 || ambiguousLinks.has(otherIndex)) continue;
                const to = records[otherIndex];
                if (!legacyRelationConfirms(to,id,otherId,edge,type)) continue;
                const reciprocal = storedAnimeContinuationEdges(to,otherId).some(({edge:reverse,type:reverseType}) =>
                    reverseType === oppositeAnimeContinuation(type) && legacyRelationConfirms(from,otherId,id,reverse,reverseType));
                const label = legacySeriesLabel(from), otherLabel = legacySeriesLabel(to);
                const year = legacySeriesYear(from), otherYear = legacySeriesYear(to);
                const fromSlot = legacyGroupWorkKey(from,groupTitleKey(label),true);
                const toSlot = legacyGroupWorkKey(to,groupTitleKey(otherLabel),true);
                const corroborated = !hasProviderClaim(index) && !hasProviderClaim(otherIndex)
                    && label && groupTitleKey(label) === groupTitleKey(otherLabel)
                    && year >= 1900 && otherYear >= 1900 && year !== otherYear
                    && fromSlot && toSlot && fromSlot !== toSlot
                    && ((type === "SEQUEL" && year < otherYear) || (type === "PREQUEL" && year > otherYear));
                if (!IDByIndex.has(otherIndex) && (reciprocal || corroborated)) {
                    if (!connected.has(index)) connected.set(index, new Set());
                    if (!connected.has(otherIndex)) connected.set(otherIndex, new Set());
                    connected.get(index).add(otherIndex);
                    connected.get(otherIndex).add(index);
                }
            }
        }
        const visited = new Set();
        for (const index of connected.keys()) {
            if (visited.has(index)) continue;
            const members = [index];
            visited.add(index);
            for (const member of members) {
                for (const next of connected.get(member)) {
                    if (visited.has(next)) continue;
                    members.push(next);
                    visited.add(next);
                }
            }
            const anchors = new Map(members.map(member => aliases.get(member)).filter(Boolean).map(entry => [entry.key, entry.label]));
            if (anchors.size > 1) {
                needsReview(members.filter(member => !aliases.has(member)), "舊版前後作鏈連到不同的已驗證系列");
                continue;
            }
            const first = members.slice().sort((a,b) => compareAnimeSeriesRelease(records[a],records[b]))[0];
            const [key,label] = [...anchors][0] || [`legacy-relations:${JSON.stringify(String(records[first].id))}`, legacySeriesLabel(records[first])];
            merge(members,key,"legacy-relations",label);
        }
        const titleCandidates = records.flatMap((item, index) => {
            if (!active.has(item) || trusted.has(index) || aliases.has(index) || reviewByIndex.has(index)
                || item.seriesMembership?.mode === "separate" || !ANIME_SERIES_FORMATS.has(legacyFormat(item))
                || hasLegacySeriesIdentityConflict(item)) return [];
            if (IDByIndex.has(index)) {
                const year = Number(item.startDate?.year || item.year);
                if (!Number.isInteger(year) || year < 1900
                    || !getAnimeAniListClaims(item).every(id => !blocked.has(id) && counts.get(id) === 1)) return [];
                return [{ index, titles:animeProviderTitles(item.anilistTitles) }];
            }
            const year = legacySeriesYear(item);
            if (hasProviderClaim(index) || !Number.isInteger(year) || year < 1900) return [];
            const title = hasManualAnimeTitle(item) ? item.canonicalTitle : item.title || item.canonicalTitle;
            return typeof title === "string" ? [{ index, titles:[title] }] : [];
        });
        const providerCandidates = independentProviderSeriesCandidates(records, titleCandidates)
            .filter(indexes => indexes.some(index => IDByIndex.has(index)));
        const candidateCounts = new Map();
        for (const indexes of providerCandidates) {
            for (const index of indexes) candidateCounts.set(index, (candidateCounts.get(index) || 0) + 1);
        }
        for (const indexes of providerCandidates) {
            if (indexes.some(index => candidateCounts.get(index) > 1)) {
                needsReview(indexes, "AniList 原始片名符合多個系列候選");
                continue;
            }
            const first = indexes.slice().sort((a,b) => compareAnimeSeriesRelease(records[a],records[b]))[0];
            const anchor = indexes.find(index => IDByIndex.has(index));
            merge(indexes, relationKey(anchor), "legacy-group", legacySeriesLabel(records[first]));
        }
        const groupsByHash = new Map();
        for (const [group, members] of legacyGroups) {
            const hash = stableHash(group);
            groupsByHash.set(hash, (groupsByHash.get(hash) || 0) + 1);
            for (const { index } of members) {
                if (hasLegacySeriesIdentityConflict(records[index])) needsReview([index], "保存的來源與 AniList ID 有矛盾");
            }
        }
        for (const [index, labels] of competingLabels) {
            if ([...labels.keys()].filter(group => legacyGroups.get(group)?.some(member => member.label && member.work)).length > 1) {
                needsLegacyNameReview([index], "舊版系列欄位指向不同的系列");
            }
        }
        for (const [group, members] of legacyGroups) {
            const eligible = members.filter(({ index, work }) => work && !ambiguousLinks.has(index)
                && records[index].seriesMembership?.mode !== "separate"
                && !hasLegacySeriesIdentityConflict(records[index])
                && getAnimeAniListClaims(records[index]).every(id => !blocked.has(id) && counts.get(id) === 1));
            if (new Set(eligible.map(member => member.work)).size > 1) {
                needsReview(eligible.map(member => member.index)
                    .filter(index => getVerifiedAnimeSeriesMetadata(records[index])?.groupTitle
                        && !trusted.has(index) && !aliases.has(index)),
                    "舊版系列標籤缺少獨立的 AniList 片名或前後作證據");
            }
            const usable = eligible.filter(({ index }) =>
                !hasProviderClaim(index) && !trusted.has(index) && !aliases.has(index));
            const others = usable.filter(member => member.work !== "original");
            const usableSet = new Set(usable);
            const originals = eligible.filter(member => {
                if (member.work !== "original") return false;
                if (usableSet.has(member)) return true;
                const item = records[member.index];
                const providerTitles = animeProviderTitles(item.anilistTitles);
                if (providerTitles.length) {
                    return providerTitles.some(title => legacyTitleSlot(item, group, title, false) === "original");
                }
                // Unlabelled historical homonyms can make a local original
                // ambiguous. They cannot act as a grouping anchor themselves.
                return !item.seriesMetadata && !item.titleSource;
            });
            const year = ({ index }) => legacySeriesYear(records[index]) || 0;
            const bySlot = new Map();
            for (const member of others) {
                if (!bySlot.has(member.work)) bySlot.set(member.work, []);
                bySlot.get(member.work).push(member);
            }
            const distinct = [];
            for (const slot of bySlot.values()) {
                if (slot.length === 1) distinct.push(slot[0]);
                else if (usable.length > slot.length && slot.some(member => member.label)) {
                    needsLegacyNameReview(slot.map(member => member.index), "同一系列有多筆紀錄符合相同季別或作品");
                }
            }
            if (originals.length === 1) {
                if (usableSet.has(originals[0])) distinct.push(originals[0]);
            } else if (distinct.length) {
                const firstFollowup = Math.min(...distinct.map(year));
                const earlier = originals.filter(member => year(member) > 0 && year(member) < firstFollowup);
                const explicit = originals.filter(member => member.label && (!firstFollowup || !year(member) || year(member) < firstFollowup));
                const eligible = explicit.length ? explicit : earlier;
                if (eligible.length === 1 && usableSet.has(eligible[0])) distinct.push(eligible[0]);
                else if (eligible.length > 1) needsLegacyNameReview(eligible.map(member => member.index), "有多部同名首作符合舊系列紀錄");
            }
            if (distinct.length < 2 || !distinct.some(member => member.work !== "original")) continue;
            const explicitSequence = distinct.every(member => member.label);
            const distinctYears = new Set(distinct.map(year).filter(value => value >= 1900));
            const datedSequence = distinct.every(member => year(member) >= 1900);
            const original = distinct.find(member => member.work === "original");
            if (!explicitSequence && (!datedSequence || distinctYears.size < 2
                || (original && distinct.some(member => year(member) < year(original))))) continue;
            const hash = stableHash(group);
            const legacyKey = groupsByHash.get(hash) === 1 ? `legacy-series:${hash}` : `legacy-group:${group}`;
            const label = original?.label || distinct.find(member => member.label)?.label || "";
            merge(distinct.map(member => member.index), legacyKey, "legacy-group", label);
        }
        const natural = index => trusted.has(index) ? { ...trusted.get(index), source:"anilist-relations" } : aliases.get(index)
            || { key:getAnimeSeriesKey(assigned[index]), source:assigned[index].seriesKeySource,
            label:getVerifiedAnimeSeriesMetadata(records[index])?.groupTitle || legacySeriesLabel(records[index]) };
        const choice = index => {
            const seen = new Set([index]);
            let target = index;
            while (records[target].seriesMembership?.mode === "link") {
                const next = byLocalId.get(records[target].seriesMembership.anchor);
                if (next === undefined || seen.has(next)) return { key:seriesLocalKey(records[index].id), source:"manual-series", label:"" };
                seen.add(next);
                target = next;
            }
            if (records[target].seriesMembership?.mode === "separate") {
                return target === index
                    ? { key:seriesLocalKey(records[index].id), source:"manual-series", label:legacySeriesLabel(records[index]) }
                    : natural(index);
            }
            return natural(target);
        };
        const projected = assigned.map((item, index) => {
            if (!active.has(records[index])) return item;
            const { key, source, label } = choice(index);
            return { ...item, seriesKey:key, seriesKeySource:source, legacySeriesGroupTitle:label };
        });
        return { projected, reviewByIndex, relationComponents, membershipEvidence, relationAudit };
    }

    function projectAnimeSeries(list) {
        return describeAnimeSeriesProjection(list).projected;
    }

    function getAnimeSeriesDisplayLabel(item) {
        return getVerifiedAnimeSeriesMetadata(item)?.groupTitle || item?.legacySeriesGroupTitle || "";
    }

    function getAnimeSeriesSuggestions(list, localId) {
        const records = arrayOf(list);
        const active = activeSeriesRecords(records);
        const item = active.find(row => String(row.id) === String(localId));
        if (!item) return [];
        const { projected, relationAudit } = describeAnimeSeriesProjection(records);
        const index = records.indexOf(item), currentGroup = getAnimeSeriesKey(projected[index]);
        const pending = new Set();
        const uncertain = new Set(["unverified-source-identity","unverified-target-identity","reciprocal-evidence-required",
            "independent-reciprocal-evidence-required"]);
        for (const edge of relationAudit.edges) {
            if (edge.accepted || !uncertain.has(edge.reason)) continue;
            if (edge.sourceIndex === index && edge.targetIndex !== null) pending.add(edge.targetIndex);
            if (edge.targetIndex === index && edge.sourceIndex !== null) pending.add(edge.sourceIndex);
        }
        const candidates = row => [row.groupTitle,row.seriesGroupTitle,row.title,row.canonicalTitle,
            ...arrayOf(row.aliases),...arrayOf(getVerifiedAnimeSeriesMetadata(row)?.aliases)]
            .flatMap(title => typeof title === "string" ? [seriesTitleKey(title),legacyTitleBase(title)] : []).filter(Boolean);
        const keys = new Set(candidates(item));
        return active.filter(row => {
            if (row === item || hasLegacySeriesIdentityConflict(row)) return false;
            const other = records.indexOf(row);
            return getAnimeSeriesKey(projected[other]) !== currentGroup
                && (pending.has(other) || candidates(row).some(key => keys.has(key)));
        }).sort(compareAnimeSeriesRelease);
    }

    function animeSeriesMemberStamp(item) {
        return JSON.stringify([String(item.id), animeAniListIdentitySnapshot(item), item.title,
            item.groupTitle, item.seriesGroupTitle, item.seriesMembership]);
    }

    function prepareAnimeSeriesMembership(list, localId, anchorId, updatedAt) {
        const active = activeSeriesRecords(list);
        const item = active.find(row => String(row.id) === String(localId));
        if (!item) return null;
        if (anchorId === null) return { mode:"separate", updatedAt };
        if (anchorId === "") return { mode:"automatic", updatedAt };
        const seen = new Set([String(localId)]);
        const rows = new Map(active.map(row => [String(row.id), row]));
        let target = rows.get(String(anchorId));
        while (target) {
            const id = String(target.id);
            if (seen.has(id)) return null;
            seen.add(id);
            if (target.seriesMembership?.mode !== "link") return { mode:"link", anchor:String(anchorId), updatedAt };
            target = rows.get(target.seriesMembership.anchor);
        }
        return null;
    }

    function normalizeSongTitle(value) {
        return normalizeText(String(value || "")
            .replace(/\b(?:tv|anime)\s*size\b/gi, "")
            .replace(/\b(?:opening|ending)\s*(?:version|ver\.?)\b/gi, "")
            .replace(/[（(]\s*(?:tv|anime)\s*size\s*[）)]/gi, ""));
    }
    function normalizeArtistName(value) {
        return normalizeText(String(value || "").replace(/\b(?:feat\.?|featuring|ft\.?)\b[\s\S]*$/i, ""));
    }
    function normalizeThemeSong(song, type, index) {
        const normalizedType = String(song?.type || type || "OP").toUpperCase() === "ED" ? "ED" : "OP";
        const sequence = Math.max(1, numberOr(song?.sequence, index + 1));
        const title = String(song?.title || song?.rawText || "").trim();
        const artist = String(song?.artist || "").trim();
        return {
            ...song,
            id: song?.id || `theme-${stableHash(`${normalizedType}|${sequence}|${title}|${artist}`)}`,
            type: normalizedType,
            sequence,
            title,
            nativeTitle: String(song?.nativeTitle || "").trim(),
            artist,
            episodeRange: String(song?.episodeRange || "").trim(),
            spotifyTrackId: String(song?.spotifyTrackId || ""),
            spotifyUrl: String(song?.spotifyUrl || ""),
            spotifyEmbedUrl: String(song?.spotifyEmbedUrl || ""),
            spotifyMatchStatus: song?.spotifyMatchStatus || "unmatched",
            spotifyMatchScore: numberOr(song?.spotifyMatchScore),
            sourceName: String(song?.sourceName || ""),
            sourceUrl: String(song?.sourceUrl || ""),
            manuallyCorrected: Boolean(song?.manuallyCorrected),
            unavailableOnSpotify: Boolean(song?.unavailableOnSpotify),
            updatedAt: iso(song?.updatedAt || new Date().toISOString())
        };
    }
    function normalizeThemeSongs(value) {
        const themes = value && typeof value === "object" ? value : {};
        const normalizeGroup = (songs, type) => arrayOf(songs)
            .map((song, index) => normalizeThemeSong(song, type, index))
            .sort((a, b) => a.sequence - b.sequence || a.title.localeCompare(b.title));
        return {
            openings:normalizeGroup(themes.openings, "OP"),
            endings:normalizeGroup(themes.endings, "ED")
        };
    }

    function getAnimePlatformPresentation(anime) {
        const labelKey = label => label.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
        const links = new Map();
        for (const link of arrayOf(anime?.streamingLinks)) {
            if (typeof link?.site !== "string" || typeof link.url !== "string" || !validHttpUrl(link.url)) continue;
            const site = link.site.trim();
            const key = labelKey(site);
            if (key && !links.has(key)) links.set(key, { site, url:link.url });
        }
        const custom = new Map();
        for (const label of String(anime?.customPlatform ?? anime?.platform ?? "").split("、")) {
            const key = labelKey(label);
            if (key && !links.has(key) && !custom.has(key)) custom.set(key, label.trim());
        }
        return { links:[...links.values()], customLabel:[...custom.values()].join("、") };
    }

    function migrateAnime(item, now = new Date().toISOString()) {
        const currentEpisode = numberOr(item.currentEpisode ?? item.watched, 0);
        const reviewWatched = Math.max(0, numberOr(item.reviewWatched, 0));
        const totalRaw = item.totalEpisodes ?? item.episodes;
        const totalEpisodes = Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : totalRaw || null;
        const customPlatform = item.customPlatform ?? item.platform ?? "";
        const platform = item.platform || customPlatform || getAnimePlatformPresentation(item).links.map(link => link.site).join("、");
        const createdAt = iso(item.createdAt || item.addedAt || now);
        const manualTitle = hasManualAnimeTitle(item);
        const localizedTitle = localizedStoredTitle(item.title || "未命名作品", manualTitle);
        return {
            ...item,
            id: item.id || uuid(),
            title: localizedTitle,
            displayTitle:localizedStoredTitle(item.displayTitle || localizedTitle, manualTitle),
            canonicalTitle:localizedStoredTitle(item.canonicalTitle || localizedTitle, manualTitle),
            ...(item.groupTitle || item.seriesGroupTitle
                ? { groupTitle:localizedStoredTitle(item.groupTitle || item.seriesGroupTitle, false) } : {}),
            aliases: localizedAliasList([item.title, localizedTitle, ...arrayOf(item.aliases)]),
            status: item.status || item.category || "backlog",
            category: item.category || item.status || "backlog",
            platform,
            customPlatform,
            tags: arrayOf(item.tags || item.customTags),
            currentEpisode,
            watched: currentEpisode,
            reviewWatched,
            reviewSessionActive:item.reviewSessionActive === true || (item.reviewSessionActive == null && item.category === "review"),
            reviewStartedAt:item.reviewStartedAt ? iso(item.reviewStartedAt) : null,
            reviewCompletedAt:item.reviewCompletedAt ? iso(item.reviewCompletedAt) : null,
            totalEpisodes,
            episodes: totalEpisodes ?? item.episodes ?? "??",
            rating: item.rating ?? null,
            notes: item.notes ?? item.note ?? "",
            note: item.note ?? item.notes ?? "",
            poster: item.poster || item.coverImage || "",
            synopsis: item.synopsis || item.description || "",
            year: item.year || null,
            season: item.season || "",
            broadcastDay: item.broadcastDay || "",
            broadcastTime: item.broadcastTime || "",
            nextEpisodeAt: item.nextEpisodeAt || (item.nextAiringAt ? new Date(Number(item.nextAiringAt) * 1000).toISOString() : null),
            releaseDate: item.releaseDate || null,
            nextSeasonDate: item.nextSeasonDate || null,
            reminderEnabled: Boolean(item.reminderEnabled),
            themeSongs: normalizeThemeSongs(item.themeSongs),
            addedAt: iso(item.addedAt || createdAt),
            createdAt,
            updatedAt: iso(item.updatedAt || createdAt),
            lastWatchedAt: item.lastWatchedAt ? iso(item.lastWatchedAt) : null,
            deletedAt: item.deletedAt || null
        };
    }

    function migrateList(list, now) {
        return assignAnimeSeriesIdentity(arrayOf(list).map(item => migrateAnime(item || {}, now))).list;
    }

    function getAnimeTitlePresentation(anime) {
        const metadata = getVerifiedAnimeSeriesMetadata(anime);
        if (metadata && !hasManualAnimeTitle(anime) && !getAnimeSeriesMetadataReview(anime)) {
            return { title:metadata.title, year:metadata.startDate?.year || Number(anime?.startDate?.year || anime?.year) || null };
        }
        const structuredYear = Number(anime?.startDate?.year ?? anime?.year);
        const year = Number.isInteger(structuredYear) && structuredYear > 0 ? structuredYear : null;
        const manual = hasManualAnimeTitle(anime);
        const storedTitle = String(anime?.title || "");
        const trailingYear = storedTitle.match(/\s*[（(]\s*((?:19|20)\d{2})\s*年?\s*[）)]\s*$/u);
        const matchingYear = Boolean(year && trailingYear && Number(trailingYear[1]) === year);
        const titleWithoutYear = trailingYear ? storedTitle.slice(0,trailingYear.index) : storedTitle;
        const title = !manual && !hasAnimeParentRelation(anime)
            ? titleWithoutYear.replace(/([（(]\s*ONA)外傳(\s*(?:[・·\-－—]\s*(?:19|20)\d{2}\s*年?)?\s*[）)]\s*)$/iu, "$1$2")
            : titleWithoutYear;
        return {
            title:matchingYear ? title.trim() : title + (trailingYear?.[0] || ""),
            year:year && (!manual || !trailingYear || matchingYear) ? year : null
        };
    }

    function getAnimeAniListIdentity(item) {
        if (!item || typeof item !== "object") return "";
        if (item.identitySource === "legacy-work-sourceId") return "";
        const values = [item.anilistId, item.aniListId];
        if (String(item.source || item.dataSource || "").toLowerCase() === "anilist") values.push(item.sourceId);
        if (item.anilistTitles && typeof item.anilistTitles === "object") {
            values.push(item.sourceId);
        }
        for (const value of values) {
            const numeric = Number(value);
            if (Number.isSafeInteger(numeric) && numeric > 0) return String(numeric);
        }
        return "";
    }

    function normalizeAniListMediaId(value) {
        if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/u.test(value.trim()))) return "";
        const number = Number(value);
        return Number.isInteger(number) && number > 0 && number <= 2147483647 ? String(number) : "";
    }

    const hasAniListIdentityValue = value => value != null && value !== "";
    const isAniListSource = source => typeof source === "string" && source.trim().toLowerCase() === "anilist";

    function getAnimeAniListClaims(item) {
        const values = [item?.anilistId, item?.aniListId];
        if ([item?.source, item?.dataSource].some(isAniListSource)) values.push(item?.sourceId);
        return [...new Set(values.map(normalizeAniListMediaId).filter(Boolean))];
    }

    function getConfirmedAnimeAniListId(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)
            || ["legacy-title-year-format", "legacy-work-sourceId"].includes(item.identitySource)) return "";
        const sources = [item.source, item.dataSource].filter(hasAniListIdentityValue);
        if (!sources.length || !sources.every(isAniListSource)) return "";
        const explicit = [item.anilistId, item.aniListId].filter(hasAniListIdentityValue);
        // Older title matching could fill anilistId while leaving a preexisting source label.
        const id = normalizeAniListMediaId(item.sourceId);
        // A work entry could have copied its local ID to sourceId in earlier releases.
        if (!id || (!explicit.length && [item.id, item.localIdReassignedFrom].some(value => normalizeAniListMediaId(value) === id))) return "";
        return explicit.every(value => normalizeAniListMediaId(value) === id) ? id : "";
    }

    const anilistIdentityFields = ["anilistId", "aniListId", "source", "dataSource", "sourceId", "identitySource"];

    function hasUniqueConfirmedAnimeAniListId(list, item) {
        const id = getConfirmedAnimeAniListId(item);
        return Boolean(id) && !arrayOf(list).some(row => row !== item && getAnimeAniListClaims(row).includes(id));
    }

    function animeAniListIdentitySnapshot(item) {
        return JSON.stringify([...anilistIdentityFields, "createdAt", "addedAt", "trackingLifecycleResetAt"]
            .map(key => item?.[key]));
    }

    function confirmAnimeAniListIdentity(list, localId, snapshot, mediaId, now = new Date().toISOString(), { allowRelink = false } = {}) {
        const id = normalizeAniListMediaId(mediaId);
        const rows = arrayOf(list);
        if (!id) return { reason:"invalid-id" };
        const matches = rows.map((item, index) => ({ item, index }))
            .filter(({ item }) => item && String(item.id) === String(localId));
        if (matches.length !== 1) return { reason:"ambiguous-record" };
        const { item, index } = matches[0];
        if (item.deletedAt || item.category === "_deleted" || (!allowRelink && hasUniqueConfirmedAnimeAniListId(rows, item))
            || animeAniListIdentitySnapshot(item) !== snapshot) return { reason:"record-changed" };
        if (rows.some((row, position) => position !== index && getAnimeAniListClaims(row).includes(id))) {
            return { reason:"identity-already-claimed" };
        }
        const confirmationAt = new Date(Math.max(Date.parse(now), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
        const previous = Object.fromEntries(anilistIdentityFields.filter(key => hasAniListIdentityValue(item[key]))
            .map(key => [key, item[key]]));
        const anime = { ...item, anilistId:Number(id), source:"anilist", sourceId:id,
            identitySource:"user-confirmed-anilist", identityConfirmedAt:confirmationAt, updatedAt:confirmationAt };
        if (hasAniListIdentityValue(item.aniListId)) anime.aniListId = Number(id);
        if (hasAniListIdentityValue(item.dataSource)) anime.dataSource = "anilist";
        if (Object.keys(previous).length) anime.previousUnconfirmedIdentity = previous;
        const next = rows.slice();
        next[index] = anime;
        return { list:next, anime };
    }

    function recoverLegacyAnimeIdentities(list, state = {}, now = new Date().toISOString()) {
        const records = arrayOf(list).map((item, index) => ({ item, index }));
        const localIdCounts = new Map();
        records.forEach(({ item }) => {
            const localId = String(item?.id ?? "");
            if (localId) localIdCounts.set(localId, (localIdCounts.get(localId) || 0) + 1);
        });

        const nestedEntries = arrayOf(state?.works).flatMap(work => arrayOf(work?.mediaEntries));
        const availableEntries = nestedEntries.length ? nestedEntries : arrayOf(state?.mediaEntries);
        const animeEntries = availableEntries.filter(entry => String(entry?.mediaType || "").toLowerCase() === "anime");
        const sourceIdCounts = new Map();
        animeEntries.forEach(entry => {
            for (const id of getAnimeAniListClaims(entry)) sourceIdCounts.set(id, (sourceIdCounts.get(id) || 0) + 1);
        });

        const explicitOwners = new Map();
        records.forEach(record => {
            for (const identity of getAnimeAniListClaims(record.item)) {
                if (!explicitOwners.has(identity)) explicitOwners.set(identity, []);
                explicitOwners.get(identity).push(record);
            }
        });

        const recovered = [];
        const skipped = [];
        const skip = (record, reason, details = {}) => skipped.push({
            localId:String(record.item?.id ?? ""),
            reason,
            ...details
        });

        const next = records.map(record => {
            const item = record.item;
            if (!item || typeof item !== "object") return item;
            if (getConfirmedAnimeAniListId(item)) return item;

            const localId = String(item.id ?? "");
            if (!localId || localIdCounts.get(localId) !== 1) {
                skip(record, "ambiguous-local-id", { matches:localIdCounts.get(localId) || 0 });
                return item;
            }

            const matchingEntries = animeEntries.filter(entry => String(entry?.id ?? "") === localId);
            if (matchingEntries.length !== 1) {
                skip(record, "ambiguous-media-entry", { matches:matchingEntries.length });
                return item;
            }

            const entry = matchingEntries[0];
            const sourceId = getConfirmedAnimeAniListId(entry);
            if (!sourceId) {
                skip(record, "unverified-source-id");
                return item;
            }
            if ([item.source, item.dataSource].filter(hasAniListIdentityValue).some(source => !isAniListSource(source))
                || [item.anilistId, item.aniListId, item.sourceId].filter(hasAniListIdentityValue)
                    .some(value => normalizeAniListMediaId(value) !== sourceId)
                || ["legacy-title-year-format", "legacy-work-sourceId"].includes(item.identitySource)) {
                skip(record, "conflicting-local-identity");
                return item;
            }
            if (sourceIdCounts.get(sourceId) !== 1) {
                skip(record, "ambiguous-source-id", { sourceId, matches:sourceIdCounts.get(sourceId) || 0 });
                return item;
            }

            const animeTitles = animeIdentityTitles(item);
            const entryTitles = animeIdentityTitles(entry);
            const titleOverlap = [...animeTitles].filter(title => entryTitles.has(title));
            if (!titleOverlap.length) {
                skip(record, "title-alias-mismatch", { sourceId });
                return item;
            }

            const conflictingOwners = arrayOf(explicitOwners.get(sourceId)).filter(owner => owner.index !== record.index);
            if (conflictingOwners.length) {
                skip(record, "conflicting-explicit-identity", {
                    sourceId,
                    conflictingLocalIds:conflictingOwners.map(owner => owner.item?.id)
                });
                return item;
            }

            const updated = {
                ...item,
                anilistId:Number(sourceId),
                source:"anilist",
                sourceId,
                identitySource:"verified-work-anilist",
                identityRecoveredAt:iso(now)
            };
            recovered.push({
                localId:item.id,
                anilistId:sourceId,
                deleted:Boolean(item.deletedAt),
                titleOverlap
            });
            return updated;
        });

        const reasonCounts = skipped.reduce((counts, item) => {
            counts[item.reason] = (counts[item.reason] || 0) + 1;
            return counts;
        }, {});
        return {
            list:next,
            changed:recovered.length > 0,
            recoveredCount:recovered.length,
            recovered,
            skipped,
            report:{
                total:records.length,
                explicitBefore:records.filter(record => Boolean(getConfirmedAnimeAniListId(record.item))).length,
                recoveredCount:recovered.length,
                skippedCount:skipped.length,
                reasonCounts,
                recovered
            }
        };
    }

    function collectActiveAnimeAniListIds(list) {
        return [...new Set(arrayOf(list)
            .filter(item => item && !item.deletedAt && item.category !== "_deleted")
            .map(getConfirmedAnimeAniListId)
            .filter(Boolean)
            .map(Number)
            .filter(value => Number.isSafeInteger(value) && value > 0))];
    }

    function legacyAnimeIdentityKey(item) {
        if (!item || getAnimeAniListIdentity(item)) return "";
        const startDate = item.startDate && typeof item.startDate === "object" ? item.startDate : {};
        const year = Number(startDate.year ?? item.year);
        const format = String(item.format || item.mediaType || item.type || "").trim().toUpperCase();
        const title = String(item.canonicalTitle || item.displayTitle || item.title || "")
            .normalize("NFKC")
            .toLocaleLowerCase()
            .replace(/\s*[（(]\s*(?:19|20)\d{2}\s*年?\s*[）)]\s*$/u, "")
            .replace(/[\s\p{P}]+/gu, "")
            .trim();
        const group = normalizeText(item.groupTitle || item.seriesTitle || item.title || "");
        return title && group && Number.isInteger(year) && year > 0 && format ? `legacy:${title}|${year}|${format}|${group}` : "";
    }

    function animeIdentityTitles(item) {
        const titles = item?.anilistTitles && typeof item.anilistTitles === "object" ? item.anilistTitles : {};
        return new Set([
            item?.title,
            item?.displayTitle,
            item?.canonicalTitle,
            titles.native,
            titles.english,
            titles.romaji,
            ...arrayOf(item?.aliases)
        ].map(value => normalizeText(String(value || "").replace(/\s*[（(]\s*(?:19|20)\d{2}\s*年?\s*[）)]\s*$/u, ""))).filter(Boolean));
    }

    function isConservativeLegacyShadowMatch(legacy, known) {
        if (!legacy || !known || getAnimeAniListIdentity(legacy) || !getAnimeAniListIdentity(known)) return false;
        const legacyYear = Number(legacy?.startDate?.year ?? legacy?.year);
        const knownYear = Number(known?.startDate?.year ?? known?.year);
        const legacyFormat = String(legacy?.format || legacy?.mediaType || legacy?.type || "").trim().toUpperCase();
        const knownFormat = String(known?.format || known?.mediaType || known?.type || "").trim().toUpperCase();
        if (!Number.isInteger(legacyYear) || legacyYear <= 0 || legacyYear !== knownYear) return false;
        if (!legacyFormat || legacyFormat !== knownFormat) return false;

        const legacyGroup = normalizeText(legacy.groupTitle || legacy.seriesTitle || legacy.title || "");
        const knownGroup = normalizeText(known.groupTitle || known.seriesTitle || known.title || "");
        if (!legacyGroup || legacyGroup !== knownGroup) return false;

        const legacyTitles = animeIdentityTitles(legacy);
        return [...animeIdentityTitles(known)].some(title => legacyTitles.has(title));
    }

    function uniqueMergedArray(values) {
        const seen = new Set();
        return values.flatMap(arrayOf).filter(value => {
            let key;
            try { key = typeof value === "object" ? JSON.stringify(value) : `${typeof value}:${String(value)}`; }
            catch { key = String(value); }
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function mergeTextValues(records, field) {
        return [...new Set(records.map(record => String(record?.[field] || "").trim()).filter(Boolean))].join("\n\n");
    }

    function animeReferenceCount(state, animeId) {
        const target = String(animeId), matches = value => String(value) === target;
        let count = 0;
        for (const store of [state?.eventOverrides, state?.eventAnimeOverrides]) {
            Object.values(store && typeof store === "object" ? store : {}).forEach(value => {
                if (!value || typeof value !== "object") return;
                ANIME_REFERENCE_FIELDS.forEach(field => { count += arrayOf(value[field]).filter(matches).length; });
            });
        }
        count += arrayOf(state?.watchHistory).filter(record => matches(record?.animeId)).length;
        count += arrayOf(state?.works).flatMap(work => arrayOf(work?.mediaEntries)).filter(entry => entry?.mediaType === "anime" && matches(entry?.id)).length;
        if (matches(state?.themeUndo?.animeId)) count++;
        if (state?.themeCache && Object.prototype.hasOwnProperty.call(state.themeCache, `source:${target}`)) count++;
        return count;
    }

    function chooseCanonicalDuplicate(records, state) {
        return records.slice().sort((a, b) =>
            Number(Boolean(a.legacyIdentityBound)) - Number(Boolean(b.legacyIdentityBound))
            || animeReferenceCount(state, b.item.id) - animeReferenceCount(state, a.item.id)
            || Number(!b.item.deletedAt) - Number(!a.item.deletedAt)
            || Number(Boolean(b.item.titleManuallyEdited || b.item.titleSource === "manual" || b.item.manualTitle === true))
                - Number(Boolean(a.item.titleManuallyEdited || a.item.titleSource === "manual" || a.item.manualTitle === true))
            || Date.parse(a.item.createdAt || a.item.addedAt || 0) - Date.parse(b.item.createdAt || b.item.addedAt || 0)
            || a.index - b.index
        )[0];
    }

    function mergeDuplicateAnimeRecords(records, canonicalRecord) {
        const ordered = records.map(record => record.item);
        const canonical = canonicalRecord.item;
        const merged = { ...canonical };
        for (const item of ordered) {
            Object.entries(item).forEach(([key, value]) => {
                if ((merged[key] === undefined || merged[key] === null || merged[key] === "") && value !== undefined && value !== null && value !== "") merged[key] = value;
            });
        }

        const manual = ordered
            .filter(item => item.titleManuallyEdited === true || item.titleSource === "manual" || item.manualTitle === true)
            .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))[0];
        if (manual) {
            merged.title = manual.title;
            merged.displayTitle = manual.displayTitle || manual.title;
            merged.titleSource = "manual";
            merged.titleManuallyEdited = true;
            if (manual.manualTitle === true) merged.manualTitle = true;
        }

        merged.aliases = uniqueMergedArray(ordered.flatMap(item => [item.title, item.displayTitle, item.canonicalTitle, ...arrayOf(item.aliases)])).filter(Boolean);
        for (const field of ["tags", "customTags", "relations", "streamingLinks"]) merged[field] = uniqueMergedArray(ordered.map(item => item[field]));
        merged.themeSongs = ordered.reduce((songs, item) => mergeThemeSongs(songs, item.themeSongs), { openings:[], endings:[] });

        const resetTimes = ordered
            .map(item => Date.parse(item.trackingLifecycleResetAt || ""))
            .filter(Number.isFinite);
        const latestResetTime = resetTimes.length ? Math.max(...resetTimes) : null;
        const lifecycleRecords = latestResetTime === null
            ? ordered
            : ordered.filter(item => Date.parse(item.trackingLifecycleResetAt || "") === latestResetTime);
        const progress = Math.max(...lifecycleRecords.map(item => numberOr(item.currentEpisode ?? item.watched)));
        merged.currentEpisode = progress;
        merged.watched = progress;
        merged.reviewWatched = Math.max(...lifecycleRecords.map(item => Math.max(0, numberOr(item.reviewWatched))));
        if (latestResetTime !== null) {
            const lifecycleOwner = lifecycleRecords.slice().sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))[0];
            merged.trackingLifecycleResetAt = new Date(latestResetTime).toISOString();
            merged.progress = numberOr(lifecycleOwner?.progress ?? lifecycleOwner?.currentEpisode ?? lifecycleOwner?.watched);
            merged.lastWatchedAt = lifecycleOwner?.lastWatchedAt || null;
            merged.reviewSessionActive = lifecycleOwner?.reviewSessionActive === true;
            merged.reviewStartedAt = lifecycleOwner?.reviewStartedAt || null;
            merged.reviewCompletedAt = lifecycleOwner?.reviewCompletedAt || null;
        }
        for (const field of ["review", "note", "notes", "memo"]) {
            const value = mergeTextValues(ordered, field);
            if (value) merged[field] = value;
        }
        const platforms = [...new Set(ordered.map(item => String(item.customPlatform || "").trim()).filter(Boolean))];
        if (platforms.length) merged.customPlatform = platforms.join("、");
        if (merged.rating == null) merged.rating = ordered.find(item => item.rating != null)?.rating ?? null;

        const active = ordered.filter(item => !item.deletedAt);
        const tombstones = ordered.filter(item => item.deletedAt);
        const preferredActive = active.slice().sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))[0];
        const preferredManualCategory = active
            .filter(item => item.categorySource === "manual" || item.categoryManuallyEdited === true)
            .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))[0];
        const latestDeletion = tombstones.slice().sort((a, b) => Date.parse(b.deletedAt || b.updatedAt || 0) - Date.parse(a.deletedAt || a.updatedAt || 0))[0];
        const deletionIsNewest = latestDeletion && (!preferredActive
            || Date.parse(latestDeletion.deletedAt || latestDeletion.updatedAt || 0) >= Date.parse(preferredActive.updatedAt || 0));
        if (active.length && !deletionIsNewest) {
            const categoryOwner = preferredManualCategory || preferredActive;
            merged.deletedAt = null;
            merged.category = categoryOwner.category === "_deleted" ? "backlog" : categoryOwner.category;
            if (preferredManualCategory) merged.categorySource = "manual";
            else if (categoryOwner.categorySource !== undefined) merged.categorySource = categoryOwner.categorySource;
            else delete merged.categorySource;
            if (preferredManualCategory) merged.categoryManuallyEdited = true;
            else if (Object.prototype.hasOwnProperty.call(categoryOwner, "categoryManuallyEdited")) merged.categoryManuallyEdited = categoryOwner.categoryManuallyEdited;
            else delete merged.categoryManuallyEdited;
        } else {
            merged.deletedAt = latestDeletion?.deletedAt || latestDeletion?.updatedAt || null;
            merged.category = "_deleted";
            if (latestDeletion?.deletedFromCategory) merged.deletedFromCategory = latestDeletion.deletedFromCategory;
        }

        const createdTimes = ordered.map(item => Date.parse(item.createdAt || item.addedAt || "")).filter(Number.isFinite);
        const addedTimes = ordered.map(item => Date.parse(item.addedAt || item.createdAt || "")).filter(Number.isFinite);
        const updatedTimes = ordered.map(item => Date.parse(item.updatedAt || "")).filter(Number.isFinite);
        if (createdTimes.length) merged.createdAt = new Date(Math.min(...createdTimes)).toISOString();
        if (addedTimes.length) merged.addedAt = new Date(Math.min(...addedTimes)).toISOString();
        if (updatedTimes.length) merged.updatedAt = new Date(Math.max(...updatedTimes)).toISOString();
        merged.id = canonical.id;
        return migrateAnime(merged, merged.updatedAt);
    }

    function remapReferenceArray(value, idMap) {
        return [...new Set(arrayOf(value).map(id => idMap.get(String(id)) ?? id))];
    }

    function remapOverrideReferences(overrides, idMap, workIdMap = new Map()) {
        const result = {};
        Object.entries(overrides && typeof overrides === "object" ? overrides : {}).forEach(([key, value]) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) { result[key] = value; return; }
            const next = { ...value };
            ANIME_REFERENCE_FIELDS.forEach(field => { if (Array.isArray(next[field])) next[field] = remapReferenceArray(next[field], idMap); });
            ["includeWorkIds", "excludeWorkIds"].forEach(field => { if (Array.isArray(next[field])) next[field] = remapReferenceArray(next[field], workIdMap); });
            result[key] = next;
        });
        return result;
    }

    function remapWorksForDuplicateAnime(works, idMap) {
        const next = arrayOf(works).map(work => ({ ...work, mediaEntries:arrayOf(work?.mediaEntries).map(entry => ({ ...entry })) }));
        const ownerById = new Map(), workIdMap = new Map();
        next.forEach(work => {
            const uniqueEntries = new Map();
            work.mediaEntries.forEach(entry => {
                const originalId = String(entry.id);
                const mappedId = entry.mediaType === "anime" ? idMap.get(originalId) : null;
                const updated = mappedId ? { ...entry, id:mappedId } : entry;
                const key = `${updated.mediaType || "anime"}:${String(updated.id)}`;
                const old = uniqueEntries.get(key);
                uniqueEntries.set(key, old ? { ...updated, ...old, aliases:uniqueMergedArray([old.aliases, updated.aliases]) } : updated);
            });
            work.mediaEntries = [...uniqueEntries.values()];
        });
        next.forEach(work => {
            work.mediaEntries = work.mediaEntries.filter(entry => {
                if (entry.mediaType !== "anime") return true;
                const id = String(entry.id), owner = ownerById.get(id);
                if (!owner) { ownerById.set(id, work); return true; }
                workIdMap.set(String(work.workId), String(owner.workId));
                owner.aliases = uniqueMergedArray([owner.aliases, work.aliases, entry.aliases, entry.title]).filter(Boolean);
                return false;
            });
        });
        return { works:next.filter(work => work.mediaEntries.length > 0), workIdMap };
    }

    function remapAnimeAuxiliaryState(state, idMap) {
        const worksResult = remapWorksForDuplicateAnime(state?.works, idMap);
        const workIdMap = worksResult.workIdMap;
        const themeCache = { ...(state?.themeCache || {}) };
        idMap.forEach((canonicalId, duplicateId) => {
            if (String(canonicalId) === String(duplicateId)) return;
            const oldKey = `source:${duplicateId}`, canonicalKey = `source:${canonicalId}`;
            if (Object.prototype.hasOwnProperty.call(themeCache, oldKey) && !Object.prototype.hasOwnProperty.call(themeCache, canonicalKey)) themeCache[canonicalKey] = themeCache[oldKey];
            delete themeCache[oldKey];
        });
        return {
            ...(state || {}),
            eventOverrides:remapOverrideReferences(state?.eventOverrides, idMap, workIdMap),
            eventAnimeOverrides:remapOverrideReferences(state?.eventAnimeOverrides, idMap, workIdMap),
            watchHistory:arrayOf(state?.watchHistory).map(record => ({ ...record, animeId:idMap.get(String(record?.animeId)) ?? record?.animeId })),
            works:worksResult.works,
            mangaReadHistory:arrayOf(state?.mangaReadHistory).map(record => ({ ...record, workId:workIdMap.get(String(record?.workId)) ?? record?.workId })),
            themeCache,
            themeUndo:state?.themeUndo?.animeId != null ? { ...state.themeUndo, animeId:idMap.get(String(state.themeUndo.animeId)) ?? state.themeUndo.animeId } : state?.themeUndo ?? null
        };
    }

    function describeAnimeIdentity(item) {
        return {
            localId:item?.id ?? null,
            anilistId:getAnimeAniListIdentity(item) || null,
            sourceId:item?.sourceId ?? null,
            title:item?.title || "",
            aliases:arrayOf(item?.aliases),
            year:item?.startDate?.year ?? item?.year ?? null,
            startDate:item?.startDate ?? null,
            format:item?.format || item?.mediaType || null,
            relations:arrayOf(item?.relations),
            createdAt:item?.createdAt || item?.addedAt || null,
            deletedAt:item?.deletedAt || null
        };
    }

    function auxiliaryIdentityMatches(value, anime, confirmedIdentity = false) {
        if (!value || typeof value !== "object" || !anime) return false;
        const identify = confirmedIdentity ? getConfirmedAnimeAniListId : getAnimeAniListIdentity;
        const targetAniListId = identify(anime);
        const valueAniListId = identify(value);
        if (targetAniListId && valueAniListId) return targetAniListId === valueAniListId;
        const targetMalId = String(anime.malId ?? anime.idMal ?? anime.externalIds?.malId ?? "");
        const valueMalId = String(value.malId ?? value.idMal ?? value.externalIds?.malId ?? "");
        if (targetMalId && valueMalId) return targetMalId === valueMalId;
        return false;
    }

    function remapCollisionAuxiliaryState(state, reassignments, confirmedIdentity) {
        if (!reassignments.length) return { ...(state || {}) };
        const remapContextId = (value, context) => {
            const oldId = String(value ?? "");
            if (!oldId) return value;
            const match = reassignments.find(item => item.oldId === oldId && auxiliaryIdentityMatches(context, item.record, confirmedIdentity));
            return match ? match.newId : value;
        };
        const works = arrayOf(state?.works).map(work => {
            const entries = arrayOf(work?.mediaEntries).map(entry => entry?.mediaType === "anime"
                ? { ...entry, id:remapContextId(entry.id, entry) }
                : { ...entry });
            if (confirmedIdentity) return { ...work, mediaEntries:entries };
            const unique = new Map();
            entries.forEach(entry => {
                const key = `${entry.mediaType || "anime"}:${String(entry.id)}`;
                const previous = unique.get(key);
                unique.set(key, previous ? { ...entry, ...previous, aliases:uniqueMergedArray([previous.aliases, entry.aliases]) } : entry);
            });
            return { ...work, mediaEntries:[...unique.values()] };
        });
        const watchHistory = arrayOf(state?.watchHistory).map(record => ({
            ...record,
            animeId:remapContextId(record?.animeId, record)
        }));
        const themeUndo = state?.themeUndo?.animeId != null
            ? { ...state.themeUndo, animeId:remapContextId(state.themeUndo.animeId, state.themeUndo) }
            : state?.themeUndo ?? null;
        return { ...(state || {}), works, watchHistory, themeUndo };
    }

    function ensureUniqueLocalAnimeIds(list, state = {}, options = {}) {
        const records = migrateList(list).map((item, index) => ({ item, index }));
        const byLocalId = new Map();
        records.forEach(record => {
            const id = String(record.item.id ?? "");
            if (id) (byLocalId.get(id) || (byLocalId.set(id, []), byLocalId.get(id))).push(record);
        });
        const usedIds = new Set(records.map(record => String(record.item.id)));
        const makeId = typeof options.idFactory === "function" ? options.idFactory : uuid;
        const reassignments = [], collisions = [];
        for (const [oldId, group] of byLocalId) {
            if (group.length < 2) continue;
            const ordered = group.slice().sort((a, b) =>
                Number(Boolean(a.item.deletedAt)) - Number(Boolean(b.item.deletedAt))
                || animeReferenceCount(state, b.item.id) - animeReferenceCount(state, a.item.id)
                || a.index - b.index
            );
            const owner = ordered[0];
            const report = { localId:oldId, owner:describeAnimeIdentity(owner.item), reassigned:[] };
            for (const record of ordered.slice(1)) {
                let newId;
                do { newId = String(makeId(record.item, record.index, oldId)); } while (!newId || usedIds.has(newId));
                usedIds.add(newId);
                const updated = {
                    ...record.item,
                    id:newId,
                    localIdReassignedFrom:oldId,
                    localIdReassignedAt:iso(options.now || new Date().toISOString())
                };
                records[record.index].item = updated;
                const reassignment = { oldId, newId, record:updated, original:record.item };
                reassignments.push(reassignment);
                report.reassigned.push({ oldId, newId, record:describeAnimeIdentity(updated) });
            }
            collisions.push(report);
        }
        const nextState = remapCollisionAuxiliaryState(state, reassignments, options.confirmedIdentity);
        return {
            list:records.map(record => record.item),
            state:nextState,
            changed:reassignments.length > 0,
            reassignedCount:reassignments.length,
            reassignments:reassignments.map(item => ({ oldId:item.oldId, newId:item.newId, record:describeAnimeIdentity(item.record) })),
            collisions
        };
    }

    function reconcileExistingAnimeDuplicates(list, state = {}, { preserveAmbiguous = false } = {}) {
        if (preserveAmbiguous) {
            // AniList identity is insufficient to collapse distinct local rows.
            // Repair only collisions in the local storage keys, preserving every row.
            const uniqueness = ensureUniqueLocalAnimeIds(list, state, { confirmedIdentity:true });
            return { ...uniqueness, mergedCount:0, legacyBoundCount:0, idMap:{}, groups:[], legacyBindings:[] };
        }
        const records = migrateList(list).map((item, index) => ({ item, index }));
        const legacyBindings = [];
        for (const record of records) {
            if (getAnimeAniListIdentity(record.item)) continue;
            const matches = records.filter(known => getAnimeAniListIdentity(known.item)
                && isConservativeLegacyShadowMatch(record.item, known.item));
            const identities = [...new Set(matches.map(match => getAnimeAniListIdentity(match.item)).filter(Boolean))];
            if (identities.length !== 1) continue;
            const externalId = identities[0];
            record.item = {
                ...record.item,
                anilistId:Number.isSafeInteger(Number(externalId)) ? Number(externalId) : externalId
            };
            record.legacyIdentityBound = true;
            legacyBindings.push({
                localId:record.item.id,
                anilistId:externalId,
                matchedKnownIds:matches.map(match => match.item.id)
            });
        }
        const groups = new Map();
        records.forEach(record => {
            const externalId = getAnimeAniListIdentity(record.item);
            const key = externalId ? `anilist:${externalId}` : legacyAnimeIdentityKey(record.item);
            if (key) (groups.get(key) || (groups.set(key, []), groups.get(key))).push(record);
        });

        const duplicateGroups = [...groups.entries()].filter(([, group]) => group.length > 1);
        const removedIndexes = new Set(), replacements = new Map(), idMap = new Map(), reports = [];
        duplicateGroups.forEach(([identityKey, group]) => {
            const canonical = chooseCanonicalDuplicate(group, state);
            const merged = mergeDuplicateAnimeRecords(group, canonical);
            replacements.set(canonical.index, merged);
            group.forEach(record => {
                idMap.set(String(record.item.id), canonical.item.id);
                if (record.index !== canonical.index) removedIndexes.add(record.index);
            });
            reports.push({ identityKey, canonicalId:canonical.item.id, removedIds:group.filter(record => record.index !== canonical.index).map(record => record.item.id), records:group.map(record => describeAnimeIdentity(record.item)) });
        });
        const reconciledList = records.filter(record => !removedIndexes.has(record.index)).map(record => replacements.get(record.index) || record.item);
        const reconciledState = idMap.size ? remapAnimeAuxiliaryState(state, idMap) : { ...(state || {}) };
        const uniqueness = ensureUniqueLocalAnimeIds(reconciledList, reconciledState);
        return {
            list:uniqueness.list,
            state:uniqueness.state,
            changed:legacyBindings.length > 0 || removedIndexes.size > 0 || uniqueness.changed,
            mergedCount:removedIndexes.size,
            legacyBoundCount:legacyBindings.length,
            reassignedCount:uniqueness.reassignedCount,
            idMap:Object.fromEntries(idMap),
            groups:reports,
            collisions:uniqueness.collisions,
            reassignments:uniqueness.reassignments,
            legacyBindings
        };
    }

    function findAnimeRecordIndex(list, id, identity = null, options = {}) {
        const targetId = String(id), items = arrayOf(list);
        const identityValue = identity && typeof identity === "object" ? getAnimeAniListIdentity(identity) : String(identity ?? "");
        const records = items.map((item, index) => ({ item, index }));
        const localMatches = records.filter(record => String(record.item?.id) === targetId);
        let pool = localMatches;
        if (identityValue) {
            const exactMatches = localMatches.filter(record => getAnimeAniListIdentity(record.item) === identityValue);
            const identityMatches = records.filter(record => getAnimeAniListIdentity(record.item) === identityValue);
            pool = exactMatches.length ? exactMatches : identityMatches;
        }
        if (!pool.length) return -1;
        if (options.preferDeleted) return (pool.find(record => Boolean(record.item?.deletedAt)) || pool[0]).index;
        return (pool.find(record => !record.item?.deletedAt) || pool[0]).index;
    }

    function updateAnimeTitleById(list, id, title, now = new Date().toISOString()) {
        const targetId = String(id), nextTitle = String(title || "").trim();
        const next = arrayOf(list).slice();
        const index = findAnimeRecordIndex(next, targetId);
        if (index < 0 || !nextTitle) return { list, found:index >= 0, changed:false, anime:index >= 0 ? next[index] : null };
        const current = next[index];
        if (current.title === nextTitle && current.titleManuallyEdited === true) return { list:next, found:true, changed:false, anime:current };
        const updated = {
            ...current,
            title:nextTitle,
            displayTitle:nextTitle,
            titleSource:"manual",
            titleManuallyEdited:true,
            aliases:[...new Set([current.title, nextTitle, ...arrayOf(current.aliases)].filter(Boolean))],
            updatedAt:iso(now)
        };
        next[index] = updated;
        return { list:next, found:true, changed:true, anime:updated };
    }

    function moveAnimeCategoryById(list, id, category, now = new Date().toISOString()) {
        const targetId = String(id), nextCategory = String(category || "").trim();
        const next = arrayOf(list).slice();
        const index = findAnimeRecordIndex(next, targetId);
        if (index < 0 || !nextCategory) return { list, found:index >= 0, changed:false, anime:index >= 0 ? next[index] : null };
        const current = next[index];
        const alreadyManual = current.categorySource === "manual" && current.categoryManuallyEdited === true;
        if (current.category === nextCategory && alreadyManual) return { list:next, found:true, changed:false, anime:current };
        const updated = {
            ...current,
            category:nextCategory,
            categorySource:"manual",
            categoryManuallyEdited:true,
            updatedAt:iso(now)
        };
        if (nextCategory === "review") {
            if (current.reviewSessionActive !== true) {
                updated.reviewWatched = 0;
                updated.reviewStartedAt = iso(now);
                updated.reviewCompletedAt = null;
            }
            updated.reviewSessionActive = true;
        } else if (current.category === "review" && current.reviewSessionActive === true) {
            updated.reviewSessionActive = false;
            if (nextCategory === "completed") updated.reviewCompletedAt = iso(now);
        }
        if (nextCategory === "watching") updated.lastWatchedAt = iso(now);
        next[index] = updated;
        return { list:next, found:true, changed:true, anime:updated };
    }

    function shouldDiscoverSequelAfterCategoryMove(previousCategory, nextCategory) {
        const previous = String(previousCategory || "").trim();
        const next = String(nextCategory || "").trim();
        return next === "completed" && previous !== "completed" && previous !== "review";
    }

    function markAnimeDeletedById(list, id, now = new Date().toISOString(), identity = null) {
        const targetId = String(id), next = arrayOf(list).slice();
        const index = findAnimeRecordIndex(next, targetId, identity);
        if (index < 0) return { list, found:false, changed:false, anime:null };
        const current = next[index];
        if (current.deletedAt) return { list:next, found:true, changed:false, anime:current, recordIndex:index };
        const deletedFromCategory = current.category && current.category !== "_deleted"
            ? current.category
            : current.deletedFromCategory || "backlog";
        const updated = { ...current, deletedFromCategory, category:"_deleted", deletedAt:iso(now), updatedAt:iso(now) };
        next[index] = updated;
        return { list:next, found:true, changed:true, anime:updated, recordIndex:index };
    }

    function restoreAnimeById(list, id, snapshot, now = new Date().toISOString(), identity = null) {
        const targetId = String(id), next = arrayOf(list).slice();
        const index = findAnimeRecordIndex(next, targetId, identity, { preferDeleted:true });
        const identityValue = identity && typeof identity === "object" ? getAnimeAniListIdentity(identity) : String(identity ?? "");
        const snapshotRecords = arrayOf(snapshot);
        const snapshotMatches = snapshotRecords.filter(item => String(item?.id) === targetId);
        const original = (identityValue ? snapshotRecords.find(item => getAnimeAniListIdentity(item) === identityValue) : null)
            || snapshotMatches.find(item => !item.deletedAt)
            || snapshotMatches[0]
            || (snapshot && !Array.isArray(snapshot) && String(snapshot.id) === targetId ? snapshot : null);
        if (!original) return { list, found:false, changed:false, anime:null };
        const deletedAt = index >= 0 ? next[index].deletedAt : null;
        const restoreEvidence = deletedAt ? { animeRestoredFromDeletedAt:deletedAt, animeRestoredAt:iso(now) } : {};
        const restored = migrateAnime({ ...original, ...restoreEvidence, id:original.id, deletedAt:null, category:original.category === "_deleted" ? "backlog" : original.category, updatedAt:iso(now) }, now);
        if (index >= 0) next[index] = restored;
        else next.push(restored);
        return { list:next, found:true, changed:true, anime:restored };
    }

    const ANIME_REFERENCE_FIELDS = Object.freeze([
        "includeAnimeIds", "excludeAnimeIds", "includeMediaIds", "excludeMediaIds",
        "matchedAnimeIds", "relatedAnimeIds", "animeIds"
    ]);

    function removeAnimeIdFromOverrides(overrides, animeId) {
        const targetId = String(animeId), result = {};
        Object.entries(overrides && typeof overrides === "object" ? overrides : {}).forEach(([key, value]) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) { result[key] = value; return; }
            const cleaned = { ...value };
            ANIME_REFERENCE_FIELDS.forEach(field => {
                if (Array.isArray(cleaned[field])) cleaned[field] = cleaned[field].filter(id => String(id) !== targetId);
            });
            result[key] = cleaned;
        });
        return result;
    }

    function pruneAnimeIdOverrides(overrides, activeAnimeIds) {
        const active = new Set(arrayOf(activeAnimeIds).map(String)), result = {};
        Object.entries(overrides && typeof overrides === "object" ? overrides : {}).forEach(([key, value]) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) { result[key] = value; return; }
            const cleaned = { ...value };
            ["includeAnimeIds", "excludeAnimeIds", "matchedAnimeIds", "relatedAnimeIds", "animeIds"].forEach(field => {
                if (Array.isArray(cleaned[field])) cleaned[field] = cleaned[field].filter(id => active.has(String(id)));
            });
            result[key] = cleaned;
        });
        return result;
    }

    function cleanupAnimeAuxiliaryState(state, animeId) {
        const targetId = String(animeId), themeCache = { ...(state?.themeCache || {}) };
        delete themeCache[`source:${targetId}`];
        return {
            ...(state || {}),
            eventOverrides:removeAnimeIdFromOverrides(state?.eventOverrides, targetId),
            eventAnimeOverrides:removeAnimeIdFromOverrides(state?.eventAnimeOverrides, targetId),
            watchHistory:arrayOf(state?.watchHistory).filter(record => String(record?.animeId) !== targetId),
            themeCache,
            themeUndo:String(state?.themeUndo?.animeId) === targetId ? null : state?.themeUndo ?? null
        };
    }

    function cloneJsonValue(value) {
        if (value === undefined) return undefined;
        return JSON.parse(JSON.stringify(value));
    }

    function captureOverrideReferences(overrides, animeId) {
        const targetId = String(animeId), captured = {};
        Object.entries(overrides && typeof overrides === "object" ? overrides : {}).forEach(([key, value]) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return;
            const references = {};
            ANIME_REFERENCE_FIELDS.forEach(field => {
                const matches = arrayOf(value[field]).filter(id => String(id) === targetId);
                if (matches.length) references[field] = cloneJsonValue(matches);
            });
            if (Object.keys(references).length) captured[key] = references;
        });
        return captured;
    }

    function restoreOverrideReferences(overrides, captured) {
        const restored = { ...(overrides && typeof overrides === "object" ? overrides : {}) };
        Object.entries(captured && typeof captured === "object" ? captured : {}).forEach(([key, references]) => {
            const current = restored[key] && typeof restored[key] === "object" && !Array.isArray(restored[key])
                ? { ...restored[key] }
                : {};
            Object.entries(references || {}).forEach(([field, values]) => {
                const merged = [], seen = new Set();
                [...arrayOf(current[field]), ...arrayOf(values)].forEach(value => {
                    const keyValue = String(value);
                    if (seen.has(keyValue)) return;
                    seen.add(keyValue);
                    merged.push(value);
                });
                current[field] = merged;
            });
            restored[key] = current;
        });
        return restored;
    }

    function watchHistoryIdentity(record) {
        if (record?.id != null && String(record.id)) return `id:${record.id}`;
        return JSON.stringify([
            record?.animeId, record?.at || record?.timestamp, record?.delta,
            record?.episode ?? record?.reviewEpisode, record?.type || "watch"
        ]);
    }

    function captureAnimeAuxiliaryState(state, animeId) {
        const targetId = String(animeId), themeCache = state?.themeCache || {};
        const themeCacheKey = `source:${targetId}`;
        const matchingThemeUndo = String(state?.themeUndo?.animeId || "") === targetId;
        return {
            animeId:targetId,
            eventOverrides:captureOverrideReferences(state?.eventOverrides, targetId),
            eventAnimeOverrides:captureOverrideReferences(state?.eventAnimeOverrides, targetId),
            watchHistory:arrayOf(state?.watchHistory).map((record, index) => ({ record, index })).filter(entry => String(entry.record?.animeId) === targetId).map(cloneJsonValue),
            themeCache:{
                key:themeCacheKey,
                present:Object.prototype.hasOwnProperty.call(themeCache, themeCacheKey),
                value:Object.prototype.hasOwnProperty.call(themeCache, themeCacheKey) ? cloneJsonValue(themeCache[themeCacheKey]) : null
            },
            themeUndo:{
                touched:matchingThemeUndo,
                present:matchingThemeUndo,
                value:matchingThemeUndo ? cloneJsonValue(state.themeUndo) : null
            }
        };
    }

    function restoreAnimeAuxiliaryState(state, snapshot, animeId = snapshot?.animeId) {
        const targetId = String(animeId || ""), restored = { ...(state || {}) };
        restored.eventOverrides = restoreOverrideReferences(state?.eventOverrides, snapshot?.eventOverrides);
        restored.eventAnimeOverrides = restoreOverrideReferences(state?.eventAnimeOverrides, snapshot?.eventAnimeOverrides);
        const history = arrayOf(state?.watchHistory).slice();
        const historyKeys = new Set(history.map(watchHistoryIdentity));
        arrayOf(snapshot?.watchHistory).slice().sort((a, b) => numberOr(a?.index) - numberOr(b?.index)).forEach(entry => {
            const record = cloneJsonValue(entry?.record);
            if (!record || String(record.animeId) !== targetId) return;
            const key = watchHistoryIdentity(record);
            if (historyKeys.has(key)) return;
            history.splice(Math.min(Math.max(0, numberOr(entry.index)), history.length), 0, record);
            historyKeys.add(key);
        });
        restored.watchHistory = history;
        const themeCache = { ...(state?.themeCache || {}) };
        const cacheKey = String(snapshot?.themeCache?.key || `source:${targetId}`);
        if (snapshot?.themeCache?.present) themeCache[cacheKey] = cloneJsonValue(snapshot.themeCache.value);
        else delete themeCache[cacheKey];
        restored.themeCache = themeCache;
        if (snapshot?.themeUndo?.touched) restored.themeUndo = snapshot.themeUndo.present ? cloneJsonValue(snapshot.themeUndo.value) : null;
        return restored;
    }

    function createCompactDeleteUndo(anime, identity, state = {}, external = {}, now = new Date().toISOString()) {
        const targetIdentity = String(identity || getAnimeAniListIdentity(anime));
        return {
            schemaVersion:2,
            type:"delete-compact",
            targetId:anime?.id,
            targetIdentity,
            at:iso(now),
            record:cloneJsonValue(anime),
            auxiliary:captureAnimeAuxiliaryState(state, anime?.id),
            external:cloneJsonValue(external || {})
        };
    }

    function isStorageQuotaError(error) {
        return error?.name === "QuotaExceededError" || error?.code === 22 || error?.code === 1014;
    }

    function runAnimeDeleteTransaction(options = {}) {
        const trace = step => { try { options.trace?.(step); } catch {} };
        const list = arrayOf(options.list), id = options.id, identity = options.identity;
        trace("STEP 1 findAnimeRecordIndex");
        const recordIndex = findAnimeRecordIndex(list, id, identity);
        const item = recordIndex >= 0 ? list[recordIndex] : null;
        if (!item || item.deletedAt) return { ok:false, changed:false, stage:"lookup", list, anime:item || null, error:null };
        const undo = options.undo;
        let serializedUndo = "";
        try {
            trace("STEP 4 JSON.stringify undo");
            serializedUndo = JSON.stringify(undo);
            trace("STEP 5 save UNDO_KEY");
            options.storage.setItem(options.undoKey, serializedUndo);
        } catch (error) {
            return { ok:false, changed:false, stage:"undo", list, anime:item, error, quotaExceeded:isStorageQuotaError(error), undoBytes:serializedUndo.length * 2 };
        }
        trace("STEP 6 markAnimeDeletedById");
        const marked = markAnimeDeletedById(list, id, options.now, identity);
        if (!marked.changed || !marked.anime) {
            try { options.storage.removeItem?.(options.undoKey); } catch {}
            return { ok:false, changed:false, stage:"mark", list, anime:marked.anime, error:null };
        }
        let cleanupResult = null;
        try {
            trace("STEP 7 cleanupAnimeAuxiliaryReferences");
            cleanupResult = options.cleanup?.(marked.anime, undo, marked.list) ?? null;
            trace("STEP 8 saveAndRender");
            options.persist?.(marked.list, cleanupResult);
            return {
                ok:true, changed:true, stage:"complete", list:marked.list, anime:marked.anime,
                cleanupResult, undoBytes:serializedUndo.length * 2,
                rollbackSucceeded:null, rollbackError:null, recoveryRequired:false
            };
        } catch (error) {
            const failure = error instanceof Error ? error : new Error(String(error));
            let rollbackSucceeded = false, rollbackError = null;
            try {
                if (typeof options.rollback !== "function") throw new Error("Delete rollback handler is unavailable");
                options.rollback(list, undo, marked, cleanupResult, failure);
                rollbackSucceeded = true;
            } catch (caughtRollbackError) {
                rollbackError = caughtRollbackError instanceof Error
                    ? caughtRollbackError
                    : new Error(String(caughtRollbackError));
                failure.rollbackError = rollbackError;
            }
            if (rollbackSucceeded) {
                try { options.storage.removeItem?.(options.undoKey); } catch {}
            }
            return {
                ok:false, changed:false, stage:failure.deleteStage || "persist", list, anime:item,
                error:failure, quotaExceeded:isStorageQuotaError(failure) || isStorageQuotaError(rollbackError),
                undoBytes:serializedUndo.length * 2,
                rollbackSucceeded,
                rollbackError,
                recoveryRequired:!rollbackSucceeded,
                recoveryUndoPreserved:!rollbackSucceeded
            };
        }
    }

    function restoreDeleteUndoState(list, state, undo, now = new Date().toISOString()) {
        if (undo?.type === "delete-compact" && undo?.record) {
            const restored = restoreAnimeById(list, undo.targetId, undo.record, now, undo.targetIdentity);
            return {
                list:restored.list,
                state:restoreAnimeAuxiliaryState(state, undo.auxiliary, undo.targetId),
                restored:restored.changed || restored.found,
                legacy:false,
                anime:restored.anime
            };
        }
        if (Array.isArray(undo?.before)) {
            let restoredList = migrateList(undo.before);
            if (undo.type === "delete" && undo.targetId != null) restoredList = restoreAnimeById(restoredList, undo.targetId, undo.before, now, undo.targetIdentity).list;
            return { list:restoredList, state:{ ...(undo.auxiliary || state || {}) }, restored:true, legacy:true, anime:null };
        }
        return { list, state, restored:false, legacy:false, anime:null };
    }

    function createWatchRecord(anime, delta, at = new Date().toISOString()) {
        return { id: uuid(), animeId: anime.id, title: anime.title, delta: numberOr(delta), episode: numberOr(anime.currentEpisode ?? anime.watched), at: iso(at), correction: numberOr(delta) < 0 };
    }

    function createReviewWatchRecord(anime, delta, at = new Date().toISOString()) {
        return {
            id:uuid(), animeId:anime.id, title:anime.title, delta:numberOr(delta),
            episode:numberOr(anime.reviewWatched), reviewEpisode:numberOr(anime.reviewWatched),
            type:"review", review:true, at:iso(at), correction:numberOr(delta) < 0
        };
    }

    function getNormalAnimeProgress(item) {
        const count = value => {
            if (!["number", "string"].includes(typeof value) || (typeof value === "string" && !value.trim())) return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
        };
        const current = count(item?.currentEpisode ?? item?.watched) ?? 0;
        const canonicalTotal = count(item?.totalEpisodes);
        const parsedTotal = canonicalTotal !== null && canonicalTotal > 0 ? canonicalTotal : count(item?.episodes);
        return { current, total:parsedTotal !== null && parsedTotal > 0 ? parsedTotal : null };
    }

    function isAnimeCurrentlyWatching(item) {
        if (!item || typeof item !== "object" || Array.isArray(item) || item.deletedAt
            || ["_deleted", "waiting", "review", "completed"].includes(item.category)) return false;
        const { current, total } = getNormalAnimeProgress(item);
        return current > 0 && (total === null || current < total);
    }

    function correctAnimeDetailProgress(item, changes = {}, at = new Date().toISOString()) {
        const unchanged = reason => ({ changed:false, reason, anime:item, historyRecord:null });
        if (!item || typeof item !== "object" || Array.isArray(item)) return unchanged("invalid-record");
        if (item.deletedAt || item.category === "_deleted") return unchanged("deleted");
        // Normal progress corrections must not change a separate review session.
        if (item.category === "review") return unchanged("review-protected");
        if (!changes || typeof changes !== "object" || Array.isArray(changes)) return unchanged("invalid-progress");
        const has = key => Object.prototype.hasOwnProperty.call(changes, key);
        const count = (value, unknownAllowed = false) => {
            if (unknownAllowed && (value === null || value === "")) return null;
            if (!["number", "string"].includes(typeof value) || (typeof value === "string" && !value.trim())) return NaN;
            const parsed = Number(value);
            if (!Number.isSafeInteger(parsed) || parsed < 0) return NaN;
            return unknownAllowed && parsed === 0 ? null : parsed;
        };
        const previous = getNormalAnimeProgress(item);
        const current = has("currentEpisode") ? count(changes.currentEpisode) : previous.current;
        const total = has("totalEpisodes") ? count(changes.totalEpisodes, true) : previous.total;
        if (Number.isNaN(current) || Number.isNaN(total)) return unchanged("invalid-progress");
        const categoryChanged = changes.categoryExplicitlyChanged === true && changes.category !== item.category;
        if (categoryChanged && !["watching", "backlog", "waiting", "review", "completed"].includes(changes.category)) return unchanged("invalid-category");
        const progressChanged = has("currentEpisode") && current !== previous.current;
        const totalChanged = has("totalEpisodes") && total !== previous.total;
        const updated = { ...item };
        // Only explicit corrections update aliases; an unrelated detail edit must
        // not normalize legacy progress or append a fictitious viewing event.
        if (progressChanged) updated.currentEpisode = updated.watched = current;
        if (totalChanged) updated.totalEpisodes = updated.episodes = total;
        if (categoryChanged) {
            updated.category = changes.category;
            updated.categorySource = "manual";
            updated.categoryManuallyEdited = true;
        } else if ((progressChanged || totalChanged) && total !== null && current >= total
            && item.categorySource !== "manual" && item.categoryManuallyEdited !== true) {
            updated.category = "completed";
        }
        if (!progressChanged && !totalChanged && !categoryChanged) return unchanged("unchanged");
        updated.updatedAt = iso(Math.max(Date.parse(iso(at)), (Date.parse(item.updatedAt) || 0) + 1));
        return { changed:true, reason:"corrected", anime:updated, historyRecord:null };
    }

    function updateAnimeProgress(list, id, delta = 1, at = new Date().toISOString()) {
        const targetId = String(id), change = Number(delta);
        const index = findAnimeRecordIndex(list, targetId);
        if (index < 0) return { list, found: false, changed: false, reason: "not-found", anime: null, historyRecord: null };
        const old = list[index];
        const { current, total } = getNormalAnimeProgress(old);
        const requested = Math.max(0, current + (Number.isFinite(change) ? change : 0));
        const nextEpisode = total === null ? requested : Math.min(requested, total);
        if (nextEpisode === current) return { list, found: true, changed: false, reason: change > 0 && total !== null && current >= total ? "at-total" : "unchanged", anime: old, historyRecord: null };
        const updated = {
            ...old,
            watched: nextEpisode,
            currentEpisode: nextEpisode,
            updatedAt: iso(Math.max(Date.parse(iso(at)), (Date.parse(old.updatedAt) || 0) + 1)),
            ...(change > 0 ? { lastWatchedAt:iso(at) } : {})
        };
        if (total !== null && nextEpisode >= total) updated.category = "completed";
        const nextList = arrayOf(list).slice(); nextList[index] = updated;
        return { list: nextList, found: true, changed: true, reason: "updated", anime: updated, historyRecord: createWatchRecord(updated, nextEpisode - current, at), total };
    }

    function commitAnimeProgress(storage, list, history, id, delta = 1, at = new Date().toISOString(), persistChanges = null) {
        const result = updateAnimeProgress(list, id, delta, at);
        if (!result.changed) return { ...result, history: arrayOf(history) };
        const nextHistory = [...arrayOf(history), result.historyRecord];
        const writes = [{ key:STORAGE_KEY, value:JSON.stringify(result.list) }, { key:HISTORY_KEY, value:JSON.stringify(nextHistory) }];
        // The UI supplies its existing synchronous recovery journal before publishing success.
        if (typeof persistChanges === "function") persistChanges(writes, list);
        else writes.forEach(({ key, value }) => storage.setItem(key, value));
        return { ...result, history: nextHistory };
    }

    function updateAnimeReviewProgress(list, id, delta = 1, at = new Date().toISOString()) {
        const targetId = String(id), change = Number(delta);
        const index = findAnimeRecordIndex(list, targetId);
        if (index < 0) return { list, found:false, changed:false, reason:"not-found", anime:null, historyRecord:null };
        const old = list[index];
        const current = Math.max(0, numberOr(old.reviewWatched));
        const parsedTotal = Number(old.totalEpisodes ?? old.episodes);
        const total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;
        const requested = Math.max(0, current + (Number.isFinite(change) ? change : 0));
        const nextEpisode = total === null ? requested : Math.min(requested, total);
        if (nextEpisode === current) {
            return { list, found:true, changed:false, reason:change > 0 && total !== null && current >= total ? "at-total" : "unchanged", anime:old, historyRecord:null };
        }
        const updated = {
            ...old,
            reviewWatched:nextEpisode,
            reviewSessionActive:true,
            reviewStartedAt:old.reviewStartedAt || iso(at),
            updatedAt:iso(Math.max(Date.parse(iso(at)), (Date.parse(old.updatedAt) || 0) + 1)),
            ...(change > 0 ? { lastWatchedAt:iso(at) } : {})
        };
        const nextList = arrayOf(list).slice();
        nextList[index] = updated;
        return { list:nextList, found:true, changed:true, reason:"updated", anime:updated, historyRecord:createReviewWatchRecord(updated, nextEpisode - current, at), total };
    }

    function commitAnimeReviewProgress(storage, list, history, id, delta = 1, at = new Date().toISOString(), persistChanges = null) {
        const result = updateAnimeReviewProgress(list, id, delta, at);
        if (!result.changed) return { ...result, history:arrayOf(history) };
        const nextHistory = [...arrayOf(history), result.historyRecord];
        const writes = [{ key:STORAGE_KEY, value:JSON.stringify(result.list) }, { key:HISTORY_KEY, value:JSON.stringify(nextHistory) }];
        if (typeof persistChanges === "function") persistChanges(writes, list);
        else writes.forEach(({ key, value }) => storage.setItem(key, value));
        return { ...result, history:nextHistory };
    }

    function parseThemeSongText(text, type = "OP", sequence = 1) {
        const rawText = String(text || "").trim();
        const episodeMatch = rawText.match(/\((?:eps?\.?|episodes?)\s*(\d+)(?:\s*[-–—~]\s*(\d+))?\)/i);
        const episodeRange = episodeMatch ? (episodeMatch[2] ? `${episodeMatch[1]}–${episodeMatch[2]}` : episodeMatch[1]) : "";
        const withoutEpisodes = rawText.replace(/\((?:eps?\.?|episodes?)\s*\d+(?:\s*[-–—~]\s*\d+)?\)/ig, "").trim();
        const quoted = withoutEpisodes.match(/^["“「『](.*?)["”」』]\s+by\s+(.+)$/i);
        const plain = withoutEpisodes.match(/^(.+?)\s+by\s+(.+)$/i);
        const match = quoted || plain;
        const song = normalizeThemeSong({ title: match ? match[1].trim() : rawText, artist: match ? match[2].trim() : "", episodeRange, rawText, spotifyMatchStatus: "unmatched" }, type, sequence - 1);
        song.sequence = sequence;
        return song;
    }

    function extractSpotifyTrackId(value) {
        const clean = String(value || "").trim();
        const match = clean.match(/^spotify:track:([A-Za-z0-9]{22})$/) || clean.match(/^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{22})(?:[/?#].*)?$/i);
        return match ? match[1] : "";
    }

    function calculateSpotifyMatchScore(song, track) {
        const wantedTitle = normalizeSongTitle(song?.title), foundTitle = normalizeSongTitle(track?.name);
        const wantedArtist = normalizeArtistName(song?.artist);
        const foundArtists = arrayOf(track?.artists).map(artist => normalizeArtistName(typeof artist === "string" ? artist : artist?.name));
        let score = wantedTitle && foundTitle && wantedTitle === foundTitle ? 65 : wantedTitle && foundTitle && (wantedTitle.includes(foundTitle) || foundTitle.includes(wantedTitle)) ? 42 : 0;
        if (wantedArtist && foundArtists.some(artist => artist === wantedArtist || artist.includes(wantedArtist) || wantedArtist.includes(artist))) score += 30;
        const variantText = `${track?.name || ""} ${track?.album || ""}`;
        if (/\b(?:cover|karaoke|instrumental|remix)\b/i.test(variantText)) score -= 50;
        return Math.max(0, Math.min(100, score));
    }
    function selectSpotifyMatch(song, tracks, threshold = 75) {
        if (song?.manuallyCorrected) return { song, candidates: [], matched: false, preservedManual: true };
        const candidates = arrayOf(tracks).map(track => ({ ...track, matchScore: calculateSpotifyMatchScore(song, track) })).sort((a, b) => b.matchScore - a.matchScore).slice(0, 5);
        const best = candidates[0];
        if (!best || best.matchScore < threshold) return { song: { ...song, spotifyMatchStatus: "candidates" }, candidates, matched: false };
        const id = extractSpotifyTrackId(best.spotifyUrl) || String(best.id || "");
        if (!/^[A-Za-z0-9]{22}$/.test(id)) return { song: { ...song, spotifyMatchStatus: "candidates" }, candidates, matched: false };
        return { song: { ...song, spotifyTrackId: id, spotifyUrl: `https://open.spotify.com/track/${id}`, spotifyEmbedUrl: `https://open.spotify.com/embed/track/${id}`, spotifyMatchStatus: "matched", spotifyMatchScore: best.matchScore, updatedAt: new Date().toISOString() }, candidates, matched: true };
    }
    function isSpecialMediaType(anime) { return /^(movie|ova|ona|special|short)$/i.test(String(anime?.mediaType || anime?.format || anime?.type || "")); }
    function themeSongSourcePriority(song) {
        if (song?.manuallyCorrected) return 100;
        const source = String(song?.sourceName || "").toLowerCase();
        if (source.includes("animethemes")) return 20;
        if (source.includes("jikan") || source.includes("myanimelist")) return 10;
        return 0;
    }
    function sameThemeSongIdentity(left, right) {
        if (String(left?.id || "") && String(left?.id) === String(right?.id)) return true;
        if (String(left?.type || "") !== String(right?.type || "") || Number(left?.sequence) !== Number(right?.sequence)) return false;
        const leftTitles = [left?.title, left?.nativeTitle].map(normalizeSongTitle).filter(Boolean);
        const rightTitles = [right?.title, right?.nativeTitle].map(normalizeSongTitle).filter(Boolean);
        const leftArtist = normalizeArtistName(left?.artist), rightArtist = normalizeArtistName(right?.artist);
        if (left?.manuallyCorrected || right?.manuallyCorrected) return true;
        const titleMatches = leftTitles.some(title => rightTitles.includes(title));
        if (leftTitles.length && rightTitles.length && leftArtist && rightArtist) return titleMatches && leftArtist === rightArtist;
        if (leftTitles.length && rightTitles.length) return titleMatches;
        if (leftArtist && rightArtist) return leftArtist === rightArtist;
        return false;
    }
    function mergeThemeSongRecord(existing, incoming) {
        if (existing?.manuallyCorrected && !incoming?.manuallyCorrected) return existing;
        const oldPriority = themeSongSourcePriority(existing), nextPriority = themeSongSourcePriority(incoming);
        const oldUpdated = Date.parse(existing?.updatedAt) || 0, nextUpdated = Date.parse(incoming?.updatedAt) || 0;
        if (nextPriority < oldPriority || (nextPriority === oldPriority && nextUpdated < oldUpdated)) return existing;
        const merged = { ...existing, ...incoming, id:existing.id || incoming.id };
        if (String(existing?.nativeTitle || "").trim() && !String(incoming?.nativeTitle || "").trim()) {
            ["nativeTitle", "nativeTitleSource", "nativeTitleTrackId", "nativeTitleSourceUrl"].forEach(field => {
                merged[field] = existing?.[field];
            });
        }
        ["spotifyTrackId", "spotifyUrl", "spotifyEmbedUrl"].forEach(field => {
            if (!incoming?.[field] && existing?.[field]) merged[field] = existing[field];
        });
        if (existing?.spotifyMatchStatus && (!incoming?.spotifyMatchStatus || incoming.spotifyMatchStatus === "unmatched")) merged.spotifyMatchStatus = existing.spotifyMatchStatus;
        if (existing?.spotifyMatchScore && !incoming?.spotifyMatchScore) merged.spotifyMatchScore = existing.spotifyMatchScore;
        if (existing?.unavailableOnSpotify && !Object.prototype.hasOwnProperty.call(incoming || {}, "unavailableOnSpotify")) merged.unavailableOnSpotify = true;
        return merged;
    }
    function mergeThemeSongs(existing, incoming) {
        const current = normalizeThemeSongs(existing), next = normalizeThemeSongs(incoming);
        const mergeGroup = (oldSongs, newSongs) => {
            const merged = oldSongs.slice();
            newSongs.forEach(song => {
                const index = merged.findIndex(old => sameThemeSongIdentity(old, song));
                if (index < 0) merged.push(song);
                else merged[index] = mergeThemeSongRecord(merged[index], song);
            });
            return merged.sort((a, b) => a.sequence - b.sequence || a.title.localeCompare(b.title));
        };
        return { openings: mergeGroup(current.openings, next.openings), endings: mergeGroup(current.endings, next.endings) };
    }

    function validHttpUrl(value) {
        try { const url = new URL(String(value || "")); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; }
        catch { return ""; }
    }
    function resolvePosterUrls(value, { httpsOnly = false, baseUrl = "" } = {}) {
        const candidates = value && typeof value === "object" && !Array.isArray(value)
            ? [value.large, value.medium, value.extraLarge, value.url, value.src] : [value];
        const urls = new Set();
        const isAniListImageHost = hostname => hostname === "s4.anilist.co" || hostname === "s3.anilist.co";
        for (const candidate of candidates) {
            if (typeof candidate !== "string") continue;
            let text = candidate.trim();
            if (!httpsOnly && /^data:image\/[a-z0-9][a-z0-9.+-]*(?:;[^,]*)?,[\s\S]*\S/iu.test(text)) {
                urls.add(text);
                continue;
            }
            if (/[\\\u0000-\u001F\u007F]/u.test(text)) continue;
            try {
                if (!httpsOnly && /^\/\/s[34]\.anilist\.co\//iu.test(text)) text = "https:" + text;
                if (/^https?:\/\/[^/?#]/iu.test(text)) {
                    const url = new URL(text);
                    if (!httpsOnly && url.protocol === "http:" && !url.port && isAniListImageHost(url.hostname)) {
                        url.protocol = "https:";
                    }
                    if ((url.protocol === "https:" || (!httpsOnly && url.protocol === "http:"))
                        && url.hostname && !url.username && !url.password) urls.add(url.href);
                    continue;
                }
                if (httpsOnly) continue;
                const path = decodeURIComponent(text.split(/[?#]/u, 1)[0]);
                if (/^(?:\/\/|[a-z][a-z\d+.-]*:)|(?:^|\/)\.\.(?:\/|$)|[\\\u0000-\u001F\u007F]/iu.test(path)
                    || !/\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/iu.test(path)) continue;
                if (!baseUrl) {
                    urls.add(text);
                    continue;
                }
                const base = new URL(baseUrl);
                const url = new URL(text, base);
                if (/^https?:$/u.test(url.protocol) && url.origin === base.origin) urls.add(url.href);
            } catch {}
        }
        return [...urls];
    }
    function getStoredAniListPosterUrls(item) {
        const cover = item?.anilistCover;
        const id = normalizeAniListMediaId(cover?.id);
        if (!id) return [];
        if (getConfirmedAnimeAniListId(item) !== id) {
            // Display stored fallback artwork independently of tracking identity.
            const sources = [item.source, item.dataSource].filter(hasAniListIdentityValue);
            const explicit = [item.anilistId, item.aniListId].filter(hasAniListIdentityValue);
            if (!sources.every(isAniListSource) || !explicit.length
                || !explicit.every(value => normalizeAniListMediaId(value) === id)
                || (hasAniListIdentityValue(item.sourceId) && normalizeAniListMediaId(item.sourceId) !== id)) {
                return [];
            }
            if (weakAniListContinuationIdentity(item) || cover.providerTitle !== undefined) {
                const providerTitle = providerSeriesTitleKey(cover.providerTitle);
                if (!providerTitle || !animeProviderTitles(item.anilistTitles)
                    .some(title => providerSeriesTitleKey(title) === providerTitle)) return [];
            }
        }
        return resolvePosterUrls(cover, { httpsOnly:true });
    }
    function getAnimeCoverRecoveryId(item) {
        const confirmed = getConfirmedAnimeAniListId(item);
        if (confirmed) return confirmed;
        if (!item || hasLegacySeriesIdentityConflict(item)
            || !animeProviderTitles(item.anilistTitles).some(title => providerSeriesTitleKey(title))) return "";
        return [item.anilistId, item.aniListId].map(normalizeAniListMediaId).find(Boolean) || "";
    }
    function getAnimeCoverRecoveryTitle(item, media) {
        const format = legacyFormat(item);
        if ((format && media.format && format !== media.format) || contradictsProviderDate(item, media.startDate)) return "";
        const storedTitles = new Set(animeProviderTitles(item.anilistTitles).map(providerSeriesTitleKey).filter(Boolean));
        return animeProviderTitles(media.title).find(title => storedTitles.has(providerSeriesTitleKey(title))) || "";
    }
    function getAnimePosterCandidates(item, options) {
        return [...new Set([
            ...resolvePosterUrls(item?.poster, options),
            ...resolvePosterUrls(item?.coverImage, options),
            ...getStoredAniListPosterUrls(item)
        ])];
    }
    function resolvePosterUrl(value, options) {
        return resolvePosterUrls(value, options)[0] || "";
    }
    function normalizeEbookLinks(value) {
        return arrayOf(value).map(link => {
            const url = validHttpUrl(link?.url);
            if (!url) return null;
            return {
                ...link,
                platform:String(link?.platform || "其他").trim() || "其他",
                url,
                region:String(link?.region || "").trim(),
                language:String(link?.language || "").trim(),
                manuallyAdded:Boolean(link?.manuallyAdded)
            };
        }).filter(Boolean);
    }
    function nullableNumber(value) {
        return value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
    }
    const mangaStatuses = new Set(["releasing", "finished", "hiatus", "cancelled", "not_yet_released"]);
    const mangaStatus = value => mangaStatuses.has(value) ? value : "unknown";
    function mangaChapterDate(value) {
        if (!value || (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date))) return null;
        if (typeof value === "string") {
            value = value.trim();
            const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?$/iu.exec(value);
            if (!match || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59) return null;
            const calendarDay = new Date(match[1] + "T00:00:00Z");
            if (!Number.isFinite(calendarDay.getTime()) || calendarDay.toISOString().slice(0,10) !== match[1]) return null;
        }
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date.toISOString() : null;
    }

    function calendarDateOnly(value) {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000")) return null;
        const date = new Date(value + "T00:00:00Z");
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value ? value : null;
    }

    function localCalendarDate(value) {
        if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value)) return calendarDateOnly(value) || "";
        if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") return "";
        const date = value instanceof Date ? value : new Date(value);
        const year = date.getFullYear();
        if (!Number.isFinite(year) || year < 1 || year > 9999) return "";
        return `${String(year).padStart(4,"0")}-${String(date.getMonth() + 1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
    }

    function preciseMangaScheduleTime(value) {
        return typeof value === "string" && value.includes("T") && /(?:Z|[+-]\d{2}:?\d{2})$/u.test(value) ? mangaChapterDate(value) : null;
    }

    function mangaScheduleValues(entry) {
        const nextChapterAt = mangaChapterDate(entry?.nextChapterAt);
        const nextChapterDate = nextChapterAt ? null : calendarDateOnly(entry?.nextChapterDate);
        return { nextChapterAt, nextChapterDate, reminderEnabled:Boolean(entry?.reminderEnabled) };
    }

    function normalizeMediaEntry(entry, forcedType, now = new Date().toISOString()) {
        const mediaType = String(forcedType || entry?.mediaType || "anime").toLowerCase();
        const createdAt = iso(entry?.createdAt || entry?.addedAt || now);
        const manualTitle = hasManualAnimeTitle(entry);
        const commonTitle = localizedStoredTitle(entry?.title || "未命名作品", manualTitle);
        const common = {
            ...entry,
            id:entry?.id || uuid(),
            mediaType:["anime", "manga", "novel"].includes(mediaType) ? mediaType : "anime",
            title:commonTitle,
            aliases:localizedAliasList([entry?.title, commonTitle, ...arrayOf(entry?.aliases)]),
            status:String(entry?.status || "unknown").toLowerCase(),
            sourceId:typeof entry?.sourceId === "number" ? String(entry.sourceId) : entry?.sourceId ?? "",
            sourceUrl:validHttpUrl(entry?.sourceUrl),
            relationType:String(entry?.relationType || "").toUpperCase(),
            createdAt,
            addedAt:iso(entry?.addedAt || createdAt),
            updatedAt:iso(entry?.updatedAt || createdAt),
            relationLocked:Boolean(entry?.relationLocked || entry?.manuallyLinked)
        };
        if (common.mediaType === "anime") return { ...migrateAnime(entry || {}, now), ...common, mediaType:"anime" };
        if (common.mediaType === "novel") return {
            ...common,
            author:String(entry?.author || ""),
            publisher:String(entry?.publisher || ""),
            totalVolumes:nullableNumber(Object.hasOwn(entry || {},"totalVolumes") ? entry.totalVolumes : entry?.volumes),
            currentVolume:Math.max(0, numberOr(entry?.currentVolume)),
            rating:entry?.rating ?? null,
            notes:String(entry?.notes ?? entry?.note ?? ""),
            ebookLinks:normalizeEbookLinks(entry?.ebookLinks)
        };
        const localization = entry?.mangaTitleLocalization ? mangaTitleLocalization({ ...entry, mediaType:"manga" }) : null;
        delete common.mangaTitleLocalization;
        delete common.mangaTranslationInput;
        delete common.mangaScheduleUpdatedAt;
        if (localization) common.mangaTitleLocalization = bindMangaTitleLocalization(common,localization);
        const scheduleUpdatedAt = preciseMangaScheduleTime(entry?.mangaScheduleUpdatedAt);
        return {
            ...common,
            mediaType:"manga",
            status:mangaStatus(common.status),
            currentChapter:Math.max(0, numberOr(entry?.currentChapter)),
            totalChapters:nullableNumber(entry?.totalChapters ?? entry?.chapters),
            currentVolume:Math.max(0, numberOr(entry?.currentVolume)),
            totalVolumes:nullableNumber(entry?.totalVolumes ?? entry?.volumes),
            author:String(entry?.author || ""),
            publisher:String(entry?.publisher || ""),
            serialization:String(entry?.serialization || ""),
            lastChapterAt:mangaChapterDate(entry?.lastChapterAt),
            ...mangaScheduleValues(entry),
            ...(scheduleUpdatedAt ? { mangaScheduleUpdatedAt:scheduleUpdatedAt } : {}),
            readingStatus:["planning", "reading", "completed", "paused", "dropped"].includes(String(entry?.readingStatus)) ? String(entry.readingStatus) : "planning",
            rating:entry?.rating ?? null,
            notes:String(entry?.notes ?? entry?.note ?? ""),
            lastReadAt:entry?.lastReadAt ? iso(entry.lastReadAt) : null,
            animeAdaptedToChapter:nullableNumber(entry?.animeAdaptedToChapter),
            animeAdaptedToVolume:nullableNumber(entry?.animeAdaptedToVolume),
            ebookLinks:normalizeEbookLinks(entry?.ebookLinks)
        };
    }
    function normalizeWork(work, now = new Date().toISOString()) {
        const entries = arrayOf(work?.mediaEntries).map(entry => normalizeMediaEntry(entry, entry?.mediaType, now));
        const createdAt = iso(work?.createdAt || entries[0]?.createdAt || now);
        const manualTitle = work?.titleManuallyEdited === true || work?.titleSource === "manual" || work?.manualTitle === true;
        const title = localizedStoredTitle(work?.title || entries[0]?.title || "未命名作品", manualTitle);
        return {
            ...work,
            workId:work?.workId || uuid(),
            title,
            aliases:localizedAliasList([work?.title, title, ...arrayOf(work?.aliases), ...entries.flatMap(entry => [entry.title, ...entry.aliases])]),
            mediaEntries:entries,
            createdAt,
            updatedAt:iso(work?.updatedAt || createdAt)
        };
    }
    function migrateWorks(animeList, existingWorks = [], now = new Date().toISOString()) {
        const works = arrayOf(existingWorks).map(work => normalizeWork(work, now));
        const mediaIndex = new Map();
        works.forEach(work => work.mediaEntries.filter(entry => entry.mediaType === "anime").forEach(entry => {
            const key = `anime:${String(entry.id)}`;
            mediaIndex.set(key, mediaIndex.has(key) ? null : { work, entry });
        }));
        arrayOf(animeList).forEach(rawAnime => {
            const anime = migrateAnime(rawAnime || {}, now);
            const externalId = getConfirmedAnimeAniListId(anime);
            const key = `anime:${String(anime.id)}`;
            const found = mediaIndex.get(key);
            if (found === null) return;
            if (found) {
                const previousEntryTitle = found.entry.title;
                const merged = {
                    ...found.entry,
                    ...anime,
                    createdAt:found.entry.createdAt,
                    mediaType:"anime"
                };
                // Keep identity evidence together. Combining fields from different
                // records could make an otherwise unverified ID appear confirmed.
                const identity = externalId ? anime : found.entry;
                for (const field of [...anilistIdentityFields, "identityRecoveredAt", "identityConfirmedAt", "previousUnconfirmedIdentity"]) {
                    if (Object.prototype.hasOwnProperty.call(identity, field)) merged[field] = identity[field];
                    else delete merged[field];
                }
                if (externalId) merged.sourceId = externalId;
                const refreshed = normalizeMediaEntry(merged, "anime", now);
                const index = found.work.mediaEntries.findIndex(entry => entry.mediaType === "anime" && String(entry.id) === String(found.entry.id));
                found.work.mediaEntries[index] = refreshed;
                if (!found.work.title || (!found.work.titleManuallyEdited && found.work.title === previousEntryTitle)) found.work.title = anime.title;
                found.work.aliases = [...new Set([...found.work.aliases, anime.title, ...anime.aliases].filter(Boolean))];
                found.work.updatedAt = Date.parse(refreshed.updatedAt) > Date.parse(found.work.updatedAt) ? refreshed.updatedAt : found.work.updatedAt;
                return;
            }
            const entry = normalizeMediaEntry({ ...anime, mediaType:"anime", sourceId:externalId || anime.sourceId }, "anime", now);
            const work = normalizeWork({ workId:rawAnime?.workId || uuid(), title:anime.title, aliases:anime.aliases, mediaEntries:[entry], createdAt:anime.createdAt, updatedAt:anime.updatedAt }, now);
            works.push(work);
            mediaIndex.set(key, { work, entry });
        });
        return works;
    }
    function createStandaloneWork(mediaType, data = {}, now = new Date().toISOString()) {
        const entry = normalizeMediaEntry({ ...data, mediaType, id:data.id || uuid(), createdAt:data.createdAt || now, updatedAt:data.updatedAt || now }, mediaType, now);
        return normalizeWork({ workId:data.workId || uuid(), title:data.workTitle || entry.title, aliases:data.workAliases || entry.aliases, mediaEntries:[entry], createdAt:now, updatedAt:now }, now);
    }
    function sameWorkMediaSource(a, b) {
        if (a.mediaType !== b.mediaType) return false;
        // Searched novels already have provider-qualified local IDs. Legacy novel IDs
        // preserve explicit ownership and must not collapse on an unqualified sourceId.
        if (a.mediaType === "novel") return false;
        // A catalog manga's local ID owns its reading history. During merges
        // preserve separately saved records instead of folding away their IDs.
        if (a.mediaType === "manga" && [a,b].some(entry => ["wikidata","anilist"].includes(entry.sourceProvider))) return false;
        if (a.mediaType !== "anime") return Boolean(a.sourceId) && String(a.sourceId) === String(b.sourceId);
        const id = getConfirmedAnimeAniListId(a);
        return Boolean(id) && id === getConfirmedAnimeAniListId(b);
    }
    function addMediaEntry(works, workId, candidate, now = new Date().toISOString()) {
        const next = arrayOf(works).map(work => normalizeWork(work, now));
        const work = next.find(item => String(item.workId) === String(workId));
        if (!work) return { works, added:false, reason:"work-not-found", entry:null };
        const entry = normalizeMediaEntry({ ...candidate, id:candidate?.id || uuid(), relationLocked:Boolean(candidate?.relationLocked || candidate?.manuallyLinked), updatedAt:now }, candidate?.mediaType, now);
        const duplicate = work.mediaEntries.find(item => String(item.id) === String(entry.id) || sameWorkMediaSource(entry, item));
        if (duplicate) return { works:next, added:false, reason:"duplicate", entry:duplicate };
        work.mediaEntries.push(entry); work.updatedAt = iso(now);
        work.aliases = [...new Set([...work.aliases, entry.title, ...entry.aliases].filter(Boolean))];
        return { works:next, added:true, reason:"added", entry };
    }
    const mangaWikidataId = value => typeof value === "string" && /^Q[1-9]\d*$/u.test(value) ? value : "";
    const aniListMangaFormats = new Set(["MANGA","ONE_SHOT"]);
    const canonicalAniListMangaUrl = id => "https://anilist.co/manga/" + id;
    const mangaCatalogTitleKey = value => normalizeText(hasChineseTitleContext(value) ? toTraditionalChinese(value) : value);

    const wikidataMangaTypes = new Set(["Q8274","Q21198342","Q21202185","Q562214","Q74262765","Q754669","Q137637896","Q7978994"]);
    const wikidataAnimeTypes = new Set(["Q63952888","Q100269041","Q20650540","Q220898","Q1047299","Q11086742","Q117209498"]);
    const novelSourceUrl = id => "https://www.wikidata.org/wiki/" + id;
    const novelMediaId = id => "novel:wikidata:" + id;
    const novelWorkId = id => "work:" + novelMediaId(id);
    const novelDeleted = record => Boolean(record?.deletedAt || record?.category === "_deleted");
    const novelCatalogFields = ["totalVolumes","author","publisher"];
    const novelTitleFields = ["title","titleSource","titleManuallyEdited","manualTitle"];
    const novelVolumeFields = ["currentVolume","totalVolumes","volumes"];
    const novelTotalVolumes = record => nullableNumber(Object.hasOwn(record,"totalVolumes") ? record.totalVolumes : record.volumes);
    const invalidNovelVolumeBounds = (current,total) => total !== null && current !== null && current > total;

    function protectNovelVolumeBounds(entry, left, right) {
        const current = nullableNumber(entry.currentVolume);
        const total = novelTotalVolumes(entry);
        const preexisting = record => nullableNumber(record.currentVolume) === current && novelTotalVolumes(record) === total;
        return invalidNovelVolumeBounds(current,total) && ![left,right].some(preexisting)
            ? { ...entry,totalVolumes:null } : entry;
    }

    function verifiedNovelEvidence(evidence, id) {
        if (evidence?.id !== id) return null;
        const { classes,countries,languages } = evidence;
        if (![classes,countries,languages].every(ids => Array.isArray(ids) && ids.every(mangaWikidataId))) return null;
        if (!classes.some(type => type === "Q747381" || type === "Q104213567")
            || classes.some(type => wikidataMangaTypes.has(type) || wikidataAnimeTypes.has(type))) return null;
        if (!countries.length && !languages.length) return null;
        if (countries.some(id => id !== "Q17") || languages.some(id => id !== "Q5287")) return null;
        return { id,classes:[...new Set(classes)].sort(),countries:[...new Set(countries)],languages:[...new Set(languages)] };
    }

    // A publication reference can support a read-only cross-media view. Never alter ownership.
    function verifiedLibraryBookReference(proof) {
        const id = mangaWikidataId(proof?.id);
        if (!id || id !== proof.id || proof.scope !== "whole" || normalizeAniListMediaId(proof.reference) !== proof.reference ||
            !proof.reference || !Array.isArray(proof.classes) || !proof.classes.every(mangaWikidataId)) return null;
        const manga = proof.classes.some(type => wikidataMangaTypes.has(type));
        const incompatible = proof.classes.some(type => wikidataAnimeTypes.has(type) ||
            ["Q747381","Q104213567","Q1667921","Q196600"].includes(type));
        if (manga && !incompatible) return {id,reference:proof.reference,kind:"manga"};
        if (!proof.classes.includes("Q196600") && verifiedNovelEvidence(proof,id)) return {id,reference:proof.reference,kind:"novel"};
        return null;
    }

    function verifiedNovelSource(entry) {
        const id = mangaWikidataId(entry?.sourceId);
        if (entry?.mediaType !== "novel" || entry.sourceFormat !== "LIGHT_NOVEL" || entry.sourceProvider !== "wikidata"
            || !id || entry.sourceUrl !== novelSourceUrl(id)) return null;
        if ([entry.source,entry.dataSource].some(label => label && String(label).trim().toLowerCase() !== "wikidata")) return null;
        const evidence = verifiedNovelEvidence(entry.novelEvidence,id);
        return evidence ? { id,evidence } : null;
    }

    function findNovelCandidate(works, candidate) {
        const identity = verifiedNovelSource(candidate);
        if (!Array.isArray(works) || !identity || typeof candidate.title !== "string" || !candidate.title.trim()) return { status:"invalid" };
        const matches = [];
        const weakMatches = [];
        const names = new Set([candidate.title,candidate.originalTitle,...arrayOf(candidate.aliases)]
            .filter(name => typeof name === "string").map(mangaCatalogTitleKey).filter(Boolean));
        const targetMediaId = novelMediaId(identity.id), targetWorkId = novelWorkId(identity.id);
        const workCounts = new Map(), mediaCounts = new Map();
        for (const work of works) {
            const workId = backupId(work?.workId);
            workCounts.set(workId,(workCounts.get(workId) || 0) + 1);
            for (const entry of arrayOf(work?.mediaEntries)) {
                const mediaId = backupId(entry?.id);
                mediaCounts.set(mediaId,(mediaCounts.get(mediaId) || 0) + 1);
                if (String(entry?.mediaType || "").toLowerCase() !== "novel") continue;
                const located = verifiedNovelSource(entry.mediaType === "novel" ? entry : { ...entry,mediaType:"novel" });
                if (located?.id === identity.id) matches.push({ work,entry,workId,mediaId });
                else if (!located && (entry.sourceId === identity.id && String(entry.sourceProvider || entry.source || "").toLowerCase() === "wikidata"
                    || mangaProviderFromUrl(entry.sourceUrl).id === identity.id
                    || [entry.title,entry.originalTitle,...arrayOf(entry.aliases)]
                        .some(name => typeof name === "string" && names.has(mangaCatalogTitleKey(name))))) {
                    weakMatches.push({ workId,mediaId });
                }
            }
        }
        if (matches.length === 1) {
            const [{ work,entry,workId,mediaId }] = matches;
            if (!workId || !mediaId || workCounts.get(workId) !== 1 || mediaCounts.get(mediaId) !== 1) return { status:"ambiguous" };
            return { status:novelDeleted(work) || novelDeleted(entry) ? "deleted" : "existing",workId,mediaId,entry };
        }
        if (matches.length || weakMatches.length || workCounts.has(targetWorkId) || mediaCounts.has(targetMediaId)) {
            const [weak] = weakMatches;
            const locator = !matches.length && weakMatches.length === 1 && weak.workId && weak.mediaId && workCounts.get(weak.workId) === 1
                && mediaCounts.get(weak.mediaId) === 1 ? weak : {};
            return { status:"ambiguous",...locator };
        }
        return { status:"new" };
    }

    // The Japanese edition's published count is a dated observation, never a reading
    // position or a promise that a series has ended. Only query unambiguous shelf IDs.
    function novelVolumeTargets(works) {
        const workIds = new Map(), mediaIds = new Map(), sourceIds = new Map(), targets = new Map();
        const count = (map,key) => map.set(key,(map.get(key) || 0) + 1);
        for (const work of arrayOf(works)) {
            const owner = backupId(work?.workId);
            count(workIds,owner);
            for (const entry of arrayOf(work?.mediaEntries)) {
                const mediaId = backupId(entry?.id);
                count(mediaIds,mediaId);
                if (String(entry?.mediaType).toLowerCase() !== "novel") continue;
                const source = verifiedNovelSource(entry);
                const key = mangaWikidataId(entry.sourceId);
                const urlId = mangaWikidataId(mangaProviderFromUrl(entry.sourceUrl).id);
                if (key) count(sourceIds,key);
                if (urlId && urlId !== key) count(sourceIds,urlId);
                if (source && owner && mediaId && !novelDeleted(work) && !novelDeleted(entry)) {
                    targets.set(key,{owner,mediaId,entry});
                }
            }
        }
        const unique = new Map();
        for (const [id,{owner,mediaId,entry}] of targets) {
            if (workIds.get(owner) === 1 && mediaIds.get(mediaId) === 1 && sourceIds.get(id) === 1) unique.set(id,entry);
        }
        return unique;
    }

    // Split only outer template parameters. A nested note can itself have a
    // 巻数 argument, and a piped link can contain text that looks like a field.
    function novelInfoboxFields(lead) {
        const clean = lead.replace(/<(nowiki|pre|syntaxhighlight)\b[^>]*>[\s\S]*?<\/\1\s*>/giu,"");
        const tokens = /\{\{|\}\}|\[\[|\]\]|\|/gu;
        const stack = [];
        let start = 0, fields = null, header = false, collecting = false;
        for (const match of clean.matchAll(tokens)) {
            const token = match[0];
            if (token === "{{" || token === "[[") {
                if (!stack.length && token === "{{") {
                    start = match.index + 2;
                    header = true;
                    collecting = false;
                }
                stack.push(token === "{{" ? "}}" : "]]");
                continue;
            }
            if (!stack.length) continue;
            if (stack.length === 1 && stack[0] === "}}" && (token === "|" || token === "}}")) {
                const field = clean.slice(start,match.index).trim();
                if (collecting) fields.push(field);
                else if (header && /^Infobox[ _]+animanga\s*\/\s*Novel$/iu.test(field)) {
                    if (fields) return null;
                    collecting = true;
                    fields = [];
                }
                header = false;
                start = match.index + 1;
            }
            if (token !== "|" && token !== stack.pop()) return null;
        }
        return stack.length ? null : fields;
    }

    // Read only a single Japanese novel infobox. A page may also describe an
    // anime, a manga, different editions or a separately numbered spin-off.
    function japaneseNovelVolumes(page, id) {
        if (page?.pageprops?.wikibase_item !== id || page.ns !== 0 || page.missing || page.redirect) return null;
        const revision = page.revisions?.[0];
        const content = revision?.slots?.main?.content;
        if (typeof content !== "string" || content.length > 300000 ||
            !Number.isSafeInteger(revision.revid) || revision.revid < 1) return null;
        const lead = content.replace(/<!--[\s\S]*?-->/gu,"").replace(/<ref\b[^>]*\/\s*>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>/giu,"");
        const fields = novelInfoboxFields(lead);
        if (!fields) return null;
        const values = key => fields.filter(f => f.split("=")[0].trim() === key)
            .map(f => f.slice(f.indexOf("=")+1).normalize("NFKC").replace(/\s+/gu,""));
        const titles = values("タイトル"), counts = values("巻数");
        if (counts.length !== 1 || titles.length > 1 || (titles[0] && titles[0] !== page.title?.normalize("NFKC").replace(/\s+/gu,""))) return null;
        let text = counts[0].replace(/<br\/?>/giu,"\n").replace(/\n\(/gu,"(");
        let scope = "";
        if (text.includes("\n")) {
            // In a parallel softcover/bunko listing identify the bunko explicitly.
            const lines = text.split("\n");
            if (lines.length !== 2 || !lines.some(line => /^(?:ソフトカバー|単行本)版:/u.test(line))) return null;
            const bunko = lines.filter(line => line.startsWith("文庫版:"));
            if (bunko.length !== 1) return null;
            text = bunko[0].slice("文庫版:".length);
            scope = "文庫";
        }
        const match = /^(?:既刊|全)([1-9]\d{0,3})巻(?:\(本編([1-9]\d{0,3})巻((?:[+、](?:短編集|外伝|番外編)[1-9]\d{0,3}巻)+)\))?(?:\((\d{4})年(\d{1,2})月(?:(\d{1,2})日)?現在\))?$/u.exec(text);
        if (!match) return null;
        const [,all,main,extras,year,month,day] = match;
        if (main) {
            const other = extras.match(/\d+/gu).reduce((sum,n) => sum + Number(n),0);
            if (Number(main) + other !== Number(all)) return null;
            scope += "本篇";
        }
        let asOf = null;
        if (year) {
            const stamp = [year,month.padStart(2,"0"),(day || "1").padStart(2,"0")].join("-");
            const ms = Date.parse(stamp);
            if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== stamp || ms > Date.now()) return null;
            asOf = day ? stamp : stamp.slice(0,7);
        }
        return { published:Number(main || all), asOf, scope, revision:revision.revid };
    }

    function addSearchedNovel(works, candidate, now = new Date().toISOString()) {
        const match = findNovelCandidate(works,candidate);
        if (match.status !== "new") return { ...match,works };
        const { id,evidence } = verifiedNovelSource(candidate);
        const text = value => typeof value === "string" ? value.trim() : "";
        const title = text(candidate.title), originalTitle = text(candidate.originalTitle);
        const aliases = [originalTitle,...arrayOf(candidate.aliases).map(text)].filter(Boolean);
        const catalog = { id,capturedAt:iso(now),totalVolumes:positiveMangaNumber(candidate.totalVolumes),
            author:text(candidate.author),publisher:text(candidate.publisher) };
        const work = createStandaloneWork("novel",{
            id:novelMediaId(id), workId:novelWorkId(id), title, originalTitle, aliases,
            titleSource:text(candidate.titleSource), author:catalog.author, publisher:catalog.publisher,
            coverUrl:trustedMangaCover(candidate.coverUrl),
            totalVolumes:catalog.totalVolumes, novelCatalogDefaults:catalog,
            sourceProvider:"wikidata", sourceId:id, sourceUrl:novelSourceUrl(id), sourceFormat:"LIGHT_NOVEL",
            dataSource:"Wikidata", novelEvidence:evidence
        },now);
        const [entry] = work.mediaEntries;
        return { status:"added",works:[...works,work],workId:work.workId,mediaId:entry.id,entry };
    }

    function mangaProviderFromUrl(value) {
        try {
            const url = new URL(value);
            if (url.protocol !== "https:" || url.username || url.password || url.port) return {};
            if (url.hostname === "www.wikidata.org") {
                const id = mangaWikidataId(url.pathname.match(/^\/wiki\/(Q[1-9]\d*)\/?$/u)?.[1]);
                if (id) return { provider:"wikidata", id };
            }
            if (url.hostname === "anilist.co") {
                const id = normalizeAniListMediaId(url.pathname.match(/^\/manga\/(\d+)(?:\/[^/]+)?\/?$/u)?.[1]);
                if (id) return { provider:"anilist", id };
            }
        } catch {}
        return {};
    }

    function mangaProviderClaims(entry) {
        const sourceName = value => {
            const name = String(value || "").trim().toLowerCase();
            return name === "anilist relations" ? "anilist" : name;
        };
        const explicit = sourceName(entry.sourceProvider);
        const legacySource = sourceName(entry.source);
        const viaUrl = mangaProviderFromUrl(entry.sourceUrl);
        const providers = new Set([explicit, legacySource, sourceName(entry.dataSource), viaUrl.provider]
            .filter(value => value === "anilist" || value === "wikidata"));
        const wikidata = new Set();
        const anilist = new Set();
        const sourceId = entry.sourceId;
        const crossId = entry.anilistMangaId;
        let conflict = providers.size > 1
            || (providers.size > 0 && [explicit, legacySource].some(label => label && !providers.has(label)));
        if (viaUrl.provider === "wikidata") wikidata.add(viaUrl.id);
        if (viaUrl.provider === "anilist") anilist.add(viaUrl.id);
        if (providers.has("wikidata")) {
            if (mangaWikidataId(sourceId)) wikidata.add(sourceId);
            else if (hasAniListIdentityValue(sourceId)) conflict = true;
        }
        if (providers.has("anilist")) {
            const id = normalizeAniListMediaId(sourceId);
            if (id) anilist.add(id);
            else if (hasAniListIdentityValue(sourceId)) conflict = true;
        }
        if (providers.size && hasAniListIdentityValue(crossId)) {
            const id = normalizeAniListMediaId(crossId);
            if (id) anilist.add(id);
            else conflict = true;
            if (providers.has("wikidata") && !wikidata.size) conflict = true;
        }
        if (providers.has("anilist") && hasWikidataMangaAnnotation(entry)) {
            const key = mangaWikidataId(entry.wikidataMangaId);
            const id = normalizeAniListMediaId(sourceId);
            const reference = wikidataMangaReference(entry.wikidataMangaEvidence,id);
            if (key) wikidata.add(key);
            if (reference) wikidata.add(reference);
            if (!key || key !== reference || explicit !== "anilist" || !aniListMangaFormats.has(entry.sourceFormat)
                || normalizeAniListMediaId(crossId) !== id || entry.sourceUrl !== canonicalAniListMangaUrl(id)) conflict = true;
        }
        return { wikidata, anilist, conflict:conflict || wikidata.size > 1 || anilist.size > 1 };
    }

    function verifiedStoredMangaProvider(entry) {
        if (entry?.mediaType !== "manga") return null;
        if (entry.sourceProvider !== "anilist" && entry.sourceProvider !== "wikidata") return null;
        const claims = mangaProviderClaims(entry);
        if (claims.conflict) return null;
        const [anilistId] = claims.anilist;
        const [wikidataId] = claims.wikidata;
        const sourceUrl = typeof entry.sourceUrl === "string" ? entry.sourceUrl.replace(/\/$/u,"") : "";
        const crossId = entry.anilistMangaId;
        if (hasAniListIdentityValue(crossId) && String(crossId) !== anilistId) return null;
        if (entry.sourceProvider === "anilist") {
            if (!anilistId || String(entry.sourceId) !== anilistId || !aniListMangaFormats.has(entry.sourceFormat)
                || sourceUrl !== canonicalAniListMangaUrl(anilistId)) return null;
        } else if (!wikidataId || entry.sourceId !== wikidataId
            || sourceUrl !== "https://www.wikidata.org/wiki/" + wikidataId) return null;
        return { anilistId, wikidataId };
    }

    function mangaChapterLookupTarget(entry) {
        if (entry?.deletedAt || entry?.category === "_deleted"
            || ["finished","cancelled"].includes(String(entry?.status || "").trim().toLowerCase())) return null;
        const identity = verifiedStoredMangaProvider(entry);
        if (!identity) return null;
        const { anilistId, wikidataId } = identity;
        return {
            key: anilistId ? "anilist:" + anilistId : "wikidata:" + wikidataId,
            ...(anilistId ? { anilistId } : {}), ...(wikidataId ? { wikidataId } : {})
        };
    }

    function hasWikidataMangaAnnotation(candidate) {
        return hasAniListIdentityValue(candidate.wikidataMangaId) || hasAniListIdentityValue(candidate.wikidataMangaEvidence);
    }

    function wikidataMangaReference(evidence, anilist) {
        if (!anilist || evidence?.sourceProvider !== "wikidata" || evidence.relationType !== "SEARCH") return "";
        const locator = verifiedMangaCandidate(evidence);
        return locator?.anilist === anilist ? locator.wikidata : "";
    }

    function verifiedMangaCandidate(candidate) {
        if (candidate?.mediaType !== "manga" || typeof candidate.title !== "string" || !candidate.title.trim()) return null;
        const related = candidate?.relationType === "SOURCE" && normalizeAniListMediaId(candidate.animeSourceId);
        const standalone = candidate?.relationType === "SEARCH" && !hasAniListIdentityValue(candidate.animeSourceId);
        const crossId = normalizeAniListMediaId(candidate.anilistMangaId);
        if (hasAniListIdentityValue(candidate.anilistMangaId) && !crossId) return null;
        if (candidate.sourceProvider === "anilist") {
            const anilist = normalizeAniListMediaId(candidate.sourceId);
            if (!standalone || !aniListMangaFormats.has(candidate.sourceFormat) || !anilist || String(candidate.sourceId) !== anilist
                || candidate.sourceUrl !== canonicalAniListMangaUrl(anilist) || (crossId && crossId !== anilist)) return null;
            let wikidata = "";
            if (hasWikidataMangaAnnotation(candidate)) {
                wikidata = wikidataMangaReference(candidate.wikidataMangaEvidence,anilist);
                if (!wikidata || wikidata !== candidate.wikidataMangaId) return null;
            }
            return { wikidata, anilist };
        }
        const wikidata = mangaWikidataId(candidate.sourceId);
        if (candidate.sourceProvider !== "wikidata" || (!related && !standalone) || !wikidata
            || candidate.sourceUrl !== "https://www.wikidata.org/wiki/" + wikidata || hasWikidataMangaAnnotation(candidate)) return null;
        return { wikidata, anilist:crossId };
    }

    function cleanMangaTitleText(value) {
        if (typeof value !== "string" || value.length > 320) return "";
        const title = value.replace(/[\p{Cc}\p{Cf}]/gu," ").replace(/\s+/gu," ").trim();
        return title.length <= 160 ? title : "";
    }

    function mangaTitleLocalization(item) {
        const localization = item?.mangaTitleLocalization;
        if (!localization || !["catalog","translation"].includes(localization.kind)
            || typeof item.title !== "string" || !item.title.trim() || localization.originalTitle !== item.title
            || hasManualAnimeTitle(item)) return null;
        const title = toTraditionalChinese(cleanMangaTitleText(localization.title));
        if (!hasChineseTitleContext(title) || title.length > 160
            || (localization.kind === "translation" && title === item.title)) return null;
        if (!verifiedStoredMangaProvider(item)
            && (!verifiedMangaCandidate(item) || mangaProviderClaims(item).conflict)) return null;
        if ((Object.hasOwn(localization,"sourceProvider") || Object.hasOwn(localization,"sourceId"))
            && (localization.sourceProvider !== item.sourceProvider || localization.sourceId !== String(item.sourceId))) return null;
        if (Object.hasOwn(localization,"sourceFormat") && localization.sourceFormat !== item.sourceFormat) return null;
        return { title, kind:localization.kind, originalTitle:item.title };
    }

    function bindMangaTitleLocalization(item, localization) {
        return { ...localization, originalTitle:item.title, sourceProvider:item.sourceProvider, sourceId:String(item.sourceId),
            ...(item.sourceProvider === "anilist" ? { sourceFormat:item.sourceFormat } : {}) };
    }

    function withMangaTitleLocalization(item, title, kind) {
        if (!item) return item;
        const next = { ...item, mangaTitleLocalization:{ title, kind, originalTitle:item.title } };
        const localization = mangaTitleLocalization(next);
        return localization ? { ...item, mangaTitleLocalization:bindMangaTitleLocalization(item,localization) } : item;
    }

    function mangaTranslationInput(native, english) {
        return cleanMangaTitleText(native) || cleanMangaTitleText(english);
    }

    function withWikidataMangaIdentity(candidate, evidence) {
        if (candidate?.sourceProvider !== "anilist") return candidate;
        const locator = verifiedMangaCandidate(candidate);
        if (!locator) return candidate;
        const wikidata = wikidataMangaReference(evidence,locator.anilist);
        if (!wikidata || (locator.wikidata && locator.wikidata !== wikidata)) return candidate;
        const {mediaType,sourceProvider,sourceId,sourceUrl,relationType,title} = evidence;
        return { ...candidate, wikidataMangaId:wikidata, wikidataMangaEvidence:{
            mediaType,sourceProvider,sourceId,sourceUrl,relationType,title, anilistMangaId:locator.anilist
        } };
    }

    function findMangaCandidate(works, candidate) {
        const identity = verifiedMangaCandidate(candidate);
        if (!identity) return { status:"unverified" };
        const matches = [];
        const sameName = [];
        const standalone = candidate.relationType === "SEARCH";
        const providerNames = new Set([candidate.title,...arrayOf(candidate.aliases)]
            .filter(value => typeof value === "string").map(mangaCatalogTitleKey).filter(Boolean));
        const sourceTitle = normalizeText(candidate.title);
        for (const work of arrayOf(works)) {
            for (const entry of arrayOf(work?.mediaEntries)) {
                if (entry?.mediaType !== "manga") continue;
                const claims = mangaProviderClaims(entry);
                if (!claims.wikidata.has(identity.wikidata) && !claims.anilist.has(identity.anilist)) {
                    const manual = !work.deletedAt && !entry.deletedAt && !entry.sourceProvider && !entry.source
                        && !entry.dataSource && !entry.sourceUrl;
                    const unlinkedCatalog = (identity.wikidata && !identity.anilist && claims.anilist.size && !claims.wikidata.size)
                        || (!identity.wikidata && identity.anilist && claims.wikidata.size && !claims.anilist.size);
                    const catalogNameMatches = providerNames.has(mangaCatalogTitleKey(entry.title));
                    if ((unlinkedCatalog && catalogNameMatches)
                        || (manual && (standalone ? catalogNameMatches : Boolean(sourceTitle) && sourceTitle === normalizeText(entry.title)))) {
                        sameName.push({ work, entry });
                    }
                    continue;
                }
                if (claims.conflict || (identity.wikidata && claims.wikidata.size && !claims.wikidata.has(identity.wikidata))
                    || (identity.anilist && claims.anilist.size && !claims.anilist.has(identity.anilist))) {
                    return { status:"conflict" };
                }
                matches.push({ work, entry });
            }
        }
        if (matches.length > 1) return { status:"conflict" };
        if (!matches.length && !sameName.length) return { status:"new" };
        if (!matches.length && sameName.length > 1) return { status:"possible" };
        const { work, entry } = matches[0] || sameName[0];
        const deleted = Boolean(work.deletedAt || entry.deletedAt);
        if (!matches.length && deleted) return { status:"possible" };
        const workId = backupId(work.workId), mediaId = backupId(entry.id);
        if (!workId || !mediaId || arrayOf(works).filter(item => backupId(item?.workId) === workId).length !== 1
            || arrayOf(works).flatMap(item => arrayOf(item?.mediaEntries))
                .filter(item => backupId(item?.id) === mediaId).length !== 1) return { status:"conflict" };
        if (!matches.length) return { status:"possible", workId, mediaId };
        return { status:deleted ? "deleted" : "existing", workId, mediaId };
    }

    function mangaCommonsCover(file) {
        if (typeof file !== "string" || file.length > 250 || !/\.(?:jpe?g|png|webp)$/iu.test(file)
            || /[\/\\:?#\u0000-\u001F\u007F]/u.test(file)) return "";
        try { return "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(file) + "?width=240"; }
        catch { return ""; }
    }

    function trustedMangaCover(value) {
        if (typeof value !== "string") return "";
        const match = /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^/]+)\?width=240$/u.exec(value);
        if (!match) return "";
        try { return mangaCommonsCover(decodeURIComponent(match[1])) === value ? value : ""; }
        catch { return ""; }
    }

    const positiveMangaNumber = value => Number.isSafeInteger(value) && value > 0 ? value : null;
    function mangaYear(value) {
        const year = positiveMangaNumber(value);
        return year && year <= 9999 ? year : null;
    }
    function trustedAniListMangaCover(value) {
        return typeof value === "string" && /^https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/manga\/cover\/(?:large|medium|small)\/[\w.-]+\.(?:jpe?g|png|webp)$/iu.test(value)
            ? value : "";
    }

    function savedWikidataManga(candidate, linked) {
        const countDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value : null;
        const evidence = mangaProviderFromUrl(candidate.evidenceUrl);
        const coverUrl = trustedMangaCover(candidate.coverUrl);
        const localization = mangaTitleLocalization(candidate);
        return {
            title:candidate.title, aliases:candidate.aliases, author:candidate.author,
            ...(localization ? { mangaTitleLocalization:localization } : {}),
            year:mangaYear(candidate.year),
            status:candidate.status === "finished" ? "finished" : "unknown",
            totalChapters:positiveMangaNumber(candidate.totalChapters), totalVolumes:positiveMangaNumber(candidate.totalVolumes),
            publishedChapters:positiveMangaNumber(candidate.publishedChapters), publishedVolumes:positiveMangaNumber(candidate.publishedVolumes),
            publishedChaptersAsOf:countDate(candidate.publishedChaptersAsOf), publishedVolumesAsOf:countDate(candidate.publishedVolumesAsOf),
            sourceProvider:"wikidata", sourceId:candidate.sourceId, sourceUrl:candidate.sourceUrl,
            evidenceUrl:linked && evidence.provider === "wikidata" ? "https://www.wikidata.org/wiki/" + evidence.id : undefined,
            anilistMangaId:normalizeAniListMediaId(candidate.anilistMangaId) || undefined,
            ...(coverUrl ? { coverUrl } : {}),
            dataSource:"Wikidata", relationType:linked ? "SOURCE" : "", manuallyLinked:linked, relationLocked:linked
        };
    }

    function savedAniListManga(candidate) {
        const status = mangaStatus(candidate.status);
        const id = normalizeAniListMediaId(candidate.sourceId);
        const coverUrl = trustedAniListMangaCover(candidate.coverUrl);
        const localization = mangaTitleLocalization(candidate);
        const crossReference = candidate.wikidataMangaId
            ? { wikidataMangaId:candidate.wikidataMangaId, wikidataMangaEvidence:candidate.wikidataMangaEvidence } : {};
        return {
            title:candidate.title, aliases:candidate.aliases, author:candidate.author,
            ...(localization ? { mangaTitleLocalization:localization } : {}),
            year:mangaYear(candidate.year), status,
            totalChapters:status === "finished" ? positiveMangaNumber(candidate.totalChapters) : null,
            totalVolumes:status === "finished" ? positiveMangaNumber(candidate.totalVolumes) : null,
            sourceProvider:"anilist", sourceId:id, sourceUrl:canonicalAniListMangaUrl(id), sourceFormat:candidate.sourceFormat,
            anilistMangaId:id, ...crossReference, ...(coverUrl ? { coverUrl } : {}), dataSource:"AniList"
        };
    }

    function addSearchedManga(works, candidate, now = new Date().toISOString()) {
        const match = candidate?.relationType === "SEARCH" ? findMangaCandidate(works,candidate) : { status:"unverified" };
        if (match.status !== "new") {
            const owner = match.workId && arrayOf(works).find(work => backupId(work?.workId) === match.workId);
            const entry = owner && arrayOf(owner.mediaEntries).find(item => backupId(item?.id) === match.mediaId);
            return { ...match, added:false, works, entry:entry || null };
        }
        const fields = candidate.sourceProvider === "anilist" ? savedAniListManga(candidate) : savedWikidataManga(candidate,false);
        const work = createStandaloneWork("manga", fields, now);
        return { status:"added", added:true, works:[...arrayOf(works),work], workId:work.workId, entry:work.mediaEntries[0] };
    }

    function addDetectedManga(works, { workId, animeId, animeSourceId, candidate } = {}, now = new Date().toISOString()) {
        const stop = (reason, targetWorkId = null, entry = null) => ({ works, added:false, reason, workId:targetWorkId, entry });
        const sourceId = normalizeAniListMediaId(animeSourceId);
        if (candidate?.relationType !== "SOURCE" || !sourceId
            || sourceId !== normalizeAniListMediaId(candidate.animeSourceId)) return stop("stale");
        if (candidate.sourceProvider !== "wikidata") return stop("unverified");
        const targetId = backupId(workId), localAnimeId = backupId(animeId);
        const possibleWorks = arrayOf(works).filter(item => backupId(item?.workId) === targetId);
        if (!targetId || !localAnimeId || possibleWorks.length !== 1 || possibleWorks[0].deletedAt) return stop("stale");
        const work = possibleWorks[0], entries = arrayOf(work.mediaEntries);
        const media = arrayOf(works).flatMap(item => arrayOf(item?.mediaEntries));
        const sourceRecords = media.filter(item => backupId(item?.id) === localAnimeId);
        const anime = sourceRecords[0];
        const activeAnime = media.filter(item => item?.mediaType === "anime" && !item.deletedAt && item.category !== "_deleted");
        if (sourceRecords.length !== 1 || !entries.includes(anime) || !activeAnime.includes(anime)
            || getConfirmedAnimeAniListId(anime) !== sourceId
            || !hasUniqueConfirmedAnimeAniListId(activeAnime, anime)) return stop("stale");

        const match = findMangaCandidate(works, candidate);
        if (match.status === "existing") {
            const owner = works.find(item => backupId(item?.workId) === match.workId);
            return stop(match.status, match.workId, owner.mediaEntries.find(item => backupId(item?.id) === match.mediaId));
        }
        if (match.status !== "new") return stop(match.status, match.workId);
        if (entries.some(entry => entry?.mediaType === "manga" && !entry.deletedAt)) return stop("occupied", targetId);

        const entry = normalizeMediaEntry(savedWikidataManga(candidate,true), "manga", now);
        const nextWork = {
            ...work, mediaEntries:[...entries, entry], updatedAt:iso(now),
            aliases:[...new Set([...arrayOf(work.aliases), entry.title, ...entry.aliases])]
        };
        return { works:works.map(item => item === work ? nextWork : item), added:true, reason:"added", workId:targetId, entry };
    }
    function relationMediaNode(relation) { return relation?.node || relation?.entry || relation?.media || relation || {}; }
    function detectMangaCandidates(anime) {
        const candidates = new Map();
        arrayOf(anime?.relations).forEach(relation => {
            const node = relationMediaNode(relation);
            const relationType = String(relation?.relationType || relation?.relation_type || relation?.relation || node?.relationType || "").toUpperCase();
            const format = String(node?.format || node?.mediaType || node?.type || "").toUpperCase();
            const isManga = ["MANGA", "ONE_SHOT", "MANHWA", "MANHUA"].includes(format) || String(node?.mediaType || "").toLowerCase() === "manga";
            if (!isManga || !["ADAPTATION", "ALTERNATIVE", "SOURCE", "PARENT"].includes(relationType)) return;
            const titleObject = node?.title && typeof node.title === "object" ? node.title : {};
            const title = String(titleObject.native || titleObject.english || titleObject.romaji || node?.title || "").trim();
            if (!title) return;
            const aliases = [...new Set([titleObject.native, titleObject.english, titleObject.romaji, ...arrayOf(node?.synonyms)].filter(Boolean))];
            const staff = arrayOf(node?.staff?.edges || node?.authors || node?.staff);
            const author = staff.map(item => item?.node?.name?.full || item?.name || item?.node?.name).filter(Boolean).join("、");
            const score = relationType === "SOURCE" ? 100 : relationType === "ADAPTATION" ? 95 : relationType === "PARENT" ? 88 : 82;
            const key = String(node?.id || normalizeText(title));
            const candidate = normalizeMediaEntry({
                id:uuid(), mediaType:"manga", title, aliases, status:String(node?.status || "unknown").toLowerCase(),
                sourceId:String(node?.id || node?.mal_id || ""), sourceUrl:node?.siteUrl || node?.url || "", relationType,
                totalChapters:node?.chapters, totalVolumes:node?.volumes, author,
                publisher:node?.publisher || "", serialization:node?.serialization || "", dataSource:node?.dataSource || relation?.dataSource || "AniList relations",
                relationConfidence:score, relationLocked:true, manuallyLinked:true
            }, "manga");
            const old = candidates.get(key); if (!old || score > old.relationConfidence) candidates.set(key, candidate);
        });
        return [...candidates.values()].sort((a, b) => b.relationConfidence - a.relationConfidence || a.title.localeCompare(b.title));
    }

    async function withMangaRequestSignal(operation, callerSignal, requestLifetime) {
        callerSignal?.throwIfAborted();
        const controller = new AbortController();
        const cancel = () => controller.abort(callerSignal.reason);
        callerSignal?.addEventListener("abort",cancel,{ once:true });
        const timer = setTimeout(() => controller.abort(),requestLifetime);
        try {
            return await operation(controller.signal);
        } finally {
            clearTimeout(timer);
            callerSignal?.removeEventListener("abort",cancel);
        }
    }

    function createWikidataMangaClient(fetcher = (...args) => globalThis.fetch(...args)) {
        const endpoint = "https://www.wikidata.org/w/api.php";
        const chineseLanguages = ["zh-tw","zh-hant","zh"];
        const languages = [...chineseLanguages,"ja","en"];
        const mangaTypes = wikidataMangaTypes;
        const animeTypes = wikidataAnimeTypes;
        const proseTypes = ["Q747381","Q104213567","Q1667921"];
        const incompatibleMangaTypes = new Set([...animeTypes,...proseTypes,"Q196600"]);
        const incompatibleAnimeTypes = new Set([...mangaTypes,...proseTypes,"Q196600"]);
        const requestLifetime = 8000;
        const cacheLifetime = 5 * 60_000;
        const cache = new Map();
        const pending = new Map();
        const authorLabels = new Map();
        let retryAfter = 0;

        const qid = value => typeof value === "string" && /^Q[1-9]\d*$/u.test(value);
        const activeClaims = (entity, property) => arrayOf(entity?.claims?.[property])
            .filter(statement => statement?.rank !== "deprecated");
        const liveClaims = (entity, property) => activeClaims(entity,property)
            .filter(statement => statement?.mainsnak?.snaktype === "value");
        const values = (entity, property) => liveClaims(entity, property).map(statement => statement.mainsnak.datavalue?.value);
        const items = (entity, property) => [...new Set(values(entity, property).map(value => value?.id).filter(qid))];
        const assignedItems = (entity, property) => [...new Set(activeClaims(entity,property).map(claim =>
            claim?.mainsnak?.snaktype === "value" ? claim.mainsnak.datavalue?.value?.id : undefined))];

        function mediaIdClaims(entity, property) {
            const assignments = activeClaims(entity,property).map(claim =>
                claim?.mainsnak?.snaktype === "value" ? normalizeAniListMediaId(claim.mainsnak.datavalue?.value) : "");
            return [...new Set(assignments)];
        }

        function verifiedAnimeTypes(entity) {
            const types = items(entity,"P31");
            if (!types.some(type => animeTypes.has(type)) || types.some(type => incompatibleAnimeTypes.has(type))) return [];
            return types;
        }

        async function query(parameters, signal) {
            if (Date.now() < retryAfter) throw Error("Wikidata temporarily rate limited");
            const url = new URL(endpoint);
            url.search = new URLSearchParams({ format:"json", formatversion:"2", origin:"*", ...parameters });
            const response = await fetcher(url.href, { credentials:"omit", signal, headers:{ Accept:"application/json" } });
            if (response.status === 429) {
                const wait = Number(response.headers?.get("Retry-After")) || 60;
                retryAfter = Date.now() + Math.min(900, Math.max(1, wait)) * 1000;
            }
            if (!response.ok) throw Error("Wikidata HTTP " + response.status);
            const data = await response.json();
            if (!data || typeof data !== "object" || data.error) throw Error("Wikidata query unavailable");
            return data;
        }

        async function queryEntities(ids, signal) {
            const payload = await query({
                action:"wbgetentities", ids:ids.join("|"), props:"claims|labels|aliases", languages:languages.join("|")
            }, signal);
            if (!isBackupRecord(payload.entities)) throw Error("Wikidata did not return entities");
            return payload.entities;
        }

        async function loadEntities(ids, signal) {
            const entities = await queryEntities(ids,signal);
            return ids.map(id => {
                const entity = entities[id];
                return entity?.id === id && entity.claims && !Object.hasOwn(entity,"missing") ? entity : null;
            });
        }

        function dateValue(value) {
            if (value?.precision !== 11) return "";
            const date = /^\+(\d{4}-\d{2}-\d{2})T/u.exec(value.time || "")?.[1];
            const timestamp = date ? Date.parse(date) : NaN;
            return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === date ? date : "";
        }

        function finishedDate(entity) {
            const dates = [...new Set(activeClaims(entity,"P582").map(claim => dateValue(claim?.mainsnak?.datavalue?.value)))];
            return dates.length === 1 && dates[0] && dates[0] <= new Date().toISOString().slice(0,10) ? dates[0] : "";
        }

        function mangaStartYear(entity) {
            const starts = activeClaims(entity,"P580");
            const dates = starts.length ? starts : activeClaims(entity,"P577");
            const years = [...new Set(dates.map(claim => {
                if (claim?.mainsnak?.snaktype !== "value") return null;
                const value = claim.mainsnak.datavalue?.value;
                if (!Number.isInteger(value?.precision) || value.precision < 9 || value.precision > 14) return null;
                if (value.calendarmodel && !/^https?:\/\/www\.wikidata\.org\/entity\/Q1985727$/u.test(value.calendarmodel)) return null;
                const match = /^\+(\d{4})-(\d{2})-(\d{2})T/u.exec(value.time || "");
                if (!match) return null;
                const [,year,month] = match;
                if (value.precision >= 10 && (+month < 1 || +month > 12)) return null;
                if (value.precision >= 11 && !dateValue({ time:value.time, precision:11 })) return null;
                return +year || null;
            }))];
            return years.length === 1 ? years[0] : null;
        }

        const volumeUnits = new Set(["Q1238720","Q125632018","Q137923898","Q137923899"]);
        function countMetadata(entity, unitIds) {
            const countClaims = liveClaims(entity,"P2635").flatMap(statement => {
                // P2635 can be chapters, volumes, or unrelated parts. Use its
                // explicit unit and avoid editions, regions and other qualifiers.
                const qualifiers = statement.qualifiers || {};
                if (Object.keys(qualifiers).some(property => property !== "P585")) return [];
                const value = statement.mainsnak.datavalue?.value;
                const unit = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d*)$/u.exec(value?.unit || "")?.[1];
                if (!unitIds.has(unit) || !/^\+?\d+$/u.test(String(value?.amount))) return [];
                const count = Number(value.amount);
                if ([value.lowerBound,value.upperBound].some(bound => bound != null && Number(bound) !== count)) return [];
                if (!Number.isSafeInteger(count) || count <= 0) return [];
                if (qualifiers.P585 && (!Array.isArray(qualifiers.P585) || qualifiers.P585.length !== 1)) return [];
                const dates = [...new Set(arrayOf(qualifiers.P585).map(snak => dateValue(snak?.datavalue?.value)).filter(Boolean))];
                if (qualifiers.P585 && (dates.length !== 1 || dates[0] > new Date().toISOString().slice(0,10))) return [];
                return [{ count, asOf:dates[0] || "" }];
            });
            const newest = countClaims.map(entry => entry.asOf).sort().at(-1);
            const counts = [...new Set(countClaims.filter(entry => entry.asOf === newest).map(entry => entry.count))];
            if (counts.length !== 1) return { conflict:counts.length > 1 };
            const end = finishedDate(entity);
            const finished = Boolean(end) && (!newest || newest >= end);
            return { published:counts[0], asOf:newest || null, total:finished ? counts[0] : null };
        }

        const orderedLabels = entity => languages.map(language => entity?.labels?.[language]?.value)
            .filter(value => typeof value === "string" && value.trim());

        function hasMangaEntityMetadata(entity) {
            return isBackupRecord(entity?.claims) && isBackupRecord(entity.labels)
                && !chineseLanguages.some(language => Object.hasOwn(entity.labels,language)
                    && typeof entity.labels[language]?.value !== "string");
        }

        function typedManga(entity) {
            if (!entity) return null;
            const types = items(entity,"P31");
            if (!types.some(type => mangaTypes.has(type)) || types.some(type => incompatibleMangaTypes.has(type))) return null;
            const titles = orderedLabels(entity);
            if (!titles.length) return null;
            const aliases = languages.flatMap(language => arrayOf(entity.aliases?.[language]).map(item => item?.value))
                .filter(value => typeof value === "string" && value.trim());
            const mangaIds = mediaIdClaims(entity,"P8731");
            if (mangaIds.length > 1 || mangaIds.includes("")) return null;
            const chapters = countMetadata(entity,new Set(["Q53460949"]));
            const volumes = countMetadata(entity,volumeUnits);
            const images = [...new Set(values(entity,"P18"))];
            const coverUrl = images.length === 1 ? mangaCommonsCover(images[0]) : "";
            const original = mangaTranslationInput(entity.labels?.ja?.value,entity.labels?.en?.value);
            const candidate = {
                mediaType:"manga", sourceProvider:"wikidata", sourceId:entity.id, dataSource:"Wikidata",
                sourceUrl:"https://www.wikidata.org/wiki/" + entity.id, title:titles[0],
                aliases:[...new Set([...titles.slice(1),...aliases])],
                year:mangaStartYear(entity),
                status:finishedDate(entity) ? "finished" : "unknown",
                ...(coverUrl ? { coverUrl } : {}),
                ...(original ? { mangaTranslationInput:original } : {}),
                ...(mangaIds.length === 1 ? { anilistMangaId:mangaIds[0] } : {}),
                totalChapters:chapters.total ?? null, totalVolumes:volumes.total ?? null,
                publishedChapters:chapters.published ?? null, publishedChaptersAsOf:chapters.asOf ?? null,
                publishedVolumes:volumes.published ?? null, publishedVolumesAsOf:volumes.asOf ?? null
            };
            for (const language of chineseLanguages) {
                const localized = withMangaTitleLocalization(candidate,entity.labels?.[language]?.value,"catalog");
                if (localized !== candidate) return localized;
            }
            return candidate;
        }

        function resolve(animeId) {
            return withMangaRequestSignal(async signal => {
                const data = await query({
                    action:"query", list:"search", srnamespace:"0", srsearch:"haswbstatement:P8729=" + animeId, srlimit:"5"
                }, signal);
                if (!Array.isArray(data.query?.search)) throw Error("Wikidata did not return search results");
                const ids = data.query.search.map(hit => hit?.title);
                if (ids.length !== 1 || !qid(ids[0]) || data.continue || Number(data.query.searchinfo?.totalhits) > 1) return [];
                const [anime] = await loadEntities(ids, signal);
                const sourceIdentity = mediaIdClaims(anime,"P8729");
                if (sourceIdentity.length !== 1 || sourceIdentity[0] !== animeId) return [];
                const types = verifiedAnimeTypes(anime);
                if (!types.length) return [];
                let evidence = anime;
                // A season can inherit its sole parent anime series' explicit source.
                // An explicit alternate source on the season always takes priority.
                if (!activeClaims(anime,"P144").length && types.includes("Q100269041")) {
                    const seriesIds = assignedItems(anime,"P179");
                    if (seriesIds.length !== 1 || !qid(seriesIds[0]) || seriesIds[0] === anime.id) return [];
                    const [series] = await loadEntities(seriesIds, signal);
                    const parentTypes = verifiedAnimeTypes(series);
                    if (!parentTypes.includes("Q63952888") || parentTypes.includes("Q100269041")) return [];
                    evidence = series;
                }
                const sourceIds = assignedItems(evidence,"P144");
                if (!sourceIds.length || sourceIds.length > 8 ||
                    sourceIds.some(id => !qid(id) || id === anime.id || id === evidence.id)) return [];
                const entities = await loadEntities(sourceIds, signal);
                return entities.map(typedManga).filter(Boolean).map(candidate => ({
                    ...candidate, animeSourceId:animeId, relationType:"SOURCE",
                    evidenceUrl:"https://www.wikidata.org/wiki/" + evidence.id
                }));
            },undefined,requestLifetime);
        }

        async function lookup(anilistId) {
            const id = normalizeAniListMediaId(anilistId);
            if (!id) return [];
            const cached = cache.get(id);
            if (cached && cached.until > Date.now()) return cached.candidates;
            if (!pending.has(id)) pending.set(id, resolve(id).then(candidates => {
                cache.delete(id);
                cache.set(id,{ candidates, until:Date.now() + cacheLifetime });
                if (cache.size > 50) cache.delete(cache.keys().next().value);
                return candidates;
            }).finally(() => pending.delete(id)));
            return pending.get(id);
        }

        async function titleEntities(title, language, signal) {
            const response = await query({
                action:"wbsearchentities", type:"item", language, uselang:"zh-tw", search:title, limit:"12"
            },signal);
            if (!Array.isArray(response.search)) throw Error("Wikidata did not return title matches");
            const hits = new Map();
            for (const row of response.search.slice(0,12)) {
                if (qid(row?.id) && !hits.has(row.id)) hits.set(row.id,row);
            }
            return { hits, entities:hits.size ? await loadEntities([...hits.keys()],signal) : [] };
        }

        async function searchInLanguage(title, normalized, language, signal) {
            const { hits,entities } = await titleEntities(title,language,signal);
            const results = [];
            const linkedIds = new Map();
            for (const entity of entities) {
                const candidate = typedManga(entity);
                if (!candidate) continue;
                const hit = hits.get(entity.id);
                const names = [candidate.title,...candidate.aliases,hit?.match?.text].map(normalizeText);
                const rank = names.includes(normalized) ? 0 : names.some(name => name.startsWith(normalized)) ? 1
                    : names.some(name => name.includes(normalized)) ? 2 : null;
                if (rank === null) continue;
                if (candidate.anilistMangaId) {
                    const id = candidate.anilistMangaId;
                    linkedIds.set(id,(linkedIds.get(id) || 0) + 1);
                }
                const authorIds = items(entity,"P50").slice(0,4);
                const rawAuthors = values(entity,"P2093").filter(value => typeof value === "string" && value.trim()).slice(0,4);
                results.push({ candidate, rank, authorIds, rawAuthors });
            }
            return results
                .filter(({ candidate }) => !candidate.anilistMangaId || linkedIds.get(candidate.anilistMangaId) === 1)
                .sort((a,b) => a.rank - b.rank).slice(0,8);
        }

        function novelIdentity(entity,id) {
            if (!entity || entity.id !== id || !qid(id) || entity.missing !== undefined || entity.redirects) return null;
            return verifiedNovelEvidence({
                id, classes:assignedItems(entity,"P31"), countries:assignedItems(entity,"P495"),
                languages:assignedItems(entity,"P407")
            },id);
        }

        // Use the exact Wikidata sitelink, then independently check the page's
        // Wikidata ID. Never search Wikipedia by a user's localized or edited name.
        async function supplementNovelVolumes(links, signal) {
            const url = new URL("https://ja.wikipedia.org/w/api.php");
            url.search = new URLSearchParams({ action:"query", format:"json", formatversion:"2", origin:"*",
                prop:"pageprops|revisions", ppprop:"wikibase_item", rvprop:"ids|content", rvslots:"main",
                rvsection:"0", titles:[...links.values()].join("|") });
            const response = await fetcher(url.href,{ signal, credentials:"omit", referrerPolicy:"no-referrer" });
            if (!response.ok) throw Error("Wikipedia HTTP " + response.status);
            const data = await response.json();
            if (!Array.isArray(data?.query?.pages)) throw Error("Missing pages");
            return data.query.pages;
        }

        async function lookupNovelVolumes(ids) {
            if (!Array.isArray(ids) || !ids.length || ids.length > 8 || !ids.every(qid)) throw Error("Invalid novel batch");
            const { entities } = await withMangaRequestSignal(signal => query({
                action:"wbgetentities", ids:ids.join("|"), props:"claims|sitelinks", sitefilter:"jawiki"
            },signal),undefined,requestLifetime);
            const results = new Map(), links = new Map();
            for (const id of ids) {
                const entity = entities?.[id];
                if (!entity || (!entity.claims && entity.missing === undefined)) continue;
                if (!novelIdentity(entity,id)) {
                    results.set(id,{ status:"unverified" });
                    continue;
                }
                const count = countMetadata(entity,volumeUnits);
                results.set(id,count.published ? { status:"known", published:count.published, asOf:count.asOf }
                    : { status:count.conflict ? "conflict" : "unknown" });
                const title = entity.sitelinks?.jawiki?.title;
                if (!count.conflict && typeof title === "string" && title.length <= 200 && title && !/[|\r\n]/u.test(title)) links.set(id,title);
            }
            if (links.size) {
                let pages;
                try {
                    pages = await withMangaRequestSignal(signal => supplementNovelVolumes(links,signal),undefined,requestLifetime);
                } catch {
                    // A secondary service failure must not erase a previously checked volume.
                    for (const id of links.keys()) results.get(id).partial = true;
                    return results;
                }
                for (const [id,title] of links) {
                    const matches = pages.filter(page => page?.title === title && page.pageprops?.wikibase_item === id);
                    const wiki = matches.length === 1 && japaneseNovelVolumes(matches[0],id);
                    if (!wiki) continue;
                    const record = results.get(id);
                    if (!record.published || record.published === wiki.published) {
                        if (!record.published || wiki.scope || (wiki.asOf || "") > (record.asOf || "")) {
                            results.set(id,{status:"known",...wiki});
                        }
                        continue;
                    }
                    // A smaller later value, two editions, or undated disagreement
                    // is not evidence of a new volume. Compare at the common precision.
                    const month = date => date?.slice(0,7);
                    if (wiki.asOf && record.asOf && !wiki.scope.includes("文庫")) {
                        if (month(wiki.asOf) > month(record.asOf) && wiki.published > record.published) {
                            results.set(id,{status:"known",...wiki});
                            continue;
                        }
                        if (month(record.asOf) > month(wiki.asOf) && record.published > wiki.published) continue;
                    }
                    results.set(id,{status:"conflict"});
                }
            }
            return results;
        }

        // Match only Japanese light novels. Title translations affect presentation, never identity.
        async function novelMatches(title, language, signal) {
            const { hits,entities } = await titleEntities(title,language,signal);
            const key = text => normalizeText(toTraditionalChinese(text));
            const needle = key(title);
            const results = [];
            for (const entity of entities) {
                if (!entity) continue;
                const id = entity.id;
                const novelEvidence = novelIdentity(entity,id);
                if (!novelEvidence) continue;
                const labels = orderedLabels(entity);
                if (!labels.length) continue;
                const aliases = languages.flatMap(lang => arrayOf(entity.aliases?.[lang]).map(alias => alias?.value))
                    .filter(value => typeof value === "string" && value.trim());
                const names = [...new Set([...labels,...aliases])];
                const normalized = [...names,hits.get(id)?.match?.text].map(key);
                if (!normalized.some(value => value.includes(needle))) continue;
                const lang = chineseLanguages.find(lang => labels[0] === entity.labels?.[lang]?.value);
                const display = lang ? toTraditionalChinese(labels[0]) : labels[0];
                const images = [...new Set(values(entity,"P18"))];
                const volumes = countMetadata(entity,volumeUnits);
                const candidate = {
                    mediaType:"novel", sourceProvider:"wikidata", sourceId:id, sourceFormat:"LIGHT_NOVEL",
                    sourceUrl:novelSourceUrl(id), novelEvidence, title:display, titleSource:lang || "original",
                    originalTitle:entity.labels?.ja?.value || labels[0], aliases:names.filter(name => name !== display).slice(0,32),
                    coverUrl:images.length === 1 ? mangaCommonsCover(images[0]) : "", totalVolumes:volumes.total ?? null,
                    publishedVolumes:volumes.published ?? null, volumesAsOf:volumes.asOf ?? null
                };
                results.push({ candidate, rank:normalized.includes(needle) ? 0 : normalized.some(name => name.startsWith(needle)) ? 1 : 2,
                    authors:items(entity,"P50").slice(0,3), publishers:items(entity,"P123").slice(0,3),
                    names:values(entity,"P2093").filter(name => typeof name === "string" && name.trim()).slice(0,3) });
            }
            return results.sort((a,b) => a.rank - b.rank).slice(0,8);
        }

        const novelCache = new Map();
        function searchNovels(input, {signal:callerSignal} = {}) {
            callerSignal?.throwIfAborted();
            const title = typeof input === "string" ? input.normalize("NFKC").trim() : "";
            if (!normalizeText(title) || title.length > 120) return Promise.resolve([]);
            const cached = novelCache.get(title);
            if (cached && cached.until > Date.now()) return Promise.resolve(cached.results);
            const language = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(title) ? "ja" :
                /\p{Script=Han}/u.test(title) ? "zh" : "en";
            return withMangaRequestSignal(async signal => {
                let results = await novelMatches(title,language,signal);
                if (!results.length && language === "zh") results = await novelMatches(title,"zh-tw",signal);
                if (!results.length && language === "zh") results = await novelMatches(title,"ja",signal);
                const ids = new Set(results.flatMap(row => [...row.authors,...row.publishers]));
                const names = await resolveAuthorLabels([...ids],signal);
                callerSignal?.throwIfAborted();
                const join = (ids,raw=[]) => [...new Set([...ids.map(id => names.get(id)),...raw].filter(Boolean)
                    .map(toTraditionalChinese))].join("、");
                const books = results.map(row => ({ ...row.candidate, author:join(row.authors,row.names), publisher:join(row.publishers) }));
                if (books.length && [...ids].every(id => names.has(id))) {
                    novelCache.set(title,{ results:books, until:Date.now() + cacheLifetime });
                    if (novelCache.size > 24) novelCache.delete(novelCache.keys().next().value);
                }
                return books;
            },callerSignal,requestLifetime);
        }

        async function resolveAuthorLabels(ids, signal) {
            const labels = new Map();
            const unknown = [];
            for (const id of ids) {
                const cached = authorLabels.get(id);
                if (cached && cached.until > Date.now()) labels.set(id,cached.label);
                else unknown.push(id);
            }
            if (!unknown.length) return labels;
            try {
                const { entities } = await query({
                    action:"wbgetentities", ids:unknown.join("|"), props:"labels", languages:languages.join("|")
                },signal);
                for (const id of unknown) {
                    const entity = entities?.[id];
                    const label = entity?.id === id ? orderedLabels(entity)[0] : "";
                    if (!label) continue;
                    labels.set(id,label);
                    authorLabels.delete(id);
                    authorLabels.set(id,{ label, until:Date.now() + cacheLifetime });
                    if (authorLabels.size > 100) authorLabels.delete(authorLabels.keys().next().value);
                }
            } catch {
                // Author enrichment is optional after typed title results exist.
            }
            return labels;
        }

        function search(titleQuery, { signal:callerSignal } = {}) {
            const title = typeof titleQuery === "string" ? titleQuery.normalize("NFKC").trim() : "";
            if (title.length > 120 || !normalizeText(title)) return Promise.resolve([]);
            const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(title);
            const han = /\p{Script=Han}/u.test(title);
            const language = kana ? "ja" : han ? "zh-tw" : "en";
            return withMangaRequestSignal(async signal => {
                const normalized = normalizeText(title);
                let results = await searchInLanguage(title,normalized,language,signal);
                if (!results.length && language === "zh-tw") results = await searchInLanguage(title,normalized,"zh",signal);
                const authorIds = [...new Set(results.flatMap(result => result.authorIds))];
                const authors = await resolveAuthorLabels(authorIds,signal);
                callerSignal?.throwIfAborted();
                return results.map(({ candidate, authorIds, rawAuthors }) => ({
                    ...candidate, relationType:"SEARCH",
                    author:[...new Set([...rawAuthors,...authorIds.map(id => authors.get(id))].filter(Boolean))].join("、")
                }));
            },callerSignal,requestLifetime);
        }

        async function lookupAniListId(wikidataId, { signal:callerSignal } = {}) {
            callerSignal?.throwIfAborted();
            if (!qid(wikidataId)) return null;
            return withMangaRequestSignal(async signal => {
                const [entity] = await loadEntities([wikidataId],signal);
                signal.throwIfAborted();
                return typedManga(entity)?.anilistMangaId || null;
            },callerSignal,requestLifetime);
        }

        async function lookupCatalogLabels(anilistIds, callerSignal, searchLifetime, totalLifetime) {
            callerSignal?.throwIfAborted();
            const ids = [...new Set(arrayOf(anilistIds).map(normalizeAniListMediaId).filter(Boolean))].slice(0,4);
            const result = { titles:new Map(), pending:new Set() };
            if (!ids.length) return result;
            return withMangaRequestSignal(async signal => {
                // Leave time for the entity batch even if one of the independent searches stalls.
                const references = await withMangaRequestSignal(searchSignal => Promise.all(ids.map(async anilistId => {
                    try {
                        const data = await query({ action:"query", list:"search", srnamespace:"0",
                            srsearch:"haswbstatement:P8731=" + anilistId, srlimit:"2", srinfo:"totalhits" },searchSignal);
                        searchSignal.throwIfAborted();
                        const search = data.query?.search;
                        const reported = data.query?.searchinfo?.totalhits;
                        const hits = reported === undefined ? search?.length
                            : typeof reported === "number" || (typeof reported === "string" && /^\d+$/u.test(reported))
                                ? Number(reported) : NaN;
                        if (!Array.isArray(search) || search.some(hit => !qid(hit?.title))
                            || !Number.isSafeInteger(hits) || hits < search.length || (!search.length && hits)) {
                            throw Error("Wikidata returned malformed manga search results");
                        }
                        return search.length === 1 && hits === 1 && !data.continue
                            ? { anilistId, entityId:search[0].title } : null;
                    } catch {
                        result.pending.add(anilistId);
                        return null;
                    }
                })),signal,searchLifetime);
                callerSignal?.throwIfAborted();
                const matches = references.filter(Boolean);
                if (!matches.length) return result;
                const entityIds = [...new Set(matches.map(match => match.entityId))];
                try {
                    signal.throwIfAborted();
                    const entities = await queryEntities(entityIds,signal);
                    signal.throwIfAborted();
                    for (const {anilistId,entityId} of matches) {
                        const entity = entities[entityId];
                        if (entity?.id === entityId && Object.hasOwn(entity,"missing")) continue;
                        if (entity?.id !== entityId || !hasMangaEntityMetadata(entity)) {
                            result.pending.add(anilistId);
                            continue;
                        }
                        const candidate = typedManga(entity);
                        const title = candidate?.anilistMangaId === anilistId && mangaTitleLocalization(candidate)?.title;
                        if (title) result.titles.set(anilistId,title);
                    }
                } catch {
                    callerSignal?.throwIfAborted();
                    for (const {anilistId} of matches) if (!result.titles.has(anilistId)) result.pending.add(anilistId);
                }
                return result;
            },callerSignal,totalLifetime);
        }

        async function lookupTitles(anilistIds, { signal } = {}) {
            return (await lookupCatalogLabels(anilistIds,signal,1150,1800)).titles;
        }

        function lookupStoredCatalogLabels(anilistIds, { signal } = {}) {
            return lookupCatalogLabels(anilistIds,signal,3250,5000);
        }

        async function lookupStoredTitles(ids, signal, pending) {
            if (!ids.length) return [];
            const entities = await queryEntities(ids,signal);
            signal.throwIfAborted();
            return ids.flatMap(id => {
                const entity = entities[id];
                if (entity?.id === id && Object.hasOwn(entity,"missing")) return [];
                if (entity?.id !== id || !hasMangaEntityMetadata(entity)) {
                    pending?.add("wikidata:" + id);
                    return [];
                }
                const candidate = typedManga(entity);
                if (!candidate) return [];
                const localization = mangaTitleLocalization(candidate);
                const titles = [candidate.title];
                // Earlier releases selected ja then en when the entity had no Chinese label.
                const priorDefault = [entity.labels?.ja?.value,entity.labels?.en?.value]
                    .find(value => typeof value === "string" && value.trim());
                if (localization && priorDefault) titles.push(priorDefault);
                return [...new Set(titles.map(title => localizedStoredTitle(title)))].map(title => {
                    const item = { ...candidate, title, relationType:"SEARCH" };
                    return localization ? withMangaTitleLocalization(item,localization.title,localization.kind) : item;
                });
            });
        }

        return { lookup, search, searchNovels, lookupNovelVolumes, lookupAniListId, lookupTitles, lookupStoredTitles, lookupStoredCatalogLabels };
    }

    const createWikidataNovelSearch = fetcher => createWikidataMangaClient(fetcher).searchNovels;
    const createWikidataMangaLookup = fetcher => createWikidataMangaClient(fetcher).lookup;
    const createWikidataMangaSearch = fetcher => createWikidataMangaClient(fetcher).search;
    const createWikidataMangaAniListLookup = fetcher => createWikidataMangaClient(fetcher).lookupAniListId;
    const { searchNovels:searchWikidataNovels, lookupNovelVolumes, lookup:lookupWikidataManga, search:searchWikidataManga, lookupAniListId:lookupWikidataMangaAniListId,
        lookupTitles:lookupWikidataMangaTitles, lookupStoredTitles:lookupStoredWikidataMangaTitles,
        lookupStoredCatalogLabels:lookupStoredMangaCatalogLabels } = createWikidataMangaClient();

    const aniListMangaSearchQuery = `query AnimeTrackerMangaSearch($title: String!) {
        Page(page: 1, perPage: 16) {
            media(search: $title, type: MANGA, format_in: [MANGA, ONE_SHOT], sort: SEARCH_MATCH) {
                id type format countryOfOrigin siteUrl
                title { native english romaji }
                synonyms
                status(version: 2)
                startDate { year }
                chapters volumes
                coverImage { medium large extraLarge }
                staff(perPage: 10) { edges { role node { name { native full } } } }
            }
        }
    }`;
    const aniListComicAuthorRoles = new Set(["story & art","story and art","story","art","original creator","original story",
        "author","writer","illustrator","原作","作画","作畫","著者"]);

    function aniListMangaDisplayTitle(media) {
        // AniList synonyms do not carry language tags.
        return ["CN","TW","HK","MO"].includes(media.countryOfOrigin) ? media.title?.native : "";
    }

    function aniListMangaSearchCandidate(media, searchKey, prefersChinese) {
        const id = normalizeAniListMediaId(media?.id);
        if (!id || media.type !== "MANGA" || !aniListMangaFormats.has(media.format)) return null;
        if (media.siteUrl) {
            const source = mangaProviderFromUrl(media.siteUrl);
            if (source.provider !== "anilist" || source.id !== id) return null;
        }
        const names = [media.title?.native, media.title?.romaji, media.title?.english, ...arrayOf(media.synonyms)]
            .filter(value => typeof value === "string" && value.trim()).map(value => value.trim());
        const matchingNames = names.map(name => {
            const key = mangaCatalogTitleKey(name);
            const rank = key === searchKey ? 0 : key.startsWith(searchKey) ? 1 : key.includes(searchKey) ? 2 : 3;
            return { name, rank };
        }).filter(item => item.rank < 3).sort((a,b) => a.rank - b.rank);
        if (!matchingNames.length) return null;
        const title = prefersChinese ? (matchingNames.find(item => hasChineseTitleContext(item.name))?.name || names[0]) : names[0];
        const status = mangaStatus(typeof media.status === "string" ? media.status.toLowerCase() : "");
        const finished = status === "finished";
        const authors = arrayOf(media.staff?.edges)
            .filter(edge => typeof edge?.role === "string" && aniListComicAuthorRoles.has(edge.role.trim().toLowerCase()))
            .map(edge => edge.node?.name?.native || edge.node?.name?.full)
            .filter(name => typeof name === "string" && name.trim()).map(name => name.trim());
        const coverUrl = [media.coverImage?.medium, media.coverImage?.large, media.coverImage?.extraLarge]
            .map(trustedAniListMangaCover).find(Boolean);
        const original = mangaTranslationInput(media.title?.native,media.title?.english);
        const candidate = {
            mediaType:"manga", sourceProvider:"anilist", sourceId:id, sourceFormat:media.format,
            sourceUrl:canonicalAniListMangaUrl(id), anilistMangaId:id, dataSource:"AniList", relationType:"SEARCH",
            title:localizedStoredTitle(title), aliases:localizedAliasList(names), author:[...new Set(authors)].join("、"),
            status, year:mangaYear(media.startDate?.year),
            totalChapters:finished ? positiveMangaNumber(media.chapters) : null,
            totalVolumes:finished ? positiveMangaNumber(media.volumes) : null,
            ...(coverUrl ? { coverUrl } : {}),
            ...(original ? { mangaTranslationInput:original } : {})
        };
        return { rank:matchingNames[0].rank, candidate:withMangaTitleLocalization(candidate,aniListMangaDisplayTitle(media),"catalog") };
    }

    function createAniListMangaSearch(fetcher = (...args) => globalThis.fetch(...args), { now = Date.now } = {}) {
        const cache = new Map();
        const cacheLifetime = 2 * 60_000;
        const requestLifetime = 6500;
        let retryAt = 0;

        function rateLimit(response) {
            const value = response.headers?.get("Retry-After")?.trim();
            const date = now();
            const delay = /^\d+$/u.test(value || "") ? Number(value) * 1000 : Date.parse(value) - date;
            retryAt = date + (Number.isFinite(delay) ? Math.max(0,delay) : 60_000);
            return Error("AniList temporarily rate limited");
        }

        return async (query, { signal:callerSignal } = {}) => {
            callerSignal?.throwIfAborted();
            const title = typeof query === "string" ? query.trim() : "";
            if (title.length > 120) return [];
            const key = mangaCatalogTitleKey(title);
            if (!key) return [];
            const cacheKey = title.toLowerCase();
            const saved = cache.get(cacheKey);
            if (saved && saved.until > now()) return saved.candidates;
            if (now() < retryAt) throw Error("AniList temporarily rate limited");

            return withMangaRequestSignal(async signal => {
                const response = await fetcher("https://graphql.anilist.co", {
                    method:"POST", credentials:"omit", signal,
                    headers:{ Accept:"application/json", "Content-Type":"application/json" },
                    body:JSON.stringify({ query:aniListMangaSearchQuery, variables:{ title } })
                });
                if (response.status === 429) throw rateLimit(response);
                if (!response.ok) throw Error("AniList HTTP " + response.status);
                const payload = await response.json();
                signal.throwIfAborted();
                if (Array.isArray(payload?.errors) && payload.errors.some(error => error?.status === 429)) throw rateLimit(response);
                if (payload?.errors?.length || !Array.isArray(payload?.data?.Page?.media)) throw Error("AniList query unavailable");
                const results = payload.data.Page.media.slice(0,16)
                    .map(media => aniListMangaSearchCandidate(media,key,hasChineseTitleContext(title))).filter(Boolean);
                const counts = new Map();
                for (const {candidate} of results) counts.set(candidate.sourceId,(counts.get(candidate.sourceId) || 0) + 1);
                const candidates = results.filter(({candidate}) => counts.get(candidate.sourceId) === 1)
                    .sort((a,b) => a.rank - b.rank).slice(0,8).map(result => result.candidate);
                cache.delete(cacheKey);
                cache.set(cacheKey,{ candidates, until:now() + cacheLifetime });
                if (cache.size > 40) cache.delete(cache.keys().next().value);
                return candidates;
            },callerSignal,requestLifetime);
        };
    }

    const searchAniListManga = createAniListMangaSearch();

    const storedAniListMangaQuery = `query AnimeTrackerStoredMangaTitles($ids: [Int!]!) {
        Page(page: 1, perPage: 8) {
            media(id_in: $ids, type: MANGA, format_in: [MANGA, ONE_SHOT]) {
                id type format countryOfOrigin siteUrl
                title { native english romaji }
            }
        }
    }`;
    const storedMangaTitleProof = Symbol("Verified provider default title");

    async function lookupStoredAniListMangaTitles(ids, signal, pending) {
        if (!ids.length) return [];
        const response = await globalThis.fetch("https://graphql.anilist.co", {
            method:"POST", credentials:"omit", signal,
            headers:{ Accept:"application/json", "Content-Type":"application/json" },
            body:JSON.stringify({ query:storedAniListMangaQuery, variables:{ ids:ids.map(Number) } })
        });
        if (!response.ok) throw Error("AniList HTTP " + response.status);
        const payload = await response.json();
        signal.throwIfAborted();
        if (payload?.errors?.length || !Array.isArray(payload?.data?.Page?.media)) throw Error("AniList manga titles unavailable");
        const matches = new Map();
        for (const media of payload.data.Page.media) {
            const id = normalizeAniListMediaId(media?.id);
            if (!ids.includes(id) || String(media.id) !== id) continue;
            if ((media.title != null && !isBackupRecord(media.title))
                || [media.type,media.format,media.siteUrl].some(value => value != null && typeof value !== "string")) {
                pending?.add("anilist:" + id);
                matches.set(id,null);
                continue;
            }
            const source = mangaProviderFromUrl(media.siteUrl);
            const original = [media.title?.native,media.title?.romaji,media.title?.english]
                .find(value => typeof value === "string" && value.trim());
            const key = mangaCatalogTitleKey(original);
            const item = !matches.has(id) && source.provider === "anilist" && source.id === id && key
                ? aniListMangaSearchCandidate(media,key,false)?.candidate : null;
            matches.set(id,item);
        }
        return [...matches.values()].filter(Boolean);
    }

    function mangaLocalizationTarget(work, entry) {
        const workId = backupId(work?.workId), mediaId = backupId(entry?.id);
        if (!workId || !mediaId || work.deletedAt || work.category === "_deleted" || hasManualAnimeTitle(work)
            || entry.deletedAt || entry.category === "_deleted" || hasManualAnimeTitle(entry)
            || entry.manuallyLinked || entry.relationLocked
            || typeof entry.title !== "string" || !entry.title.trim()) return null;
        const localization = mangaTitleLocalization(entry);
        if (entry.mangaTitleLocalization != null && localization?.kind !== "translation") return null;
        const active = arrayOf(work.mediaEntries).filter(item => !item.deletedAt && item.category !== "_deleted");
        if (!active.includes(entry) || (active.length === 1 && work.title !== entry.title)) return null;
        const identity = verifiedStoredMangaProvider(entry);
        if (!identity) return null;
        const { sourceProvider, title } = entry;
        const sourceId = sourceProvider === "anilist" ? identity.anilistId : identity.wikidataId;
        const sourceToken = JSON.stringify([entry.sourceUrl,entry.sourceFormat,entry.source,entry.dataSource,
            identity.anilistId,identity.wikidataId,entry.mangaRestoredFromDeletedAt,entry.mangaRestoredAt,localization,
            entry.mangaTitleLocalization?.sourceProvider,entry.mangaTitleLocalization?.sourceId,entry.mangaTitleLocalization?.sourceFormat]);
        return { workId, mediaId, sourceProvider, sourceId, title, sourceToken,
            sourceFormat:entry.sourceFormat, anilistId:identity.anilistId, ...(localization ? { catalogOnly:true } : {}) };
    }

    function matchesStoredMangaSource(target, item) {
        return Boolean(item && item.sourceProvider === target.sourceProvider && item.sourceId === target.sourceId
            && (target.sourceProvider !== "anilist" || target.sourceFormat === item.sourceFormat)
            && item.title === target.title && (!target.anilistId || !item.anilistMangaId || target.anilistId === item.anilistMangaId)
            && verifiedMangaCandidate(item));
    }

    async function lookupStoredMangaTitles(targets, { signal:callerSignal, pending } = {}) {
        callerSignal?.throwIfAborted();
        const selected = arrayOf(targets).filter(target => target?.sourceToken && (target.sourceProvider === "anilist"
            ? Boolean(target.sourceId) && target.sourceId === normalizeAniListMediaId(target.sourceId)
            : target.sourceProvider === "wikidata" && Boolean(mangaWikidataId(target.sourceId)))).slice(0,8);
        if (!selected.length) return [];
        const ids = provider => [...new Set(selected.filter(target => target.sourceProvider === provider).map(target => target.sourceId))];
        return withMangaRequestSignal(async signal => {
            async function lookup(provider, request) {
                const providerIds = ids(provider);
                try { return await request(providerIds,signal,pending); }
                catch {
                    callerSignal?.throwIfAborted();
                    for (const id of providerIds) pending?.add(provider + ":" + id);
                    return [];
                }
            }
            const [anilist, wikidata] = await Promise.all([
                lookup("anilist",lookupStoredAniListMangaTitles),
                lookup("wikidata",lookupStoredWikidataMangaTitles)
            ]);
            callerSignal?.throwIfAborted();
            const items = [...anilist,...wikidata];
            return selected.flatMap(target => {
                const item = items.find(candidate => matchesStoredMangaSource(target,candidate));
                return item ? [{ ...target, item:{ ...item,[storedMangaTitleProof]:item.title } }] : [];
            });
        },callerSignal,3000);
    }

    function applyStoredMangaTitles(works, selections) {
        const changes = new Map();
        const active = arrayOf(works).filter(work => !work.deletedAt && work.category !== "_deleted")
            .flatMap(work => arrayOf(work.mediaEntries).filter(entry => entry.mediaType === "manga"
                && !entry.deletedAt && entry.category !== "_deleted"));
        for (const selection of arrayOf(selections)) {
            const match = findMangaActionTarget(works,selection);
            if (!match || changes.has(match.entry)) continue;
            const target = mangaLocalizationTarget(match.work,match.entry);
            const item = selection.item;
            if (!target || selection.sourceToken !== target.sourceToken || item?.[storedMangaTitleProof] !== target.title
                || !matchesStoredMangaSource(target,item)) continue;
            if (active.filter(entry => entry.sourceProvider === target.sourceProvider
                && String(entry.sourceId) === target.sourceId).length !== 1) continue;
            const localization = mangaTitleLocalization(item);
            if (!localization || (target.catalogOnly ? localization.kind !== "catalog" : localization.title === match.entry.title)) continue;
            changes.set(match.entry,bindMangaTitleLocalization(match.entry,localization));
        }
        if (!changes.size) return { works, changed:false };
        const updated = works.map(work => {
            if (!Array.isArray(work?.mediaEntries) || !work.mediaEntries.some(entry => changes.has(entry))) return work;
            const mediaEntries = work.mediaEntries.map(entry => changes.has(entry)
                ? { ...entry, mangaTitleLocalization:changes.get(entry) } : entry);
            return { ...work, mediaEntries };
        });
        return { works:updated, changed:true };
    }

    function mangaBakaPositiveInteger(value) {
        if (typeof value === "number") return positiveMangaNumber(value);
        return typeof value === "string" && /^[1-9]\d*$/u.test(value) ? positiveMangaNumber(Number(value)) : null;
    }

    function mangaBakaRetryAfterMillis(header) {
        if (!header) return undefined;
        const delay = /^\d+$/u.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
        return Number.isSafeInteger(delay) ? Math.max(0,delay) : undefined;
    }

    function createMangaChapterClient(fetcher = (...args) => globalThis.fetch(...args)) {
        const mangaTypes = new Set(["manga","manhwa","manhua"]);
        const requestLifetime = 6500;
        return async (anilistId, { signal:callerSignal } = {}) => {
            callerSignal?.throwIfAborted();
            const id = normalizeAniListMediaId(anilistId);
            if (!id || String(anilistId) !== id) return null;
            return withMangaRequestSignal(async signal => {
                const response = await fetcher("https://api.mangabaka.org/v1/source/anilist/" + id, {
                    method:"GET", credentials:"omit", redirect:"error", signal, headers:{ Accept:"application/json" }
                });
                signal.throwIfAborted();
                if (response.status === 404) return null;
                if (!response.ok) {
                    const error = Error("MangaBaka HTTP " + response.status);
                    error.status = response.status;
                    if (response.status === 429) {
                        const retryAfterMs = mangaBakaRetryAfterMillis(response.headers?.get("Retry-After")?.trim());
                        if (retryAfterMs !== undefined) error.retryAfterMs = retryAfterMs;
                    }
                    throw error;
                }
                const payload = await response.json();
                signal.throwIfAborted();
                const rows = payload?.data?.series;
                if (payload?.status !== 200 || !Array.isArray(rows)) throw Error("Invalid MangaBaka chapter response");
                if (rows.length !== 1) return null;
                const row = rows[0];
                if (!row || typeof row !== "object" || Array.isArray(row)) throw Error("Invalid MangaBaka series record");
                if (!mangaTypes.has(row.type) || ["merged","deleted"].includes(row.state) || row.status === "upcoming") return null;
                const sourceId = row.source?.anilist?.id;
                if (normalizeAniListMediaId(sourceId) !== id || String(sourceId) !== id) return null;
                const mangaBakaId = mangaBakaPositiveInteger(row.id);
                const publishedChapters = mangaBakaPositiveInteger(row.total_chapters);
                return mangaBakaId && publishedChapters ? { mangaBakaId:String(mangaBakaId), publishedChapters } : null;
            },callerSignal,requestLifetime);
        };
    }

    const fetchMangaChapterCount = createMangaChapterClient();

    function findMangaActionTarget(works, selection) {
        const workId = backupId(selection?.workId), mediaId = backupId(selection?.mediaId);
        if (!workId || !mediaId || !Array.isArray(works)) return null;
        const matchingWorks = works.filter(work => backupId(work?.workId) === workId);
        if (matchingWorks.length !== 1 || matchingWorks[0].deletedAt || !Array.isArray(matchingWorks[0].mediaEntries)) return null;
        const work = matchingWorks[0];
        const matches = works.flatMap(item => arrayOf(item?.mediaEntries)).filter(entry => backupId(entry?.id) === mediaId);
        if (matches.length !== 1 || matches[0].mediaType !== "manga" || !arrayOf(work.mediaEntries).includes(matches[0])) return null;
        return { work, entry:matches[0] };
    }

    function mangaActionTime(entry, at) {
        const time = at instanceof Date ? at.getTime() : savedBackupTime(at);
        if (!Number.isFinite(time)) return "";
        const previous = [entry.updatedAt, entry.deletedAt].map(savedBackupTime).filter(Number.isFinite);
        const next = new Date(Math.max(time,...previous.map(timestamp => timestamp + 1)));
        return Number.isFinite(next.getTime()) ? next.toISOString() : "";
    }

    function finishMangaAction(works, { work, entry }, patch, updatedAt) {
        const nextEntry = { ...entry, ...patch, updatedAt };
        const nextWork = { ...work,
            updatedAt:savedBackupTime(work.updatedAt) > savedBackupTime(updatedAt) ? work.updatedAt : updatedAt,
            mediaEntries:work.mediaEntries.map(item => item === entry ? nextEntry : item)
        };
        return { works:works.map(item => item === work ? nextWork : item), found:true, changed:true };
    }

    function deleteMangaEntry(works, selection, at = new Date().toISOString()) {
        const target = findMangaActionTarget(works,selection);
        if (!target) return { works, found:false, changed:false };
        const updatedAt = mangaActionTime(target.entry,at);
        if (!updatedAt || target.entry.deletedAt || target.entry.category === "_deleted") return { works, found:true, changed:false };
        return finishMangaAction(works,target,{ deletedAt:updatedAt, mangaRestoredFromDeletedAt:null, mangaRestoredAt:null },updatedAt);
    }

    function restoreDeletedMangaEntry(works, selection, at = new Date().toISOString()) {
        const target = findMangaActionTarget(works,selection);
        if (!target) return { works, found:false, changed:false };
        const { deletedAt } = target.entry;
        const updatedAt = mangaActionTime(target.entry,at);
        if (!updatedAt || !Number.isFinite(savedBackupTime(deletedAt)) || deletedAt !== selection?.deletedAt
            || target.entry.category === "_deleted") return { works, found:true, changed:false };
        return finishMangaAction(works,target,{ deletedAt:null, mangaRestoredFromDeletedAt:deletedAt, mangaRestoredAt:updatedAt },updatedAt);
    }

    const mangaIdentityFields = ["sourceProvider","source","dataSource","sourceUrl","sourceId","anilistMangaId",
        "anilistId","aniListId","wikidataMangaId","wikidataMangaEvidence","evidenceUrl"];

    function mangaScheduleSnapshot(entry) {
        return JSON.stringify([mangaScheduleValues(entry),preciseMangaScheduleTime(entry?.mangaScheduleUpdatedAt),
            entry?.deletedAt,entry?.category,entry?.mangaRestoredFromDeletedAt,entry?.mangaRestoredAt,
            entry?.status,entry?.sourceFormat,entry?.relationType,entry?.manuallyLinked,entry?.relationLocked,
            ...mangaIdentityFields.map(field => entry?.[field])]);
    }

    function updateMangaSchedule(works, selection, at = new Date().toISOString()) {
        const target = findMangaActionTarget(works,selection);
        if (!target || target.work.category === "_deleted" || target.entry.deletedAt || target.entry.category === "_deleted"
            || selection.baseline !== mangaScheduleSnapshot(target.entry)) {
            return { works, found:Boolean(target), changed:false, reason:"stale" };
        }
        const { nextChapterAt, nextChapterDate, reminderEnabled } = selection;
        const instant = preciseMangaScheduleTime(nextChapterAt), day = calendarDateOnly(nextChapterDate);
        if ((nextChapterAt !== null && !instant) || (nextChapterDate !== null && !day)
            || (instant && day) || typeof reminderEnabled !== "boolean") {
            return { works, found:true, changed:false, reason:"invalid" };
        }
        const scheduleUpdatedAt = mangaActionTime({updatedAt:preciseMangaScheduleTime(target.entry.mangaScheduleUpdatedAt)},at);
        if (!scheduleUpdatedAt) return { works, found:true, changed:false, reason:"invalid" };
        const previous = mangaScheduleValues(target.entry);
        if (previous.nextChapterAt === instant && previous.nextChapterDate === day && previous.reminderEnabled === reminderEnabled) {
            return { works, found:true, changed:false };
        }
        const {work,entry} = target;
        const updated = { ...entry, nextChapterAt:instant, nextChapterDate:day,
            reminderEnabled, mangaScheduleUpdatedAt:scheduleUpdatedAt };
        const next = { ...work, mediaEntries:work.mediaEntries.map(media => media === entry ? updated : media) };
        return { works:works.map(item => item === work ? next : item), found:true, changed:true };
    }

    function isSourceFreeMangaEntry(entry) {
        return entry?.mediaType === "manga" && !entry.deletedAt && entry.category !== "_deleted"
            && !mangaIdentityFields.some(field => hasAniListIdentityValue(entry[field]));
    }

    function linkSearchedMangaToManualEntry(works, selection, at = new Date().toISOString()) {
        const target = findMangaActionTarget(works,selection);
        if (!target) return { works, found:false, changed:false };
        const { entry } = target;
        const {candidate} = selection;
        if (!isSourceFreeMangaEntry(entry) || candidate?.relationType !== "SEARCH") return { works, found:true, changed:false };
        const match = findMangaCandidate(works,candidate);
        const updatedAt = mangaActionTime(entry,at);
        if (!updatedAt || match.status !== "possible" || match.workId !== backupId(target.work.workId)
            || match.mediaId !== backupId(entry.id)) return { works, found:true, changed:false };

        const sourceMetadata = candidate.sourceProvider === "anilist" ? savedAniListManga(candidate) : savedWikidataManga(candidate,false);
        const patch = Object.fromEntries(mangaIdentityFields.filter(field => hasAniListIdentityValue(sourceMetadata[field]))
            .map(field => [field,sourceMetadata[field]]));
        if (sourceMetadata.sourceFormat) patch.sourceFormat = sourceMetadata.sourceFormat;
        patch.titleManuallyEdited = true;
        for (const field of ["author","coverUrl","year"]) {
            if (!hasAniListIdentityValue(entry[field]) && hasAniListIdentityValue(sourceMetadata[field])) patch[field] = sourceMetadata[field];
        }
        patch.aliases = [...new Set([...arrayOf(entry.aliases),sourceMetadata.title,...arrayOf(sourceMetadata.aliases)])];
        return finishMangaAction(works,target,patch,updatedAt);
    }


    function updateMangaProgress(works, mediaId, deltaChapters = 0, deltaVolumes = 0, at = new Date().toISOString()) {
        const next = arrayOf(works).map(work => normalizeWork(work, at));
        let targetWork = null, target = null;
        for (const work of next) {
            if (work.deletedAt) continue;
            const entry = work.mediaEntries.find(item => item.mediaType === "manga" && !item.deletedAt
                && item.category !== "_deleted" && String(item.id) === String(mediaId));
            if (entry) { targetWork = work; target = entry; break; }
        }
        if (!target) return { works, found:false, changed:false, reason:"not-found", media:null, historyRecord:null };
        const oldChapter = target.currentChapter, oldVolume = target.currentVolume;
        const chapterRequested = Math.max(0, oldChapter + numberOr(deltaChapters));
        const volumeRequested = Math.max(0, oldVolume + numberOr(deltaVolumes));
        target.currentChapter = target.totalChapters === null ? chapterRequested : Math.min(chapterRequested, target.totalChapters);
        target.currentVolume = target.totalVolumes === null ? volumeRequested : Math.min(volumeRequested, target.totalVolumes);
        const actualChapters = target.currentChapter - oldChapter, actualVolumes = target.currentVolume - oldVolume;
        if (!actualChapters && !actualVolumes) return { works:next, found:true, changed:false, reason:numberOr(deltaChapters) > 0 && target.totalChapters !== null && oldChapter >= target.totalChapters ? "at-total" : "unchanged", media:target, historyRecord:null };
        target.updatedAt = iso(at); targetWork.updatedAt = iso(at);
        if (actualChapters > 0 || actualVolumes > 0) { target.lastReadAt = iso(at); if (target.readingStatus === "planning") target.readingStatus = "reading"; }
        if (target.totalChapters !== null && target.currentChapter >= target.totalChapters) target.readingStatus = "completed";
        const historyRecord = { id:uuid(), workId:targetWork.workId, mediaId:target.id, deltaChapters:actualChapters, deltaVolumes:actualVolumes, timestamp:iso(at) };
        return { works:next, found:true, changed:true, reason:"updated", work:targetWork, media:target, historyRecord };
    }
    function commitMangaProgress(storage, works, history, mediaId, deltaChapters = 0, deltaVolumes = 0, at = new Date().toISOString()) {
        const result = updateMangaProgress(works, mediaId, deltaChapters, deltaVolumes, at);
        if (!result.changed) return { ...result, history:arrayOf(history) };
        const nextHistory = [...arrayOf(history), result.historyRecord];
        storage.setItem(WORKS_KEY, JSON.stringify(result.works));
        storage.setItem(MANGA_HISTORY_KEY, JSON.stringify(nextHistory));
        return { ...result, history:nextHistory };
    }
    function mangaUpdateInfo(media, now = new Date()) {
        const inactive = { known:false, today:false, thisWeek:false, unread:false };
        const status = mangaStatus(String(media?.status || "").toLowerCase());
        if (status === "finished" || status === "cancelled") {
            return { ...inactive, state:"ended", label:status === "finished" ? "已完結" : "已取消" };
        }
        const { nextChapterAt, nextChapterDate } = mangaScheduleValues(media);
        const clock = now instanceof Date ? now : new Date(now);
        const todayKey = localCalendarDate(clock);
        if ((!nextChapterAt && !nextChapterDate) || !todayKey) {
            return status === "hiatus" ? { ...inactive, state:"paused", label:"休刊中，下一話時間未確認" }
                : { ...inactive, state:"unknown", label:"下一話時間未確認" };
        }
        const dateKey = nextChapterDate || localCalendarDate(nextChapterAt);
        if (!dateKey) return { ...inactive, state:"unknown", label:"下一話時間未確認" };
        const nowTime = clock.getTime();
        let sortTime = nextChapterAt ? Date.parse(nextChapterAt) : 0;
        if (nextChapterDate) {
            const [year, month, date] = nextChapterDate.split("-").map(Number);
            const startOfDay = new Date(0);
            startOfDay.setHours(0,0,0,0);
            startOfDay.setFullYear(year,month - 1,date);
            sortTime = startOfDay.getTime();
        }
        const schedule = { ...(nextChapterAt ? { nextChapterAt } : { nextChapterDate }), dateKey, sortTime };
        if (nextChapterAt ? sortTime < nowTime : dateKey < todayKey) {
            return { ...inactive, ...schedule, state:"expired", label:nextChapterAt ? "排定時間已過，更新待確認" : "排定日期已過，更新待確認" };
        }
        const tomorrow = new Date(nowTime), weekEnd = new Date(nowTime);
        tomorrow.setDate(tomorrow.getDate() + 1);
        weekEnd.setDate(weekEnd.getDate() + 7);
        const today = dateKey === todayKey;
        const nextDay = dateKey === localCalendarDate(tomorrow);
        const thisWeek = dateKey <= localCalendarDate(weekEnd);
        const state = today ? "today" : nextDay ? "tomorrow" : "upcoming";
        const label = today ? "今天排定" : nextDay ? "明天排定" : "已排定";
        return { known:true, ...schedule, state, label, today, thisWeek, unread:false };
    }

    const mangaSchedulePublishers = {
        "k-manga": { origin:"https://kmanga.kodansha.com", path:/^\/title\/[1-9]\d*\/episode\/[1-9]\d*$/u,
            language:"en",name:"K MANGA 英文版" }
    };

    function parseMangaPublisherSchedules(value) {
        if (value?.schemaVersion !== 1 || !Array.isArray(value.records) || value.records.length > 500) return null;
        const records = [];
        for (const row of value.records) {
            const id = normalizeAniListMediaId(row?.manga?.id);
            const source = row?.source;
            const publisher = typeof source?.publisher === "string" && Object.hasOwn(mangaSchedulePublishers,source.publisher)
                ? mangaSchedulePublishers[source.publisher] : null;
            if (!id || row.manga.id !== id || row.manga.provider !== "anilist" || !publisher
                || source.language !== publisher.language || typeof source.market !== "string"
                || !(source.market === "platform" || /^[A-Z]{2}$/u.test(source.market))
                || source.kind !== "next-chapter") return null;
            let url;
            try { url = typeof source.url === "string" && new URL(source.url); }
            catch { return null; }
            if (url?.origin !== publisher.origin || url.username || url.password || url.search || url.hash || !publisher.path.test(url.pathname)) return null;
            const checkedOn = calendarDateOnly(source.checkedOn);
            const expiresOn = calendarDateOnly(source.expiresOn);
            const hasExplicitClock = typeof row.nextChapterAt === "string"
                && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(row.nextChapterAt);
            const nextChapterAt = hasExplicitClock ? preciseMangaScheduleTime(row.nextChapterAt) : null;
            const nextChapterDate = calendarDateOnly(row.nextChapterDate);
            if (Boolean(nextChapterAt) === Boolean(nextChapterDate)
                || (Object.hasOwn(row,"nextChapterAt") && !nextChapterAt) || (Object.hasOwn(row,"nextChapterDate") && !nextChapterDate)) return null;
            const scheduledDay = nextChapterDate || calendarDateOnly(row.nextChapterAt.slice(0,10));
            if (!checkedOn || !expiresOn || !scheduledDay || checkedOn > expiresOn || expiresOn > scheduledDay
                || Date.parse(scheduledDay) - Date.parse(checkedOn) > 30 * 86400000) return null;
            const zone = nextChapterAt && /([+-])(\d{2}):?(\d{2})$/u.exec(row.nextChapterAt);
            const offsetMinutes = zone ? (zone[1] === "+" ? 1 : -1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0;
            records.push({ manga:{provider:"anilist",id},nextChapterAt,nextChapterDate,offsetMinutes,
                source:{publisher:source.publisher,language:source.language,market:source.market,kind:source.kind,
                    name:publisher.name,url:url.href,checkedOn,expiresOn} });
        }
        return records;
    }

    function projectMangaPublisherSchedule(media, publisherSchedules, now = new Date()) {
        const manual = mangaUpdateInfo(media,now);
        if (manual.nextChapterAt || manual.nextChapterDate || manual.state === "ended" || media?.deletedAt || media?.category === "_deleted"
            || media?.sourceProvider !== "anilist") return manual;
        const id = verifiedStoredMangaProvider(media)?.anilistId;
        const today = localCalendarDate(now);
        if (!id || !today) return manual;

        const currentTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
        const candidates = arrayOf(publisherSchedules).filter(item => {
            if (item?.manga?.provider !== "anilist" || item.manga.id !== id || !item.source) return false;
            const sourceDay = item.nextChapterAt
                ? new Date(currentTime + item.offsetMinutes * 60_000).toISOString().slice(0,10) : today;
            return item.source.checkedOn <= sourceDay && item.source.expiresOn >= sourceDay;
        })
            .map(item => ({ item,info:mangaUpdateInfo({...media,nextChapterAt:item.nextChapterAt,nextChapterDate:item.nextChapterDate},now) }))
            .filter(({info}) => info.known);
        const schedules = new Set(candidates.map(({item,info}) => JSON.stringify([
            item.source.publisher,item.source.language,item.source.market,info.nextChapterAt || info.nextChapterDate
        ])));
        if (schedules.size > 1) return {...manual,label:"出版方排程有衝突，待核對。"};
        if (!schedules.size) return manual;
        candidates.sort((a,b) => b.item.source.checkedOn.localeCompare(a.item.source.checkedOn) || a.item.source.url.localeCompare(b.item.source.url));
        return { ...candidates[0].info,publisherSource:candidates[0].item.source };
    }
    function adaptationProgress(media) {
        const manga = normalizeMediaEntry(media, "manga");
        if (manga.animeAdaptedToChapter === null && manga.animeAdaptedToVolume === null) return { confirmed:false, message:"改編進度尚未確認", remainingChapters:null };
        const remainingChapters = manga.animeAdaptedToChapter !== null && manga.currentChapter >= manga.animeAdaptedToChapter ? manga.currentChapter - manga.animeAdaptedToChapter : null;
        return { confirmed:true, animeAdaptedToChapter:manga.animeAdaptedToChapter, animeAdaptedToVolume:manga.animeAdaptedToVolume, mangaCurrentChapter:manga.currentChapter, remainingChapters };
    }
    function mangaStats(history, works, now = new Date()) {
        const records = arrayOf(history).filter(record => numberOr(record.deltaChapters) > 0);
        const dayKey = value => new Date(value).toISOString().slice(0, 10), today = dayKey(now), month = today.slice(0, 7);
        const weekStart = new Date(now); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
        const sum = list => list.reduce((total, record) => total + numberOr(record.deltaChapters), 0);
        const manga = arrayOf(works).flatMap(work => arrayOf(work.mediaEntries)).filter(entry => entry.mediaType === "manga" && !entry.deletedAt).map(entry => normalizeMediaEntry(entry, "manga"));
        const platforms = manga.flatMap(entry => entry.ebookLinks.map(link => link.platform));
        const topPlatform = Object.entries(platforms.reduce((acc, platform) => (acc[platform] = (acc[platform] || 0) + 1, acc), {})).sort((a,b)=>b[1]-a[1])[0]?.[0] || "—";
        return { today:sum(records.filter(r => dayKey(r.timestamp) === today)), week:sum(records.filter(r => new Date(r.timestamp) >= weekStart)), month:sum(records.filter(r => dayKey(r.timestamp).startsWith(month))), total:sum(records), reading:manga.filter(x => x.readingStatus === "reading").length, completed:manga.filter(x => x.readingStatus === "completed").length, topPlatform };
    }
    function searchWorks(works, query = "", filters = {}) {
        const needle = normalizeText(query);
        return arrayOf(works).map(work => normalizeWork(work)).filter(work => {
            const entries = work.mediaEntries.filter(entry => !entry.deletedAt), types = new Set(entries.map(entry => entry.mediaType));
            if (!entries.length) return false;
            const searchable = normalizeText([work.title, ...work.aliases, ...entries.flatMap(entry => [entry.title,
                ...entry.aliases, entry.author, entry.publisher, mangaTitleLocalization(entry)?.title])].join(" "));
            if (needle && !searchable.includes(needle)) return false;
            if (filters.mediaType && !types.has(filters.mediaType)) return false;
            if (filters.readingStatus && !entries.some(entry => entry.mediaType === "manga" && entry.readingStatus === filters.readingStatus)) return false;
            if (filters.mangaStatus && !entries.some(entry => entry.mediaType === "manga" && entry.status === filters.mangaStatus)) return false;
            if (filters.hasAnime === true && !types.has("anime")) return false;
            if (filters.hasManga === true && !types.has("manga")) return false;
            if (filters.hasNovel === true && !types.has("novel")) return false;
            if (filters.reminder === true && !entries.some(entry => entry.mediaType === "manga" && entry.reminderEnabled)) return false;
            return true;
        });
    }

    function createBackup(data, { preserveStoredRecords = false } = {}) {
        const anime = preserveStoredRecords ? arrayOf(data.animeList) : migrateList(data.animeList);
        const works = preserveStoredRecords ? arrayOf(data.works) : migrateWorks(anime, data.works || []);
        return {
            schemaVersion: SCHEMA_VERSION,
            exportedAt: new Date().toISOString(),
            [STORAGE_KEY]: anime,
            works,
            mediaEntries:works.flatMap(work => arrayOf(work.mediaEntries).map(entry => ({ ...entry, workId:work.workId }))),
            [MANGA_HISTORY_KEY]:arrayOf(data.mangaReadHistory),
            mangaReminders:works.flatMap(work => arrayOf(work.mediaEntries).filter(entry => entry.mediaType === "manga" && entry.reminderEnabled)
                .map(entry => ({ workId:work.workId, mediaId:entry.id, nextChapterAt:entry.nextChapterAt,
                    ...(entry.nextChapterDate ? { nextChapterDate:entry.nextChapterDate } : {}) }))),
            manualMediaRelations:works.flatMap(work => arrayOf(work.mediaEntries).filter(entry => entry.relationLocked).map(entry => ({ workId:work.workId, mediaId:entry.id, relationType:entry.relationType }))),
            eventOverrides: data.eventOverrides || {},
            eventAnimeOverrides:data.eventAnimeOverrides || {},
            settings: data.settings || {},
            watchHistory: arrayOf(data.watchHistory),
            reminders: data.reminders || {},
            preferences: data.preferences || {}
        };
    }

    function readBackupJson(input) {
        let value = input;
        if (typeof value === "string") {
            try { value = JSON.parse(value.replace(/^\uFEFF/u, "")); }
            catch { throw new Error("備份不是有效的 JSON"); }
        }
        return value;
    }

    // The exporter always writes these independent sections. Older or damaged files
    // may omit some, which is distinct from an explicit [] or {} in a full backup.
    const backupSections = {
        watchHistory:"觀看紀錄", [MANGA_HISTORY_KEY]:"漫畫閱讀紀錄", works:"作品關聯",
        eventOverrides:"活動修正", eventAnimeOverrides:"活動配對", settings:"設定",
        reminders:"提醒", preferences:"偏好"
    };
    const missingSections = data => Object.entries(backupSections)
        .filter(([field]) => !Object.hasOwn(data,field)).map(([,label]) => label);

    function normalizeImportedBackup(input) {
        const value = readBackupJson(input);
        if (Array.isArray(value)) {
            rejectRestoreArchive(value);
            return { schemaVersion:8, exportedAt:null, [STORAGE_KEY]:value, backupFormat:"舊版純陣列" };
        }
        if (!isBackupRecord(value)) throw new Error("備份內容必須是 JSON 物件或陣列");
        if (!hasBackupField(value,STORAGE_KEY)) throw new Error(`缺少 ${STORAGE_KEY} 陣列`);
        let anime = value[STORAGE_KEY];
        if (typeof anime === "string") {
            try { anime = JSON.parse(anime); }
            catch { throw new Error(`${STORAGE_KEY} 不是合法的 JSON 陣列字串`); }
        }
        if (!Array.isArray(anime)) throw new Error(`${STORAGE_KEY} 必須是陣列或合法的陣列 JSON 字串`);
        rejectRestoreArchive(anime);
        const backup = { ...value, schemaVersion:value.schemaVersion ?? 8, exportedAt:value.exportedAt || null,
            [STORAGE_KEY]:anime };
        if (!hasBackupField(value,"watchHistory") && hasBackupField(value,HISTORY_KEY)) {
            backup.watchHistory = value[HISTORY_KEY];
        }
        for (const field of ["eventOverrides","eventAnimeOverrides","settings","preferences","reminders"]) {
            if (hasBackupField(value,field) && !isBackupRecord(value[field])) {
                throw new Error(`備份中的${backupSections[field]}格式有誤。`);
            }
        }
        backup.backupFormat = missingSections(backup).length ? "部分備份" : "完整備份";
        return backup;
    }

    function importedWorks(value) {
        const works = arrayOf(value.works);
        if (hasBackupField(value,"works") || !Array.isArray(value.mediaEntries)) return works;
        const grouped = new Map();
        value.mediaEntries.forEach(entry => {
            const workId = String(entry?.workId || ""); if (!workId) return;
            if (!grouped.has(workId)) grouped.set(workId, { workId, title:entry.title, aliases:entry.aliases, mediaEntries:[] });
            grouped.get(workId).mediaEntries.push(entry);
        });
        return [...grouped.values()];
    }

    const isBackupRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
    const hasBackupField = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
    const backupId = id => typeof id === "string" && id.trim() ? id : Number.isSafeInteger(id) ? String(id) : "";

    function rejectRestoreArchive(records) {
        const isArchivePoint = item => {
            if (!isBackupRecord(item)) return false;
            const markers = ["animeCount","reason","data"].filter(key => hasBackupField(item,key)).length;
            return markers === 3 || (markers === 2 && !String(item.title ?? "").trim());
        };
        if (records.some(isArchivePoint)) throw new Error("這是本機還原點封存檔，請選擇動漫收藏的 JSON 備份。");
    }

    function checkBackupMirrors(value) {
        if (hasBackupField(value,"watchHistory") && hasBackupField(value,HISTORY_KEY)
            && !syncEqual(value.watchHistory,value[HISTORY_KEY])) {
            throw Error("備份內有兩份不同的觀看紀錄，請核對原始檔。");
        }
        // Flat-only files predate Work ownership. Modern exports repeat the full
        // media projection. The two copies must account for the same rows once.
        if (!Array.isArray(value.works) || !Array.isArray(value.mediaEntries)) return;
        const flat = value.mediaEntries;
        const carriesOwners = flat.some(entry => hasBackupField(entry,"workId"));
        if (!carriesOwners && !(Number(value.schemaVersion) >= SCHEMA_VERSION)) {
            // Very old flat lists could be an unowned subset. They cannot introduce
            // an entry that is absent from the accompanying Work tree.
            const nested = new Set(value.works.flatMap(work => work.mediaEntries.map(syncFingerprint)));
            if (flat.every(entry => nested.has(syncFingerprint(entry)))) return;
        }
        const expected = value.works.flatMap(work => work.mediaEntries.map(entry => ({...entry,workId:work.workId})));
        if (syncEqual(expected,flat)) return;
        const identities = rows => rows.map(syncFingerprint).sort();
        if (expected.length !== flat.length || !syncEqual(identities(expected),identities(flat))) {
            throw Error("備份中的作品關聯與媒體清單不一致，請核對原始檔。");
        }
    }

    function inspectAnimeBackup(input) {
        const value = readBackupJson(input);
        const wrapped = !Array.isArray(value) && isBackupRecord(value);
        const checkRecords = (field, records) => {
            if (!Array.isArray(records) || records.some(record => !isBackupRecord(record))) {
                throw new Error(`備份中的 ${field} 必須是有效的紀錄陣列。`);
            }
        };
        if (wrapped) {
            for (const field of ["watchHistory", HISTORY_KEY, "works", "mediaEntries", MANGA_HISTORY_KEY]) {
                if (hasBackupField(value, field)) checkRecords(field, value[field]);
            }
            for (const work of value.works || []) {
                checkRecords("works.mediaEntries", work.mediaEntries);
            }
            checkBackupMirrors(value);
        }
        const normalized = normalizeImportedBackup(value);
        const records = normalized[STORAGE_KEY];
        checkRecords(STORAGE_KEY, records);
        const hasWatchHistory = hasBackupField(normalized, "watchHistory");
        const works = importedWorks(normalized);
        const mediaEntries = works.flatMap(work => arrayOf(work.mediaEntries));
        const ids = records.map(record => backupId(record.id)).filter(Boolean);
        const distinctIdCount = new Set(ids).size;
        return { normalized, projectedWorks:works, missing:missingSections(normalized), preview:{
            format:normalized.backupFormat,
            schemaVersion:normalized.schemaVersion,
            exportedAt:normalized.exportedAt,
            animeCount:records.length,
            distinctIdCount,
            missingIdCount:records.length - ids.length,
            duplicateIdCount:ids.length - distinctIdCount,
            tombstoneCount:records.filter(record => record.deletedAt || record.category === "_deleted").length,
            hasWorks:wrapped && hasBackupField(value, "works"),
            hasWatchHistory,
            workCount:works.length,
            mangaCount:mediaEntries.filter(entry => entry.mediaType === "manga").length,
            mangaHistoryCount:arrayOf(normalized[MANGA_HISTORY_KEY]).length,
            overrideCount:Object.keys(normalized.eventOverrides || {}).length,
            historyCount:arrayOf(normalized.watchHistory).length,
            requiresEmptyConfirmation:records.length === 0 && works.length === 0
        } };
    }

    function validateBackup(value) {
        try { return { valid:true, ...inspectAnimeBackup(value) }; }
        catch (error) { return { valid:false, error:error.message }; }
    }

    function verifyAnimeBackup(value) {
        try { const { preview, missing } = inspectAnimeBackup(value); return { valid:true, preview, missing }; }
        catch (error) { return { valid:false, error:error.message }; }
    }

    function mergeImportedHistory(current, incoming) {
        const existing = arrayOf(current);
        // Match only a saved event ID and every associated field. Count matches
        // one-for-one so equal duplicates within a source are preserved.
        const fingerprint = record => backupId(record?.id) ? JSON.stringify(record, (_, value) =>
            isBackupRecord(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value) : "";
        const available = new Map();
        for (const record of existing) {
            const key = fingerprint(record);
            if (key) available.set(key, (available.get(key) || 0) + 1);
        }
        const added = arrayOf(incoming).filter(record => {
            const key = fingerprint(record), count = available.get(key) || 0;
            if (!count) return true;
            available.set(key, count - 1);
            return false;
        });
        return [...existing, ...added];
    }

    function mergeById(local, incoming) {
        const map = new Map(migrateList(local).map(item => [String(item.id), item]));
        migrateList(incoming).forEach(item => {
            const old = map.get(String(item.id));
            if (!old) { map.set(String(item.id), item); return; }
            const latestMembership = (Date.parse(item.seriesMembership?.updatedAt) || 0) >= (Date.parse(old.seriesMembership?.updatedAt) || 0)
                ? item.seriesMembership ?? old.seriesMembership : old.seriesMembership;
            const membership = latestMembership ? { seriesMembership:latestMembership } : {};
            if (Date.parse(item.updatedAt) >= Date.parse(old.updatedAt)) {
                const merged = { ...old, ...item, ...membership, themeSongs: mergeThemeSongs(old.themeSongs, item.themeSongs) };
                for (const field of ["categorySource", "categoryManuallyEdited"]) {
                    if (!Object.prototype.hasOwnProperty.call(item, field)) delete merged[field];
                }
                map.set(String(item.id), merged);
            }
            else map.set(String(item.id), { ...old, ...membership, themeSongs: mergeThemeSongs(old.themeSongs, item.themeSongs) });
        });
        return [...map.values()];
    }

    function mangaRestoreEvidence(entry) {
        if (entry.mediaType !== "manga" || entry.deletedAt) return null;
        const token = entry.mangaRestoredFromDeletedAt;
        const at = Object.hasOwn(entry,"mangaRestoredAt") ? entry.mangaRestoredAt : entry.updatedAt;
        const deletedTime = savedBackupTime(token), restoredTime = savedBackupTime(at);
        return restoredTime > deletedTime ? { token, at, deletedTime, restoredTime } : null;
    }

    function mergeActiveMangaRestoreEvidence(current, incoming, metadata) {
        if (current.mediaType !== "manga" || incoming.mediaType !== "manga" || current.deletedAt || incoming.deletedAt) return metadata;
        const [evidence] = [mangaRestoreEvidence(current),mangaRestoreEvidence(incoming)].filter(Boolean)
            .sort((a,b) => b.deletedTime - a.deletedTime || b.restoredTime - a.restoredTime || String(a.token).localeCompare(String(b.token)));
        if (evidence) return { ...metadata, mangaRestoredFromDeletedAt:evidence.token, mangaRestoredAt:evidence.at };
        if (Object.hasOwn(metadata,"mangaRestoredFromDeletedAt") || Object.hasOwn(metadata,"mangaRestoredAt")) {
            return { ...metadata, mangaRestoredFromDeletedAt:null, mangaRestoredAt:null };
        }
        return metadata;
    }

    function chooseMangaDeletionState(current, incoming) {
        if (current.mediaType !== "manga" || incoming.mediaType !== "manga" || current.deletedAt === incoming.deletedAt) return null;
        if (!current.deletedAt && !incoming.deletedAt) return null;
        if (current.deletedAt && incoming.deletedAt) {
            const left = savedBackupTime(current.deletedAt), right = savedBackupTime(incoming.deletedAt);
            return right > left || !Number.isFinite(left) ? incoming : current;
        }
        const tombstone = current.deletedAt ? current : incoming;
        const active = current.deletedAt ? incoming : current;
        const deletionTime = savedBackupTime(tombstone.deletedAt);
        const evidence = mangaRestoreEvidence(active);
        return evidence && (evidence.deletedTime > deletionTime || evidence.token === tombstone.deletedAt)
            ? active : tombstone;
    }

    function sameMangaRestoreEpoch(current, incoming) {
        const currentEpoch = mangaRestoreEvidence(current), incomingEpoch = mangaRestoreEvidence(incoming);
        if (currentEpoch || incomingEpoch) return currentEpoch?.token === incomingEpoch?.token && currentEpoch?.at === incomingEpoch?.at;
        return ![current.mangaRestoredFromDeletedAt,current.mangaRestoredAt,incoming.mangaRestoredFromDeletedAt,incoming.mangaRestoredAt]
            .some(value => value != null && value !== "");
    }

    function sameMangaTitleSource(current, incoming) {
        const safe = entry => !entry.deletedAt && entry.category !== "_deleted" && !hasManualAnimeTitle(entry)
            && !entry.manuallyLinked && !entry.relationLocked;
        if (!safe(current) || !safe(incoming) || current.title !== incoming.title
            || current.sourceProvider !== incoming.sourceProvider || current.sourceId !== incoming.sourceId
            || current.sourceFormat !== incoming.sourceFormat) return false;
        const left = verifiedStoredMangaProvider(current), right = verifiedStoredMangaProvider(incoming);
        if (!left || !right || left.anilistId !== right.anilistId || left.wikidataId !== right.wikidataId) return false;
        return sameMangaRestoreEpoch(current,incoming);
    }

    function mergeMangaDisplayTitle(currentWork, incomingWork, current, incoming, winner, metadata) {
        if (current.mediaType !== "manga" || incoming.mediaType !== "manga") return metadata;
        const alternate = winner === current ? incoming : current;
        const alternateKind = mangaTitleLocalization(alternate)?.kind;
        const winnerKind = mangaTitleLocalization(winner)?.kind;
        const betterDisplay = alternateKind === "catalog" ? winnerKind !== "catalog" : alternateKind === "translation" && !winnerKind;
        const activeWork = work => !work.deletedAt && work.category !== "_deleted" && !hasManualAnimeTitle(work)
            && !work.manuallyLinked && !work.relationLocked;
        const source = betterDisplay && activeWork(currentWork) && activeWork(incomingWork) && sameMangaTitleSource(current,incoming)
            ? alternate : winner;
        const localization = source.mangaTitleLocalization;
        if (localization === metadata.mangaTitleLocalization) return metadata;
        const result = { ...metadata };
        if (localization) result.mangaTitleLocalization = localization;
        else delete result.mangaTitleLocalization;
        return result;
    }

    function sameMangaScheduleTarget(currentWork, incomingWork, current, incoming) {
        const active = item => !item.deletedAt && item.category !== "_deleted";
        const workId = backupId(currentWork.workId), mediaId = backupId(current.id);
        if (!workId || !mediaId || workId !== backupId(incomingWork.workId) || mediaId !== backupId(incoming.id)
            || ![currentWork,incomingWork,current,incoming].every(active) || !sameMangaRestoreEpoch(current,incoming)) return false;
        if (isSourceFreeMangaEntry(current) && isSourceFreeMangaEntry(incoming)) return true;
        if (current.sourceProvider !== incoming.sourceProvider || current.sourceId !== incoming.sourceId
            || current.sourceFormat !== incoming.sourceFormat) return false;
        const left = verifiedStoredMangaProvider(current), right = verifiedStoredMangaProvider(incoming);
        return Boolean(left && right && left.anilistId === right.anilistId && left.wikidataId === right.wikidataId);
    }

    function mergeMangaSchedule(currentWork, incomingWork, current, incoming, winner, metadata) {
        if (current.mediaType !== "manga" || incoming.mediaType !== "manga") return metadata;
        if (!current.mangaScheduleUpdatedAt && !incoming.mangaScheduleUpdatedAt) return metadata;
        const left = current.mangaScheduleUpdatedAt ? Date.parse(current.mangaScheduleUpdatedAt) : -Infinity;
        const right = incoming.mangaScheduleUpdatedAt ? Date.parse(incoming.mangaScheduleUpdatedAt) : -Infinity;
        const source = left !== right && sameMangaScheduleTarget(currentWork,incomingWork,current,incoming)
            ? left > right ? current : incoming : winner;
        const result = { ...metadata, ...mangaScheduleValues(source) };
        if (source.mangaScheduleUpdatedAt) result.mangaScheduleUpdatedAt = source.mangaScheduleUpdatedAt;
        else delete result.mangaScheduleUpdatedAt;
        return result;
    }

    const novelInitialReading = { currentVolume:0, rating:null, notes:"" };

    function sameCatalogNovel(left, right) {
        const source = verifiedNovelSource(left);
        return Boolean(source && right.id === left.id && left.id === novelMediaId(source.id) && verifiedNovelSource(right)?.id === source.id);
    }

    function sameCatalogNovelWork(left, right) {
        const a = arrayOf(left.mediaEntries).find(entry => novelWorkId(entry?.sourceId) === left.workId && entry?.mediaType === "novel");
        const b = arrayOf(right.mediaEntries).find(entry => entry.id === a?.id && entry.mediaType === "novel");
        return Boolean(a && b && sameCatalogNovel(a,b));
    }

    function assertNovelCopyIdentity(left, right) {
        if (/^novel:wikidata:Q[1-9]\d*$/u.test(left.id) && !sameCatalogNovel(left,right)) {
            throw Error("輕小說的來源識別碼與已有收藏衝突。");
        }
    }

    function earliestNovelTimestamp(left, right) {
        return savedBackupTime(right) < savedBackupTime(left) ? right : left;
    }

    function novelCatalogSnapshot(entry) {
        const recorded = entry.novelCatalogDefaults;
        const values = record => ({ totalVolumes:positiveMangaNumber(record.totalVolumes),
            author:typeof record.author === "string" ? record.author : "", publisher:typeof record.publisher === "string" ? record.publisher : "" });
        if (recorded?.id === entry.sourceId && Number.isFinite(savedBackupTime(recorded?.capturedAt))) {
            return { id:recorded.id,capturedAt:recorded.capturedAt,...values(recorded) };
        }
        // Pre-snapshot catalog copies can identify their defaults only before any edit.
        if (entry.createdAt === entry.updatedAt && Number.isFinite(savedBackupTime(entry.createdAt))) {
            return { id:entry.sourceId,capturedAt:entry.createdAt,...values(entry) };
        }
        return null;
    }

    function novelCatalogFieldEdited(entry,field,defaults = novelCatalogSnapshot(entry)) {
        const marked = entry.novelManualFields?.[field];
        return typeof marked === "boolean" ? marked : defaults ? entry[field] !== defaults[field] : Object.hasOwn(entry,field);
    }

    function mergeNovelCatalogFields(left,right,resolve) {
        const a = novelCatalogSnapshot(left), b = novelCatalogSnapshot(right);
        const newer = !b || (a && (savedBackupTime(a.capturedAt) > savedBackupTime(b.capturedAt)
            || (savedBackupTime(a.capturedAt) === savedBackupTime(b.capturedAt) && syncFingerprint(a) >= syncFingerprint(b)))) ? a : b;
        const fields = {}, manual = {};
        for (const field of novelCatalogFields) {
            const leftEdited = novelCatalogFieldEdited(left,field,a);
            const rightEdited = novelCatalogFieldEdited(right,field,b);
            const value = resolve(field,leftEdited,rightEdited,newer?.[field]);
            if (value !== syncMissing && value !== undefined) fields[field] = value;
            if (leftEdited || rightEdited) manual[field] = true;
            else if (newer && Object.hasOwn(fields,field) && value !== newer[field]) manual[field] = false;
        }
        return { ...fields, ...(newer ? { novelCatalogDefaults:newer } : {}),
            ...(Object.keys(manual).length ? { novelManualFields:manual } : {}) };
    }

    function withNovelTitle(record,title) {
        const result = { ...record };
        for (const field of novelTitleFields) delete result[field];
        return { ...result,...title };
    }

    function independentNovelTitle(left,right) {
        const leftManual = hasManualAnimeTitle(left), rightManual = hasManualAnimeTitle(right);
        const a = syncPick(left,novelTitleFields), b = syncPick(right,novelTitleFields);
        if (leftManual && rightManual && left.title !== right.title) return null;
        if (leftManual !== rightManual) return leftManual ? a : b;
        const leftTime = savedBackupTime(novelCatalogSnapshot(left)?.capturedAt ?? left.createdAt);
        const rightTime = savedBackupTime(novelCatalogSnapshot(right)?.capturedAt ?? right.createdAt);
        if (leftTime !== rightTime) return leftTime > rightTime ? a : b;
        return syncFingerprint(a) >= syncFingerprint(b) ? a : b;
    }

    function isStandaloneNovelTitleMirror(work) {
        const members = arrayOf(work.mediaEntries), entry = members[0];
        return members.length === 1 && entry.mediaType === "novel" && work.title === entry.title
            && work.workId === novelWorkId(entry.sourceId);
    }

    function novelEntryTombstone(entry, work) {
        if (novelDeleted(entry)) return entry;
        if (novelDeleted(work)) return { deletedAt:work.deletedAt,category:work.category };
        return null;
    }

    function mergeNovelCopies(currentWork, incomingWork, current, incoming, winner, metadata) {
        assertNovelCopyIdentity(current,incoming);
        const [left,right] = [novelEntryTombstone(current,currentWork),novelEntryTombstone(incoming,incomingWork)];
        const removal = left && right ? (savedBackupTime(right.deletedAt) > savedBackupTime(left.deletedAt) ? right : left) : left || right;
        const result = removal ? { ...metadata,deletedAt:removal.deletedAt ?? null,
            ...(removal.category === "_deleted" ? { category:"_deleted" } : {}) } : metadata;
        if (!sameCatalogNovel(current,incoming)) return result;
        const catalog = mergeNovelCatalogFields(current,incoming,(field,leftEdited,rightEdited,sourceDefault) => {
            if (leftEdited !== rightEdited) return leftEdited ? current[field] : incoming[field];
            return leftEdited || sourceDefault === undefined ? winner[field] : sourceDefault;
        });
        if (current.createdAt === incoming.createdAt) return protectNovelVolumeBounds({ ...result,...catalog },current,incoming);

        // Independently added editions have no shared ancestor in a two-way backup.
        // A catalog default cannot erase reading data from the other copy.
        const other = winner === current ? incoming : current;
        const replica = { ...result,...catalog };
        for (const [field,initial] of Object.entries(novelInitialReading)) {
            if (winner[field] === initial && other[field] != null) replica[field] = other[field];
        }
        if (!hasManualAnimeTitle(winner) && hasManualAnimeTitle(other)) {
            for (const field of novelTitleFields) {
                if (Object.hasOwn(other,field)) replica[field] = other[field];
            }
        }
        replica.createdAt = earliestNovelTimestamp(current.createdAt,incoming.createdAt);
        replica.addedAt = earliestNovelTimestamp(current.addedAt,incoming.addedAt);
        return protectNovelVolumeBounds(replica,current,incoming);
    }

    function mergeWorks(local, incoming) {
        const mediaKey = entry => JSON.stringify([entry.mediaType,String(entry.id)]);
        const map = new Map(arrayOf(local).map(work => { const normalized=normalizeWork(work); return [String(normalized.workId), normalized]; }));
        arrayOf(incoming).map(work => normalizeWork(work)).forEach(remote => {
            const current = map.get(String(remote.workId));
            if (!current) { map.set(String(remote.workId), remote); return; }
            const media = new Map(current.mediaEntries.map(entry => [mediaKey(entry), entry]));
            remote.mediaEntries.forEach(entry => {
                const sourceMatches = entry.mediaType === "anime" || entry.mediaType === "novel" ? []
                    : [...media.values()].filter(item => sameWorkMediaSource(entry, item)
                        && (entry.mediaType !== "manga" || (!entry.deletedAt && !item.deletedAt
                            && !entry.mangaRestoredFromDeletedAt && !item.mangaRestoredFromDeletedAt)));
                const old = media.get(mediaKey(entry)) || (sourceMatches.length === 1 ? sourceMatches[0] : null);
                if (!old) { media.set(mediaKey(entry), entry); return; }
                const lifecycle = chooseMangaDeletionState(old,entry);
                if (lifecycle) {
                    const other = lifecycle === old ? entry : old;
                    const selected = { ...other, ...lifecycle, id:old.id, deletedAt:lifecycle.deletedAt ?? null };
                    const metadata = mergeActiveMangaRestoreEvidence(lifecycle,lifecycle,selected);
                    const display = mergeMangaDisplayTitle(current,remote,old,entry,lifecycle,metadata);
                    media.set(mediaKey(old), mergeMangaSchedule(current,remote,old,entry,lifecycle,display));
                    return;
                }
                const incomingMetadata = (!old.relationLocked || entry.relationLocked) && Date.parse(entry.updatedAt) >= Date.parse(old.updatedAt);
                const winner = incomingMetadata ? entry : old;
                const selected = incomingMetadata ? { ...old, ...entry, id:old.id } : old;
                if (entry.mediaType === "novel") {
                    media.set(mediaKey(old),mergeNovelCopies(current,remote,old,entry,winner,selected));
                    return;
                }
                const metadata = mergeActiveMangaRestoreEvidence(old,entry,selected);
                const display = mergeMangaDisplayTitle(current,remote,old,entry,winner,metadata);
                const merged = mergeMangaSchedule(current,remote,old,entry,winner,display);
                if (merged !== old) media.set(mediaKey(old),merged);
            });
            const newer = Date.parse(remote.updatedAt) >= Date.parse(current.updatedAt) ? remote : current;
            const work = { ...current, ...newer, workId:current.workId, aliases:[...new Set([...current.aliases, ...remote.aliases])], mediaEntries:[...media.values()] };
            if (sameCatalogNovelWork(current,remote)) work.createdAt = earliestNovelTimestamp(current.createdAt,remote.createdAt);
            map.set(String(current.workId), normalizeWork(work));
        });
        const works = [...map.values()];
        const deletedIds = new Set(works.flatMap(work => work.mediaEntries.filter(entry => entry.mediaType === "manga" && entry.deletedAt)
            .map(entry => backupId(entry.id))).filter(Boolean));
        if (!deletedIds.size) return works;
        return works.map(work => ({ ...work, mediaEntries:work.mediaEntries.filter(entry => entry.mediaType !== "manga" || entry.deletedAt
            || !deletedIds.has(backupId(entry.id))) }));
    }

    function savedBackupTime(value) {
        if (typeof value === "number") return Number.isSafeInteger(value) ? new Date(value).getTime() : NaN;
        if (typeof value !== "string") return NaN;
        const date = value.match(/^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/u)?.[1];
        if (!date) return NaN;
        const midnight = new Date(date);
        return Number.isFinite(midnight.getTime()) && midnight.toISOString().slice(0, 10) === date ? Date.parse(value) : NaN;
    }

    function protectImportedTombstones(current, normalized) {
        const keys = (item, verifiedOnly = false) => {
            const local = backupId(item.id).trim();
            const providers = verifiedOnly ? [getConfirmedAnimeAniListId(item)].filter(Boolean) : getAnimeAniListClaims(item);
            return [...(local ? ["local:" + local] : []),
                ...providers.map(provider => "anilist:" + provider)];
        };
        const tombstones = new Map();
        for (const item of arrayOf(current)) {
            if (!item?.deletedAt && item?.category !== "_deleted") continue;
            const dates = [savedBackupTime(item.deletedAt), savedBackupTime(item.updatedAt)].filter(Number.isFinite);
            const cutoff = dates.length ? Math.max(...dates) : Infinity;
            for (const key of keys(item,true)) tombstones.set(key, Math.max(tombstones.get(key) ?? -Infinity, cutoff));
        }
        if (!tombstones.size) return normalized;
        const matches = item => keys(item).filter(key => tombstones.has(key));
        const isNewer = item => matches(item).every(key => savedBackupTime(item.updatedAt) > tombstones.get(key));
        const anime = normalized[STORAGE_KEY].filter(isNewer);
        const restoredAnime = anime.filter(item => !item.deletedAt && item.category !== "_deleted" && matches(item).length);
        const restoredKeys = new Set(restoredAnime.flatMap(matches));
        const restoredByLocalId = new Map(restoredAnime.map(item => [backupId(item.id).trim(), new Set(keys(item))]));
        // A work entry can preserve relationships, but cannot restore an anime on its own.
        const keepMedia = item => {
            if (["manga","novel"].includes(String(item.mediaType || "").toLowerCase())) return true;
            const claimedTombstones = matches(item);
            if (!claimedTombstones.every(key => restoredKeys.has(key))) return false;
            if (isNewer(item)) return true;
            const localId = backupId(item.id).trim();
            const restoredClaims = localId ? restoredByLocalId.get(localId) : undefined;
            return item.updatedAt == null && Boolean(restoredClaims) && keys(item).every(key => restoredClaims.has(key));
        };
        return {
            ...normalized, [STORAGE_KEY]:anime,
            works:normalized.works.map(work => ({ ...work, mediaEntries:arrayOf(work.mediaEntries).filter(keepMedia) })),
            mediaEntries:normalized.mediaEntries.filter(keepMedia)
        };
    }

    function protectRetainedAnimeOwners(currentAnime, currentWorks, incoming, incomingWorks) {
        // A reused local key does not transfer identity to another provider record.
        // A partial import keeps related data, so it must not silently reassign it.
        const animeEntries = works => arrayOf(works).flatMap(work =>
            arrayOf(work.mediaEntries).filter(entry => entry.mediaType === "anime"));
        const identities = new Map();
        const observe = (row,local) => {
            const key = backupId(row.id);
            if (!key || (!local && !identities.has(key))) return;
            const info = identities.get(key) || {providers:new Set(),ids:new Set(),invalid:false};
            identities.set(key,info);
            const sources = [row.source,row.dataSource].filter(hasAniListIdentityValue);
            for (const source of sources) info.providers.add(String(source).trim().toLowerCase());
            for (const id of getAnimeAniListClaims(row)) {
                info.providers.add("anilist");
                info.ids.add(id);
            }
            if (sources.length && !sources.some(isAniListSource) && hasAniListIdentityValue(row.sourceId)) {
                info.ids.add(String(row.sourceId));
            }
            info.invalid ||= hasLegacySeriesIdentityConflict(row);
            if (!local && (info.ids.size > 1 || info.providers.size > 1 || info.invalid)) {
                throw Error("部分備份有相同本機編號、不同來源的作品。為保護既有關聯與歷史，請核對作品身分。");
            }
        };
        for (const row of [...currentAnime,...animeEntries(currentWorks)]) observe(row,true);
        for (const row of [...incoming,...animeEntries(incomingWorks)]) observe(row,false);
    }

    function protectRetainedBookOwners(local, incoming) {
        // Media IDs are also used outside Work objects, for reading history and
        // bookshelf links. Never carry those references between unrelated books.
        const collect = (works, map, compare) => {
            for (const work of arrayOf(works)) for (const entry of arrayOf(work.mediaEntries)) {
                if (!["manga","novel"].includes(entry.mediaType) || !backupId(entry.id)) continue;
                const key = JSON.stringify([entry.mediaType,String(entry.id)]);
                if (compare && !map.has(key)) continue;
                const owner = map.get(key) || {anilist:new Set(),wikidata:new Set(),invalid:false,linked:false};
                map.set(key,owner);
                const claims = mangaProviderClaims(entry);
                for (const source of ["anilist","wikidata"]) for (const id of claims[source]) owner[source].add(id);
                owner.invalid ||= claims.conflict;
                owner.linked ||= !!(claims.anilist.size && claims.wikidata.size && verifiedStoredMangaProvider(entry));
                if (compare && (owner.invalid || owner.anilist.size > 1 || owner.wikidata.size > 1 ||
                        (!owner.linked && owner.anilist.size && owner.wikidata.size))) {
                    throw Error("漫畫或輕小說的來源識別碼與已有收藏衝突，請核對作品身分。");
                }
            }
        };
        const owners = new Map();
        collect(local,owners,false);
        collect(incoming,owners,true);
    }

    function importBackup(current, backup, mode = "merge") {
        const { normalized:supplied, projectedWorks } = inspectAnimeBackup(backup);
        const replaces = field => mode === "replace" && hasBackupField(supplied,field);
        const source = { ...supplied, works:projectedWorks, mediaEntries:arrayOf(supplied.mediaEntries) };
        const incomingRecovery = recoverLegacyAnimeIdentities(source[STORAGE_KEY], source, source.exportedAt || new Date().toISOString());
        const currentRecovery = recoverLegacyAnimeIdentities(current.animeList, current, new Date().toISOString());
        // Recovery can supply corroborated identity, but does not synthesize an updatedAt.
        const identified = { ...source, [STORAGE_KEY]:incomingRecovery.list };
        const normalized = mode === "replace" ? identified : protectImportedTombstones(currentRecovery.list,identified);
        const incoming = migrateList(normalized[STORAGE_KEY]);
        const currentAnime = migrateList(currentRecovery.list);
        const owners = new Map(arrayOf(current.works).map(work => [String(work.workId),work]));
        const incomingWorks = normalized.works.map(work => {
            const owner = !hasBackupField(supplied,"works") && owners.get(String(work.workId));
            // A synthesized flat owner has no independent title or manual metadata.
            return normalizeWork(owner ? {...owner,mediaEntries:work.mediaEntries} : work);
        });
        if (!replaces("works") || !replaces("watchHistory")) {
            protectRetainedAnimeOwners(currentAnime,current.works,incoming,incomingWorks);
        }
        if (!replaces("works") || !replaces(MANGA_HISTORY_KEY)) {
            protectRetainedBookOwners(current.works,incomingWorks);
        }
        const represented = new Set(incomingWorks.flatMap(work => work.mediaEntries
            .filter(entry => entry.mediaType === "anime").map(entry => String(entry.id))));
        const unrepresented = new Set(incoming.map(item => String(item.id)).filter(id => !represented.has(id)));
        const incomingIds = new Set(incoming.map(item => String(item.id)));
        const recoveredCount = incomingRecovery.recovered.filter(item => incomingIds.has(String(item.localId))).length;
        // Replacing a legacy anime list must not discard the user's books. Retain
        // their owners, dropping only stale anime projections absent from that list.
        let retainedWorks = current.works;
        if (mode === "replace" && !replaces("works")) {
            retainedWorks = arrayOf(current.works).flatMap(work => {
                const entries = arrayOf(work.mediaEntries);
                const kept = entries.filter(entry => entry.mediaType !== "anime" || incomingIds.has(String(entry.id)));
                return kept.length || !entries.length ? [{ ...work, mediaEntries:kept }] : [];
            });
        }
        if (!hasBackupField(supplied,"works")) {
            const claimed = new Set([...arrayOf(retainedWorks),...incomingWorks].map(work => String(work.workId)));
            const mapped = new Set([...arrayOf(retainedWorks),...incomingWorks].flatMap(work => arrayOf(work.mediaEntries)
                .filter(entry=>entry.mediaType === "anime").map(entry=>String(entry.id))));
            for (const item of incoming) {
                if (!item.workId || mapped.has(String(item.id))) continue;
                if (claimed.has(String(item.workId))) throw Error("部分備份的作品身分與既有作品編號衝突。");
                claimed.add(String(item.workId));
            }
        }
        const objectSection = field => replaces(field) ? normalized[field] : { ...current[field], ...normalized[field] };
        const result = {
            animeList: mode === "replace" ? incoming : mergeById(currentAnime, incoming),
            works:replaces("works") ? incomingWorks : mergeWorks(retainedWorks, incomingWorks),
            mangaReadHistory:replaces(MANGA_HISTORY_KEY) ? normalized[MANGA_HISTORY_KEY] : mergeImportedHistory(current.mangaReadHistory, normalized[MANGA_HISTORY_KEY]),
            eventOverrides:objectSection("eventOverrides"),
            eventAnimeOverrides:objectSection("eventAnimeOverrides"),
            settings:objectSection("settings"),
            watchHistory:replaces("watchHistory") ? normalized.watchHistory : mergeImportedHistory(current.watchHistory, normalized.watchHistory),
            reminders:objectSection("reminders"),
            preferences:objectSection("preferences"),
            importedAnimeCount: incoming.length,
            skippedTombstoneImportCount: identified[STORAGE_KEY].length - normalized[STORAGE_KEY].length,
            importedWorkCount:incomingWorks.length + unrepresented.size,
            backupFormat: normalized.backupFormat,
            legacyIdentityRecoveryCount:recoveredCount + (mode === "replace" ? 0 : currentRecovery.recoveredCount),
            legacyIdentityRecovery:{ incoming:{ ...incomingRecovery.report, recoveredCount }, current:currentRecovery.report }
        };
        const reconciled = reconcileExistingAnimeDuplicates(result.animeList, result, { preserveAmbiguous:true });
        // Generate missing Work containers only after combining persisted ownership.
        const works = migrateWorks(reconciled.list, reconciled.state.works);
        return { ...result, ...reconciled.state, animeList:reconciled.list, works, duplicateMergeCount:reconciled.mergedCount };
    }

    function matchesAnimeFilters(item, filters, hasEvent) {
        if (filters.status?.length && !filters.status.includes(item.category)) return false;
        if (filters.platform?.length && !filters.platform.some(x => normalizeText(item.platform).includes(normalizeText(x)))) return false;
        if (filters.tags?.length && !filters.tags.every(tag => item.tags.includes(tag))) return false;
        if (filters.year && String(item.year) !== String(filters.year)) return false;
        if (filters.season && item.season !== filters.season) return false;
        if (filters.hasEvents === true && !hasEvent(item)) return false;
        if (filters.hasNextSeason === true && !item.nextSeasonDate) return false;
        if (filters.unfinished === true && numberOr(item.currentEpisode) >= numberOr(item.totalEpisodes, Infinity)) return false;
        if (filters.stale === true && Date.now() - Date.parse(item.lastWatchedAt || item.createdAt) < 30 * 86400000) return false;
        if (filters.reminder === true && !item.reminderEnabled) return false;
        if (filters.rated === true && item.rating == null) return false;
        return true;
    }

    function searchFilterSort(list, query = "", filters = {}, sort = "watching-first", hasEvent = () => false) {
        const needle = normalizeText(query);
        const values = migrateList(list).filter(item => {
            if (item.deletedAt || item.category === "_deleted") return false;
            const series = getVerifiedAnimeSeriesMetadata(item);
            const haystack = normalizeText([item.title, ...item.aliases, series?.title, series?.groupTitle,
                ...arrayOf(series?.aliases), item.platform, ...item.tags, item.notes].join(" "));
            if (needle && !haystack.includes(needle)) return false;
            return matchesAnimeFilters(item, filters, hasEvent);
        });
        const progress = item => numberOr(item.totalEpisodes) > 0 ? numberOr(item.currentEpisode) / numberOr(item.totalEpisodes) : 0;
        values.sort((a, b) => {
            if (sort === "watching-first") return Number(b.category === "watching") - Number(a.category === "watching") || Date.parse(b.lastWatchedAt || 0) - Date.parse(a.lastWatchedAt || 0);
            if (sort === "recent-watched") return Date.parse(b.lastWatchedAt || 0) - Date.parse(a.lastWatchedAt || 0);
            if (sort === "name") return a.title.localeCompare(b.title, "zh-Hant", { numeric: true });
            if (sort === "progress-desc") return progress(b) - progress(a);
            if (sort === "progress-asc") return progress(a) - progress(b);
            if (sort === "recent-added") return Date.parse(b.addedAt) - Date.parse(a.addedAt);
            return 0;
        });
        return values;
    }

    function applyBatch(list, ids, action, value, now = new Date().toISOString()) {
        const selected = new Set(arrayOf(ids).map(String));
        return migrateList(list).map(item => {
            if (!selected.has(String(item.id))) return item;
            const next = { ...item, updatedAt: iso(now) };
            if (action === "status") {
                next.category = next.status = value;
                next.categorySource = "manual";
                next.categoryManuallyEdited = true;
            }
            if (action === "platform") next.platform = next.customPlatform = value;
            if (action === "add-tag") next.tags = [...new Set([...next.tags, value].filter(Boolean))];
            if (action === "remove-tag") next.tags = next.tags.filter(tag => tag !== value);
            if (action === "reminder") next.reminderEnabled = Boolean(value);
            if (action === "complete") {
                next.category = "completed";
                next.categorySource = "manual";
                next.categoryManuallyEdited = true;
                next.currentEpisode = next.watched = numberOr(next.totalEpisodes, next.currentEpisode);
            }
            if (action === "delete") next.deletedAt = iso(now);
            return next;
        });
    }

    function watchStats(history, list, now = new Date()) {
        const records = arrayOf(history).filter(record => numberOr(record.delta) > 0);
        const dayKey = date => new Date(date).toISOString().slice(0, 10);
        const today = dayKey(now);
        const month = today.slice(0, 7);
        const weekStart = new Date(now); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
        const sum = subset => subset.reduce((total, record) => total + numberOr(record.delta), 0);
        const activeDays = [...new Set(records.map(record => dayKey(record.at)))].sort().reverse();
        let streak = 0, cursor = new Date(now); cursor.setHours(0, 0, 0, 0);
        while (activeDays.includes(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
        const trend = days => Array.from({ length: days }, (_, index) => { const date = new Date(now); date.setDate(date.getDate() - (days - 1 - index)); const key = dayKey(date); return { date: key, count: sum(records.filter(record => dayKey(record.at) === key)) }; });
        const active = migrateList(list).filter(item => !item.deletedAt);
        const ratings = active.map(item => Number(item.rating)).filter(Number.isFinite);
        const frequency = values => Object.entries(values.reduce((acc, value) => (value && (acc[value] = (acc[value] || 0) + 1), acc), {})).sort((a, b) => b[1] - a[1])[0]?.[0] || "—";
        return { today: sum(records.filter(r => dayKey(r.at) === today)), week: sum(records.filter(r => new Date(r.at) >= weekStart)), month: sum(records.filter(r => dayKey(r.at).startsWith(month))), total: sum(records), completed: active.filter(x => x.category === "completed").length, watching: active.filter(x => x.category === "watching").length, currentlyWatching:arrayOf(list).filter(isAnimeCurrentlyWatching).length, averageRating: ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "—", streak, topPlatform: frequency(active.map(x => x.platform)), topTag: frequency(active.flatMap(x => x.tags)), trend7: trend(7), trend30: trend(30) };
    }

    function resetWatchStatistics(storage, at = new Date().toISOString()) {
        let history = [];
        try { const parsed = JSON.parse(storage.getItem(HISTORY_KEY) || "[]"); history = Array.isArray(parsed) ? parsed : []; } catch { history = []; }
        const restorePoint = { createdAt: iso(at), history };
        storage.setItem(WATCH_RESET_UNDO_KEY, JSON.stringify(restorePoint));
        storage.setItem(HISTORY_KEY, "[]");
        return { reset: true, clearedCount: history.length, history: [], restorePoint };
    }

    function restoreWatchStatistics(storage) {
        let restorePoint = null;
        try { restorePoint = JSON.parse(storage.getItem(WATCH_RESET_UNDO_KEY) || "null"); } catch { restorePoint = null; }
        if (!restorePoint || !Array.isArray(restorePoint.history)) return { restored: false, history: [] };
        storage.setItem(HISTORY_KEY, JSON.stringify(restorePoint.history));
        storage.removeItem?.(WATCH_RESET_UNDO_KEY);
        return { restored: true, history: restorePoint.history, restoredCount: restorePoint.history.length };
    }

    function calendarItems(anime, events) {
        const items = [];
        migrateList(anime).forEach(item => {
            if (item.deletedAt) return;
            [[item.nextEpisodeAt, "episode", "下一集"], [item.releaseDate, "movie", "上映"], [item.nextSeasonDate, "season", "新一季"]]
                .forEach(([scheduled, type, label]) => {
                    const date = localCalendarDate(scheduled);
                    if (date) items.push({ date, type, label, title: item.title, animeId: item.id });
                });
        });
        arrayOf(events).forEach(event => {
            if (event.eventStartDate) items.push({ date: event.eventStartDate, type: "event-start", label: "活動開始", title: event.title, eventId: event.id });
            if (event.eventEndDate) items.push({ date: event.eventEndDate, type: "event-end", label: "活動結束", title: event.title, eventId: event.id });
        });
        return items.sort((a, b) => a.date.localeCompare(b.date));
    }

    function normalizeEventTitle(value) { return normalizeText(String(value || "").replace(/20\d{2}/g, "")); }
    function canonicalEventUrl(value) {
        let url;
        try { url = new URL(value); } catch { return ""; }
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
        for (const name of [...url.searchParams.keys()]) {
            if (/^(?:utm_.+|dclid|fbclid|gclid|mc_cid|mc_eid|msclkid)$/i.test(name)) url.searchParams.delete(name);
        }
        url.searchParams.sort();
        url.hash = "";
        return url.href;
    }

    function duplicateEventKey(event) {
        const title = normalizeEventTitle(event.title);
        const date = event.eventStartDate || "";
        const end = event.eventEndDate || "";
        const place = normalizeText(event.address || event.venue || event.venueName || "");
        const urls = eventArticleUrls(event);
        const regions = arrayOf(event.locations).map(normalizeText).filter(Boolean);
        return { title, date, end, place, urls, regions, type:event.type || "" };
    }
    function eventArticleUrls(event) {
        return [event.url, ...arrayOf(event.alternateSourceUrls)].map(canonicalEventUrl).filter(Boolean);
    }
    function differentEventUrlsAtSameEndpoint(a, b) {
        return a && b && a !== b && a.split("?")[0] === b.split("?")[0];
    }
    function areDuplicateEvents(a, b) {
        const A = duplicateEventKey(a), B = duplicateEventKey(b);
        // Query parameters can identify different articles on the same endpoint.
        if (A.urls.some(url => B.urls.some(other => differentEventUrlsAtSameEndpoint(url, other)))) return false;
        if (A.urls.some(url => B.urls.includes(url))) return true;
        if (!A.date || A.date !== B.date || (A.end && B.end && A.end !== B.end)
            || (A.type && B.type && A.type !== B.type) || (A.place && B.place && A.place !== B.place)) return false;
        return Boolean(A.title && A.title === B.title && (
            (A.place && A.place === B.place) || A.regions.some(region => B.regions.includes(region))
        ));
    }
    function mergeDuplicateEvents(events, locallyEditedIds = new Set()) {
        const groups = [];
        arrayOf(events).forEach(event => {
            const edited = locallyEditedIds.has(String(event.id)) ? event : null;
            const urls = eventArticleUrls(event);
            const group = groups.find(candidate => (!edited || !candidate.edited || String(edited.id) === String(candidate.edited.id))
                && areDuplicateEvents(candidate.primary, event)
                && !candidate.urls.some(existing => urls.some(url => differentEventUrlsAtSameEndpoint(existing, url))));
            if (group) {
                group.sources.push(event);
                group.urls.push(...urls);
                group.edited ??= edited;
            } else groups.push({ primary:event, edited, sources:[event], urls });
        });
        return groups.map(group => ({ ...(group.edited || group.primary), duplicateSources: group.sources.map(x => ({ title: x.title, url: x.url, source: x.source })).filter((x, i, all) => all.findIndex(y => y.url === x.url) === i), duplicateCount: group.sources.length }));
    }

    const isActivityRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

    function activityRecordIds(event) {
        const aliases = Array.isArray(event?.eventAliasIds) ? event.eventAliasIds.slice().sort() : [];
        return [...new Set([event?.id, ...aliases].map(id => String(id ?? ""))
            .filter(id => /^[a-z0-9_.:-]{1,160}$/i.test(id) && !["__proto__","constructor","prototype"].includes(id)))];
    }

    function activitySourceLinks(event) {
        const links = new Map();
        const add = (address, label, title) => {
            const url = canonicalEventUrl(address);
            if (!url) return;
            if (!links.has(url) || (label && !links.get(url).label)) links.set(url,{ url, label:typeof label === "string" ? label : "", title:typeof title === "string" ? title : "" });
        };
        for (const source of [...arrayOf(event?.eventSources), event].filter(isActivityRecord)) {
            add(source.url,source.publisherVerification?.publisher || source.articleProvider?.name || source.source,source.title);
            add(source.publisherVerification?.url,source.publisherVerification?.publisher,source.title);
            add(source.discoveryUrl,source.discoverySource,source.title);
            for (const url of arrayOf(source.alternateSourceUrls)) add(url,"","");
        }
        return [...links.values()];
    }

    function activitySourceIdentityProof(stored, incoming) {
        const members = event => Array.isArray(event?.eventSources) && event.eventSources.length ? event.eventSources.filter(isActivityRecord) : [event];
        const urls = source => [source.url,source.discoveryUrl,...arrayOf(source.alternateSourceUrls)].map(canonicalEventUrl).filter(Boolean);
        return members(stored).some(original => members(incoming).some(source => {
            if (!original?.id || String(original.id) !== String(source?.id)) return false;
            const oldUrl = canonicalEventUrl(original.url), newUrl = canonicalEventUrl(source.url);
            if (oldUrl && oldUrl === newUrl) return true;
            if (differentEventUrlsAtSameEndpoint(oldUrl,newUrl)) return false;
            const recorded = urls(original);
            return urls(source).some(url => recorded.includes(url));
        }));
    }

    function activitySourceScopeConflict(left, right) {
        const comparable = (a,b) => a.length > 0 && b.length > 0 && !a.some(value => b.includes(value));
        const normalize = value => normalizeText(value).replace(/臺/g,"台");
        const leftName = typeof left.eventName === "string" ? normalize(left.eventName) : "";
        const rightName = typeof right.eventName === "string" ? normalize(right.eventName) : "";
        if (leftName && rightName && leftName !== rightName) return true;
        const namedScopes = event => {
            const heading = String(event.title || "").normalize("NFKC")
                .split(/\b20\d{2}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}\s*(?:[./-]\s*\d{1,2}|月\s*\d{1,2})|即日起|限時開張|盛大登場|正式登場|即將登場|免費入場|限定特典|限定周邊|(?:在|於)(?:台北|臺北|新北|台中|臺中|台南|臺南|高雄)|[！!｜|，,。；;]/u)[0];
            return [typeof event.eventName === "string" ? event.eventName : "", ...[...heading.matchAll(/[「『]([^」』]{4,80})[」』]/gu)].map(match=>match[1])]
                .map(normalize).filter(name => name.length >= 4 && !/^(?:台灣|台北|新北|桃園|新竹|台中|台南|高雄)?(?:動漫|動畫|遊戲|漫畫)?(?:活動|主題|快閃|展覽|特展|嘉年華|快閃店|活動資訊|快閃活動|精彩回顧)$/u.test(name));
        };
        if (comparable(namedScopes(left),namedScopes(right))) return true;
        const cityNames = ["台北","新北","基隆","桃園","新竹","苗栗","台中","彰化","南投","雲林","嘉義","台南","高雄","屏東","宜蘭","花蓮","台東","澎湖","金門","連江"];
        const scopedCity = event => {
            const cities = [...new Set(arrayOf(event.locations).map(value => normalize(value).replace(/[市縣]$/u,""))
                .filter(value => cityNames.includes(value)))];
            const address = normalize(event.address);
            const addressCity = cityNames.find(city => address.startsWith(`${city}市`) || address.startsWith(`${city}縣`));
            if (cities.length > 1 || (cities.length && addressCity && cities[0] !== addressCity)) return "";
            return cities[0] || addressCity || "";
        };
        const leftCity = scopedCity(left), rightCity = scopedCity(right);
        if (leftCity && rightCity && leftCity !== rightCity) return true;
        const sessions = event => {
            const printed = String(event.title || "").normalize("NFKC");
            const times = [...printed.matchAll(/\b(?:[01]?\d|2[0-3])[:：][0-5]\d\b/gu)].map(match=>match[0]);
            const labels = [...printed.matchAll(/上午|下午|午場|晚場|早場|夜場|晨場|白天場|假日場|平日場|首場|加場|追加場|第\s*[一二三四五六七八九十\d]+\s*場/gu)].map(match=>match[0]);
            const values = [event.sessionId,event.session,event.eventStartTime,event.startTime,event.sessionStartTime,event.eventStartAt,
                ...arrayOf(event.sessionTimes),...times,...labels].map(value => {
                const clock = /^(\d{1,2})[:：](\d{2})$/.exec(String(value ?? "").trim());
                return clock ? clock[1].padStart(2,"0") + clock[2] : normalize(value);
            }).filter(Boolean);
            return [values.filter(value => /^\d{4,}$/u.test(value)),values.filter(value => !/^\d{4,}$/u.test(value))];
        };
        const firstSessions = sessions(left), secondSessions = sessions(right);
        if (firstSessions.some((values,index) => comparable(values,secondSessions[index]))) return true;
        if (left.dateEvidence?.kind !== "verified" || right.dateEvidence?.kind !== "verified") return false;
        const cities = event => arrayOf(event.locations).map(value => normalize(value).replace(/[市縣]$/u, ""))
            .filter(value => value && !/^(?:全台|台灣|北中南|北部|中部|南部|東部)$/u.test(value));
        if (comparable(cities(left),cities(right))) return true;
        const aAddress = normalize(left.address), bAddress = normalize(right.address);
        if (aAddress && bAddress && aAddress !== bAddress) return true;
        const venues = event => {
            const text = String(event.venue || event.venueName || "").normalize("NFKC").replace(/臺/g,"台");
            const room = [...text.matchAll(/[東西南北]?[0-9一二三四五六七八九十]+[A-Z]?\s*(?:館|樓|展廳|展間)/giu)].map(match => normalize(match[0]));
            const name = /華山/u.test(text) ? "華山1914" : /松菸|松山文創園區/u.test(text) ? "松山文創園區"
                : /夢時代/u.test(text) ? "高雄夢時代" : /三創/u.test(text) ? "三創生活園區" : normalize(text);
            return [name,room.filter(value => value.endsWith("樓")),room.filter(value => !value.endsWith("樓"))];
        };
        const [firstVenue,firstFloor,firstRoom] = venues(left), [secondVenue,secondFloor,secondRoom] = venues(right);
        if (comparable(firstFloor,secondFloor) || comparable(firstRoom,secondRoom)
            || (firstVenue && secondVenue && firstVenue !== secondVenue && !(aAddress && aAddress === bAddress))) return true;
        if (left.dateEvidence.role === "closing" || right.dateEvidence.role === "closing") return false;
        return ["eventStartDate","eventEndDate"].some(field => left[field] && right[field] && left[field] !== right[field]);
    }

    function mergeActivityRows(rows) {
        const result = [];
        const sources = item => arrayOf(item.eventSources).length ? item.eventSources : [item];
        const sorted = arrayOf(rows).filter(isActivityRecord).slice()
            .sort((a,b) => Number(activityRecordIds(b).length > 1) - Number(activityRecordIds(a).length > 1));
        for (const row of sorted) {
            const ids = activityRecordIds(row);
            const urls = eventArticleUrls(row);
            const matches = result.flatMap((other,index) => {
                const aliases = activityRecordIds(other);
                if (ids.some(id => aliases.includes(id))) return [{ index, alias:true }];
                const originals = eventArticleUrls(other);
                if (!urls.some(url => originals.includes(url)) || urls.some(url => originals.some(original => differentEventUrlsAtSameEndpoint(url, original)))) return [];
                if (sources(other).some(first => sources(row).some(second => activitySourceScopeConflict(first,second)))) return [];
                return [{ index, alias:false }];
            });
            const aliases = matches.filter(match => match.alias);
            const match = aliases.length === 1 ? aliases[0] : matches.length === 1 ? matches[0] : null;
            if (!match) { result.push(row); continue; }
            const previous = result[match.index];
            const previousIds = activityRecordIds(previous);
            const canonical = ids.length > previousIds.length ? row : previous;
            const evidenceQuality = item => (item.dateEvidence?.kind === "verified" ? 4 : 0)
                + Number(Boolean(item.eventStartDate)) + Number(Boolean(item.eventEndDate));
            const evidenceDifference = evidenceQuality(row) - evidenceQuality(previous);
            const seenAt = item => Date.parse(item.lastSeenAt || item.publishedAt) || 0;
            const sameSourceCorrection = (row.id && row.id === previous.id || activitySourceIdentityProof(previous,row))
                && seenAt(row) >= seenAt(previous) && evidenceDifference >= 0;
            const preferred = sameSourceCorrection || evidenceDifference > 0 ? row : evidenceDifference < 0 ? previous : canonical;
            const mergedSources = new Map([...sources(previous), ...sources(row)].filter(isActivityRecord)
                .map(source => [`${source.id || ""}|${canonicalEventUrl(source.url)}`,source]));
            const allUrls = [...activitySourceLinks(previous), ...activitySourceLinks(row)].map(link => link.url);
            result[match.index] = { ...preferred, id:canonical.id,
                eventAliasIds:[...new Set([...previousIds,...ids])], eventSources:[...mergedSources.values()],
                alternateSourceUrls:[...new Set(allUrls)].filter(url => url !== canonicalEventUrl(preferred.url)),
                workTitles:[...new Set([...arrayOf(previous.workTitles),...arrayOf(row.workTitles)])],
                matchedAliases:[...new Set([...arrayOf(previous.matchedAliases),...arrayOf(row.matchedAliases)])] };
        }
        return result;
    }

    function activityPreference(event, preferences = {}) {
        const data = activityRecordIds(event).map(id => Object.hasOwn(preferences,id) ? preferences[id] : null).filter(isActivityRecord);
        const states = ["visited","going","want"];
        const latest = (field, valid) => data.filter(row => valid(row[field]) && Number.isFinite(Date.parse(row.activityChangedAt?.[field])))
            .sort((a,b) => Date.parse(b.activityChangedAt[field]) - Date.parse(a.activityChangedAt[field]))[0]?.[field];
        return {
            state:latest("state", value => states.includes(value)) ?? states.find(state => data.some(row => row.state === state)) ?? "",
            dismissed:latest("dismissed", value => typeof value === "boolean") ?? data.some(row => row.dismissed === true)
        };
    }

    function activityDisplayOverride(event, overrides = {}) {
        return Object.assign({}, ...activityRecordIds(event).reverse().filter(id => Object.hasOwn(overrides,id) && isActivityRecord(overrides[id])).map(id => overrides[id]));
    }

    function eventMatchAliases(anime) {
        const aliases = [];
        const add = (value, kind) => {
            const raw = String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
            const normalized = normalizeText(raw);
            if (normalized.length < 4 || aliases.some(item => item.normalized === normalized)) return;
            aliases.push({ raw, normalized, kind });
        };
        add(anime?.title, "title");
        const titleWithoutQualifier = String(anime?.title || "")
            .replace(/[（(][^）)]{1,80}[）)]/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        if (titleWithoutQualifier !== String(anime?.title || "").trim()) add(titleWithoutQualifier, "title-base");
        arrayOf(anime?.aliases).forEach(alias => add(alias, "alias"));
        return aliases;
    }

    function isOfficialEventSourceTitle(event) {
        return event?.sourceTitleOfficial === true ||
            event?.officialSource === true ||
            event?.publisherSource === true ||
            event?.isOfficial === true ||
            /^(?:official|official-announcement|publisher|官方|官方公告|出版社)$/i.test(String(event?.sourceType || event?.sourceKind || "").trim());
    }

    function matchEventToAnime(event, anime, override = {}) {
        const eventTitle = String(event?.title || "");
        const animeTitle = String(anime?.title || "");
        const animeId = String(anime?.id ?? "");
        const workId = String(anime?.workId ?? "");
        const includeIds = new Set([...arrayOf(override?.includeAnimeIds), ...arrayOf(override?.includeMediaIds)].map(String));
        const excludeIds = new Set([...arrayOf(override?.excludeAnimeIds), ...arrayOf(override?.excludeMediaIds)].map(String));
        const includeWorkIds = new Set(arrayOf(override?.includeWorkIds).map(String));
        const excludeWorkIds = new Set(arrayOf(override?.excludeWorkIds).map(String));
        const reasons = [];
        const result = (matched, score, confidence) => ({
            eventTitle,
            animeTitle,
            mediaType:String(anime?.mediaType || "anime"),
            workId,
            matched,
            score,
            confidence,
            reasons
        });

        if (!event || !anime || !animeTitle) {
            reasons.push("missing-event-or-anime");
            return result(false, 0, "none");
        }
        if ((animeId && excludeIds.has(animeId)) || (workId && excludeWorkIds.has(workId))) {
            reasons.push("manual-exclude");
            return result(false, 0, "none");
        }
        if ((animeId && includeIds.has(animeId)) || (workId && includeWorkIds.has(workId))) {
            reasons.push("manual-include");
            return result(true, 100, "high");
        }

        const legacyIds = [event?.matchedAnimeIds, event?.relatedAnimeIds, event?.animeIds]
            .flatMap(arrayOf)
            .map(String);
        if (animeId && legacyIds.includes(animeId)) reasons.push("ignored-legacy-auto-relation");

        const aliases = eventMatchAliases(anime);
        const titleNormalized = normalizeText(eventTitle);
        const sourceTitleNormalized = normalizeText(event?.sourceTitle);
        const titleMatch = aliases.find(alias => titleNormalized.includes(alias.normalized));
        if (titleMatch) {
            reasons.push(`event-title-contains-${titleMatch.kind}`);
            return result(true, titleMatch.kind === "title" ? 100 : titleMatch.kind === "alias" ? 95 : 92, "high");
        }

        if (sourceTitleNormalized && isOfficialEventSourceTitle(event)) {
            const sourceMatch = aliases.find(alias => sourceTitleNormalized.includes(alias.normalized));
            if (sourceMatch) {
                reasons.push(`official-source-title-contains-${sourceMatch.kind}`);
                return result(true, sourceMatch.kind === "title" ? 95 : 90, "high");
            }
        } else if (sourceTitleNormalized) {
            reasons.push("ignored-non-official-source-title");
        }

        const secondaryText = normalizeText([event?.summary, event?.description, event?.snippet, event?.searchCorpus].filter(Boolean).join(" "));
        if (aliases.some(alias => secondaryText.includes(alias.normalized))) reasons.push("ignored-secondary-text-only-match");
        reasons.push("no-reliable-title-match");
        return result(false, 0, "none");
    }

    function filterEventsForAnime(events, anime, overrides = {}) {
        return arrayOf(events).filter(event => {
            const match = matchEventToAnime(event, anime, overrides?.[event?.id] || {});
            return match.matched === true && match.confidence === "high" && match.score >= 80;
        });
    }

    function mergeCloudPayload(local, cloud, choice = "merge") {
        const reconcilePayload = payload => {
            const recovery = recoverLegacyAnimeIdentities(payload?.animeList, payload || {}, new Date().toISOString());
            const recoveredPayload = { ...(payload || {}), animeList:recovery.list };
            const reconciled = reconcileExistingAnimeDuplicates(recovery.list, recoveredPayload, { preserveAmbiguous:true });
            return { ...recoveredPayload, ...reconciled.state, animeList:reconciled.list, duplicateMergeCount:reconciled.mergedCount, legacyIdentityRecoveryCount:Number(payload?.legacyIdentityRecoveryCount || 0) + recovery.recoveredCount, legacyIdentityRecovery:recovery.report };
        };
        if (choice === "local") return reconcilePayload(local);
        if (choice === "cloud") return reconcilePayload(cloud);
        const recoveredLocal = recoverLegacyAnimeIdentities(local?.animeList, local || {}, new Date().toISOString());
        const recoveredCloud = recoverLegacyAnimeIdentities(cloud?.animeList, cloud || {}, new Date().toISOString());
        const localPayload = { ...(local || {}), animeList:recoveredLocal.list };
        const cloudPayload = { ...(cloud || {}), animeList:recoveredCloud.list };
        const historyMap = new Map([...arrayOf(localPayload.mangaReadHistory), ...arrayOf(cloudPayload.mangaReadHistory)].map(record => [String(record.id || `${record.workId}|${record.mediaId}|${record.timestamp}|${record.deltaChapters}|${record.deltaVolumes}`), record]));
        return reconcilePayload({ ...localPayload, ...cloudPayload, animeList: mergeById(localPayload.animeList, cloudPayload.animeList), works:mergeWorks(migrateWorks(localPayload.animeList, localPayload.works || []), migrateWorks(cloudPayload.animeList, cloudPayload.works || [])), mangaReadHistory:[...historyMap.values()], eventOverrides: { ...(localPayload.eventOverrides || {}), ...(cloudPayload.eventOverrides || {}) }, eventAnimeOverrides:{ ...(localPayload.eventAnimeOverrides || {}), ...(cloudPayload.eventAnimeOverrides || {}) }, settings: { ...(localPayload.settings || {}), ...(cloudPayload.settings || {}) }, watchHistory: [...arrayOf(localPayload.watchHistory), ...arrayOf(cloudPayload.watchHistory)], legacyIdentityRecoveryCount:recoveredLocal.recoveredCount + recoveredCloud.recoveredCount });
    }
    const syncMissing = Symbol("missing sync value");
    const syncFields = {
        category:["category","status","categorySource","categoryManuallyEdited"],
        lifecycle:["deletedAt","deletedFromCategory","animeRestoredFromDeletedAt","animeRestoredAt",
            "mangaRestoredFromDeletedAt","mangaRestoredAt"]
    };
    const syncAnimeFields = {
        progress:["currentEpisode","watched","totalEpisodes","episodes","lastWatchedAt","progress","trackingLifecycleResetAt"],
        review:["reviewWatched","reviewSessionActive","reviewStartedAt","reviewCompletedAt"],
        title:["title","displayTitle","canonicalTitle","aliases","titleSource","titleManuallyEdited","manualTitle"],
        identity:[...anilistIdentityFields,"anilistTitles","identityConfirmedAt","identityRecoveredAt","previousUnconfirmedIdentity",
            "pendingAniListId","aniListCover"],
        notes:["notes","note"]
    };
    const syncMangaFields = {
        chapters:["currentChapter","totalChapters","chapters"],
        volumes:["currentVolume","totalVolumes","volumes"],
        reading:["readingStatus","lastReadAt"],
        identity:[...mangaIdentityFields,"sourceFormat","mangaTitleLocalization"],
        schedule:["nextChapterAt","nextChapterDate","reminderEnabled","mangaScheduleUpdatedAt"],
        relation:["relationType","relationLocked","manuallyLinked"],
        notes:syncAnimeFields.notes
    };
    const syncNovelFields = {
        identity:["sourceProvider","sourceId","sourceUrl","sourceFormat","novelEvidence","dataSource"], title:novelTitleFields
    };
    const syncAnimeMirrorFields = new Set([
        ...syncFields.category, ...syncFields.lifecycle, ...syncAnimeFields.progress, ...syncAnimeFields.review,
        ...syncAnimeFields.notes, "rating"
    ]);
    const readSyncField = (object, key) => Object.hasOwn(object, key) ? object[key] : syncMissing;
    const syncKeys = values => [...new Set(values.flatMap(Object.keys))];
    const syncPick = (object, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
    const syncFingerprint = value => JSON.stringify(value, (_, item) =>
        isBackupRecord(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item);

    function syncEqual(left, right) {
        if (Object.is(left, right)) return true;
        if (!left || !right || typeof left !== "object" || typeof right !== "object"
            || Array.isArray(left) !== Array.isArray(right)) return false;
        const keys = Object.keys(left);
        return keys.length === Object.keys(right).length
            && keys.every(key => Object.hasOwn(right, key) && syncEqual(left[key],right[key]));
    }

    function indexSyncRecords(rows, keyOf, section) {
        if (!Array.isArray(rows)) throw Error(`同步資料中的 ${section} 必須是陣列。`);
        const result = new Map();
        for (const record of rows) {
            const key = isBackupRecord(record) ? keyOf(record) : "";
            if (!key || result.has(key)) throw Error(`同步資料中的 ${section} 缺少識別碼或有重複紀錄。`);
            result.set(key,record);
        }
        return result;
    }

    const syncMediaType = entry => String(entry.mediaType || "anime").toLowerCase();
    const syncRecordId = id => id ? backupId(id) : "";

    function indexSyncMedia(works) {
        const entries = [...works].flatMap(([owner,work]) => {
            if (!Object.hasOwn(work,"mediaEntries")) return [];
            if (!Array.isArray(work.mediaEntries)) throw Error("同步資料中的 works.mediaEntries 必須是陣列。");
            return work.mediaEntries.map(entry => ({ owner,entry }));
        });
        return indexSyncRecords(entries, ({ entry }) => {
            if (!isBackupRecord(entry)) return "";
            const type = syncMediaType(entry), id = syncRecordId(entry.id);
            return id && ["anime","manga","novel"].includes(type) ? JSON.stringify([type,id]) : "";
        }, "works.mediaEntries");
    }

    function requireCloudSyncIdentities(backup) {
        const anime = indexSyncRecords(backup[STORAGE_KEY], item => syncRecordId(item.id), STORAGE_KEY);
        const works = indexSyncRecords(backup.works, work => syncRecordId(work.workId), "works");
        const media = indexSyncMedia(works);
        const occupied = new Set(works.keys());
        for (const [id,item] of anime) {
            if (!item.workId || media.has(JSON.stringify(["anime",id]))) continue;
            // Import creates a new Work when an anime has no existing media owner.
            const workId = syncRecordId(item.workId);
            if (!workId || occupied.has(workId)) throw Error("同步資料包含重複或無法辨識的作品歸屬。");
            occupied.add(workId);
        }
    }

    function syncRecordLifecycle(base, localBase, local, remote, restoreType) {
        const roots = [local,remote,base,localBase].filter(record => record.deletedAt || record.category === "_deleted");
        if (!roots.length) return null;
        const time = record => {
            const stamp = savedBackupTime(record.deletedAt);
            return Number.isFinite(stamp) ? stamp : Infinity;
        };
        const tombstone = roots.reduce((newest, record) => time(record) > time(newest) ? record : newest);
        const restored = [local,remote].filter(record => restoreType && !(record.deletedAt || record.category === "_deleted")
            && record[restoreType + "RestoredFromDeletedAt"] === tombstone.deletedAt
            && savedBackupTime(record[restoreType + "RestoredAt"]) > time(tombstone));
        return restored.length === 2 ? null : restored[0] || tombstone;
    }

    function cloudSyncComparablePayload(payload) {
        if (!isBackupRecord(payload)) return payload;
        const projectionSources = new Set(["anilist-relations", "anilist-media", "local-record",
            "legacy-relations", "legacy-group", "manual-series"]);
        const withoutSeriesProjection = row => {
            if (!isBackupRecord(row) || !projectionSources.has(row.seriesKeySource)) return row;
            const { seriesKey, seriesRootId, seriesKeySource, ...record } = row;
            return record;
        };
        const comparable = { ...payload };
        if (Array.isArray(payload.animeList)) comparable.animeList = payload.animeList.map(withoutSeriesProjection);
        if (Array.isArray(payload.works)) comparable.works = payload.works.map(work =>
            !Array.isArray(work?.mediaEntries) ? work : { ...work, mediaEntries:work.mediaEntries.map(entry =>
                String(entry?.mediaType || "anime").toLowerCase() === "anime" ? withoutSeriesProjection(entry) : entry) });
        return comparable;
    }

    function preserveCloudDownloadWorkIds(remote, local) {
        if (!Array.isArray(remote?.animeList) || !Array.isArray(local?.works)) return remote;
        const remoteWorks = arrayOf(remote.works);
        const occupied = new Set([...remoteWorks.map(work => backupId(work?.workId)),
            ...remote.animeList.map(anime => backupId(anime?.workId))]);
        const represented = new Set(remoteWorks.flatMap(work => arrayOf(work?.mediaEntries)
            .filter(entry => String(entry?.mediaType || "anime").toLowerCase() === "anime")
            .map(entry => backupId(entry?.id))));
        const localOwners = new Map();
        for (const work of local.works) {
            const workId = backupId(work?.workId);
            if (workId) localOwners.set(workId,(localOwners.get(workId) || 0) + 1);
        }
        const candidates = new Map();
        for (const work of local.works) {
            const members = arrayOf(work?.mediaEntries);
            const entry = members[0];
            const workId = backupId(work?.workId);
            if (members.length !== 1 || String(entry?.mediaType || "anime").toLowerCase() !== "anime" || localOwners.get(workId) !== 1) continue;
            const animeId = backupId(entry?.id);
            if (!animeId) continue;
            candidates.set(animeId,candidates.has(animeId) ? null : {workId,entry});
        }

        let changed = false;
        const animeList = remote.animeList.map(anime => {
            const id = backupId(anime?.id);
            const candidate = candidates.get(id);
            if (!candidate || backupId(anime.workId) || represented.has(id) || occupied.has(candidate.workId)) return anime;
            const oldSourceId = getConfirmedAnimeAniListId(candidate.entry);
            const remoteSourceId = getConfirmedAnimeAniListId(anime);
            if (oldSourceId && remoteSourceId && oldSourceId !== remoteSourceId) return anime;
            occupied.add(candidate.workId);
            changed = true;
            return { ...anime, workId:candidate.workId };
        });
        return changed ? { ...remote, animeList } : remote;
    }

    function mergeCloudPayloadThreeWay(base, local, remote, { resolutions = {}, localBaseline = base } = {}) {
        if ((base !== null && !isBackupRecord(base)) || (localBaseline !== null && !isBackupRecord(localBaseline))
            || !isBackupRecord(local) || !isBackupRecord(remote)) {
            throw Error("無法辨識三方同步資料。");
        }
        const baseline = base || {};
        const deviceBaseline = localBaseline || {};
        const conflicts = [];
        const display = value => value === syncMissing ? { present:false } : { present:true, value };
        function conflict(before, left, right, path, kind) {
            const id = JSON.stringify(path);
            const selection = readSyncField(resolutions, id);
            if (selection === "remote") return right;
            if (selection !== "local") conflicts.push({ id, path, kind, base:display(before), local:display(left), remote:display(right) });
            return left;
        }
        function reconcileNovelSyncVolumes(before,left,right,merged,path,start) {
            if (novelDeleted(merged) || [left,right].some(entry => invalidNovelVolumeBounds(nullableNumber(entry.currentVolume),novelTotalVolumes(entry)))) {
                return protectNovelVolumeBounds(merged,left,right);
            }
            const volumePaths = new Map(novelVolumeFields.map(field => [JSON.stringify([...path,field]),field]));
            const pending = new Map();
            for (let i = start; i < conflicts.length; i++) {
                const change = conflicts[i], field = volumePaths.get(change.id);
                if (field) pending.set(field,[change.local,change.remote].map(option => option.present ? option.value : syncMissing));
            }
            const options = field => pending.get(field) || [readSyncField(merged,field)];
            const numeric = value => nullableNumber(value === syncMissing ? null : value);
            const totals = options("totalVolumes").flatMap(total => total === syncMissing ? options("volumes") : [total]);
            if (!options("currentVolume").some(current => totals.some(total => invalidNovelVolumeBounds(numeric(current),numeric(total))))) {
                return merged;
            }
            // Any incompatible combination makes the two volumes a single choice.
            // Leave unrelated per-field conflicts and their resolutions intact.
            for (let i = conflicts.length - 1; i >= start; i--) {
                if (volumePaths.has(conflicts[i].id)) conflicts.splice(i,1);
            }
            const a = syncPick(left,novelVolumeFields), b = syncPick(right,novelVolumeFields);
            const selected = conflict(syncPick(before,novelVolumeFields),a,b,[...path,"@fields","volumes"],"field");
            const result = { ...merged };
            for (const field of novelVolumeFields) delete result[field];
            Object.assign(result,selected);
            if (sameCatalogNovel(left,right)) {
                const winner = selected === a ? left : right, manual = { ...result.novelManualFields };
                if (novelCatalogFieldEdited(winner,"totalVolumes")) manual.totalVolumes = true;
                else if (result.novelCatalogDefaults && result.totalVolumes !== result.novelCatalogDefaults.totalVolumes) manual.totalVolumes = false;
                else delete manual.totalVolumes;
                if (Object.keys(manual).length) result.novelManualFields = manual;
                else delete result.novelManualFields;
            }
            return result;
        }
        function mergeValue(before, left, right, path, { kind = "field", nested = false, localBefore = before } = {}) {
            // The durable download may normalize a local field differently from its cloud ancestor.
            if (syncEqual(left,right) || syncEqual(left,localBefore)) return right;
            if (syncEqual(right,before)) return left;
            if (nested && isBackupRecord(left) && isBackupRecord(right)
                && (before === syncMissing || isBackupRecord(before))
                && (localBefore === syncMissing || isBackupRecord(localBefore))) {
                return mergeObject(before === syncMissing ? {} : before,left,right,path,{
                    nested:true, localBefore:localBefore === syncMissing ? {} : localBefore
                });
            }
            return conflict(before,left,right,path,kind);
        }
        function mergeObject(before, left, right, path, {
            groups = {}, forced = null, nested = false, localBefore = before
        } = {}) {
            const grouped = new Set(Object.values(groups).flat());
            const entries = [];
            for (const [group, fields] of Object.entries(groups)) {
                const winner = forced && (group === "category" || group === "lifecycle")
                    ? syncPick(forced,fields)
                    : mergeValue(syncPick(before,fields),syncPick(left,fields),syncPick(right,fields),[...path,"@fields",group],
                        { localBefore:syncPick(localBefore,fields) });
                entries.push(...Object.entries(winner));
            }
            for (const key of syncKeys([before,localBefore,left,right])) {
                if (grouped.has(key)) continue;
                const leftValue = readSyncField(left,key), rightValue = readSyncField(right,key);
                // A record-level timestamp reflects edits to unrelated fields.
                const recordTime = key === "updatedAt" && !nested;
                const time = value => savedBackupTime(value);
                const value = recordTime && Number.isFinite(time(leftValue)) && Number.isFinite(time(rightValue))
                    ? time(rightValue) > time(leftValue) ? rightValue : leftValue
                    : mergeValue(readSyncField(before,key),leftValue,rightValue,[...path,key],{ nested, localBefore:readSyncField(localBefore,key) });
                if (value !== syncMissing) entries.push([key,value]);
            }
            return Object.fromEntries(entries);
        }
        function mergeRecordMaps(maps, callback, localUnchanged = syncEqual) {
            const [before,localBefore,left,right] = maps;
            const identities = new Set(maps.flatMap(map => [...map.keys()]));
            return [...identities].flatMap(key => {
                const original = before.get(key);
                const hydrated = localBefore.get(key) ?? original;
                // Collection omissions can be legacy exports or expired tombstones.
                // Removing a live record needs explicit lifecycle evidence.
                const a = left.get(key) ?? hydrated, b = right.get(key) ?? original;
                // Local hydration can create a projection that the cloud never stored.
                if (!b && hydrated && localUnchanged(hydrated,a)) return [];
                return [a && b ? callback(original || {},hydrated || {},a,b,key) : a || b];
            });
        }
        function mergeRecord(before, localBefore, left, right, path, fields, restoreType) {
            const forced = syncRecordLifecycle(before,localBefore,left,right,restoreType);
            return mergeObject(before,left,right,path,{ groups:{ ...syncFields,...fields }, forced, localBefore });
        }
        const snapshots = [baseline,deviceBaseline,local,remote];
        const records = (key, identify) => snapshots.map(state => indexSyncRecords(Object.hasOwn(state,key) ? state[key] : [],identify,key));
        const animeMaps = records("animeList", item => syncRecordId(item.id));
        const animeList = mergeRecordMaps(animeMaps, (before,hydrated,left,right,key) =>
            mergeRecord(before,hydrated,left,right,["animeList",key],syncAnimeFields,"anime"));

        const animeMirrors = new Map(animeList.map(item => {
            const id = backupId(item.id);
            const keys = [...syncAnimeMirrorFields].filter(key =>
                [item,...animeMaps.map(map => map.get(id) || {})].some(row => Object.hasOwn(row,key)));
            return [id, { keys:new Set(keys), item:syncPick(item,keys) }];
        }));
        const animeMirror = entry => syncMediaType(entry) === "anime" ? animeMirrors.get(backupId(entry.id)) : null;
        const withoutAnimeMirror = entry => {
            const mirror = animeMirror(entry);
            return mirror ? Object.fromEntries(Object.entries(entry).filter(([key]) => !mirror.keys.has(key))) : entry;
        };
        const withoutNovelCatalog = (entry,projectTitle) => {
            const { totalVolumes,author,publisher,novelCatalogDefaults,novelManualFields,...record } = entry;
            if (projectTitle) delete record.aliases;
            return record;
        };

        const workMaps = records("works", work => syncRecordId(work.workId));
        const workMetadata = work => {
            const { mediaEntries, ...metadata } = work;
            return metadata;
        };
        const projectedNovelWorks = new Set();
        const withoutNovelWorkTitle = work => {
            const metadata = withNovelTitle(workMetadata(work),{});
            const [entry] = arrayOf(work.mediaEntries);
            if (entry && Array.isArray(work.aliases)) {
                const inherited = new Set([entry.title,...arrayOf(entry.aliases)]);
                metadata.aliases = work.aliases.filter(alias => !inherited.has(alias));
            }
            return metadata;
        };
        const works = mergeRecordMaps(workMaps,(before,hydrated,left,right,key) => {
            const mirrorsTitle = sameCatalogNovelWork(left,right)
                && [before,hydrated,left,right].every(work => !work.workId || isStandaloneNovelTitleMirror(work))
                && !syncEqual(syncPick(left.mediaEntries[0],novelTitleFields),syncPick(right.mediaEntries[0],novelTitleFields));
            if (mirrorsTitle) projectedNovelWorks.add(key);
            const metadata = mirrorsTitle ? withoutNovelWorkTitle : workMetadata;
            const a = metadata(left), b = metadata(right);
            if (!before.workId && !hydrated.workId && sameCatalogNovelWork(left,right)) {
                a.createdAt = b.createdAt = earliestNovelTimestamp(a.createdAt,b.createdAt);
            }
            return mergeRecord(metadata(before),metadata(hydrated),a,b,["works",key],{},null);
        },(before,after) => syncEqual(workMetadata(before),workMetadata(after)))
            .map(work => ({ ...work, mediaEntries:[] }));
        const mediaMaps = workMaps.map(indexSyncMedia);
        const media = mergeRecordMaps(mediaMaps,(before,hydrated,left,right,key) => {
            const [type,id] = JSON.parse(key);
            const path = ["works","mediaEntries",type,id];
            const conflictStart = conflicts.length;
            let a = left.entry, b = right.entry, original = before.entry || {}, deviceOriginal = hydrated.entry || {};
            if (type === "novel") assertNovelCopyIdentity(a,b);
            const catalogNovel = type === "novel" && sameCatalogNovel(a,b);
            const independent = catalogNovel && !before.entry && !hydrated.entry;
            const projectedTitle = catalogNovel && !syncEqual(syncPick(a,novelTitleFields),syncPick(b,novelTitleFields));
            const initialTitle = independent ? independentNovelTitle(a,b) : null;
            if (independent) {
                const createdAt = earliestNovelTimestamp(a.createdAt,b.createdAt);
                const addedAt = earliestNovelTimestamp(a.addedAt,b.addedAt);
                // Capture older unstamped catalog snapshots before aligning the two creation dates.
                a = { ...a,novelCatalogDefaults:novelCatalogSnapshot(a),createdAt,addedAt };
                b = { ...b,novelCatalogDefaults:novelCatalogSnapshot(b),createdAt,addedAt };
                original = deviceOriginal = novelInitialReading;
            }
            const restoreType = ["anime","manga"].includes(type) ? type : null;
            const forced = syncRecordLifecycle(original,deviceOriginal,a,b,restoreType);
            const owner = forced === a ? left.owner : forced === b ? right.owner : forced === original ? before.owner
                : forced === deviceOriginal ? hydrated.owner
                    : mergeValue(readSyncField(before,"owner"),left.owner,right.owner,[...path,"owner"],
                        { kind:"owner", localBefore:readSyncField(hydrated,"owner") });
            const fields = type === "anime" ? syncAnimeFields : type === "manga" ? syncMangaFields : type === "novel" ? syncNovelFields : {};
            if (catalogNovel) {
                const catalog = mergeNovelCatalogFields(a,b,(field,leftEdited,rightEdited,sourceDefault) => {
                    if (independent && leftEdited !== rightEdited) return leftEdited ? a[field] : b[field];
                    if (independent && !leftEdited && !rightEdited && sourceDefault !== undefined) return sourceDefault;
                    return mergeValue(readSyncField(original,field),readSyncField(a,field),readSyncField(b,field),[...path,field],
                        { localBefore:readSyncField(deviceOriginal,field) });
                });
                const leftNovel = withoutNovelCatalog(a,projectedTitle), rightNovel = withoutNovelCatalog(b,projectedTitle);
                const merged = mergeRecord(withoutNovelCatalog(original,projectedTitle),withoutNovelCatalog(deviceOriginal,projectedTitle),
                    initialTitle ? withNovelTitle(leftNovel,initialTitle) : leftNovel,
                    initialTitle ? withNovelTitle(rightNovel,initialTitle) : rightNovel,path,fields,restoreType);
                if (projectedTitle) {
                    const aliases = [original,deviceOriginal,a,b].flatMap(entry => arrayOf(entry.aliases)
                        .filter(alias => !hasManualAnimeTitle(entry) || alias !== entry.title));
                    merged.aliases = [...new Set([merged.title,...aliases.sort()].filter(Boolean))];
                }
                return { owner,entry:reconcileNovelSyncVolumes(original,a,b,{ ...merged,...catalog },path,conflictStart) };
            }
            const merged = mergeRecord(withoutAnimeMirror(original),withoutAnimeMirror(deviceOriginal),
                withoutAnimeMirror(a),withoutAnimeMirror(b),path,fields,restoreType);
            return { owner,entry:type === "novel" ? reconcileNovelSyncVolumes(original,a,b,merged,path,conflictStart) : merged };
        },(before,after) => before.owner === after.owner
            && syncEqual(withoutAnimeMirror(before.entry),withoutAnimeMirror(after.entry)));
        const mergedWorkMap = new Map(works.map(work => [backupId(work.workId),work]));
        for (const { owner,entry } of media) {
            const mirror = animeMirror(entry);
            const result = mirror ? { ...withoutAnimeMirror(entry), ...mirror.item } : entry;
            if (!mergedWorkMap.has(owner)) {
                // A real edit to a hydrated media entry can retain its previously local-only Work.
                const owned = workMaps[2].get(owner) ?? workMaps[3].get(owner) ?? workMaps[1].get(owner) ?? workMaps[0].get(owner);
                const work = { ...workMetadata(owned), mediaEntries:[] };
                mergedWorkMap.set(owner,work);
                works.push(work);
            }
            const work = mergedWorkMap.get(owner);
            work.mediaEntries.push(result);
            if (projectedNovelWorks.has(owner) && syncMediaType(result) === "novel" && owner === novelWorkId(result.sourceId)) {
                Object.assign(work,syncPick(result,novelTitleFields));
                work.aliases = [...new Set([result.title,...arrayOf(work.aliases),...arrayOf(result.aliases)].filter(Boolean))];
            }
        }

        function mergeHistory(name) {
            const historyMap = snapshot => {
                if (!Object.hasOwn(snapshot,name)) return null;
                if (!Array.isArray(snapshot[name])) throw Error(`同步資料中的 ${name} 必須是陣列。`);
                const groups = new Map();
                for (const event of snapshot[name]) {
                    if (!isBackupRecord(event)) throw Error(`同步資料中的 ${name} 包含無效紀錄。`);
                    const id = backupId(event.id);
                    const key = id ? "id:" + id : "legacy:" + syncFingerprint(event);
                    if (!groups.has(key)) groups.set(key,[]);
                    const matches = groups.get(key);
                    if (!id || !matches.some(match => syncEqual(event,match))) matches.push(event);
                }
                return groups;
            };
            const first = historyMap(baseline) || new Map();
            const hydrated = historyMap(deviceBaseline) || first;
            const maps = [first,hydrated,historyMap(local) || hydrated,historyMap(remote) || first];
            const identities = new Set(maps.flatMap(map => [...map.keys()]));
            return [...identities].flatMap(key => {
                const [before,localBefore,left,right] = maps.map(map => map.get(key) || []);
                if (key.startsWith("legacy:")) {
                    // Legacy events have no stable ID. Keep occurrence counts, not a lossy set.
                    const localCount = Math.max(0,before.length + left.length - localBefore.length);
                    const agreed = Math.min(before.length,localCount,right.length);
                    const added = Math.max(0,localCount - before.length,right.length - before.length);
                    const event = right[0] || before[0] || left[0];
                    return Array.from({ length:agreed + added },() => event);
                }
                const path = [name,key.slice(3)];
                const differentBodies = left.length && right.length && !syncEqual(left,right);
                const sameAncestors = syncEqual(before,localBefore);
                const bothChanged = !syncEqual(left,localBefore) && !syncEqual(right,before);
                if ((differentBodies && (sameAncestors || bothChanged)) || left.length > 1 || right.length > 1) {
                    return conflict(before,left,right,path,"history-id");
                }
                return mergeValue(before,left,right,path,{ kind:"history-id", localBefore });
            });
        }
        const collectionKeys = new Set(["animeList","works","watchHistory","mangaReadHistory"]);
        const copyFields = state => Object.fromEntries(Object.entries(state).filter(([key]) => !collectionKeys.has(key)));
        const baselineFields = copyFields(baseline);
        const localFields = copyFields(deviceBaseline);
        const payload = {
            ...mergeObject(baselineFields,{ ...localFields, ...copyFields(local) },
                { ...baselineFields, ...copyFields(remote) },[],{ nested:true, localBefore:localFields }),
            animeList, works, watchHistory:mergeHistory("watchHistory"), mangaReadHistory:mergeHistory("mangaReadHistory")
        };
        return { payload, conflicts };
    }

    function pruneTombstones(list, now = Date.now()) { return migrateList(list).filter(item => !item.deletedAt || now - Date.parse(item.deletedAt) <= TOMBSTONE_DAYS * 86400000); }
    function purgeExpiredTombstones(list, state = {}, now = Date.now()) {
        const migrated = migrateList(list);
        const expired = migrated.filter(item => item.deletedAt && now - Date.parse(item.deletedAt) > TOMBSTONE_DAYS * 86400000);
        let nextState = { ...(state || {}) };
        expired.forEach(item => { nextState = cleanupAnimeAuxiliaryState(nextState, item.id); });
        return {
            list:migrated.filter(item => !expired.includes(item)),
            state:nextState,
            purgedIds:expired.map(item => item.id),
            changed:expired.length > 0
        };
    }
    function shouldCacheRequest(url) { const value = String(url || ""); return !/(supabase|auth\/v1|rest\/v1|cloudflare|workers\.dev|sync-api|api\.spotify\.com|accounts\.spotify\.com|open\.spotify\.com|jikan\.moe|animethemes\.moe|itunes\.apple\.com|music\.apple\.com)/i.test(value); }

    return {
        createAnimeStorageVault, archiveAnimeStorageBackups, getAnimeStorageFootprint, SCHEMA_VERSION, STORAGE_KEY,
        HISTORY_KEY, WATCH_RESET_UNDO_KEY, RESTORE_KEY, SETTINGS_KEY, WORKS_KEY, MANGA_HISTORY_KEY, migrateAnime,
        migrateList, getAnimeTitlePresentation, getAnimePlatformPresentation, getAnimeAniListIdentity, normalizeAniListMediaId,
        getConfirmedAnimeAniListId, hasUniqueConfirmedAnimeAniListId, getAnimeAniListClaims,
        animeAniListIdentitySnapshot, confirmAnimeAniListIdentity, recoverLegacyAnimeIdentities,
        collectActiveAnimeAniListIds, legacyAnimeIdentityKey, isConservativeLegacyShadowMatch,
        describeAnimeIdentity, reconcileExistingAnimeDuplicates, ensureUniqueLocalAnimeIds, findAnimeRecordIndex,
        remapAnimeAuxiliaryState, updateAnimeTitleById, moveAnimeCategoryById,
        shouldDiscoverSequelAfterCategoryMove, markAnimeDeletedById, restoreAnimeById, removeAnimeIdFromOverrides,
        pruneAnimeIdOverrides, cleanupAnimeAuxiliaryState, captureAnimeAuxiliaryState, restoreAnimeAuxiliaryState,
        createCompactDeleteUndo, runAnimeDeleteTransaction, restoreDeleteUndoState, isStorageQuotaError,
        normalizeMediaEntry, normalizeWork, migrateWorks, createStandaloneWork, addMediaEntry, findMangaCandidate, addDetectedManga, addSearchedManga,
        findNovelCandidate, addSearchedNovel, verifiedNovelSource, verifiedLibraryBookReference, novelVolumeTargets, lookupNovelVolumes,
        createNovelVolumeLookup:fetcher => createWikidataMangaClient(fetcher).lookupNovelVolumes, trustedCommonsCover:trustedMangaCover, createWikidataNovelSearch, searchWikidataNovels,
        detectMangaCandidates, createWikidataMangaLookup, lookupWikidataManga, createWikidataMangaSearch, searchWikidataManga,
        createAniListMangaSearch, searchAniListManga, mangaCatalogTitleKey, withWikidataMangaIdentity,
        mangaTitleLocalization, withMangaTitleLocalization, lookupWikidataMangaTitles,
        mangaLocalizationTarget, lookupStoredMangaTitles, lookupStoredMangaCatalogLabels, applyStoredMangaTitles,
        mangaProviderClaims, verifiedStoredMangaProvider, mangaChapterLookupTarget, createWikidataMangaAniListLookup, lookupWikidataMangaAniListId,
        createMangaChapterClient, fetchMangaChapterCount,
        deleteMangaEntry, restoreDeletedMangaEntry, isSourceFreeMangaEntry, linkSearchedMangaToManualEntry,
        mangaScheduleSnapshot, updateMangaSchedule, localCalendarDate,
        updateMangaProgress, commitMangaProgress, mangaUpdateInfo, adaptationProgress,
        parseMangaPublisherSchedules, projectMangaPublisherSchedule,
        mangaStats, searchWorks, normalizeEbookLinks, validHttpUrl, resolvePosterUrl, resolvePosterUrls,
        getStoredAniListPosterUrls, getAnimePosterCandidates, getAnimeCoverRecoveryId, getAnimeCoverRecoveryTitle,
        mergeWorks, normalizeThemeSong, normalizeThemeSongs,
        parseThemeSongText, normalizeSongTitle, normalizeArtistName, extractSpotifyTrackId,
        calculateSpotifyMatchScore, selectSpotifyMatch, isSpecialMediaType, mergeThemeSongs, createWatchRecord,
        createReviewWatchRecord, getNormalAnimeProgress, isAnimeCurrentlyWatching, correctAnimeDetailProgress,
        updateAnimeProgress, commitAnimeProgress, updateAnimeReviewProgress, commitAnimeReviewProgress,
        createBackup, normalizeImportedBackup, validateBackup, verifyAnimeBackup, importBackup, mergeById,
        searchFilterSort, matchesAnimeFilters, applyBatch, watchStats, resetWatchStatistics, restoreWatchStatistics, calendarItems,
        canonicalEventUrl, areDuplicateEvents, mergeDuplicateEvents, activityRecordIds, activitySourceLinks, activitySourceIdentityProof, mergeActivityRows,
        activityPreference, activityDisplayOverride, matchEventToAnime, filterEventsForAnime, mergeCloudPayload, mergeCloudPayloadThreeWay, cloudSyncComparablePayload, preserveCloudDownloadWorkIds, requireCloudSyncIdentities,
        eventMatchAliases, pruneTombstones, purgeExpiredTombstones, shouldCacheRequest, normalizeText, toTraditionalChinese,
        hasManualAnimeTitle, hasAnimeParentRelation, isSafeAnimeSeriesRelation, buildVerifiedAnimeSeriesMetadata,
        getVerifiedAnimeSeriesMetadata, getAnimeSeriesMetadataReview, applyConfirmedAnimeSeriesMetadata,
        preserveAnimeSeriesDisplayMetadata,
        compareAnimeSeriesRelease, buildAnimeSeriesIdentity, assignAnimeSeriesIdentity, getAnimeSeriesKey,
        projectAnimeSeries, describeAnimeSeriesProjection, configureAnimeContinuationEvidence, getAnimeSeriesDisplayLabel, getAnimeSeriesSuggestions,
        animeSeriesMemberStamp, prepareAnimeSeriesMembership
    };
});
