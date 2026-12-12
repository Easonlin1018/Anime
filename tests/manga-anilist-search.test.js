"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const date = "2026-12-11T06:00:00.000Z";
const title = "葬送的芙莉蓮";
const sourceId = "118586";
const sourceUrl = "https://anilist.co/manga/118586";
const cover = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/b118586-example.jpg";

function providerMedia(overrides = {}) {
    return {
        id:118586, type:"MANGA", format:"MANGA", siteUrl:`${sourceUrl}/Sousou-no-Frieren/`,
        title:{ native:"葬送のフリーレン", romaji:"Sousou no Frieren", english:"Frieren: Beyond Journey’s End" },
        synonyms:[title], status:"RELEASING", startDate:{year:2020}, chapters:141, volumes:15,
        coverImage:{ medium:cover },
        staff:{ edges:[
            { role:"Story", node:{ name:{ native:"山田鐘人", full:"Kanehito Yamada" } } },
            { role:"Art", node:{ name:{ full:"Tsukasa Abe" } } },
            { role:"Art Assistant", node:{ name:{ full:"Assistant" } } },
            { role:"Translator (English)", node:{ name:{ full:"Translator" } } }
        ] },
        ...overrides
    };
}

const providerResponse = media => Response.json({data:{Page:{media}}});

function fixture(media = [providerMedia()]) {
    const calls = [];
    const search = V.createAniListMangaSearch(async (url,options) => {
        calls.push({url,options});
        return providerResponse(media);
    });
    return { search,calls };
}

function wikidataCandidate(overrides = {}) {
    return {
        sourceProvider:"wikidata", sourceId:"Q98642652", sourceUrl:"https://www.wikidata.org/wiki/Q98642652",
        dataSource:"Wikidata", anilistMangaId:sourceId, mediaType:"manga", relationType:"SEARCH", title,
        aliases:["葬送のフリーレン"], ...overrides
    };
}

test("AniList requests a bounded public manga search and presents authentic multilingual names and credits", async () => {
    const { search,calls } = fixture();
    const [result] = await search("葬送的芙莉莲");
    const [request] = calls;
    assert.equal(request.url,"https://graphql.anilist.co");
    assert.equal(request.options.method,"POST");
    assert.equal(request.options.credentials,"omit");
    const body = JSON.parse(request.options.body);
    assert.deepEqual(body.variables,{title:"葬送的芙莉莲"});
    assert.match(body.query,/format_in: \[MANGA, ONE_SHOT\]/u);
    assert.ok(!body.query.includes("葬送的芙莉莲"));
    assert.equal(result.title,title);
    assert.equal(result.sourceProvider,"anilist");
    assert.equal(result.sourceUrl,sourceUrl);
    assert.equal(result.sourceId,sourceId);
    assert.equal(result.anilistMangaId,sourceId);
    assert.equal(result.relationType,"SEARCH");
    assert.equal(result.status,"releasing");
    assert.equal(result.year,2020);
    assert.equal(result.author,"山田鐘人、Tsukasa Abe");
    assert.equal(result.totalChapters,null);
    assert.equal(result.totalVolumes,null);
    assert.equal(result.coverUrl,cover);
    for (const query of ["葬送のフリーレン","Beyond Journey’s End","葬送的芙莉"]) {
        const [matching] = await search(query);
        assert.equal(matching.sourceId,sourceId);
        assert.ok(matching.aliases.includes(title));
        assert.ok(matching.aliases.includes("葬送のフリーレン"));
        assert.ok(!matching.aliases.includes("葬送的芙莉"));
    }
    assert.deepEqual(await search("unrelated resulting title"),[]);
});

test("provider requests preserve full-width input separately from the width-insensitive comparison key", async () => {
    const {search,calls} = fixture([]);
    await search(" 怪獣８号 ");
    await search("怪獣8号");
    assert.deepEqual(calls.map(call => JSON.parse(call.options.body).variables.title),["怪獣８号","怪獣8号"]);
    assert.equal(V.mangaCatalogTitleKey("怪獣８号"),V.mangaCatalogTitleKey("怪獣8号"));
    assert.equal(V.mangaCatalogTitleKey("葬送的芙莉莲"),V.mangaCatalogTitleKey(title));
});

test("typed exact matches rank first; novels, anime and conflicting IDs are rejected", async () => {
    const wrongTypes = [
        providerMedia({type:"ANIME"}), providerMedia({format:"NOVEL"}),
        providerMedia({siteUrl:"https://anilist.co/anime/118586"}),
        providerMedia({siteUrl:"https://anilist.co/manga/154587"}),
        providerMedia({siteUrl:"https://anilist.co.evil.invalid/manga/118586"})
    ];
    assert.deepEqual(await fixture(wrongTypes).search(title),[]);
    assert.deepEqual(await fixture([providerMedia(),providerMedia()]).search(title),[]);
    const lowRank = providerMedia({id:188001,siteUrl:"https://anilist.co/manga/188001",format:"ONE_SHOT",
        title:{native:`${title}：番外篇`}, synonyms:[]});
    const results = await fixture([lowRank,providerMedia()]).search(title);
    assert.deepEqual(results.map(item => [item.sourceId,item.title,item.sourceFormat]),[
        [sourceId,title,"MANGA"],["188001",`${title}：番外篇`,"ONE_SHOT"]
    ]);
});

test("counts can become totals only for finished manga and covers must be genuine AniList media images", async () => {
    const [finished] = await fixture([providerMedia({status:"FINISHED",chapters:27,volumes:3})]).search(title);
    assert.equal(finished.totalChapters,27);
    assert.equal(finished.totalVolumes,3);
    for (const status of ["NOT_YET_RELEASED","HIATUS","CANCELLED","RELEASING"]) {
        const [candidate] = await fixture([providerMedia({status,
            coverImage:{medium:"https://s4.anilist.co.example.invalid/file/anilistcdn/media/manga/cover/medium/b118586.jpg"}
        })]).search(title);
        assert.equal(candidate.status,status.toLowerCase());
        assert.equal(candidate.totalChapters,null);
        assert.equal(candidate.coverUrl,undefined);
        const added = V.addSearchedManga([],{ ...candidate, totalChapters:200, coverUrl:`${cover}?alternate=1` },date);
        assert.equal(added.entry.status,status.toLowerCase());
        assert.equal(added.entry.totalChapters,null);
        assert.equal(added.entry.coverUrl,undefined);
    }
    const [invalid] = await fixture([providerMedia({status:"FINISHED",chapters:"27",volumes:-3})]).search(title);
    assert.equal(invalid.totalChapters,null);
    assert.equal(invalid.totalVolumes,null);
});

test("search distinguishes no matches, provider errors, retry limits, expiration and cancellation", async () => {
    let requests = 0;
    let now = Date.parse(date);
    const search = V.createAniListMangaSearch(async () => {
        requests += 1;
        if (requests === 2) return new Response(null,{status:429,headers:{"Retry-After":"8"}});
        return providerResponse([]);
    },{now:() => now});
    assert.deepEqual(await search("  "),[]);
    assert.deepEqual(await search("x".repeat(121)),[]);
    assert.equal(requests,0);
    assert.deepEqual(await search(title),[]);
    assert.deepEqual(await search(title),[]);
    assert.equal(requests,1);
    await assert.rejects(search("青色之箱"),/rate limited/u);
    now += 7999;
    await assert.rejects(search("怪獸8號"),/rate limited/u);
    assert.equal(requests,2);
    now += 1;
    assert.deepEqual(await search("怪獸8號"),[]);
    now += 120_001;
    assert.deepEqual(await search(title),[]);
    assert.equal(requests,4);

    const unavailable = V.createAniListMangaSearch(async () => Response.json({errors:[{message:"wrong response"}]}));
    await assert.rejects(unavailable(title),/query unavailable/u);
    let finish;
    const slow = V.createAniListMangaSearch(() => new Promise(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const pending = slow(title,{signal:controller.signal});
    controller.abort();
    finish(providerResponse([providerMedia()]));
    await assert.rejects(pending,{name:"AbortError"});
    await assert.rejects(slow(title,{signal:controller.signal}),{name:"AbortError"});
});

test("direct AniList search reopens Wikidata manga by P8731 and matches the reverse SOURCE path", async () => {
    const [candidate] = await fixture().search(title);
    const animeWork = V.createStandaloneWork("anime",{id:"anime-local",title,source:"anilist",sourceId:"154587",anilistId:154587},date);
    const wiki = wikidataCandidate({relationType:"SOURCE",animeSourceId:"154587"});
    const request = {workId:animeWork.workId,animeId:"anime-local",animeSourceId:"154587",candidate:wiki};
    const detected = V.addDetectedManga([animeWork],request,date);
    const edited = V.updateMangaProgress(detected.works,detected.entry.id,5,0,date);
    const existing = V.addSearchedManga(edited.works,candidate,date);
    assert.equal(existing.status,"existing");
    assert.strictEqual(existing.works,edited.works);
    assert.equal(existing.workId,animeWork.workId);
    assert.equal(existing.entry.id,detected.entry.id);
    assert.equal(existing.entry.currentChapter,5);
    assert.equal(existing.entry.sourceProvider,"wikidata");

    const direct = V.addSearchedManga([animeWork],candidate,date);
    const reverse = V.addDetectedManga(direct.works,request,date);
    assert.equal(reverse.reason,"existing");
    assert.strictEqual(reverse.works,direct.works);
    assert.equal(reverse.workId,direct.workId);
    assert.equal(reverse.entry.id,direct.entry.id);
    const rejected = V.addDetectedManga([animeWork],{ ...request,candidate:{
        ...candidate, relationType:"SOURCE", animeSourceId:"154587"
    } },date);
    assert.equal(rejected.reason,"unverified");
});

test("source mismatches and tombstones protect both catalogs without using old aliases as identity", async () => {
    const [candidate] = await fixture().search(title);
    const catalogue = (fields = {}) => V.createStandaloneWork("manga",{ ...wikidataCandidate(), ...fields },date);
    const byUrl = V.createStandaloneWork("manga",{sourceUrl:`${sourceUrl}/Sousou-no-Frieren/`},date);
    const historical = V.createStandaloneWork("manga",{source:"AniList relations",sourceId},date);
    const noCrossId = catalogue({anilistMangaId:undefined,title:"葬送のフリーレン"});
    const bareCrossId = catalogue({sourceId:"",sourceUrl:""});
    const conflicted = catalogue({sourceId:"Q390279"});
    const checks = [
        [[byUrl],"existing"], [[historical],"existing"], [[noCrossId],"possible"], [[bareCrossId],"conflict"],
        [[conflicted],"conflict"], [[catalogue(),catalogue({sourceId:"Q390279",sourceUrl:"https://www.wikidata.org/wiki/Q390279"})],"conflict"],
        [[catalogue({deletedAt:date})],"deleted"], [[{ ...catalogue(), deletedAt:date }],"deleted"],
        [[{ ...noCrossId, deletedAt:date }],"possible"]
    ];
    for (const [works,status] of checks) {
        const result = V.addSearchedManga(works,candidate,date);
        assert.equal(result.status,status);
        assert.strictEqual(result.works,works);
    }
    const aliasOnly = catalogue({anilistMangaId:undefined,title:"Other",aliases:[title]});
    assert.equal(V.addSearchedManga([aliasOnly],candidate,date).status,"added");
    const otherProvider = V.createStandaloneWork("manga",{title,sourceProvider:"myanimelist",sourceId},date);
    assert.equal(V.addSearchedManga([otherProvider],candidate,date).status,"added");
    for (const invalid of [{sourceFormat:"NOVEL"},{sourceId:`0${sourceId}`},{anilistMangaId:"999"},{sourceUrl:`${sourceUrl}/`},{animeSourceId:"10"}]) {
        assert.equal(V.addSearchedManga([],{...candidate,...invalid},date).status,"unverified");
    }
});

test("different local reading histories survive import even when catalog source IDs match", async () => {
    const [candidate] = await fixture([providerMedia({status:"FINISHED",chapters:50,volumes:10})]).search(title);
    const added = V.addSearchedManga([],candidate,date);
    const progress = V.updateMangaProgress(added.works,added.entry.id,12,3,date);
    const local = {animeList:[],works:progress.works,mangaReadHistory:[progress.historyRecord]};
    const savedWork = local.works[0];
    const second = { ...savedWork,mediaEntries:[{ ...savedWork.mediaEntries[0],id:"second-reading-id",currentChapter:3 }] };
    const secondEvent = { ...progress.historyRecord,id:"second-history-id",mediaId:"second-reading-id",deltaChapters:3 };
    const backup = V.createBackup({animeList:[],works:[second],mangaReadHistory:[secondEvent]});
    const merged = V.importBackup(local,JSON.stringify(backup),"merge");
    assert.equal(merged.works[0].mediaEntries.find(entry => entry.id === added.entry.id).currentChapter,12);
    assert.equal(merged.works[0].mediaEntries.find(entry => entry.id === "second-reading-id").currentChapter,3);
    assert.deepEqual(new Set(merged.mangaReadHistory.map(event => event.mediaId)),new Set([added.entry.id,"second-reading-id"]));
    assert.equal(V.addSearchedManga(merged.works,candidate,date).status,"conflict");
});

test("a validated live P8731 adds a second locator and reopens renamed Wikidata records and tombstones", async () => {
    for (const [id,qid] of [[118586,"Q98642652"],[1900000222,"Q2999767622"]]) {
        const url = `https://anilist.co/manga/${id}`;
        const [direct] = await fixture([providerMedia({id,siteUrl:url})]).search(title);
        const verifiedWiki = wikidataCandidate({sourceId:qid,sourceUrl:`https://www.wikidata.org/wiki/${qid}`,anilistMangaId:id});
        const old = V.createStandaloneWork("manga",{...verifiedWiki,
            title:"舊紀錄自訂的其他片名",anilistMangaId:undefined,currentChapter:16,notes:"保留原收藏"
        },date);
        assert.equal(V.findMangaCandidate([old],direct).status,"new");
        const enriched = V.withWikidataMangaIdentity(direct,verifiedWiki);
        assert.equal(enriched.wikidataMangaId,qid);
        assert.equal(enriched.sourceUrl,url);
        assert.equal(enriched.sourceProvider,"anilist");
        assert.equal(enriched.relationType,"SEARCH");
        const existing = V.addSearchedManga([old],enriched,date);
        assert.equal(existing.status,"existing");
        assert.equal(existing.entry.id,old.mediaEntries[0].id);
        assert.equal(existing.entry.currentChapter,16);
        assert.equal(existing.entry.notes,"保留原收藏");
        for (const deleted of [{...old,deletedAt:date}, {...old,mediaEntries:[{...old.mediaEntries[0],deletedAt:date}]}]) {
            const works = [deleted];
            const rejected = V.addSearchedManga(works,enriched,date);
            assert.equal(rejected.status,"deleted");
            assert.strictEqual(rejected.works,works);
        }
        for (const invalid of [
            {...verifiedWiki,anilistMangaId:undefined}, {...verifiedWiki,anilistMangaId:id + 1},
            {...verifiedWiki,sourceUrl:`https://www.wikidata.org.example.invalid/wiki/${qid}`},
            {...verifiedWiki,relationType:"SOURCE",animeSourceId:"112375"}
        ]) {
            assert.strictEqual(V.withWikidataMangaIdentity(direct,invalid),direct);
            assert.equal(V.addSearchedManga([],{...direct,wikidataMangaId:qid,wikidataMangaEvidence:invalid},date).status,"unverified");
        }
        assert.equal(V.addSearchedManga([],{...direct,wikidataMangaId:qid},date).status,"unverified");
    }
});

test("Wikidata SOURCE uses a stored verified cross-reference but same-name AniList records only require review", async () => {
    for (const [mangaId,animeId,qid] of [[118586,154587,"Q98642652"],[1900000222,1900000555,"Q2999767622"]]) {
        const [direct] = await fixture([providerMedia({id:mangaId,siteUrl:`https://anilist.co/manga/${mangaId}`})]).search(title);
        const anime = V.createStandaloneWork("anime",{id:"anime-local",title,source:"anilist",sourceId:String(animeId),anilistId:animeId},date);
        const wiki = wikidataCandidate({sourceId:qid,sourceUrl:`https://www.wikidata.org/wiki/${qid}`,anilistMangaId:mangaId});
        const source = {...wiki,relationType:"SOURCE",animeSourceId:String(animeId),anilistMangaId:undefined};
        const request = {workId:anime.workId,animeId:"anime-local",animeSourceId:String(animeId),candidate:source};
        const catalogue = V.addSearchedManga([anime],direct,date);
        const old = catalogue.works[1];
        const nonEquivalent = {...old,mediaEntries:[{...old.mediaEntries[0],title:"Different Title"}]};
        assert.equal(V.findMangaCandidate([anime,nonEquivalent],source).status,"new");
        for (const comparison of [old, {...old,deletedAt:date}, {...old,mediaEntries:[{...old.mediaEntries[0],deletedAt:date}]}]) {
            const works = [anime,comparison];
            assert.equal(V.findMangaCandidate(works,source).status,"possible");
            const result = V.addDetectedManga(works,request,date);
            assert.equal(result.reason,"possible");
            assert.strictEqual(result.works,works);
        }
        const enriched = V.withWikidataMangaIdentity(direct,wiki);
        const saved = V.addSearchedManga([],enriched,date);
        const backup = V.createBackup({animeList:[],works:saved.works});
        const restored = V.importBackup({animeList:[],works:[]},JSON.stringify(backup),"replace").works[0];
        const restoredEntry = restored.mediaEntries[0];
        assert.equal(restoredEntry.wikidataMangaId,qid);
        assert.equal(restoredEntry.wikidataMangaEvidence.anilistMangaId,String(mangaId));
        assert.equal(V.findMangaCandidate([restored],source).status,"existing");
        for (const evidence of [undefined,{...restoredEntry.wikidataMangaEvidence, anilistMangaId:String(mangaId + 1)}]) {
            const malformed = {...restored,mediaEntries:[{...restoredEntry,wikidataMangaEvidence:evidence}]};
            assert.equal(V.findMangaCandidate([malformed],source).status,"conflict");
        }
        const deleted = {...restored,mediaEntries:[{...restoredEntry,deletedAt:date}]};
        assert.equal(V.findMangaCandidate([deleted],source).status,"deleted");
    }
});
