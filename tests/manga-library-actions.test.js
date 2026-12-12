"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const created = "2026-12-01T01:00:00.000Z";
const deleted = "2026-12-12T01:00:00.000Z";
const restored = "2026-12-12T03:00:00.000Z";
const title = "葬送的芙莉蓮";
const coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/b118586.jpg";
const mangaId = "book-local";
const workId = "work-local";
const target = { workId, mediaId:mangaId };

const candidate = changes => ({
    mediaType:"manga", title, aliases:["葬送のフリーレン"], sourceProvider:"anilist", sourceId:"118586",
    sourceUrl:"https://anilist.co/manga/118586", sourceFormat:"MANGA", anilistMangaId:"118586",
    dataSource:"AniList", relationType:"SEARCH", status:"finished", totalChapters:147, totalVolumes:15,
    author:"山田鐘人", year:2020, coverUrl, ...changes
});

function library(manga = {}) {
    const work = V.normalizeWork({workId,title,updatedAt:created,mediaEntries:[
        { id:"anime",mediaType:"anime",title,source:"anilist",sourceId:"154587",anilistId:154587,category:"watching",currentEpisode:5 },
        { id:mangaId,mediaType:"manga",title,notes:"留下的閱讀筆記",rating:9,readingStatus:"reading",currentChapter:15,currentVolume:2,
            totalChapters:35,totalVolumes:6,manuallyLinked:true,relationLocked:true,...manga },
        { id:"novel",mediaType:"novel",title:"外傳小說",currentVolume:1 }
    ]},created);
    return [work,V.createStandaloneWork("manga",{id:"other-book",workId:"other-work",title:"其他漫畫"},created)];
}

function history() {
    return [{ id:"reading-history",workId,mediaId:mangaId,deltaChapters:3,deltaVolumes:1,timestamp:created }];
}

const mangaFrom = works => works.find(work => work.workId === workId)?.mediaEntries.find(entry => entry.id === mangaId);

test("deletion marks only the exact manga entry and preserves all manual data and sibling media", () => {
    const works = library();
    const unchanged = JSON.stringify(works);
    const result = V.deleteMangaEntry(works,target,deleted);
    assert.equal(result.found,true);
    assert.equal(result.changed,true);
    assert.equal(JSON.stringify(works),unchanged);
    assert.strictEqual(result.works[1],works[1]);
    assert.equal(result.works[0].deletedAt,undefined);
    assert.equal(result.works[0].updatedAt,deleted);
    assert.strictEqual(result.works[0].mediaEntries[0],works[0].mediaEntries[0]);
    assert.strictEqual(result.works[0].mediaEntries[2],works[0].mediaEntries[2]);
    assert.deepEqual(mangaFrom(result.works),{
        ...mangaFrom(works),deletedAt:deleted,mangaRestoredFromDeletedAt:null,mangaRestoredAt:null,updatedAt:deleted
    });
    assert.equal(V.updateMangaProgress(result.works,mangaId,1,0,restored).found,false);
    assert.deepEqual(V.deleteMangaEntry(result.works,target,restored),{works:result.works,found:true,changed:false});
});

test("deletion or restoration reject missing, moved, duplicate and cross-media local IDs", () => {
    const works = library();
    const examples = [
        [works,{ ...target,workId:"different-work" }], [works,{...target,mediaId:"novel"}], [works,null],
        [[...works,{...works[0],mediaEntries:[]}],target],
        [[...works,{...works[1],workId:"conflicting-work",mediaEntries:[{...works[0].mediaEntries[2],id:mangaId}]}],target],
        [[{...works[0],deletedAt:deleted},works[1]],target],
        [[{...works[0],mediaEntries:mangaFrom(works)}],target]
    ];
    for (const [collection,selection] of examples) {
        for (const apply of [V.deleteMangaEntry,V.restoreDeletedMangaEntry]) {
            const result = apply(collection,selection,restored);
            assert.equal(result.found,false);
            assert.equal(result.changed,false);
            assert.strictEqual(result.works,collection);
        }
    }
    assert.deepEqual(V.deleteMangaEntry(works,target,"not valid"),{works,found:true,changed:false});
});

test("restoration requires the exact current deletion token and original catalog data and IDs", () => {
    const works = library(candidate({relationType:""}));
    const removed = V.deleteMangaEntry(works,target,deleted);
    assert.equal(V.findMangaCandidate(removed.works,candidate()).status,"deleted");
    assert.equal(V.addSearchedManga(removed.works,candidate(),restored).status,"deleted");
    assert.equal(V.restoreDeletedMangaEntry(removed.works,target,restored).changed,false);
    assert.equal(V.restoreDeletedMangaEntry(removed.works,{...target,deletedAt:created},restored).changed,false);
    const result = V.restoreDeletedMangaEntry(removed.works,{...target,deletedAt:deleted},deleted);
    const manga = mangaFrom(result.works);
    assert.equal(result.changed,true);
    assert.equal(manga.id,mangaId);
    assert.equal(manga.sourceId,"118586");
    assert.equal(manga.deletedAt,null);
    assert.equal(manga.mangaRestoredFromDeletedAt,deleted);
    assert.ok(manga.updatedAt > deleted);
    assert.equal(manga.mangaRestoredAt,manga.updatedAt);
    const removedAgain = V.deleteMangaEntry(result.works,target,deleted).works;
    assert.notEqual(mangaFrom(removedAgain).deletedAt,deleted);
    assert.equal(V.restoreDeletedMangaEntry(removedAgain,{...target,deletedAt:deleted},restored).changed,false);
    assert.equal(V.findMangaCandidate(removedAgain,candidate()).status,"deleted");
});

test("older merged backups and cloud replicas cannot revive a deleted manga; exact undo sync retains its ID and history", () => {
    const live = library();
    const tombstone = V.deleteMangaEntry(live,target,deleted).works;
    const active = V.restoreDeletedMangaEntry(tombstone,{...target,deletedAt:deleted},restored).works;
    const staleEntries = live[0].mediaEntries.map(entry => entry.id === mangaId
        ? {...entry,deletedAt:null,updatedAt:restored,currentChapter:2} : entry);
    const stale = [{...live[0],mediaEntries:staleEntries},live[1]];
    const payload = works => ({animeList:[],works,mangaReadHistory:history()});
    for (const [current,incoming] of [[tombstone,stale],[stale,tombstone]]) {
        const mergedBackups = V.importBackup(payload(current),JSON.stringify(V.createBackup(payload(incoming))),"merge");
        const mergedCloud = V.mergeCloudPayload(payload(current),payload(incoming));
        for (const result of [mergedBackups,mergedCloud]) {
            assert.equal(mangaFrom(result.works).deletedAt,deleted);
            assert.equal(mangaFrom(result.works).currentChapter,15);
            assert.deepEqual(result.mangaReadHistory,history());
        }
    }
    for (const [current,incoming] of [[tombstone,active],[active,tombstone]]) {
        const result = V.mergeCloudPayload(payload(current),payload(incoming));
        assert.equal(mangaFrom(result.works).deletedAt,null);
        assert.equal(mangaFrom(result.works).id,mangaId);
        assert.deepEqual(result.mangaReadHistory,history());
    }
    const staleOwner = [{...stale[0],workId:"old-work-owner"}];
    const movedMerge = V.mergeCloudPayload(payload(tombstone),payload(staleOwner));
    assert.equal(movedMerge.works.flatMap(work => work.mediaEntries).filter(entry => entry.id === mangaId).length,1);
    assert.equal(mangaFrom(movedMerge.works).deletedAt,deleted);
});

test("active replicas retain valid undo evidence independently of the newer reading metadata", () => {
    const live = library();
    const tombstone = V.deleteMangaEntry(live,target,deleted).works;
    const undone = V.restoreDeletedMangaEntry(tombstone,{...target,deletedAt:deleted},restored).works;
    const newer = "2026-12-12T04:00:00.000Z";
    const stale = [{...live[0],mediaEntries:live[0].mediaEntries.map(entry => entry.id === mangaId
        ? {...entry,currentChapter:22,notes:"更新過的閱讀筆記",updatedAt:newer} : entry)},live[1]];

    for (const [local,remote] of [[stale,undone],[undone,stale]]) {
        const merged = V.mergeWorks(local,remote);
        const manga = mangaFrom(merged);
        assert.equal(manga.mangaRestoredFromDeletedAt,deleted);
        assert.equal(manga.currentChapter,22);
        assert.equal(manga.notes,"更新過的閱讀筆記");
        assert.equal(manga.updatedAt,newer);
        assert.equal(manga.mangaRestoredAt,restored);
        for (const [current,incoming] of [[merged,tombstone],[tombstone,merged]]) {
            const replayed = V.mergeWorks(current,incoming);
            assert.equal(mangaFrom(replayed).deletedAt,null);
            assert.equal(mangaFrom(replayed).currentChapter,22);
        }
    }
});

test("only valid restore epochs can beat replayed tombstones for the same manga", () => {
    const live = library();
    const firstTombstone = V.deleteMangaEntry(live,target,deleted).works;
    const firstUndo = V.restoreDeletedMangaEntry(firstTombstone,{...target,deletedAt:deleted},restored).works;
    const secondDeletion = "2026-12-13T01:00:00.000Z";
    const secondRestoration = "2026-12-13T02:00:00.000Z";
    const latest = "2026-12-14T01:00:00.000Z";
    const secondTombstone = V.deleteMangaEntry(firstUndo,target,secondDeletion).works;
    const secondUndo = V.restoreDeletedMangaEntry(secondTombstone,{...target,deletedAt:secondDeletion},secondRestoration).works;
    const withManga = (works, fields) => [{...works[0],mediaEntries:works[0].mediaEntries.map(entry => entry.id === mangaId
        ? {...entry,...fields} : entry)},works[1]];
    const laterReading = withManga(firstUndo,{currentChapter:28,updatedAt:latest});

    for (const [local,remote] of [[laterReading,secondUndo],[secondUndo,laterReading]]) {
        const merged = V.mergeWorks(local,remote);
        assert.equal(mangaFrom(merged).mangaRestoredFromDeletedAt,secondDeletion);
        assert.equal(mangaFrom(merged).currentChapter,28);
        assert.equal(mangaFrom(V.mergeWorks(merged,firstTombstone)).deletedAt,null);
        assert.equal(mangaFrom(V.mergeWorks(secondTombstone,merged)).deletedAt,null);
        const thirdTombstone = V.deleteMangaEntry(secondUndo,target,latest).works;
        assert.equal(mangaFrom(V.mergeWorks(merged,thirdTombstone)).deletedAt,latest);
    }

    const invalid = withManga(live,{mangaRestoredFromDeletedAt:deleted,updatedAt:created});
    const unmarkedNew = withManga(live,{updatedAt:latest});
    for (const [local,remote] of [[invalid,unmarkedNew],[unmarkedNew,invalid]]) {
        const merged = V.mergeWorks(local,remote);
        assert.ok(!mangaFrom(merged).mangaRestoredFromDeletedAt);
        assert.equal(mangaFrom(V.mergeWorks(merged,firstTombstone)).deletedAt,deleted);
    }
    const invalidExplicit = withManga(live,{mangaRestoredFromDeletedAt:deleted,mangaRestoredAt:"invalid",updatedAt:latest});
    assert.equal(mangaFrom(V.mergeWorks(invalidExplicit,firstTombstone)).deletedAt,deleted);
    const legacyUndo = withManga(firstUndo,{updatedAt:restored});
    delete mangaFrom(legacyUndo).mangaRestoredAt;
    assert.equal(mangaFrom(V.mergeWorks(unmarkedNew,legacyUndo)).mangaRestoredAt,restored);
    const skewed = V.updateMangaProgress(firstUndo,mangaId,1,0,created).works;
    assert.equal(mangaFrom(skewed).updatedAt,created);
    const replay = V.mergeWorks(firstTombstone,skewed);
    assert.equal(mangaFrom(replay).deletedAt,null);
    assert.equal(mangaFrom(replay).mangaRestoredAt,restored);
});

test("manual confirmation attaches verified catalog identity to the original work and keeps existing reading data", () => {
    const manual = library({author:"人工作者",year:1998,coverUrl:"https://cdn.example.com/manual.jpg",aliases:["我自己的別名"]});
    const selection = {...target,candidate:candidate()};
    assert.equal(V.addSearchedManga(manual,candidate(),restored).status,"possible");
    const linked = V.linkSearchedMangaToManualEntry(manual,selection,restored);
    assert.equal(linked.found,true);
    assert.equal(linked.changed,true);
    assert.strictEqual(linked.works[1],manual[1]);
    assert.deepEqual(mangaFrom(linked.works),{
        ...mangaFrom(manual), sourceFormat:"MANGA", sourceProvider:"anilist", sourceId:"118586",
        sourceUrl:"https://anilist.co/manga/118586", anilistMangaId:"118586", dataSource:"AniList",
        aliases:[title,"我自己的別名","葬送のフリーレン"],titleManuallyEdited:true,updatedAt:restored
    });
    assert.equal(V.findMangaCandidate(linked.works,candidate()).status,"existing");
    assert.equal(V.linkSearchedMangaToManualEntry(linked.works,selection,restored).changed,false);
    const result = V.importBackup({animeList:[],works:[]},V.createBackup({animeList:[],works:linked.works,mangaReadHistory:history()}),"replace");
    assert.equal(V.findMangaCandidate(result.works,candidate()).mediaId,mangaId);
    assert.deepEqual(result.mangaReadHistory,history());
});

test("a shared machine display title is searchable without merging catalog IDs or becoming an alias after backup restore", () => {
    const displayTitle = "兩部作品的相同顯示譯名";
    const first = V.withMangaTitleLocalization(candidate(),displayTitle,"translation");
    const second = V.withMangaTitleLocalization(candidate({
        title:"別の漫画", aliases:["Other manga"], sourceId:"30013",
        sourceUrl:"https://anilist.co/manga/30013", anilistMangaId:"30013"
    }),displayTitle,"translation");
    const manual = V.createStandaloneWork("manga",{id:"manual-display-name",title:displayTitle},created);
    const addedFirst = V.addSearchedManga([manual],first,created);
    assert.equal(addedFirst.added,true,"A matching manual name cannot become a match through machine translation");
    const addedSecond = V.addSearchedManga(addedFirst.works,second,created);
    assert.equal(addedSecond.added,true);

    const backup = JSON.stringify(V.createBackup({animeList:[],works:addedSecond.works}));
    const restoredBackup = V.importBackup({animeList:[],works:[]},backup,"replace");
    assert.equal(restoredBackup.works.length,3);
    assert.equal(V.searchWorks(restoredBackup.works,displayTitle).length,3);
    for (const [input,added] of [[first,addedFirst],[second,addedSecond]]) {
        const matching = V.findMangaCandidate(restoredBackup.works,input);
        assert.deepEqual(matching,{status:"existing",workId:added.workId,mediaId:added.entry.id});
        const work = restoredBackup.works.find(item => item.workId === matching.workId);
        const [entry] = work.mediaEntries;
        assert.equal(entry.title,input.title);
        assert.equal(entry.sourceId,input.sourceId);
        assert.deepEqual(V.mangaTitleLocalization(entry),{title:displayTitle,kind:"translation",originalTitle:input.title});
        assert.ok(!entry.aliases.includes(displayTitle) && !work.aliases.includes(displayTitle));
    }
});

test("AniList leaves untagged Han synonyms in the original identity and labels only confidently Chinese native titles", async () => {
    const manga = { id:118586,type:"MANGA",format:"MANGA",status:"FINISHED",countryOfOrigin:"JP",
        title:{native:"日々の旅",english:"A Daily Journey"},synonyms:["旅路紀行"] };
    const search = V.createAniListMangaSearch(async () => Response.json({data:{Page:{media:[manga]}}}));
    const [japanese] = await search("旅路紀行");
    assert.equal(japanese.title,"旅路紀行");
    assert.ok(japanese.aliases.includes("旅路紀行"));
    assert.equal(japanese.mangaTranslationInput,"日々の旅");
    assert.equal(V.mangaTitleLocalization(japanese),null);

    const chinese = { ...manga,countryOfOrigin:"CN",title:{native:"天空传说",english:"Sky Legend"} };
    const searchChinese = V.createAniListMangaSearch(async () => Response.json({data:{Page:{media:[chinese]}}}));
    const [native] = await searchChinese("Sky Legend");
    assert.deepEqual(V.mangaTitleLocalization(native),{title:"天空傳說",kind:"catalog",originalTitle:native.title});
});

test("Wikidata title lookup batches only unique P8731 search hits and preserves successful IDs through a partial outage", async t => {
    const queries = [];
    const entityIds = [];
    const claim = value => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
    const entity = (id, anilistId) => ({ id,labels:{"zh-tw":{value:"臺灣版本"},"zh-hant":{value:"繁體版本"}},
        claims:{P31:[claim({id:"Q21198342"})],P8731:[claim(anilistId)]} });
    t.mock.method(globalThis,"fetch",async input => {
        const parameters = new URL(input).searchParams;
        if (parameters.get("action") === "wbgetentities") {
            entityIds.push(parameters.get("ids"));
            return Response.json({entities:{Q101:entity("Q101","118586"),Q104:entity("Q104","999")}});
        }
        const match = /^haswbstatement:P8731=(\d+)$/u.exec(parameters.get("srsearch"));
        assert.ok(match);
        const id = match[1];
        queries.push(id);
        if (id === "30013") return Response.json({error:{info:"Unavailable"}},{status:503});
        const result = { "118586":["Q101",1], "120760":["Q103",2], "53390":["Q104",1] }[id];
        assert.ok(result);
        return Response.json({query:{searchinfo:{totalhits:result[1]},search:[{title:result[0]}]}});
    });

    const labels = await V.lookupWikidataMangaTitles([118586,"0118586","bad",30013,120760,53390,123]);
    assert.deepEqual(labels,new Map([["118586","臺灣版本"]]));
    assert.deepEqual(queries,["118586","30013","120760","53390"]);
    assert.deepEqual(entityIds,["Q101|Q104"]);
});

test("Wikidata title lookup rejects the caller's cancellation during a search", async t => {
    const cancellation = new AbortController();
    const reason = Error("Search was superseded");
    let requested;
    const started = new Promise(resolve => { requested = resolve; });
    t.mock.method(globalThis,"fetch",(_input,{signal}) => new Promise((_,reject) => {
        signal.addEventListener("abort",() => reject(signal.reason),{once:true});
        requested();
    }));
    const lookup = V.lookupWikidataMangaTitles([118586],{signal:cancellation.signal});
    const background = V.lookupStoredMangaCatalogLabels([118586],{signal:cancellation.signal});
    await started;
    cancellation.abort(reason);
    await Promise.all([lookup,background].map(attempt => assert.rejects(attempt,error => error === reason)));
});

test("stored catalog labels distinguish unavailable Wikidata results from a verified absence and retry only unresolved IDs", async t => {
    const mappings = { "118586":"Q101", "30013":"Q102", "53390":"Q103", "120760":"Q104" };
    const byEntity = Object.fromEntries(Object.entries(mappings).map(([id,entity]) => [entity,id]));
    const claim = value => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
    let recovered = false;
    t.mock.method(globalThis,"fetch",async input => {
        const params = new URL(input).searchParams;
        if (params.get("action") === "wbgetentities") {
            const rows = params.get("ids").split("|").map(entity => {
                const id = byEntity[entity];
                const labels = id === "53390" ? {en:{value:"No Chinese label"}}
                    : id === "120760" && !recovered ? {"zh-tw":null} : {"zh-tw":{value:"繁中片名 " + id}};
                return [entity,{id:entity,labels,claims:{P31:[claim({id:"Q21198342"})],P8731:[claim(id)]}}];
            });
            return Response.json({entities:Object.fromEntries(rows)});
        }
        const id = /^haswbstatement:P8731=(\d+)$/u.exec(params.get("srsearch"))?.[1];
        if (id === "30013" && !recovered) return Response.json({error:{info:"Unavailable"}},{status:503});
        const search = mappings[id] ? [{title:mappings[id]}] : [];
        return Response.json({query:{search,searchinfo:{totalhits:search.length}}});
    });

    const first = await V.lookupStoredMangaCatalogLabels([118586,30013,53390,120760]);
    assert.deepEqual(first,{titles:new Map([["118586","繁中片名 118586"]]),pending:new Set(["30013","120760"])});
    recovered = true;
    const retry = await V.lookupStoredMangaCatalogLabels([...first.pending]);
    assert.deepEqual(retry,{titles:new Map([["30013","繁中片名 30013"],["120760","繁中片名 120760"]]),pending:new Set()});
    assert.deepEqual(await V.lookupStoredMangaCatalogLabels([99]),{titles:new Map(),pending:new Set()});
});

test("legacy display enrichment looks up only public IDs and applies only an exact default title to the current entry", async t => {
    const originalTitle = "葬送のフリーレン";
    const original = V.createStandaloneWork("manga",{...candidate({title:originalTitle,relationType:""}),
        workId:"older-anilist",id:"older-anilist-media",notes:"私有筆記",currentChapter:4},created);
    const custom = V.createStandaloneWork("manga",{...candidate({title:"收藏者的自訂片名",aliases:[],relationType:"",
        sourceId:"30013",sourceUrl:"https://anilist.co/manga/30013",anilistMangaId:"30013"}),
        workId:"older-custom",id:"older-custom-media"},created);
    const wikidata = V.createStandaloneWork("manga",{title:"古い漫画",sourceProvider:"wikidata",sourceId:"Q101",
        sourceUrl:"https://www.wikidata.org/wiki/Q101",dataSource:"Wikidata",workId:"older-wiki",id:"older-wiki-media"},created);
    const [entry] = original.mediaEntries;
    assert.equal(V.mangaLocalizationTarget(original,{...entry}),null);
    for (const patch of [{titleManuallyEdited:true},{manuallyLinked:true},{relationLocked:true},{deletedAt:deleted},
        {source:"wikidata"},{category:"_deleted"}]) {
        const modified = {...entry,...patch};
        assert.equal(V.mangaLocalizationTarget({...original,mediaEntries:[modified]},modified),null);
    }
    assert.equal(V.mangaLocalizationTarget({...original,title:"工作標題尚保留"},entry),null);

    const calls = [];
    let officialFormat = "MANGA";
    const claim = value => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
    t.mock.method(globalThis,"fetch",async (input,options) => {
        const url = new URL(input);
        calls.push({url,body:options.body});
        if (url.hostname === "graphql.anilist.co") {
            const payload = JSON.parse(options.body);
            assert.deepEqual(payload.variables,{ids:[118586,30013]});
            assert.match(payload.query,/media\(id_in: \$ids,/u);
            return Response.json({data:{Page:{media:[
                {id:118586,type:"MANGA",format:officialFormat,siteUrl:"https://anilist.co/manga/118586/Frieren/",
                    title:{native:originalTitle,english:"Frieren"}},
                {id:30013,type:"MANGA",format:"MANGA",siteUrl:"https://anilist.co/manga/30013/One-Piece/",
                    title:{native:"ONE PIECE",english:"One Piece"},synonyms:[custom.title]}
            ]}}});
        }
        assert.equal(url.origin,"https://www.wikidata.org");
        assert.equal(url.searchParams.get("action"),"wbgetentities");
        assert.equal(url.searchParams.get("ids"),"Q101");
        return Response.json({entities:{Q101:{id:"Q101",labels:{"zh-tw":{value:"臺灣漫畫"},ja:{value:"古い漫画"},
            en:{value:"Older comic"}},aliases:{"zh-tw":[{value:"其他收藏者的片名"}]},claims:{P31:[claim({id:"Q21198342"})]}}}});
    });

    const works = [original,custom,wikidata];
    const queued = works.map(work => V.mangaLocalizationTarget(work,work.mediaEntries[0]));
    const unknownWikidataTitle = {...queued[2],title:"其他收藏者的片名"};
    const alreadyChinese = {...wikidata,title:"臺灣漫畫",mediaEntries:[{...wikidata.mediaEntries[0],title:"臺灣漫畫"}]};
    const chineseTarget = V.mangaLocalizationTarget(alreadyChinese,alreadyChinese.mediaEntries[0]);
    const fetched = await V.lookupStoredMangaTitles([...queued,unknownWikidataTitle,chineseTarget]);
    assert.deepEqual(fetched.map(item => [item.sourceId,item.title]),[
        ["118586",originalTitle],["Q101","古い漫画"],["Q101","臺灣漫畫"]
    ]);
    assert.ok(calls.every(call => !decodeURIComponent(call.url.href + (call.body || "")).includes("私有筆記")));
    officialFormat = "ONE_SHOT";
    const differentFormat = await V.lookupStoredMangaTitles(queued);
    assert.deepEqual(differentFormat.map(item => item.sourceProvider),["wikidata"]);
    const [fromAniList,fromWiki,unchangedWiki] = fetched;
    const unchangedCollection = [alreadyChinese];
    assert.deepEqual(V.applyStoredMangaTitles(unchangedCollection,[unchangedWiki]),{works:unchangedCollection,changed:false});
    assert.equal(fromAniList.item.mangaTranslationInput,originalTitle);
    assert.equal(fromWiki.item.title,"古い漫画");
    const translated = {...fromAniList,item:V.withMangaTitleLocalization(fromAniList.item,title,"translation")};
    const readSinceFetch = {...entry,currentChapter:5,notes:"保留新筆記",updatedAt:restored};
    const current = {...original,updatedAt:restored,mediaEntries:[readSinceFetch]};
    const result = V.applyStoredMangaTitles([current,custom,wikidata],[translated,fromWiki]);
    assert.equal(result.changed,true);
    assert.strictEqual(result.works[1],custom);
    const updatedEntry = result.works[0].mediaEntries[0];
    assert.deepEqual(updatedEntry,{...readSinceFetch,mangaTitleLocalization:{title,kind:"translation",
        originalTitle,sourceProvider:"anilist",sourceId:"118586",sourceFormat:"MANGA"}});
    assert.deepEqual(result.works[0],{...current,mediaEntries:[updatedEntry]});
    assert.equal(result.works[2].mediaEntries[0].title,"古い漫画");
    assert.equal(V.mangaTitleLocalization(result.works[2].mediaEntries[0]).title,"臺灣漫畫");

    const differentViewerTitle = {...original,title:"讀者更名",mediaEntries:[{...entry,title:"讀者更名"}]};
    const manualDuringLookup = {...original,mediaEntries:[{...entry,titleManuallyEdited:true}]};
    const sourceDuringLookup = {...original,mediaEntries:[{...entry,sourceId:"30013",
        sourceUrl:"https://anilist.co/manga/30013",anilistMangaId:"30013"}]};
    const restoredDuringLookup = {...original,mediaEntries:[{...entry,mangaRestoredFromDeletedAt:deleted,mangaRestoredAt:restored}]};
    const moved = {...custom,mediaEntries:[entry]};
    const duplicateSource = {...custom,mediaEntries:[{...entry,id:"different-media-same-source"}]};
    for (const collection of [[differentViewerTitle],[manualDuringLookup],[sourceDuringLookup],[restoredDuringLookup],
        [original,moved],[moved],[original,duplicateSource]]) {
        assert.deepEqual(V.applyStoredMangaTitles(collection,[translated]),{works:collection,changed:false});
    }
    const missingProof = {...translated,item:JSON.parse(JSON.stringify(translated.item))};
    assert.deepEqual(V.applyStoredMangaTitles(works,[missingProof]),{works,changed:false});

    officialFormat = "MANGA";
    const review = V.mangaLocalizationTarget(result.works[0],updatedEntry);
    assert.equal(review.catalogOnly,true);
    assert.notEqual(review.sourceToken,queued[0].sourceToken);
    const [checked] = await V.lookupStoredMangaTitles([review,queued[1]]);
    const anotherTranslation = {...checked,item:V.withMangaTitleLocalization(checked.item,"另一筆機翻","translation")};
    assert.deepEqual(V.applyStoredMangaTitles(result.works,[anotherTranslation]),{works:result.works,changed:false});
    const authoritative = {...checked,item:V.withMangaTitleLocalization(checked.item,title,"catalog")};
    const improved = V.applyStoredMangaTitles(result.works,[authoritative]);
    assert.equal(improved.changed,true);
    const enrichedEntry = improved.works[0].mediaEntries[0];
    assert.deepEqual(enrichedEntry,{...updatedEntry,mangaTitleLocalization:{...updatedEntry.mangaTitleLocalization,kind:"catalog"}});
    assert.equal(V.mangaLocalizationTarget(improved.works[0],enrichedEntry),null);
    const changedMachine = {...current,mediaEntries:[V.withMangaTitleLocalization(updatedEntry,"新出現的機翻","translation")]};
    assert.deepEqual(V.applyStoredMangaTitles([changedMachine],[authoritative]),{works:[changedMachine],changed:false});
});

test("legacy v25 display stays with the selected source through merge even when two provider entries have the same original title", () => {
    const first = V.createStandaloneWork("manga",{...candidate({relationType:""}),workId,id:mangaId},created);
    const common = first.mediaEntries[0];
    const previous = {...first,mediaEntries:[{...common,mangaTitleLocalization:{title:"舊來源繁中譯名",kind:"translation",originalTitle:title}}]};
    const successor = {...first,updatedAt:restored,mediaEntries:[{...common,sourceId:"30013",
        sourceUrl:"https://anilist.co/manga/30013",anilistMangaId:"30013",updatedAt:restored}]};
    assert.equal(V.mangaTitleLocalization(previous.mediaEntries[0]).title,"舊來源繁中譯名");
    for (const [local,incoming] of [[previous,successor],[successor,previous]]) {
        const item = V.mergeWorks([local],[incoming])[0].mediaEntries[0];
        assert.equal(item.sourceId,"30013");
        assert.equal(item.title,title);
        assert.equal(item.mangaTitleLocalization,undefined);
    }
    const retained = V.mergeWorks([previous],[previous])[0].mediaEntries[0];
    assert.equal(retained.mangaTitleLocalization.sourceId,"118586");
    assert.equal(V.mangaTitleLocalization(retained).title,"舊來源繁中譯名");
    const sameIdNewFormat = {...first,updatedAt:restored,mediaEntries:[{...common,sourceFormat:"ONE_SHOT",updatedAt:restored}]};
    for (const [local,incoming] of [[previous,sameIdNewFormat],[sameIdNewFormat,previous]]) {
        const item = V.mergeWorks([local],[incoming])[0].mediaEntries[0];
        assert.equal(item.sourceFormat,"ONE_SHOT");
        assert.equal(item.mangaTitleLocalization,undefined);
    }
    const newlyLocalized = {...successor,mediaEntries:[V.withMangaTitleLocalization(successor.mediaEntries[0],"新來源譯名","translation")]};
    const changed = V.mergeWorks([newlyLocalized],[previous])[0].mediaEntries[0];
    assert.equal(changed.mangaTitleLocalization.sourceId,"30013");
    assert.equal(V.mangaTitleLocalization(changed).title,"新來源譯名");
});

test("merging the same active manga keeps the best display independently of the tracking winner", () => {
    const work = V.createStandaloneWork("manga",{...candidate({relationType:""}),workId,id:mangaId},created);
    const [entry] = work.mediaEntries;
    const replica = (name,kind,fields = {}) => {
        const preferred = {...entry,notes:name,...fields};
        return {...work,mediaEntries:[kind ? V.withMangaTitleLocalization(preferred,name,kind) : preferred]};
    };
    const catalog = replica("正式譯名","catalog",{currentChapter:6});
    const machine = replica("自動翻譯","translation",{currentChapter:12});
    const absent = replica("未設譯名",null,{currentChapter:18});
    const otherCatalog = replica("新版正式譯名","catalog",{currentChapter:30});
    for (const [first,second,shown] of [[catalog,machine,"正式譯名"],[machine,catalog,"正式譯名"],
        [machine,absent,"自動翻譯"],[absent,machine,"自動翻譯"],[catalog,otherCatalog,"新版正式譯名"]]) {
        const result = V.mergeWorks([first],[second])[0].mediaEntries[0];
        const incoming = second.mediaEntries[0];
        assert.equal(V.mangaTitleLocalization(result).title,shown);
        assert.equal(result.currentChapter,incoming.currentChapter);
        assert.equal(result.notes,incoming.notes);
        assert.equal(result.updatedAt,incoming.updatedAt);
    }

    const epoch = {mangaRestoredFromDeletedAt:deleted,mangaRestoredAt:restored,updatedAt:restored};
    const priorEpoch = replica("正式譯名","catalog",epoch);
    const sameEpoch = replica("該次還原的機翻","translation",epoch);
    assert.equal(V.mangaTitleLocalization(V.mergeWorks([priorEpoch],[sameEpoch])[0].mediaEntries[0]).title,"正式譯名");
    for (const [other,shown] of [
        [sameEpoch,"該次還原的機翻"],
        [replica("只在還原前有正式譯名",null,epoch),undefined],
        [replica("人工鎖定的顯示","translation",{manuallyLinked:true,relationLocked:true}),"人工鎖定的顯示"],
        [replica("使用者指定原名",null,{titleManuallyEdited:true}),undefined],
        [replica("不同格式的機翻","translation",{sourceFormat:"ONE_SHOT"}),"不同格式的機翻"]
    ]) {
        assert.equal(V.mangaTitleLocalization(V.mergeWorks([catalog],[other])[0].mediaEntries[0])?.title,shown);
    }
});

test("stored title identity lookup reports unavailable providers and malformed individual entities without flagging definite mismatches", async t => {
    const native = "葬送のフリーレン";
    const ani = V.createStandaloneWork("manga",{...candidate({title:native}),workId:"ani",id:"ani-media"},created);
    const wiki = sourceId => V.createStandaloneWork("manga",{title:"資料來源片名",sourceProvider:"wikidata",sourceId,
        sourceUrl:"https://www.wikidata.org/wiki/" + sourceId,dataSource:"Wikidata",workId:sourceId,id:sourceId + "-media"},created);
    const targets = [ani,wiki("Q101"),wiki("Q102"),wiki("Q103")].map(work => V.mangaLocalizationTarget(work,work.mediaEntries[0]));
    const claim = id => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value:{id}}}});
    let available = false;
    t.mock.method(globalThis,"fetch",async input => {
        if (new URL(input).hostname === "graphql.anilist.co") {
            if (!available) return Response.json({error:"Unavailable"},{status:503});
            return Response.json({data:{Page:{media:[{id:118586,type:"MANGA",format:"MANGA",
                siteUrl:"https://anilist.co/manga/118586/Frieren/",title:{native:"與收藏名稱不同的來源原名"}}]}}});
        }
        return Response.json({entities:{
            Q101:{id:"Q101",labels:{"zh-tw":{value:"資料來源片名"}},claims:{P31:[claim("Q21198342")]}},
            Q102:{id:"Q102",missing:true},
            Q103:available ? {id:"Q103",missing:true} : {id:"Q103",claims:[]}
        }});
    });
    const pending = new Set();
    const found = await V.lookupStoredMangaTitles(targets,{pending});
    assert.deepEqual(found.map(entry => entry.sourceId),["Q101"]);
    assert.deepEqual(pending,new Set(["anilist:118586","wikidata:Q103"]));

    available = true;
    const after = new Set();
    assert.deepEqual((await V.lookupStoredMangaTitles(targets,{pending:after})).map(entry => entry.sourceId),["Q101"]);
    assert.equal(after.size,0);
});

test("manual catalog association fails closed on stale, source-bearing, duplicate and unverified entries", () => {
    const lookup = candidate();
    const manual = library();
    const sibling = [manual[0],V.createStandaloneWork("manga",{id:"same-name",title},created)];
    const exact = V.createStandaloneWork("manga",{...lookup,id:"another-catalog-id",deletedAt:deleted},created);
    const tests = [
        [manual,{...target,candidate:candidate({sourceFormat:"NOVEL"})}],
        [manual,{...target,candidate:candidate({relationType:"SOURCE",animeSourceId:"154587"})}],
        [library({deletedAt:deleted}),{...target,candidate:lookup}],
        [library({sourceId:"118586"}),{...target,candidate:lookup}],
        [library({anilistMangaId:"118586"}),{...target,candidate:lookup}],
        [library({title:"另一部漫畫",aliases:[title]}),{...target,candidate:lookup}],
        [sibling,{...target,candidate:lookup}],
        [[...manual,exact],{...target,candidate:lookup}]
    ];
    for (const [works,selection] of tests) {
        const result = V.linkSearchedMangaToManualEntry(works,selection,restored);
        assert.equal(result.changed,false);
        assert.strictEqual(result.works,works);
    }
    const result = V.linkSearchedMangaToManualEntry(manual,{...target,candidate:lookup},restored);
    assert.equal(mangaFrom(result.works).author,"山田鐘人");
    assert.equal(mangaFrom(result.works).year,2020);
    assert.equal(mangaFrom(result.works).coverUrl,coverUrl);
    assert.equal(mangaFrom(result.works).totalChapters,35);
});
