"use strict";
const assert = require("node:assert/strict");
const {test} = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));
const id = "Q900005011", other = "Q900005012", title = "白紙の記憶";
const claim = value => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
const date = day => ({datavalue:{value:{time:"+" + day + "T00:00:00Z",precision:11}}});
const count = (n,day,unit="Q1238720") => ({
    ...claim({unit:"http://www.wikidata.org/entity/" + unit,amount:"+" + n}),
    ...(day ? {qualifiers:{P585:[date(day)]}} : {})
});
function novel(source=id,parts=[],extra={}) {
    return {id:source,labels:{ja:{value:title}},claims:{P31:[claim({id:"Q104213567"})],P495:[claim({id:"Q17"})],
        P407:[claim({id:"Q5287"})],P2635:parts,...extra}};
}
const book = (source=id) => ({title,mediaType:"novel",sourceId:source,sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",
    sourceUrl:"https://www.wikidata.org/wiki/" + source,
    novelEvidence:{id:source,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}});
const withPage = obj => ({...obj,sitelinks:{jawiki:{title}}});
const box = value => "{{Infobox animanga/Novel\n| 巻数 = " + value + "\n}}";
const page = (text,source=id) => ({ns:0,title,pageprops:{wikibase_item:source},
    revisions:[{revid:321,slots:{main:{content:text}}}]});
function provider(entities,pages=[],calls=[]) {
    return async (url,opts) => {
        const u = new URL(url);
        calls.push(u);
        assert.equal(opts.credentials,"omit");
        if (u.hostname === "ja.wikipedia.org") {
            assert.equal(u.searchParams.get("rvsection"),"0");
            if (pages === null) return new Response(null,{status:503});
            return Response.json({query:{pages}});
        }
        assert.equal(u.hostname,"www.wikidata.org");
        return Response.json(u.searchParams.get("action")==="wbsearchentities" ? {search:[{id}]} : {entities});
    };
}
async function observe(entity,articles=[]) {
    return (await V.createNovelVolumeLookup(provider({[id]:entity},articles))([id])).get(id);
}

test("novel search exposes a published count without creating a final total or editing progress", async () => {
    const [result] = await V.createWikidataNovelSearch(provider({[id]:novel(id,[count(7,"2024-01-01")])}))(title);
    assert.equal(result.publishedVolumes,7);
    assert.equal(result.totalVolumes,null);
    const {entry} = V.addSearchedNovel([],result);
    assert.equal(entry.totalVolumes,null);
    assert.equal(entry.currentVolume,0);
    assert.equal(entry.publishedVolumes,undefined);
});

test("batch checks use only exact Japanese light novel ids and verified units, dates and ranks",async () => {
    const calls=[];
    const entities = {[id]:novel(id,[count(2,"2024-01-01"),count(4,"2024-01-09"),count(5,"2099-06-01"),
        count(300,null,"Q1980247"),count(6.5),{...count(8,"2024-01-10"),rank:"deprecated"},
        {...count(25),qualifiers:{P518:[claim({id:other})]}}]),[other]:novel(other,[count(16)])};
    const lookup = V.createNovelVolumeLookup(provider(entities,[],calls));
    const rows = await lookup([id,other]);
    assert.equal(rows.get(id).published,4);
    assert.equal(rows.get(other).published,16);
    assert.equal(calls.length,1);
    assert.equal(calls[0].searchParams.get("ids"),id+"|"+other);
    await assert.rejects(lookup([id+"|"+other]));
    assert.equal(calls.length,1);
    for (const bad of [novel(other,[count(7)]),novel(id,[count(2)],{P31:[claim({id:"Q8274"})]}),
        novel(id,[count(3)],{P407:[claim({id:"Q1860"})]})]) {
        assert.equal((await observe(bad)).status,"unverified");
    }
    assert.equal((await observe(novel(id,[count(18,null,"Q1980247"),count(0),count(12,"2099-01-01")]))).status,"unknown");
    assert.equal((await observe(novel(id,[count(2),count(7)]))).status,"conflict");
});

test("verified Japanese article selects only the main novel series or explicit bunko edition",async () => {
    const data = withPage(novel());
    const manga = "{{Infobox animanga/Manga\n| 巻数 = 全56巻\n}}";
    const row = await observe(data,[page(manga+"\n"+box("既刊１４巻（本編12巻＋短編集2巻）<br />（2024年10月1日現在）")+"\n"+manga)]);
    assert.deepEqual(row,{status:"known",published:12,scope:"本篇",revision:321,asOf:"2024-10-01"});
    const edition = await observe(data,[page(box("ソフトカバー版：全1巻<br />文庫版：既刊16巻（2024年5月現在）"))]);
    assert.equal(edition.published,16);
    assert.equal(edition.scope,"文庫");
    for (const bad of [page(box("全34巻"),other),page(manga),page(box("既刊12巻（2099年2月現在）")),
        page(box("全2巻")+"\n"+box("全4巻")),page(box("既刊13巻（本編9巻＋外伝1巻）")),page(box("全9巻<br/>全16巻")),
        page(box("第98巻 発売予定")),page(box("全11巻").replace("巻数","タイトル = 外伝\n| 巻数"))]) {
        assert.equal((await observe(data,[bad])).status,"unknown");
    }
});

test("only dated forward evidence supersedes a count, disagreement and outages stay distinct",async () => {
    const data = withPage(novel(id,[count(8,"2024-03-01")]));
    const newer = await observe(data,[page(box("既刊9巻（2024年5月現在）"))]);
    assert.equal(newer.published,9);
    assert.equal(newer.revision,321);
    assert.equal((await observe(data,[page(box("全7巻"))])).status,"conflict");
    assert.equal((await observe(data,[page(box("既刊7巻（2024年5月現在）"))])).status,"conflict");
    assert.equal((await observe(data,null)).partial,true);
    assert.equal((await observe(data,null)).published,8);
});

test("shelf targets exclude deletes, duplicates, mixed source claims and name-only copies", () => {
    const saved = V.addSearchedNovel([],book());
    const works = saved.works;
    const edited = {...saved.entry,title:"我的書名",notes:"private",currentVolume:3,totalVolumes:11,novelManualFields:{totalVolumes:true}};
    const withBook = item => [{...works[0],mediaEntries:[item]}];
    assert.deepEqual([...V.novelVolumeTargets(withBook(edited)).keys()],[id]);
    for (const invalid of [[...works,...works],[{...works[0],category:"_deleted"}],withBook({...edited,deletedAt:"2026-01-01"}),
        withBook({...edited,sourceId:other}),withBook({...edited,dataSource:"anilist"}),withBook({...edited,novelEvidence:null})]) {
        assert.equal(V.novelVolumeTargets(invalid).size,0);
    }
});

test("nested notes, uncertain quantities and a second URL-only novel are not publication evidence",async () => {
    for (const [source,n] of [[id,6],[other,13]]) {
        const data = withPage(novel(source));
        const get = async (parts,text) => (await V.createNovelVolumeLookup(provider({[source]:
            {...data,claims:{...data.claims,P2635:parts}}},[page(text,source)]))([source])).get(source);
        const note = "| 備考 = {{注記\n| 巻数 = 全46巻\n}}\n";
        const heading = "{{Infobox animanga/Novel\n";
        assert.equal((await get([],heading+note+"}}")).status,"unknown");
        assert.equal((await get([],heading+note+"| 巻数 = 既刊"+n+"巻\n}}")).published,n);
        const interval = count(n);
        Object.assign(interval.mainsnak.datavalue.value,{lowerBound:"+"+(n-1),upperBound:"+"+(n+1)});
        assert.equal((await get([interval],"")).status,"unknown");
        Object.assign(interval.mainsnak.datavalue.value,{lowerBound:"+"+n,upperBound:"+"+n});
        assert.equal((await get([interval],"")).published,n);
        const {works,entry} = V.addSearchedNovel([],book(source));
        const duplicate = {id:"old",mediaType:"novel",sourceUrl:entry.sourceUrl,deletedAt:"2025-03-21"};
        const copies = [...works,{workId:"older",mediaEntries:[duplicate]}];
        assert.equal(V.novelVolumeTargets(copies).size,0);
        duplicate.mediaType="manga";
        assert.equal(V.novelVolumeTargets(copies).size,1);
    }
});
