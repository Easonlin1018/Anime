"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));
const row = direct => ({ direct:String(direct), parts:["","","","",""], useParts:false });
const sheet = (value = 9) => ({
    version:1, stage:"finished", genre:V.scoreGenres[0], ratings:{ plot:row(value) }
});

test("each medium has 65 criteria, distinct craft and mutually exclusive genre criteria", () => {
    assert.equal(V.scoreGenres.length,15);
    for (const medium of ["anime","manga"]) {
        for (const genre of V.scoreGenres) {
            const groups = V.scoreGroups(medium,genre);
            assert.equal(groups.length,13);
            assert.equal(new Set(groups.map(([key]) => key)).size,13);
            assert.equal(groups.reduce((w,g) => w + g[2],0),100);
            assert.ok(groups.every(g => g[3].length === 5 && g[3].every(([title,prompt]) => title && prompt)));
            assert.deepEqual(groups.slice(7,9).map(g => g[0]),medium === "anime" ? ["motion","audio"] : ["panels","ink"]);
            const card = { ...sheet(),genre,ratings:Object.fromEntries(groups.map(([key]) => [key,row(8.5)])) };
            const result = V.evaluateScorecard(card,medium);
            assert.deepEqual(result,{ total:85,grade:"S",scored:13,answered:13,weight:100,tentative:false });
            for (const stage of ["partial","ongoing","dropped"]) {
                assert.equal(V.evaluateScorecard({ ...card,stage },medium).tentative,true);
            }
            card.ratings.adapt = row("skip");
            const skipped = V.evaluateScorecard(card,medium);
            assert.equal(skipped.weight,97);
            assert.equal(skipped.tentative,false);
        }
    }
});

test("direct and five-part inputs never double count; changed genres do not leak ratings", () => {
    const card = sheet(10);
    card.ratings.plot.parts = ["0","2","skip","", "10"];
    card.ratings.cast = row(6);
    card.ratings.genre0 = row(0);
    card.ratings.genre1 = row(10);
    const evaluate = () => V.evaluateScorecard(card,"manga");
    assert.equal(evaluate().total,62.4); // (10*14 + 6*12 + 0*8) / 34
    card.ratings.plot.useParts = true;
    assert.deepEqual(evaluate(),{ total:37.6,grade:"F",scored:3,answered:2,weight:34,tentative:true });
    card.genre = V.scoreGenres[1];
    assert.equal(evaluate().total,61.2);
    card.ratings.plot.parts[3] = "skip";
    assert.equal(evaluate().answered,3);
    assert.equal(evaluate().total,61.2);
});

test("ten tier boundaries, including zero, and no invented scores on bad or empty legacy data", () => {
    for (const [i,[grade,min]] of V.scoreTiers.entries()) {
        assert.equal(V.tierForScore(min),grade);
        assert.equal(V.tierForScore(min - 0.1),V.scoreTiers[i+1]?.[0] ?? null);
    }
    for (const rating of ["", " ", -1, null, undefined, true, [], {}, "bad", Infinity, 10.1]) {
        assert.equal(V.workScore({ rating },"anime").grade,null);
    }
    assert.equal(V.workScore({ rating:"0" },"manga").grade,"F-");
    assert.equal(V.workScore({ rating:9.5,scorecard:sheet(0) },"anime").grade,"F-");
    assert.equal(V.workScore({ rating:9.5,scorecard:sheet("skip") },"anime").grade,"SSS");
    assert.equal(V.workScore({ scorecard:sheet(10.5) },"manga").grade,null);
    assert.equal(V.workScore({ rating:7,scorecard:{ ...sheet(),version:2 } },"manga").total,70);
});

test("round trip through merge, replace, and cloud rebase keeps notes, scores and the correct anime mirror", () => {
    const now = "2026-12-16T10:00:00.000Z";
    const anime = V.migrateAnime({ id:"a",title:"影像",rating:5,notes:"原筆記",scorecard:sheet(9.5),currentEpisode:5 },now);
    const manga = V.createStandaloneWork("manga",{ id:"m",workId:"book",title:"書本",rating:7,notes:"原書摘",
        scorecard:sheet(0), currentChapter:18 },now);
    const data = { animeList:[anime],works:V.migrateWorks([anime],[manga],now), watchHistory:[],mangaReadHistory:[] };
    const backup = JSON.parse(JSON.stringify(V.createBackup(data)));
    for (const mode of ["merge","replace"]) {
        const result = V.importBackup({ animeList:[],works:[] },backup,mode);
        const entries = result.works.flatMap(work => work.mediaEntries);
        const book = entries.find(e => e.id === "m");
        assert.deepEqual([book.rating,book.notes,book.currentChapter,book.scorecard],[7,"原書摘",18,sheet(0)]);
        for (const entry of [result.animeList[0],entries.find(e => e.id === "a")]) {
            assert.deepEqual([entry.rating,entry.notes,entry.currentEpisode,entry.scorecard],[5,"原筆記",5,sheet(9.5)]);
        }
    }
    const local = structuredClone(data), remote = structuredClone(data);
    delete local.animeList[0].scorecard;
    remote.animeList[0].notes = remote.animeList[0].note = "另一台裝置的筆記";
    const rebased = V.mergeCloudPayloadThreeWay(data,local,remote);
    assert.deepEqual(rebased.conflicts,[]);
    const result = rebased.payload;
    for (const entry of [result.animeList[0],result.works.flatMap(w => w.mediaEntries).find(e => e.id === "a")]) {
        assert.equal(entry.scorecard,undefined);
        assert.equal(entry.rating,5);
        assert.equal(entry.notes,"另一台裝置的筆記");
    }
    const current = V.migrateWorks(local.animeList,local.works,now);
    assert.equal(current.flatMap(w => w.mediaEntries).find(e => e.id === "a").scorecard,undefined);
    remote.animeList[0].scorecard = sheet(4);
    assert.equal(V.mergeCloudPayloadThreeWay(data,local,remote).conflicts.length,1);
});

test("scoring and clearing use their own clock in both backup directions, including stale, deleted and pre-v40 copies", () => {
    const old = "2026-12-05T00:00:00.000Z", progressAt = "2026-12-06T00:00:00.000Z";
    const at = Date.parse("2026-12-07T00:00:00.000Z");
    const anime = V.migrateAnime({ id:"a",title:"影像",rating:5,notes:"原筆記",currentEpisode:4,category:"watching" },old);
    const manga = V.createStandaloneWork("manga",{ id:"m",workId:"book",title:"書本",rating:7,notes:"原書摘",currentChapter:5 },old);
    const base = { animeList:[anime],works:V.migrateWorks([anime],[manga],old), watchHistory:[],mangaReadHistory:[] };
    const book = data => data.works.flatMap(w => w.mediaEntries).find(e => e.id === "m");
    const pair = data => [data.animeList[0],book(data)];
    const score = (source,card,time) => {
        const data = structuredClone(source);
        data.animeList[0] = V.withScorecard(data.animeList[0],card,time);
        const b = book(data), updated = V.withScorecard(b,card,time);
        delete b.scorecard;
        Object.assign(b,updated);
        return data;
    };
    const both = (a,b) => [[a,b],[b,a]].map(([local,other]) =>
        V.importBackup(local,JSON.parse(JSON.stringify(V.createBackup(other))),"merge"));
    const tracked = structuredClone(base);
    Object.assign(tracked.animeList[0],{ watched:8,currentEpisode:8,notes:"新的筆記",updatedAt:progressAt });
    Object.assign(book(tracked),{ currentChapter:9,notes:"新的書摘",updatedAt:progressAt });
    const rated = score(base,sheet(9),at), clear = score(rated,null,at);
    for (const item of pair(rated)) assert.equal(item.updatedAt,old);
    for (const merged of both(rated,tracked)) {
        assert.deepEqual(pair(merged).map(e => [e.notes,e.scorecard,e.rating]),[["新的筆記",sheet(9),5],["新的書摘",sheet(9),7]]);
        assert.equal(merged.animeList[0].currentEpisode,8);
        assert.equal(book(merged).currentChapter,9);
    }
    for (const merged of [...both(clear,rated),...both(base,clear)]) {
        for (const item of pair(merged)) {
            assert.equal(item.scorecard,undefined);
            assert.equal(Date.parse(item.scorecardUpdatedAt),at + 1);
        }
    }
    const deleted = structuredClone(tracked);
    for (const item of pair(deleted)) Object.assign(item,{ deletedAt:progressAt,category:"_deleted" });
    for (const merged of both(deleted,rated)) {
        assert.equal(merged.animeList[0].deletedAt,progressAt);
        assert.equal(book(merged).deletedAt,progressAt);
    }
    const remote = score(base,sheet(4),at+10);
    const sync = V.mergeCloudPayloadThreeWay(base,rated,remote);
    assert.equal(sync.conflicts.length,2);
    const resolutions = Object.fromEntries(sync.conflicts.map(c => [c.id,"remote"]));
    const resolved = V.mergeCloudPayloadThreeWay(base,rated,remote,{ resolutions });
    assert.deepEqual(resolved.conflicts,[]);
    for (const item of pair(resolved.payload)) {
        assert.deepEqual(item.scorecard,sheet(4));
        assert.equal(Date.parse(item.scorecardUpdatedAt),at+10);
    }
});

test("a score from before a deletion or relink cannot cross into the restored or replaced record on cloud sync", () => {
    const old = "2026-12-05T00:00:00.000Z", deletedAt = "2026-12-07T00:00:00.000Z", restoredAt = "2026-12-08T00:00:00.000Z";
    const at = Date.parse(old);
    const anime = V.withScorecard(V.migrateAnime({ id:"a",workId:"video",title:"影像",category:"watching" },old),sheet(8),at);
    const work = V.createStandaloneWork("manga",V.withScorecard({ id:"m",workId:"book",title:"漫畫",currentChapter:3 },sheet(8),at),old);
    const book = work.mediaEntries[0];
    const snapshot = (a,m) => ({ animeList:[a],works:V.migrateWorks([a],[{ ...work,mediaEntries:[m] }],old) });
    const base = snapshot(anime,book);
    const stale = snapshot(V.withScorecard(anime,sheet(9),at+1),V.withScorecard(book,sheet(9),at+1));
    const restored = snapshot(
        { ...anime, animeRestoredFromDeletedAt:deletedAt, animeRestoredAt:restoredAt, updatedAt:restoredAt },
        { ...book, mangaRestoredFromDeletedAt:deletedAt, mangaRestoredAt:restoredAt, updatedAt:restoredAt });
    const relinked = snapshot(
        { ...anime, source:"AniList",anilistId:98543,sourceId:"98543" },
        { ...book, sourceProvider:"anilist",sourceId:"98544",anilistMangaId:98544 });
    for (const current of [restored,relinked]) {
        for (const [left,right] of [[current,stale],[stale,current]]) {
            const { payload,conflicts } = V.mergeCloudPayloadThreeWay(base,left,right);
            assert.deepEqual(conflicts,[]);
            for (const entry of [...payload.animeList,...payload.works.flatMap(w => w.mediaEntries)]) {
                assert.deepEqual(entry.scorecard,sheet(8));
                assert.equal(entry.scorecardUpdatedAt,old);
            }
        }
    }
});
