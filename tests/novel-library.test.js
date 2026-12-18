"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const first = "2026-12-01T01:00:00.000Z";
const second = "2026-12-02T01:00:00.000Z";
const third = "2026-12-03T01:00:00.000Z";
const fourth = "2026-12-04T01:00:00.000Z";
const id = "Q80000001";
const alternateId = "Q80000002";
const title = "星海旅行日記";
const originalTitle = "星の旅日記";
const notes = "保留先前寫的筆記";

function candidate(sourceId = id, fields = {}) {
    return { mediaType:"novel",sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",sourceId,
        sourceUrl:"https://www.wikidata.org/wiki/" + sourceId,
        novelEvidence:{ id:sourceId,classes:["Q747381"],countries:["Q17"],languages:["Q5287"] },
        title,titleSource:"zh-tw",originalTitle,aliases:[originalTitle],author:"作者甲",publisher:"出版社甲",...fields };
}

function seeded(item = candidate(), at = first) {
    return V.addSearchedNovel([],item,at).works;
}

function withEntry(works, fields) {
    return works.map(work => ({ ...work,mediaEntries:work.mediaEntries.map(entry => ({ ...entry,...fields })) }));
}

const onlyEntry = works => works[0].mediaEntries[0];
const cloud = works => ({ animeList:[],works,mangaReadHistory:[],watchHistory:[] });
const importInto = (local, incoming, mode = "merge") => V.importBackup(cloud(local),V.createBackup(cloud(incoming)),mode).works;

test("provider evidence is bound to a typed Japanese light novel and is independent of a title or QID", () => {
    for (const qid of [id,alternateId]) {
        const input = candidate(qid);
        const { sourceProvider,sourceId,sourceUrl,sourceFormat,novelEvidence } = input;
        assert.equal(V.findNovelCandidate([],input).status,"new");
        const result = V.addSearchedNovel([],input,first);
        assert.equal(result.status,"added");
        assert.deepEqual({ sourceProvider,sourceId,sourceUrl,sourceFormat,novelEvidence },Object.fromEntries(
            ["sourceProvider","sourceId","sourceUrl","sourceFormat","novelEvidence"].map(key => [key,result.entry[key]])));
        assert.equal(result.entry.totalVolumes,null);
        assert.equal(result.entry.currentVolume,0);
        assert.equal(result.entry.originalTitle,originalTitle);
        assert.notEqual(result.workId,result.mediaId);
        assert.equal(V.findNovelCandidate(result.works,input).status,"existing");
    }
    const proven = candidate();
    const { novelEvidence } = proven;
    assert.equal(V.findNovelCandidate([],candidate(id,{ novelEvidence:{ ...novelEvidence,classes:["Q104213567"],countries:[] } })).status,"new");
    assert.equal(V.findNovelCandidate([],candidate(id,{ novelEvidence:{ ...novelEvidence,languages:[] } })).status,"new");
    for (const bad of [null,{ ...proven,mediaType:"manga" },{ ...proven,sourceFormat:"NOVEL" },
        { ...proven,sourceUrl:"https://www.wikidata.org/wiki/" + alternateId },
        { ...proven,novelEvidence:{ ...novelEvidence,id:alternateId } },
        { ...proven,novelEvidence:{ ...novelEvidence,classes:["Q8274","Q747381"] } },
        { ...proven,novelEvidence:{ ...novelEvidence,classes:["Q100269041","Q747381"] } },
        { ...proven,novelEvidence:{ ...novelEvidence,countries:["Q30"] } },
        { ...proven,novelEvidence:{ ...novelEvidence,languages:["Q1860"] } },
        { ...proven,novelEvidence:{ ...novelEvidence,countries:[],languages:[] } }]) {
        assert.equal(V.addSearchedNovel([],bad,first).status,"invalid");
    }
});

test("adding a search result isolates manga and novel data, never infers title identity, and sanitizes initial fields", () => {
    const manga = V.createStandaloneWork("manga",{id:"m1",title,sourceId:id,sourceProvider:"wikidata",currentChapter:9,notes},first);
    const collection = [manga];
    const record = V.addSearchedNovel(collection,candidate(id,{
        coverUrl:"https://commons.wikimedia.org.evil.example/cover.jpg",totalVolumes:2.5,notes:"外部筆記",currentVolume:500,rating:8
    }),second);
    assert.equal(record.status,"added");
    assert.strictEqual(record.works[0],manga);
    assert.equal(record.entry.coverUrl,"");
    assert.equal(record.entry.currentVolume,0);
    assert.equal(record.entry.notes,"");
    assert.equal(record.entry.rating,null);
    assert.equal(record.entry.totalVolumes,null);
    const trustworthy = "https://commons.wikimedia.org/wiki/Special:FilePath/Novel_cover.jpg?width=240";
    assert.equal(V.addSearchedNovel(record.works,candidate(alternateId,{ coverUrl:trustworthy,totalVolumes:3 }),second).entry.coverUrl,trustworthy);
    const exact = V.addSearchedNovel(record.works,candidate(),third);
    assert.equal(exact.status,"existing");
    assert.strictEqual(exact.works,record.works);
    assert.equal(V.findNovelCandidate(withEntry([record.works[1]],{ mediaType:"Novel" }),candidate()).status,"existing");
    const manual = V.createStandaloneWork("novel",{ id:"old",title:originalTitle,currentVolume:3,rating:8,notes },first);
    const ambiguous = V.addSearchedNovel([manual],candidate(),second);
    assert.equal(ambiguous.status,"ambiguous");
    assert.equal(ambiguous.mediaId,"old");
    assert.equal(onlyEntry(ambiguous.works).notes,notes);
    const otherProvider = V.createStandaloneWork("novel",{ id:"old-external",title,sourceProvider:"other",sourceId:id },first);
    assert.equal(V.findNovelCandidate([otherProvider],candidate()).status,"ambiguous");
    const legacyClaim = V.createStandaloneWork("novel",{ id:"old-q",title:"已改過的名稱",sourceProvider:"wikidata",sourceId:id },first);
    assert.equal(V.findNovelCandidate([legacyClaim],candidate()).status,"ambiguous");
    assert.equal(V.findNovelCandidate(withEntry(record.works,{ deletedAt:third }),candidate()).status,"deleted");
    assert.equal(V.findNovelCandidate([record.works[1],{...record.works[1],workId:"duplicate"}],candidate()).status,"ambiguous");
});

test("round-trip, repeated backup merge and exact re-search leave manual fields, notes and volumes intact", () => {
    const source = seeded();
    const edited = withEntry(source,{ title:"自行修改書名",titleSource:"manual",titleManuallyEdited:true,
        currentVolume:3,totalVolumes:5,novelManualFields:{totalVolumes:true},notes,rating:8.5,updatedAt:second });
    const restored = importInto([],edited,"replace");
    let again = restored;
    for (let i=0;i<3;i++) again = importInto(again,source);
    assert.equal(again.length,1);
    assert.equal(again[0].mediaEntries.length,1);
    assert.deepEqual(onlyEntry(again),onlyEntry(restored));
    const found = V.addSearchedNovel(again,candidate(),third);
    assert.strictEqual(found.works,again);
    assert.equal(found.entry.id,onlyEntry(source).id);
    assert.equal(found.entry.title,"自行修改書名");
    assert.equal(found.entry.currentVolume,3);
    assert.equal(found.entry.totalVolumes,5);
    assert.equal(found.entry.rating,8.5);
    assert.equal(found.entry.notes,notes);
});

test("independent same-source copies converge across two-way import and three-way sync without losing separate edits", () => {
    const local = withEntry(seeded(candidate(),first),{ currentVolume:4,rating:9,updatedAt:third });
    const remote = withEntry(seeded(candidate(),second),{ notes,updatedAt:fourth });
    for (const [a,b] of [[local,remote],[remote,local]]) {
        const merged = V.mergeCloudPayloadThreeWay(null,cloud(a),cloud(b));
        assert.deepEqual(merged.conflicts,[]);
        for (const works of [importInto(a,b),merged.payload.works]) {
            assert.equal(works.length,1);
            assert.equal(works[0].mediaEntries.length,1);
            assert.equal(works[0].workId,local[0].workId);
            assert.equal(onlyEntry(works).id,onlyEntry(local).id);
            assert.equal(onlyEntry(works).createdAt,first);
            assert.equal(onlyEntry(works).currentVolume,4);
            assert.equal(onlyEntry(works).rating,9);
            assert.equal(onlyEntry(works).notes,notes);
        }
    }
    const conflict = V.mergeCloudPayloadThreeWay(null,cloud(withEntry(local,{ notes:"甲" })),cloud(withEntry(remote,{ notes:"乙" })));
    assert.ok(conflict.conflicts.some(item => item.path.at(-1) === "notes"));
});

test("novel tombstones survive a newer stale replica and never remove a manga sibling", () => {
    const novel = onlyEntry(seeded());
    const shared = V.normalizeWork({workId:"shared",title,mediaEntries:[novel,{ id:"manga-sibling",mediaType:"manga",title,
        sourceId:id,sourceProvider:"wikidata",currentChapter:9,notes }],createdAt:first},first);
    const stale = [{ ...shared,mediaEntries:[{ ...novel,currentVolume:5,notes,updatedAt:fourth },shared.mediaEntries[1]] }];
    const deleted = [{ ...shared,mediaEntries:[{ ...novel,deletedAt:third,updatedAt:third },shared.mediaEntries[1]] }];
    for (const [a,b] of [[deleted,stale],[stale,deleted]]) {
        const merged = V.mergeCloudPayloadThreeWay(cloud([shared]),cloud(a),cloud(b));
        for (const works of [importInto(a,b),merged.payload.works]) {
            assert.equal(V.findNovelCandidate(works,candidate()).status,"deleted");
            assert.equal(onlyEntry(works).deletedAt,third);
            assert.equal(onlyEntry(works).notes,notes);
            assert.equal(works[0].mediaEntries[1].currentChapter,9);
            assert.equal(works[0].mediaEntries[1].deletedAt,undefined);
        }
    }
    const forcedId = novel.id;
    const sameLocalIdManga = { ...shared,mediaEntries:[{ ...shared.mediaEntries[1],id:forcedId }] };
    const combined = V.mergeWorks([deleted[0]],[sameLocalIdManga]);
    assert.ok(combined[0].mediaEntries.some(entry => entry.id === forcedId && entry.mediaType === "manga" && entry.currentChapter === 9));
    assert.ok(combined[0].mediaEntries.some(entry => entry.id === forcedId && entry.mediaType === "novel" && entry.deletedAt === third));
});

test("a reserved novel ID cannot overwrite the same local ID with another provider work", () => {
    const authentic = seeded();
    const impostor = withEntry(authentic,{ ...candidate(alternateId),notes:"其他來源資料" });
    assert.equal(V.findNovelCandidate(impostor,candidate()).status,"ambiguous");
    for (const [a,b] of [[authentic,impostor],[impostor,authentic]]) {
        assert.throws(() => importInto(a,b),/來源識別碼/u);
        assert.throws(() => V.mergeCloudPayloadThreeWay(null,cloud(a),cloud(b)),/來源識別碼/u);
    }
    assert.equal(onlyEntry(authentic).sourceId,id);
});

test("repeated merging of a newer catalog replica keeps authored volume totals, author and publisher", () => {
    const source = candidate(id,{ totalVolumes:10 });
    const edited = withEntry(seeded(source,first),{ currentVolume:12,totalVolumes:15,
        author:"修正作者",publisher:"",notes,updatedAt:second });
    const cleared = withEntry(edited,{ totalVolumes:null,author:"",notes:"",novelManualFields:{totalVolumes:true,author:true,publisher:true} });
    const addedLater = seeded(source,third);
    assert.equal(onlyEntry(addedLater).novelCatalogDefaults.totalVolumes,10);
    for (const [state,expected] of [[edited,{totalVolumes:15,author:"修正作者",notes}],
        [cleared,{totalVolumes:null,author:"",notes:""}]]) {
        for (const [a,b] of [[state,addedLater],[addedLater,state]]) {
            const sync = V.mergeCloudPayloadThreeWay(null,cloud(a),cloud(b));
            assert.deepEqual(sync.conflicts,[]);
            const firstMerge = importInto(a,b);
            for (const works of [firstMerge,importInto(firstMerge,addedLater),sync.payload.works]) {
                const entry = onlyEntry(works);
                assert.equal(entry.currentVolume,12);
                assert.equal(entry.totalVolumes,expected.totalVolumes);
                assert.equal(entry.author,expected.author);
                assert.equal(entry.publisher,"");
                assert.equal(entry.notes,expected.notes);
                assert.equal(entry.novelCatalogDefaults.totalVolumes,10);
            }
        }
    }
    const old = works => withEntry(works,{novelCatalogDefaults:undefined});
    assert.equal(onlyEntry(importInto(old(edited),old(addedLater))).totalVolumes,15);
    assert.equal(onlyEntry(V.mergeCloudPayloadThreeWay(null,cloud(old(edited)),cloud(old(addedLater))).payload.works).totalVolumes,15);
});

test("cloud sync asks for an exact pair when two valid novel volume edits become incompatible", () => {
    const base = withEntry(seeded(candidate(id,{totalVolumes:20})),{currentVolume:5,notes});
    const readMore = withEntry(base,{currentVolume:15,notes:"新筆記",updatedAt:second});
    const reduceTotal = withEntry(base,{totalVolumes:10,author:"修正作者",updatedAt:third});
    const volumes = entry => ({currentVolume:entry.currentVolume,totalVolumes:entry.totalVolumes});
    for (const [a,b] of [[readMore,reduceTotal],[reduceTotal,readMore]]) {
        const side = V.mergeCloudPayloadThreeWay(cloud(base),cloud(a),cloud(b));
        assert.equal(side.conflicts.length,1);
        const [conflict] = side.conflicts;
        assert.deepEqual(conflict.path.slice(-2),["@fields","volumes"]);
        assert.deepEqual(conflict.base.value,{currentVolume:5,totalVolumes:20});
        assert.deepEqual(conflict.local.value,volumes(onlyEntry(a)));
        assert.deepEqual(conflict.remote.value,volumes(onlyEntry(b)));
        for (const [choice,winner] of [["local",a],["remote",b]]) {
            const resolved = V.mergeCloudPayloadThreeWay(cloud(base),cloud(a),cloud(b),{
                resolutions:{ [conflict.id]:choice }
            });
            assert.deepEqual(resolved.conflicts,[]);
            const entry = onlyEntry(resolved.payload.works);
            assert.deepEqual(volumes(entry),volumes(onlyEntry(winner)));
            assert.equal(entry.notes,"新筆記");
            assert.equal(entry.author,"修正作者");
            assert.equal(entry.novelManualFields?.totalVolumes,winner === reduceTotal ? true : undefined);
            assert.equal(entry.novelManualFields.author,true);
        }
    }

    // Even when the initial field preference is valid, a lower alternative must
    // be presented as a pair so selecting it cannot produce a second conflict.
    const changedA = withEntry(readMore,{totalVolumes:18});
    const alternative = V.mergeCloudPayloadThreeWay(cloud(base),cloud(changedA),cloud(reduceTotal));
    assert.equal(alternative.conflicts.length,1);
    assert.deepEqual(alternative.conflicts[0].path.slice(-2),["@fields","volumes"]);
    const compatible = V.mergeCloudPayloadThreeWay(cloud(base),cloud(readMore),cloud(withEntry(reduceTotal,{totalVolumes:16})));
    assert.deepEqual(compatible.conflicts,[]);
    assert.deepEqual(volumes(onlyEntry(compatible.payload.works)),{currentVolume:15,totalVolumes:16});

    const downward = withEntry(readMore,{currentVolume:0,notes:"",updatedAt:third});
    const authorEdit = withEntry(readMore,{author:"修正作者",updatedAt:fourth});
    const combined = V.mergeCloudPayloadThreeWay(cloud(readMore),cloud(downward),cloud(authorEdit));
    assert.deepEqual(combined.conflicts,[]);
    assert.equal(onlyEntry(combined.payload.works).currentVolume,0);
    assert.equal(onlyEntry(combined.payload.works).notes,"");
    assert.equal(onlyEntry(combined.payload.works).author,"修正作者");
});

test("legacy volumes are used only when totalVolumes is missing and an explicit clear survives startup and backups", () => {
    const legacy = [{workId:"legacy-book",mediaEntries:[{id:"legacy",mediaType:"novel",title,currentVolume:7,
        volumes:6,notes,rating:8,createdAt:first,updatedAt:first}],createdAt:first}];
    const loaded = V.migrateWorks([],legacy);
    assert.equal(onlyEntry(loaded).currentVolume,7);
    assert.equal(onlyEntry(loaded).totalVolumes,6);
    const cleared = withEntry(loaded,{totalVolumes:null,updatedAt:second});
    for (const works of [V.migrateWorks([],cleared),importInto([],cleared,"replace"),importInto(cleared,loaded)]) {
        const entry = onlyEntry(works);
        assert.equal(entry.volumes,6);
        assert.equal(entry.totalVolumes,null);
        assert.equal(entry.currentVolume,7);
        assert.equal(entry.rating,8);
        assert.equal(entry.notes,notes);
    }
});

test("anime mirroring, backup restore and sync keep a novel sharing the same local ID with another medium", () => {
    for (const sharedId of ["7132098",8457917]) {
        const anime = V.migrateAnime({ id:sharedId,title,category:"watching",currentEpisode:9,notes:"動畫資料",
            createdAt:first,updatedAt:first },first);
        const novel = { id:sharedId,mediaType:"novel",title,currentVolume:7,notes:"小說資料",rating:8,createdAt:first,updatedAt:first };
        const manga = { id:sharedId,mediaType:"manga",title,currentChapter:5,notes:"漫畫資料",createdAt:first,updatedAt:first };
        for (const members of [[novel,{...anime,mediaType:"anime"},manga],[{...anime,mediaType:"anime"},manga,novel]]) {
            const works = [{workId:"shared-legacy",title,mediaEntries:members,createdAt:first,updatedAt:first}];
            const state = { ...cloud(works),animeList:[anime] };
            const rawBackup = V.createBackup(state,{preserveStoredRecords:true});
            const updatedAnime = { ...anime,currentEpisode:10,watched:10,updatedAt:second };
            const migrated = V.migrateWorks([updatedAnime],works,second);
            const replaced = V.importBackup(cloud([]),rawBackup,"replace").works;
            const merged = V.importBackup({...state,animeList:[updatedAnime]},rawBackup,"merge").works;
            const synced = V.mergeCloudPayloadThreeWay(state,{...state,animeList:[updatedAnime]},state).payload.works;
            for (const snapshot of [migrated,replaced,merged,synced]) {
                const result = snapshot[0].mediaEntries;
                assert.equal(snapshot.length,1);
                assert.equal(result.length,3);
                assert.deepEqual(new Set(result.map(entry => entry.mediaType)),new Set(["anime","manga","novel"]));
                assert.ok(result.every(entry => String(entry.id) === String(sharedId)));
                assert.equal(result.find(entry => entry.mediaType === "novel").notes,"小說資料");
                assert.equal(result.find(entry => entry.mediaType === "novel").currentVolume,7);
                assert.equal(result.find(entry => entry.mediaType === "novel").rating,8);
                assert.equal(result.find(entry => entry.mediaType === "manga").currentChapter,5);
                assert.equal(result.find(entry => entry.mediaType === "anime").currentEpisode,snapshot === replaced ? 9 : 10);
            }
        }
    }
});

function titledNovel(works,fields,updatedAt) {
    return V.migrateWorks([],works.map(work => ({ ...work,...fields,updatedAt,
        mediaEntries:work.mediaEntries.map(entry => ({ ...entry,...fields,updatedAt })) })));
}

test("a single manual title on a separately added novel wins and updates its standalone Work", () => {
    const manual = {title:"本機手動書名",titleManuallyEdited:true,titleSource:"manual"};
    const changed = titledNovel(seeded(),manual,second);
    const source = seeded(candidate(),third);
    for (const [a,b] of [[changed,source],[source,changed]]) {
        const merged = V.mergeCloudPayloadThreeWay(null,cloud(a),cloud(b));
        assert.deepEqual(merged.conflicts,[]);
        const [work] = merged.payload.works;
        const [entry] = work.mediaEntries;
        for (const record of [work,entry]) {
            assert.equal(record.title,manual.title);
            assert.equal(record.titleSource,"manual");
            assert.equal(record.titleManuallyEdited,true);
            assert.equal(record.aliases[0],manual.title);
            assert.ok(record.aliases.includes(originalTitle));
        }
    }
});

test("competing novel titles resolve as one group without carrying a rejected title's markers", () => {
    const source = seeded();
    const a = titledNovel(source,{title:"第一個手動書名",titleManuallyEdited:true,titleSource:"manual"},second);
    const b = titledNovel(seeded(candidate(),third),{title:"第二個手動書名",manualTitle:true,titleSource:"manual"},fourth);
    const countryEdition = titledNovel(source,{title:"原名書目版本",titleSource:"original"},third);
    for (const [base,left,right] of [[null,a,b],[null,b,a],[cloud(source),a,countryEdition],[cloud(source),countryEdition,a]]) {
        const merged = V.mergeCloudPayloadThreeWay(base,cloud(left),cloud(right));
        assert.equal(merged.conflicts.length,1);
        const [conflict] = merged.conflicts;
        assert.deepEqual(conflict.path.slice(-2),["@fields","title"]);
        for (const [choice,winner,loser] of [["local",left,right],["remote",right,left]]) {
            const selected = onlyEntry(winner);
            const resolved = V.mergeCloudPayloadThreeWay(base,cloud(left),cloud(right),{ resolutions:{[conflict.id]:choice} });
            assert.deepEqual(resolved.conflicts,[]);
            const [work] = resolved.payload.works;
            for (const record of [work,onlyEntry(resolved.payload.works)]) {
                for (const field of ["title","titleSource","titleManuallyEdited","manualTitle"]) {
                    assert.equal(Object.hasOwn(record,field),Object.hasOwn(selected,field));
                    assert.equal(record[field],selected[field]);
                }
                assert.equal(record.aliases[0],selected.title);
                assert.ok(record.aliases.includes(originalTitle));
                if (onlyEntry(loser).titleSource === "manual") assert.ok(!record.aliases.includes(onlyEntry(loser).title));
            }
        }
    }
});
