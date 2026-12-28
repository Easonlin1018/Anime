(async function () {
    "use strict";
    if (window.animeUiReady) await window.animeUiReady;
    const V = window.AnimeTrackerV11;
    if (!V) return;
    const CACHE_KEY = "anime_theme_lookup_cache_v1";
    const UNDO_KEY = "anime_theme_last_undo_v1";
    const ANIMETHEMES = "https://api.animethemes.moe";
    const ANISONGDB = "https://anisongdb.com";
    const APPLE_MUSIC_METADATA = "https://itunes.apple.com";
    const JIKAN = "https://api.jikan.moe/v4";
    const ANIMETHEMES_NEGATIVE_TTL = 6 * 60 * 60 * 1000;
    const NATIVE_TITLE_POSITIVE_TTL = 30 * 86400000;
    const NATIVE_TITLE_NEGATIVE_TTL = 6 * 60 * 60 * 1000;
    const JIKAN_RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
    const JIKAN_RETRY_DELAYS = [800, 1600];
    const MAX_RETRY_AFTER_MS = 5000;
    let currentAnime = null, currentContainer = null, controller = null, searchTimer = null, lookupGeneration = 0;
    const candidatesBySong = new Map();
    const automaticLookupAttempts = new Set();
    const readStored = key => window.getAnimeStartupStoredItem ? window.getAnimeStartupStoredItem(key) : localStorage.getItem(key);
    const cache = (() => { try { return JSON.parse(readStored(CACHE_KEY) || "{}") || {}; } catch { return {}; } })();
    const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = String(text); return node; };
    const button = (text, action) => { const node = element("button", "", text); node.type = "button"; node.addEventListener("click", action); return node; };
    const safeUrl = value => { try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; } catch { return ""; } };
    function saveCache() {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return false;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); return true; }
        catch { return false; }
    }
    const ttlFor = anime => /FINISHED|completed/i.test(`${anime.status} ${anime.category}`) ? 30 * 86400000 : /NOT_YET|waiting/i.test(`${anime.status} ${anime.category}`) ? 86400000 : 3 * 86400000;
    function cachedEntry(key) {
        const item = cache[key];
        return item && Date.now() - item.queriedAt < item.ttl ? { hit:true, value:item.value } : { hit:false, value:null };
    }
    function cached(key) { const entry = cachedEntry(key); return entry.hit ? entry.value : null; }
    function putCache(key, value, ttl) { cache[key] = { value, queriedAt: Date.now(), ttl }; saveCache(); }
    function abortPending() { clearTimeout(searchTimer); controller?.abort(); controller = null; lookupGeneration++; }
    function abortError() { const error = new Error("Aborted"); error.name = "AbortError"; return error; }
    function parseRetryAfterMs(response, now = Date.now()) {
        const value = String(response?.headers?.get?.("Retry-After") || "").trim();
        if (!value) return null;
        const seconds = Number(value);
        const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Number(now);
        return Number.isFinite(milliseconds) ? Math.min(MAX_RETRY_AFTER_MS, Math.max(0, milliseconds)) : null;
    }
    function waitForRetry(delay, signal) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) return reject(abortError());
            const timer = setTimeout(done, Math.max(0, Number(delay) || 0));
            function done() { signal?.removeEventListener?.("abort", aborted); resolve(); }
            function aborted() { clearTimeout(timer); signal?.removeEventListener?.("abort", aborted); reject(abortError()); }
            signal?.addEventListener?.("abort", aborted, { once:true });
        });
    }
    function ensureRequestCurrent(options = {}) {
        if (options.signal?.aborted || (typeof options.isCurrent === "function" && !options.isCurrent())) throw abortError();
    }
    async function withLookupTimeout(options, milliseconds, request) {
        ensureRequestCurrent(options);
        const controller = new AbortController();
        const parent = options.signal;
        let timer, cancel;
        const interrupted = new Promise((_, reject) => {
            cancel = () => { reject(abortError()); controller.abort(); };
            parent?.addEventListener("abort", cancel, { once:true });
            timer = setTimeout(() => {
                reject(new Error("主題曲資料來源回應逾時"));
                controller.abort();
            }, milliseconds);
        });
        try { return await Promise.race([request({ ...options, signal:controller.signal }), interrupted]); }
        finally { clearTimeout(timer); parent?.removeEventListener("abort", cancel); }
    }
    async function requestJikanJson(url, options = {}) {
        const signal = options.signal;
        const request = options.fetchImpl || fetch;
        const delays = Array.isArray(options.delays) ? options.delays : JIKAN_RETRY_DELAYS;
        const sleep = options.sleep || waitForRetry;
        const onRetry = options.onRetry;
        const requestedRetries = Number(options.maxRetries ?? 2);
        const maxRetries = Number.isFinite(requestedRetries) ? Math.min(2, Math.max(0, Math.floor(requestedRetries))) : 2;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            if (signal?.aborted) throw abortError();
            let response;
            try {
                response = await request(url, { signal, headers:{ Accept:"application/json" } });
            } catch (error) {
                if (error?.name === "AbortError" || signal?.aborted) throw abortError();
                if (attempt >= maxRetries) throw error;
                const retry = attempt + 1, delay = Number(delays[attempt] ?? 0);
                try { onRetry?.({ retry, maxRetries, status:0, delay, error }); } catch {}
                await sleep(delay, signal);
                continue;
            }
            if (response.ok) {
                const data = await response.json();
                ensureRequestCurrent(options);
                return data;
            }
            const error = new Error(`主題曲資料來源 HTTP ${response.status}`);
            error.status = response.status;
            if (!JIKAN_RETRYABLE_STATUSES.has(Number(response.status)) || attempt >= maxRetries) throw error;
            const retry = attempt + 1;
            const retryAfter = Number(response.status) === 429 ? parseRetryAfterMs(response, options.now?.() ?? Date.now()) : null;
            const delay = retryAfter ?? Number(delays[attempt] ?? 0);
            try { onRetry?.({ retry, maxRetries, status:Number(response.status), delay, error }); } catch {}
            await sleep(delay, signal);
        }
        throw new Error("主題曲資料來源重試失敗");
    }
    async function fetchJikanJson(url, options = {}) {
        return requestJikanJson(url, {
            ...options,
            onRetry:options.onRetry || (({ retry, maxRetries }) => setStatus(`主題曲資料來源暫時無回應，正在重試（${retry}/${maxRetries}）…`))
        });
    }
    function providerError(message, details = {}) {
        const error = new Error(message);
        Object.assign(error, { provider:"AnimeThemes", ...details });
        return error;
    }
    function nativeTitleError(message, details = {}) {
        const error = new Error(message);
        Object.assign(error, { provider:"Apple Music JP", ...details });
        return error;
    }
    function hasJapaneseTitle(value) {
        return /[\u3040-\u30ff\u3400-\u9fff]/u.test(String(value || ""));
    }
    function nativeTitleCacheKey(song) {
        return `native-title:${encodeURIComponent(V.normalizeSongTitle(song?.title))}:${encodeURIComponent(V.normalizeArtistName(song?.artist))}`;
    }
    function appleMusicSearchUrl(term, attribute = "") {
        const params = new URLSearchParams({ term:String(term || ""), country:"JP", media:"music", entity:"song", limit:"10", lang:"ja_jp" });
        if (attribute) params.set("attribute", attribute);
        return `${APPLE_MUSIC_METADATA}/search?${params}`;
    }
    function appleMusicLookupUrl(trackId) {
        const params = new URLSearchParams({ id:String(trackId), country:"JP", entity:"song", lang:"ja_jp" });
        return `${APPLE_MUSIC_METADATA}/lookup?${params}`;
    }
    async function requestNativeTitleJson(url, options = {}) {
        ensureRequestCurrent(options);
        let response;
        try {
            response = await (options.nativeTitleFetchImpl || fetch)(url, { signal:options.signal, headers:{ Accept:"application/json" } });
        } catch (error) {
            if (error?.name === "AbortError" || options.signal?.aborted) throw abortError();
            throw nativeTitleError("歌曲原名資料來源網路錯誤", { cause:error, transient:true });
        }
        if (!response.ok) throw nativeTitleError(`歌曲原名資料來源 HTTP ${response.status}`, { status:Number(response.status), transient:[429, 500, 502, 503, 504].includes(Number(response.status)) });
        let data;
        try { data = await response.json(); }
        catch (error) { throw nativeTitleError("歌曲原名資料格式錯誤", { cause:error, malformed:true }); }
        ensureRequestCurrent(options);
        if (!data || typeof data !== "object" || !Array.isArray(data.results) || !Number.isFinite(Number(data.resultCount))) {
            throw nativeTitleError("歌曲原名資料結構不符合預期", { malformed:true });
        }
        return data;
    }
    function putNativeTitleCache(key, value, ttl) {
        try { putCache(key, value, ttl); } catch {}
    }
    function topAppleTrack(payload) {
        const item = payload?.results?.[0];
        return item && String(item.trackId || "") && String(item.trackName || "").trim() ? item : null;
    }
    async function lookupNativeThemeSongTitle(song, options = {}) {
        if (!song || song.manuallyCorrected || !String(song.title || "").trim()) return { song, skipped:true };
        if (hasJapaneseTitle(song.title)) return { song:{ ...song, nativeTitle:String(song.title).trim() }, matched:true, local:true };
        if (!String(song.artist || "").trim()) return { song, skipped:true, reason:"missing-artist" };
        const key = nativeTitleCacheKey(song), old = cachedEntry(key);
        if (old.hit) {
            if (old.value?.kind !== "native-title") return { song, matched:false, cached:true, reason:old.value?.reason || "not-found" };
            return { song:{ ...song, nativeTitle:old.value.nativeTitle, nativeTitleSource:"Apple Music JP", nativeTitleTrackId:String(old.value.trackId), nativeTitleSourceUrl:safeUrl(old.value.sourceUrl) }, matched:true, cached:true };
        }
        const combined = `${song.title} ${song.artist}`.trim();
        let payloads;
        try {
            payloads = await Promise.all([
                requestNativeTitleJson(appleMusicSearchUrl(combined), options),
                requestNativeTitleJson(appleMusicSearchUrl(song.title, "songTerm"), options),
                requestNativeTitleJson(appleMusicSearchUrl(song.artist, "artistTerm"), options)
            ]);
        } catch (error) {
            if (error?.name === "AbortError") throw error;
            options.onNativeTitleFailure?.({ song, error });
            return { song, matched:false, failure:error };
        }
        const tops = payloads.map(topAppleTrack), ids = new Set(tops.filter(Boolean).map(item => String(item.trackId)));
        if (tops.some(item => !item) || ids.size !== 1) {
            ensureRequestCurrent(options);
            putNativeTitleCache(key, { kind:"not-found", reason:"ambiguous" }, NATIVE_TITLE_NEGATIVE_TTL);
            return { song, matched:false, reason:"ambiguous" };
        }
        const candidate = tops[0], trackId = String(candidate.trackId), nativeTitle = String(candidate.trackName || "").trim();
        if (!hasJapaneseTitle(nativeTitle)) {
            ensureRequestCurrent(options);
            putNativeTitleCache(key, { kind:"not-found", reason:"official-latin", trackId }, NATIVE_TITLE_NEGATIVE_TTL);
            return { song, matched:false, reason:"official-latin", trackId };
        }
        let lookup;
        try { lookup = await requestNativeTitleJson(appleMusicLookupUrl(trackId), options); }
        catch (error) {
            if (error?.name === "AbortError") throw error;
            options.onNativeTitleFailure?.({ song, error });
            return { song, matched:false, failure:error };
        }
        const verified = lookup.results.find(item => String(item?.trackId || "") === trackId);
        if (!verified || String(verified.trackName || "").trim() !== nativeTitle) {
            ensureRequestCurrent(options);
            putNativeTitleCache(key, { kind:"not-found", reason:"lookup-mismatch" }, NATIVE_TITLE_NEGATIVE_TTL);
            return { song, matched:false, reason:"lookup-mismatch" };
        }
        const value = { kind:"native-title", nativeTitle, trackId, sourceUrl:safeUrl(verified.trackViewUrl || candidate.trackViewUrl) };
        ensureRequestCurrent(options);
        putNativeTitleCache(key, value, NATIVE_TITLE_POSITIVE_TTL);
        return { song:{ ...song, nativeTitle, nativeTitleSource:"Apple Music JP", nativeTitleTrackId:trackId, nativeTitleSourceUrl:value.sourceUrl }, matched:true, trackId };
    }
    async function enrichThemeSongsWithNativeTitles(groups, options = {}) {
        const normalized = V.normalizeThemeSongs(groups);
        const enriched = { openings:normalized.openings.slice(), endings:normalized.endings.slice() };
        try {
            await withLookupTimeout(options, 2000, async bounded => {
                for (const key of ["openings", "endings"]) {
                    for (const [index, song] of normalized[key].entries()) {
                        const result = await lookupNativeThemeSongTitle(song, bounded);
                        ensureRequestCurrent(bounded);
                        enriched[key][index] = result.song || song;
                    }
                }
            });
        } catch (error) {
            if (error.name === "AbortError") throw error;
        }
        ensureRequestCurrent(options);
        return V.normalizeThemeSongs(enriched);
    }
    async function requestAnimeThemesJson(url, options = {}) {
        const signal = options.signal;
        if (signal?.aborted) throw abortError();
        let response;
        try {
            response = await (options.fetchImpl || fetch)(url, { signal, headers:{ Accept:"application/json" } });
        } catch (error) {
            if (error?.name === "AbortError" || signal?.aborted) throw abortError();
            throw providerError("AnimeThemes 網路請求失敗", { cause:error, transient:true });
        }
        if (response.status === 404) { ensureRequestCurrent(options); return { notFound:true, status:404, data:null }; }
        if (!response.ok) throw providerError(`AnimeThemes HTTP ${response.status}`, { status:Number(response.status), transient:[429, 500, 502, 503, 504].includes(Number(response.status)) });
        let data;
        try { data = await response.json(); }
        catch (error) { throw providerError("AnimeThemes 回應格式錯誤", { cause:error, malformed:true }); }
        ensureRequestCurrent(options);
        if (!data || typeof data !== "object" || !Array.isArray(data.anime)) throw providerError("AnimeThemes 回應結構不符合預期", { malformed:true });
        return { notFound:false, status:Number(response.status), data };
    }
    function animeThemesSequence(theme, fallback) {
        const native = Number(theme?.sequence);
        if (Number.isSafeInteger(native) && native > 0) return native;
        const slug = String(theme?.slug || "").match(/(?:OP|ED)\s*(\d+)/i);
        return slug ? Number(slug[1]) : fallback;
    }
    function normalizeAnimeThemesSongs(payload, at = new Date().toISOString(), anilistId = "") {
        if (!payload || typeof payload !== "object" || !Array.isArray(payload.anime)) throw providerError("AnimeThemes 回應結構不符合預期", { malformed:true });
        const matches = anilistId ? payload.anime.filter(row => Array.isArray(row?.resources) && row.resources.some(resource =>
            resource?.site === "AniList" && V.normalizeAniListMediaId(resource.external_id) === anilistId
        )) : payload.anime;
        if (anilistId && payload.anime.length && matches.length !== 1) {
            throw providerError("AnimeThemes 回傳的作品與指定 ID 不符", { malformed:true });
        }
        const anime = matches[0] || null;
        if (!anime) return { anime:null, songs:{ openings:[], endings:[] }, themeCount:0 };
        if (!Array.isArray(anime.animethemes)) throw providerError("AnimeThemes 主題曲結構不符合預期", { malformed:true });
        const groups = { openings:[], endings:[] }, sequenceCounts = { OP:0, ED:0 };
        anime.animethemes.forEach(theme => {
            const type = String(theme?.type || "").toUpperCase();
            if (!Object.prototype.hasOwnProperty.call(sequenceCounts, type)) return;
            const song = theme?.song;
            if (!song || typeof song !== "object" || !String(song.title || "").trim()) return;
            sequenceCounts[type]++;
            const artists = Array.isArray(song.artists) ? song.artists.map(artist => String(artist?.name || "").trim()).filter(Boolean) : [];
            const normalized = V.normalizeThemeSong({
                type,
                sequence:animeThemesSequence(theme, sequenceCounts[type]),
                title:String(song.title).trim(),
                artist:artists.join("、"),
                sourceName:"AnimeThemes",
                sourceUrl:"",
                updatedAt:at
            }, type, sequenceCounts[type] - 1);
            groups[type === "OP" ? "openings" : "endings"].push(normalized);
        });
        return { anime, songs:V.normalizeThemeSongs(groups), themeCount:anime.animethemes.length };
    }
    function animeThemesUrl(anilistId) {
        const params = new URLSearchParams({
            "filter[has]":"resources",
            "filter[site]":"AniList",
            "filter[external_id]":String(anilistId),
            include:"resources,animethemes.song.artists"
        });
        return `${ANIMETHEMES}/anime?${params}`;
    }
    async function fetchAnimeThemesThemeSongs(anime, options = {}) {
        ensureRequestCurrent(options);
        const anilistId = directAniListId(anime);
        if (!anilistId) return { provider:"AnimeThemes", skipped:true, reason:"missing-anilist-id", selected:false, songs:null };
        const malId = knownMalId(anime);
        const checkMalLinks = ids => {
            if (malId && ids?.some(id => V.normalizeAniListMediaId(id) !== malId)) {
                throw providerError("AnimeThemes 回傳的 MyAnimeList ID 不一致", { identityConflict:true });
            }
        };
        const key = `animethemes:v2:${anilistId}`, old = cachedEntry(key);
        if (old.hit) {
            checkMalLinks(old.value?.linkedMalIds);
            if (old.value?.kind !== "songs") return { provider:"AnimeThemes", selected:false, notFound:true, cached:true, anilistId, songs:null };
            const songs = await enrichThemeSongsWithNativeTitles(old.value.songs, options);
            return { provider:"AnimeThemes", selected:true, cached:true, anilistId, ...old.value, songs };
        }
        const response = await withLookupTimeout(options, 3500, bounded => requestAnimeThemesJson(animeThemesUrl(anilistId), bounded));
        if (response.notFound || !response.data.anime.length) {
            putCache(key, { kind:"not-found" }, ANIMETHEMES_NEGATIVE_TTL);
            return { provider:"AnimeThemes", selected:false, notFound:true, anilistId, songs:null };
        }
        const normalized = normalizeAnimeThemesSongs(response.data, options.now?.() || new Date().toISOString(), anilistId);
        const linkedMalIds = normalized.anime.resources.filter(resource => resource?.site === "MyAnimeList").map(resource => resource.external_id);
        checkMalLinks(linkedMalIds);
        ensureRequestCurrent(options);
        if (!normalized.songs.openings.length && !normalized.songs.endings.length) {
            putCache(key, { kind:"no-themes", animeTitle:normalized.anime?.name || "", linkedMalIds }, ANIMETHEMES_NEGATIVE_TTL);
            return { provider:"AnimeThemes", selected:false, notFound:true, anilistId, animeTitle:normalized.anime?.name || "", themeCount:normalized.themeCount, songs:null };
        }
        const songs = await enrichThemeSongsWithNativeTitles(normalized.songs, options);
        const value = { kind:"songs", songs, animeTitle:normalized.anime?.name || "", themeCount:normalized.themeCount, linkedMalIds };
        putCache(key, value, ttlFor(anime));
        return { provider:"AnimeThemes", selected:true, anilistId, ...value };
    }
    function directAniListId(anime) {
        if (!anime) return "";
        const confirmed = V.getConfirmedAnimeAniListId(anime);
        if (confirmed) return confirmed;
        if (anime.identitySource === "legacy-title-year-format"
            || [anime.source, anime.dataSource].some(source => source && String(source).trim().toLowerCase() !== "anilist")) return "";
        const identity = V.normalizeAniListMediaId(V.getAnimeAniListIdentity(anime));
        if (![anime.anilistId, anime.aniListId].some(value => V.normalizeAniListMediaId(value))) return "";
        const explicit = [anime.anilistId, anime.aniListId, anime.sourceId].filter(value => value != null && value !== "");
        return identity && explicit.every(value => V.normalizeAniListMediaId(value) === identity) ? identity : "";
    }
    function knownMalId(anime) {
        const claimed = [...new Set([anime?.idMal, anime?.externalIds?.malId].map(V.normalizeAniListMediaId).filter(Boolean))];
        return claimed.length === 1 ? claimed[0] : "";
    }
    function animeSourceTitles(anime) {
        return [anime.anilistTitles?.romaji, anime.anilistTitles?.native, anime.anilistTitles?.english, anime.titleJapanese, anime.titleEnglish]
            .filter(value => typeof value === "string" && value.trim());
    }
    async function fetchAnisongDbThemeSongs(anime, lookup, options) {
        const { field, id, requiresTitleCheck = false, expectedOtherId = "" } = lookup;
        const provider = "AnisongDB";
        const key = `anisongdb:${field}:${id}`;
        const old = cachedEntry(key);
        const songs = await withLookupTimeout(options, 4500, async bounded => {
            let rows = old.value;
            if (!old.hit) {
                const response = await (options.fetchImpl || fetch)(`${ANISONGDB}/api/${field}_ids_request`, {
                    method:"POST", signal:bounded.signal,
                    headers:{ Accept:"application/json", "Content-Type":"application/json" },
                    body:JSON.stringify({ [`${field}_ids`]:[Number(id)] })
                });
                if (!response.ok) throw new Error(`AnisongDB HTTP ${response.status}`);
                const payload = await response.json();
                if (!Array.isArray(payload)) throw new Error("AnisongDB 回應結構不符合預期");
                rows = payload.map(row => ({
                    linked_ids:{ anilist:row?.linked_ids?.anilist, myanimelist:row?.linked_ids?.myanimelist },
                    animeJPName:row?.animeJPName, animeENName:row?.animeENName, animeVintage:row?.animeVintage, animeType:row?.animeType,
                    songType:row?.songType, songName:row?.songName, songArtist:row?.songArtist, isDub:row?.isDub, isRebroadcast:row?.isRebroadcast
                }));
            }
            ensureRequestCurrent(bounded);
            if (!Array.isArray(rows)) throw new Error("AnisongDB 回應結構不符合預期");
            const linkedField = field === "anilist" ? field : "myanimelist";
            const otherField = field === "anilist" ? "myanimelist" : "anilist";
            const matching = rows.filter(row => V.normalizeAniListMediaId(row?.linked_ids?.[linkedField]) === id);
            if (rows.length && !matching.length) throw new Error("AnisongDB 回傳的作品與指定 ID 不符");
            if (expectedOtherId && matching.some(row => {
                const link = V.normalizeAniListMediaId(row.linked_ids[otherField]);
                return field === "mal" ? link !== expectedOtherId : link && link !== expectedOtherId;
            })) {
                const error = new Error("主題曲資料來源的作品 ID 不一致");
                error.identityConflict = true;
                throw error;
            }
            const groups = { openings:[], endings:[] };
            for (const row of matching) {
                if (row.isDub || row.isRebroadcast) continue;
                if (requiresTitleCheck && !legacySongSourceMatches(anime, row)) continue;
                const kind = String(row.songType || "").match(/^(opening|ending)(?:\s+([1-9]\d*))?$/i);
                if (!kind) continue;
                const title = typeof row.songName === "string" ? row.songName.trim() : "";
                if (!title) throw new Error("AnisongDB 回傳的歌曲缺少名稱");
                const type = kind[1].toLowerCase() === "opening" ? "OP" : "ED";
                const group = type === "OP" ? groups.openings : groups.endings;
                group.push({
                    type, sequence:Number(kind[2]) || group.length + 1, title,
                    artist:typeof row.songArtist === "string" ? row.songArtist.trim() : "",
                    sourceName:provider, sourceUrl:ANISONGDB, updatedAt:new Date().toISOString()
                });
            }
            if (!old.hit) putCache(key, matching, matching.length ? ttlFor(anime) : ANIMETHEMES_NEGATIVE_TTL);
            return V.normalizeThemeSongs(groups);
        });
        if (!songs.openings.length && !songs.endings.length) return { provider, selected:false, songs:null };
        return { provider, selected:true, songs:await enrichThemeSongsWithNativeTitles(songs, options) };
    }
    function comparableMediaType(value) {
        const format = String(value || "").trim().toUpperCase().replace(/[ -]+/g, "_");
        return { TV_SHORT:"TV", SHORT:"TV", MUSIC_VIDEO:"MUSIC", TV_SPECIAL:"SPECIAL" }[format] || format;
    }
    function mediaType(anime) {
        const format = comparableMediaType(anime.format || anime.mediaType || anime.type);
        return format === "ANIME" ? "" : format;
    }
    function animeYear(value) { return Number(String(value || "").match(/\b(?:19|20)\d{2}\b/)?.[0]) || 0; }
    function legacySongSourceMatches(anime, row) {
        const year = animeYear(anime.startDate?.year || anime.year), providerYear = animeYear(row.animeVintage);
        const format = mediaType(anime), providerFormat = comparableMediaType(row.animeType);
        if ((year && year !== providerYear) || (format && format !== providerFormat) || (!year && !format)) return false;
        return Boolean(V.getAnimeCoverRecoveryTitle(anime, {
            title:{ romaji:row.animeJPName, english:row.animeENName },
            startDate:{ year:providerYear }
        }));
    }
    function candidateScore(anime, candidate, sourceTitles, displayTitles) {
        const names = [candidate.title, candidate.title_english, candidate.title_japanese, ...(candidate.title_synonyms || [])].map(V.normalizeText);
        const candidateYear = animeYear(candidate.year || candidate.aired?.prop?.from?.year || candidate.aired?.from);
        const years = [...new Set([anime.startDate?.year, anime.year].map(animeYear).filter(Boolean))];
        const year = years[0];
        const format = mediaType(anime), candidateFormat = comparableMediaType(candidate.type);
        if (years.length > 1 || (year && candidateYear && year !== candidateYear) || (format && candidateFormat && format !== candidateFormat)
            || (anime.totalEpisodes > 0 && candidate.episodes > 0 && Number(anime.totalEpisodes) !== Number(candidate.episodes))) return 0;
        const exact = (sourceTitles.length ? sourceTitles : displayTitles).some(title => names.includes(title));
        if (!exact) return 0;
        return 65 + (year && year === candidateYear ? 15 : 0) + (format && format === candidateFormat ? 15 : 0)
            + (anime.totalEpisodes > 0 && Number(anime.totalEpisodes) === Number(candidate.episodes) ? 5 : 0);
    }
    async function findAnimeThemeSource(anime, options = {}) {
        ensureRequestCurrent(options);
        const malId = knownMalId(anime);
        if (malId) return { selected:{ mal_id:Number(malId) }, candidates:[], confident:true };
        const primaryTitles = [anime.title, ...(Array.isArray(anime.aliases) ? anime.aliases : [])].filter(title => typeof title === "string" && title.trim());
        const providerTitles = animeSourceTitles(anime);
        const queries = [...new Set([...providerTitles, ...primaryTitles])].slice(0, 4);
        const sourceTitles = providerTitles.map(V.normalizeText).filter(Boolean), displayTitles = primaryTitles.map(V.normalizeText).filter(Boolean);
        const key = `source:v2:${anime.id}`, old = cached(key);
        const signature = JSON.stringify([queries, mediaType(anime), anime.year, anime.startDate?.year, anime.totalEpisodes]);
        if (old?.signature === signature) return old.result;
        const found = new Map();
        for (const query of queries) {
            const data = await fetchJikanJson(`${JIKAN}/anime?q=${encodeURIComponent(query)}&limit=5`, options);
            ensureRequestCurrent(options);
            if (!Array.isArray(data?.data)) throw new Error("Jikan 回應結構不符合預期");
            data.data.filter(item => V.normalizeAniListMediaId(item?.mal_id)).forEach(item => found.set(item.mal_id, item));
        }
        const candidates = [...found.values()].map(item => ({ ...item, matchScore:candidateScore(anime, item, sourceTitles, displayTitles) }))
            .sort((a, b) => b.matchScore - a.matchScore);
        const confident = Boolean(candidates[0] && candidates[0].matchScore >= 70 && (!candidates[1] || candidates[0].matchScore - candidates[1].matchScore >= 10));
        const result = { selected: confident ? candidates[0] : null, candidates: candidates.slice(0, 5), confident };
        ensureRequestCurrent(options);
        putCache(key, { signature, result }, confident ? ttlFor(anime) : ANIMETHEMES_NEGATIVE_TTL);
        return result;
    }
    async function fetchJikanThemeSongs(anime, chosenMalId, options = {}) {
        const source = chosenMalId ? { selected: { mal_id: Number(chosenMalId) }, confident: true, candidates: [] } : await findAnimeThemeSource(anime, options);
        if (!source.selected) return source;
        const malId = Number(source.selected.mal_id), key = `themes:v2:${malId}`, old = cached(key);
        if (old) return { ...source, songs:options.skipNativeTitles ? old : await enrichThemeSongsWithNativeTitles(old, options), malId };
        const data = await fetchJikanJson(`${JIKAN}/anime/${malId}/full`, options);
        ensureRequestCurrent(options);
        if (data?.data?.mal_id != null && V.normalizeAniListMediaId(data.data.mal_id) !== String(malId)) {
            throw new Error("Jikan 回傳的作品與指定 ID 不符");
        }
        const theme = data?.data?.theme;
        if (!Array.isArray(theme?.openings) || !Array.isArray(theme?.endings)) throw new Error("Jikan 主題曲結構不符合預期");
        const songs = {
            openings: (theme.openings || []).map((text, index) => ({ ...V.parseThemeSongText(text, "OP", index + 1), sourceName: "MyAnimeList via Jikan", sourceUrl: `https://myanimelist.net/anime/${malId}`, updatedAt: new Date().toISOString() })),
            endings: (theme.endings || []).map((text, index) => ({ ...V.parseThemeSongText(text, "ED", index + 1), sourceName: "MyAnimeList via Jikan", sourceUrl: `https://myanimelist.net/anime/${malId}`, updatedAt: new Date().toISOString() }))
        };
        ensureRequestCurrent(options);
        const enrichedSongs = options.skipNativeTitles ? V.normalizeThemeSongs(songs) : await enrichThemeSongsWithNativeTitles(songs, options);
        ensureRequestCurrent(options);
        putCache(key, enrichedSongs, hasThemeSongData({ themeSongs:enrichedSongs }) ? ttlFor(anime) : ANIMETHEMES_NEGATIVE_TTL);
        return { ...source, songs:enrichedSongs, malId };
    }
    async function fetchAnimeThemeSongs(anime, chosenMalId, options = {}) {
        const failures = [];
        async function attempt(provider, query) {
            try {
                return await query();
            } catch (error) {
                ensureRequestCurrent(options);
                failures.push(error);
                options.onProviderFallback?.({ provider, error });
                return null;
            }
        }
        const anilistId = directAniListId(anime), legacyAniListId = !anilistId && V.getAnimeCoverRecoveryId(anime);
        const sourceAniListId = anilistId || legacyAniListId;
        const malId = V.normalizeAniListMediaId(chosenMalId) || knownMalId(anime);
        const legacyMalId = V.normalizeAniListMediaId(anime.malId);
        let primary = null, exact = null, backup = null, jikan = null;
        if (!chosenMalId && anilistId) {
            primary = await attempt("AnimeThemes", () => fetchAnimeThemesThemeSongs(anime, options));
            if (primary?.selected) return primary;
        }
        if (!chosenMalId && sourceAniListId) {
            exact = await attempt("AnisongDB", () => fetchAnisongDbThemeSongs(anime, {
                field:"anilist", id:sourceAniListId, requiresTitleCheck:!anilistId, expectedOtherId:malId
            }, options));
            if (exact?.selected) return exact;
        }
        if (!failures.some(error => error.identityConflict)) {
            jikan = await attempt("Jikan", () => withLookupTimeout(options, 8000,
                bounded => fetchJikanThemeSongs(anime, chosenMalId, { ...bounded, skipNativeTitles:true })));
            if (hasThemeSongData({ themeSongs:jikan?.songs })) {
                return { ...jikan, provider:"Jikan", songs:await enrichThemeSongsWithNativeTitles(jikan.songs, options) };
            }
        }
        const backupMalId = malId || legacyMalId;
        if (backupMalId) {
            backup = await attempt("AnisongDB", () => fetchAnisongDbThemeSongs(anime, {
                field:"mal", id:backupMalId, expectedOtherId:chosenMalId ? "" : sourceAniListId,
                requiresTitleCheck:Boolean(legacyAniListId || (!sourceAniListId && !malId))
            }, options));
            if (backup?.selected) return backup;
        }
        if (jikan?.candidates?.length && !jikan.selected) return { ...jikan, provider:"Jikan" };
        if (!failures.some(error => error.identityConflict)
            && (primary || (exact && !legacyAniListId) || jikan?.selected || backup || !failures.length)) {
            return { provider:jikan ? "Jikan" : "", selected:false, songs:null };
        }
        const combined = new Error("主題曲資料來源目前無法使用，請稍後再試");
        combined.providerFailures = failures;
        throw combined;
    }
    const renderedThemeState = new WeakMap();
    const themeState = item => JSON.stringify(item.themeSongs ?? { openings:[], endings:[] });
    const isActiveThemeRecord = (item, id) => item && String(item.id) === String(id) && !item.deletedAt && item.category !== "_deleted";
    function themeLookupEvidence(item) {
        return JSON.stringify([V.animeAniListIdentitySnapshot(item), knownMalId(item), item.malId, animeSourceTitles(item),
            item.title, item.aliases, item.startDate, item.year, mediaType(item), item.totalEpisodes ?? item.episodes]);
    }
    function readThemeSnapshot(anime) {
        let rows;
        try { rows = JSON.parse(readStored(V.STORAGE_KEY) || "null"); } catch {}
        if (!Array.isArray(rows)) return null;
        const records = rows.filter(item => isActiveThemeRecord(item, anime.id));
        if (records.length !== 1) return null;
        const item = records[0];
        if (directAniListId(item) !== directAniListId(anime) || V.getAnimeCoverRecoveryId(item) !== V.getAnimeCoverRecoveryId(anime)
            || V.getAnimeAniListIdentity(item) !== V.getAnimeAniListIdentity(anime)
            || knownMalId(item) !== knownMalId(anime) || themeState(item) !== themeState(anime)) return null;
        return { identity:V.animeAniListIdentitySnapshot(item), evidence:themeLookupEvidence(item), songs:themeState(item), record:item };
    }
    function changeThemeSongs(anime, change, { remember = true, undo = false, verifiedLookup = false } = {}) {
        if (!anime) return false;
        const container = currentContainer;
        return window.runAnimeStorageWrite(() => {
            if (currentAnime !== anime || currentContainer !== container) return false;
            const stored = JSON.parse(localStorage.getItem(V.STORAGE_KEY) || "null");
            if (!Array.isArray(stored)) throw Error("無法安全讀取主題曲資料。");
            const matches = stored.map((item,index) => ({ item,index })).filter(({ item }) =>
                isActiveThemeRecord(item, anime.id));
            if (matches.length !== 1) throw Error("作品已變更，請重新開啟詳細資料。");
            const { item, index } = matches[0];
            const snapshot = renderedThemeState.get(anime);
            if (!snapshot || V.animeAniListIdentitySnapshot(item) !== snapshot.identity || themeState(item) !== snapshot.songs
                || (verifiedLookup && themeLookupEvidence(item) !== snapshot.evidence)) {
                throw Error("主題曲已在另一分頁變更，請重新開啟詳細資料。");
            }
            const next = { ...item, themeSongs:V.normalizeThemeSongs(item.themeSongs) };
            if (change(next) === false) return false;
            next.updatedAt = new Date(Math.max(Date.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
            const list = stored.slice();
            list[index] = next;
            const writes = [{ key:V.STORAGE_KEY, value:JSON.stringify(list) }];
            if (undo) writes.push({ key:UNDO_KEY, value:"null" });
            else if (remember) writes.push({ key:UNDO_KEY, value:JSON.stringify({
                animeId:item.id, themeSongs:item.themeSongs, expected:next.themeSongs, at:next.updatedAt
            }) });
            commitAnimeStartupChanges(writes, stored);
            animeList = startupAnimeView(list);
            renderList();
            window.refreshV11?.();
            window.requestAnimeAutoSync?.({ persistedOnly:true });
            renderForAnime(next, container, { expanded:Boolean(container?.querySelector("details.theme-details")?.open) });
            return next;
        });
    }
    async function restoreUndo() {
        const restored = await changeThemeSongs(currentAnime, anime => {
            const undo = JSON.parse(readStored(UNDO_KEY) || "null");
            if (!undo || String(undo.animeId) !== String(anime.id)) {
                setStatus("沒有此作品可復原的主題曲修改");
                return false;
            }
            if (!undo.expected || JSON.stringify(undo.expected) !== JSON.stringify(anime.themeSongs)) {
                setStatus("主題曲已變更，保留目前資料與復原點");
                return false;
            }
            anime.themeSongs = V.normalizeThemeSongs(undo.themeSongs);
        }, { undo:true });
        if (restored) setStatus("已復原上一次主題曲修改");
    }
    function editCurrentSong(song, change) {
        return changeThemeSongs(currentAnime, anime => {
            const target = allSongs(anime).find(item => item.id === song.id);
            if (!target) throw Error("找不到這首主題曲，請重新開啟詳細資料。");
            return change(target, anime);
        });
    }
    function setStatus(message) { const box = currentContainer?.querySelector(".theme-status"); if (box) box.textContent = message; }
    function allSongs(anime) { return [...anime.themeSongs.openings, ...anime.themeSongs.endings]; }
    function songGroup(anime, type) { return type === "OP" ? anime.themeSongs.openings : anime.themeSongs.endings; }
    function findSong(id) { return allSongs(currentAnime).find(song => song.id === id); }
    function hasThemeSongData(anime) { return allSongs({ themeSongs:V.normalizeThemeSongs(anime?.themeSongs) }).length > 0; }
    function themeSongStatus(anime, online = navigator.onLine !== false) {
        const count = allSongs({ themeSongs:V.normalizeThemeSongs(anime?.themeSongs) }).length;
        if (!online) return "目前離線，顯示已儲存的主題曲資料";
        return count ? `已載入 ${count} 首主題曲` : "尚未載入主題曲資料";
    }
    function automaticLookupKey(anime) {
        return JSON.stringify([anime.id, V.animeAniListIdentitySnapshot(anime), knownMalId(anime)]);
    }
    function claimAutomaticLookup(anime, online = navigator.onLine !== false) {
        if (!online || hasThemeSongData(anime)) return false;
        const key = automaticLookupKey(anime);
        if (automaticLookupAttempts.has(key)) return false;
        automaticLookupAttempts.add(key);
        return true;
    }
    function spotifyProviderConfigured() { return Boolean(String(window.SPOTIFY_THEME_CONFIG?.workerUrl || "").trim()); }
    function beginThemeLookup(anime) {
        abortPending();
        const activeController = new AbortController();
        controller = activeController;
        const context = { controller:activeController, signal:activeController.signal, generation:++lookupGeneration, animeId:String(anime?.id || "") };
        return context;
    }
    function isThemeLookupCurrent(context, anime) {
        return Boolean(!window.__ANIME_STARTUP_STORAGE__?.recoveryPending && context && !context.signal.aborted && context.controller === controller && context.generation === lookupGeneration
            && context.animeId === String(anime?.id || ""));
    }
    function finishThemeLookup(context) { if (controller === context?.controller) controller = null; }
    function applyThemeLookupResult(anime, result, context) {
        if (!isThemeLookupCurrent(context, anime)) return false;
        if (!hasThemeSongData({ themeSongs:result?.songs })) return false;
        anime.themeSongs = V.mergeThemeSongs(anime.themeSongs, result?.songs);
        return true;
    }

    function renderForAnime(anime, container, options = {}) {
        if (!container) return;
        if (currentAnime && String(currentAnime.id) !== String(anime?.id)) abortPending();
        currentAnime = { ...anime, themeSongs:V.normalizeThemeSongs(anime.themeSongs) };
        renderedThemeState.set(currentAnime, readThemeSnapshot(anime));
        currentContainer = container;
        container.replaceChildren();
        const details = element("details", "theme-details");
        details.append(element("summary", "theme-summary", "🎵 主題曲 OP／ED"));
        const status = element("div", "event-status theme-status", themeSongStatus(currentAnime));
        status.setAttribute("role", "status");
        details.append(status);
        const actions = element("div", "v11-toolbar");
        actions.append(button("重新搜尋主題曲", () => autoFind(true)), button("人工新增", () => openEditor(null)), button("復原上一次修改", restoreUndo));
        details.append(actions);
        const content = element("div", "theme-content"); details.append(content);
        details.addEventListener("toggle", () => {
            if (!details.open) return content.replaceChildren();
            renderSongContent(content);
            void maybeAutoLoadThemeSongs();
        });
        if (options.expanded) {
            details.open = true;
            renderSongContent(content);
        }
        container.append(details);
    }
    function renderSongContent(content) {
        content.replaceChildren();
        if (!hasThemeSongData(currentAnime)) {
            if (V.isSpecialMediaType(currentAnime) && currentAnime.relations?.length) {
                content.append(element("div", "tiny-note", "可查看關聯本傳的主題曲，但不會自動保存至此作品。"));
            }
            return;
        }
        [["片頭曲 OP", currentAnime.themeSongs.openings], ["片尾曲 ED", currentAnime.themeSongs.endings]].forEach(([label, group]) => {
            const section = element("section", "theme-group"); section.append(element("h3", "", label));
            if (!group.length) section.append(element("div", "empty", "尚無資料")); else group.slice().sort((a, b) => a.sequence - b.sequence).forEach(song => section.append(renderSong(song)));
            content.append(section);
        });
    }
    function renderSong(song) {
        const card = element("article", "v11-card theme-song");
        card.dataset.songId = song.id;
        card.append(element("strong", "theme-song-label", `${song.type} ${song.sequence}`), element("div", "theme-song-title", song.nativeTitle || song.title || song.rawText || "未命名歌曲"));
        if (song.artist) card.append(element("div", "theme-song-artist", song.artist));
        if (song.episodeRange) card.append(element("div", "anime-meta", `使用集數：${song.episodeRange}`));
        if (song.manuallyCorrected) card.append(element("span", "v11-badge good", "已人工修正"));
        const sourceUrl = safeUrl(song.sourceUrl); if (song.sourceName || sourceUrl) { const row = element("div", "anime-meta", "資料來源："); if (sourceUrl) { const link = element("a", "platform-link", song.sourceName || "來源"); link.href = sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer"; row.append(link); } else row.append(document.createTextNode(song.sourceName)); card.append(row); }
        const actions = element("div", "v11-toolbar");
        actions.append(button("編輯", () => openEditor(song)), button("刪除歌曲", () => deleteSong(song)));
        card.append(actions);
        const spotify = renderSpotifyEnhancement(song); if (spotify) card.append(spotify);
        return card;
    }
    function renderSpotifyEnhancement(song) {
        const hasTrack = /^[A-Za-z0-9]{22}$/.test(String(song.spotifyTrackId || ""));
        if (!hasTrack && !spotifyProviderConfigured()) return null;
        const details = element("details", "theme-spotify-options");
        details.append(element("summary", "", hasTrack ? "Spotify 播放" : "Spotify（選用）"));
        if (hasTrack) {
            const frame = document.createElement("iframe"); frame.width = "100%"; frame.height = "152"; frame.loading = "lazy"; frame.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"; frame.title = `${song.title || song.type} Spotify 播放器`; frame.src = `https://open.spotify.com/embed/track/${song.spotifyTrackId}`; frame.setAttribute("allowfullscreen", ""); details.append(frame);
            const link = element("a", "event-link", "在 Spotify 開啟"); link.href = `https://open.spotify.com/track/${song.spotifyTrackId}`; link.target = "_blank"; link.rel = "noopener noreferrer"; details.append(link);
        }
        const status = element("div", "tiny-note spotify-status", song.unavailableOnSpotify ? "Spotify 尚無可用版本" : ""); details.append(status);
        const actions = element("div", "v11-toolbar");
        if (spotifyProviderConfigured()) actions.append(button("選擇 Spotify 版本", () => searchSpotify(song, true)), button("標記 Spotify 無此歌曲", () => markUnavailable(song)));
        if (hasTrack) actions.append(button("移除 Spotify 配對", () => clearMatch(song)));
        if (actions.childNodes.length) details.append(actions);
        const candidates = candidatesBySong.get(song.id); if (candidates?.length) details.append(renderCandidates(song, candidates));
        return details;
    }
    function setSpotifyStatus(song, message) {
        const box = [...(currentContainer?.querySelectorAll(".theme-song") || [])]
            .find(node => String(node.dataset.songId) === String(song?.id))?.querySelector(".spotify-status");
        if (box) box.textContent = message;
    }
    function renderCandidates(song, tracks) { const box = element("div", "theme-candidates"); box.append(element("strong", "", "Spotify 候選版本")); tracks.slice(0, 5).forEach(track => { const row = element("div", "v11-card", `${track.name} — ${(track.artists || []).join("、")}（${track.matchScore ?? V.calculateSpotifyMatchScore(song, track)} 分）`); row.append(button("選這個版本", () => chooseTrack(song, track))); box.append(row); }); return box; }

    function invalidateThemeLookupCache(anime) {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return false;
        themeCacheKeysForAnime(anime).forEach(key => delete cache[key]);
        saveCache();
    }
    async function maybeAutoLoadThemeSongs() {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending || window.__ANIME_STARTUP_STORAGE__?.persisted === false) return;
        if (!currentAnime) return false;
        if (!navigator.onLine) { setStatus("目前離線，顯示已儲存的主題曲資料"); return false; }
        if (!claimAutomaticLookup(currentAnime, true)) return false;
        await autoFind(false, { automatic:true });
        return true;
    }
    function noSongsMessage(anime) {
        return V.isSpecialMediaType(anime) ? "尚未找到此特別篇專屬的 OP／ED" : "尚未找到此作品的 OP／ED";
    }
    async function autoFind(force, options = {}) {
        if (window.__ANIME_STARTUP_STORAGE__?.recoveryPending) return false;
        if (!navigator.onLine) return setStatus("目前離線，顯示已儲存的主題曲資料");
        const anime = currentAnime, container = currentContainer;
        if (!anime || !container) return false;
        if (force) invalidateThemeLookupCache(anime);
        const lookup = beginThemeLookup(anime);
        setStatus("正在尋找此作品的 OP／ED…");
        try {
            const source = renderedThemeState.get(anime)?.record;
            if (!source) throw Error("作品已變更，請重新開啟詳細資料。");
            const result = await fetchAnimeThemeSongs(source, null, {
                signal:lookup.signal,
                isCurrent:() => isThemeLookupCurrent(lookup, anime),
                onProviderFallback:() => { if (isThemeLookupCurrent(lookup, anime)) setStatus("主要資料來源暫時無法使用，正在嘗試備用來源…"); },
                onRetry:({ retry, maxRetries }) => { if (isThemeLookupCurrent(lookup, anime)) setStatus(`主題曲資料來源暫時無回應，正在重試（${retry}/${maxRetries}）…`); }
            });
            if (!isThemeLookupCurrent(lookup, anime)) return false;
            if (!result.selected) {
                if (result.candidates?.length) return showSourceCandidates(result.candidates, anime, container);
                renderSongContent(container.querySelector(".theme-content"));
                return setStatus(noSongsMessage(anime));
            }
            const updated = await changeThemeSongs(anime, next => applyThemeLookupResult(next, result, lookup), {
                remember:!options.automatic || hasThemeSongData(anime), verifiedLookup:true
            });
            if (!updated) return false;
            setStatus(themeSongStatus(updated));
            return true;
        } catch (error) {
            if (options.automatic) automaticLookupAttempts.delete(automaticLookupKey(anime));
            if (error.name !== "AbortError" && isThemeLookupCurrent(lookup, anime)) setStatus(error.providerFailures ? error.message : `主題曲搜尋失敗：${error.message}`);
            return false;
        } finally {
            if (options.automatic && lookup.signal.aborted) automaticLookupAttempts.delete(automaticLookupKey(anime));
            finishThemeLookup(lookup);
        }
    }
    function showSourceCandidates(candidates, anime = currentAnime, container = currentContainer) {
        const content = container.querySelector(".theme-content"), details = container.querySelector("details");
        details.open = true; setStatus("找到多個可能作品，請選擇正確版本");
        content.replaceChildren(element("div", "event-status", "請選擇正確的 MyAnimeList 作品："));
        for (const candidate of candidates || []) {
            const row = element("div", "v11-card", `${candidate.title}｜${candidate.type || "?"}｜${candidate.year || "?"}｜${candidate.episodes || "?"} 集｜${candidate.matchScore} 分`);
            row.append(button("選擇此作品", async () => {
                const lookup = beginThemeLookup(anime);
                try {
                    const source = renderedThemeState.get(anime)?.record;
                    if (!source) throw Error("作品已變更，請重新開啟詳細資料。");
                    const result = await fetchAnimeThemeSongs(source, candidate.mal_id, {
                        signal:lookup.signal, isCurrent:() => isThemeLookupCurrent(lookup,anime),
                        onRetry:({ retry,maxRetries }) => {
                            if (isThemeLookupCurrent(lookup,anime)) setStatus(`主題曲資料來源暫時無回應，正在重試（${retry}/${maxRetries}）…`);
                        }
                    });
                    if (!isThemeLookupCurrent(lookup, anime)) return;
                    if (!result.selected) return setStatus(noSongsMessage(anime));
                    const updated = await changeThemeSongs(anime, next => applyThemeLookupResult(next,result,lookup), {
                        remember:hasThemeSongData(anime), verifiedLookup:true
                    });
                    if (updated) setStatus(allSongs(updated).length ? `已載入 ${allSongs(updated).length} 首主題曲` : "尚未找到此作品的 OP／ED");
                } catch (error) {
                    if (error.name !== "AbortError" && isThemeLookupCurrent(lookup,anime)) setStatus(`主題曲搜尋失敗：${error.message}`);
                } finally { finishThemeLookup(lookup); }
            }));
            content.append(row);
        }
    }
    function searchSpotify(song, showCandidates) {
        const anime = currentAnime, container = currentContainer;
        clearTimeout(searchTimer);
        return new Promise(resolve => { searchTimer = setTimeout(async () => {
            if (!navigator.onLine) { setSpotifyStatus(song, "目前離線，無法搜尋 Spotify"); return resolve(); }
            const worker = String(window.SPOTIFY_THEME_CONFIG?.workerUrl || "").replace(/\/$/, ""); if (!worker) { setSpotifyStatus(song, "尚未設定 Spotify 播放服務"); return resolve(); }
            const key = `spotify:${V.normalizeSongTitle(song.title)}:${V.normalizeArtistName(song.artist)}`, old = cached(key);
            try {
                let tracks = old; if (!tracks) { controller?.abort(); controller = new AbortController(); const response = await fetch(`${worker}/search?q=${encodeURIComponent(song.title)}&artist=${encodeURIComponent(song.artist)}`, { signal: controller.signal }); const payload=await response.json().catch(()=>({})); if (!response.ok) { const details=[payload.error,payload.stage?`階段：${payload.stage}`:"",payload.spotifyStatus?`Spotify HTTP ${payload.spotifyStatus}`:"",payload.spotifyError?`錯誤：${payload.spotifyError}`:"",payload.spotifyMessage?`說明：${payload.spotifyMessage}`:""].filter(Boolean).join("｜"); throw Error(details||`Spotify Worker HTTP ${response.status}`); } tracks = payload.tracks || []; putCache(key, tracks, 3 * 86400000); }
                const result = V.selectSpotifyMatch(song, tracks); candidatesBySong.set(song.id, result.candidates);
                if (currentAnime !== anime || currentContainer !== container) return;
                if (result.matched && !showCandidates) {
                    await editCurrentSong(song, target => { Object.assign(target, result.song); });
                } else {
                    renderSongContent(container.querySelector(".theme-content"));
                    setSpotifyStatus(song, result.candidates.length ? "請選擇正確的 Spotify 版本" : "Spotify 查無結果");
                }
            } catch (error) { if (error.name !== "AbortError") setSpotifyStatus(song, `Spotify 搜尋失敗：${error.message}`); } finally { resolve(); }
        }, 250); });
    }
    function chooseTrack(song, track) {
        const id = V.extractSpotifyTrackId(track.spotifyUrl) || (/^[A-Za-z0-9]{22}$/.test(track.id || "") ? track.id : "");
        if (!id) return setStatus("候選 Spotify Track ID 無效");
        candidatesBySong.delete(song.id);
        return editCurrentSong(song, target => {
            Object.assign(target, { spotifyTrackId:id, spotifyUrl:`https://open.spotify.com/track/${id}`,
                spotifyEmbedUrl:`https://open.spotify.com/embed/track/${id}`, spotifyMatchStatus:"matched",
                spotifyMatchScore:V.calculateSpotifyMatchScore(target,track), manuallyCorrected:true,
                unavailableOnSpotify:false, updatedAt:new Date().toISOString() });
        });
    }
    function clearMatch(song) {
        return editCurrentSong(song, target => {
            Object.assign(target, { spotifyTrackId:"", spotifyUrl:"", spotifyEmbedUrl:"", spotifyMatchStatus:"unmatched",
                spotifyMatchScore:0, manuallyCorrected:true, updatedAt:new Date().toISOString() });
        });
    }
    function markUnavailable(song) {
        return editCurrentSong(song, target => {
            Object.assign(target, { spotifyTrackId:"", spotifyUrl:"", spotifyEmbedUrl:"", spotifyMatchStatus:"unavailable",
                spotifyMatchScore:0, manuallyCorrected:true, unavailableOnSpotify:true, updatedAt:new Date().toISOString() });
        });
    }
    function deleteSong(song) {
        if (!confirm(`確定刪除 ${song.type} ${song.sequence}「${song.title}」？`)) return;
        return editCurrentSong(song, (target, anime) => {
            const group = songGroup(anime, target.type);
            group.splice(group.indexOf(target), 1);
        });
    }

    function snapshotAnimeCleanup(anime) {
        const animeId = String(anime?.id || ""), cacheKey = `source:${animeId}`;
        const keys = themeCacheKeysForAnime(anime);
        let themeUndo = null;
        try { themeUndo = JSON.parse(readStored(UNDO_KEY) || "null"); } catch {}
        return {
            animeId,
            cacheKey,
            cachePresent:Object.prototype.hasOwnProperty.call(cache, cacheKey),
            cacheValue:Object.prototype.hasOwnProperty.call(cache, cacheKey) ? JSON.parse(JSON.stringify(cache[cacheKey])) : null,
            cacheEntries:keys.filter(key => Object.prototype.hasOwnProperty.call(cache, key)).map(key => [key, JSON.parse(JSON.stringify(cache[key]))]),
            themeUndoPresent:String(themeUndo?.animeId || "") === animeId,
            themeUndo:String(themeUndo?.animeId || "") === animeId ? themeUndo : null
        };
    }

    function themeCacheKeysForAnime(anime, cacheSnapshot = cache) {
        const localId = String(anime?.id || ""), sourceKey = `source:${localId}`, currentSourceKey = `source:v2:${localId}`;
        const keys = new Set([sourceKey, currentSourceKey]);
        const anilistId = directAniListId(anime) || V.getAnimeCoverRecoveryId(anime);
        if (anilistId) [`animethemes:${anilistId}`, `animethemes:v2:${anilistId}`, `anisongdb:anilist:${anilistId}`].forEach(key => keys.add(key));
        const malIds = [knownMalId(anime), anime.malId, cacheSnapshot[sourceKey]?.value?.selected?.mal_id,
            cacheSnapshot[currentSourceKey]?.value?.result?.selected?.mal_id];
        malIds.map(V.normalizeAniListMediaId).filter(Boolean).forEach(id =>
            [`themes:${id}`, `themes:v2:${id}`, `anisongdb:mal:${id}`].forEach(key => keys.add(key)));
        const songs = V.normalizeThemeSongs(anime?.themeSongs);
        [...songs.openings, ...songs.endings].forEach(song => {
            if (String(song?.title || "").trim() && String(song?.artist || "").trim()) keys.add(nativeTitleCacheKey(song));
        });
        return [...keys];
    }

    function cleanupAnime(anime) {
        const animeId = String(anime?.id || "");
        if (!animeId) return false;
        themeCacheKeysForAnime(anime).forEach(key => delete cache[key]);
        const songs = V.normalizeThemeSongs(anime?.themeSongs);
        [...songs.openings, ...songs.endings].forEach(song => candidatesBySong.delete(song.id));
        try {
            const undo = JSON.parse(readStored(UNDO_KEY) || "null");
            if (String(undo?.animeId || "") === animeId) localStorage.removeItem(UNDO_KEY);
        } catch { localStorage.removeItem(UNDO_KEY); }
        if (String(currentAnime?.id || "") === animeId) close();
        saveCache();
        return true;
    }

    function restoreAnimeCleanupSnapshot(snapshot) {
        if (!snapshot?.animeId) return false;
        if (Array.isArray(snapshot.cacheEntries)) snapshot.cacheEntries.forEach(([key, value]) => { cache[key] = value; });
        else if (snapshot.cachePresent) cache[snapshot.cacheKey] = snapshot.cacheValue;
        else delete cache[snapshot.cacheKey];
        saveCache();
        if (snapshot.themeUndoPresent) localStorage.setItem(UNDO_KEY, JSON.stringify(snapshot.themeUndo));
        return true;
    }

    function pruneDeletedAnimeCaches() {
        if (typeof animeList === "undefined") return;
        const activeAnime = animeList.filter(anime => !anime.deletedAt), activeIds = new Set(activeAnime.map(anime => String(anime.id)));
        const activeProviderKeys = new Set();
        activeAnime.forEach(anime => themeCacheKeysForAnime(anime).forEach(key => activeProviderKeys.add(key)));
        let changed = false;
        Object.keys(cache).filter(key => /^(?:source:|animethemes:|anisongdb:|themes:|native-title:)/.test(key)).forEach(key => {
            if (!activeProviderKeys.has(key)) { delete cache[key]; changed = true; }
        });
        if (changed) saveCache();
        try {
            const undo = JSON.parse(readStored(UNDO_KEY) || "null");
            if (undo?.animeId != null && !activeIds.has(String(undo.animeId))) localStorage.removeItem(UNDO_KEY);
        } catch { localStorage.removeItem(UNDO_KEY); }
    }

    function openEditor(song) {
        const anime = currentAnime;
        const editing = song || V.normalizeThemeSong({ type: "OP", sequence: songGroup(currentAnime, "OP").length + 1, manuallyCorrected: true }, "OP", songGroup(currentAnime, "OP").length);
        const dialog = element("dialog", "theme-editor"); const form = element("form", "v11-modal-panel"); form.method = "dialog";
        const heading = element("h2", "", song ? "編輯主題曲" : "人工新增主題曲"); form.append(heading);
        const fields = [["type","類型 OP／ED",editing.type],["sequence","編號",editing.sequence],["title","歌曲名稱",editing.manuallyCorrected ? editing.title : (editing.nativeTitle || editing.title)],["artist","歌手",editing.artist],["episodeRange","使用集數",editing.episodeRange],["sourceName","資料來源名稱",editing.sourceName],["sourceUrl","資料來源 URL",editing.sourceUrl],["spotifyUrl","Spotify URL 或 URI（選填）",editing.spotifyUrl]];
        fields.forEach(([name,label,value]) => { const wrapper=element("label","",label); const input=element("input"); input.name=name; input.value=value||""; if(name==="sequence")input.type="number"; wrapper.append(input); form.append(wrapper); });
        const unavailable=element("label","","Spotify 無此歌曲 "); const checkbox=element("input"); checkbox.type="checkbox"; checkbox.name="unavailable"; checkbox.checked=editing.unavailableOnSpotify; unavailable.append(checkbox); form.append(unavailable);
        const actions=element("div","v11-toolbar"); actions.append(button("取消",()=>dialog.close()),button("儲存",()=>{})); actions.lastChild.type="submit"; form.append(actions); dialog.append(form); document.body.append(dialog);
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const data = new FormData(form), type = String(data.get("type") || "").toUpperCase();
            if (!["OP","ED"].includes(type)) return alert("類型必須是 OP 或 ED");
            const spotifyValue = String(data.get("spotifyUrl") || "").trim();
            const trackId = spotifyValue ? V.extractSpotifyTrackId(spotifyValue) : "";
            if (spotifyValue && !trackId) return alert("Spotify 網址或 URI 無效");
            const source = safeUrl(String(data.get("sourceUrl") || ""));
            if (data.get("sourceUrl") && !source) return alert("資料來源網址必須是 http／https");
            const sourceName = String(data.get("sourceName") || "").trim() || (source ? "人工提供" : "");
            const fields = { type, sequence:Math.max(1, Number(data.get("sequence")) || 1),
                title:String(data.get("title") || "").trim(), nativeTitle:"", artist:String(data.get("artist") || "").trim(),
                episodeRange:String(data.get("episodeRange") || "").trim(), spotifyTrackId:trackId,
                spotifyUrl:trackId ? `https://open.spotify.com/track/${trackId}` : "",
                spotifyEmbedUrl:trackId ? `https://open.spotify.com/embed/track/${trackId}` : "",
                spotifyMatchStatus:trackId ? "matched" : "unmatched", sourceUrl:source, sourceName, manuallyCorrected:true,
                unavailableOnSpotify:checkbox.checked, updatedAt:new Date().toISOString() };
            const saved = await changeThemeSongs(anime, next => {
                const target = song ? allSongs(next).find(item => item.id === song.id) : null;
                if (song && !target) throw Error("找不到這首主題曲，請重新開啟詳細資料。");
                if (target?.type === type) {
                    Object.assign(target, fields);
                    return;
                }
                if (target) {
                    const oldGroup = songGroup(next, target.type);
                    oldGroup.splice(oldGroup.indexOf(target), 1);
                }
                songGroup(next, type).push({ ...(target || editing), ...fields });
            });
            if (saved) { dialog.close(); dialog.remove(); }
        });
        dialog.addEventListener("close",()=>dialog.remove(),{once:true}); dialog.showModal();
    }
    function close() { abortPending(); currentContainer?.querySelectorAll("iframe").forEach(frame => frame.remove()); currentAnime = null; currentContainer = null; candidatesBySong.clear(); }
    function refreshAnime(anime) {
        if (String(currentAnime?.id) !== String(anime.id) || automaticLookupKey(currentAnime) === automaticLookupKey(anime)) return;
        const container = currentContainer, expanded = Boolean(container?.querySelector("details.theme-details")?.open);
        abortPending();
        renderForAnime(anime, container, { expanded });
    }
    function expand(container = currentContainer) { const details=container?.querySelector("details.theme-details"); if(!details)return false; details.open=true; const content=details.querySelector(".theme-content"); if(content)renderSongContent(content); void maybeAutoLoadThemeSongs(); return true; }
    function restoreCacheSnapshot(snapshot, undo) {
        Object.keys(cache).forEach(key => delete cache[key]);
        Object.assign(cache, snapshot && typeof snapshot === "object" ? snapshot : {});
        saveCache();
        if (undo) localStorage.setItem(UNDO_KEY, JSON.stringify(undo));
        else localStorage.removeItem(UNDO_KEY);
    }
    function applyPersistedSnapshot(snapshot, deletedIds = []) {
        // The caller has already committed this cache together with its anime changes.
        Object.keys(cache).forEach(key => delete cache[key]);
        Object.assign(cache, snapshot);
        if (new Set([...deletedIds].map(String)).has(String(currentAnime?.id))) close();
    }
    const api = { renderForAnime, refreshAnime, expand, close, snapshotAnimeCleanup, cleanupAnime, restoreAnimeCleanupSnapshot, restoreCacheSnapshot, applyPersistedSnapshot, themeCacheKeysForAnime, findAnimeThemeSource, fetchAnimeThemeSongs, fetchAnimeThemesThemeSongs, fetchJikanThemeSongs, requestAnimeThemesJson, normalizeAnimeThemesSongs, animeThemesUrl, hasThemeSongData, themeSongStatus, claimAutomaticLookup, requestJikanJson, parseRetryAfterMs, invalidateThemeLookupCache, beginThemeLookup, isThemeLookupCurrent, applyThemeLookupResult, requestNativeTitleJson, lookupNativeThemeSongTitle, enrichThemeSongsWithNativeTitles, appleMusicSearchUrl, appleMusicLookupUrl, hasJapaneseTitle, nativeTitleCacheKey };
    window.ThemeSongs = api;
    window.SpotifyThemes = api;
    if (!window.__ANIME_STARTUP_STORAGE__?.recoveryPending && window.__ANIME_STARTUP_STORAGE__?.persisted !== false) {
        try { pruneDeletedAnimeCaches(); }
        catch (error) { window.warnAnimeStartupStorage?.("theme-cache", error); }
    }
})();
