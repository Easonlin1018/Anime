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
        return {
            get:key => request("readonly", store => store.get(key)),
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

    // Taiwan display names keyed to an exact AniList work. Series membership
    // is established independently from the provider's typed relations.
    const TW_ANIME_SERIES_LABELS = {
        101291:["青春豬頭少年", "青春豬頭少年不會夢見兔女郎學姊", "青春豬頭少年不會夢到兔女郎學姊"],
        104157:["青春豬頭少年", "青春豬頭少年不會夢到懷夢美少女"],
        154967:["青春豬頭少年", "青春豬頭少年不會夢到嬌憐外出妹"],
        161474:["青春豬頭少年", "青春豬頭少年不會夢到紅書包女孩"],
        171046:["青春豬頭少年", "青春豬頭少年不會夢到聖誕服女郎"],
        199340:["青春豬頭少年", "青春豬頭少年不會夢到親愛好朋友"],
        132405:["戀上換裝娃娃", "戀上換裝娃娃", "更衣人偶墜入愛河"],
        154768:["戀上換裝娃娃", "戀上換裝娃娃 第二季", "戀上換裝娃娃 Season 2", "更衣人偶墜入愛河 第二季", "更衣人偶墜入愛河"]
    };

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
        const [groupTitle = "", localizedTitle = "", ...localAliases] = TW_ANIME_SERIES_LABELS[id] || [];
        const chinese = providerTitles.find(hasChineseTitleContext);
        const title = localizedTitle || (chinese ? toTraditionalChinese(chinese) : providerTitles[0].trim());
        const relations = animeRelationEdges(media).filter(isSafeAnimeSeriesRelation)
            .map(edge => ({
                relationType:String(edge.relationType || edge.relation_type || edge.relation).toUpperCase(),
                node:{ id:explicitRelationNodeId(edge), type:"ANIME", format:animeRelationNode(edge).format || "" }
            })).filter(edge => edge.node.id && edge.node.id !== id);
        return { source:"anilist", id, title, groupTitle,
            aliases:localizedAliasList([title, ...localAliases, ...providerTitles]),
            startDate:seriesPremiereDate(media.startDate), format:ANIME_SERIES_FORMATS.has(media.format) ? media.format : "",
            relations };
    }

    function getVerifiedAnimeSeriesMetadata(item) {
        const metadata = item?.seriesMetadata;
        const id = getConfirmedAnimeAniListId(item);
        return id && metadata?.source === "anilist" && metadata.id === id && Array.isArray(metadata.relations)
            && typeof metadata.title === "string" && metadata.title.trim() ? metadata : null;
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

    function buildAnimeSeriesIdentity(list, blocked = new Set(), { ignoreDeletedClaims = false } = {}) {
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
            if (!mediaId) return;
            ensureNode(mediaId);
            const metadata = getVerifiedAnimeSeriesMetadata(item);
            const edges = metadata ? animeRelationEdges(metadata) : animeRelationEdges(item);
            edges.forEach(edge => {
                if (!isSafeAnimeSeriesRelation(edge)) return;
                const relatedId = explicitRelationNodeId(edge);
                if (!relatedId || relatedId === mediaId || blocked.has(relatedId) || claims.get(relatedId) > 1) return;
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
            if (verifiedRoot && verifiedRoot !== mediaId && !blocked.has(verifiedRoot) && !(claims.get(verifiedRoot) > 1)) {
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
    // Fixed offline evidence from https://graphql.anilist.co (Media.relations,
    // relationType(version: 2), checked 2026-11-21/22). Store only the actual directed
    // ANIME PREQUEL/SEQUEL edges. These supplement older records with no graph.
    // Dates are corroboration for legacy identity, not a constraint on the graph.
    const storedSeriesCatalogue = new Map();
    for (const [label, releases] of [
        ["五等分的新娘", [
            [103572, "TV", 2019, [], [109261],
                ["Go-toubun no Hanayome","The Quintessential Quintuplets","五等分の花嫁","五等分的新娘","五等分的花嫁"]],
            [109261, "TV", 2021, [103572], [163327],
                ["Go-toubun no Hanayome ∬","The Quintessential Quintuplets 2","五等分の花嫁∬","五等分的新娘∬","五等分的新娘 第二季","五等分的新娘２","五等分的花嫁∬"]],
            [163327, "SPECIAL", 2023, [109261], [131520],
                ["Go-toubun no Hanayome∽","The Quintessential Quintuplets Specials","五等分の花嫁∽","五等分的新娘∽","五等分的新娘∽ 特別篇"]],
            [131520, "MOVIE", 2022, [163327], [177191],
                ["Go-toubun no Hanayome Movie","The Quintessential Quintuplets Movie","映画 五等分の花嫁","五等分的新娘（劇場版）","劇場版 五等分的新娘","五等分的新娘 劇場版","電影版 五等分的新娘"]],
            [177191, "SPECIAL", 2024, [131520], [211709],
                ["Go-toubun no Hanayome *","The Quintessential Quintuplets Specials 2","五等分の花嫁＊","五等分的新娘＊","五等分的新娘*","五等分的新娘 蜜月篇"]],
            [211709, "TV", null, [], [],
                ["Go-toubun no Hanayome: Shunkashuutou","五等分の花嫁【春夏秋冬】","五等分的新娘【春夏秋冬】","五等分的新娘 春夏秋冬"]],
        ]],
        ["總之就是非常可愛", [
            [116267, "TV", 2020, [], [127371],
                ["Tonikaku Kawaii","TONIKAWA: Over The Moon For You","トニカクカワイイ","總之就是非常可愛","總之就是很可愛"]],
            [127371, "OVA", 2021, [116267], [141212],
                ["Tonikaku Kawaii: SNS","TONIKAWA: Over The Moon For You ~SNS~","トニカクカワイイ ～SNS～","總之就是非常可愛 ～SNS～","總之就是很可愛 ～SNS～","總之就是非常可愛 SNS","總之就是很可愛 SNS"]],
            [141212, "SPECIAL", 2022, [127371], [141208],
                ["Tonikaku Kawaii: Seifuku","TONIKAWA: Over The Moon For You ~Uniform~","トニカクカワイイ ～制服～","總之就是非常可愛 ～制服～","總之就是很可愛 ～制服～","總之就是非常可愛 制服","總之就是很可愛 制服"]],
            [141208, "TV", 2023, [141212], [166104],
                ["Tonikaku Kawaii Season 2","TONIKAWA: Over The Moon For You Season 2","トニカクカワイイ（シーズン2）","總之就是非常可愛 第二季","總之就是很可愛 第二季","總之就是非常可愛２","總之就是很可愛２"]],
            [166104, "ONA", 2023, [141208], [],
                ["Tonikaku Kawaii: Joshikou-hen","TONIKAWA: Over The Moon For You ~High School Days~","トニカクカワイイ 女子高編","總之就是非常可愛 女子高中篇","總之就是很可愛 女子高編","總之就是非常可愛 女子高編","總之就是很可愛 女子高中篇","總之就是非常可愛２【High School Days】","總之就是很可愛【High School Days】"]],
        ]],
        ["青春豬頭少年", [
            [101291, "TV", 2018, [], [104157],
                ["Seishun Buta Yarou wa Bunny Girl Senpai no Yume wo Minai","Rascal Does Not Dream of Bunny Girl Senpai","青春ブタ野郎はバニーガール先輩の夢を見ない","青春豬頭少年不會夢見兔女郎學姊","青春豬頭少年不會夢到兔女郎學姊","青春豬頭少年不會夢到兔女郎學姐"]],
            [104157, "MOVIE", 2019, [101291], [154967],
                ["Seishun Buta Yarou wa Yumemiru Shoujo no Yume wo Minai","Rascal Does Not Dream of a Dreaming Girl","青春ブタ野郎はゆめみる少女の夢を見ない","青春豬頭少年不會夢到懷夢美少女","青春豬頭少年不會夢見懷夢美少女"]],
            [154967, "MOVIE", 2023, [104157], [161474],
                ["Seishun Buta Yarou wa Odekake Sister no Yume wo Minai","Rascal Does Not Dream of a Sister Venturing Out","青春ブタ野郎はおでかけシスターの夢を見ない","青春豬頭少年不會夢到嬌憐外出妹"]],
            [161474, "MOVIE", 2023, [154967], [171046],
                ["Seishun Buta Yarou wa Randoseru Girl no Yume wo Minai","Rascal Does Not Dream of a Knapsack Kid","青春ブタ野郎はランドセルガールの夢を見ない","青春豬頭少年不會夢到紅書包女孩"]],
            [171046, "TV", 2025, [161474], [199340],
                ["Seishun Buta Yarou wa Santa Claus no Yume wo Minai","Rascal Does Not Dream of Santa Claus","青春ブタ野郎はサンタクロースの夢を見ない","青春豬頭少年不會夢到聖誕服女郎"]],
            [199340, "MOVIE", 2026, [171046], [],
                ["Seishun Buta Yarou wa Dear Friend no Yume wo Minai","Rascal Does Not Dream of a Dear Friend","青春ブタ野郎はディアフレンドの夢を見ない","青春豬頭少年不會夢到親愛好朋友","青春豬頭少年不會夢到摯愛女朋友"]],
        ]],
        ["戀上換裝娃娃", [
            [132405, "TV", 2022, [], [154768],
                ["Sono Bisque Doll wa Koi wo Suru","My Dress-Up Darling","その着せ替え人形は恋をする","戀上換裝娃娃","更衣人偶墜入愛河"]],
            [154768, "TV", 2025, [132405], [],
                ["Sono Bisque Doll wa Koi wo Suru Season 2","My Dress-Up Darling Season 2","その着せ替え人形は恋をする Season 2","戀上換裝娃娃 第二季","更衣人偶墜入愛河 第二季"]],
        ]],
        ["無職轉生～到了異世界就拿出真本事～", [
            [108465, "TV", 2021, [], [127720],
                ["Mushoku Tensei: Isekai Ittara Honki Dasu","Mushoku Tensei: Jobless Reincarnation","無職転生 ～異世界行ったら本気だす～","無職轉生～到了異世界就拿出真本事～","無職轉生"], "WINTER", "第 1 季"],
            [127720, "TV", 2021, [108465], [146065],
                ["Mushoku Tensei: Isekai Ittara Honki Dasu Part 2","Mushoku Tensei: Jobless Reincarnation Cour 2","無職転生 ～異世界行ったら本気だす～ 第2クール","無職轉生～到了異世界就拿出真本事～ Part 2","無職轉生 ~到了異世界就拿出真本事~【異世界行ったら本気だす 第2クール】"], "FALL", "第 1 季 Part 2"],
            [146065, "TV", 2023, [127720], [166873],
                ["Mushoku Tensei II: Isekai Ittara Honki Dasu","Mushoku Tensei: Jobless Reincarnation Season 2","無職転生 II ～異世界行ったら本気だす～","無職轉生～到了異世界就拿出真本事～ 第二季","無職轉生 第二季","無職轉生第二季"], "SUMMER", "第 2 季"],
            [166873, "TV", 2024, [146065], [178789],
                ["Mushoku Tensei II: Isekai Ittara Honki Dasu Part 2","Mushoku Tensei: Jobless Reincarnation Season 2 Part 2","無職転生 II ～異世界行ったら本気だす～ 第2クール","無職轉生～到了異世界就拿出真本事～ 第二季","無職轉生～到了異世界就拿出真本事～ 第二季 Part 2","無職轉生 第二季 Part 2","無職轉生 第二季"], "SPRING", "第 2 季 Part 2"],
            [178789, "TV", 2026, [166873], [217434],
                ["Mushoku Tensei III: Isekai Ittara Honki Dasu","Mushoku Tensei: Jobless Reincarnation Season 3","無職転生 III ～異世界行ったら本気だす～","無職轉生～到了異世界就拿出真本事～ 第三季","無職轉生 第三季","無職轉生第三季"], "SUMMER", "第 3 季"],
            [217434, "TV", 2027, [178789], [],
                ["Mushoku Tensei III: Isekai Ittara Honki Dasu Part 2","Mushoku Tensei: Jobless Reincarnation Season 3 Part 2","無職転生 III ～異世界行ったら本気だす～ 第2クール","無職轉生～到了異世界就拿出真本事～ 第三季 Part 2","無職轉生～到了異世界就拿出真本事～ 第三季","無職轉生 第三季"], null, "第 3 季 Part 2"],
            [141534, "SPECIAL", 2022, [], [],
                ["Mushoku Tensei: Isekai Ittara Honki Dasu Part 2 - Eris no Goblin Toubatsu","Mushoku Tensei: Jobless Reincarnation Cour 2 - Eris the Goblin Slayer","無職転生 ～異世界行ったら本気だす～ 第2クール エリスのゴブリン討伐","無職轉生～到了異世界就拿出真本事～ 艾莉絲的哥布林討伐"], "WINTER"],
        ]],
        ["交響情人夢", [
            [1698, "TV", 2007, [], [4477],
                ["Nodame Cantabile","のだめカンタービレ","交響情人夢"], "WINTER"],
            [4477, "TV", 2008, [1698], [8038],
                ["Nodame Cantabile: Paris-hen","のだめカンタービレ 巴里編","交響情人夢 巴黎篇","交響情人夢巴黎篇","交響情人夢"], "FALL", "巴黎篇"],
            [8038, "SPECIAL", 2010, [4477], [5690],
                ["Nodame Cantabile Finale Special","のだめカンタービレ フィナーレ","交響情人夢 最終篇 特別篇","交響情人夢（特別篇）"], "SPRING"],
            [5690, "TV", 2010, [8038], [8190],
                ["Nodame Cantabile Finale","のだめカンタービレ フィナーレ","交響情人夢 最終篇","交響情人夢 第三季"], "WINTER", "最終篇"],
            [8190, "OVA", 2010, [5690], [],
                ["Nodame Cantabile OVA 2","のだめカンタービレ OVA 2","交響情人夢 峰與清良重逢","交響情人夢（OVA）"], "SPRING"],
            [3965, "OVA", 2008, [], [],
                ["Nodame Cantabile: Nodame to Chiaki no Umi Monogatari","のだめカンタービレ「のだめと千秋の海物語」","交響情人夢 特別篇"], "WINTER"],
            [6187, "OVA", 2009, [], [],
                ["Nodame Cantabile OVA","のだめカンタービレ OVA","交響情人夢 OVA"], "SUMMER"],
        ]],
        ["堀與宮村", [
            [124080, "TV", 2021, [], [],
                ["Horimiya","ホリミヤ","堀與宮村"], "WINTER"],
            [14753, "OVA", 2012, [], [],
                ["Hori-san to Miyamura-kun","堀さんと宮村くん","堀與宮村","堀同學與宮村君"]],
            [163132, "TV", 2023, [], [],
                ["Horimiya: piece","Horimiya: The Missing Pieces","ホリミヤ -piece-","堀與宮村 -piece-","堀與宮村 片段"], "SUMMER"],
        ]],
        ["徹夜之歌", [
            [141391, "TV", 2022, [], [175914],
                ["Yofukashi no Uta","Call of the Night","よふかしのうた","徹夜之歌"], "SUMMER"],
            [175914, "TV", 2025, [141391], [],
                ["Yofukashi no Uta Season 2","Call of the Night Season 2","よふかしのうた Season 2","徹夜之歌 第二季"], "SUMMER", "第 2 季"],
            [150583, "ONA", 2022, [], [],
                ["Yofukashi no Uta Mini","よふかしのうた ミニ","徹夜之歌 Mini","徹夜之歌"], "SPRING"],
        ]],
    ]) {
        const formats = new Map(releases.map(([id, format]) => [id, format]));
        for (const [id, format, year, prequels, sequels, titles, season, part] of releases) {
            const animeEdge = (relationType, target) => ({
                relationType, node:{ id:target, type:"ANIME", format:formats.get(target) }
            });
            storedSeriesCatalogue.set(String(id), { format, year, label, titles, season, part, relations:[
                ...prequels.map(target => animeEdge("PREQUEL", target)),
                ...sequels.map(target => animeEdge("SEQUEL", target))
            ] });
        }
    }

    // Corroborated AniList editions and extras may attach directly to a main
    // group. They never become links in the transitive continuation graph.
    const verifiedSeriesAttachments = new Map([
        ["141534", { parent:"127720", type:"PARENT", reciprocal:"SIDE_STORY" }],
        ["3965", { parent:"1698", type:"PARENT", reciprocal:"SIDE_STORY" }],
        ["6187", { parent:"4477", type:"PARENT", reciprocal:"SIDE_STORY" }],
        ["14753", { parent:"124080", type:"ALTERNATIVE", reciprocal:"ALTERNATIVE" }],
        ["163132", { parent:"124080", type:"PARENT", reciprocal:"SIDE_STORY" }],
        ["150583", { parent:"141391", type:"PARENT", reciprocal:"SIDE_STORY" }]
    ]);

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

    function legacyRelationConfirms(from, to, fromId, toId) {
        return storedAnimeContinuationEdges(from,fromId).some(({edge,type}) => {
            const node = animeRelationNode(edge);
            if (!isSafeAnimeSeriesRelation(edge) || !["PREQUEL", "SEQUEL"].includes(type)
                || explicitRelationNodeId(edge) !== toId || fromId === toId) return false;
            if (node.format && to.format && node.format !== to.format) return false;
            const nodeTitles = [node.title?.native, node.title?.romaji, node.title?.english].map(seriesTitleKey).filter(Boolean);
            const titles = [to.title, to.canonicalTitle, to.anilistTitles?.native, to.anilistTitles?.romaji,
                to.anilistTitles?.english, ...arrayOf(to.aliases)].map(seriesTitleKey);
            // Numeric local keys were also used for custom works, so their
            // relation title must identify the work exactly.
            return [to.anilistId, to.aniListId, to.sourceId].some(hasAniListIdentityValue)
                ? !nodeTitles.length || nodeTitles.some(title => titles.includes(title))
                : nodeTitles.some(title => titles.includes(title));
        });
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

    function verifiedCatalogueSeriesId(item) {
        if (hasLegacySeriesIdentityConflict(item)) return "";
        const claims = getAnimeAniListClaims(item);
        if (claims.length !== 1) return "";
        const [id] = claims;
        // Do not promote the local work ID or a contradictory stored sourceId.
        if (hasAniListIdentityValue(item.sourceId) && normalizeAniListMediaId(item.sourceId) !== id) return "";
        const entry = storedSeriesCatalogue.get(id);
        if (!entry) return "";
        const hasExplicitAniListId = [item.anilistId, item.aniListId].some(value => normalizeAniListMediaId(value) === id);
        const needsFullCorroboration = !hasExplicitAniListId
            || ["legacy-title-year-format", "legacy-work-sourceId"].includes(item.identitySource);
        const format = legacyFormat(item);
        // Old migration annotations and sourceId-only claims are not authority
        // by themselves. Their exact public catalogue match is display-only.
        if (needsFullCorroboration && (!format || entry.year == null)) return "";
        // Legacy backups can lack format. An exact ID, title and catalogue year
        // still identify the work for display, as long as no stored format disagrees.
        if (format ? format !== entry.format : entry.year == null) return "";
        if (entry.year != null && legacySeriesYear(item) !== entry.year) return "";
        const titles = new Set([item.title, item.canonicalTitle, item.displayTitle].filter(Boolean).map(seriesTitleKey));
        const matching = new Set(entry.titles.map(seriesTitleKey).filter(title => titles.has(title)));
        if (!matching.size) return "";
        // A TV season and a special can publish under the same title in one
        // year. A formatless legacy claim then lacks enough corroboration.
        if (!format && [...storedSeriesCatalogue].some(([otherId, other]) =>
            otherId !== id && other.year === entry.year && other.titles.some(title => matching.has(seriesTitleKey(title))))) return "";
        return id;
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
    const animeContinuationType = type => type === "PREQUEL" || type === "SEQUEL";
    const oppositeAnimeContinuation = type => type === "PREQUEL" ? "SEQUEL" : "PREQUEL";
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
                ...arrayOf(entry?.synonyms).filter(value => typeof value === "string")].map(seriesTitleKey).filter(Boolean));
            if (!id || next.has(id) || entry.type !== "ANIME" || (format && !ANIME_SERIES_FORMATS.has(format)) || !titles.size) {
                throw new TypeError("Invalid or duplicate AniList continuation entry");
            }
            const edges = new Set();
            for (const edge of animeRelationEdges(entry)) {
                const type = animeRelationType(edge);
                const other = explicitRelationNodeId(edge);
                if (other && other !== id && animeContinuationType(type) && animeRelationNode(edge).type === "ANIME"
                    && continuationTargetType(edge) === "anime") edges.add(`${type}:${other}`);
            }
            const date = Object.fromEntries(["year","month","day"].map(field => [
                field,Number(entry.startDate?.[field]) || null
            ]));
            next.set(id,{ format, titles, date, edges });
        }
        officialContinuationMedia = next;
        return next.size;
    }

    function matchesOfficialReciprocalContinuation(id, other, type) {
        return officialContinuationMedia.get(id)?.edges.has(`${type}:${other}`)
            && officialContinuationMedia.get(other)?.edges.has(`${oppositeAnimeContinuation(type)}:${id}`);
    }

    function corroborateLegacyProviderRecord(item) {
        const explicit = [item.anilistId,item.aniListId].filter(hasAniListIdentityValue);
        const id = normalizeAniListMediaId(explicit[0]);
        const official = officialContinuationMedia.get(id);
        if (!id || !explicit.every(value => normalizeAniListMediaId(value) === id)) return { id:"",reason:"explicit-provider-id-required" };
        if (!official) return { id,reason:"independent-provider-record-unavailable" };
        if (!animeProviderTitles(item.anilistTitles).some(title => official.titles.has(seriesTitleKey(title)))) {
            return { id,reason:"provider-record-title-mismatch" };
        }
        const format = legacyFormat(item);
        if (format && official.format && format !== official.format) return { id,reason:"provider-record-format-conflict" };
        const localDate = {
            year:[item.startDate?.year,item.year],
            month:[item.startDate?.month],
            day:[item.startDate?.day]
        };
        if (Object.entries(localDate).some(([field,values]) =>
            official.date[field] && values.some(value => Number(value) > 0 && Number(value) !== official.date[field]))) {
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
        const externalCandidates = new Map();
        const verificationByIndex = new Map();
        records.forEach((item,index) => {
            if (!active.has(item) || !weakAniListContinuationIdentity(item) || hasLegacySeriesIdentityConflict(item)) return;
            const verification = corroborateLegacyProviderRecord(item);
            verificationByIndex.set(index,verification);
            if (incompatibleOfficialIdentity.has(verification.reason)) blocked.add(verification.id);
            if (!verification.reason && !blocked.has(verification.id)) externalCandidates.set(verification.id,index);
        });
        const independentlyVerifiedIds = new Map();
        for (const [id,index] of externalCandidates) {
            const match = storedAnimeContinuationEdges(records[index],id).some(({edge,type}) => {
                const other = explicitRelationNodeId(edge);
                const owners = claims.get(other);
                if (!animeContinuationType(type) || continuationTargetType(edge) !== "anime"
                    || !other || blocked.has(other) || owners?.length !== 1
                    || !matchesOfficialReciprocalContinuation(id,other,type)) return false;
                const [peerIndex] = owners;
                const peer = records[peerIndex];
                if (!active.has(peer) || !(externalCandidates.has(other) || getConfirmedAnimeAniListId(peer) === other
                    || verifiedCatalogueSeriesId(peer) === other)) return false;
                return storedAnimeContinuationEdges(peer,other).some(({edge:reverse,type:reverseType}) =>
                    reverseType === oppositeAnimeContinuation(type) && continuationTargetType(reverse) === "anime"
                    && explicitRelationNodeId(reverse) === id);
            });
            if (match) independentlyVerifiedIds.set(id,index);
            else verificationByIndex.set(index,{id,reason:"independent-reciprocal-evidence-required"});
        }
        const partial = new Map(), trustedIds = new Map(), identities = [], edges = [];
        records.forEach((item,index) => {
            const verification = verificationByIndex.get(index);
            const independentlyVerified = verification?.id && independentlyVerifiedIds.get(verification.id) === index;
            const confirmed = getConfirmedAnimeAniListId(item);
            const trustedId = confirmed || (independentlyVerified ? verification.id
                : incompatibleOfficialIdentity.has(verification?.reason) ? "" : verifiedCatalogueSeriesId(item));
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
                    : independentlyVerified ? "independently-verified-legacy-provider-identity" : "catalogue-corroborated-identity";
            } else if (eligible && namedId) {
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
            return reverse === oppositeAnimeContinuation(type)
                && explicitRelationNodeId(edge) === id && reverseType !== "incompatible"
                && (targetType === "anime" || reverseType === "anime"
                    || trustedIds.has(id) && !independentlyVerifiedIds.has(id)
                    || trustedIds.has(neighbor) && !independentlyVerifiedIds.has(neighbor));
        });
        const independentReciprocal = (id,neighbor,type,targetType) =>
            targetType === "anime" && matchesOfficialReciprocalContinuation(id,neighbor,type)
            && relations.get(neighbor)?.some(({edge,type:reverse}) =>
                reverse === oppositeAnimeContinuation(type) && continuationTargetType(edge) === "anime"
                && explicitRelationNodeId(edge) === id);
        const corroborated = new Map();
        for (const [id,index] of partial) {
            if (trustedIds.has(id)) continue;
            const mutual = relations.get(id).some(({edge,type}) => {
                const targetType = continuationTargetType(edge);
                return ["PREQUEL","SEQUEL"].includes(type) && targetType !== "incompatible"
                    && reciprocal(id,explicitRelationNodeId(edge),type,targetType);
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
                else if (blocked.has(relatedId)) {
                    reason = "blocked-target-identity";
                    // Preserve observed-but-conflicted chains in legacy diagnostics,
                    // without traversing these vertices in the accepted components.
                    if (mediaType === "anime") addEdge(id,relatedId,type);
                } else if (evidence !== "provider-catalogue"
                    && (!id || sourceIndex !== null && IDByIndex.get(sourceIndex) !== id)) reason = "unverified-source-identity";
                else if (evidence !== "provider-catalogue" && targetIndex !== null && !indexes.has(relatedId)) reason = "unverified-target-identity";
                else if (evidence !== "provider-catalogue" && (independentlyVerifiedIds.has(id) || independentlyVerifiedIds.has(relatedId))
                    && (!indexes.has(relatedId) || !independentReciprocal(id,relatedId,type,mediaType))) {
                    reason = "independent-reciprocal-evidence-required";
                } else if (evidence !== "provider-catalogue" && (corroborated.has(id) || corroborated.has(relatedId))
                    && !reciprocal(id,relatedId,type,mediaType)) {
                    reason = "reciprocal-evidence-required";
                } else if (mediaType === "unspecified" && !indexes.has(relatedId)) reason = "unverified-target-media-type";
                else {
                    accepted = true;
                    if (evidence !== "provider-catalogue" && (independentlyVerifiedIds.has(id) || independentlyVerifiedIds.has(relatedId))) {
                        reason = "independently-verified-provider-continuation";
                    }
                    addEdge(id,relatedId,type);
                }
                edges.push({sourceId:id,targetId:relatedId || null,sourceIndex,targetIndex,type,relationType:type,accepted,reason,evidence});
            }
        };
        // Use only typed facts from the offline provider snapshot; intermediates
        // remain graph vertices even when the user has no corresponding row.
        for (const [id, entry] of storedSeriesCatalogue) {
            addEdges(id,indexes.get(id) ?? null,entry.relations.map(edge => ({
                edge,type:animeRelationType(edge),evidence:"provider-catalogue"
            })));
        }
        records.forEach((item, index) => {
            const id = identities[index].mediaId;
            // Older snapshots of a confirmed record can carry edges that a
            // later partial metadata fetch omitted.
            addEdges(id,index,relations.get(id) && endpoints.get(id) === index ? relations.get(id) : storedAnimeContinuationEdges(item,id));
            if (active.has(item) && getConfirmedAnimeAniListId(item)) {
                const metadata = getVerifiedAnimeSeriesMetadata(item);
                const root = normalizeAniListMediaId(metadata?.prequelRootId);
                if (root && !blocked.has(id) && !blocked.has(root) && (!endpoints.has(root) || trustedIds.has(root))) {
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

        const attachments = new Map();
        for (const [id, { parent, type, reciprocal }] of verifiedSeriesAttachments) {
            addVia(id, parent, type);
            addVia(parent, id, reciprocal);
            if (!indexes.has(id) || blocked.has(parent) || componentById.has(id)) continue;
            const main = componentById.get(parent);
            const key = main?.key || `anilist-editions:${parent}`;
            if (!attachments.has(key)) attachments.set(key, { key, parent, indexes:new Set(main?.members || []) });
            const group = attachments.get(key);
            if (indexes.has(parent)) group.indexes.add(indexes.get(parent));
            group.indexes.add(indexes.get(id));
        }
        const editionGroups = [];
        for (const { key, parent, indexes:members } of attachments.values()) {
            if (members.size < 2) continue;
            editionGroups.push({ key, members:[...members], label:storedSeriesCatalogue.get(parent).label });
            for (const index of members) componentByIndex.set(index,key);
        }

        const membershipEvidence = records.map((item,index) => {
            const id = IDByIndex.get(index);
            if (!id) return null;
            const catalogue = storedSeriesCatalogue.get(id);
            const metadata = getVerifiedAnimeSeriesMetadata(item);
            const attachment = verifiedSeriesAttachments.get(id);
            const component = componentByIndex.get(index);
            const kind = attachment?.type === "ALTERNATIVE" ? "alternative-edition"
                : attachment ? "satellite"
                : component ? component.startsWith("anilist-editions:") ? "edition-anchor" : "continuation"
                : catalogue ? "catalogue-only" : "identity-only";
            return {
                id, kind, component:component || "", label:catalogue?.label || metadata?.groupTitle || "",
                year:catalogue?.year || metadata?.startDate?.year || legacySeriesYear(item) || null,
                format:catalogue?.format || metadata?.format || legacyFormat(item),
                yearVerified:Boolean(catalogue?.year || metadata?.startDate?.year),
                formatVerified:Boolean(catalogue?.format || metadata?.format),
                season:catalogue?.season || "", part:catalogue?.part || "",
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
        const assigned = assignAnimeSeriesIdentity(records, blocked, { ignoreDeletedClaims:true }).list;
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
        for (const { key, members, mediaIds } of components) {
            const label = mediaIds.map(id => storedSeriesCatalogue.get(id)?.label).find(Boolean);
            for (const index of members) {
                trusted.set(index, { key, label:label || getVerifiedAnimeSeriesMetadata(records[index])?.groupTitle || legacySeriesLabel(records[index]) });
            }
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
            if (candidate) known.set(candidate, index);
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
        // A verified member can independently vouch for one incomplete row.
        // Without one, require two stored records that corroborate each other.
        const verifiedLinks = new Map();
        for (const [id, index] of known) {
            if (counts.get(id) !== 1 || IDByIndex.get(index) !== id) continue;
            const from = records[index];
            for (const {edge} of storedAnimeContinuationEdges(from,id)) {
                const otherId = explicitRelationNodeId(edge), otherIndex = known.get(otherId);
                if (otherIndex === undefined || counts.get(otherId) !== 1
                    || IDByIndex.has(otherIndex)
                    || !legacyRelationConfirms(from, records[otherIndex], id, otherId)) continue;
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
                if (!legacyRelationConfirms(from, to, id, otherId)) continue;
                const reciprocal = legacyRelationConfirms(to, from, otherId, id);
                const label = legacySeriesLabel(from), otherLabel = legacySeriesLabel(to);
                const year = legacySeriesYear(from), otherYear = legacySeriesYear(to);
                const fromSlot = legacyGroupWorkKey(from,groupTitleKey(label),true);
                const toSlot = legacyGroupWorkKey(to,groupTitleKey(otherLabel),true);
                const corroborated = label && groupTitleKey(label) === groupTitleKey(otherLabel)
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
            const usable = members.filter(({ index, work }) => work && !ambiguousLinks.has(index)
                && records[index].seriesMembership?.mode !== "separate"
                && !hasLegacySeriesIdentityConflict(records[index])
                && getAnimeAniListClaims(records[index]).every(id => counts.get(id) === 1));
            const others = usable.filter(member => member.work !== "original");
            const originals = usable.filter(member => member.work === "original");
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
                distinct.push(originals[0]);
            } else if (distinct.length) {
                const firstFollowup = Math.min(...distinct.map(year));
                const earlier = originals.filter(member => year(member) > 0 && year(member) < firstFollowup);
                const explicit = originals.filter(member => member.label && (!firstFollowup || !year(member) || year(member) < firstFollowup));
                const eligible = explicit.length ? explicit : earlier;
                if (eligible.length === 1) distinct.push(eligible[0]);
                else if (eligible.length > 1) needsLegacyNameReview(eligible.map(member => member.index), "有多部同名首作符合舊系列紀錄");
            }
            if (distinct.length < 2 || !distinct.some(member => member.work !== "original")) continue;
            const established = new Set(distinct.map(({ index }) => trusted.get(index)?.key || aliases.get(index)?.key
                || (assigned[index].seriesKeySource === "anilist-relations" ? relationKey(index) : "")).filter(Boolean));
            const confirmed = distinct.filter(({ index }) => IDByIndex.has(index));
            const unsupported = confirmed.filter(({ index }) => !established.has(aliases.get(index)?.key || relationKey(index)));
            const explicitSequence = distinct.every(member => member.label);
            const distinctYears = new Set(distinct.map(year).filter(value => value >= 1900));
            const datedSequence = distinct.every(member => year(member) >= 1900);
            const original = distinct.find(member => member.work === "original");
            if (!explicitSequence && (!datedSequence || distinctYears.size < 2
                || (original && distinct.some(member => year(member) < year(original))))) continue;
            const datedFormats = datedSequence && distinct.every(({ index }) =>
                ANIME_SERIES_FORMATS.has(legacyFormat(records[index])));
            const oldKeys = distinct.map(({ index }) => storedLegacySeriesKey(records[index]));
            const sameStoredKey = oldKeys[0] && oldKeys.every(key => key === oldKeys[0]);
            const storedSequence = datedFormats && explicitSequence && (!established.size || sameStoredKey);
            if (established.size > 1 || confirmed.length > 1 && unsupported.length && !storedSequence) {
                needsLegacyNameReview(distinct.filter(({ index }) => !aliases.has(index)
                    && assigned[index].seriesKeySource !== "anilist-relations").map(({ index }) => index),
                "舊系列欄位尚不能唯一對應同一個系列");
                continue;
            }
            const hash = stableHash(group);
            const legacyKey = groupsByHash.get(hash) === 1 ? `legacy-series:${hash}` : `legacy-group:${group}`;
            const key = [...established][0] || (confirmed.length ? relationKey(confirmed[0].index) : legacyKey);
            const label = original?.label || distinct.find(member => member.label)?.label || "";
            merge(distinct.map(member => member.index), key, "legacy-group", label);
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

    function migrateAnime(item, now = new Date().toISOString()) {
        const currentEpisode = numberOr(item.currentEpisode ?? item.watched, 0);
        const reviewWatched = Math.max(0, numberOr(item.reviewWatched, 0));
        const totalRaw = item.totalEpisodes ?? item.episodes;
        const totalEpisodes = Number.isFinite(Number(totalRaw)) ? Number(totalRaw) : totalRaw || null;
        const platform = item.platform || item.customPlatform || arrayOf(item.streamingLinks).map(link => link?.site).filter(Boolean).join("、");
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
            customPlatform: item.customPlatform || platform || "",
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
        const rawTitle = String(anime?.title || "");
        const trailingYear = rawTitle.match(/\s*[（(]\s*((?:19|20)\d{2})\s*年?\s*[）)]\s*$/u);
        const manual = anime?.titleManuallyEdited === true || anime?.titleSource === "manual" || anime?.manualTitle === true;
        const matchingYear = Boolean(year && trailingYear && Number(trailingYear[1]) === year);
        return {
            title:matchingYear ? rawTitle.slice(0, trailingYear.index).trim() : rawTitle,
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

    function confirmAnimeAniListIdentity(list, localId, snapshot, mediaId, now = new Date().toISOString()) {
        const id = normalizeAniListMediaId(mediaId);
        const rows = arrayOf(list);
        if (!id) return { reason:"invalid-id" };
        const matches = rows.map((item, index) => ({ item, index }))
            .filter(({ item }) => item && String(item.id) === String(localId));
        if (matches.length !== 1) return { reason:"ambiguous-record" };
        const { item, index } = matches[0];
        if (item.deletedAt || item.category === "_deleted" || hasUniqueConfirmedAnimeAniListId(rows, item)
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
        const restored = migrateAnime({ ...original, id:original.id, deletedAt:null, category:original.category === "_deleted" ? "backlog" : original.category, updatedAt:iso(now) }, now);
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
            // This only displays a cover already stored with the same explicit
            // provider ID. It must never qualify a row for a new automatic lookup.
            const sources = [item.source, item.dataSource].filter(hasAniListIdentityValue);
            const explicit = [item.anilistId, item.aniListId].filter(hasAniListIdentityValue);
            if (["legacy-title-year-format", "legacy-work-sourceId"].includes(item.identitySource)
                || !sources.every(isAniListSource) || !explicit.length
                || !explicit.every(value => normalizeAniListMediaId(value) === id)
                || (hasAniListIdentityValue(item.sourceId) && normalizeAniListMediaId(item.sourceId) !== id)) {
                return [];
            }
        }
        return resolvePosterUrls(cover, { httpsOnly:true });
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
            totalVolumes:nullableNumber(entry?.totalVolumes ?? entry?.volumes),
            currentVolume:Math.max(0, numberOr(entry?.currentVolume)),
            rating:entry?.rating ?? null,
            notes:String(entry?.notes ?? entry?.note ?? ""),
            ebookLinks:normalizeEbookLinks(entry?.ebookLinks)
        };
        return {
            ...common,
            mediaType:"manga",
            status:["releasing", "finished", "hiatus", "cancelled", "unknown"].includes(common.status) ? common.status : "unknown",
            currentChapter:Math.max(0, numberOr(entry?.currentChapter)),
            totalChapters:nullableNumber(entry?.totalChapters ?? entry?.chapters),
            currentVolume:Math.max(0, numberOr(entry?.currentVolume)),
            totalVolumes:nullableNumber(entry?.totalVolumes ?? entry?.volumes),
            author:String(entry?.author || ""),
            publisher:String(entry?.publisher || ""),
            serialization:String(entry?.serialization || ""),
            lastChapterAt:entry?.lastChapterAt ? iso(entry.lastChapterAt) : null,
            nextChapterAt:entry?.nextChapterAt ? iso(entry.nextChapterAt) : null,
            reminderEnabled:Boolean(entry?.reminderEnabled),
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
                const index = found.work.mediaEntries.findIndex(entry => String(entry.id) === String(found.entry.id));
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
    function updateMangaProgress(works, mediaId, deltaChapters = 0, deltaVolumes = 0, at = new Date().toISOString()) {
        const next = arrayOf(works).map(work => normalizeWork(work, at));
        let targetWork = null, target = null;
        for (const work of next) { const entry = work.mediaEntries.find(item => item.mediaType === "manga" && String(item.id) === String(mediaId)); if (entry) { targetWork = work; target = entry; break; } }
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
        const manga = normalizeMediaEntry(media, "manga", now.toISOString());
        if (!manga.nextChapterAt) return { known:false, label:"更新時間未知，需人工設定", today:false, thisWeek:false, unread:false };
        const next = new Date(manga.nextChapterAt), weekEnd = new Date(now); weekEnd.setDate(weekEnd.getDate() + 7);
        const todayKey = date => date.toISOString().slice(0, 10);
        const released = next <= now;
        return { known:true, label:released ? "已更新但未閱讀" : todayKey(next) === todayKey(now) ? "今天更新" : next <= weekEnd ? "本週更新" : "已排定", today:todayKey(next) === todayKey(now), thisWeek:next <= weekEnd, unread:released && (!manga.lastReadAt || Date.parse(manga.lastReadAt) < next.getTime()), nextChapterAt:manga.nextChapterAt };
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
            const searchable = normalizeText([work.title, ...work.aliases, ...entries.flatMap(entry => [entry.title, ...entry.aliases, entry.author, entry.publisher])].join(" "));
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
            mangaReminders:works.flatMap(work => arrayOf(work.mediaEntries).filter(entry => entry.mediaType === "manga" && entry.reminderEnabled).map(entry => ({ workId:work.workId, mediaId:entry.id, nextChapterAt:entry.nextChapterAt }))),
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

    function normalizeImportedBackup(input) {
        const value = readBackupJson(input);
        if (Array.isArray(value)) {
            return {
                schemaVersion: 8,
                exportedAt: null,
                [STORAGE_KEY]: value,
                works: [],
                mediaEntries: [],
                [MANGA_HISTORY_KEY]: [],
                eventOverrides: {},
                eventAnimeOverrides:{},
                settings: {},
                watchHistory: [],
                reminders: {},
                preferences: {},
                backupFormat: "舊版純陣列"
            };
        }
        if (!value || typeof value !== "object") throw new Error("備份內容必須是 JSON 物件或陣列");
        if (!Object.prototype.hasOwnProperty.call(value, STORAGE_KEY)) throw new Error(`缺少 ${STORAGE_KEY} 陣列`);
        let anime = value[STORAGE_KEY];
        if (typeof anime === "string") {
            try { anime = JSON.parse(anime); }
            catch { throw new Error(`${STORAGE_KEY} 不是合法的 JSON 陣列字串`); }
        }
        if (!Array.isArray(anime)) throw new Error(`${STORAGE_KEY} 必須是陣列或合法的陣列 JSON 字串`);
        let works = Array.isArray(value.works) ? value.works : [];
        if (!works.length && Array.isArray(value.mediaEntries)) {
            const grouped = new Map();
            value.mediaEntries.forEach(entry => {
                const workId = String(entry?.workId || ""); if (!workId) return;
                if (!grouped.has(workId)) grouped.set(workId, { workId, title:entry.title, aliases:entry.aliases, mediaEntries:[] });
                grouped.get(workId).mediaEntries.push(entry);
            });
            works = [...grouped.values()];
        }
        return {
            ...value,
            schemaVersion: value.schemaVersion ?? 8,
            exportedAt: value.exportedAt || null,
            [STORAGE_KEY]: anime,
            works,
            mediaEntries:Array.isArray(value.mediaEntries) ? value.mediaEntries : [],
            [MANGA_HISTORY_KEY]:Array.isArray(value[MANGA_HISTORY_KEY]) ? value[MANGA_HISTORY_KEY] : [],
            eventOverrides: value.eventOverrides && typeof value.eventOverrides === "object" && !Array.isArray(value.eventOverrides) ? value.eventOverrides : {},
            eventAnimeOverrides:value.eventAnimeOverrides && typeof value.eventAnimeOverrides === "object" && !Array.isArray(value.eventAnimeOverrides) ? value.eventAnimeOverrides : {},
            settings: value.settings && typeof value.settings === "object" && !Array.isArray(value.settings) ? value.settings : {},
            watchHistory: Array.isArray(value.watchHistory) ? value.watchHistory : [],
            reminders: value.reminders && typeof value.reminders === "object" ? value.reminders : {},
            preferences: value.preferences && typeof value.preferences === "object" ? value.preferences : {},
            backupFormat: "完整備份"
        };
    }

    const isBackupRecord = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
    const hasBackupField = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
    const backupId = id => typeof id === "string" && id.trim() ? id : Number.isSafeInteger(id) ? String(id) : "";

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
                if (hasBackupField(work, "mediaEntries")) checkRecords("works.mediaEntries", work.mediaEntries);
            }
        }
        const normalized = normalizeImportedBackup(value);
        const records = normalized[STORAGE_KEY];
        checkRecords(STORAGE_KEY, records);
        const hasWatchHistory = wrapped && (hasBackupField(value, "watchHistory") || hasBackupField(value, HISTORY_KEY));
        if (hasWatchHistory && !hasBackupField(value, "watchHistory")) normalized.watchHistory = value[HISTORY_KEY];
        const mediaEntries = normalized.works.flatMap(work => arrayOf(work.mediaEntries));
        const ids = records.map(record => backupId(record.id)).filter(Boolean);
        const distinctIdCount = new Set(ids).size;
        return { normalized, preview:{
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
            workCount:normalized.works.length,
            mangaCount:mediaEntries.filter(entry => entry.mediaType === "manga").length,
            mangaHistoryCount:normalized[MANGA_HISTORY_KEY].length,
            overrideCount:Object.keys(normalized.eventOverrides).length,
            historyCount:normalized.watchHistory.length,
            requiresEmptyConfirmation:records.length === 0 && normalized.works.length === 0
        } };
    }

    function validateBackup(value) {
        try { return { valid:true, ...inspectAnimeBackup(value) }; }
        catch (error) { return { valid:false, error:error.message }; }
    }

    function verifyAnimeBackup(value) {
        try { return { valid:true, preview:inspectAnimeBackup(value).preview }; }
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

    function mergeWorks(local, incoming) {
        const map = new Map(arrayOf(local).map(work => { const normalized=normalizeWork(work); return [String(normalized.workId), normalized]; }));
        arrayOf(incoming).map(work => normalizeWork(work)).forEach(remote => {
            const current = map.get(String(remote.workId));
            if (!current) { map.set(String(remote.workId), remote); return; }
            const media = new Map(current.mediaEntries.map(entry => [String(entry.id), entry]));
            remote.mediaEntries.forEach(entry => {
                const sourceMatches = entry.mediaType === "anime" ? []
                    : [...media.values()].filter(item => sameWorkMediaSource(entry, item));
                const old = media.get(String(entry.id)) || (sourceMatches.length === 1 ? sourceMatches[0] : null);
                if (!old) { media.set(String(entry.id), entry); return; }
                if (old.relationLocked && !entry.relationLocked) return;
                if (Date.parse(entry.updatedAt) >= Date.parse(old.updatedAt)) media.set(String(old.id), { ...old, ...entry, id:old.id });
            });
            const newer = Date.parse(remote.updatedAt) >= Date.parse(current.updatedAt) ? remote : current;
            map.set(String(current.workId), normalizeWork({ ...current, ...newer, workId:current.workId, aliases:[...new Set([...current.aliases, ...remote.aliases])], mediaEntries:[...media.values()] }));
        });
        return [...map.values()];
    }

    function importBackup(current, backup, mode = "merge") {
        const { normalized } = inspectAnimeBackup(backup);
        const incomingRecovery = recoverLegacyAnimeIdentities(normalized[STORAGE_KEY], normalized, normalized.exportedAt || new Date().toISOString());
        const currentRecovery = recoverLegacyAnimeIdentities(current.animeList, current, new Date().toISOString());
        const incoming = migrateList(incomingRecovery.list);
        const currentAnime = migrateList(currentRecovery.list);
        const incomingWorks = migrateWorks(incoming, normalized.works);
        const result = {
            animeList: mode === "replace" ? incoming : mergeById(currentAnime, incoming),
            works:mode === "replace" ? incomingWorks : mergeWorks(migrateWorks(currentAnime, current.works || []), incomingWorks),
            mangaReadHistory:mode === "replace" ? normalized[MANGA_HISTORY_KEY] : mergeImportedHistory(current.mangaReadHistory, normalized[MANGA_HISTORY_KEY]),
            eventOverrides: mode === "replace" ? normalized.eventOverrides : { ...(current.eventOverrides || {}), ...normalized.eventOverrides },
            eventAnimeOverrides:mode === "replace" ? normalized.eventAnimeOverrides : { ...(current.eventAnimeOverrides || {}), ...normalized.eventAnimeOverrides },
            settings: mode === "replace" ? normalized.settings : { ...(current.settings || {}), ...normalized.settings },
            watchHistory: mode === "replace" ? normalized.watchHistory : mergeImportedHistory(current.watchHistory, normalized.watchHistory),
            reminders: { ...(mode === "replace" ? {} : current.reminders), ...normalized.reminders },
            preferences: { ...(mode === "replace" ? {} : current.preferences), ...normalized.preferences },
            importedAnimeCount: incoming.length,
            importedWorkCount:incomingWorks.length,
            backupFormat: normalized.backupFormat,
            legacyIdentityRecoveryCount:incomingRecovery.recoveredCount + (mode === "replace" ? 0 : currentRecovery.recoveredCount),
            legacyIdentityRecovery:{ incoming:incomingRecovery.report, current:currentRecovery.report }
        };
        const reconciled = reconcileExistingAnimeDuplicates(result.animeList, result, { preserveAmbiguous:true });
        return { ...result, ...reconciled.state, animeList:reconciled.list, duplicateMergeCount:reconciled.mergedCount };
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
            [[item.nextEpisodeAt, "episode", "下一集"], [item.releaseDate, "movie", "上映"], [item.nextSeasonDate, "season", "新一季"]].forEach(([date, type, label]) => { if (date) items.push({ date: iso(date).slice(0, 10), type, label, title: item.title, animeId: item.id }); });
        });
        arrayOf(events).forEach(event => {
            if (event.eventStartDate) items.push({ date: event.eventStartDate, type: "event-start", label: "活動開始", title: event.title, eventId: event.id });
            if (event.eventEndDate) items.push({ date: event.eventEndDate, type: "event-end", label: "活動結束", title: event.title, eventId: event.id });
        });
        return items.sort((a, b) => a.date.localeCompare(b.date));
    }

    function normalizeEventTitle(value) { return normalizeText(String(value || "").replace(/20\d{2}/g, "")); }
    function duplicateEventKey(event) {
        const title = normalizeEventTitle(event.title);
        const date = event.eventStartDate || "";
        const place = normalizeText(event.address || event.venue || event.venueName || "");
        const url = String(event.url || "").replace(/\?.*$/, "");
        return { title, date, place, url };
    }
    function areDuplicateEvents(a, b) {
        const A = duplicateEventKey(a), B = duplicateEventKey(b);
        const dateGap = A.date && B.date ? Math.abs(Date.parse(A.date) - Date.parse(B.date)) / 86400000 : Infinity;
        return Boolean((A.url && A.url === B.url) || (A.title && A.title === B.title && dateGap <= 3 && (!A.place || !B.place || A.place === B.place)));
    }
    function mergeDuplicateEvents(events) {
        const groups = [];
        arrayOf(events).forEach(event => {
            const group = groups.find(candidate => areDuplicateEvents(candidate.primary, event));
            if (group) group.sources.push(event); else groups.push({ primary: event, sources: [event] });
        });
        return groups.map(group => ({ ...group.primary, duplicateSources: group.sources.map(x => ({ title: x.title, url: x.url, source: x.source })).filter((x, i, all) => all.findIndex(y => y.url === x.url) === i), duplicateCount: group.sources.length }));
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
        migrateList, getAnimeTitlePresentation, getAnimeAniListIdentity, normalizeAniListMediaId,
        getConfirmedAnimeAniListId, hasUniqueConfirmedAnimeAniListId, getAnimeAniListClaims,
        animeAniListIdentitySnapshot, confirmAnimeAniListIdentity, recoverLegacyAnimeIdentities,
        collectActiveAnimeAniListIds, legacyAnimeIdentityKey, isConservativeLegacyShadowMatch,
        describeAnimeIdentity, reconcileExistingAnimeDuplicates, ensureUniqueLocalAnimeIds, findAnimeRecordIndex,
        remapAnimeAuxiliaryState, updateAnimeTitleById, moveAnimeCategoryById,
        shouldDiscoverSequelAfterCategoryMove, markAnimeDeletedById, restoreAnimeById, removeAnimeIdFromOverrides,
        pruneAnimeIdOverrides, cleanupAnimeAuxiliaryState, captureAnimeAuxiliaryState, restoreAnimeAuxiliaryState,
        createCompactDeleteUndo, runAnimeDeleteTransaction, restoreDeleteUndoState, isStorageQuotaError,
        normalizeMediaEntry, normalizeWork, migrateWorks, createStandaloneWork, addMediaEntry,
        detectMangaCandidates, updateMangaProgress, commitMangaProgress, mangaUpdateInfo, adaptationProgress,
        mangaStats, searchWorks, normalizeEbookLinks, validHttpUrl, resolvePosterUrl, resolvePosterUrls,
        getStoredAniListPosterUrls, getAnimePosterCandidates, mergeWorks, normalizeThemeSong, normalizeThemeSongs,
        parseThemeSongText, normalizeSongTitle, normalizeArtistName, extractSpotifyTrackId,
        calculateSpotifyMatchScore, selectSpotifyMatch, isSpecialMediaType, mergeThemeSongs, createWatchRecord,
        createReviewWatchRecord, getNormalAnimeProgress, isAnimeCurrentlyWatching, correctAnimeDetailProgress,
        updateAnimeProgress, commitAnimeProgress, updateAnimeReviewProgress, commitAnimeReviewProgress,
        createBackup, normalizeImportedBackup, validateBackup, verifyAnimeBackup, importBackup, mergeById,
        searchFilterSort, matchesAnimeFilters, applyBatch, watchStats, resetWatchStatistics, restoreWatchStatistics, calendarItems,
        areDuplicateEvents, mergeDuplicateEvents, matchEventToAnime, filterEventsForAnime, mergeCloudPayload,
        pruneTombstones, purgeExpiredTombstones, shouldCacheRequest, normalizeText, toTraditionalChinese,
        hasManualAnimeTitle, isSafeAnimeSeriesRelation, buildVerifiedAnimeSeriesMetadata,
        getVerifiedAnimeSeriesMetadata, getAnimeSeriesMetadataReview, applyConfirmedAnimeSeriesMetadata,
        compareAnimeSeriesRelease, buildAnimeSeriesIdentity, assignAnimeSeriesIdentity, getAnimeSeriesKey,
        projectAnimeSeries, describeAnimeSeriesProjection, configureAnimeContinuationEvidence, getAnimeSeriesDisplayLabel, getAnimeSeriesSuggestions,
        animeSeriesMemberStamp, prepareAnimeSeriesMembership
    };
});
