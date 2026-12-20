"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../releases/series-storage-integration-44/library-core.js");
const S = require("../releases/series-storage-integration-44/library-sources.js");
const now = Date.parse("2026-12-01T12:00:00Z");
const today = new Date(now).toISOString();
function fixture(n = 900001, title = "沿線の星") {
    const aid = String(n), mid = String(n+11);
    const manga = {id:"book",mediaType:"manga",sourceProvider:"anilist",sourceId:mid,sourceUrl:"https://anilist.co/manga/"+mid,
        anilistMangaId:mid,sourceFormat:"MANGA",title,currentChapter:5,notes:"私藏"};
    const anime = {id:"animation",title:"我自訂的片名",anilistTitles:{native:title},source:"AniList",sourceId:aid,anilistId:n,
        category:"watching",year:2026,format:"TV",currentEpisode:2,totalEpisodes:12,relations:[],notes:"我的筆記"};
    const relation = {relationType:"SOURCE",node:{type:"MANGA",id:n+11,format:"MANGA",title:{native:title}}};
    const books = [{workId:"book-parent",mediaEntries:[manga]}];
    const work = {workId:"local",mediaEntries:[{...anime,mediaType:"anime"}]};
    function build(a = anime,w = books) {return C.buildItems({anime:[a],works:w},now);}
    const series = {id:33,state:"active",has_anime:true,source:{anilist:{id:mid}},type:"manga",native_title:title,original_language:"ja",
        anime:{start:"Ch. 1 (S1) / Ch. 25 (S2)",end:"Ch. 24 (S1) / Ch. 46 (S2)"},status:"finished",total_chapters:46};
    const coverage = diff=>S.parseCoverage({status:200,data:{series:[{...series,...diff}]}},{id:mid,format:"MANGA",title},now);
    return {aid,mid,manga,anime,relation,books,work,build,series,coverage};
}
function kinds(rows,links = []) {
    return C.mediaGroup(rows,rows.find(x=>x.kind==="anime").key,links).map(x=>x.kind).sort();
}

test("作品中心對相同證據一致換 ID，保留 SOURCE 及 ADAPTATION，排除展示名、衝突與過期來源",()=>{
    for (const [id,title] of [[101291,"另一段旅途"],[911014,"沿線の星"]]) {
        const {anime,relation,build,manga,work,books,mid} = fixture(id,title);
        const input = structuredClone({anime,manga,work});
        for (const relationType of ["SOURCE","ADAPTATION"]) {
            const row = {...anime,relations:[{...relation,relationType}]};
            assert.deepEqual(kinds(build(row)),["anime","manga"]);
            assert.deepEqual(kinds(build({...row,source:undefined,aliases:[title],groupTitle:title})),["anime"]);
            assert.deepEqual(kinds(build({...row,sourceId:String(id+2)})),["anime"]);
            const duplicate = {workId:"tombstone",mediaEntries:[{...manga,id:"deleted",deletedAt:today}]};
            assert.deepEqual(kinds(build(row,[...books,duplicate])),["anime"]);
            const other = {...relation,node:{...relation.node,format:"NOVEL"}};
            assert.deepEqual(kinds(build({...row,relations:[...row.relations,other]})),["anime"]);
        }
        const owned = fields=>build(anime,[{...work,mediaEntries:[...work.mediaEntries,{...manga,...fields}]}]);
        const stale = owned({relationType:"SOURCE",animeSourceId:String(id+40),relationLocked:false});
        assert.deepEqual(kinds(stale),["anime"]);
        assert.deepEqual(kinds(owned({relationLocked:true,manuallyLinked:true})),["anime","manga"]);
        assert.deepEqual(kinds(owned({relationType:"SOURCE",animeSourceId:String(id)})),["anime","manga"]);
        assert.deepEqual(kinds(owned({relationType:"SOURCE",animeSourceId:mid})),["anime"]);
        const user = C.normalize({links:[stale.map(x=>x.key)]});
        assert.deepEqual(kinds(stale,user.links),["anime","manga"]);
        assert.deepEqual(kinds(stale,[]),["anime"]);
        assert.deepEqual({anime,manga,work},input);
    }
});

test("已播和下集日程不用舊身分、未來事件、未驗證完結狀態推算",()=>{
    const {anime,build} = fixture();
    const row = fields=>build({...anime,...fields}).find(x=>x.kind==="anime");
    assert.equal(row({status:"FINISHED"}).published,null);
    assert.equal(row({status:"FINISHED",finishedAiringEvidence:true}).published,null);
    assert.equal(row({status:"RELEASING",releasedEpisodes:4}).published,4);
    assert.equal(row({airedEpisode:{episode:5,airingAt:now/1000+4}}).published,null);
    const future = {status:"RELEASING",nextEpisode:5,nextAiringAt:now/1000+7200};
    assert.equal(row(future).published,4);
    assert.deepEqual(C.updates([row(future)],{now}).map(e=>e.type).sort(),["anime","schedule"]);
    const detached = row({...future,releasedEpisodes:4,identityConfirmedAt:today,lastMetadataSync:"2026-01-01"});
    assert.equal(detached.published,null);
    assert.deepEqual(C.updates([detached],{now}),[]);
    assert.deepEqual(C.updates([row({...future,nextEpisode:15})],{now}),[]);
});

test("分季接續需有下一話存在的證據，版本衝突、跳章、交疊及缺少集數要保留未知",()=>{
    const {series,coverage} = fixture();
    assert.deepEqual(coverage({}).ranges.map(r=>r.next),[25,null]);
    assert.equal(coverage({}).ranges[1].final,true);
    assert.deepEqual(coverage({total_chapters:"55"}).ranges.map(r=>r.next),[25,47]);
    for (const limit of [null,0,undefined,"?","46.5",true]) {
        const rows = coverage({total_chapters:limit}).ranges;
        assert.deepEqual(rows.map(r=>r.next),[25,null]);
        assert.equal(rows.at(-1).final,false);
    }
    assert.equal(coverage({type:"novel"}),null);
    assert.equal(coverage({original_language:"ko"}),null);
    assert.equal(coverage({source:{anilist:{id:3333}}}),null);
    for (const start of ["Ch. 1 (S1) / Ch. 27 (S2)","Ch. 1 (S1) / Ch. 23 (S2)","Ch. 4","Vol. 1 (S1) / Ch. 25 (S2)"]) {
        assert.deepEqual(coverage({anime:{...series.anime,start}}).ranges,[]);
    }
    assert.deepEqual(coverage({total_chapters:40}).ranges,[]);
});

test("作品內的觀看順序依前後作排序，不強迫外傳或循環關係排序",()=>{
    const sample = (id,year,after = [])=>({kind:"anime",id:String(id),series:"work",raw:{year,startDate:{year},
        relations:after.map(n=>({relationType:"SEQUEL",node:{id:n,type:"ANIME",format:"TV"}}))}});
    const first = sample(1,2024,[2]),second = sample(2,2023),other = sample(3,2025);
    assert.deepEqual(C.orderOf([second,first,other]).sequence,[first,second,other]);
    assert.equal(C.orderOf([first,sample(2,2023,[1])]).conflict,true);
    assert.equal(C.orderOf([first,{...second,series:"split"}]).edgeCount,0);
});

test("續作發現不復活刪除項目、不收衝突關係，時間篩選排除片長未知",()=>{
    const {anime,build} = fixture();
    const next = {relationType:"SEQUEL",node:{id:921031,type:"ANIME",format:"MOVIE",title:{native:"下一站"}}};
    const items = build({...anime,relations:[next],releasedEpisodes:4},[]);
    const details = new Map([[items[0].key,{sequels:[{id:String(next.node.id),title:"續作"}]}]]);
    assert.equal(C.seriesReleases([anime],items,details).length,1);
    assert.equal(C.seriesReleases([anime,{anilistId:next.node.id,deletedAt:today}],items,details).length,0);
    assert.equal(C.seriesReleases([anime],build({...anime,relations:[next,{...next,relationType:"SIDE_STORY"}]},[]),details).length,0);
    assert.equal(C.watchChoices(items,{budget:30,now}).length,0);
    const manual = [{key:items[0].key,value:25}];
    assert.equal(C.watchChoices(items,{budget:25,manual,now}).length,1);
    assert.equal(C.watchChoices(items,{budget:23,manual,now}).length,0);
    const done = {...items[0],key:"other",completed:true,rating:9,raw:{...anime,genres:["自然"]}};
    const recommended = C.recommend([{...items[0],raw:{...anime,tags:["自然"]}},done]);
    assert.equal(recommended.result.length,1);
    assert.match(recommended.result[0].reason,/自然/u);
});

test("Kitsu 使用原始資料核對作品，排除重複對應和不一致年份，429 後暫停查詢",async()=>{
    const {anime,build,aid} = fixture(), [item] = build(anime,[]);
    const entry = {id:"34",type:"anime",attributes:{canonicalTitle:anime.anilistTitles.native,nsfw:false,subtype:"TV",startDate:"2026-07-01"}};
    const map = {id:"11",type:"mappings",attributes:{externalSite:"anilist/anime",externalId:aid},
        relationships:{item:{data:{type:"anime",id:"34"}}}};
    assert.equal(S.providerMatch(item,entry),true);
    for (const attributes of [{canonicalTitle:anime.title},{startDate:"2023-05-05"},{subtype:"movie"},{nsfw:true}]) {
        assert.equal(S.providerMatch(item,{...entry,attributes:{...entry.attributes,...attributes}}),false);
    }
    assert.equal(S.mappedAnime({data:[map],included:[entry]},[item]).get(aid),"34");
    assert.equal(S.mappedAnime({data:[map,map],included:[entry]},[item]).size,0);
    let requests = 0;
    const client = S.createClient(async(url,init)=>{
        requests++;
        assert.equal(init.credentials,"omit");
        assert.equal(init.referrerPolicy,"no-referrer");
        assert.equal(init.headers.Accept,"application/vnd.api+json");
        assert.ok(!decodeURIComponent(url).includes(anime.title));
        return new Response(null,{status:429,headers:{"Retry-After":"180"}});
    });
    await assert.rejects(client.mappings([item]),/來源/u);
    await assert.rejects(client.more("drama",new Set()),/限制查詢/u);
    assert.equal(requests,1);
});

test("不同分頁的增量更新不會用過期內容復活已撤下的續作和接續指南",()=>{
    const {aid,build,coverage,mid,anime} = fixture();
    const entry=build().find(x=>x.kind==="anime"),stamp=S.stamp(entry);
    const sequel={id:"91999",kitsu:"499",title:"空の岸",format:"TV",date:"",source:"Kitsu",url:"https://kitsu.app/anime/499"};
    const live={stamp,at:now-3000,failed:false,row:{id:aid,kitsu:"398",stamp,tags:["fantasy"],duration:24,sequels:[sequel]}};
    const key=JSON.stringify(["MANGA",mid,anime.anilistTitles.native]);
    const guide={row:coverage({}),at:now-2000};
    const first=S.mergePublicCache(undefined,{entries:[[aid,live]]},now);
    const cancelled={...live,row:null,at:now-1500};
    const second=S.mergePublicCache(first,{entries:[[aid,cancelled]]},now);
    const unrelated=S.mergePublicCache(second,{guides:[[key,guide]]},now);
    assert.deepEqual(unrelated.entries,[[aid,cancelled]]);
    assert.deepEqual(unrelated.guides,[[key,guide]]);
    const absent={at:now-500,row:null};
    const removed=S.mergePublicCache(unrelated,{guides:[[key,absent]]},now);
    const delayed=S.mergePublicCache(removed,{entries:[[aid,live]],guides:[[key,guide]]},now);
    assert.deepEqual(delayed,removed);
    const offline={at:now,failed:true,stamp,row:null};
    assert.deepEqual(S.mergePublicCache(delayed,{entries:[[aid,offline]]},now).entries[0][1].row,null);
    assert.deepEqual(S.mergePublicCache(first,{entries:[[aid,offline]]},now).entries[0][1].row,live.row);
    assert.equal(first.entries[0][1].row.sequels.length,1);
    for (const corrupt of [
        {...live,row:{...live.row,id:"11"}},{...live,at:now+1},
        {...live,row:{...live.row,sequels:[{...sequel,url:"https://unrelated.invalid/"}]}}
    ]) assert.deepEqual(S.mergePublicCache({entries:[[aid,corrupt]]},{},now).entries,[]);
    assert.deepEqual(S.mergePublicCache({guides:[[key,{...guide,row:{...guide.row,id:"11"}}]]},{},now).guides,[]);
});

test("連線成功但資料缺漏與服務回傳的空結果要分開",async()=>{
    const {build,mid}=fixture(),item=build().find(x=>x.kind==="anime");
    const client=S.createClient(async()=>new Response(JSON.stringify({errors:[{}]})));
    await assert.rejects(client.mappings([item]),/不完整/u);
    await assert.rejects(client.guide({id:mid,format:"MANGA"}),/不完整/u);
});

test("Wikidata 的輕小說識別需和改編關係及媒體類型相符，不靠相同名稱連結或改動分組",()=>{
    const claim=value=>({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
    for (const n of [154587,971245]) {
        const {mid,anime,relation}=fixture(n);
        const wiki="Q"+(n+5);
        const entity={type:"item",id:wiki,claims:{P31:[claim({id:"Q104213567"})],P495:[claim({id:"Q17"})],
            P407:[claim({id:"Q5287"})],P8731:[claim(mid)]}};
        const item={id:"local",mediaType:"novel",sourceId:wiki,sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",
            sourceUrl:"https://www.wikidata.org/wiki/"+wiki,title:"我自己改的名字",currentVolume:3,
            novelEvidence:{id:wiki,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}};
        const works=[{workId:"other",mediaEntries:[item]}];
        const input=[{...anime,relations:[{...relation,node:{...relation.node,format:"NOVEL"}}]}];
        const before=structuredClone({input,works});
        const projection = (row,extra=[],at=now) => C.buildItems({anime:input,works:[...works,...extra],sources:new Map([[wiki,{at,row}]])},now);
        const proof=S.bookReference(entity);
        assert.deepEqual(kinds(projection(proof)),["anime","novel"]);
        const guideFor=rows=>{
            const novel=rows.find(x=>x.kind==="novel");
            const group=C.mediaGroup(rows,novel.key,[]);
            return C.guideEditions(novel,group);
        };
        const identified=projection(proof);
        const fromAnime=C.guideEditions(identified.find(x=>x.kind==="anime"),identified);
        assert.equal(fromAnime.length,1);
        assert.equal(fromAnime[0].id,mid);
        assert.deepEqual(guideFor(identified),fromAnime);
        assert.deepEqual(guideFor(projection(null)),[]);
        assert.deepEqual(guideFor(projection(proof,[],now-8*86400000)),[]);
        const novel=identified.find(x=>x.kind==="novel");
        assert.deepEqual(C.guideEditions(novel,[]),[]);
        assert.deepEqual(C.guideEditions({...novel,raw:{...novel.raw,originalTitle:"原作名"}},[]),
            [{format:"NOVEL",id:mid,title:"原作名"}]);
        assert.deepEqual(C.guideEditions({...novel,originalId:""},identified),[]);
        assert.deepEqual(C.guideEditions(novel,[{kind:"anime",id:"9",raw:{relations:[relation]}}]),[]);
        assert.deepEqual(guideFor(projection(proof,[{workId:"old",deletedAt:today,mediaEntries:[{...item,id:"prior"}]}])),[]);
        assert.deepEqual(kinds(projection({...proof,scope:undefined})),["anime"]);
        const withdrawal=S.mergePublicCache(null,{sources:[[wiki,{at:now-20,row:null}]]},now);
        for (const at of [now-1000,now-20]) {
            const late=S.mergePublicCache(withdrawal,{sources:[[wiki,{at,row:proof}]]},now);
            assert.deepEqual(late.sources,[[wiki,{at:now-20,row:null}]]);
        }
        assert.deepEqual(S.mergePublicCache(withdrawal,{sources:[[wiki,{at:now,row:proof}]]},now).sources,
            [[wiki,{at:now,row:proof}]]);
        assert.deepEqual(kinds(projection(null)),["anime"]);
        assert.deepEqual(kinds(projection(proof,[],now-8*86400000)),["anime"]);
        assert.deepEqual(kinds(projection(proof,[{workId:"old",deletedAt:today,mediaEntries:[{...item,id:"prior"}]}])),["anime"]);
        assert.deepEqual(kinds(projection({...proof,reference:String(n+12)})),["anime"]);
        assert.deepEqual(kinds(projection({...proof,classes:["Q21198342"]})),["anime"]);
        for (const change of [{P31:[claim({id:"Q63952888"})]},{P407:[claim({id:"Q9999"})]},{P8729:[claim(String(n))]},
            {P8731:[{...claim(mid),qualifiers:{P518:[claim({id:"Q123"})]}}]},
            {P8731:[{...claim(mid),"qualifiers-order":["P518"]}]},
            {P8731:[claim(mid),{mainsnak:{snaktype:"novalue"}}]},
            {P8731:[claim(mid),claim("22")]},{P8731:[{...claim(mid),rank:"deprecated"}]}]) {
            assert.equal(S.bookReference({...entity,claims:{...entity.claims,...change}}),null);
        }
        assert.deepEqual({input,works},before);
    }
});
