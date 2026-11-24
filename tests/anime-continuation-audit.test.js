"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const appSourcePath = require("./release-path.cjs");
const core = require(appSourcePath("v11-core.js"));
const previous = require("../releases/series-storage-integration-4/v11-core.js");

const edge = (relationType,id,extra = {}) => ({relationType,node:{id,type:"ANIME",...extra}});
const row = (id,title,fields = {}) => ({
    id:`work-${id}`, anilistId:id, title, category:"backlog",
    seriesKey:`local-series:"work-${id}"`, seriesKeySource:"local-record",
    watched:0, notes:"保留", rating:8, watchHistory:[1,2], ...fields
});
const keys = (api, rows) => api.projectAnimeSeries(rows).map(api.getAnimeSeriesKey);

test("provider-labelled legacy rows group across metadata labels despite sparse typed edges", () => {
    const rows = [
        row(93111,"晴天故事",{source:"AniList",groupTitle:"晴天故事",category:"review",watched:12,format:"TV",
            relations:[{relation_type:"sequel",media:{aniListId:"93112"}}]}),
        row(93112,"海邊的曲子",{dataSource:"anilist",groupTitle:"海邊的曲子",category:"waiting",format:"TV",
            relations:{edges:[edge("PREQUEL",93111,{title:{native:"タイトル"},format:"TV"})]}})
    ];
    const untouched = JSON.stringify(rows);
    assert.notEqual(...keys(previous,rows));
    const projection = core.describeAnimeSeriesProjection(rows);
    assert.equal(...projection.projected.map(core.getAnimeSeriesKey));
    assert.deepEqual(projection.relationAudit.components[0].memberIds,["work-93111","work-93112"]);
    assert.deepEqual(projection.relationAudit.edges.filter(item => item.sourceIndex !== null).map(item =>
        [item.sourceId,item.targetId,item.type,item.accepted]),
    [["93111","93112","SEQUEL",true],["93112","93111","PREQUEL",true]]);
    assert.ok(projection.relationAudit.identities.every(item => item.reason === "provider-labelled-legacy-identity"));
    assert.ok(projection.projected.every(item => !core.getConfirmedAnimeAniListId(item)));
    assert.deepEqual(projection.projected.map(item => item.category),rows.map(item => item.category));
    assert.equal(JSON.stringify(rows),untouched);
});

test("reciprocal relations corroborate undated explicit IDs, union raw and stored metadata, and never attach a weak one-way foreign anchor", () => {
    const rows = [
        row(93211,"不同譯名 A",{source:"anilist",sourceId:93211,
            seriesMetadata:{id:"93211",source:"anilist",relations:{edges:[edge("SEQUEL",93212)]}}}),
        row(93212,"翻譯顯示 B",{relations:[edge("PREQUEL",93211),edge("SEQUEL",93213)]}),
        row(93213,"另一套名稱",{relations:{edges:[edge("PREQUEL",93212),edge("SEQUEL",93214)]}}),
        row(93214,"無名續集",{source:"anilist",relations:[edge("PREQUEL",93213)]}),
        row(93215,"獨立動畫",{source:"anilist",sourceId:93215,relations:[edge("SEQUEL",93213)]}),
        row(93216,"錯誤媒體",{source:"anilist",sourceId:93216,relations:[edge("SEQUEL",93214,{type:"MANGA",format:"MANGA"})]})
    ];
    const original = structuredClone(rows);
    const report = core.describeAnimeSeriesProjection(rows);
    const series = report.projected.map(core.getAnimeSeriesKey);
    assert.equal(new Set(series.slice(0,4)).size,1);
    assert.equal(new Set([series[0],...series.slice(4)]).size,3);
    assert.deepEqual(report.relationAudit.components[0].mediaIds,["93211","93212","93213","93214"]);
    assert.equal(report.relationAudit.identities[1].reason,"reciprocal-provider-evidence");
    assert.ok(report.relationAudit.edges.some(entry => entry.sourceId === "93211" && entry.accepted
        && entry.evidence === "provider-snapshot"));
    assert.ok(report.relationAudit.edges.some(entry => entry.sourceId === "93215" && !entry.accepted
        && entry.reason === "reciprocal-evidence-required"));
    assert.ok(report.relationAudit.edges.some(entry => entry.sourceId === "93216" && !entry.accepted
        && entry.reason === "non-anime-relation-target"));
    assert.deepEqual(rows,original);
});

test("two raw numeric reciprocal claims without anime type or provider provenance remain unverified", () => {
    const rows = [
        row(93511,"雨聲",{relations:[{relationType:"SEQUEL",node:{id:93512}}]}),
        row(93512,"越過樹林",{relations:[{relationType:"PREQUEL",node:{id:93511}}]})
    ];
    const report = core.describeAnimeSeriesProjection(rows);
    assert.notEqual(...report.projected.map(core.getAnimeSeriesKey));
    assert.ok(report.relationAudit.identities.every(entry => !entry.accepted));
    assert.ok(report.relationAudit.edges.filter(entry => entry.sourceIndex !== null).every(entry => !entry.accepted));
    assert.deepEqual(core.getAnimeSeriesSuggestions(rows,rows[0].id).map(item => item.id),[rows[1].id]);
});

test("uncertain identity links are suggestions only, unrelated names are not a bridge, and conflicting IDs stay rejected", () => {
    const rows = [
        row(93311,"雨聲故事",{source:"anilist",sourceId:93311,
            relations:[edge("SEQUEL",93312,{title:{native:"正規標題"}}),edge("SEQUEL",93313),edge("ADAPTATION",93314)]}),
        row(93312,"另一種譯名"),
        row(93313,"其他來源",{source:"mal",sourceId:93313}),
        row(93314,"改編但無關",{source:"anilist",sourceId:93314})
    ];
    const report = core.describeAnimeSeriesProjection(rows);
    assert.equal(new Set(report.projected.map(core.getAnimeSeriesKey)).size,4);
    assert.deepEqual(core.getAnimeSeriesSuggestions(rows,rows[0].id).map(item => item.id),[rows[1].id]);
    assert.ok(report.relationAudit.edges.some(entry => entry.targetId === "93312" && !entry.accepted
        && entry.reason === "unverified-target-identity"));
    assert.ok(report.relationAudit.edges.some(entry => entry.targetId === "93313" && !entry.accepted
        && entry.reason === "blocked-target-identity"));
    assert.equal(report.relationAudit.identities[2].reason,"conflicting-provider-identity");
});

test("a user separation leaves trustworthy provider evidence available without silently relinking the works", () => {
    const rows = [
        row(93411,"播出",{source:"anilist",relations:[edge("SEQUEL",93412)]}),
        row(93412,"待播",{source:"anilist",category:"waiting",seriesMembership:{mode:"separate"},
            relations:[edge("PREQUEL",93411)]})
    ];
    const report = core.describeAnimeSeriesProjection(rows);
    assert.deepEqual(report.relationAudit.components[0].memberIds,["work-93411","work-93412"]);
    assert.notEqual(...report.projected.map(core.getAnimeSeriesKey));
    assert.deepEqual(report.projected[1].seriesMembership,{mode:"separate"});
});
