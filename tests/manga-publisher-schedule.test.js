"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseMangaPublisherSchedules, projectMangaPublisherSchedule } = require(require("./release-path.cjs")("v11-core.js"));
const feed = require("../manga-next-chapter-schedules.json");
const historicalFeed = require("./fixtures/manga-publisher-schedule-dec2026.json");

const releaseExample = historicalFeed.records[0];
const onDec13 = new Date(2026,11,13,12);
const onDec22 = new Date(2026,11,22,18);
const onDec23 = new Date(2026,11,23,12);
const entry = {
    mediaType:"manga",title:"FAIRY TAIL: 100 YEARS QUEST",status:"releasing",
    sourceProvider:"anilist",sourceId:"103255",anilistMangaId:"103255",sourceFormat:"MANGA",
    sourceUrl:"https://anilist.co/manga/103255",currentChapter:40,currentVolume:5,notes:"保留讀書紀錄"
};

function parse(...records) {
    return parseMangaPublisherSchedules({schemaVersion:1,records});
}

test("live catalog remains valid, including when all dated notices have expired", () => {
    assert.notEqual(parseMangaPublisherSchedules(feed),null);
});

test("real publisher date is projected through exact primary Manga identity without writing reading data", () => {
    const manga = structuredClone(entry);
    const records = parseMangaPublisherSchedules(historicalFeed);
    assert.equal(records.length,1);
    const info = projectMangaPublisherSchedule(manga,records,onDec13);
    assert.equal(info.known,true);
    assert.equal(info.dateKey,"2026-12-22");
    assert.equal(info.nextChapterAt,undefined);
    assert.equal(info.publisherSource.name,"K MANGA 英文版");
    assert.equal(info.publisherSource.url,"https://kmanga.kodansha.com/title/10027/episode/369932");
    assert.equal(info.publisherSource.checkedOn,"2026-12-13");
    assert.deepEqual(manga,entry);
    assert.equal(projectMangaPublisherSchedule({...manga,title:"已手動改名"},records,onDec13).known,true);
    for (const other of [
        {...manga,sourceId:"103256",anilistMangaId:"103256",sourceUrl:"https://anilist.co/manga/103256"},
        {...manga,sourceProvider:"wikidata",sourceId:"Q42",sourceUrl:"https://www.wikidata.org/wiki/Q42"},
        {...manga,sourceProvider:"",sourceId:""},
        {...manga,sourceUrl:"https://anilist.co/anime/103255"},
        {...manga,sourceFormat:"NOVEL"},
        {...manga,anilistMangaId:"103256"},
        {...manga,mediaType:"anime"},
        {...manga,deletedAt:"2026-12-12T00:00:00Z"},
        {...manga,category:"_deleted"},
        {...manga,status:"cancelled"},
        {...manga,status:"finished"}
    ]) {
        assert.equal(projectMangaPublisherSchedule(other,records,onDec13).known,false,JSON.stringify(other));
    }
});

test("source dates stay date-only, disappear before verification and after the stated day", () => {
    const records = parseMangaPublisherSchedules(historicalFeed);
    assert.equal(projectMangaPublisherSchedule(entry,records,new Date(2026,11,12,23)).known,false);
    const onDate = projectMangaPublisherSchedule(entry,records,onDec22);
    assert.equal(onDate.today,true);
    assert.equal(onDate.dateKey,"2026-12-22");
    assert.equal(projectMangaPublisherSchedule(entry,records,onDec23).known,false);
    const earlyExpiry = parse({...releaseExample,source:{...releaseExample.source,expiresOn:"2026-12-16"}});
    assert.equal(projectMangaPublisherSchedule(entry,earlyExpiry,new Date(2026,11,17,0)).known,false);
});

test("manual schedules have priority including expired manual dates, and keep manual data separate", () => {
    const records = parseMangaPublisherSchedules(historicalFeed);
    const manual = {...entry,nextChapterDate:"2026-12-19",reminderEnabled:true};
    const onDate = projectMangaPublisherSchedule(manual,records,onDec13);
    assert.equal(onDate.dateKey,"2026-12-19");
    assert.equal(onDate.publisherSource,undefined);
    const old = projectMangaPublisherSchedule(manual,records,onDec22);
    assert.equal(old.state,"expired");
    assert.equal(old.publisherSource,undefined);
    assert.equal(manual.reminderEnabled,true);
    assert.equal(manual.nextChapterDate,"2026-12-19");
});

test("scope or date disagreements suppress publisher projection while identical records are safe", () => {
    const newerSame = {...releaseExample,source:{...releaseExample.source,checkedOn:"2026-12-14"}};
    const time = new Date(2026,11,14,12);
    assert.equal(projectMangaPublisherSchedule(entry,parse(releaseExample,newerSame),time).publisherSource.checkedOn,"2026-12-14");
    for (const conflicting of [
        {...releaseExample,nextChapterDate:"2026-12-24"},
        {...releaseExample,source:{...releaseExample.source,market:"US"}}
    ]) {
        const info = projectMangaPublisherSchedule(entry,parse(releaseExample,conflicting),time);
        assert.equal(info.known,false);
        assert.match(info.label,/衝突/u);
        assert.equal(info.publisherSource,undefined);
    }
    assert.equal(projectMangaPublisherSchedule(entry,parse(),time).known,false);
});

test("precise provider times respect the explicit source offset near midnight", () => {
    const {nextChapterDate,...withSource} = releaseExample;
    const records = parse({...withSource,nextChapterAt:"2026-12-22T23:55:00-08:00"});
    const before = projectMangaPublisherSchedule(entry,records,new Date("2026-12-23T07:54:00Z"));
    assert.equal(before.known,true);
    assert.equal(before.nextChapterAt,"2026-12-23T07:55:00.000Z");
    assert.equal(projectMangaPublisherSchedule(entry,records,new Date("2026-12-23T07:56:00Z")).known,false);
    assert.equal(parse({...withSource,nextChapterAt:"2026-12-22T23:55:00"}),null);
    assert.equal(parse({...withSource,nextChapterAt:"2026-12-22T24:00:00Z"}),null);
    assert.equal(parse({...releaseExample,nextChapterAt:"2026-12-22T23:55:00Z"}),null);
    assert.equal(parse({...releaseExample,nextChapterAt:null}),null);
});

test("unknown addresses, free unlocks, and implausible evidence are outside the catalog schema", () => {
    for (const sourceChange of [
        {publisher:"unknown"},
        {kind:"free-update"},
        {publisher:"constructor"},
        {language:"ja"},
        {market:["US"]},
        {url:"https://kmanga.kodansha.com.attacker.example/title/10027/episode/369932"},
        {url:"https://bad@kmanga.kodansha.com/title/10027/episode/369932"},
        {url:"https://kmanga.kodansha.com/title/10027/episode/369932?x=1"},
        {url:"https://kmanga.kodansha.com/title/10027"},
        {checkedOn:"2026-11-10"},
        {expiresOn:"2026-12-23"},
        {expiresOn:"2026-12-12"}
    ]) {
        assert.equal(parse({...releaseExample,source:{...releaseExample.source,...sourceChange}}),null);
    }
    assert.equal(parse({...releaseExample,manga:{provider:"anilist",id:103255}}),null);
    assert.equal(parse({...releaseExample,nextChapterDate:"2026-12-32"}),null);
    assert.equal(parseMangaPublisherSchedules({schemaVersion:2,records:[]}),null);
    assert.equal(parseMangaPublisherSchedules({schemaVersion:1,records:Array(501).fill(releaseExample)}),null);
});
