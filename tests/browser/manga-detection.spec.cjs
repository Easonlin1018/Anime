"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");

const animeKey = "anime_list_v8_8";
const worksKey = "anime_tracker_works_v1";
const historyKey = "manga_read_history_v1";
const timestamp = "2026-10-04T00:00:00.000Z";
const frieren = { id:"qa-frieren", sourceId:154587, title:"葬送的芙莉蓮" };
const swordArt = { id:"qa-sword-art", sourceId:11757, title:"刀劍神域" };
const blueBox = { id:"qa-blue-box", sourceId:170942, title:"青春之箱" };
const frierenMangaId = "118586";
const existingWorkId = "qa-existing-reader-work";
const existingMangaId = "qa-existing-reader-manga";

const wikidataSearch = { "154587":"Q130377145", "11757":"Q132174429" };

function itemClaim(id) {
    return {
        rank:"normal",
        mainsnak:{
            snaktype:"value", datatype:"wikibase-item",
            datavalue:{ type:"wikibase-entityid", value:{ "entity-type":"item", "numeric-id":Number(id.slice(1)), id } }
        }
    };
}

function externalIdClaim(id) {
    return {
        rank:"normal",
        mainsnak:{ snaktype:"value", datatype:"external-id", datavalue:{ type:"string", value:id } }
    };
}

function entity(id, label, claims) {
    return { id, labels:{ "zh-tw":{ language:"zh-tw", value:label } }, aliases:{}, claims };
}

// Relevant statements captured from Wikidata. Both targets have P8731, but only Frieren is a manga series.
const wikidata = Object.fromEntries([
    entity("Q130377145","葬送的芙莉蓮第一季",{
        P31:[itemClaim("Q100269041")], P8729:[externalIdClaim("154587")], P179:[itemClaim("Q115792176")]
    }),
    entity("Q115792176","葬送的芙莉蓮",{
        P31:[itemClaim("Q63952888")], P144:[itemClaim("Q98642652")]
    }),
    entity("Q98642652","葬送的芙莉蓮",{
        P31:[itemClaim("Q21198342")], P8731:[externalIdClaim(frierenMangaId)]
    }),
    entity("Q132174429","刀劍神域第一季",{
        P31:[itemClaim("Q100269041")], P8729:[externalIdClaim("11757")], P179:[itemClaim("Q63348493")]
    }),
    entity("Q63348493","刀劍神域",{
        P31:[itemClaim("Q63952888")], P144:[itemClaim("Q27863")]
    }),
    entity("Q27863","刀劍神域",{
        P31:[itemClaim("Q104213567")], P8731:[externalIdClaim("51479")]
    })
].map(item => [item.id,item]));

function animeRow(item) {
    return {
        ...item, anilistId:item.sourceId, source:"anilist", format:"TV",
        category:"backlog", categorySource:"manual", categoryManuallyEdited:true,
        watched:0, episodes:28, addedAt:timestamp, updatedAt:timestamp
    };
}

async function fixtureApp(page, context, { rows, works = [], history = [], holdEntity = "", rateLimitId = "" }) {
    page.setDefaultTimeout(15000);
    await context.addInitScript(({ rows, works, history, holdEntity, rateLimitId, source, items, animeKey, worksKey, historyKey }) => {
        if (location.pathname !== "/Anime/") return;
        if (localStorage.getItem(animeKey) === null) {
            localStorage.setItem(animeKey, JSON.stringify(rows));
            localStorage.setItem(worksKey, JSON.stringify(works));
            localStorage.setItem(historyKey, JSON.stringify(history));
            localStorage.setItem("anime_metadata_sync_v10_1", new Date().toISOString());
        }
        const fetchOriginal = window.fetch.bind(window);
        const fixture = { requests:[], rateLimitedAt:0, paused:false, decoded:false };
        window.__mangaDetectionFixture = fixture;
        window.fetch = async (request, options) => {
            const url = new URL(request instanceof Request ? request.url : String(request), location.href);
            if (url.origin !== "https://www.wikidata.org" || url.pathname !== "/w/api.php") {
                return fetchOriginal(request, options);
            }
            const params = url.searchParams;
            const action = params.get("action");
            fixture.requests.push(Object.fromEntries(params));
            const id = params.get("srsearch")?.match(/^haswbstatement:P8729=(\d+)$/u)?.[1];
            if (action === "query" && params.get("list") === "search") {
                if (id === rateLimitId && !fixture.rateLimitedAt) {
                    fixture.rateLimitedAt = Date.now();
                    return Response.json({ error:{ code:"ratelimited" } }, { status:429, headers:{ "Retry-After":"1" } });
                }
                const title = source[id];
                return Response.json({ query:{ searchinfo:{ totalhits:title ? 1 : 0 }, search:title ? [{ ns:0,title }] : [] } });
            }
            if (action === "wbgetentities") {
                const ids = params.get("ids").split("|");
                const held = holdEntity && ids.includes(holdEntity) && !fixture.decoded;
                if (held) {
                    fixture.paused = true;
                    await new Promise(resolve => { fixture.release = resolve; });
                }
                const response = Response.json({
                    entities:Object.fromEntries(ids.map(id => [id,items[id] || { id,missing:"" }])),
                    success:1
                });
                if (held) {
                    const json = response.json.bind(response);
                    response.json = async () => {
                        const value = await json();
                        fixture.decoded = true;
                        return value;
                    };
                }
                return response;
            }
            throw Error("Unexpected Wikidata request in fixture: " + url.search);
        };
    }, { rows:rows.map(animeRow),works,history,holdEntity,rateLimitId,source:wikidataSearch,items:wikidata,animeKey,worksKey,historyKey });

    const preview = await page.goto("/", { waitUntil:"domcontentloaded" });
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒", { timeout:55_000 });
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    return release;
}

async function librarySnapshot(page) {
    return page.evaluate(({ worksKey, historyKey }) => ({
        manga:JSON.parse(localStorage.getItem(worksKey) || "[]").flatMap(work =>
            work.mediaEntries.filter(entry => entry.mediaType === "manga" && !entry.deletedAt)
                .map(entry => ({ ...entry, workId:work.workId }))),
        history:JSON.parse(localStorage.getItem(historyKey) || "[]")
    }), { worksKey,historyKey });
}

async function openAnime(page, item) {
    await page.locator('[data-open-detail="' + item.id + '"]').click();
    const dialog = page.getByRole("dialog", { name:item.title });
    await expect(dialog).toBeVisible();
    return dialog;
}

function suggestion(dialog) {
    return dialog.locator("[data-manga-suggestions]:visible");
}

function suggestionStatus(dialog) {
    return suggestion(dialog).locator("[data-manga-suggestion-status]");
}

function chapterInput(dialog) {
    return dialog.locator('.cross-media-manga-form [name="currentChapter"]');
}

test("an anime detail suggests its source manga and one click preserves reading progress on reload", async ({ page, context }) => {
    const release = await fixtureApp(page,context,{ rows:[frieren] });
    const detail = await openAnime(page,frieren);
    await expect(suggestionStatus(detail)).toHaveAttribute("data-state","ready");
    await expect(suggestion(detail)).toContainText("葬送的芙莉蓮");
    const requests = await page.evaluate(() => window.__mangaDetectionFixture.requests);
    expect(requests.some(request => request.srsearch === "haswbstatement:P8729=154587")).toBe(true);
    const entities = requests.filter(request => request.action === "wbgetentities").flatMap(request => request.ids.split("|"));
    expect(entities).toEqual(expect.arrayContaining(["Q130377145","Q115792176","Q98642652"]));
    expect(await librarySnapshot(page)).toEqual({ manga:[],history:[] });

    const add = suggestion(detail).locator("[data-add-manga-suggestion]");
    await expect(add).toHaveCount(1);
    await add.click();
    const mangaDetail = page.getByRole("dialog");
    await expect(chapterInput(mangaDetail)).toHaveValue("0");
    const created = await librarySnapshot(page);
    expect(created.manga).toHaveLength(1);
    const [{ id,workId }] = created.manga;

    await mangaDetail.locator('[data-manga-progress="1"]').click();
    await expect(chapterInput(mangaDetail)).toHaveValue("1");
    await page.reload({ waitUntil:"domcontentloaded" });
    await appReady(page,release);
    await page.locator('[data-v11-page="manga"]').click();
    await expect(page.locator("#cross-media-list")).toContainText(/閱讀進度：第\s*1(?:\s*話|／)/u);
    await page.locator("#cross-media-list").getByRole("button", { name:"葬送的芙莉蓮",exact:true }).click();
    await expect(chapterInput(page.getByRole("dialog"))).toHaveValue("1");
    const saved = await librarySnapshot(page);
    expect(saved.manga).toHaveLength(1);
    expect(saved.manga[0]).toMatchObject({
        id,workId,sourceProvider:"wikidata",sourceId:"Q98642652",anilistMangaId:frierenMangaId,
        title:"葬送的芙莉蓮",currentChapter:1,readingStatus:"reading"
    });
    expect(saved.history).toHaveLength(1);
    expect(saved.history[0]).toMatchObject({ mediaId:id,workId,deltaChapters:1,deltaVolumes:0 });
});

test("the empty manga tab opens an existing source on its original work without duplicating it", async ({ page, context }) => {
    const existing = {
        workId:existingWorkId, title:"既有收藏", createdAt:timestamp, updatedAt:timestamp,
        mediaEntries:[{
            id:existingMangaId, title:"葬送的芙莉蓮", mediaType:"manga",
            source:"anilist", dataSource:"AniList", sourceId:frierenMangaId, sourceUrl:"https://anilist.co/manga/118586/",
            readingStatus:"reading", currentChapter:14, currentVolume:3, notes:"保留既有閱讀筆記", createdAt:timestamp
        }]
    };
    const history = [{
        id:"qa-existing-history", workId:existingWorkId, mediaId:existingMangaId,
        deltaChapters:4, deltaVolumes:0, timestamp
    }];
    await fixtureApp(page,context,{ rows:[frieren],works:[existing],history });
    const detail = await openAnime(page,frieren);
    await detail.getByText("其他媒體", { exact:true }).click();
    await detail.locator('[data-media-tab="manga"]').click();
    await expect(suggestionStatus(detail)).toHaveAttribute("data-state","ready");
    await expect(suggestion(detail).locator("[data-add-manga-suggestion]")).toHaveCount(0);
    await suggestion(detail).locator("[data-open-manga-suggestion]").click();
    const mangaDetail = page.getByRole("dialog");
    await expect(chapterInput(mangaDetail)).toHaveValue("14");
    await expect(mangaDetail.locator('.cross-media-manga-form [name="notes"]')).toHaveValue("保留既有閱讀筆記");
    const saved = await librarySnapshot(page);
    expect(saved.manga).toHaveLength(1);
    expect(saved.manga[0]).toMatchObject({
        id:existingMangaId,workId:existingWorkId,currentChapter:14,currentVolume:3,notes:"保留既有閱讀筆記"
    });
    expect(saved.history).toEqual(history);
});

test("late, rate-limited and offline lookups do not add or leak manga suggestions", async ({ page, context }) => {
    await fixtureApp(page,context,{
        rows:[frieren,swordArt,blueBox], holdEntity:"Q98642652", rateLimitId:String(swordArt.sourceId)
    });
    await openAnime(page,frieren);
    await page.waitForFunction(() => window.__mangaDetectionFixture.paused);
    await page.getByRole("button", { name:"關閉詳細資料" }).click();

    const detail = await openAnime(page,swordArt);
    await expect(suggestionStatus(detail)).toHaveAttribute("data-state","unavailable");
    const retry = suggestion(detail).locator("[data-retry-manga-suggestion]");
    await expect(retry).toBeVisible();
    await page.waitForFunction(() => Date.now() - window.__mangaDetectionFixture.rateLimitedAt >= 1100);
    await retry.click();
    await expect(suggestionStatus(detail)).toHaveAttribute("data-state","none");

    await page.evaluate(() => window.__mangaDetectionFixture.release());
    await page.waitForFunction(() => window.__mangaDetectionFixture.decoded);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(suggestionStatus(detail)).toHaveAttribute("data-state","none");
    await expect(suggestion(detail).locator("[data-add-manga-suggestion], [data-open-manga-suggestion]")).toHaveCount(0);
    await expect(suggestion(detail)).not.toContainText("葬送的芙莉蓮");
    const swordArtSearches = await page.evaluate(() => window.__mangaDetectionFixture.requests
        .filter(request => request.srsearch === "haswbstatement:P8729=11757").length);
    expect(swordArtSearches).toBe(2);

    await detail.getByRole("button", { name:"關閉詳細資料" }).click();
    await context.setOffline(true);
    await page.waitForFunction(() => navigator.onLine === false);
    const offline = await openAnime(page,blueBox);
    await expect(suggestionStatus(offline)).toHaveAttribute("data-state","offline");
    await expect(suggestion(offline).locator('[data-manual-media="manga"]')).toBeVisible();
    const queriedOffline = await page.evaluate(() => window.__mangaDetectionFixture.requests
        .some(request => request.srsearch === "haswbstatement:P8729=170942"));
    expect(queriedOffline).toBe(false);
    expect(await librarySnapshot(page)).toEqual({ manga:[],history:[] });
});

