"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("../../../tests/release-path.cjs")("v11-core.js"));
const { legacyRestorePoints } = require("../src/imports.js");

const timestamp = "2026-11-01T14:30:00Z";
const normalizedTimestamp = "2026-11-01T14:30:00.000Z";
const encode = (backup, exportedAt) => JSON.stringify({ ...backup, exportedAt });
const active = {
    id: "synthetic", title: "合成作品", category: "watching", watched: 4, rating: 8, note: "保留筆記"
};
const deleted = { id: "deleted", title: "已刪除作品", category: "_deleted", deletedAt: timestamp };
const history = [{ id: "event", animeId: active.id, delta: 1, at: timestamp }];
const backup = { schemaVersion: 11, [V.STORAGE_KEY]: [active, deleted], watchHistory: history };
const point = {
    id: "archive-q1", reason: "從網頁匯出的還原點", createdAt: timestamp,
    animeCount: 2, data: JSON.stringify(backup)
};

test("the native importer accepts portable and older restore points without losing the nested collection", () => {
    const legacy = {
        id: 12, reason: "舊版本還原點", createdAt: Date.parse(timestamp), animeCount: 1,
        data: [{ title: "舊備份中沒有 ID" }]
    };
    const source = [point, legacy];
    const copy = structuredClone(source);
    const imported = legacyRestorePoints(V, source, encode);
    const first = JSON.parse(imported[0].data);
    assert.equal(imported[0].archiveId, point.id);
    assert.equal(imported[0].createdAt, normalizedTimestamp);
    assert.deepEqual(first[V.STORAGE_KEY], [active, deleted]);
    assert.deepEqual(first.watchHistory, history);
    assert.equal(JSON.parse(imported[1].data)[V.STORAGE_KEY][0].id, "restored:12:0");
    assert.deepEqual(legacyRestorePoints(V, [legacy], encode), [imported[1]]);
    assert.deepEqual(source, copy);
});

test("invalid archives are rejected before any point can be written", () => {
    const invalid = [
        [point, { ...point }],
        [point, { ...point, id: "other", animeCount: 1 }],
        [point, { ...point, id: "other", data: "{" }],
        [point, active]
    ];
    for (const value of invalid) assert.throws(() => legacyRestorePoints(V, value, encode), /還原點/u);
    assert.equal(legacyRestorePoints(V, [active], encode), null);
    assert.equal(legacyRestorePoints(V, backup, encode), null);
});
