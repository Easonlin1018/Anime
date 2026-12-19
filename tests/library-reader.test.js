"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Reader = require("../releases/series-storage-integration-44/library-reader.js");

const myId = "00000000-0000-4000-8000-000000000001";
const friendId = "00000000-0000-4000-8000-000000000002";
const profile = { id:myId,name:"測試讀者",revision:1 };
const anime = {
    key:"private-key-anime",kind:"anime",title:"海風日記",rating:8,progress:9,
    raw:{ id:"private-id",source:"anilist",anilistId:71001,sourceId:"71001",notes:"私人筆記",category:"completed" }
};
const manga = {
    key:"private-key-manga",kind:"manga",title:"深夜書店",rating:6,progress:12,
    raw:{ id:"private-manga",mediaType:"manga",sourceProvider:"anilist",sourceId:"71001",
        sourceFormat:"MANGA",anilistMangaId:"71001",sourceUrl:"https://anilist.co/manga/71001",status:"finished" }
};
const novel = {
    key:"private-key-novel",kind:"novel",title:"紙上旅程",rating:null,progress:3,
    raw:{ id:"private-novel",mediaType:"novel",sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",sourceId:"Q80001",
        sourceUrl:"https://www.wikidata.org/wiki/Q80001",
        novelEvidence:{ id:"Q80001",classes:["Q747381"],countries:["Q17"],languages:["Q5287"] } }
};
const choices = Reader.eligibleItems([anime,manga,novel]);
const own = () => Reader.createExchange(profile,choices,new Set([anime.key,manga.key,novel.key]),new Set([anime.key,manga.key]));
const packet = (revision = 1) => ({ ...own(),id:friendId,name:"遠方的讀者",revision });

test("recap attributes only actual activity to the Taipei record year and preserves legitimate rewatches", () => {
    const watch = { id:"first",animeId:"private-id",at:"2025-12-31T16:00:00Z",delta:2 };
    const data = {
        items:[anime,manga,novel,{ ...novel },{ ...novel,key:"deleted",raw:{deletedAt:"2026-01-01"} }],
        watchHistory:[
            watch, { ...watch }, { ...watch,id:"old",at:"2025-12-31T15:59:59Z",delta:10 },
            { ...watch,id:"corrected",at:"2026-01-01T17:00:00Z",delta:-2,correction:true },
            { ...watch,id:"review",at:"2026-01-01T17:00:00Z",delta:3,review:true },
            { ...watch,id:"bad-date",at:"2026-02-30T17:00:00Z",delta:9 },
            { ...watch,id:"future",at:"2027-01-01T00:00:00Z",delta:100 }
        ],
        mangaHistory:[
            { id:"first",mediaId:"m",timestamp:"2026-01-02T17:00:00Z",deltaChapters:"4",deltaVolumes:2 },
            { mediaId:"m",timestamp:"2026-01-02T17:01:00Z",deltaChapters:0,deltaVolumes:1 },
            { mediaId:"m",timestamp:"2026-01-02T17:01:00Z",deltaChapters:0,deltaVolumes:1 }
        ]
    };
    const original = structuredClone(data);
    const recap = Reader.buildRecap(data,2026,"2026-12-31T00:00:00Z");
    assert.deepEqual(recap.availableYears,[2026,2025]);
    assert.deepEqual([recap.episodes,recap.rewatchEpisodes,recap.chapters,recap.volumes,recap.days,recap.streak], [5,3,4,3,3,3]);
    assert.deepEqual(recap.shelf,{ anime:1,manga:1,novel:1,novelVolumes:3,completedAnime:1 });
    assert.deepEqual(recap.months[0],{ episodes:5,chapters:4,volumes:3 });
    assert.equal(recap.badges.find(badge => badge.title === "跨界讀者").earned,true);
    assert.equal(recap.badges.find(badge => badge.title === "追番一百").earned,false);
    assert.deepEqual(data,original);
});

test("current progress never fabricates yearly activity", () => {
    const recap = Reader.buildRecap({ items:[anime,manga,novel] },2026,"2026-07-01T00:00:00Z");
    assert.deepEqual([recap.episodes,recap.chapters,recap.volumes,recap.days,recap.streak], [0,0,0,0,0]);
    assert.equal(recap.shelf.novelVolumes,3);
    assert.deepEqual(recap.badges.filter(badge => badge.earned).map(badge => badge.title),["書架開張"]);
});

test("sharing requires exact provider evidence and exports only separately selected works and scores", () => {
    const unsupported = [
        { ...anime,key:"guess",raw:{ ...anime.raw,sourceId:71007,identitySource:"legacy-title-year-format" } },
        { ...manga,key:"unknown",raw:{ id:71001,mediaType:"manga",title:manga.title } },
        { ...novel,key:"no-evidence",raw:{ ...novel.raw,novelEvidence:null } }
    ];
    assert.deepEqual(Reader.eligibleItems([anime,manga,novel,...unsupported]),choices);
    assert.deepEqual(Reader.eligibleItems([anime,{ ...anime,key:"duplicate" }]),[]);
    const exchange = Reader.createExchange(profile,choices,new Set([anime.key,novel.key]),new Set([anime.key,manga.key]));
    assert.deepEqual(exchange.works,[
        { kind:"anime",provider:"anilist",id:"71001",title:"海風日記",rating:8 },
        { kind:"novel",provider:"wikidata",id:"Q80001",title:"紙上旅程" }
    ]);
    assert.doesNotMatch(JSON.stringify(exchange),/private|私人筆記|progress|sourceUrl/u);
    assert.throws(() => Reader.createExchange(profile,choices,new Set(),new Set()),/數量/u);
});

test("friend versions replace complete snapshots only after valid input and preserve older data on failure", () => {
    const added = Reader.acceptExchange({ profile },Reader.parseExchange("\uFEFF" + JSON.stringify(packet())));
    assert.equal(added.status,"added");
    assert.equal(Reader.acceptExchange(added.state,packet()).status,"same");
    assert.throws(() => Reader.acceptExchange(added.state,own()),/自己/u);
    const second = packet(2);
    second.works = second.works.slice(0,1);
    const updated = Reader.acceptExchange(added.state,second);
    assert.equal(updated.status,"updated");
    assert.equal(updated.state.friends[0].works.length,1);
    assert.equal(added.state.friends[0].works.length,3);
    assert.throws(() => Reader.acceptExchange(updated.state,packet()),/較舊/u);
    assert.throws(() => Reader.acceptExchange(updated.state,{ ...second,name:"撞版" }),/相同版本/u);
    assert.deepEqual(Reader.normalize({}),{profile:null,friends:[]});
    assert.throws(() => Reader.normalize({ friends:[packet(),packet()] }),/重複/u);
});

test("packets reject injection-bearing fields, duplicated identities and invalid or oversized content", () => {
    const shared = packet();
    const rejects = [
        { ...shared,notes:"不能存這個欄位" },
        { ...shared,works:[{ ...shared.works[0],localId:"leak" }] },
        { ...shared,works:[...shared.works,shared.works[0]] },
        { ...shared,works:[{ ...shared.works[0],rating:11 }] },
        { ...shared,works:[{ ...shared.works[0],id:"071001" }] },
        { ...shared,name:"讀者\u202e" }, { ...shared,id:"<script>alert(1)</script>" }
    ];
    for (const value of rejects) assert.throws(() => Reader.parseExchange(JSON.stringify(value)));
    assert.throws(() => Reader.parseExchange(JSON.stringify(shared).replace('"works":','"__proto__":{},"works":')),/欄位/u);
    assert.throws(() => Reader.parseExchange("靜".repeat(200000)),/512 KiB/u);
    assert.throws(() => Reader.normalize({ friends:null }),/損壞/u);
    const asText = "<img src=x onerror=alert(1)>";
    assert.equal(Reader.parseExchange(JSON.stringify({ ...shared,name:asText })).name,asText);
    assert.equal({}.markup,undefined);
});

test("common works and taste compare typed identities and only scores both users selected", () => {
    const local = own().works;
    const remote = packet(1);
    remote.works = [
        { ...remote.works[0],rating:10 }, { ...remote.works[1],rating:undefined },
        { ...remote.works[2],id:"Q80002" }
    ];
    const result = Reader.compareWorks(local,remote);
    assert.equal(result.shared.length,2);
    assert.equal(result.ratedCount,1);
    assert.equal(result.match,80);
    assert.equal(Reader.compareWorks(local,{ ...remote,works:[] }).match,null);
});

test("both PNG layouts draw actual aggregate labels and never include raw titles or personal records", () => {
    const recap = Reader.buildRecap({ items:[anime,manga,novel] },2026,"2026-07-01T00:00:00Z");
    const drawn = [];
    const context = {
        createLinearGradient:() => ({ addColorStop() {} }),
        fillRect() {}, strokeRect() {}, beginPath() {}, arc() {}, stroke() {},
        measureText:() => ({ width:100 }),
        fillText(value) { drawn.push(value); }
    };
    const canvas = { getContext:() => context };
    Reader.drawShareImage(canvas,"card","測試讀者",recap);
    Reader.drawShareImage(canvas,"recap","測試讀者",recap);
    assert.deepEqual([canvas.width,canvas.height],[1080,1440]);
    assert.ok(drawn.includes("個人動漫名片") && drawn.includes("2026 年度回顧"));
    assert.ok(drawn.includes("測試讀者") && drawn.includes("輕小說書架已讀 3 冊"));
    assert.doesNotMatch(drawn.join(" "),/私人筆記|海風日記|private/u);
});
