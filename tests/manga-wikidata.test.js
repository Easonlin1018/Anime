"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const releasePath = require("./release-path.cjs");
const { createWikidataMangaLookup } = require(releasePath("v11-core.js"));

const season = "Q130377145";
const series = "Q115792176";
const manga = "Q98642652";
const date = time => ({time:"+" + time + "T00:00:00Z", precision:11});
const statement = (property, value, qualifiers) => ({
    rank:"normal", mainsnak:{property,snaktype:"value",datavalue:{value}}, ...(qualifiers ? { qualifiers } : {})
});
const item = id => ({ id });
const entity = (id, claims, label) => ({id,claims,labels:label ? { "zh-tw":{value:label} } : {}});
const volumeCount = (amount, asOf) => statement("P2635",
    { amount:"+" + amount, unit:"http://www.wikidata.org/entity/Q1238720" },
    asOf ? {P585:[{ datavalue:{value:date(asOf)} }]} : undefined);

function sources(animeId = "154587") {
    return {
        [season]:entity(season,{
            P31:[statement("P31",item("Q100269041"))], P8729:[statement("P8729",animeId)],
            P179:[statement("P179",item(series))]
        }),
        [series]:entity(series,{
            P31:[statement("P31",item("Q63952888"))], P144:[statement("P144",item(manga))]
        }),
        [manga]:entity(manga,{
            P31:[statement("P31",item("Q21198342"))], P8731:[statement("P8731","118586")],
            P2635:[volumeCount(15,"2025-12-18")]
        },"葬送的芙莉蓮")
    };
}

function resolver(entities, matches = [season]) {
    const calls = [];
    const lookup = createWikidataMangaLookup(async (address,options) => {
        const url = new URL(address);
        assert.equal(url.origin,"https://www.wikidata.org");
        assert.equal(options.credentials,"omit");
        calls.push(url.searchParams);
        if (url.searchParams.get("action") === "query") {
            return Response.json({query:{search:matches.map(title => ({title}))}});
        }
        const ids = url.searchParams.get("ids").split("|");
        return Response.json({entities:Object.fromEntries(ids.map(id => [id,entities[id]]))});
    });
    return { lookup,calls };
}

test("Wikidata uses the real Frieren season identifier and its anime parent's typed source manga", async () => {
    for (const animeId of ["154587","701258"]) {
        const {lookup,calls} = resolver(sources(animeId));
        const [candidate] = await lookup(animeId);
        assert.equal(calls[0].get("srsearch"),"haswbstatement:P8729=" + animeId);
        assert.deepEqual(calls.slice(1).map(call => call.get("ids")),[season,series,manga]);
        assert.equal(candidate.sourceProvider,"wikidata");
        assert.equal(candidate.sourceId,manga);
        assert.equal(String(candidate.anilistMangaId),"118586");
        assert.equal(candidate.animeSourceId,animeId);
        assert.equal(candidate.evidenceUrl,"https://www.wikidata.org/wiki/" + series);
        assert.equal(candidate.title,"葬送的芙莉蓮");
        assert.equal(candidate.publishedVolumes,15);
        assert.equal(candidate.publishedVolumesAsOf,"2025-12-18");
        assert.equal(candidate.totalVolumes,null);
        assert.equal(candidate.totalChapters,null);
    }
});

test("missing, ambiguous and conflicting source identity leave no usable manga suggestion", async () => {
    assert.deepEqual(await resolver(sources(),[]).lookup("154587"),[]);
    assert.deepEqual(await resolver(sources(),[season,"Q12345"]).lookup("154587"),[]);
    assert.deepEqual(await resolver(sources("101291")).lookup("154587"),[]);
    const claims = sources();
    claims[manga].claims.P31.push(statement("P31",item("Q104213567")));
    assert.deepEqual(await resolver(claims).lookup("154587"),[]);
});

test("conflicting manga IDs suppress the candidate without dropping the deduplication evidence", async () => {
    for (const [animeId, mangaId, alternateId] of [["701258","601192","601193"],["800911","894022","894023"]]) {
        const claims = sources(animeId);
        const primary = statement("P8731",mangaId);
        const alternate = statement("P8731",alternateId);
        claims[manga].claims.P8731 = [primary,{...alternate,rank:"deprecated"}];
        const [candidate] = await resolver(claims).lookup(animeId);
        assert.equal(candidate.anilistMangaId,mangaId);
        claims[manga].claims.P8731[1] = alternate;
        assert.deepEqual(await resolver(claims).lookup(animeId),[]);
        claims[manga].claims.P8731[1] = {rank:"normal",mainsnak:{snaktype:"somevalue"}};
        assert.deepEqual(await resolver(claims).lookup(animeId),[]);
    }
});

test("a single indexed item must unambiguously identify the animation and its type", async () => {
    const claims = sources();
    const alternate = statement("P8729","701258");
    claims[season].claims.P8729.push(alternate);
    assert.deepEqual(await resolver(claims).lookup("154587"),[]);
    claims[season].claims.P8729[1] = {...alternate,rank:"deprecated"};
    assert.equal((await resolver(claims).lookup("154587")).length,1);
    for (const id of [season,series]) {
        claims[id].claims.P31.push(statement("P31",item("Q104213567")));
        assert.deepEqual(await resolver(claims).lookup("154587"),[]);
        claims[id].claims.P31.pop();
    }
});

test("explicit unknown or absent adaptation evidence takes precedence over inferred season inheritance", async () => {
    for (const snaktype of ["novalue","somevalue"]) {
        const claims = sources();
        const blank = {rank:"normal",mainsnak:{property:"P144",snaktype}};
        claims[season].claims.P144 = [blank];
        let {lookup,calls} = resolver(claims);
        assert.deepEqual(await lookup("154587"),[]);
        assert.deepEqual(calls.slice(1).map(call => call.get("ids")),[season]);
        claims[season].claims.P144 = [{...blank,rank:"deprecated"}];
        assert.equal((await resolver(claims).lookup("154587")).length,1);
        claims[series].claims.P144.push(blank);
        ({lookup,calls} = resolver(claims));
        assert.deepEqual(await lookup("154587"),[]);
        assert.deepEqual(calls.slice(1).map(call => call.get("ids")),[season,series]);
    }
});

test("direct source evidence supersedes the parent and a light novel is not mistaken for manga", async () => {
    const claims = sources();
    const novel = "Q27863";
    claims[season].claims.P144 = [statement("P144",item(novel))];
    claims[novel] = entity(novel,{
        P31:[statement("P31",item("Q104213567"))], P8731:[statement("P8731","51479")]
    },"刀劍神域");
    const {lookup,calls} = resolver(claims);
    assert.deepEqual(await lookup("154587"),[]);
    assert.deepEqual(calls.slice(1).map(call => call.get("ids")),[season,novel]);
});

test("available final counts require the correct unit and a confirmed end date", async () => {
    const claims = sources();
    claims[manga].claims.P582 = [statement("P582",date("2025-12-17"))];
    claims[manga].claims.P2635.push(statement("P2635",{amount:"+240",unit:"1"}));
    const [candidate] = await resolver(claims).lookup("154587");
    assert.equal(candidate.totalVolumes,15);
    assert.equal(candidate.totalChapters,null);
});

test("concurrent and repeated manga suggestions reuse a single bounded lookup", async () => {
    const {lookup,calls} = resolver(sources());
    const first = await Promise.all([lookup("154587"),lookup("154587")]);
    assert.deepEqual(first[0],first[1]);
    assert.deepEqual(await lookup("154587"),first[0]);
    assert.equal(calls.length,4);
});

test("rate limits and unavailable responses are kept distinct from a completed empty search", async () => {
    let attempts = 0;
    const limited = createWikidataMangaLookup(async () => {
        attempts++;
        return new Response(null,{status:429,headers:{"Retry-After":"60"}});
    });
    await assert.rejects(limited("154587"),/429/u);
    await assert.rejects(limited("140960"),/rate limited/u);
    assert.equal(attempts,1);
    const invalid = createWikidataMangaLookup(async () => Response.json({unexpected:true}));
    await assert.rejects(invalid("154587"),/search results/u);
});
