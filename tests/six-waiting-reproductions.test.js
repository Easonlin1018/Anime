"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const livePath = require("./release-path.cjs");
const { backup, deleted, pairs, rowsKey, standaloneWaiting } = require("./browser/fixtures/six-waiting-reproductions.cjs");

const oldPath = file => path.resolve(__dirname, "../releases/series-storage-integration-1", file);
const categories = ["waiting","completed","watching","backlog","review"];

function render(sourcePath, rows, query = "") {
    const core = require(sourcePath("v11-core.js"));
    const html = readFileSync(sourcePath("index.html"),"utf8");
    const scope = html.slice(html.indexOf("function normalizeAnimeSearchText("),html.indexOf("function exportData()"));
    const sections = Object.fromEntries(categories.map(category => ["list-" + category,{innerHTML:""}]));
    vm.runInNewContext(scope + "\nrenderList();",{
        animeList:rows, animeListSort:"name", animeListQuery:query, AnimeTrackerV11:core,
        document:{ querySelectorAll:() => [], getElementById:id => sections[id] || null },
        toTraditionalAnimeTitle:core.toTraditionalChinese,
        getSeriesGroupTitle:row => row.groupTitle || row.seriesGroupTitle || row.title,
        escapeHtml:value => String(value).replaceAll("&","&amp;").replaceAll('"',"&quot;"),
        renderAiringCalendar:() => {},
        buildAnimeItem:row => `<div class="anime-item" data-card-id="${row.id}"><div class="anime-meta"></div></div>`
    });
    return { core, sections:Object.fromEntries(categories.map(category => [category,sections["list-" + category].innerHTML])) };
}

const ids = html => [...html.matchAll(/data-card-id="([^"]+)"/gu)].map(match => match[1]);

test("all six link-only records reproduce in the historical v1 actual renderer, with a normal standalone waiting card", () => {
    const rows = structuredClone(backup[rowsKey]);
    const { core, sections } = render(oldPath, rows);
    const projected = new Map(core.projectAnimeSeries(rows).map(row => [row.id,row]));
    assert.deepEqual(ids(sections.waiting), [standaloneWaiting.id]);
    assert.equal([...sections.waiting.matchAll(/在「[^」]+」系列查看 1 部/gu)].length, pairs.length);
    for (const { prior,row } of pairs) {
        assert.equal(row.category, "waiting");
        assert.equal(row.watched, 0);
        assert.equal(projected.get(row.id).category, "waiting");
        assert.equal(core.getAnimeSeriesKey(projected.get(row.id)), core.getAnimeSeriesKey(projected.get(prior.id)));
        assert.ok(ids(sections[prior.category]).includes(row.id), String(row.anilistId));
    }
    assert.deepEqual(rows, backup[rowsKey]);
});

test("the modern renderer keeps all six waiting cards and only adds series links supported by provider evidence", () => {
    const rows = structuredClone(backup[rowsKey]);
    const { core, sections } = render(livePath, rows);
    const expected = [standaloneWaiting.id,...pairs.map(({row}) => row.id)].sort();
    assert.deepEqual(ids(sections.waiting).sort(), expected);
    assert.doesNotMatch(sections.waiting,/<details\b/u);
    assert.equal([...sections.waiting.matchAll(/data-v11-series-link="anime"/gu)].length,
        pairs.filter(pair => pair.linkedByProviderEvidence).length);
    const projected = new Map(core.projectAnimeSeries(rows).map(row => [row.id,row]));
    for (const { prior,row,linkedByProviderEvidence } of pairs) {
        assert.deepEqual(ids(sections[prior.category]).filter(id => id === prior.id || id === row.id), [prior.id]);
        assert.equal(projected.get(row.id).category, "waiting");
        const linked = core.getAnimeSeriesKey(projected.get(row.id)) === core.getAnimeSeriesKey(projected.get(prior.id));
        assert.equal(linked,linkedByProviderEvidence);
        const searched = render(livePath, rows, row.title);
        assert.deepEqual(ids(searched.sections.waiting), [row.id]);
    }
    assert.ok(!Object.values(sections).flatMap(ids).includes(deleted.id));
    assert.deepEqual(rows, backup[rowsKey]);
});
