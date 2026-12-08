
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const activeReleasePath = require("./release-path.cjs");

const historicalRoot = path.join(__dirname, "../releases/series-storage-integration-7");
const current = openRelease(activeReleasePath);
const historical = openRelease(file => path.join(historicalRoot, file));
const withoutHistoricalLabels = openRelease(file => path.join(historicalRoot, file), true);

function between(source, start, end) {
    const first = source.indexOf(start), last = source.indexOf(end, first);
    assert.ok(first >= 0 && last > first, "Missing production section " + start);
    return source.slice(first, last);
}

function openRelease(releasePath, removeHistoricalMapping = false) {
    let core = require(releasePath("v11-core.js"));
    if (removeHistoricalMapping) {
        const source = fs.readFileSync(releasePath("v11-core.js"), "utf8");
        const table = between(source, "const TW_ANIME_SERIES_LABELS = {", "\n    };");
        const sandbox = vm.createContext({ module:{ exports:{} }, console });
        vm.runInContext(source.replace(table, "const TW_ANIME_SERIES_LABELS = {"), sandbox);
        core = sandbox.module.exports;
    }
    const html = fs.readFileSync(releasePath("index.html"), "utf8");
    const production = [
        between(html, "const MEDIA_FIELDS", "async function requestAniList"),
        between(html, "function stripDisplayYear", "async function searchWikipedia"),
        between(html, "function normalizeAnimeAliasList", "function deriveAliasVariants"),
        between(html, "function getAniListMediaId", "function getDirectSequelNodes"),
        between(html, "function normalizeStreamingLinks", "function directRelationMediaIds")
    ].join("\n");
    const sandbox = vm.createContext({ AnimeTrackerV11:core, window:{ AnimeTrackerV11:core }, animeList:[], console });
    vm.runInContext(production, sandbox, { filename:releasePath("index.html") });
    return { core, build:media => structuredClone(sandbox.buildAnimeRecordFromMedia(media)) };
}

const mediaFor = (ids, descriptions) => descriptions.map(([title, format, year], index) => ({
    id:ids[index], type:"ANIME", format, title:{ english:title, romaji:title }, synonyms:[],
    episodes:format === "MOVIE" ? 1 : 12, startDate:{ year, month:6, day:15 },
    status:"FINISHED", relations:{ edges:[] }
}));
const groupCount = (core, rows) => new Set(core.projectAnimeSeries(rows).map(core.getAnimeSeriesKey)).size;
const built = (release, ids, descriptions) => mediaFor(ids, descriptions).map(release.build);

const cases = [
    {
        ids:[101291,104157],
        name:"historical TV and film",
        titles:[["Rascal Does Not Dream of Bunny Girl Senpai","TV",2018],
            ["Rascal Does Not Dream of a Dreaming Girl","MOVIE",2019]]
    },
    {
        ids:[132405,154768],
        name:"historical two seasons with distinct synthetic provider titles",
        titles:[["Synthetic Harbor Ledger","TV",2021],["Synthetic Observatory Journal","TV",2025]]
    }
];

for (const { ids, name, titles } of cases) {
    test("production A/B/C and legacy recovery ignore biased display labels: " + name, () => {
        const alternate = ids.map(id => id + 9_000_000);
        const old = built(historical, ids, titles);
        const originalFields = structuredClone(old);
        const oldProjection = historical.core.describeAnimeSeriesProjection(old);
        assert.equal(groupCount(historical.core, old), 1);
        assert.ok(oldProjection.projected.every(row => row.seriesKeySource === "legacy-group"));
        assert.equal(oldProjection.relationAudit.edges.filter(edge => edge.accepted).length, 0);
        assert.equal(oldProjection.relationAudit.components.length, 0);
        assert.equal(groupCount(withoutHistoricalLabels.core, built(withoutHistoricalLabels, ids, titles)), 2);
        assert.equal(groupCount(historical.core, built(historical, alternate, titles)), 2);
        assert.equal(groupCount(current.core, built(current, ids, titles)), 2);
        assert.equal(groupCount(current.core, built(current, alternate, titles)), 2);

        const watchHistory = [{ id:"qa-series-history", animeId:old[0].id, delta:1, at:"2026-12-07T00:00:00Z" }];
        const backup = historical.core.createBackup({ animeList:old, watchHistory }, { preserveStoredRecords:true });
        const baseline = { animeList:[], works:[], watchHistory:[] };
        for (const mode of ["merge","replace"]) {
            const imported = current.core.importBackup(baseline, backup, mode);
            assert.equal(groupCount(current.core, imported.animeList), 2);
            assert.deepEqual(imported.watchHistory, watchHistory);
            for (const field of ["id","title","groupTitle","category","notes","rating","watched"]) {
                assert.deepEqual(imported.animeList.map(row => row[field]), old.map(row => current.core.migrateAnime(row)[field]));
            }
        }
        assert.equal(groupCount(current.core, current.core.migrateList(old)), 2);
        const fixed = current.core.describeAnimeSeriesProjection(old);
        assert.ok(fixed.projected.every(row => row.seriesKeySource !== "legacy-group"));
        assert.equal(fixed.reviewByIndex.size, 2);
        for (const reason of fixed.reviewByIndex.values()) assert.match([...reason].join(" "), /缺少獨立的 AniList/);
        assert.deepEqual(old, originalFields);
    });
}

test("a generated legacy label cannot corroborate a one-way relation between incomplete AniList claims", () => {
    const { ids, titles } = cases[0];
    const candidates = (mappedIds, release) => built(release, mappedIds, titles).map((source, index, records) => {
        const row = { ...source, id:`row-${index}`, relations:index ? [] : [{ relationType:"SEQUEL",
            node:{ id:records[1].anilistId,type:"ANIME",format:"MOVIE" } }] };
        delete row.source;
        delete row.sourceId;
        delete row.seriesMetadata;
        return row;
    });
    const mapped = candidates(ids, historical);
    const controls = [candidates(ids,withoutHistoricalLabels),
        candidates(ids.map(id => id + 9_000_000),historical)];
    assert.equal(groupCount(historical.core,mapped),1);
    assert.deepEqual(controls.map(rows => groupCount(historical.core,rows)),[2,2]);
    for (const rows of [mapped,...controls]) {
        assert.equal(groupCount(current.core,rows),2);
        const { relationAudit } = current.core.describeAnimeSeriesProjection(rows);
        assert.equal(relationAudit.edges.length,1);
        assert.equal(relationAudit.edges[0].accepted,false);
    }
});

test("a generated display title cannot validate a verified work's one-way link to an incomplete claim", () => {
    const { ids, titles } = cases[0];
    for (const mappedIds of [ids,ids.map(id => id + 9_000_000)]) {
        const [anchor, followup] = built(historical,mappedIds,titles);
        const incomplete = { ...followup, title:"Generated local display name", canonicalTitle:"Generated local display name",
            source:undefined,sourceId:undefined,seriesMetadata:undefined,aliases:["Generated local display name"] };
        const link = (english, details = {}) => ({ ...anchor, relations:[{ relationType:"SEQUEL",
            node:{ id:mappedIds[1],type:"ANIME",format:"MOVIE",title:{ english }, ...details } }] });
        const original = incomplete.anilistTitles.english;
        assert.equal(groupCount(current.core,[link(incomplete.title),incomplete]),2);
        assert.equal(groupCount(current.core,[link(undefined),incomplete]),2);
        assert.equal(groupCount(current.core,[link(original,{ type:"MANGA" }),incomplete]),2);
        assert.equal(groupCount(current.core,[link(original,{ format:"TV" }),incomplete]),2);
        assert.equal(groupCount(current.core,[link(original,{ startDate:{ year:2070 } }),incomplete]),2);
        assert.equal(groupCount(current.core,[link(original),{ ...incomplete, anilistId:undefined }]),2);
        assert.equal(groupCount(current.core,[link(original),incomplete]),1);
    }
});

test("a one-way continuation cannot replace missing provider titles with old display labels on import or migration", () => {
    const { ids, titles } = cases[0];
    const fixedRelationTitle = built(historical,ids,titles)[1].title;
    const settings = [ [historical,ids], [withoutHistoricalLabels,ids],
        [historical,ids.map(id => id + 9_000_000)] ];
    for (const [release,mappedIds] of settings) {
        const [anchor,target] = built(release,mappedIds,titles);
        delete target.source;
        delete target.anilistTitles;
        Object.assign(target,{ category:"completed", currentEpisode:1, watched:1, note:"保留原筆記", rating:8 });
        anchor.relations = [{ relationType:"SEQUEL",node:{ id:mappedIds[1],type:"ANIME",format:"MOVIE",
            title:{ english:fixedRelationTitle } } }];
        const rows = [anchor,target];
        const savedRows = structuredClone(rows);
        const watchHistory = [{ id:"retained-watch", animeId:target.id, at:"2026-12-08T00:00:00Z", delta:1 }];
        const backup = historical.core.createBackup({ animeList:rows,watchHistory },{ preserveStoredRecords:true });
        const baseline = { animeList:[], works:[], watchHistory:[] };
        const imported = ["merge","replace"].map(mode => current.core.importBackup(baseline,backup,mode));
        const migrated = current.core.migrateList(rows);
        for (const list of [rows,migrated,...imported.map(result => result.animeList)]) {
            const projection = current.core.describeAnimeSeriesProjection(list);
            assert.equal(new Set(projection.projected.map(current.core.getAnimeSeriesKey)).size,2);
            assert.deepEqual(projection.relationAudit.edges.map(edge => [edge.accepted,edge.reason]),
                [[false,"unverified-target-identity"]]);
            assert.equal(list[1].title,target.title);
            assert.equal(list[1].anilistId,mappedIds[1]);
            assert.equal(list[1].category,"completed");
            assert.equal(list[1].watched,1);
            assert.equal(list[1].notes ?? list[1].note,"保留原筆記");
            assert.equal(list[1].rating,8);
        }
        for (const result of imported) assert.deepEqual(result.watchHistory,watchHistory);
        assert.deepEqual(rows,savedRows);
    }
});

test("same-direction legacy relation claims cannot stand in for a reciprocal prequel and sequel", () => {
    for (const ids of [[132405,154768],[9132405,9154768]]) {
        const rows = ids.map((id,index) => ({ id:`record-${index}`,anilistId:id,category:"backlog",
            format:"TV",year:2021 + index,title:["Harbor Ledger","Observatory Journal"][index],
            relations:[{ relationType:"SEQUEL",node:{ id:ids[1 - index],type:"ANIME",format:"TV" } }] }));
        assert.equal(groupCount(current.core,rows),2);
        rows[1].relations[0].relationType = "PREQUEL";
        assert.equal(groupCount(current.core,rows),1);
        rows[0].relations[0].relationType = "PREQUEL";
        rows[0].relations.push({ relationType:"SIDE_STORY",node:{ id:ids[1],type:"ANIME",format:"TV" } });
        assert.equal(groupCount(current.core,rows),2);
    }
});

function continuationPayload(ids) {
    const rows = mediaFor(ids, [["Alpha Harbor", "TV", 2018], ["Brass Observatory", "MOVIE", 2021], ["Cobalt Gallery", "TV", 2025]]);
    for (const [index, row] of rows.entries()) {
        for (const [offset, relationType] of [[-1,"PREQUEL"],[1,"SEQUEL"]]) {
            const linked = rows[index + offset];
            if (linked) {
                const { id,type,format,startDate,title } = linked;
                row.relations.edges.push({ relationType, node:{ id,type,format,startDate,title } });
            }
        }
    }
    return rows.map(current.build);
}

function projectionByPosition(rows) {
    const info = current.core.describeAnimeSeriesProjection(rows);
    const keys = info.projected.map(current.core.getAnimeSeriesKey);
    return {
        membership:keys.map(key => keys.indexOf(key)),
        source:info.projected.map(row => row.seriesKeySource),
        reviews:[...info.reviewByIndex].map(([index, reasons]) => [index, [...reasons]]),
        order:[...info.projected].sort(current.core.compareAnimeSeriesRelease)
            .map(row => rows.findIndex(record => record.id === row.id)),
        accepted:info.relationAudit.edges.filter(edge => edge.accepted).length
    };
}

test("the same continuation graph stays equivalent after replacing every AniList and relation ID", () => {
    const first = continuationPayload([101291,104157,154967]);
    const second = continuationPayload([9100291,9104157,9154967]);
    const expected = projectionByPosition(first);
    assert.deepEqual(expected.membership, [0,0,0]);
    assert.ok(expected.accepted > 0);
    assert.deepEqual(projectionByPosition(second), expected);
});

test("bilingual provider-title candidates are discovered independently of legacy localized titles", () => {
    const rowsFor = ids => mediaFor(ids, [["Synthetic Harbor Ledger","TV",2021],
        ["Synthetic Harbor Ledger Season 2","TV",2025]]).map((row,index) => ({
        ...row, title:{ ...row.title, native:index ? "星曜港旅人" : "雲城旅記" }
    }));
    const ids = [132405,154768];
    const alternate = [9132405,9154768];
    const older = rowsFor(ids).map(historical.build);
    const olderAlternate = rowsFor(alternate).map(historical.build);
    const olderControl = rowsFor(ids).map(withoutHistoricalLabels.build);
    const fresh = rowsFor(ids).map(current.build);
    const freshAlternate = rowsFor(alternate).map(current.build);
    assert.equal(groupCount(historical.core, older), 1);
    assert.equal(groupCount(historical.core, olderAlternate), 2);
    const compare = rows => {
        const backup = historical.core.createBackup({ animeList:rows }, { preserveStoredRecords:true });
        const imported = current.core.importBackup({ animeList:[], works:[], watchHistory:[] },backup,"replace");
        assert.equal(groupCount(current.core, imported.animeList), 1);
        return projectionByPosition(imported.animeList);
    };
    const reference = compare(older);
    assert.deepEqual(compare(olderAlternate), reference);
    assert.deepEqual(compare(olderControl), reference);
    assert.deepEqual(compare(fresh), reference);
    assert.deepEqual(compare(freshAlternate), reference);
});

test("independent provider titles still corroborate a group with translated legacy labels", () => {
    const records = built(current, [810001,810002], [["Harbor Ledger","TV",2018],["Harbor Ledger Season 2","TV",2022]]);
    const preserved = records.map((row,index) => ({
        ...row, title:index ? "港口日誌 第二季" : "港口日誌", groupTitle:"港口日誌"
    }));
    assert.equal(groupCount(current.core, preserved), 1);
    const manualSplit = [{ ...preserved[0], seriesMembership:{ mode:"separate", updatedAt:"2026-12-07T00:00:00Z" } }, preserved[1]];
    assert.equal(groupCount(current.core, manualSplit), 2);
    const conflicting = [{ ...preserved[0], sourceId:881001 },preserved[1]];
    assert.equal(groupCount(current.core, conflicting), 2);
});

test("an old mapped AniList title cannot attach an unrelated local record without a provider ID", () => {
    const makeProvider = (release, id) => release.build(mediaFor([id], [["Synthetic Cloud Journal","TV",2021]])[0]);
    const local = { id:"qa-manual-second", title:"戀上換裝娃娃 第二季", groupTitle:"戀上換裝娃娃",
        year:2025, format:"TV", category:"completed" };
    const mapped = [makeProvider(historical, 132405), local];
    const alternative = [makeProvider(historical, 9132405), local];
    const unmapped = [makeProvider(withoutHistoricalLabels, 132405), local];
    assert.equal(groupCount(historical.core, mapped), 1);
    for (const rows of [mapped, alternative, unmapped]) {
        const before = structuredClone(rows);
        assert.equal(groupCount(current.core, rows), 2);
        const backup = historical.core.createBackup({ animeList:rows }, { preserveStoredRecords:true });
        const imported = current.core.importBackup({ animeList:[], works:[], watchHistory:[] },backup,"replace");
        assert.equal(groupCount(current.core, imported.animeList), 2);
        assert.equal(current.core.getConfirmedAnimeAniListId(imported.animeList[1]), "");
        assert.deepEqual(rows, before);
    }
    const localOriginal = { ...local, id:"qa-manual-original", title:"戀上換裝娃娃", year:2021 };
    for (const record of [mapped[0], alternative[0], unmapped[0]]) {
        const projected = current.core.projectAnimeSeries([record, localOriginal, local]);
        assert.notEqual(projected[0].seriesKey, projected[1].seriesKey);
        assert.equal(projected[1].seriesKey, projected[2].seriesKey);
    }
    const independentlyNamedLocal = { ...local, title:"Synthetic Cloud Journal Season 2" };
    assert.equal(groupCount(current.core, [mapped[0], independentlyNamedLocal]), 1);
    assert.equal(groupCount(current.core, [alternative[0], independentlyNamedLocal]), 1);
    for (const claim of [{ anilistId:"invalid" },{ aniListId:-3 }]) {
        const suspect = { ...independentlyNamedLocal, ...claim };
        const result = current.core.describeAnimeSeriesProjection([mapped[0],suspect]);
        assert.equal(new Set(result.projected.map(current.core.getAnimeSeriesKey)).size, 2);
        assert.ok(result.reviewByIndex.has(1));
    }
});
