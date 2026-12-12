"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const date = "2026-12-12T01:00:00.000Z";
const title = "葬送的芙莉蓮";
const sourceId = "118586";
const sourceUrl = `https://anilist.co/manga/${sourceId}`;
const wikiId = "Q98642652";
const wikiUrl = `https://www.wikidata.org/wiki/${wikiId}`;

const direct = changes => ({
    mediaType:"manga", title, sourceFormat:"MANGA", sourceProvider:"anilist", sourceId, sourceUrl,
    anilistMangaId:sourceId, dataSource:"AniList", relationType:"SEARCH", status:"hiatus", ...changes
});
const wikidata = changes => ({
    mediaType:"manga", title, sourceProvider:"wikidata", sourceId:wikiId, sourceUrl:wikiUrl,
    dataSource:"Wikidata", anilistMangaId:sourceId, relationType:"SEARCH", ...changes
});

const catalogSeries = changes => ({
    id:1995, type:"manga", state:"active", status:"hiatus", total_chapters:"147", source:{anilist:{id:118586}}, ...changes
});
const envelope = rows => Response.json({status:200,data:{series:rows,source_response:{chapters:1000}}});

test("chapter lookup targets require exact manga catalog identity and preserve local user data", () => {
    const entry = direct({status:"not_yet_released",currentChapter:42,notes:"保留", aliases:["Frieren"]});
    const before = JSON.stringify(entry);
    assert.deepEqual(V.mangaChapterLookupTarget(entry),{key:`anilist:${sourceId}`,anilistId:sourceId});
    assert.deepEqual(V.mangaChapterLookupTarget(direct({sourceUrl:sourceUrl + "/"})),{key:`anilist:${sourceId}`,anilistId:sourceId});
    assert.equal(JSON.stringify(entry),before);
    assert.deepEqual(V.mangaChapterLookupTarget(wikidata({relationType:"SOURCE",manuallyLinked:true})),{
        key:`anilist:${sourceId}`,anilistId:sourceId,wikidataId:wikiId
    });
    assert.deepEqual(V.mangaChapterLookupTarget(wikidata({sourceUrl:wikiUrl + "/",anilistMangaId:undefined})),{
        key:`wikidata:${wikiId}`,wikidataId:wikiId
    });
    const merged = V.withWikidataMangaIdentity(direct(),wikidata());
    const saved = V.addSearchedManga([],merged,date).entry;
    assert.deepEqual(V.mangaChapterLookupTarget(saved),{key:`anilist:${sourceId}`,anilistId:sourceId,wikidataId:wikiId});
    assert.equal(V.mangaChapterLookupTarget({...saved,wikidataMangaEvidence:undefined}),null);

    const invalid = [
        {}, direct({mediaType:"anime"}), direct({status:"finished"}), direct({status:"cancelled"}),
        direct({deletedAt:date}), direct({category:"_deleted"}), direct({sourceFormat:"NOVEL"}),
        direct({sourceFormat:undefined}), direct({sourceUrl:`${sourceUrl}/unconfirmed`}),
        direct({source:"other"}), direct({sourceProvider:undefined}), direct({anilistMangaId:"999999"}),
        direct({sourceId:`0${sourceId}`}), direct({wikidataMangaId:wikiId}),
        wikidata({sourceId:"",sourceUrl:""}), wikidata({sourceUrl:"https://www.wikidata.org/wiki/Q1111"}),
        wikidata({sourceProvider:"other"}), wikidata({anilistMangaId:"unknown"}),
        wikidata({anilistMangaId:`0${sourceId}`})
    ];
    for (const record of invalid) assert.equal(V.mangaChapterLookupTarget(record),null,JSON.stringify(record));
});

test("old Q-only manga can resolve an exact typed Wikidata P8731, without title queries or fallback guesses", async () => {
    const asClaim = value => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
    for (const [qid,id] of [[wikiId,sourceId],["Q2999767622","1900000222"]]) {
        const base = {id:qid, labels:{ja:{value:"葬送のフリーレン"}}, claims:{
            P31:[asClaim({id:"Q21198342"})],P8731:[asClaim(id)]
        }};
        let response = base;
        let calls = 0;
        const lookup = V.createWikidataMangaAniListLookup(async (address,options) => {
            const url = new URL(address);
            assert.equal(url.origin,"https://www.wikidata.org");
            assert.equal(url.searchParams.get("action"),"wbgetentities");
            assert.equal(url.searchParams.get("ids"),qid);
            assert.equal(options.credentials,"omit");
            calls += 1;
            return Response.json({entities:{[qid]:response}});
        });
        assert.equal(await lookup("not an id"),null);
        assert.equal(calls,0);
        assert.equal(await lookup(qid),id);
        for (const bad of [
            {...base,id:"Q3333"},
            {...base,claims:{...base.claims,P8731:[]}},
            {...base,claims:{...base.claims,P8731:[asClaim(id),asClaim("9999")]}},
            {...base,claims:{...base.claims,P8731:[{rank:"normal",mainsnak:{snaktype:"somevalue"}},asClaim(id)]}},
            {...base,claims:{...base.claims,P31:[asClaim({id:"Q104213567"})]}}
        ]) {
            response = bad;
            assert.equal(await lookup(qid),null);
        }
    }
});

test("only a unique typed series with the same AniList ID yields a positive published chapter count", async () => {
    for (const [id,mangaBakaId,publishedChapters,type,status] of [
        [118586,1995,147,"manga","hiatus"], [30013,377,1201,"manga","ongoing"],
        [30104,6766,113,"manga","ongoing"], [132182,12345,251,"manga","completed"],
        [199000001,12346,45,"manhwa","ongoing"], [199000002,12347,57,"manhua","ongoing"]
    ]) {
        const row = catalogSeries({id:mangaBakaId,total_chapters:String(publishedChapters),type,status,source:{anilist:{id}}});
        const lookup = V.createMangaChapterClient(async (url,options) => {
            assert.equal(url,`https://api.mangabaka.org/v1/source/anilist/${id}`);
            assert.equal(options.method,"GET");
            assert.equal(options.credentials,"omit");
            assert.equal(options.redirect,"error");
            return envelope([row]);
        });
        assert.deepEqual(await lookup(String(id)),{mangaBakaId:String(mangaBakaId),publishedChapters});
    }
});

test("missing, ambiguous, prepublication and unusable provider counts remain unknown", async () => {
    for (const rows of [
        [], [catalogSeries(),catalogSeries({id:377})], [catalogSeries({type:"novel"})],
        [catalogSeries({status:"upcoming"})], [catalogSeries({state:"merged"})], [catalogSeries({state:"deleted"})],
        [catalogSeries({source:{}})], [catalogSeries({total_chapters:null})], [catalogSeries({total_chapters:"0"})],
        [catalogSeries({total_chapters:"147.5"})], [catalogSeries({total_chapters:"1e3"})],
        [catalogSeries({total_chapters:"9007199254740992"})], [catalogSeries({total_chapters:false})],
        [catalogSeries({id:"code"})]
    ]) {
        const lookup = V.createMangaChapterClient(async () => envelope(rows));
        assert.equal(await lookup(sourceId),null,JSON.stringify(rows));
    }
    const lookup404 = V.createMangaChapterClient(async () => new Response(null,{status:404}));
    assert.equal(await lookup404(sourceId),null);
    const noRequest = V.createMangaChapterClient(() => assert.fail("An invalid ID must not make a request"));
    for (const invalid of ["000118586","nope",[118586],"1/path",null,2147483648]) assert.equal(await noRequest(invalid),null);
});

test("provider integrity errors and cancellation are distinct from a valid unknown count", async () => {
    const untrusted = [
        () => Response.json({status:200,data:{series:null}}),
        () => envelope([null]),
        () => envelope([catalogSeries({source:{anilist:{id:"9999"}}})]),
        () => envelope([catalogSeries({source:{anilist:{id:[118586]}}})])
    ];
    for (const fetcher of untrusted) {
        await assert.rejects(V.createMangaChapterClient(fetcher)(sourceId),/MangaBaka/u);
    }
    const unavailable = V.createMangaChapterClient(() => new Response(null,{status:503}));
    await assert.rejects(unavailable(sourceId),{status:503});
    const throttled = V.createMangaChapterClient(() => new Response(null,{status:429,headers:{"Retry-After":"18"}}));
    await assert.rejects(throttled(sourceId),{status:429,retryAfterMs:18000});
    let finish;
    const delayed = V.createMangaChapterClient(() => new Promise(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const pending = delayed(sourceId,{signal:controller.signal});
    controller.abort();
    finish(envelope([catalogSeries()]));
    await assert.rejects(pending,{name:"AbortError"});
});
