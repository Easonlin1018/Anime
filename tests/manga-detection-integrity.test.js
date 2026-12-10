"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const appSourcePath = require("./release-path.cjs");
const V = require(appSourcePath("v11-core.js"));

const now = "2026-12-10T08:15:00.000Z";

function fixture({ animeId = 105, mangaId = 205, qid = "Q305" } = {}) {
    const anime = {
        id:"anime-local", mediaType:"anime", title:"同名作品", source:"anilist", anilistId:animeId,
        sourceId:String(animeId), category:"watching", currentEpisode:5,
        notes:"保留動畫筆記", rating:9, createdAt:now, updatedAt:now
    };
    const work = {
        workId:"anime-work", title:anime.title, aliases:["自訂別名"], mediaEntries:[anime],
        updatedAt:now, createdAt:now, extra:{ arbitrary:"preserved" }
    };
    const candidate = {
        mediaType:"manga", sourceProvider:"wikidata", sourceId:qid,
        sourceUrl:"https://www.wikidata.org/wiki/" + qid, anilistMangaId:mangaId,
        animeSourceId:String(animeId), title:"同名作品", relationType:"SOURCE",
        totalChapters:51, totalVolumes:12, author:"合成作者"
    };
    return { anime, work, candidate, request:{ workId:work.workId, animeId:anime.id, animeSourceId:String(animeId), candidate } };
}

function mangaWork(entry = {}) {
    return {
        workId:"manga-work", title:"舊漫畫收藏",
        mediaEntries:[{
            id:"manga-local", mediaType:"manga", title:"舊漫畫收藏", currentChapter:19, currentVolume:3,
            rating:8, notes:"保留閱讀筆記", relationLocked:true, createdAt:now, updatedAt:now, ...entry
        }]
    };
}

test("Wikidata detection adds one original manga and preserves unrelated entries under either ID set", () => {
    for (const ids of [{ animeId:105, mangaId:205, qid:"Q305" }, { animeId:881, mangaId:991, qid:"Q99102" }]) {
        const { anime, work, candidate, request } = fixture(ids);
        const unrelated = mangaWork({ sourceProvider:"other", sourceId:String(ids.mangaId), title:candidate.title });
        const works = [work, unrelated];
        const result = V.addDetectedManga(works, request, now);
        assert.equal(result.added, true);
        assert.equal(result.reason, "added");
        assert.equal(result.workId, work.workId);
        assert.strictEqual(result.works[1], unrelated);
        assert.strictEqual(result.works[0].mediaEntries[0], anime);
        assert.deepEqual(result.works[0].extra, work.extra);
        assert.equal(work.mediaEntries.length, 1);
        assert.equal(result.entry.currentChapter, 0);
        assert.equal(result.entry.totalChapters, 51);
        assert.equal(result.entry.totalVolumes, 12);
        assert.equal(result.entry.sourceProvider, "wikidata");
        assert.equal(result.entry.anilistMangaId, String(ids.mangaId));
        assert.equal(result.entry.sourceId, ids.qid);
        assert.equal(result.entry.relationLocked, true);
        const again = V.addDetectedManga(result.works, request, now);
        assert.equal(again.reason, "existing");
        assert.strictEqual(again.works, result.works);
        assert.equal(again.entry.id, result.entry.id);
    }
});

test("existing exact manga opens the original work with its saved identity and reading data", () => {
    const { work, candidate, request } = fixture();
    for (const evidence of [
        { sourceId:"205", dataSource:"AniList relations" },
        { sourceUrl:"https://anilist.co/manga/205/Title/" },
        { sourceProvider:"wikidata", sourceId:"Q305", sourceUrl:"https://www.wikidata.org/wiki/Q305" }
    ]) {
        const existing = mangaWork(evidence);
        const works = [work, existing];
        const before = JSON.stringify(works);
        assert.deepEqual(V.findMangaCandidate(works, candidate), {
            status:"existing", workId:existing.workId, mediaId:existing.mediaEntries[0].id
        });
        const result = V.addDetectedManga(works, request);
        assert.equal(result.added, false);
        assert.equal(result.reason, "existing");
        assert.equal(result.workId, existing.workId);
        assert.strictEqual(result.entry, existing.mediaEntries[0]);
        assert.strictEqual(result.works, works);
        assert.equal(JSON.stringify(works), before);
    }
});

test("source ambiguity and manga tombstones are never eligible for a fresh add", () => {
    const { work, request } = fixture();
    const blocked = [
        ["deleted", [mangaWork({ sourceProvider:"anilist", sourceId:"205", deletedAt:now })]],
        ["deleted", [{ ...mangaWork({ sourceProvider:"anilist", sourceId:"205" }), deletedAt:now }]],
        ["conflict", [mangaWork({ sourceProvider:"wikidata", sourceId:"Q777", anilistMangaId:"205" })]],
        ["conflict", [mangaWork({ sourceProvider:"wikidata", sourceId:"Q305", anilistMangaId:"777" })]],
        ["conflict", [mangaWork({ sourceProvider:"anilist", sourceId:"777", sourceUrl:"https://anilist.co/manga/205" })]],
        ["conflict", [mangaWork({ source:"other", dataSource:"AniList relations", sourceId:"205" })]],
        ["conflict", [mangaWork({ sourceProvider:"anilist", sourceId:"205" }), { ...mangaWork({ sourceProvider:"anilist", sourceId:"205" }), workId:"another" }]],
        ["conflict", [mangaWork({ sourceProvider:"anilist", sourceId:"205" }), { ...mangaWork(), workId:"another" }]]
    ];
    for (const [reason, others] of blocked) {
        const works = [work, ...others];
        const result = V.addDetectedManga(works, request, now);
        assert.equal(result.reason, reason);
        assert.equal(result.added, false);
        assert.strictEqual(result.works, works);
    }
});

test("same names and unrelated source IDs do not by themselves identify a manga", () => {
    const { work, candidate } = fixture();
    const unrelated = [
        mangaWork({ title:candidate.title, sourceId:"205" }),
        { ...mangaWork({ id:"m2", title:candidate.title, sourceProvider:"myanimelist", sourceId:"205" }), workId:"w2" },
        { ...mangaWork({ id:"m3", title:candidate.title, sourceProvider:"anilist", sourceId:"206" }), workId:"w3" }
    ];
    assert.deepEqual(V.findMangaCandidate([work, ...unrelated.slice(1)], candidate), { status:"new" });
    const worksWithManualEntry = [work, ...unrelated];
    assert.deepEqual(V.findMangaCandidate(worksWithManualEntry, candidate), {
        status:"possible", workId:unrelated[0].workId, mediaId:unrelated[0].mediaEntries[0].id
    });
    const uncertain = V.addDetectedManga(worksWithManualEntry, {workId:work.workId,animeId:work.mediaEntries[0].id,
        animeSourceId:candidate.animeSourceId,candidate});
    assert.equal(uncertain.reason,"possible");
    assert.strictEqual(uncertain.works,worksWithManualEntry);
    for (const changes of [
        { mediaType:"novel" }, { relationType:"ALTERNATIVE" },
        { sourceUrl:"https://www.wikidata.org.example/wiki/Q305" }, { sourceId:"305" },
        { anilistMangaId:"unknown" }
    ]) {
        assert.deepEqual(V.findMangaCandidate([work], { ...candidate, ...changes }), { status:"unverified" });
    }
});

test("writer guard refuses records deleted, relinked, moved, duplicated, or already occupied after discovery", () => {
    const { anime, work, request } = fixture();
    const changed = changes => ({ ...work, mediaEntries:[{ ...anime, ...changes }] });
    const scenarios = [
        ["stale", [changed({ deletedAt:now })]],
        ["stale", [changed({ category:"_deleted" })]],
        ["stale", [changed({ sourceId:"106", anilistId:106 })]],
        ["stale", [{ ...work, workId:"moved" }]],
        ["stale", [work, { ...work, workId:"other" }]],
        ["stale", [work, { ...changed({ id:"other-id" }), workId:"other" }]],
        ["stale", [work, { ...changed({ id:"other-id", source:"other", sourceId:"other", anilistId:105 }), workId:"other" }]],
        ["occupied", [{ ...work, mediaEntries:[anime, mangaWork().mediaEntries[0]] }]]
    ];
    for (const [reason, works] of scenarios) {
        const result = V.addDetectedManga(works, request, now);
        assert.equal(result.reason, reason);
        assert.equal(result.added, false);
        assert.strictEqual(result.works, works);
    }
});

test("saved manga identity and reading history survive the JSON backup and restore route", () => {
    const { anime, work, request, candidate } = fixture();
    const added = V.addDetectedManga([work], request, now);
    const progress = V.updateMangaProgress(added.works, added.entry.id, 3, 0, now);
    const backup = V.createBackup({ animeList:[anime], works:progress.works, mangaReadHistory:[progress.historyRecord] });
    const restored = V.importBackup({ animeList:[], works:[], mangaReadHistory:[] }, JSON.stringify(backup), "replace");
    const match = V.findMangaCandidate(restored.works, candidate);
    assert.equal(match.status, "existing");
    assert.equal(match.mediaId, added.entry.id);
    assert.equal(restored.works[0].mediaEntries.find(item => item.id === match.mediaId).currentChapter, 3);
    assert.equal(restored.mangaReadHistory[0].mediaId, added.entry.id);
    assert.equal(restored.mangaReadHistory[0].deltaChapters, 3);
});

test("backup merge preserves both local reading IDs instead of merging bare Q identifiers", () => {
    const { anime, work, request, candidate } = fixture();
    const added = V.addDetectedManga([work], request, now);
    const local = {
        ...added.works[0],
        mediaEntries:[anime, { ...added.entry, currentChapter:12, notes:"原本的閱讀紀錄" }]
    };
    const imported = {
        ...local,
        mediaEntries:[anime, { ...added.entry, id:"another-reading-id", currentChapter:3, notes:"另一份備份閱讀紀錄" }]
    };
    for (const incoming of [imported, {
        ...imported,
        mediaEntries:[anime, { ...imported.mediaEntries[1], sourceProvider:"other", sourceUrl:"" }]
    }]) {
        const merged = V.mergeWorks([local], [incoming]);
        const reading = merged[0].mediaEntries.filter(entry => entry.mediaType === "manga");
        assert.equal(reading.length, 2);
        assert.equal(reading.find(entry => entry.id === added.entry.id).currentChapter, 12);
        assert.equal(reading.find(entry => entry.id === "another-reading-id").currentChapter, 3);
    }
    const ambiguous = V.mergeWorks([local], [imported]);
    assert.equal(V.findMangaCandidate(ambiguous, candidate).status, "conflict");
});
