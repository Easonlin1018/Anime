"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const created = "2026-12-09T02:00:00.000Z";
const edited = "2026-12-12T03:00:00.000Z";
const later = "2026-12-13T03:00:00.000Z";
const workId = "qa-frieren-work";
const mediaId = "qa-frieren-manga";
const mangaId = "118586";
const edition = {kind:"ja-serialization"};
const range = (from,to = from) => ({from,to});
const original = {
    id:mediaId,mediaType:"manga",title:"葬送的芙莉蓮",sourceProvider:"anilist",sourceId:mangaId,
    sourceUrl:`https://anilist.co/manga/${mangaId}`,sourceFormat:"MANGA",anilistMangaId:mangaId,
    dataSource:"AniList",currentChapter:95,currentVolume:12,rating:9,notes:"既有閱讀筆記",
    animeAdaptedToChapter:59,animeAdaptedToVolume:7
};

function library(overrides) {
    const manga = V.createStandaloneWork("manga",{...original,...overrides,workId},created);
    return [manga];
}

function record(id, animeId, overrides = {}) {
    return {id,anime:{id:animeId,format:"TV",label:"同名動畫"},edition,chapterRanges:[range(1,60)],volumeRanges:[],
        source:{url:"https://example.org/edition-guide",checkedOn:"2026-12-11"},notes:"",updatedAt:edited,...overrides};
}

function proof(overrides = {}) {
    return { ...record("never-a-stored-source","154587"),kind:"official",manga:{provider:"anilist",id:mangaId},nextChapter:61,...overrides };
}

function manga(works) { return works[0].mediaEntries[0]; }
function context(works, options = {}) {
    return {workId,mediaId,snapshot:V.mangaAdaptationEditSnapshot(works[0],manga(works)),...options};
}
function project(entry, ...verifiedEvidence) {
    return V.projectMangaAdaptation(entry,{verifiedEvidence,now:new Date(later)});
}

test("coverage accepts exact animation IDs and positive whole ranges, preserving gaps", () => {
    assert.equal(V.mangaAdaptationAnimeId("https://anilist.co/anime/154587/Sousou-no-Frieren/"),"154587");
    assert.equal(V.mangaAdaptationAnimeId("154587"),"154587");
    for (const value of ["0154587","https://anilist.co/manga/154587","http://anilist.co/anime/154587",
        "https://anilist.co.other.test/anime/154587","https://someone@anilist.co/anime/154587","https://anilist.co/anime/154587/too/many"]) {
        assert.equal(V.mangaAdaptationAnimeId(value),"",value);
    }
    assert.deepEqual(V.parseMangaAdaptationRanges("１～３、5—8, 9, 12"),[range(1,3),range(5,9),range(12)]);
    assert.deepEqual(V.parseMangaAdaptationRanges(""),[]);
    for (const value of ["0","5.5","4–2","5、","1–2–3","1 2","1e3","9007199254740992"]) {
        assert.equal(V.parseMangaAdaptationRanges(value),null,value);
    }
});

test("same-title season and movie stay independent across editions, with no title-based recommendation", () => {
    for (const [season,sequel,movieId] of [["154587","197203","200077"],["1900001000","1900001001","1900001002"]]) {
        const works = library({adaptationCoverage:[
            record("first",season), record("second",sequel,{chapterRanges:[range(61,82),range(84,98)]}),
            record("movie",movieId,{anime:{id:movieId,format:"MOVIE",label:"同名動畫"},chapterRanges:[],volumeRanges:[range(5,6)]}),
            record("alternate",season,{edition:{kind:"ja-volume"},chapterRanges:[],volumeRanges:[range(1,6)]})
        ]});
        const groups = project(manga(works));
        assert.equal(groups.length,4);
        assert.equal(groups.filter(group => group.anime.id === season).length,2);
        assert.equal(groups.find(group => group.anime.id === sequel).skips,true);
        assert.equal(groups.find(group => group.anime.id === movieId).anime.format,"MOVIE");
        assert.ok(groups.every(group => group.advice === null));
        assert.deepEqual([manga(works).currentChapter,manga(works).animeAdaptedToChapter,manga(works).animeAdaptedToVolume],[95,59,7]);
    }
});

test("verified advice requires the same exact manga, anime, edition, continuous coverage and an explicit next chapter", () => {
    const entry = manga(library({adaptationCoverage:[record("first","154587"),record("alternate","154587",{edition:{kind:"ja-volume"}})]}));
    const [first] = project({...entry,adaptationCoverage:[{...entry.adaptationCoverage.find(item => item.id === "first"),
        source:{kind:"official",url:"https://example.org/declared-official",checkedOn:"2026-12-11"},nextChapter:61}],verifiedEvidence:[proof()]});
    assert.equal(first.advice,null);
    assert.equal(first.entries[0].source.kind,"citation");
    const correct = project(entry,proof());
    assert.equal(correct.find(group => group.edition.kind === "ja-serialization").advice.chapter,61);
    assert.equal(correct.find(group => group.edition.kind === "ja-volume").advice,null);
    for (const invalid of [
        proof({manga:{provider:"anilist",id:"141479"}}),proof({anime:{id:"199111",format:"TV"}}),
        proof({anime:{id:"154587",format:"MOVIE"}}),proof({edition:{kind:"other",label:"繁中版"}}),
        proof({source:{url:"https://example.org/no-date"}}),proof({source:{url:"https://example.org/future",checkedOn:"2030-01-01"}}),
        proof({nextChapter:62}),proof({nextChapter:undefined}),proof({kind:"manual"}),
        proof({chapterRanges:[range(1,59),range(61,65)],nextChapter:66}),proof({chapterRanges:[],volumeRanges:[range(1,10)]})
    ]) assert.ok(project(entry,invalid).every(group => group.advice === null));
    assert.deepEqual(project({...entry,deletedAt:later},proof()),[]);
    assert.ok(project({...entry,sourceId:"7788"},proof()).every(group => group.advice === null));
});

test("conflicting independent citations remain visible, and manual records never qualify unverified suggestions", () => {
    const shares = library({adaptationCoverage:[record("one","154587"),record("two","154587",{
        chapterRanges:[range(1,59)],source:{url:"https://example.net/second-source",checkedOn:"2026-12-12"}
    })]});
    const [group] = project(manga(shares),proof());
    assert.equal(group.entries.length,2);
    assert.equal(group.conflict,true);
    assert.equal(group.advice,null);

    const manual = library({adaptationCoverage:[record("user-entry","154587",{source:{},notes:"自填"})]});
    assert.equal(project(manga(manual))[0].entries[0].source.kind,"manual");
    assert.equal(project(manga(manual))[0].advice,null);
    const diff = project(manga(library({adaptationCoverage:[record("one","154587")]})),proof(),proof({nextChapter:62}));
    assert.equal(diff[0].conflict,true);
    assert.equal(diff[0].advice,null);
});

test("a publisher can explicitly suggest a starting volume without supplying chapter or coverage bounds", () => {
    const source = {label:"講談社官方來源",url:"https://kodansha.us/2024/04/05/kodanshas-spring-2024-anime-season/",checkedOn:"2026-12-13"};
    for (const [animation,currentManga,unrelatedWikidata] of [["151970","122063","Q42"],["1900001773","1900001337","Q710000001"]]) {
        const publisher = {kind:"official",manga:{provider:"anilist",id:currentManga},
            anime:{id:animation,format:"TV",label:"第一季"},edition:{kind:"other",label:"講談社英文單行本"},source,nextVolume:7};
        const entry = manga(library({sourceId:currentManga, anilistMangaId:currentManga,sourceUrl:`https://anilist.co/manga/${currentManga}`}));
        assert.equal(entry.adaptationCoverage,undefined);
        const [official] = project(entry,publisher);
        assert.equal(official.anime.id,animation);
        assert.equal(official.edition.label,"講談社英文單行本");
        assert.deepEqual(official.entries,[]);
        assert.deepEqual(official.verifiedSources[0].chapterRanges,[]);
        assert.deepEqual(official.verifiedSources[0].volumeRanges,[]);
        assert.equal(official.advice.volume,7);
        assert.equal(official.advice.chapter,undefined);
        assert.deepEqual(project({...entry,title:"同名", sourceId:"199999999", anilistMangaId:"199999999",
            sourceUrl:"https://anilist.co/manga/199999999"},publisher),[]);
        assert.deepEqual(project({...entry,sourceProvider:undefined},publisher),[]);
        assert.deepEqual(project({...entry,sourceProvider:"wikidata",dataSource:"Wikidata",sourceId:unrelatedWikidata,
            sourceUrl:`https://www.wikidata.org/wiki/${unrelatedWikidata}`,anilistMangaId:currentManga},publisher),[]);
        assert.deepEqual(project(entry,{...publisher,nextVolume:"7"}),[]);
        assert.deepEqual(project({...entry,verifiedEvidence:[publisher]}),[]);
        const [disputed] = project(entry,publisher,{...publisher,nextVolume:8,source:{...source,url:"https://example.org/a-second-source"}});
        assert.equal(disputed.conflict,true);
        assert.equal(disputed.advice,null);
        assert.deepEqual(disputed.verifiedSources.map(row => row.nextVolume),[7,8]);
        const groups = project({...entry,adaptationCoverage:[record("other-cut","176508"),
            record("other-edition",animation,{edition:{kind:"ja-volume"}})]},publisher);
        assert.equal(groups.find(group => group.anime.id === "176508").advice,null);
        assert.equal(groups.find(group => group.edition.kind === "ja-volume").advice,null);
        assert.equal(groups.find(group => group.edition.label === "講談社英文單行本").advice.volume,7);
        for (const source of [{},{url:"https://example.net/alternate-range",checkedOn:"2026-12-12"}]) {
            const coverage = volumes => record("same-cut",animation,{edition:publisher.edition,chapterRanges:[],volumeRanges:volumes,source});
            const [conflict] = project({...entry,adaptationCoverage:[coverage([range(1,9)])]},publisher);
            assert.equal(conflict.conflict,true);
            assert.equal(conflict.advice,null);
            assert.equal(conflict.verifiedSources[0].nextVolume,7);
            assert.deepEqual(conflict.entries[0].volumeRanges,[range(1,9)]);
            const [partialVolume] = project({...entry,adaptationCoverage:[coverage([range(1,7)])]},publisher);
            assert.equal(partialVolume.conflict,false);
            assert.equal(partialVolume.advice.volume,7);
        }
    }
});

test("precise add, edit and delete change only coverage; stale, moved, deleted and ambiguous media refuse edits", () => {
    const works = library();
    const previous = manga(works);
    const fields = record("not-trusted-an-existing-id","154587");
    const add = V.changeMangaAdaptationCoverage(works,context(works,{coverage:fields}),edited);
    assert.equal(add.reason,"saved");
    const {adaptationCoverage,updatedAt,...preserved} = manga(add.works);
    const {updatedAt:originalUpdatedAt,...unmodified} = previous;
    assert.deepEqual(preserved,unmodified);
    const [rangeEntry] = adaptationCoverage;
    assert.notEqual(rangeEntry.id,fields.id);
    assert.equal(updatedAt,originalUpdatedAt);
    assert.equal(add.works[0].updatedAt,works[0].updatedAt);
    assert.equal(rangeEntry.updatedAt,edited);
    assert.equal(V.changeMangaAdaptationCoverage(works,context(works,{coverage:{...fields,source:{url:"javascript:alert(1)"}}}),edited).reason,"invalid");
    assert.equal(V.changeMangaAdaptationCoverage(works,context(works,{coverage:{...fields,source:{checkedOn:"2099-12-12"}}}),edited).reason,"invalid");
    const selection = context(add.works,{coverageId:rangeEntry.id,updatedAt:rangeEntry.updatedAt,coverage:{...fields,notes:"修訂"}});
    const update = V.changeMangaAdaptationCoverage(add.works,selection,later);
    assert.equal(manga(update.works).adaptationCoverage[0].notes,"修訂");
    assert.equal(manga(update.works).updatedAt,originalUpdatedAt);
    assert.equal(V.changeMangaAdaptationCoverage(update.works,selection,later).reason,"stale");
    const changedSource = library({sourceId:"199111",adaptationCoverage});
    assert.equal(V.changeMangaAdaptationCoverage(changedSource,selection,later).reason,"stale");
    assert.equal(V.changeMangaAdaptationCoverage([{...works[0],workId:"different-work"}],selection,later).reason,"missing");
    assert.equal(V.changeMangaAdaptationCoverage([...add.works,{...add.works[0],workId:"duplicate"}],selection,later).reason,"missing");
    assert.equal(V.changeMangaAdaptationCoverage(library({deletedAt:later,adaptationCoverage}),selection,later).reason,"stale");
    const remove = V.changeMangaAdaptationCoverage(update.works,context(update.works,{coverageId:rangeEntry.id,updatedAt:later,remove:true}),later);
    assert.equal(remove.reason,"deleted");
    assert.ok(manga(remove.works).adaptationCoverage[0].deletedAt);
    assert.equal(manga(remove.works).updatedAt,originalUpdatedAt);
    assert.deepEqual(project(manga(remove.works)),[]);
});

test("a real later coverage-only edit cannot overwrite another device's progress or notes in either merge order", () => {
    const works = library({currentChapter:4,notes:"Old note"});
    const reader = V.updateMangaProgress(works,mediaId,10,0,edited);
    const freshWork = {...reader.work,mediaEntries:[{...reader.media,notes:"New note"}]};
    const authorship = V.changeMangaAdaptationCoverage(works,context(works,{coverage:record("season","154587")}),later);
    assert.equal(authorship.changed,true);
    assert.equal(manga(authorship.works).updatedAt,manga(works).updatedAt);
    const edits = {animeList:[],works:authorship.works,mangaReadHistory:[]};
    const readings = {animeList:[],works:[freshWork],mangaReadHistory:[reader.historyRecord]};
    for (const [local,remote] of [[readings,edits],[edits,readings]]) {
        for (const merged of [V.mergeCloudPayload(local,remote),V.importBackup(local,V.createBackup(remote),"merge")]) {
            assert.equal(manga(merged.works).currentChapter,14);
            assert.equal(manga(merged.works).lastReadAt,edited);
            assert.equal(manga(merged.works).notes,"New note");
            assert.equal(manga(merged.works).adaptationCoverage[0].updatedAt,later);
            assert.equal(manga(merged.works).updatedAt,edited);
            assert.equal(merged.works[0].updatedAt,edited);
            assert.deepEqual(merged.mangaReadHistory,[reader.historyRecord]);
        }
    }
});

test("older backup and cloud merges keep coverage edits and tombstones independently of reading metadata", () => {
    const old = library();
    const live = library({adaptationCoverage:[record("season","154587")]});
    const other = library({adaptationCoverage:[record("movie","200077",{anime:{id:"200077",format:"MOVIE"}})]});
    const updatedReading = [{ ...old[0],mediaEntries:[{...manga(old),updatedAt:later,currentChapter:107}] }];
    const history = [{id:"read-old",workId,mediaId,deltaChapters:2,deltaVolumes:0,timestamp:created}];
    const payload = works => ({animeList:[],works,mangaReadHistory:history});
    const latestBackup = V.createBackup(payload(live));
    const replaced = V.importBackup(payload(old),latestBackup,"replace");
    assert.deepEqual(manga(replaced.works).adaptationCoverage,manga(live).adaptationCoverage);
    assert.deepEqual(replaced.mangaReadHistory,history);
    for (const [left,right] of [[live,updatedReading],[updatedReading,live]]) {
        const merged = V.mergeCloudPayload(payload(left),payload(right));
        assert.equal(manga(merged.works).currentChapter,107);
        assert.equal(manga(merged.works).animeAdaptedToChapter,59);
        assert.equal(manga(merged.works).adaptationCoverage.length,1);
        assert.deepEqual(merged.mangaReadHistory,history);
    }
    assert.equal(manga(V.mergeWorks(live,other)).adaptationCoverage.length,2);
    const deleted = V.changeMangaAdaptationCoverage(live,context(live,{coverageId:"season",updatedAt:edited,remove:true}),later).works;
    const replay = V.importBackup(payload(deleted),latestBackup,"merge");
    assert.ok(manga(replay.works).adaptationCoverage[0].deletedAt);
    assert.deepEqual(project(manga(replay.works)),[]);
    const unrelatedId = {...manga(old),id:"another-local-manga",updatedAt:later};
    const both = V.mergeWorks(live,[{...old[0],mediaEntries:[unrelatedId]}]);
    assert.equal(both[0].mediaEntries.length,2);
    assert.equal(both[0].mediaEntries.find(entry => entry.id === unrelatedId.id).adaptationCoverage,undefined);
});

test("same-revision conflicting records are preserved for independent review", () => {
    const left = library({adaptationCoverage:[record("same","154587")]});
    const right = library({adaptationCoverage:[record("same","154587",{chapterRanges:[range(4,20)]})]});
    for (const [a,b] of [[left,right],[right,left]]) {
        const combined = V.mergeWorks(a,b);
        const [group] = project(manga(combined),proof());
        assert.equal(group.entries.length,2);
        assert.ok(group.entries.every(entry => entry.conflictingRevision));
        assert.equal(group.conflict,true);
        assert.equal(group.advice,null);
    }
});
