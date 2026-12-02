"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const {analyze} = require("../tools/integration-preview/raw-continuation-audit.js");
const edge = (relationType,id,type = "ANIME") => ({relationType,node:{id,type,format:type === "ANIME" ? "TV" : "MANGA"}});
const row = (id,relations,extra = {}) => ({
    id:`local-${id}`, anilistId:id, title:`Example ${id}`,
    anilistTitles:{romaji:`Provider ${id}`}, category:"backlog", format:"TV",
    identitySource:"legacy-work-sourceId", seriesKey:`local-series:${id}`, relations, ...extra
});
const record = (id,edges) => ({id,type:"ANIME",format:"TV",title:{romaji:`Provider ${id}`},relations:{edges}});
const evidence = (edges1,edges2) => ({source:"https://graphql.anilist.co",entries:[record(101,edges1),record(102,edges2)]});

test("nonempty legacy series keys never hide reciprocal candidates rejected by the projection", () => {
    const rows = [row(101,[edge("SEQUEL",102)]),row(102,[edge("PREQUEL",101)])];
    const beforeKeys = rows.map(work => work.seriesKey);
    const pending = analyze(rows,{beforeKeys,afterKeys:beforeKeys});
    assert.equal(pending.totals.beforeSplitCandidates,1);
    assert.equal(pending.components[0].after.status,"pending-verification");
    const verified = analyze(rows,{beforeKeys,afterKeys:["shared","shared"],
        providerEvidence:evidence([edge("SEQUEL",102)],[edge("PREQUEL",101)])});
    assert.equal(verified.components[0].before.status,"confirmed-split");
    assert.equal(verified.components[0].after.status,"grouped");
    assert.equal(verified.components[0].pairs[0].publicReciprocal,true);
});

test("public-only one-way evidence cannot ratify an inferred reciprocal link", () => {
    const rows = [row(101,[edge("SEQUEL",102)]),row(102,[edge("PREQUEL",101)])];
    const result = analyze(rows,{beforeKeys:rows.map(work=>work.seriesKey),
        providerEvidence:evidence([edge("SEQUEL",102)],[])});
    assert.equal(result.components[0].before.status,"pending-verification");
});

test("the independent scan verifies reciprocal legacy titles and detects an unchanged split without outside proof", () => {
    const typed = (relationType,id) => ({relationType,node:{...edge(relationType,id).node,
        title:{romaji:`Provider ${id}`}}});
    const rows = [row(101,[typed("SEQUEL",102)]),row(102,[typed("PREQUEL",101)])];
    const beforeKeys = rows.map(work => work.seriesKey);
    const split = analyze(rows,{beforeKeys,afterKeys:beforeKeys});
    assert.equal(split.components[0].after.status,"confirmed-split");
    assert.equal(split.components[0].pairs[0].storedCorroboration,true);
    assert.equal(split.members[0].identity.reason,"cross-matched-stored-provider-titles");
    const wrongId = {...rows[1],sourceId:110};
    const ambiguous = analyze([rows[0],wrongId],{beforeKeys,afterKeys:beforeKeys});
    assert.equal(ambiguous.components[0].after.status,"reasonable-split");
    assert.equal(ambiguous.components[0].pairs[0].reason,"conflicting-provider-id");
});

test("manual separation stays reasonable and deleted or non-continuation records do not create candidates", () => {
    const rows = [
        row(101,[edge("SEQUEL",102),edge("ADAPTATION",103),edge("SEQUEL",104)],{seriesMembership:{mode:"separate"}}),
        row(102,[edge("PREQUEL",101)]),row(103,[edge("ADAPTATION",101)]),
        row(104,[edge("PREQUEL",101)],{category:"_deleted",deletedAt:"2026-01-01"})
    ];
    const result = analyze(rows,{beforeKeys:rows.map(work=>work.seriesKey),
        providerEvidence:evidence([edge("SEQUEL",102)],[edge("PREQUEL",101)])});
    assert.equal(result.components.length,1);
    assert.equal(result.components[0].before.status,"reasonable-split");
    assert.deepEqual(result.components[0].mediaIds,["101","102"]);
    assert.equal(result.components[0].pairs[0].reason,"manual-series-override");
});
