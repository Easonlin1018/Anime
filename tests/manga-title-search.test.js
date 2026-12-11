"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const mangaId = "Q98642652";
const animeId = "Q115792176";
const authorId = "Q12340";
const now = "2026-12-11T08:00:00.000Z";
const courtesyImage = "Illustration example.jpg";
const coverUrl = "https://commons.wikimedia.org/wiki/Special:FilePath/Illustration%20example.jpg?width=240";
const statement = value => ({rank:"normal", mainsnak:{snaktype:"value", datavalue:{value}}});
const item = id => ({id});
const title = "葬送的芙莉蓮";

function records() {
    const label = (id, claims) => ({
        id, claims, labels:{"zh-tw":{value:title}, en:{value:"Frieren"}, ja:{value:"葬送のフリーレン"}},
        aliases:{en:[{value:"Beyond Journey's End"}]}
    });
    return {
        [mangaId]:label(mangaId, {
            P31:[statement(item("Q21198342"))], P50:[statement(item(authorId))],
            P8731:[statement("118586")], P18:[statement(courtesyImage)],
            P580:[statement({time:"+2020-04-28T00:00:00Z",precision:11})],
            P577:[statement({time:"+2021-07-20T00:00:00Z",precision:11})],
            P2635:[{
                ...statement({amount:"+15", unit:"http://www.wikidata.org/entity/Q1238720"}),
                qualifiers:{P585:[{datavalue:{value:{time:"+2025-12-18T00:00:00Z",precision:11}}}]}
            }]
        }),
        [animeId]:label(animeId,{P31:[statement(item("Q63952888"))]}),
        [authorId]:{id:authorId, labels:{ja:{value:"山田鐘人"}, en:{value:"Kanehito Yamada"}}}
    };
}

function resolver(entities = records(), matches = [animeId,mangaId]) {
    const calls = [];
    const search = V.createWikidataMangaSearch(async (address,options) => {
        const url = new URL(address);
        assert.equal(url.origin,"https://www.wikidata.org");
        assert.equal(options.credentials,"omit");
        calls.push(url.searchParams);
        if (url.searchParams.get("action") === "wbsearchentities") {
            return Response.json({search:matches.map(id => ({id}))});
        }
        const ids = url.searchParams.get("ids").split("|");
        return Response.json({entities:Object.fromEntries(ids.map(id => [id,entities[id]]))});
    });
    return { search,calls };
}

test("exact manga identity comes from typed Wikidata entities; localized names and aliases share the same source", async () => {
    for (const [query,language] of [[title,"zh-tw"],["葬送のフリーレン","ja"],["Beyond Journey's End","en"]]) {
        const {search,calls} = resolver();
        const candidates = await search(query);
        assert.equal(candidates.length,1);
        const [candidate] = candidates;
        assert.equal(calls[0].get("language"),language);
        assert.equal(calls[0].get("search"),query);
        assert.equal(calls[0].get("type"),"item");
        assert.equal(calls[2].get("props"),"labels");
        assert.equal(candidate.sourceId,mangaId);
        assert.equal(candidate.sourceProvider,"wikidata");
        assert.equal(candidate.relationType,"SEARCH");
        assert.equal(candidate.title,title);
        assert.equal(candidate.animeSourceId,undefined);
        assert.equal(candidate.anilistMangaId,"118586");
        assert.equal(candidate.author,"山田鐘人");
        assert.equal(candidate.year,2020);
        assert.equal(candidate.coverUrl,coverUrl);
        assert.equal(candidate.status,"unknown");
        assert.equal(candidate.publishedVolumes,15);
        assert.equal(candidate.publishedVolumesAsOf,"2025-12-18");
        assert.equal(candidate.totalVolumes,null);
    }
});

test("publication year uses a consistent start year and falls back only when no start claim exists", async () => {
    const entities = records();
    const {claims} = entities[mangaId];
    claims.P580.push(statement({time:"+2020-00-00T00:00:00Z",precision:9}));
    assert.equal((await resolver(entities).search("Frieren"))[0].year,2020);
    claims.P580.push(statement({time:"+2021-00-00T00:00:00Z",precision:9}));
    assert.equal((await resolver(entities).search("Frieren"))[0].year,null);
    delete claims.P580;
    assert.equal((await resolver(entities).search("Frieren"))[0].year,2021);
    claims.P577.push({rank:"normal", mainsnak:{snaktype:"somevalue"}});
    assert.equal((await resolver(entities).search("Frieren"))[0].year,null);
});

test("author enrichment caches verified labels and leaves typed title results available on rate limits", async () => {
    const {search,calls} = resolver();
    assert.equal((await search("Frieren"))[0].author,"山田鐘人");
    assert.equal((await search("葬送のフリーレン"))[0].author,"山田鐘人");
    assert.equal(calls.filter(query => query.get("props") === "labels").length,1);

    const limited = V.createWikidataMangaSearch(async address => {
        const parameters = new URL(address).searchParams;
        if (parameters.get("action") === "wbsearchentities") return Response.json({search:[{id:mangaId}]});
        if (parameters.get("props") === "labels") return new Response(null,{status:429});
        return Response.json({entities:records()});
    });
    const [candidate] = await limited("Frieren");
    assert.equal(candidate.sourceId,mangaId);
    assert.equal(candidate.author,"");
    await assert.rejects(limited("Frieren"),/rate limited/u);
});

test("missing type confirmation, incompatible classes and conflicting cross-source identifiers suppress title hits", async () => {
    const entities = records();
    assert.deepEqual(await resolver(entities,[animeId]).search("Frieren"),[]);
    entities[mangaId].claims.P31.push(statement(item("Q104213567")));
    assert.deepEqual(await resolver(entities).search("Frieren"),[]);
    entities[mangaId].claims.P31.pop();
    entities[mangaId].claims.P8731.push(statement("115111"));
    assert.deepEqual(await resolver(entities).search("Frieren"),[]);
    entities[mangaId].claims.P8731.pop();
    const conflicting = "Q99929392";
    entities[conflicting] = { ...entities[mangaId], id:conflicting };
    assert.deepEqual(await resolver(entities,[mangaId,conflicting]).search("Frieren"),[]);
});

test("provider results must match a title and only documented publication evidence can produce a total", async () => {
    const entities = records();
    assert.deepEqual(await resolver(entities).search("Unrelated"),[]);
    const manga = entities[mangaId];
    manga.claims.P18 = [statement("https://example.invalid/fake.png")];
    manga.claims.P582 = [statement({time:"+2025-12-01T00:00:00Z",precision:11})];
    const [candidate] = await resolver(entities).search("Frieren");
    assert.equal(candidate.coverUrl,undefined);
    assert.equal(candidate.status,"finished");
    assert.equal(candidate.totalVolumes,15);
    manga.claims.P582.push({rank:"normal", mainsnak:{snaktype:"somevalue"}});
    const [ambiguous] = await resolver(entities).search("Frieren");
    assert.equal(ambiguous.status,"unknown");
    assert.equal(ambiguous.totalVolumes,null);
});

test("unavailable title search, cancellation and a verified lack of manga are distinct outcomes", async () => {
    const invalid = V.createWikidataMangaSearch(async () => Response.json({unexpected:true}));
    await assert.rejects(invalid("Frieren"),/title matches/u);
    const empty = resolver({});
    assert.deepEqual(await empty.search("   "),[]);
    assert.equal(empty.calls.length,0);
    const ctrl = new AbortController();
    const aborted = V.createWikidataMangaSearch((_,{signal}) => new Promise((_,reject) => {
        signal.addEventListener("abort",() => reject(signal.reason),{once:true});
    }));
    const pending = aborted("Frieren",{signal:ctrl.signal});
    ctrl.abort();
    await assert.rejects(pending,{name:"AbortError"});
});

test("user-selected manga search results create a standalone record and retain a known reading history", async () => {
    const [candidate] = await resolver().search("Frieren");
    const unrelated = V.createStandaloneWork("anime",{id:"anime-local",title,source:"anilist",sourceId:"154587"},now);
    const works = [unrelated];
    const result = V.addSearchedManga(works,candidate,now);
    assert.equal(result.status,"added");
    assert.equal(result.added,true);
    assert.equal(result.works.length,2);
    assert.strictEqual(result.works[0],unrelated);
    assert.equal(result.works[1].mediaEntries.length,1);
    assert.equal(result.entry.mediaType,"manga");
    assert.equal(result.entry.relationType,"");
    assert.equal(result.entry.sourceId,mangaId);
    assert.equal(result.entry.coverUrl,coverUrl);
    assert.equal(result.entry.year,2020);
    assert.equal(result.entry.evidenceUrl,undefined);
    const changed = V.updateMangaProgress(result.works,result.entry.id,6,1,now);
    const backup = V.createBackup({ animeList:[], works:changed.works, mangaReadHistory:[changed.historyRecord] });
    const restored = V.importBackup({ animeList:[], works:[], mangaReadHistory:[] },JSON.stringify(backup),"replace");
    const existing = V.addSearchedManga(restored.works,candidate,now);
    assert.equal(existing.status,"existing");
    assert.equal(existing.entry.id,result.entry.id);
    assert.equal(existing.entry.currentChapter,6);
    assert.equal(existing.entry.currentVolume,1);
    assert.equal(existing.entry.year,2020);
    assert.equal(restored.mangaReadHistory[0].mediaId,existing.entry.id);
    assert.strictEqual(existing.works,restored.works);
});

test("standalone search cannot overwrite protected, ambiguous or manually saved same-name records", async () => {
    const [candidate] = await resolver().search("Frieren");
    const manual = V.createStandaloneWork("manga",{title,currentChapter:10,notes:"保留筆記"},now);
    const manualInJapanese = V.createStandaloneWork("manga",{title:"葬送のフリーレン",currentChapter:8},now);
    const manualAliasOnly = V.createStandaloneWork("manga",{title:"Unrelated",aliases:[title]},now);
    const protectedWork = V.createStandaloneWork("manga",{...candidate,deletedAt:now},now);
    const conflicting = V.createStandaloneWork("manga",{
        ...candidate,sourceId:"Q111",sourceUrl:"https://www.wikidata.org/wiki/Q111"
    },now);
    for (const [work,status] of [[manual,"possible"],[manualInJapanese,"possible"],[protectedWork,"deleted"],[conflicting,"conflict"]]) {
        const works = [work];
        const result = V.addSearchedManga(works,candidate,now);
        assert.equal(result.status,status);
        assert.equal(result.added,false);
        assert.strictEqual(result.works,works);
    }
    assert.equal(V.addSearchedManga([manualAliasOnly],candidate,now).status,"added");
    assert.equal(V.addSearchedManga([],{
        ...candidate,relationType:"SOURCE",animeSourceId:"154587"
    },now).status,"unverified");
    assert.equal(V.addSearchedManga([],{
        ...candidate,coverUrl:"https://example.invalid/fake.png"
    },now).entry.coverUrl,undefined);
});
