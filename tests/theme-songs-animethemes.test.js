"use strict";

const appSourcePath = require("./release-path.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const V = require(appSourcePath("v11-core.js"));

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(appSourcePath("spotify-themes.js"), "utf8");
const CACHE_KEY = "anime_theme_lookup_cache_v1";
let passed = 0;

async function test(name, fn) {
    try { await fn(); passed++; console.log(`✓ ${name}`); }
    catch (error) { console.error(`✗ ${name}\n  ${error.stack}`); process.exitCode = 1; }
}

function memoryStorage(seed = {}) {
    const data = new Map(Object.entries(seed).map(([key, value]) => [String(key), String(value)]));
    return {
        data,
        getItem:key => data.get(String(key)) ?? null,
        setItem:(key, value) => data.set(String(key), String(value)),
        removeItem:key => data.delete(String(key))
    };
}

function response(status, body = {}) {
    return {
        ok:status >= 200 && status < 300,
        status,
        headers:{ get:() => null },
        json:async () => body
    };
}

function theme(type, sequence, title, artists, extra = {}) {
    return { id:sequence, type, sequence, slug:`${type}${sequence}`, song:{ title, artists:artists.map(name => ({ name })) }, ...extra };
}

function animeThemesPayload(themes = [theme("OP", 1, "Opening", ["Singer"])], anilistId = 123) {
    return { anime:[{ id:77, name:"Generic Anime", resources:[{ site:"AniList", external_id:anilistId }], animethemes:themes }] };
}

function jikanPayload(openings = ['"Fallback OP" by Singer'], endings = []) {
    return { data:{ theme:{ openings, endings } } };
}

function loadThemeSongs(fetchImpl, seed = {}, { testAnisongDb = false, timers = setTimeout, failCacheWrites = false } = {}) {
    const localStorage = memoryStorage(seed);
    if (failCacheWrites) localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
    const window = { AnimeTrackerV11:V };
    const routedFetch = (url, options) => String(url).startsWith("https://itunes.apple.com/")
        ? Promise.resolve(response(200, { resultCount:0, results:[] }))
        : String(url).startsWith("https://anisongdb.com/") && !testAnisongDb ? Promise.resolve(response(200, [])) : fetchImpl(url, options);
    const context = {
        window,
        localStorage,
        navigator:{ onLine:true },
        fetch:routedFetch,
        AbortController,
        URL,
        URLSearchParams,
        setTimeout:timers,
        clearTimeout,
        console
    };
    vm.runInNewContext(source, context, { filename:"spotify-themes.js" });
    return { api:window.ThemeSongs, localStorage };
}

(async () => {
    await test("1. 有 AniList identity 時 AnimeThemes 是第一來源", async () => {
        const urls = [];
        const { api } = loadThemeSongs(async url => { urls.push(String(url)); return response(200, animeThemesPayload()); });
        const result = await api.fetchAnimeThemeSongs({ id:"local-a", anilistId:123, idMal:456, title:"A" });
        assert.equal(result.provider, "AnimeThemes");
        assert.match(urls[0], /^https:\/\/api\.animethemes\.moe\/anime\?/u);
        assert.equal(new URL(urls[0]).searchParams.get("filter[external_id]"), "123");
    });

    await test("2. 數字 local anime.id 絕不當成 AniList identity", async () => {
        const urls = [];
        const { api } = loadThemeSongs(async url => { urls.push(String(url)); return response(200, jikanPayload()); });
        await api.fetchAnimeThemeSongs({ id:987654, idMal:456, title:"Legacy" });
        assert.equal(urls.some(url => url.includes("animethemes.moe")), false);
        assert.equal(urls.filter(url => url.includes("jikan.moe")).length, 1);
    });

    await test("3. AnimeThemes OP 正確 normalize", () => {
        const { api } = loadThemeSongs(async () => response(200));
        const result = api.normalizeAnimeThemesSongs(animeThemesPayload([theme("OP", 1, "Primary OP", ["Artist"]) ]), "2026-01-01T00:00:00.000Z");
        assert.deepEqual({ type:result.songs.openings[0].type, sequence:result.songs.openings[0].sequence, title:result.songs.openings[0].title, artist:result.songs.openings[0].artist, sourceName:result.songs.openings[0].sourceName }, { type:"OP", sequence:1, title:"Primary OP", artist:"Artist", sourceName:"AnimeThemes" });
    });

    await test("4. AnimeThemes ED 正確 normalize", () => {
        const { api } = loadThemeSongs(async () => response(200));
        const result = api.normalizeAnimeThemesSongs(animeThemesPayload([theme("ED", 2, "Primary ED", ["Artist"]) ]));
        assert.equal(result.songs.endings[0].type, "ED");
        assert.equal(result.songs.endings[0].sequence, 2);
    });

    await test("5. 多 OP／ED 保留 native sequence 與 slug sequence", () => {
        const { api } = loadThemeSongs(async () => response(200));
        const themes = [theme("OP", 2, "OP Two", ["A"]), theme("OP", null, "OP Three", ["B"], { slug:"OP3" }), theme("ED", 4, "ED Four", ["C"])];
        const result = api.normalizeAnimeThemesSongs(animeThemesPayload(themes));
        assert.deepEqual(Array.from(result.songs.openings, song => song.sequence), [2, 3]);
        assert.deepEqual(Array.from(result.songs.endings, song => song.sequence), [4]);
    });

    await test("6. 多位 artist 使用頓號組合", () => {
        const { api } = loadThemeSongs(async () => response(200));
        const result = api.normalizeAnimeThemesSongs(animeThemesPayload([theme("OP", 1, "Duet", ["Artist A", "Artist B"]) ]));
        assert.equal(result.songs.openings[0].artist, "Artist A、Artist B");
    });

    await test("7. AnimeThemes 成功時 Jikan request 為 0", async () => {
        let jikan = 0;
        const { api } = loadThemeSongs(async url => { if (String(url).includes("jikan.moe")) jikan++; return response(200, animeThemesPayload(undefined, 7)); });
        await api.fetchAnimeThemeSongs({ id:"local-g", anilistId:7, idMal:70, title:"G" });
        assert.equal(jikan, 0);
    });

    await test("8. AnimeThemes no result 時 fallback Jikan", async () => {
        const urls = [];
        const { api } = loadThemeSongs(async url => { urls.push(String(url)); return String(url).includes("animethemes.moe") ? response(200, { anime:[] }) : response(200, jikanPayload()); });
        const result = await api.fetchAnimeThemeSongs({ id:"local-h", anilistId:8, idMal:80, title:"H" });
        assert.equal(result.provider, "Jikan");
        assert.equal(result.songs.openings[0].title, "Fallback OP");
        assert.equal(urls.length, 2);
    });

    await test("9. 沒有 AniList ID 時略過 AnimeThemes", async () => {
        const urls = [];
        const { api } = loadThemeSongs(async url => { urls.push(String(url)); return response(200, jikanPayload()); });
        await api.fetchAnimeThemeSongs({ id:"uuid-only", idMal:90, title:"I" });
        assert.equal(urls.every(url => !url.includes("animethemes.moe")), true);
    });

    await test("10. AnimeThemes 5xx 會 fallback Jikan", async () => {
        const urls = [];
        const { api } = loadThemeSongs(async url => { urls.push(String(url)); return String(url).includes("animethemes.moe") ? response(503) : response(200, jikanPayload()); });
        const failures = [];
        const result = await api.fetchAnimeThemeSongs({ id:"local-j", anilistId:10, idMal:100, title:"J" }, null, { onProviderFallback:failure => failures.push(failure) });
        assert.equal(result.provider, "Jikan");
        assert.equal(failures[0].error.status, 503);
    });

    await test("11. AnimeThemes malformed 是 provider failure 並 fallback", async () => {
        const failures = [];
        const { api } = loadThemeSongs(async url => String(url).includes("animethemes.moe") ? response(200, { wrong:true }) : response(200, jikanPayload()));
        const result = await api.fetchAnimeThemeSongs({ id:"local-k", anilistId:11, idMal:110, title:"K" }, null, { onProviderFallback:failure => failures.push(failure) });
        assert.equal(result.provider, "Jikan");
        assert.equal(failures[0].error.malformed, true);
        assert.equal(failures.length, 1);
    });

    await test("12. 所有來源都失敗時回報暫時無法使用", async () => {
        const { api } = loadThemeSongs(async url => response(String(url).includes("animethemes.moe") ? 500 : 504), {}, { testAnisongDb:true });
        await assert.rejects(api.fetchAnimeThemeSongs({ id:"local-l", anilistId:12, idMal:120, title:"L" }, null, { sleep:async () => {} }), /主題曲資料來源目前無法使用/u);
    });

    function anisongRow(anilist, title, songType = "Opening 1", options = {}) {
        return {
            linked_ids:{ anilist, myanimelist:678 }, animeJPName:"Gensaku ni", animeENName:"Original Work 2",
            animeType:"TV", animeVintage:"Fall 2021", songType, songName:title, songArtist:"Singer",
            isDub:false, isRebroadcast:false, ...options
        };
    }

    await test("AnimeThemes 憑回傳的資源 ID 選擇正確作品", async () => {
        const first = animeThemesPayload([theme("OP", 1, "Earlier Season", ["Singer"])], 811).anime[0];
        const second = animeThemesPayload([theme("OP", 1, "Requested Season", ["Singer"])], 812).anime[0];
        const { api } = loadThemeSongs(async () => response(200, { anime:[first, second] }));
        const found = await api.fetchAnimeThemeSongs({ id:"work", anilistId:812 });
        assert.equal(found.songs.openings[0].title, "Requested Season");
    });

    await test("AnimeThemes 403 時 AnisongDB 以精確 AniList ID 回傳 OP／ED", async () => {
        const calls = [];
        const { api } = loadThemeSongs(async (url, options) => {
            calls.push(String(url));
            if (String(url).includes("animethemes.moe")) return response(403);
            assert.equal(options.method, "POST");
            assert.deepEqual(JSON.parse(options.body), { anilist_ids:[722] });
            return response(200, [anisongRow(721, "Wrong season"), anisongRow(722, "OP"),
                anisongRow(722, "ED", "Ending 2"), anisongRow(722, "Insert", "Insert Song"),
                anisongRow(722, "Rebroadcast", "Opening 2", { isRebroadcast:true })]);
        }, { [CACHE_KEY]:JSON.stringify({ "animethemes:722":{ value:{ kind:"no-themes" }, queriedAt:Date.now(), ttl:10000 } }) },
        { testAnisongDb:true, failCacheWrites:true });
        const result = await api.fetchAnimeThemeSongs({ id:99, anilistId:722 });
        assert.equal(result.provider, "AnisongDB");
        assert.deepEqual(Array.from(result.songs.openings, row => row.title), ["OP"]);
        assert.deepEqual(Array.from(result.songs.endings, row => [row.title,row.sequence]), [["ED",2]]);
        assert.equal(calls.length, 2);
    });

    await test("舊 AniList ID 必須有來源原名及相容年份，作品 ID 不被改寫", async () => {
        const { api } = loadThemeSongs(async url => String(url).includes("anisongdb.com")
            ? response(200, [anisongRow(322, "Second OP")]) : response(200, { data:[] }), {}, { testAnisongDb:true });
        const legacy = { id:9, identitySource:"legacy-work-sourceId", anilistId:322,
            source:"anilist", sourceId:322, anilistTitles:{ romaji:"Gensaku ni" }, title:"譯名", year:2021, format:"TV" };
        const found = await api.fetchAnimeThemeSongs(legacy);
        assert.equal(found.provider, "AnisongDB");
        const lookup = api.beginThemeLookup(legacy);
        assert.equal(api.applyThemeLookupResult(legacy, { ...found, malId:678 }, lookup), true);
        assert.equal(legacy.malId, undefined);
        assert.equal(legacy.identitySource, "legacy-work-sourceId");
        assert.equal(legacy.themeSongs.openings[0].title, "Second OP");
        for (const variant of [{ year:2008 }, { year:2008, startDate:{ year:2021 }, malId:678 },
            { anilistTitles:undefined }, { source:"other" }]) {
            const result = await api.fetchAnimeThemeSongs({ ...legacy, ...variant });
            assert.equal(result.selected, false);
        }
    });

    await test("Jikan 故障時仍可透過既有的 MyAnimeList ID 取得歌曲", async () => {
        const calls = [];
        const { api } = loadThemeSongs(async (url, options) => {
            calls.push(String(url));
            if (String(url).includes("jikan.moe")) return response(403);
            assert.deepEqual(JSON.parse(options.body), { mal_ids:[678] });
            return response(200, [anisongRow(322, "MAL OP")]);
        }, {}, { testAnisongDb:true });
        const found = await api.fetchAnimeThemeSongs({ id:"different", idMal:678, title:"譯名" });
        assert.deepEqual(calls, ["https://api.jikan.moe/v4/anime/678/full", "https://anisongdb.com/api/mal_ids_request"]);
        assert.equal(found.songs.openings[0].title, "MAL OP");
    });

    await test("已有 AniList ID 時仍能使用回傳同一作品的 AnisongDB MAL 備援", async () => {
        const { api } = loadThemeSongs(async url => {
            if (String(url).endsWith("/mal_ids_request")) return response(200, [anisongRow(322, "Linked OP")]);
            return response(403);
        }, {}, { testAnisongDb:true });
        const result = await api.fetchAnimeThemeSongs({ id:"dual", anilistId:322, idMal:678 });
        assert.equal(result.songs.openings[0].title, "Linked OP");
    });

    await test("來源 ID 衝突時不抓未驗證的 Jikan 歌曲", async () => {
        const { api } = loadThemeSongs(async url => {
            if (String(url).includes("jikan.moe")) assert.fail("must not follow a conflicting ID");
            if (String(url).endsWith("/anilist_ids_request")) {
                return response(200, [anisongRow(322, "Conflicting MAL", "Opening 1", { linked_ids:{ anilist:322, myanimelist:679 } })]);
            }
            if (String(url).endsWith("/mal_ids_request")) return response(200, [anisongRow(321, "Earlier season")]);
            return response(403);
        }, {}, { testAnisongDb:true });
        await assert.rejects(api.fetchAnimeThemeSongs({ id:"dual", anilistId:322, idMal:678 }), /主題曲資料來源目前無法使用/);
    });

    await test("舊版自動儲存的 MAL ID 不會強制查舊季", async () => {
        const calls = [];
        const { api } = loadThemeSongs(async url => {
            calls.push(String(url));
            if (String(url).includes("jikan.moe")) return response(200, { data:[] });
            if (String(url).endsWith("/mal_ids_request")) return response(200, [anisongRow(321, "Earlier season")]);
            return response(403);
        }, {}, { testAnisongDb:true });
        await assert.rejects(api.fetchAnimeThemeSongs({ id:"legacy", anilistId:322, malId:678, title:"第二季" }), /主題曲資料來源目前無法使用/);
        assert.ok(calls.every(url => !url.endsWith("/678/full")));
    });

    await test("只有本機 ID、等值 sourceId 和來源片名不足以直接查 AniList", async () => {
        const calls = [];
        const { api } = loadThemeSongs(async url => {
            calls.push(String(url));
            return response(200, { data:[] });
        }, {}, { testAnisongDb:true });
        const found = await api.fetchAnimeThemeSongs({ id:123, sourceId:123, anilistTitles:{ romaji:"Matching name" }, title:"本機紀錄" });
        assert.equal(found.selected, false);
        assert.ok(calls.every(url => url.startsWith("https://api.jikan.moe/")));
    });

    await test("Jikan 不因共同別名自動套用年份衝突的季別", async () => {
        const calls = [];
        const { api } = loadThemeSongs(async url => {
            calls.push(String(url));
            return response(200, { data:[{ mal_id:622, title:"Work", year:2009, type:"TV", episodes:24 }] });
        });
        const found = await api.fetchAnimeThemeSongs({ id:"local-season", title:"譯名", aliases:["Work"],
            anilistTitles:{ romaji:"Original Work 2" }, year:2021, format:"TV", totalEpisodes:12 });
        assert.equal(found.selected, null);
        assert.equal(found.candidates[0].matchScore, 0);
        assert.equal(new URL(calls[0]).searchParams.get("q"), "Original Work 2");
        assert.ok(calls.every(url => !url.includes("/full")));
    });

    await test("Jikan 遇到紀錄內兩個年份互相矛盾，保留候選給使用者", async () => {
        const { api } = loadThemeSongs(async url => {
            assert.ok(!String(url).includes("/full"));
            return response(200, { data:[{ mal_id:622, title:"Original Work", year:2021, type:"TV" }] });
        });
        const found = await api.fetchAnimeThemeSongs({ id:"year-conflict", title:"Original Work",
            startDate:{ year:2021 }, year:2009, format:"TV" });
        assert.equal(found.selected, null);
        assert.equal(found.candidates[0].matchScore, 0);
    });

    await test("歌曲原名來源無回應時仍然回傳已查到的歌曲", async () => {
        const { api } = loadThemeSongs(async () => response(200, animeThemesPayload()), {},
            { timers:(callback, ms) => setTimeout(callback, ms === 2000 ? 5 : ms) });
        const result = await api.fetchAnimeThemeSongs({ id:"local-native", anilistId:123 }, null,
            { nativeTitleFetchImpl:() => new Promise(() => {}) });
        assert.equal(result.songs.openings[0].title, "Opening");
        assert.equal(result.songs.openings[0].nativeTitle, "");
    });

    await test("13. AnimeThemes success cache 讓 reload/reopen 不重打", async () => {
        let calls = 0;
        const first = loadThemeSongs(async () => { calls++; return response(200, animeThemesPayload(undefined, 13)); });
        await first.api.fetchAnimeThemeSongs({ id:"local-m", anilistId:13, title:"M" });
        const saved = { [CACHE_KEY]:first.localStorage.getItem(CACHE_KEY) };
        const second = loadThemeSongs(async () => { calls++; throw new Error("cache miss"); }, saved);
        const result = await second.api.fetchAnimeThemeSongs({ id:"local-m", anilistId:13, title:"M" });
        assert.equal(result.cached, true);
        assert.equal(calls, 1);
    });

    await test("14. AnimeThemes server failure 不形成 negative cache", async () => {
        let calls = 0;
        const { api, localStorage } = loadThemeSongs(async () => { calls++; return response(503); });
        await assert.rejects(api.fetchAnimeThemesThemeSongs({ id:"local-n", anilistId:14 }, { fetchImpl:async () => { calls++; return response(503); } }));
        await assert.rejects(api.fetchAnimeThemesThemeSongs({ id:"local-n", anilistId:14 }, { fetchImpl:async () => { calls++; return response(503); } }));
        assert.equal(calls, 2);
        assert.equal((JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"))["animethemes:v2:14"], undefined);
    });

    await test("15. 人工修正優先於 AnimeThemes", () => {
        const manual = { openings:[{ type:"OP", sequence:1, title:"Manual", artist:"User", manuallyCorrected:true, updatedAt:"2025-01-01" }], endings:[] };
        const primary = { openings:[{ type:"OP", sequence:1, title:"Primary", artist:"Provider", sourceName:"AnimeThemes", updatedAt:"2026-01-01" }], endings:[] };
        const merged = V.mergeThemeSongs(manual, primary);
        assert.equal(merged.openings.length, 1);
        assert.equal(merged.openings[0].title, "Manual");
    });

    await test("16. AnimeThemes refresh 不重複既有 Jikan theme", () => {
        const jikan = { openings:[{ type:"OP", sequence:1, title:"Same", artist:"Singer", sourceName:"MyAnimeList via Jikan", updatedAt:"2025-01-01" }], endings:[] };
        const primary = { openings:[{ type:"OP", sequence:1, title:"Same", artist:"Singer", sourceName:"AnimeThemes", updatedAt:"2026-01-01" }], endings:[] };
        const merged = V.mergeThemeSongs(jikan, primary);
        assert.equal(merged.openings.length, 1);
        assert.equal(merged.openings[0].sourceName, "AnimeThemes");
    });

    await test("17. Anime A late result 不會污染已切換的 Anime B", async () => {
        let releaseA;
        const lateResponse = new Promise(resolve => { releaseA = resolve; });
        const { api, localStorage } = loadThemeSongs(async () => response(200));
        const animeA = { id:"a", themeSongs:{ openings:[], endings:[] } }, animeB = { id:"b", themeSongs:{ openings:[], endings:[] } };
        const lookupA = api.beginThemeLookup(animeA);
        const pendingA = api.fetchAnimeThemesThemeSongs({ ...animeA, anilistId:1701 }, {
            signal:lookupA.signal,
            isCurrent:() => api.isThemeLookupCurrent(lookupA, animeA),
            fetchImpl:async () => lateResponse
        });
        const lookupB = api.beginThemeLookup(animeB);
        releaseA(response(200, animeThemesPayload()));
        await assert.rejects(pendingA, error => error.name === "AbortError");
        assert.equal(api.applyThemeLookupResult(animeA, { songs:{ openings:[{ title:"Late A" }], endings:[] } }, lookupA), false);
        assert.equal(animeB.themeSongs.openings.length, 0);
        assert.equal((JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"))["animethemes:v2:1701"], undefined);
        assert.equal(api.applyThemeLookupResult(animeB, { songs:{ openings:[{ title:"Current B" }], endings:[] } }, lookupB), true);
        assert.equal(animeB.themeSongs.openings[0].title, "Current B");
    });

    await test("18. Spotify request 不使用 AnimeThemes 或 Jikan helper", () => {
        assert.match(source, /fetch\(`\$\{worker\}\/search\?q=/u);
        assert.doesNotMatch(source, /requestAnimeThemesJson\(`\$\{worker\}/u);
        assert.doesNotMatch(source, /requestJikanJson\(`\$\{worker\}/u);
    });

    await test("19. Mobile delete compact undo 與 provider cache snapshot 相容", () => {
        const { api } = loadThemeSongs(async () => response(200), { [CACHE_KEY]:JSON.stringify({ "animethemes:19":{ value:{ kind:"songs" }, queriedAt:Date.now(), ttl:10000 } }) });
        const snapshot = api.snapshotAnimeCleanup({ id:"local-s", anilistId:19, themeSongs:{ openings:[], endings:[] } });
        assert.equal(snapshot.cacheEntries.length, 1);
        assert.equal(snapshot.cacheEntries[0][0], "animethemes:19");
        assert.match(fs.readFileSync(path.join(root, "tests", "mobile-delete-storage-failure.test.js"), "utf8"), /compact undo/u);
    });

    await test("20. 既有 Jikan retry 仍可 504 後成功", async () => {
        let calls = 0;
        const { api } = loadThemeSongs(async () => response(200));
        const replies = [response(504), response(200, { ok:true })];
        const result = await api.requestJikanJson("https://api.jikan.moe/v4/anime/20", { fetchImpl:async () => replies[calls++], sleep:async () => {} });
        assert.equal(result.ok, true);
        assert.equal(calls, 2);
    });

    await test("21. 搜尋新增紀錄保存明確 AniList identity", () => {
        const html = fs.readFileSync(appSourcePath("index.html"), "utf8");
        const start = html.indexOf("function buildAnimeRecordFromMedia");
        const end = html.indexOf("function directRelationMediaIds", start);
        const builder = html.slice(start, end);
        assert.match(builder, /anilistId:Number\(media\.id\)/u);
        assert.match(builder, /source:"anilist"/u);
        assert.match(builder, /sourceId:Number\(media\.id\)/u);
    });

    if (!process.exitCode) console.log(`AnimeThemes primary/fallback tests: ${passed}/${passed} passed`);
})();
