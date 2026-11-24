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

test("missing, incomplete and duplicated cards cannot produce a pass, and an unavailable snapshot is unmeasured", () => {
    for (const live of [after.slice(1),[card(0,"verified",{complete:false}),...after.slice(1)],[...after,after[0]]]) {
        const result = analyze(rows,graph,{before,after,live});
        assert.equal(result.recovered.length,0);
        assert.equal(result.stillSplit.length,1);
    }
    const absent = analyze(rows,graph,{before:undefined,after,live:null});
    assert.equal(absent.beforeMeasured,false);
    assert.equal(absent.liveMeasured,false);
    assert.equal(absent.components[0].measures.live.grouped,null);
});
