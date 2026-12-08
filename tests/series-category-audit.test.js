"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const releasePath = require("./release-path.cjs");
const core = require(releasePath("v11-core.js"));
const { audit, compare } = require("../tools/integration-preview/category-audit-model.js");

function row(id, anilistId, category, extra = {}) {
    return { id, anilistId, source:"anilist", sourceId:anilistId, title:id, category, totalEpisodes:12,
        watched:0, categorySource:"manual", notes:"synthetic private notes", rating:8, ...extra };
}

const link = (id, format = "TV") => ({ relationType:"SEQUEL",node:{ id,type:"ANIME",format } });
const card = (id,category,extra = {}) => ({ id,category,visible:true,complete:true,operable:true,...extra });
const inspect = (records,cards,expandedCards) => audit(records,cards,{core,expandedCards});
const issueTypes = report => report.issues.map(item => `${item.id}:${item.type}`).sort();

test("audits every raw category and uses verified cross-category series independently of input order", () => {
    const records = [
        row("completed later",910001,"completed",{ relations:[link(910002,"OVA")],watched:12,startDate:{year:2024} }),
        row("waiting before later",910002,"waiting",{ format:"OVA",watched:4, startDate:{year:2023} }),
        row("review",910003,"review",{ watched:12,reviewWatched:5 }),
        row("airing",910004,"watching"),
        row("backlog",910005,"backlog"),
        row("in progress",910006,"backlog",{ watched:3 }),
        row("another waiting",910007,"waiting"),
        row("unrelated first",910008,"completed",{ title:"同名動畫",watched:12 }),
        row("unrelated second",910009,"waiting",{ title:"同名動畫" }),
        row("discarded",910010,"_deleted"),
        row("removed review",910011,"review",{ deletedAt:"2026-01-01" })
    ];
    const original = structuredClone(records);
    records.forEach(Object.freeze);
    const cards = [
        card("completed later","completed"),card("waiting before later","waiting"),card("review","review"),
        card("airing","watching"),card("backlog","backlog"),card("in progress","currently-watching"),
        card("another waiting","waiting"),card("unrelated first","completed"),card("unrelated second","waiting")
    ];
    for (const source of [records, [...records].reverse()]) {
        const report = inspect(source,cards);
        assert.deepEqual(report.totals,{ active:9,deleted:2,expected:9,actual:9,visible:9,expandedVisible:9,errors:0,affected:0 });
        assert.deepEqual(report.counts.map(({ expected,actual }) => [expected,actual]),
            [[1,1],[1,1],[3,3],[1,1],[2,2],[1,1]]);
        assert.equal(report.crossCategorySeries.length,1);
        assert.deepEqual(report.crossCategorySeries[0].members.map(work => work.anilistId).sort(),["910001","910002"]);
        assert.doesNotMatch(JSON.stringify(report),/synthetic private notes/u);
    }
    assert.deepEqual(records,original);
});

test("separates wrong placements, repeated and absent cards, and items still unavailable after expansion", () => {
    const rows = [
        row("moves",920001,"waiting"),row("duplicate",920002,"review"),
        row("omitted",920003,"watching"),row("collapsed",920004,"waiting"),
        row("collapsed neighboring",920005,"completed"),row("tombstone",920006,"_deleted"),
        row("only-link",920007,"backlog"),row("hidden outside a group",920008,"review"),
        row("broken control",920009,"watching")
    ];
    const observed = [
        card("moves","completed",{ visible:false,hiddenBy:"closed-series" }),
        card("duplicate","review"),card("duplicate","review"),
        card("collapsed","waiting",{ visible:false,hiddenBy:"closed-series" }),
        card("collapsed neighboring","completed",{ visible:false,hiddenBy:"closed-series" }),
        card("tombstone","review"),
        card("only-link","backlog",{ complete:false }),
        card("stray","review"),card("hidden outside a group","review",{ visible:false }),
        card("broken control","watching",{operable:false})
    ];
    const expanded = observed.map(item => {
        if (item.id === "collapsed") return {...item,hiddenBy:"not-visible"};
        if (item.hiddenBy === "closed-series") return {...item,visible:true,hiddenBy:undefined};
        return item;
    });
    const report = inspect(rows,observed,expanded);
    assert.deepEqual(issueTypes(report),[
        "broken control:inoperable-card","collapsed:hidden","duplicate:duplicate","hidden outside a group:hidden","moves:misplaced","omitted:missing",
        "only-link:incomplete-card","stray:unexpected-card","tombstone:deleted-card"
    ]);
    assert.deepEqual(report.issues.find(issue => issue.id === "moves").actualCategories,["completed"]);
    assert.deepEqual(report.issues.find(issue => issue.id === "moves").hiddenBy,[]);
    assert.deepEqual(report.hiddenCards.map(entry => entry.anilistId),["920004","920008"]);
    assert.deepEqual(report.normalCollapsed.map(entry => entry.anilistId),["920005"]);
    assert.deepEqual(report.counts.find(entry => entry.category === "waiting"),{
        category:"waiting",expected:2,actual:1,visible:0,expandedVisible:0
    });
    assert.deepEqual(report.counts.find(entry => entry.category === "backlog"),{
        category:"backlog",expected:1,actual:0,visible:0,expandedVisible:0
    });
    assert.equal(report.totals.affected,9);
});

test("only records already in the right category and usable after opening count as normal collapses and cross-category groups", () => {
    const records = [row("previous",950001,"completed",{relations:[link(950002)]}),row("next",950002,"waiting")];
    const expanded = [card("previous","completed",{seriesKey:"actual-series"}),card("next","waiting",{seriesKey:"actual-series"})];
    const folded = [{...expanded[0],visible:false,operable:false,hiddenBy:"closed-series"},expanded[1]];
    const result = inspect(records,folded,expanded);
    assert.deepEqual(result.issues,[]);
    assert.deepEqual(result.normalCollapsed.map(card => card.id),["previous"]);
    assert.equal(result.normalGroups.length,1);
    assert.equal(result.normalCrossCategorySeries.length,1);
    assert.equal(result.totals.visible,1);
    assert.equal(result.totals.expandedVisible,2);
    assert.equal(inspect(records,folded).normalCollapsed.length,0);
    const missing = inspect(records,folded,expanded.slice(1));
    assert.deepEqual(issueTypes(missing),["previous:missing"]);
    assert.deepEqual(missing.normalCollapsed,[]);
    assert.equal(missing.normalCrossCategorySeries.length,0);
});

test("waiting cards must be complete, unique, visible and usable in their original category before opening groups", () => {
    const records = [row("previous",960001,"completed",{relations:[link(960002)]}),row("next",960002,"waiting")];
    const previous = card("previous","completed",{seriesKey:"actual-series"});
    const next = card("next","waiting",{seriesKey:"actual-series"});
    const expanded = [previous,next];
    const folded = {...next,visible:false,operable:false,hiddenBy:"closed-series"};
    for (const [original,reason,categories] of [
        [[folded],"closed-series",["waiting"]],
        [[],"no-card-before-expansion",[]],
        [[next,next],"duplicate-before-expansion",["waiting","waiting"]],
        [[{...next,category:"completed"}],"misplaced-before-expansion",["completed"]],
        [[{...next,complete:false}],"incomplete-before-expansion",["waiting"]],
        [[{...next,operable:false}],"inoperable-before-expansion",["waiting"]]
    ]) {
        const report = inspect(records,[previous,...original],expanded);
        assert.deepEqual(issueTypes(report),["next:waiting-not-direct"]);
        assert.deepEqual(report.issues[0].hiddenBy,[reason]);
        assert.deepEqual(report.issues[0].actualCategories,categories);
        assert.equal(report.issues[0].actualCount,original.length);
        assert.equal(report.normalCollapsed.length,0);
        assert.equal(report.normalCrossCategorySeries.length,0);
    }
    assert.deepEqual(issueTypes(inspect(records,[previous],[previous])),["next:missing"]);
    assert.deepEqual(issueTypes(inspect(records,[previous,folded],[previous,folded])),["next:hidden"]);
    assert.deepEqual(issueTypes(inspect(records,[previous,folded])),[]);
});

test("reports ambiguous local IDs and invalid classifications instead of certifying an incomplete source", () => {
    const rows = [
        row("same local",930001,"waiting"),row("same local",930002,"completed"),
        row(null,930003,"review"),row("old state",930004,"unknown-status")
    ];
    const report = inspect(rows,[card("same local","waiting"),card("old state","backlog")]);
    assert.deepEqual(issueTypes(report),[
        ":missing-source-id","old state:invalid-category","same local:duplicate-source-id","same local:duplicate-source-id"
    ]);
    assert.deepEqual(report.issues.filter(issue => issue.id === "same local").map(issue => issue.anilistId),["930001","930002"]);
    assert.equal(report.totals.expected,3);
    assert.equal(report.totals.active,4);
});

test("preserves full issue details and count changes when comparing prior and updated renders", () => {
    const rows = [row("future",940001,"waiting"),row("completed",940002,"completed"),row("review",940003,"review")];
    const before = inspect(rows,[card("future","completed"),card("completed","completed")]);
    const after = inspect(rows,[card("future","waiting"),card("completed","completed"),card("completed","completed")]);
    const difference = compare(before,after);
    assert.deepEqual(difference.resolved.map(issue => [issue.id,issue.type,issue.anilistId]),[
        ["future","misplaced","940001"]
    ]);
    assert.deepEqual(difference.persisting.map(issue => [issue.id,issue.type]),[["review","missing"]]);
    assert.deepEqual(difference.introduced.map(issue => [issue.id,issue.type]),[["completed","duplicate"]]);
    const future = difference.counts.find(entry => entry.category === "waiting");
    assert.equal(future.before.actual,0);
    assert.equal(future.after.actual,1);
});
