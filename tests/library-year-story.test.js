"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const release = require("./release-path.cjs");
const Reader = require(release("library-reader.js"));
const Story = require(release("library-story.js"));
const Poster = require(release("library-year-poster.js"));

const time = "2025-12-31T15:59:59Z";
const stamp = (d,h=13) => "2025-"+d+"T"+String(h).padStart(2,"0")+":00:00Z";
const watch = (id,animeId,day,delta=1) => ({id,animeId,delta,at:stamp(day)});
const read = (id,mediaId,day,deltaChapters=1,deltaVolumes=0) => ({id,mediaId,workId:"w"+mediaId,timestamp:stamp(day),deltaChapters,deltaVolumes});
const anime = (id,title)=>({key:"a"+id,kind:"anime",title,raw:{id,notes:"這是私人的"}});
const manga = (id,title)=>({key:"m"+id,kind:"manga",title,workId:"w"+id,raw:{id}});
const annual = data => Reader.buildYear(data,2025,time);

test("year story has one source for year boundaries, counters, dedup, corrections, first day and replays",()=>{
    const first={id:"first",animeId:2,at:"2024-12-31T16:00:00.000Z",delta:3,title:"不再使用的名稱"};
    const data={
        items:[anime(1,"藍"),anime(2,"橙"),manga(1,"白")],
        watchHistory:[
            {...watch("last",1,"12-31"),at:time},watch("normal","1","01-02",4),
            {...first,id:"before",at:"2024-12-31T15:59:59Z"},first,{...first},
            {...watch("correction",2,"01-03",8),correction:true},{...watch("review",1,"01-03",3),type:"review"},
            {...watch("future",1,"12-31"),at:"2025-12-31T16:00:00Z"},
            {...watch("no-zone",1,"12-31"),at:"2025-12-31T06:00:00"},watch("reverse",1,"01-02",-1)
        ],
        mangaHistory:[read("first",1,"01-02",2,1),{...read("bad",1,"01-04",100),correction:true}]
    };
    const before=structuredClone(data);
    const {recap:r,highlights:h}=annual(data);
    assert.deepEqual(r,Reader.buildRecap(data,2025,time));
    assert.deepEqual([r.episodes,r.rewatchEpisodes,r.chapters,r.volumes,r.days,r.streak],[11,3,2,1,4,3]);
    assert.deepEqual(h.first,{title:"橙",day:"2025-01-01"});
    assert.deepEqual(h.span,{start:"2025-01-01",end:"2025-01-03"});
    assert.deepEqual(h.peakMonths,[1]);
    assert.equal(h.peak,3);
    assert.equal(h.rhythm.label,"夜晚");
    assert.equal(h.rhythm.count,4);
    assert.deepEqual(h.anime.map(x=>[x.title,x.score,x.days]),[["藍",8,3],["橙",3,1]]);
    assert.deepEqual(h.manga.map(x=>[x.title,x.score,x.amount,x.volumes]),[["白",1,2,1]]);
    assert.deepEqual(data,before);
    assert.doesNotMatch(JSON.stringify(r),/這是私人的|藍|橙|白|不再使用的名稱/);
});

test("ranked titles cannot be inferred from history text, duplicate or deleted locals or an unrelated manga parent",()=>{
    const data={
        items:[anime(1,"甲"),anime("1","錯誤"),{...anime("2","已刪除"),raw:{id:"2",deletedAt:"2025-04-04"}},
            anime(3,"不應消失"),manga(1,"不是同一本"),manga(4,"同名"),manga(5,"同名")],
        watchHistory:[{...watch("a",1,"01-01"),title:"不可信"},watch("b",2,"01-02"),watch("c",3,"01-03"),
            {...watch("d",42,"01-04"),title:"猜測",anilistId:3}],
        mangaHistory:[{...read("a",1,"02-01",1,1),workId:"wrong"},read("b",4,"02-02",17),read("c",5,"02-03",0,7)]
    };
    const {recap:r,highlights:h}=annual(data);
    assert.ok(h.missing);
    assert.equal(h.first.title,"");
    assert.deepEqual(h.anime.map(a=>a.title),["不應消失"]);
    assert.deepEqual(h.manga.map(m=>[m.title,m.rank,m.score]),[["同名",1,1],["同名",1,1]]);
    assert.deepEqual([r.episodes,r.chapters,r.volumes],[4,18,8]);
    assert.doesNotMatch(JSON.stringify(h),/不可信|猜測|錯誤|已刪除|不是同一本/);
});

test("a reused ID must not attach past activity to a later title, even after restore",()=>{
    const later=stamp("09-20"), earlier=stamp("01-01");
    const item=(value,raw)=>({...value,raw:{...value.raw,...raw}});
    const data={
        items:[item(anime(1,"新作"),{createdAt:later}),item(anime(2,"新追蹤"),{addedAt:later}),
            item(anime(3,"重新加入"),{createdAt:earlier,trackingLifecycleResetAt:later}),
            item(manga(4,"新漫畫"),{createdAt:later}),item(manga(5,"無法確認"),{createdAt:earlier})],
        watchHistory:[watch("a",1,"01-05",7),watch("b",2,"01-06"),watch("c",3,"01-07"),watch("d",1,"09-20",2)],
        mangaHistory:[read("m",4,"03-01",8),{...read("m2",5,"03-02",1),workId:undefined},read("ok",4,"12-01",3)]
    };
    const {highlights:h,recap:r}=annual(data);
    assert.deepEqual(h.first,{day:"2025-01-05",title:""});
    assert.equal(h.missing,true);
    assert.deepEqual(h.anime.map(a=>[a.title,a.amount]),[["新作",2]]);
    assert.deepEqual(h.manga.map(a=>[a.title,a.amount]),[["新漫畫",3]]);
    assert.deepEqual([r.episodes,r.chapters,r.days],[11,12,7]);
});

test("same-time legacy events for distinct episodes count separately, exact copies count once",()=>{
    const one={animeId:"x",at:stamp("01-01"),delta:1,episode:1};
    const two={...one,episode:"2"};
    const data={watchHistory:[one,two,{...two,episode:2},{...one}],items:[anime("x","舊收藏")]};
    assert.equal(annual(data).recap.episodes,2);
    assert.equal(annual(data).highlights.anime[0].amount,2);
    assert.deepEqual(annual(data).recap,Reader.buildRecap(data,2025,time));
});

test("historical clocks and review-only legacy episode numbers work across the Unix epoch",()=>{
    const title={...anime("old","經典"),raw:{id:"old",createdAt:"1964-03-01T01:00:00Z"}};
    const mark={at:"1964-03-03T01:00:00Z",delta:1,animeId:"old",type:"review",reviewEpisode:1};
    const {recap:r,highlights:h}=Reader.buildYear({items:[title],watchHistory:[mark,{...mark,reviewEpisode:2},
        {...mark,reviewEpisode:undefined,episode:1}]},1964,time);
    assert.equal(h.first.title,title.title);
    assert.equal(r.rewatchEpisodes,2);
    assert.deepEqual(h.anime.map(a=>a.amount),[2]);
});

test("a private year title requires a unique most active time band across at least three Taipei days",()=>{
    for(const [hour,name] of [[16,"深夜漫遊者"],[22,"晨光探險家"],[6,"午後旅行家"],[13,"星夜收藏家"]]){
        const events=["01-04","01-05","01-06"].map((d,i)=>({...watch(i,1,d),at:stamp(d,hour)}));
        const result=annual({watchHistory:events});
        assert.equal(result.highlights.rhythm.persona,name);
        assert.ok(!JSON.stringify(result.recap).includes(name));
        const batch=events.map(e=>({...e,at:events[0].at}));
        assert.equal(annual({watchHistory:batch}).highlights.rhythm.persona,null);
    }
});

test("anime ranks by episodes, manga ranks by unique days even for volumes only, and peak months can tie",()=>{
    const result=annual({items:[manga(1,"晨"),manga(2,"晚"),anime(1,"春"),anime(2,"秋"),anime(3,"夏")],
        watchHistory:[watch("11",1,"04-30",20),watch("12",2,"05-01",20),watch("13",3,"05-02")],
        mangaHistory:[read("21",1,"04-29",0,1),read("22",1,"04-30",0,1),
            read("23",2,"05-01",18),read("24",2,"05-01",5)]});
    const h=result.highlights;
    assert.deepEqual(h.peakMonths,[4,5]);
    assert.equal(h.peak,2);
    assert.deepEqual(h.span,{start:"2025-04-29",end:"2025-05-02"});
    assert.deepEqual(h.manga.map(m=>[m.title,m.days]),[["晨",2],["晚",1]]);
    assert.deepEqual(h.anime.map(a=>[a.rank,a.score]),[[1,20],[1,20],[3,1]]);
    assert.deepEqual(Story.sequence(result),["opening","anime","manga","months","streak","rhythm","poster"]);
});

test("a short or empty year never invents activity, especially from the current novel shelf",()=>{
    const data={items:[{kind:"novel",key:"novel",raw:{id:"n"},progress:18},manga(1,"一冊")]};
    const empty=annual(data);
    assert.equal(empty.recap.shelf.novelVolumes,18);
    assert.deepEqual(Story.sequence(empty),[]);
    assert.equal(empty.highlights.first,null);
    assert.equal(empty.highlights.rhythm,null);
    const one=annual({...data,mangaHistory:[read("a",1,"05-03",0,1)]});
    assert.deepEqual(Story.sequence(one),["opening","manga","poster"]);
    assert.deepEqual(one.highlights.peakMonths,[5]);
    const few=annual({...data,watchHistory:[watch("z",2,"04-01"),watch("x",2,"06-05")]});
    assert.deepEqual(Story.sequence(few),["opening","anime","months","poster"]);
});

test("activity windows are based on Taipei log timestamps and an exact tie gives no winner",()=>{
    const records = [0,1,2,3,4,5].map(i=>({...watch(String(i),1,"04-01"),at:stamp("04-01",i<3?16+i:8+i)}));
    assert.equal(annual({watchHistory:records}).highlights.rhythm,null);
    const {highlights:h}=annual({watchHistory:records.slice(0,4)});
    assert.deepEqual([h.rhythm.label,h.rhythm.count,h.rhythm.total],["深夜",3,4]);
    assert.equal(h.first.day,"2025-04-01");
});

test("story poster draws only numeric summaries at 9 by 16, without local titles, notes or nicknames",()=>{
    const labels=[];
    const context=new Proxy({fillText:value=>labels.push(String(value)),measureText:value=>({width:String(value).length*40})},
        {get:(obj,k)=>obj[k]??(()=>{})});
    const canvas={getContext:()=>context};
    const sample=annual({items:[anime("a1","隱藏片名")],watchHistory:[watch("w","a1","06-01",513)]});
    const summary={...sample.recap,displayName:"秘密暱稱",title:"隱藏片名",username:"hidden@example.invalid",notes:"私密"};
    assert.equal(Poster.draw(canvas,summary),canvas);
    assert.deepEqual([canvas.width,canvas.height],[1080,1920]);
    assert.ok(labels.includes("2025") && labels.includes("513"));
    assert.doesNotMatch(labels.join(" "),/私密|隱藏片名|秘密暱稱|hidden@/u);
    assert.throws(()=>Poster.draw({getContext:()=>null},summary),/無法建立圖片/u);
});
