"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const dateModule = import("../scripts/event-dates.mjs");
const recordsModule = import("../scripts/event-records.mjs");
const updaterModule = import("../scripts/update-events.mjs");

test("activity dates distinguish the exhibition from preorder and registration windows", async () => {
    const { extractEventDates } = await dateModule;
    const title = "週末動畫展10/29中午預售 12/25華山開展規劃限定特典";
    assert.equal(extractEventDates(title, "2026-10-29T01:30:00Z").startDate, "2026-12-25");
    const fromAnnouncement = extractEventDates(
        "展覽日期｜2026/12/25（五）10:00 ~ 2027.04.06，預售期間 2026.10.29～2026.12.24",
        "2026-11-10"
    );
    assert.deepEqual([fromAnnouncement.startDate, fromAnnouncement.endDate], ["2026-12-25", "2027-04-06"]);
    const concert = extractEventDates("預售票 12 月 10 日至 12 月 25 日，音樂會 2027 年 2 月 6 日在台北演出", "2026-12-01");
    assert.deepEqual([concert.startDate, concert.endDate], ["2027-02-06", null]);
    const ticketOnly = extractEventDates("簽名會：12/20 至 12/24 開放報名。", "2026-12-08");
    assert.deepEqual([ticketOnly.startDate, ticketOnly.endDate, ticketOnly.dateConfidence], [null, null, "unknown"]);
});

test("activity dates honor Taiwan midnight, consecutive dates and the new year", async () => {
    const { extractEventDates } = await dateModule;
    for (const [text, published, start, end] of [
        ["即日起至 12/23", "2026-11-05T18:00:00Z", "2026-11-06", "2026-12-23"],
        ["2026年12月30日至1月5日台北展出", "2026-12-20", "2026-12-30", "2027-01-05"],
        ["12 月 26、27 日一連兩天登場", "2026-12-01", "2026-12-26", "2026-12-27"],
        ["1/9、1/10 登上大巨蛋", "2026-12-14", "2027-01-09", "2027-01-10"],
        ["展覽將持續至 8 月 20 日為止", "2026-08-06", null, "2026-08-20"],
        ["展覽 2026-02-30 至 2026-03-01", "2026-02-01", null, null],
        ["今天起展出", null, null, null]
    ]) {
        const actual = extractEventDates(text, published);
        assert.deepEqual([actual.startDate, actual.endDate], [start, end], text);
    }
});

test("keep different physical occurrences and preserve the existing event ID when matching a syndicated report", async () => {
    const { mergeEventRecords } = await recordsModule;
    const first = {
        id:"gnn-1", title:"《新合成作品》動畫特展", url:"https://gnn.gamer.com.tw/detail.php?sn=1",
        type:"展覽", locations:["台北"], venue:"台北場館甲", eventStartDate:"2027-01-15",
        publishedAt:"2026-12-01", workTitles:["新合成作品"]
    };
    const second = { ...first, id:"gnn-2", url:"https://gnn.gamer.com.tw/detail.php?sn=2", eventStartDate:"2027-03-15" };
    const third = { ...first, id:"gnn-3", url:"https://gnn.gamer.com.tw/detail.php?sn=3", venue:"台北場館乙" };
    const mirror = { ...first, id:"other-site", url:"https://news.example.org/event/42", eventEndDate:"2027-02-02", publishedAt:"2026-12-08" };
    const { events, added } = mergeEventRecords([first, second], [third, mirror]);
    assert.equal(added, 1);
    assert.deepEqual(events.map(row => row.id), ["gnn-1","gnn-2","gnn-3"]);
    assert.equal(events[0].eventEndDate, "2027-02-02");
    const tracked = { ...second, id:"tracking-copy", url:second.url + "&utm_source=news#article" };
    assert.deepEqual(mergeEventRecords([second], [tracked]).events.map(row => row.id), ["gnn-2"]);
    const separateArticle = { ...first, id:"gnn-4", url:"https://gnn.gamer.com.tw/detail.php?sn=4" };
    assert.deepEqual(mergeEventRecords([first], [separateArticle]).events.map(row => row.id), ["gnn-1","gnn-4"]);
    for (const [existing, found] of [[[first], [mirror,separateArticle]], [[mirror], [first,separateArticle]]]) {
        const merged = mergeEventRecords(existing, found);
        assert.equal(merged.events.length, 2);
        assert.equal(merged.events[0].alternateSourceUrls.length, 1);
        assert.equal(merged.events[1].id, "gnn-4");
    }
    const revived = mergeEventRecords([], [mirror], [{ ...first, eventStatus:"expired", archivedAt:"2026-12-08" }]);
    assert.deepEqual(revived.events.map(row => row.id), ["gnn-1"]);
    assert.equal(revived.events[0].archivedAt, undefined);
    assert.equal(revived.added, 0);
});

test("a Taiwan audience does not turn a foreign venue into a Taiwan activity", async () => {
    const { eventLocationEvidence } = await updaterModule;
    assert.deepEqual(eventLocationEvidence("特展東京站開幕，台灣粉絲可赴日參觀"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台灣粉絲期待星海主題展", "這次實體場唯一地點為日本東京新宿，台灣沒有開設場次。"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台北的粉絲期待星海主題展", "這次實體場唯一地點為日本東京新宿，台灣沒有開設場次。"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台北京站限定快閃店"), { locations:["台北"], foreignOnly:false, hasTaiwan:true });
    assert.deepEqual(eventLocationEvidence("日本動畫台灣站特展"), { locations:[], foreignOnly:false, hasTaiwan:true });
    assert.deepEqual(eventLocationEvidence("日本動畫台北粉絲期待", "巡迴此前在日本東京舉辦，本次在台北華山展出。"), { locations:["台北"], foreignOnly:false, hasTaiwan:true });
});

test("revive a corrected archived activity under its original ID with the real event day", async () => {
    const { mergeEventRecords } = await recordsModule;
    const { reconcileEventCatalog } = await updaterModule;
    const { dateFromKey } = await dateModule;
    const archived = { id:"original", title:"星海旅程演唱會", type:"舞台／演出",
        eventStartDate:"2026-12-10", eventEndDate:"2026-12-25", eventStatus:"expired",
        archivedAt:"2026-12-26", url:"https://venue.example/concert" };
    const corrected = { ...archived, id:"another-source-id", eventStartDate:"2027-02-06", eventEndDate:null,
        eventStatus:"upcoming", archivedAt:undefined, lastSeenAt:"2027-01-10T06:00:00Z" };
    const today = dateFromKey("2027-01-10");
    const scheduled = reconcileEventCatalog({ events:[], archive:[archived] }, [corrected], today, new Date("2027-01-10T06:00:00Z"));
    assert.deepEqual(scheduled.events.map(row => [row.id,row.eventStartDate,row.eventEndDate,row.eventStatus]), [["original","2027-02-06",null,"upcoming"]]);
    assert.deepEqual(scheduled.archive, []);
    assert.deepEqual(scheduled.newEvents, []);
    const immediate = mergeEventRecords([], [corrected], [archived]);
    assert.equal(immediate.events[0].id, "original");
    assert.equal(immediate.events[0].eventStartDate, "2027-02-06");
    assert.equal(immediate.added, 0);
    assert.deepEqual(immediate.resolvedIds, ["original"]);
});

test("reconcile carried rows on the Taiwan calendar and retain IDs, history and the previous snapshot on feed failure", async () => {
    const { reconcileEventCatalog, readExistingData, eventFailureSnapshot } = await updaterModule;
    const { dateFromKey } = await dateModule;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "anime-events-test-"));
    const file = path.join(dir, "events.json");
    try {
        const old = {
            meta:{ lastSuccessfulUpdateAt:"2026-12-07T10:00:00Z" },
            events:[
                { id:"carried", title:"合成展覽", type:"展覽", publishedAt:"2026-11-20", eventStartDate:"2026-12-01", eventEndDate:"2026-12-21", eventStatus:"upcoming" },
                { id:"expired", title:"一日簽名會", type:"簽名會", publishedAt:"2026-11-24", eventStartDate:"2026-11-28", eventEndDate:"2026-11-28" },
                { id:"ticket", title:"活動展覽10/29中午預售 12/25華山開展", type:"展覽", publishedAt:"2026-10-29", eventStartDate:"2026-10-29", dateSource:"10/29" }
            ],
            archive:[{ id:"already-archived", eventEndDate:"2026-10-12", eventStatus:"expired" }]
        };
        await fs.writeFile(file, JSON.stringify(old));
        const loaded = await readExistingData(file);
        const now = new Date("2026-12-09T08:00:00Z");
        const failed = eventFailureSnapshot(loaded, now, [{ source:"fixture", error:"unavailable" }]);
        assert.deepEqual(failed.archive, old.archive);
        assert.deepEqual(failed.events, old.events);
        assert.equal(failed.meta.lastSuccessfulUpdateAt, old.meta.lastSuccessfulUpdateAt);
        const result = reconcileEventCatalog(loaded, [], dateFromKey("2026-12-09"), now);
        assert.deepEqual(result.events.map(row => [row.id,row.eventStatus,row.eventStartDate]), [
            ["carried","ongoing","2026-12-01"], ["ticket","upcoming","2026-12-25"]
        ]);
        assert.deepEqual(result.archive.map(row => row.id), ["expired","already-archived"]);
        assert.equal(result.newEvents.length, 0);
    } finally {
        await fs.unlink(file);
        await fs.rmdir(dir);
    }
});
