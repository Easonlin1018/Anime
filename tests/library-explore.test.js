"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const Explore = require("../releases/series-storage-integration-44/library-explore.js");

const record = (id, kind, rest = {}) => ({ id, kind, title: "合成項目 " + id, ...rest });
const state = (...entries) => ({ entries });
const source = (provider, id) => ({ provider, id, title: "合成來源 " + id });
const response = body => ({ ok: true, json: async () => body });
const statement = value => ({ rank: "normal", mainsnak: { snaktype: "value", datavalue: { value } } });
const claimIds = (...ids) => ids.map(id => statement({ id }));
const wiki = (id, title, claims) => ({ id, labels: { "zh-tw": { value: title } }, claims });
const stamp = Date.parse("2026-12-20T02:00:00Z");

test("each exploration category keeps its own fields and existing shelf link through JSON restore", () => {
    const archive = state(
        record("a", "webtoon", { progress: "42.5", status: "active", key: "manga:9", url: "https://example.test/read" }),
        record("b", "webnovel", { progress: "本篇 20", reminderDate: "2027-01-01" }),
        record("c", "visualNovel", { route: "角色支線", status: "done", platform: "PC" }),
        record("d", "game", { progress: "序章完成", platform: "Switch" }),
        record("e", "voice", { source: source("bangumi-person", "123"), checkedAt: stamp,
            credits: [{ id: "555", title: "配音作品", role: "配音", seen: "2026-12-20" }] }),
        record("f", "studio", { status: "paused", source: source("bangumi-person", "124") }),
        record("g", "merchandise", { amount: "1280.50", currency: "TWD", status: "ordered",
            variant: "限定版", preorderDate: "2026-12-01", arrivalDate: "2027-02-01", receivedDate: "" }),
        record("h", "place", { landmark: "中央廣場", coordinate: { lat: 0, lon: 0 },
            visitedDate: "2026-12-20", status: "visited", key: "anime:20", notes: "從北門進入" })
    );
    const restored = Explore.normalize(JSON.parse(JSON.stringify(archive)));
    assert.deepEqual(restored, Explore.normalize(restored));
    for (const [index, row] of archive.entries.entries()) {
        for (const [key, value] of Object.entries(row)) assert.deepEqual(restored.entries[index][key], value);
    }
    assert.deepEqual(Explore.normalize({}), { version: 1, entries: [] });
});

test("untrusted restore rejects corrupt or ambiguous source identity, types and unsafe resources", () => {
    const wrong = [
        { version: 9 }, { entries: "bad" }, null, state(record("bad", ["webtoon"])),
        state(record("bad", "webtoon", { status: ["active"] })),
        state(record("bad", "voice", { source: source("bangumi-person", "1/subjects") })),
        state(record("bad", "place", { source: source("bangumi-subject", "1") })),
        state(record("bad", "game", { url: "https://name:password@example.test/" })),
        state(record("bad", "game", { url: "javascript:alert(1)" })),
        state(record("bad", "merchandise", { amount: "Infinity" })),
        state(record("bad", "place", { coordinate: { lat: 12, lon: 181 } })),
        state(record("bad", "webtoon", { reminderDate: "2026-02-30" })),
        state(record("bad", "game"), record("bad", "place")),
        state(record("a", "voice", { source: source("bangumi-person", "9") }),
            record("b", "voice", { source: source("bangumi-person", "9") }))
    ];
    for (const backup of wrong) assert.throws(() => Explore.normalize(backup), Error);
});

test("Wikidata uses format and origin evidence for media and real geographic coordinates", async () => {
    const entities = {
        Q100: wiki("Q100", "韓國網漫", { P31: claimIds("Q7978994"), P495: claimIds("Q884"),
            P856: [statement("https://www.webtoons.com/zh-hant/fantasy/sample/list?title_no=69")] }),
        Q101: wiki("Q101", "不同國家的網漫", { P31: claimIds("Q7978994"), P495: claimIds("Q17") }),
        Q102: wiki("Q102", "日本網路小說", { P31: claimIds("Q2552040"), P407: claimIds("Q5287"),
            P856: [statement("https://kakuyomu.jp/works/12345")] }),
        Q103: wiki("Q103", "純出版輕小說", { P31: claimIds("Q747381"), P495: claimIds("Q17") }),
        Q104: wiki("Q104", "視覺小說", { P136: claimIds("Q689445") }),
        Q105: wiki("Q105", "地標", { P625: [statement({ latitude: 25.04, longitude: 121.56, globe: "http://www.wikidata.org/entity/Q2" })] }),
        Q106: wiki("Q106", "其他星球", { P625: [statement({ latitude: 1, longitude: 2, globe: "http://www.wikidata.org/entity/Q111" })] })
    };
    const fetch = async (url, options) => {
        const endpoint = new URL(url);
        assert.equal(options.credentials, "omit");
        if (endpoint.hostname === "api.bgm.tv") return response({ data: [] });
        assert.equal(endpoint.origin, "https://www.wikidata.org");
        assert.equal(endpoint.searchParams.get("origin"), "*");
        if (endpoint.searchParams.get("action") === "wbsearchentities") {
            return response({ search: Object.keys(entities).map(id => ({ id })) });
        }
        assert.equal(endpoint.searchParams.get("action"), "wbgetentities");
        return response({ entities });
    };
    for (const [kind, expected] of [["webtoon", "Q100"], ["webnovel", "Q102"], ["visualNovel", "Q104"], ["place", "Q105"]]) {
        const { results, unavailable } = await Explore.search(kind, "測試", { fetch });
        assert.deepEqual(results.map(result => result.source.id), [expected]);
        assert.deepEqual(unavailable, []);
        if (kind === "place") assert.deepEqual(results[0].coordinate, { lat: 25.04, lon: 121.56 });
        if (kind === "webnovel") assert.equal(results[0].url, "https://kakuyomu.jp/works/12345");
    }
});

test("same-title results preserve different source identities, descriptions, and map coordinates", async () => {
    const coords = (latitude, longitude) => ({
        P625: [statement({ latitude, longitude, globe: "http://www.wikidata.org/entity/Q2" })]
    });
    const entities = {
        Q100: wiki("Q100", "同名網漫", { P31: claimIds("Q7978994"), P495: claimIds("Q884") }),
        Q101: { ...wiki("Q101", "同名地點", coords(25.04, 121.56)), descriptions: { "zh-tw": { value: "第一個行政區" } } },
        Q102: { ...wiki("Q102", "同名地點", coords(35.73, 139.92)), descriptions: { "ja": { value: "第二個行政區" } } }
    };
    const fetch = async url => {
        const endpoint = new URL(url);
        if (endpoint.hostname === "api.bgm.tv") return response({ data: [
            { id: 100, name: "同名網漫", type: 1, tags: [{ name: "韓國網漫" }] }
        ] });
        return endpoint.searchParams.get("action") === "wbsearchentities" ?
            response({ search: ["Q100", "Q101", "Q101", "Q102"].map(id => ({ id })) }) : response({ entities });
    };
    const media = (await Explore.search("webtoon", "同名網漫", { fetch })).results;
    assert.deepEqual(media.map(row => [row.source.provider, row.source.id]), [
        ["bangumi-subject", "100"], ["wikidata", "Q100"]
    ]);
    const archive = state(...media.map((row, index) => record("saved-" + index, "webtoon", {
        source: row.source, title: index === 0 ? "自訂收藏名稱" : row.source.title
    })));
    assert.deepEqual(Explore.normalize(JSON.parse(JSON.stringify(archive))).entries.map(row => row.source),
        media.map(row => row.source));

    const places = (await Explore.search("place", "同名地點", { fetch })).results;
    assert.deepEqual(places.map(row => [row.source.id, row.detail, row.coordinate]), [
        ["Q101", "第一個行政區", { lat: 25.04, lon: 121.56 }],
        ["Q102", "第二個行政區", { lat: 35.73, lon: 139.92 }]
    ]);
    assert.equal(new URL(Explore.mapUrl(places[1].coordinate)).searchParams.get("marker"), "35.73,139.92");
});

test("Bangumi distinguishes game formats and staff identities, and transport failure stays distinct", async () => {
    const fetch = async (url, options) => {
        const endpoint = new URL(url);
        if (endpoint.hostname === "www.wikidata.org") throw new Error("offline");
        assert.equal(options.method, "POST");
        assert.equal(options.referrerPolicy, "no-referrer");
        assert.equal(JSON.parse(options.body).keyword, "同名作品");
        if (endpoint.pathname.endsWith("/persons")) return response({ data: [
            { id: 1, name: "相同姓名", type: 1, career: ["seiyu"] },
            { id: 2, name: "相同姓名", type: 1, career: ["writer"] },
            { id: 3, name: "公司", type: 2, career: ["producer"] }
        ] });
        return response({ data: [
            { id: 5, name: "視覺小說", type: 4, tags: [{ name: "Galgame" }] },
            { id: 6, name: "遊戲", type: 4, platform: "PC" },
            { id: 7, name: "錯誤分類", type: 2 },
            { id: 8, name: "受限條目", type: 4, nsfw: true }
        ] });
    };
    for (const [kind, expected] of [["voice", "1"], ["studio", "3"], ["game", "6"], ["visualNovel", "5"]]) {
        const { results, unavailable } = await Explore.search(kind, "同名作品", { fetch });
        assert.deepEqual(results.map(result => result.source.id), [expected]);
        assert.deepEqual(unavailable, kind === "visualNovel" ? ["Wikidata"] : []);
    }
});

test("automatic checks use verified public IDs, save credit observations, and respect pause", async () => {
    let current = Explore.normalize(state(
        record("voice", "voice", { title: "私人筆記標題", source: source("bangumi-person", "50") }),
        record("studio", "studio", { source: source("bangumi-person", "70") }),
        record("paused", "studio", { status: "paused", source: source("bangumi-person", "90") }),
        record("manual", "voice")
    ));
    const calls = [];
    const ctx = {
        get state() { return structuredClone(current); },
        save: async next => { current = structuredClone(next); },
        fetch: async url => {
            calls.push(url);
            assert.doesNotMatch(url, /私人|90/u);
            const path = new URL(url).pathname;
            if (path === "/v0/persons/50") return response({ id: 50, type: 1, career: ["seiyu"] });
            if (path === "/v0/persons/70") return response({ id: 70, type: 2, career: ["producer"] });
            if (path === "/v0/persons/50/characters") return response([
                { subject_id: 101, subject_type: 2, subject_name: "動畫甲", name: "角色一" }
            ]);
            if (path === "/v0/persons/50/subjects") return response([]);
            assert.equal(path, "/v0/persons/70/subjects");
            return response([{ id: 102, type: 2, name: "動畫乙", staff: "動畫製作" }, { id: 103, type: 1, name: "書籍", staff: "出版" }]);
        }
    };
    const result = await Explore.refresh(ctx, { now: stamp });
    assert.deepEqual(result, { checked: 2, failed: 0, added: 2 });
    assert.equal(calls.length, 5);
    assert.deepEqual(current.entries[0].credits, [{ id: "101", title: "動畫甲", role: "配音 · 角色一", seen: "2026-12-20" }]);
    assert.equal(current.entries[0].title, "私人筆記標題");
    assert.equal(current.entries[1].credits[0].id, "102");
    assert.equal((await Explore.refresh(ctx, { now: stamp + 1000 })).checked, 0);
    assert.equal(calls.length, 5);
});

test("a late credit response cannot restore a deleted follow, and changed identities are rejected", async () => {
    const follow = record("actor", "voice", { source: source("bangumi-person", "15") });
    let current = Explore.normalize(state(follow));
    let writes = 0;
    let release;
    let started;
    const didStart = new Promise(resolve => { started = resolve; });
    const ctx = {
        get state() { return structuredClone(current); },
        save: async () => { writes++; },
        fetch: async url => {
            const path = new URL(url).pathname;
            if (path === "/v0/persons/15") return response({ id: 15, type: 1, career: ["seiyu"] });
            if (path.endsWith("/characters")) return response([]);
            return new Promise(resolve => {
                release = () => resolve(response([{ id: 41, type: 2, name: "既有作品", staff: "配音" }]));
                started();
            });
        }
    };
    const pending = Explore.refresh(ctx, { manual: true, id: "actor", now: stamp });
    await didStart;
    current = Explore.normalize({});
    release();
    assert.deepEqual(await pending, { checked: 1, failed: 0, added: 0 });
    assert.equal(writes, 0);
    current = Explore.normalize(state(follow));
    const calls = [];
    const invalid = await Explore.refresh({
        get state() { return current; },
        save: ctx.save,
        fetch: async url => {
            calls.push(url);
            return response({ id: 15, type: 1, career: ["writer"] });
        }
    }, { manual: true, id: "actor", now: stamp });
    assert.deepEqual(invalid, { checked: 0, failed: 1, added: 0 });
    assert.deepEqual(calls, ["https://api.bgm.tv/v0/persons/15"]);
    assert.equal(writes, 0);
});

test("a partial voice-source outage preserves successful staff credits and reports limited coverage", async () => {
    let current = state(record("actor", "voice", { source: source("bangumi-person", "15") }));
    const info = await Explore.refresh({
        get state() { return current; },
        save: async next => { current = next; },
        fetch: async url => {
            const path = new URL(url).pathname;
            if (path === "/v0/persons/15") return response({ id: 15, type: 1, career: ["seiyu"] });
            if (path.endsWith("/characters")) throw new Error("暫時離線");
            return response([{ id: 41, type: 2, name: "動畫", staff: "歌曲演唱" }]);
        }
    }, { manual: true, id: "actor", now: stamp });
    assert.deepEqual(info, { checked: 1, failed: 1, added: 1 });
    assert.equal(current.entries[0].credits[0].title, "動畫");
});

test("the follow panel pages through all saved source works without changing the archive", () => {
    const credits = Array.from({ length: 623 }, (_, index) => ({
        id: String(index + 1001), title: "來源作品 " + (index + 1), role: "配音", seen: "2026-12-20"
    }));
    const archive = Explore.normalize(state(record("voice", "voice", {
        source: source("bangumi-person", "12"), credits
    })));
    const listeners = new Map();
    const root = {
        innerHTML: "", contains: () => true, querySelector: () => null, querySelectorAll: () => [],
        addEventListener: (event, listener) => listeners.set(event, listener),
        removeEventListener: event => listeners.delete(event)
    };
    const cleanup = Explore.mount(root, { state: archive });
    const click = (exploreAction, exploreValue) => listeners.get("click")({
        target: { closest: () => ({ dataset: { exploreAction, exploreValue } }) }
    });
    const shown = () => [...root.innerHTML.matchAll(/https:\/\/bgm\.tv\/subject\/(\d+)/gu)].map(match => match[1]);
    click("kind", "voice");
    assert.deepEqual(shown(), credits.slice(0, 20).map(credit => credit.id));
    click("credits-next", "voice");
    assert.deepEqual(shown(), credits.slice(20, 40).map(credit => credit.id));
    for (let page = 2; page < 32; page++) click("credits-next", "voice");
    assert.deepEqual(shown(), credits.slice(620).map(credit => credit.id));
    assert.match(root.innerHTML, /623 筆作品 · 第 32／32 頁/u);
    assert.deepEqual(archive.entries[0].credits, credits);
    cleanup();
});

test("reminders retain stable IDs, ignore received dates as deadlines, and map requests are explicitly formed", () => {
    const data = state(
        record("a", "merchandise", { status: "ordered", arrivalDate: "2027-01-02", key: "anime:3" }),
        record("b", "merchandise", { status: "received", arrivalDate: "2027-01-04" }),
        record("c", "place", { reminderDate: "2027-02-01", coordinate: { lat: 25.01, lon: 121.5 }, key: "anime:404" })
    );
    const items = [{ key: "anime:3" }];
    const notices = Explore.updates(data, items, stamp);
    assert.deepEqual(notices.map(item => [item.id, item.date, item.key]), [
        ["explore:c:reminder", "2027-02-01", undefined],
        ["explore:a:arrival", "2027-01-02", "anime:3"]
    ]);
    assert.deepEqual(notices, Explore.updates(Explore.normalize(data), items, stamp));
    const url = new URL(Explore.mapUrl(data.entries[2].coordinate));
    assert.equal(url.origin, "https://www.openstreetmap.org");
    assert.equal(url.pathname, "/export/embed.html");
    assert.equal(url.searchParams.get("marker"), "25.01,121.5");
    assert.throws(() => Explore.mapUrl({ lat: 25, lon: NaN }));
});
