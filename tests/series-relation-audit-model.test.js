"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { analyze } = require("../tools/integration-preview/series-relation-audit-model.js");

const rows = [
    { id:"tv-1", anilistId:1, title:"First", category:"backlog", seriesKey:"local:first" },
    { id:"tv-2", anilistId:2, title:"Second", category:"waiting", seriesKey:"local:second" },
    { id:"separate", anilistId:3, title:"Manual", category:"completed", seriesMembership:{mode:"separate"} },
    { id:"conflict", title:"Unverified", category:"backlog" },
    { id:"deleted", anilistId:5, deletedAt:"2026-01-01" }
];
const graph = {
    identities:[
        {index:0,accepted:true,mediaId:"1"},
        {index:1,accepted:true,mediaId:"2"},
        {index:2,accepted:true,mediaId:"3"},
        {index:3,accepted:false,mediaId:"4",reason:"conflicting-identity"}
    ],
    edges:[
        {sourceIndex:0,targetIndex:1,accepted:true},
        {sourceIndex:3,targetIndex:4,accepted:false,reason:"target-deleted"}
    ],
    components:[{key:"verified",memberIndexes:[0,1,2]}]
};
const card = (index, seriesKey, extra = {}) => ({
    id:rows[index].id, category:rows[index].category, complete:true, seriesKey, ...extra
});
const before = [card(0,"old-a"),card(1,"old-b"),card(2,null),card(3,null)];
const after = [card(0,"verified"),card(1,"verified"),card(2,null),card(3,null)];

test("trusted cross-category groups are measured by actual DOM wrappers, independently of projected traces", () => {
    const original = structuredClone(rows);
    const result = analyze(rows,graph,{before,after,live:after});
    assert.equal(result.originallySplit.length,1);
    assert.equal(result.recovered.length,1);
    assert.equal(result.stillSplit.length,0);
    assert.equal(result.recovered[0].measures.live.evidence[1].cards[0].category,"waiting");
    const blankDom = [after[0],card(1,null,{ projectedSeriesKey:"verified" }),...after.slice(2)];
    const split = analyze(rows,graph,{before,after,live:blankDom});
    assert.equal(split.simulatedRecovered.length,1);
    assert.equal(split.recovered.length,0);
    assert.equal(split.stillSplit.length,1);
    assert.equal(split.stillSplit[0].measures.live.issues[0].reason,"no-dom-series-key");
    assert.deepEqual(rows,original);
});

test("manual separation remains visible in the report, without hiding a split between automatic members", () => {
    const result = analyze(rows,graph,{before,after,live:before});
    assert.equal(result.manual[0].manual[0].id,"separate");
    assert.equal(result.stillSplit[0].automaticCount,2);
    assert.equal(result.stillSplit[0].measures.live.issues[0].reason,"split-dom-series-keys");
    assert.equal(analyze(rows,graph,{before,after,live:after}).stillSplit.length,0);
});

test("rejected links and identity conflicts stay in the reason list without reviving a deleted record", () => {
    const result = analyze(rows,graph,{before,after,live:after});
    assert.deepEqual(result.ungrouped.map(work => [work.id,work.reasons]),[
        ["conflict",["target-deleted","conflicting-identity"]]
    ]);
});

test("missing, incomplete and duplicated cards block grouping verification without implying a split", () => {
    for (const live of [after.slice(1),[card(0,"verified",{complete:false}),...after.slice(1)],[...after,after[0]]]) {
        const result = analyze(rows,graph,{before,after,live});
        assert.equal(result.recovered.length,0);
        assert.equal(result.stillSplit.length,0);
        assert.equal(result.unverified.length,1);
        assert.equal(result.components[0].measures.live.grouped,null);
    }
    const absent = analyze(rows,graph,{before:undefined,after,live:null});
    assert.equal(absent.beforeMeasured,false);
    assert.equal(absent.liveMeasured,false);
    assert.equal(absent.components[0].measures.live.grouped,null);
});

test("actual DOM collisions contradict independently projected series without relying on AniList guesses", () => {
    const correct = [...after.slice(0,3),card(3,"own")];
    const mixed = [...after.slice(0,3),card(3,"verified")];
    const preferences = {projectedKeys:["verified","verified","own-separate","own"]};
    assert.equal(analyze(rows,graph,{before,after,live:correct},preferences).incorrectMerges.length,0);
    const collision = analyze(rows,graph,{before,after,live:mixed},preferences);
    assert.equal(collision.stillSplit.length,0);
    assert.deepEqual(collision.incorrectMerges.map(group => [group.key,group.reasons]),[
        ["verified",["mixed-projected-series"]]
    ]);
    const withManual = [after[0],after[1],card(2,"verified"),after[3]];
    assert.deepEqual(analyze(rows,graph,{before,after,live:withManual}).incorrectMerges[0].reasons,[
        "ignored-manual-separation"
    ]);
});

test("weak identity evidence alone does not label a DOM series an incorrect merge", () => {
    const live = [...after.slice(0,3),card(3,"verified")];
    const evidence = {projectedKeys:["verified","verified","own-separate","verified"]};
    assert.equal(analyze(rows,graph,{before,after,live},evidence).incorrectMerges.length,0);
    const conflict = {...graph,identities:graph.identities.map((identity,index) => index === 3
        ? {...identity,reason:"conflicting-provider-identity"} : identity)};
    assert.deepEqual(analyze(rows,conflict,{before,after,live},evidence).incorrectMerges[0].reasons,[
        "grouped-conflicting-identity"
    ]);
});

test("an established projected series can be split even without a trusted provider chain", () => {
    const legacyRows = [
        {...rows[0],seriesMembership:{mode:"link",anchor:rows[1].id}},
        rows[1]
    ];
    const options = {projectedKeys:["legacy-group","legacy-group"]};
    const graphWithoutRelations = {components:[],identities:[],edges:[]};
    const split = analyze(legacyRows,graphWithoutRelations,{before,after,live:before.slice(0,2)},options);
    assert.equal(split.stillSplit.length,1);
    assert.equal(split.projectedSplits[0].basis,"app-projection");
    assert.deepEqual(split.projectedSplits[0].members.map(work => work.id),["tv-1","tv-2"]);
    const missing = analyze(legacyRows,graphWithoutRelations,{before,after,live:[after[0]]},options);
    assert.equal(missing.stillSplit.length,0);
    const overlap = analyze(rows,graph,{before,after,live:before},options);
    assert.equal(overlap.stillSplit.length,1);
    assert.equal(overlap.projectedSplits.length,0);
});
