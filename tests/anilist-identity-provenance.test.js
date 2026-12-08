"use strict";

const appSourcePath = require("./release-path.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const V = require(appSourcePath("v11-core.js"));

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(appSourcePath("index.html"), "utf8");
const ui = fs.readFileSync(appSourcePath("v11-ui.js"), "utf8");
const at = "2026-10-10T00:00:00.000Z";
const record = (id, fields = {}) => ({
    id, title:"Synthetic title", category:"watching", currentEpisode:4, watched:4, totalEpisodes:12,
    year:2025, notes:"Synthetic note", poster:{ medium:"./fixtures/old.png" },
    createdAt:at, updatedAt:at, ...fields
});
const workWith = (...mediaEntries) => ({ workId:"synthetic-work", mediaEntries });
const entry = (id, fields = {}) => ({ ...record(id, fields), mediaType:"anime" });
const section = (text, start, end) => {
    const first = text.indexOf(start);
    const last = text.indexOf(end, first + 1);
    assert.ok(first >= 0 && last > first, `Missing production section ${start}`);
    return text.slice(first, last);
};

test("GraphQL AniList IDs are positive signed-Int values with no coercion", () => {
    for (const value of [0, -1, 1.2, 2147483648, Date.now(), true, [17], { id:17 }, "1e3", "+7", "17.0", ""]) {
        assert.equal(V.normalizeAniListMediaId(value), "");
    }
    assert.equal(V.normalizeAniListMediaId("00017"), "17");
    assert.equal(V.normalizeAniListMediaId(2147483647), "2147483647");
});

test("work migration never writes the local ID as a source ID or coerces malformed identity fields", () => {
    const works = V.migrateWorks([record(412), record(Date.now()), record("uuid"), record("invalid", {
        source:"anilist", sourceId:[412]
    })], [], at);
    const entries = works.flatMap(work => work.mediaEntries);
    assert.deepEqual(entries.slice(0, 3).map(item => item.sourceId), ["", "", ""]);
    assert.deepEqual(entries[3].sourceId, [412]);
    assert.ok(entries.every(item => V.getConfirmedAnimeAniListId(item) === ""));
    const previous = workWith(entry(412, { sourceId:"412" }));
    const refreshed = V.migrateWorks([record(412, { source:"anilist" })], [previous], at)[0].mediaEntries[0];
    assert.equal(refreshed.source, undefined);
    assert.equal(refreshed.sourceId, "412");
    assert.equal(V.getConfirmedAnimeAniListId(refreshed), "");
});

test("copied local IDs, old recovery labels, title guesses and wrong sources are ineligible", () => {
    const list = [
        record(412, { source:"anilist", sourceId:"412" }),
        record(413, { anilistId:413, identitySource:"legacy-work-sourceId" }),
        record("guessed", { source:"anilist", anilistId:421, identitySource:"legacy-title-year-format" }),
        record("historical-guess", { source:"anilist", anilistId:428 }),
        record("bare", { aniListId:429 }),
        record("provider-conflict", { source:"anilist", dataSource:"MAL", anilistId:430 }),
        record("number-conflict", { source:"anilist", sourceId:"431", anilistId:430 })
    ];
    assert.ok(list.every(item => V.getConfirmedAnimeAniListId(item) === ""));
    const entries = [
        entry(412, { source:"anilist", sourceId:"412" }),
        entry(413, { sourceId:"413" }),
        entry("guessed", { source:"anilist", sourceId:"421", identitySource:"legacy-title-year-format" }),
        entry("bare", { sourceId:"429" }),
        entry("provider-conflict", { source:"anilist", anilistId:430 }),
        entry("number-conflict", { source:"anilist", anilistId:430 })
    ];
    const result = V.recoverLegacyAnimeIdentities(list, { works:[workWith(...entries)] }, at);
    assert.equal(result.recoveredCount, 0);
    assert.deepEqual(result.list, list);
});

test("only independently sourced AniList IDs may be recovered from a unique work", () => {
    const list = [record("accepted"), record("same-as-local-copy"), record("conflict")];
    const entries = [
        entry("accepted", { dataSource:"AniList", sourceId:"444" }),
        entry("same-as-local-copy", { sourceId:"445" }),
        entry("conflict", { source:"anilist", anilistId:446, sourceId:"447" })
    ];
    const result = V.recoverLegacyAnimeIdentities(list, { works:[workWith(...entries)] }, at);
    assert.equal(result.recoveredCount, 1);
    assert.equal(result.list[0].identitySource, "verified-work-anilist");
    assert.equal(V.getConfirmedAnimeAniListId(result.list[0]), "444");
    assert.deepEqual(result.list.slice(1), list.slice(1));
    assert.equal(V.getConfirmedAnimeAniListId(record(444, { source:"anilist", sourceId:"444", anilistId:444 })), "444");
});

test("a shared work source ID cannot merge two different local anime records", () => {
    const newer = entry("provider", { source:"anilist", anilistId:412, sourceId:"412", notes:"Remote note" });
    for (const old of [entry(412, { sourceId:"412" }), entry(412, { source:"anilist", sourceId:"412", anilistId:412 })]) {
        const merged = V.mergeWorks([workWith(old)], [workWith(newer)])[0].mediaEntries;
        assert.equal(merged.length, 2);
        assert.equal(merged.find(item => item.id === 412).notes, old.notes);
        assert.equal(merged.find(item => item.id === "provider").notes, newer.notes);
    }
});

test("malformed GraphQL IDs are omitted before a mixed batch leaves the application", async () => {
    const bodies = [];
    const runtime = vm.createContext({ AnimeTrackerV11:V, fetchWithTimeout:async (url, options) => {
        bodies.push(JSON.parse(options.body));
        return { json:async () => ({ data:{ Page:{ media:[] } } }) };
    } });
    vm.runInContext(section(html, "const MEDIA_FIELDS", "function normalizeStreamingLinks")
        + "\nthis.idQuery = ID_QUERY;", runtime);
    await runtime.requestAniListMediaPage([2147483648, "17", 17, [22], 0, 2147483647, Date.now()]);
    await runtime.requestAniListMediaPage([Date.now(), [17]]);
    await runtime.requestAniList(runtime.idQuery, { id:2147483648 });
    assert.deepEqual(bodies.map(body => body.variables), [{ ids:[17, 2147483647] }]);
});

test("ambiguously claimed AniList IDs block even otherwise confirmed rows", () => {
    const getTargets = Function("AnimeTrackerV11",
        section(html, "function getMetadataSyncTargets", "function filterMetadataSyncPatch") + "\nreturn getMetadataSyncTargets;")(V);
    const targets = getTargets([
        record("confirmed-412", { source:"anilist", sourceId:412, anilistId:412 }),
        record("ambiguous", { source:"anilist", anilistId:412, sourceId:"413" }),
        record("confirmed-414", { source:"anilist", sourceId:414, anilistId:414 }),
        record("timestamp", { source:"anilist", anilistId:Date.now() }),
        record("old-copy", { anilistId:415, identitySource:"legacy-work-sourceId" }),
        record("confirmed-415", { source:"anilist", sourceId:415, anilistId:415 }),
        record("confirmed-416", { source:"anilist", sourceId:416, anilistId:416 }),
        record("tombstone-416", { source:"anilist", sourceId:416, anilistId:416, deletedAt:at, category:"_deleted" })
    ]);
    assert.deepEqual([...targets.keys()], ["confirmed-414"]);
});

test("explicit confirmation can resolve one duplicate without changing its other claimant", () => {
    const left = record("first", { source:"anilist", sourceId:412, anilistId:412 });
    const right = record("second", { source:"anilist", sourceId:412, anilistId:412 });
    const rows = [left,right];
    assert.equal(V.hasUniqueConfirmedAnimeAniListId(rows, left), false);
    const snapshot = V.animeAniListIdentitySnapshot(left);
    assert.equal(V.confirmAnimeAniListIdentity(rows, left.id, snapshot, 412, at).reason, "identity-already-claimed");
    const resolved = V.confirmAnimeAniListIdentity(rows, left.id, snapshot, 499, at);
    assert.equal(V.getConfirmedAnimeAniListId(resolved.anime), "499");
    assert.deepEqual(resolved.anime.poster, left.poster);
    assert.equal(resolved.list[1], right);
});

test("automatic reconciliation and import preserve duplicated and title-matched local records", () => {
    const rows = [
        record("first", { source:"anilist", sourceId:412, anilistId:412, notes:"First local note" }),
        record("second", { source:"anilist", sourceId:412, anilistId:412, notes:"Second local note" }),
        record("shadow", { notes:"Unconfirmed shadow note", year:2025, format:"TV" }),
        record("conflict", { source:"anilist", anilistId:412, sourceId:413, notes:"Conflicting source note" })
    ];
    const direct = V.reconcileExistingAnimeDuplicates(rows, {}, { preserveAmbiguous:true });
    const imported = V.importBackup({ animeList:[], works:[] }, {
        schemaVersion:11, [V.STORAGE_KEY]:rows, works:[]
    }, "replace");
    for (const result of [direct.list, imported.animeList]) {
        assert.deepEqual(result.map(row => [row.id, row.notes]), rows.map(row => [row.id, row.notes]));
        assert.equal(result.find(row => row.id === "shadow").anilistId, undefined);
        assert.equal(result.find(row => row.id === "conflict").sourceId, 413);
    }
});

function wireDirectApply(initial, response, failLock = false) {
    const control = () => ({
        actions:new Map(), value:"", textContent:"", disabled:false,
        addEventListener(type, fn) { this.actions.set(type, fn); }
    });
    const input = control(), apply = control(), status = control();
    const modal = { hidden:false };
    const panel = { isConnected:true, querySelector:selector => ({
        input, "[data-v11-anilist-apply]":apply, "[role='status']":status
    })[selector] };
    const form = { closest:() => modal };
    const session = { storedRecord:JSON.stringify(initial[0]), identity:V.getAnimeAniListIdentity(initial[0]),
        values:new Map([["notes","Synthetic note"]]) };
    let rows = initial, lockHeld = false;
    const queries = [], writes = [];
    const context = vm.createContext({
        V, AnimeTrackerV11:V, STORAGE_KEY:V.STORAGE_KEY, animeList:initial, ID_QUERY:"exact-query",
        detailEditSessions:new WeakMap([[form, session]]),
        localStorage:{ getItem:() => JSON.stringify(rows) },
        requestAniList:async (query, variables) => {
            queries.push([query, variables.id]);
            return typeof response === "function" ? response(variables.id) : response;
        },
        window:{ withAnimeStorageWrite:async operation => {
            if (failLock) throw new Error("Synthetic unavailable lock");
            lockHeld = true;
            try { return operation(); }
            finally { lockHeld = false; }
        } },
        commitAnimeStartupChanges(changes) {
            assert.equal(lockHeld, true);
            assert.equal(changes.length, 1);
            assert.equal(changes[0].key, V.STORAGE_KEY);
            rows = JSON.parse(changes[0].value);
            writes.push(rows);
        },
        renderList() {}, refreshV11() {}, requestAnimeAutoSync() {}
    });
    vm.runInContext(section(html, "function getAniListCover", "function buildMediaMetadataPatch")
        + section(ui, "    function wireAnimeAniListIdentity", "    function openAnimeDetail"), context);
    context.wireAnimeAniListIdentity(panel, initial[0].id, initial[0], form);
    return {
        input, apply, status, session, queries, writes, modal, panel,
        enter(value) { input.value = value; input.actions.get("input")(); },
        applyClick:() => apply.actions.get("click")(),
        getRows:() => rows, setRows:value => { rows = value; }
    };
}

const directMedia = id => ({
    id, type:"ANIME", title:{native:"Synthetic remote " + id}, format:"TV", startDate:{year:2025},
    coverImage:{large:"https://example.invalid/" + id + ".jpg"}
});

test("one direct apply links the exact entered ID and retains concurrent tracking edits", async () => {
    const first = record("local-legacy", {source:"old-provider",sourceId:"301",anilistId:999});
    const other = record("local-other");
    const recent = {...first, watched:5, currentEpisode:5, notes:"Changed meanwhile",poster:"./fixtures/current.png"};
    let run;
    run = wireDirectApply([first,other], id => {
        run.setRows([recent,other]);
        return directMedia(id);
    });
    run.enter("432");
    await run.applyClick();
    assert.deepEqual(run.queries,[["exact-query",432]]);
    assert.equal(run.writes.length,1);
    const [updated,unaffected] = run.getRows();
    assert.equal(V.getConfirmedAnimeAniListId(updated),"432");
    assert.deepEqual(updated.previousUnconfirmedIdentity,{source:"old-provider",sourceId:"301",anilistId:999});
    for (const key of ["id","title","notes","poster","category","currentEpisode","watched","totalEpisodes","year","createdAt"]) {
        assert.deepEqual(updated[key],recent[key],key);
    }
    assert.deepEqual(unaffected,other);
    assert.match(run.status.textContent,/已套用.*432/u);
});

test("numeric local IDs stay blank, and an applied link can be corrected on the same form", async () => {
    const first = record(432,{poster:"",coverImage:"",favorite:true,seriesMembership:{mode:"separate"}});
    const other = record("local-other");
    const run = wireDirectApply([first,other],directMedia);
    assert.equal(run.input.value,"");
    await run.applyClick();
    assert.deepEqual(run.queries,[]);
    run.enter("432");
    await run.applyClick();
    assert.deepEqual(V.getStoredAniListPosterUrls(run.getRows()[0]),["https://example.invalid/432.jpg"]);
    run.enter("433");
    await run.applyClick();
    assert.deepEqual(run.queries,[["exact-query",432],["exact-query",433]]);
    const [updated,unaffected] = run.getRows();
    assert.equal(V.getConfirmedAnimeAniListId(updated),"433");
    assert.deepEqual(V.getStoredAniListPosterUrls(updated),["https://example.invalid/433.jpg"]);
    for (const key of ["id","title","notes","poster","coverImage","category","watched","favorite","seriesMembership"]) {
        assert.deepEqual(updated[key],first[key],key);
    }
    assert.deepEqual(unaffected,other);
    assert.deepEqual(JSON.parse(run.session.storedRecord),updated);
    assert.equal(run.session.identity,"433");
    assert.equal(run.session.values.get("notes"),first.notes);
});

test("a confirmed same-ID apply replaces only the provider fallback cover", async () => {
    const first = record("confirmed",{source:"anilist",sourceId:432,anilistId:432,
        anilistCover:{id:"432",large:"https://example.invalid/broken.jpg"}, seriesMembership:{mode:"separate"}});
    const run = wireDirectApply([first],directMedia);
    assert.equal(run.input.value,"432");
    await run.applyClick();
    assert.deepEqual(run.getRows(),[{ ...first,
        anilistCover:{id:"432",large:"https://example.invalid/432.jpg",medium:""} }]);
});

test("a suggested legacy ID must match original provider details before an untouched apply", async () => {
    const first = record("legacy",{anilistId:432,identitySource:"legacy-work-sourceId",anilistTitles:{native:"Original work"}});
    const run = wireDirectApply([first],directMedia);
    assert.equal(run.input.value,"432");
    await run.applyClick();
    assert.equal(run.input.value,"");
    assert.deepEqual(run.getRows(),[first]);
    assert.equal(run.writes.length,0);
    run.enter("433");
    await run.applyClick();
    assert.equal(V.getConfirmedAnimeAniListId(run.getRows()[0]),"433");
});

test("an untouched suggestion rechecks updated provider details under the storage lock", async () => {
    const first = record("legacy",{anilistId:432,identitySource:"legacy-work-sourceId",anilistTitles:{native:"Synthetic remote 432"}});
    const newer = {...first,anilistTitles:{native:"Changed in another tab"}};
    let run;
    run = wireDirectApply([first], id => { run.setRows([newer]); return directMedia(id); });
    await run.applyClick();
    assert.equal(run.writes.length,0);
    assert.deepEqual(run.getRows(),[newer]);
    assert.match(run.status.textContent,/資料已變更/u);
});

test("explicit relink replaces the earlier provider's raw evidence while retaining manual series membership", async () => {
    const first = record("confirmed",{source:"anilist",sourceId:432,anilistId:432,
        anilistTitles:{native:"Earlier work"}, relations:[{relationType:"SEQUEL",node:{id:434,type:"ANIME"}}],
        seriesMembership:{mode:"separate"}});
    const newEdges = [{relationType:"ADAPTATION",node:{id:435,type:"MANGA",title:{native:"New source"}}}];
    const run = wireDirectApply([first],id => ({...directMedia(id), relations:{edges:newEdges}}));
    run.enter("433");
    await run.applyClick();
    const changed = run.getRows()[0];
    assert.equal(V.getConfirmedAnimeAniListId(changed),"433");
    assert.deepEqual(changed.anilistTitles,{native:"Synthetic remote 433"});
    assert.deepEqual(changed.relations,newEdges);
    assert.equal(changed.seriesMetadata.id,"433");
    assert.deepEqual(changed.seriesMembership,first.seriesMembership);
    assert.equal(changed.title,first.title);
});

test("manual apply cannot overwrite a later cover or replace the old link with a coverless response", async () => {
    const first = record("confirmed",{source:"anilist",sourceId:432,anilistId:432,
        anilistCover:{id:"432",large:"https://example.invalid/preserved.jpg"}});
    const newer = {...first,anilistCover:{id:"432",large:"https://example.invalid/newer.jpg"}};
    let run;
    run = wireDirectApply([first], id => { run.setRows([newer]); return directMedia(id); });
    await run.applyClick();
    assert.deepEqual(run.getRows(),[newer]);
    assert.equal(run.writes.length,0);
    const missing = wireDirectApply([first], id => ({...directMedia(id),coverImage:null}));
    missing.enter("433");
    await missing.applyClick();
    assert.deepEqual(missing.getRows(),[first]);
    assert.equal(missing.writes.length,0);
});

test("conflicting legacy claims and plain local IDs are not preselected", () => {
    const run = wireDirectApply([record(432,{anilistId:433,aniListId:434,anilistTitles:{native:"Synthetic"}})],directMedia);
    assert.equal(run.input.value,"");
    assert.deepEqual(run.queries,[]);
});

test("mismatched or malformed AniList results never apply", async () => {
    for (const response of [
        {...directMedia(433)},
        {...directMedia(432),type:"MANGA"},
        {...directMedia(432),title:{}}
    ]) {
        const run = wireDirectApply([record("legacy")],response);
        run.enter("432");
        await run.applyClick();
        assert.equal(run.writes.length,0);
        assert.match(run.status.textContent,/尚未套用/u);
    }
});

test("direct apply rejects late duplicate claims, deleted or replaced rows and failed storage", async () => {
    const first = record("legacy");
    for (const [changed, failLock] of [
        [[first,record("ambiguous",{anilistId:432})],false],
        [[{...first,deletedAt:at}],false],
        [[{...first,source:"anilist",sourceId:444}],false],
        [[first],true]
    ]) {
        let run;
        run = wireDirectApply([first], id => { run.setRows(changed); return directMedia(id); },failLock);
        run.enter("432");
        await run.applyClick();
        assert.equal(run.writes.length,0);
        assert.deepEqual(run.getRows(),changed);
        assert.match(run.status.textContent,/尚未套用/u);
    }
});

test("closing or changing the detail entry cancels a pending apply", async () => {
    const first = record("legacy");
    for (const invalidate of [
        run => { run.modal.hidden = true; },
        run => { run.panel.isConnected = false; },
        run => { run.enter("433"); run.enter("432"); }
    ]) {
        let run;
        run = wireDirectApply([first], id => { invalidate(run); return directMedia(id); });
        run.enter("432");
        await run.applyClick();
        assert.equal(run.writes.length,0);
        assert.deepEqual(run.getRows(),[first]);
    }
});
