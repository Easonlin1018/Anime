"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { PGlite } = require(process.env.ANIME_PGLITE_PACKAGE || "@electric-sql/pglite");
const LibrarySync = require("../releases/series-storage-integration-46/library-sync.js");

const user1 = "00000000-0000-4000-8000-000000000011";
const user2 = "00000000-0000-4000-8000-000000000012";
const changeA = "00000000-0000-4000-8001-100000000001";
const changeB = "00000000-0000-4000-8001-100000000002";
const changeC = "00000000-0000-4000-8001-100000000003";
const book = { key: "test-series", title: "Sample Series", region: "TW", edition: "Regular" };
const empty = {
    schema: "anime-tracker-books/1",
    copies: [],
    bookmarks: [],
    ranges: [],
    deleted: { copies: [], bookmarks: [], ranges: [] }
};
const library = {
    ...empty,
    copies: [{ ...book, id: "copy-1", volume: 1, format: "paper", cents: 32000, purchasedOn: "2025-01-03", isbn: "", platform: "", url: "" }],
    bookmarks: [{ ...book, id: "bookmark-1", volume: 1, position: "page", location: "38", note: "A reading note", platform: "", url: "" }],
    ranges: [{ ...book, id: "range-1", volume: null, through: 7 }],
    deleted: { copies: ["old-copy"], bookmarks: ["old-bookmark"], ranges: ["old-range"] }
};
const updated = {
    ...library,
    copies: [...library.copies, { ...library.copies[0], id: "copy-2", volume: 2, cents: null, purchasedOn: "" }]
};
const originalTracker = { anime_list_v8_8: [{ id: "anime-1" }], works: [] };
const updatedTracker = { anime_list_v8_8: [{ id: "anime-2" }], works: [{ id: "manga-1", type: "manga" }] };

function migration(filename) {
    return fs.readFileSync(path.join(__dirname, "..", filename), "utf8");
}

test("isolated library data, revision checks, and compatibility with the existing tracker RPC", async t => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`
        CREATE ROLE anon;
        CREATE ROLE authenticated;
        CREATE SCHEMA auth;
        CREATE TABLE auth.users(id uuid PRIMARY KEY);
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE SQL STABLE AS
        $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        GRANT USAGE ON SCHEMA auth TO authenticated,anon;
    `);
    await db.query("INSERT INTO auth.users VALUES ($1),($2)", [user1, user2]);
    await db.exec(migration("supabase-schema.sql"));
    await db.query("INSERT INTO public.anime_tracker_payloads(user_id,payload) VALUES ($1,$2)", [user1, originalTracker]);
    await db.exec(migration("supabase-sync-revisions.sql"));
    const libraryMigration = migration("supabase-library-sync.sql");
    await db.exec(libraryMigration);
    const trial = await db.exec(migration("qa/supabase-library-smoke.sql"));
    assert.deepEqual(trial.at(-1).rows,[{library_sql_smoke:"passed",anonymous_read_denied:true,
        anonymous_write_denied:true,rls_enabled:true}]);
    assert.equal((await db.query("select id from auth.users")).rows.length,2);
    assert.deepEqual((await db.query("select * from public.anime_tracker_library")).rows,[]);

    const subject = user => db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    const readLibrary = async () => (await db.query("SELECT * FROM public.anime_tracker_library")).rows;
    const readTracker = async () => (await db.query(
        "SELECT user_id,payload,revision FROM public.anime_tracker_payloads"
    )).rows;
    const saveLibrary = async (revision, payload, mutation, user = user1) => (await db.query(
        "SELECT public.anime_tracker_library_compare_and_save($1,$2,$3::jsonb,$4) AS response",
        [user, revision, payload === undefined ? null : JSON.stringify(payload), mutation]
    )).rows[0].response;

    await db.exec("SET ROLE anon");
    await subject(user1);
    await assert.rejects(readLibrary, { code: "42501" });
    await assert.rejects(() => saveLibrary(0, empty, changeA), { code: "42501" });

    await db.exec("RESET ROLE; SET ROLE authenticated");
    await subject("");
    assert.deepEqual(await readLibrary(), []);
    await assert.rejects(() => saveLibrary(0, empty, changeA), { code: "42501" });
    await subject(user1);
    await assert.rejects(() => saveLibrary(0, empty, changeA, user2), { code: "42501" });
    for (const query of [
        "INSERT INTO public.anime_tracker_library(user_id,payload) VALUES (auth.uid(),'{}')",
        "UPDATE public.anime_tracker_library SET payload = '{}'",
        "DELETE FROM public.anime_tracker_library"
    ]) {
        await assert.rejects(() => db.query(query), { code: "42501" });
    }
    assert.deepEqual(await readTracker(), [{ user_id: user1, payload: originalTracker, revision: 1 }]);

    for (const malformed of [
        undefined, null, [], {},
        { ...empty, schema: "anime-tracker-books/2" },
        { ...empty, copies: {} },
        { ...empty, bookmarks: undefined },
        { ...empty, ranges: null },
        { ...empty, deleted: [] },
        { ...empty, deleted: { ...empty.deleted, copies: undefined } },
        { ...empty, deleted: { ...empty.deleted, ranges: "range-1" } },
        { ...empty, deleted: { ...empty.deleted, copies: [{ id: "copy-1" }] } },
        { ...empty, deleted: { ...empty.deleted, copies: ["\t"] } },
        { ...empty, deleted: { ...empty.deleted, bookmarks: ["x".repeat(161)] } },
        { ...empty, deleted: { ...empty.deleted, watches: [] } },
        { ...empty, catalog: [] },
        { ...empty, friends: [] },
        { ...empty, works: [] },
        { ...empty, copies: [true] },
        { ...empty, copies: [{ id: "only-id" }] },
        { ...empty, copies: [...library.copies,...library.copies] },
        { ...empty, copies: [{ ...library.copies[0], purchasedOn: "" }] },
        { ...empty, copies: [{ ...library.copies[0], purchasedOn: "2026-02-30" }] },
        { ...empty, bookmarks: [{ ...library.bookmarks[0], location: "fifty" }] },
        { ...empty, copies: [{ ...library.copies[0], cents: -1 }] },
        { ...empty, deleted: { ...empty.deleted, bookmarks: ["a","a"] } },
        { ...library, deleted: { ...library.deleted, bookmarks: ["bookmark-1"] } },
        { ...empty, copies: [{ ...library.copies[0], id: 123 }] },
        { ...empty, copies: [{ ...library.copies[0], id: "x".repeat(161) }] },
        { ...empty, copies: [{ ...library.copies[0], sourceCache: {} }] },
        { ...empty, bookmarks: [{ ...library.bookmarks[0], note: { hidden: true } }] },
        { ...empty, ranges: [{ ...library.ranges[0], purchasedOn: "2025-01-03" }] },
        { ...empty, bookmarks: [{ ...library.bookmarks[0], note: "字".repeat(4 * 1024 * 1024) }] }
    ]) {
        await assert.rejects(() => saveLibrary(0, malformed, changeA), { code: "22023" });
    }
    await assert.rejects(() => saveLibrary(null, library, changeA), { code: "22023" });
    await assert.rejects(() => saveLibrary(-1, library, changeA), { code: "22023" });
    await assert.rejects(() => saveLibrary(0, library, null), { code: "22023" });
    assert.deepEqual(await readLibrary(), []);
    assert.deepEqual(await saveLibrary(3, library, changeA), { status: "conflict", revision: 0 });
    assert.deepEqual(await saveLibrary(0, library, changeA), { status: "saved", revision: 1 });
    const initialized = await readLibrary();
    await assert.rejects(() => saveLibrary(1,empty,changeB), { code: "22023" });
    await assert.rejects(() => saveLibrary(1,{...library,deleted:empty.deleted},changeB), { code: "22023" });

    for (const [section, patch] of [
        ["copies", { purchasedOn: "2026-02-30" }],
        ["copies", { cents: null, purchasedOn: "1900-02-29" }],
        ["copies", { cents: null, purchasedOn: "0000-01-01" }],
        ["copies", { cents: null, purchasedOn: "2026-13-01" }],
        ["copies", { cents: 10000000001 }],
        ["copies", { cents: 0.1 }],
        ["copies", { isbn: "9786264453593" }],
        ["copies", { isbn: "9790000000001" }],
        ["copies", { isbn: "4-07-461876-1" }],
        ["copies", { id: "📚".repeat(81) }],
        ["copies", { key: "k".repeat(1051) }],
        ["copies", { title: "📚".repeat(126) }],
        ["copies", { title: "Trailing space\u00a0" }],
        ["copies", { edition: "e".repeat(101) }],
        ["copies", { volume: 10000 }],
        ["copies", { volume: 0.5 }],
        ["copies", { region: "US" }],
        ["copies", { format: "unknown" }],
        ["copies", { platform: "平".repeat(101) }],
        ["copies", { url: "http://example.test/" }],
        ["copies", { url: "https://user:secret@example.test/" }],
        ["copies", { url: "https://example.test:443/" }],
        ["copies", { url: "https://example.test:8888/" }],
        ["copies", { url: "https://example.test/../books" }],
        ["copies", { url: "https://EXAMPLE.test/" }],
        ["copies", { url: "https://example.test" }],
        ["copies", { url: "https://localhost./" + "x".repeat(2032) }],
        ["bookmarks", { location: "fifty" }],
        ["bookmarks", { location: "0" }],
        ["bookmarks", { location: "9007199254740992" }],
        ["bookmarks", { location: "１２" }],
        ["bookmarks", { position: "chapter", location: "x".repeat(81) }],
        ["bookmarks", { position: "chapter", location: "\u3000" }],
        ["bookmarks", { note: "📚".repeat(301) }],
        ["bookmarks", { url: "https://./a/{b}" }],
        ["ranges", { through: null }],
        ["ranges", { through: 0 }],
        ["ranges", { through: 10000 }],
    ]) {
        const invalid = { ...library, [section]: [{ ...library[section][0], ...patch }] };
        assert.throws(() => LibrarySync.validate(invalid), JSON.stringify([section, ...Object.keys(patch)]));
        await assert.rejects(
            () => saveLibrary(1, invalid, changeB),
            { code: "22023" },
            JSON.stringify([section, ...Object.keys(patch)])
        );
        assert.deepEqual(await readLibrary(), initialized);
    }
    await assert.rejects(() => saveLibrary(1, {
        ...library, deleted: { ...library.deleted, copies: ["old-copy", "\uFEFFtail"] }
    }, changeB), { code: "22023" });

    const limit = 8 * 1024 * 1024;
    const compactOverhead = Buffer.byteLength(JSON.stringify(empty));
    const fullIds = Math.floor((limit - compactOverhead - 4) / 163);
    const leftover = limit - compactOverhead - (163 * fullIds - 1);
    const ids = Array.from({ length: fullIds }, (_, index) => String(index).padStart(160, "0"));
    ids.push("x".repeat(leftover - 3));
    const atLimit = { ...empty, deleted: { ...empty.deleted, copies: ids } };
    assert.equal(Buffer.byteLength(JSON.stringify(atLimit)), limit);
    assert.doesNotThrow(() => LibrarySync.validate(atLimit));
    assert.deepEqual(await saveLibrary(99, atLimit, changeB), { status: "conflict", revision: 1 });
    ids[ids.length - 1] += "x";
    assert.throws(() => LibrarySync.validate(atLimit), /8 MiB/);
    await assert.rejects(() => saveLibrary(99, atLimit, changeB), { code: "22023" });

    assert.equal(initialized[0].user_id, user1);
    assert.equal(initialized[0].last_mutation_id, changeA);
    assert.deepEqual(initialized[0].payload, library);
    assert.deepEqual(await saveLibrary(0, library, changeA), { status: "saved", revision: 1 });
    assert.deepEqual(await saveLibrary(0, updated, changeB), { status: "conflict", revision: 1 });
    assert.deepEqual(await saveLibrary(1, updated, changeA), { status: "conflict", revision: 1 });
    assert.deepEqual(await readLibrary(), initialized);
    assert.deepEqual(await saveLibrary(1, updated, changeB), { status: "saved", revision: 2 });
    assert.deepEqual(await saveLibrary(1, library, changeC), { status: "conflict", revision: 2 });
    assert.deepEqual(await saveLibrary(1, updated, changeB), { status: "saved", revision: 2 });
    const ownLibrary = await readLibrary();
    assert.deepEqual(ownLibrary[0].payload, updated);

    // The published tracker RPC remains independent, including its revision sequence.
    const legacySave = await db.query("SELECT public.anime_tracker_compare_and_save($1,$2,$3,$4) AS response", [
        user1, 1, updatedTracker, changeB
    ]);
    assert.deepEqual(legacySave.rows[0].response, { status: "saved", revision: 2 });
    assert.deepEqual(await readTracker(), [{ user_id: user1, payload: updatedTracker, revision: 2 }]);
    assert.deepEqual(await readLibrary(), ownLibrary);
    await assert.rejects(() => db.query(
        "UPDATE public.anime_tracker_payloads SET payload = $1", [originalTracker]
    ), { code: "42501" });

    await subject(user2);
    assert.deepEqual(await readLibrary(), []);
    await assert.rejects(() => saveLibrary(2, empty, changeC, user1), { code: "42501" });
    assert.deepEqual(await saveLibrary(0, empty, changeC, user2), { status: "saved", revision: 1 });
    const firstWriteBySecond = await readLibrary();
    assert.deepEqual(firstWriteBySecond[0].payload, empty);
    const boundaries = LibrarySync.project({
        copies: [
            { ...library.copies[0], cents: 10000000000, purchasedOn: "2000-02-29", volume: 9999, isbn: "4-07-461876-1",
                url: "https://例子.tw/卷 1?作者=張#筆記", key: "k".repeat(1050), title: "📚".repeat(125) },
            { ...library.copies[0], id: "legacy-book", cents: undefined, purchasedOn: "0001-01-01", platform: "平".repeat(100) },
            { ...library.copies[0], id: "modern-book", cents: 0, purchasedOn: "9999-12-31", url: "https://[::ffff:c000:201]/" }
        ],
        bookmarks: [
            { ...library.bookmarks[0], id: "📚".repeat(80), location: "00009007199254740991", note: "📚".repeat(300) },
            { ...library.bookmarks[0], id: "chapter", position: "chapter", location: "章".repeat(80),
                url: "https://example.test/" + "x".repeat(2027) }
        ],
        ranges: [{ ...library.ranges[0], through: 9999, edition: "e".repeat(100) }]
    });
    assert.deepEqual(await saveLibrary(1, boundaries, changeA, user2), { status: "saved", revision: 2 });
    const secondLibrary = await readLibrary();
    assert.equal(secondLibrary.length, 1);
    assert.equal(secondLibrary[0].user_id, user2);
    assert.deepEqual(LibrarySync.validate(secondLibrary[0].payload), boundaries);
    await subject(user1);
    assert.deepEqual(await readLibrary(), ownLibrary);

    await db.exec("RESET ROLE");
    await db.exec(libraryMigration);
    await db.exec("SET ROLE authenticated");
    assert.deepEqual(await readLibrary(), ownLibrary);
    assert.deepEqual(await readTracker(), [{ user_id: user1, payload: updatedTracker, revision: 2 }]);
    await subject(user2);
    assert.deepEqual(await readLibrary(), secondLibrary);
    await db.exec("RESET ROLE");
    await db.query("DELETE FROM auth.users WHERE id = $1", [user2]);
    await db.exec("SET ROLE authenticated");
    assert.deepEqual(await readLibrary(), []);
    await subject(user1);
    assert.deepEqual(await readLibrary(), ownLibrary);
});
