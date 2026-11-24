"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const livePath = require("./release-path.cjs");
const { backup, rowsKey, families, unrelated, deleted, suggestion } = require("./browser/fixtures/relation-chain-cases.cjs");

const oldPath = file => path.resolve(__dirname,"../releases/series-storage-integration-4",file);
const categories = ["waiting","completed","watching","backlog","review"];
const rows = backup[rowsKey];
const projectedKeys = (core, data) => new Map(core.projectAnimeSeries(data).map(row => [row.id,core.getAnimeSeriesKey(row)]));
const distinctKeys = (family, keys) => [...new Set(family.map(row => keys.get(row.id)))];

function render(sourcePath, data, query = "") {
    const core = require(sourcePath("v11-core.js"));
    const html = readFileSync(sourcePath("index.html"),"utf8");
    const start = html.indexOf("function normalizeAnimeSearchText(");
    const end = html.indexOf("function exportData()",start);
    assert.ok(start >= 0 && end > start);
    const sections = Object.fromEntries(categories.map(category => [category,{innerHTML:""}]));
    vm.runInNewContext(html.slice(start,end) + "\nrenderList();",{
        animeList:data, animeListSort:"name", animeListQuery:query, AnimeTrackerV11:core,
        document:{ querySelectorAll:() => [], getElementById:id => sections[id.replace(/^list-/,"")] || null },
        toTraditionalAnimeTitle:core.toTraditionalChinese,
        getSeriesGroupTitle:row => row.groupTitle || row.seriesGroupTitle || row.title,
        escapeHtml:value => String(value).replaceAll("&","&amp;").replaceAll('"',"&quot;"),
        renderAiringCalendar:() => {},
        buildAnimeItem:row => `<div class="anime-item" data-card-id="${row.id}"><div class="anime-meta"></div></div>`
    });
    return Object.fromEntries(Object.entries(sections).map(([category,node]) => [category,node.innerHTML]));
}

const cardIds = html => [...html.matchAll(/data-card-id="([^"]+)"/gu)].map(match => match[1]);

test("v4 replicates both continuation omissions on invented backup rows backed by the public AniList relations", () => {
    const core = require(oldPath("v11-core.js"));
    const keys = projectedKeys(core,rows);
    assert.deepEqual(families.map(family => distinctKeys(family,keys).length),[2,6]);
    assert.equal(core.getAnimeSeriesSuggestions(rows,suggestion[1].id).length,0);
    const before = render(oldPath,rows);
    assert.doesNotMatch(before.waiting,/data-v11-series-link="anime"/u);
    for (const record of families.flat()) assert.ok(cardIds(before[record.category]).includes(record.id));
});

test("the current renderer restores both complete chains while preserving own-category cards and local user data", () => {
    const copy = structuredClone(rows);
    const core = require(livePath("v11-core.js"));
    const keys = projectedKeys(core,copy);
    const familyKeys = families.map(family => distinctKeys(family,keys));
    assert.deepEqual(familyKeys.map(keys => keys.length),[1,1]);
    assert.notEqual(familyKeys[0][0],familyKeys[1][0]);

    const current = render(livePath,copy);
    const actual = Object.entries(current).flatMap(([category,html]) => cardIds(html).map(id => [id,category]));
    assert.deepEqual(actual.sort(),rows.filter(row => row.id !== deleted.id).map(row => [row.id,row.category]).sort());
    assert.match(current.backlog,/<details class="series-group"/u);
    assert.match(current.waiting,/data-series-category="backlog"/u);
    assert.match(current.waiting,/data-series-category="completed"/u);
    assert.doesNotMatch(current.waiting,/<details\b/u);

    const airing = families[1].find(row => row.category === "waiting");
    const searched = render(livePath,copy,"完結篇");
    assert.ok(cardIds(searched.waiting).includes(airing.id));
    assert.ok(!cardIds(searched.backlog).includes(airing.id));
    assert.deepEqual(copy,rows);
});

test("weak continuation evidence suggests a candidate without merging unrelated same-title, shared manga or conflicting works", () => {
    const core = require(livePath("v11-core.js"));
    const keys = projectedKeys(core,rows);
    const familyKeys = new Set(families.flat().map(row => keys.get(row.id)));
    const controls = unrelated.map(row => keys.get(row.id));
    assert.equal(new Set(controls).size,unrelated.length);
    controls.forEach(key => assert.ok(!familyKeys.has(key)));
    assert.notEqual(keys.get(suggestion[0].id),keys.get(suggestion[1].id));
    assert.ok(core.getAnimeSeriesSuggestions(rows,suggestion[1].id).some(row => row.id === suggestion[0].id));
    assert.ok(core.getAnimeSeriesSuggestions(rows,families[1][2].id).every(row => !families[1].some(member => member.id === row.id)),
        "already grouped continuation members do not need manual confirmation");
});
