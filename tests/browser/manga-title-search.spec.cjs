"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");

const frieren = { id:"Q98642652", title:"葬送的芙莉蓮", anilistId:"118586", malId:"126287" };
const blueBox = { id:"Q106447820", title:"青春之箱" };
const sameTitleAnime = "Q115792176";
const syntheticNovel = "Q900000501";

const value = value => ({ rank:"normal", mainsnak:{ snaktype:"value", datavalue:{ value } } });
const item = id => value({ id, "entity-type":"item", "numeric-id":Number(id.slice(1)) });
const date = at => value({ time:at, precision:11, calendarmodel:"http://www.wikidata.org/entity/Q1985727" });
const entity = (id, names, claims = {}) => ({
    id, type:"item", labels:Object.fromEntries(Object.entries(names).map(([language,name]) => [language,{ language,value:name }])),
    aliases:{}, claims
});

const entities = Object.fromEntries([
    entity(frieren.id,{ "zh-tw":frieren.title, "zh-hant":frieren.title, ja:"葬送のフリーレン", en:"Frieren" },{
        P31:[item("Q21198342")], P8731:[value(frieren.anilistId)], P4087:[value(frieren.malId)],
        P50:[item("Q38277627")], P110:[item("Q105258125")], P580:[date("+2020-04-28T00:00:00Z")],
        P577:[date("+2020-08-18T00:00:00Z")], P154:[value("Frieren logo.svg")]
    }),
    entity(sameTitleAnime,{ "zh-tw":frieren.title, ja:"葬送のフリーレン" },{ P31:[item("Q63952888")] }),
    entity(syntheticNovel,{ "zh-tw":frieren.title },{ P31:[item("Q104213567")], P8731:[value("900001")] }),
    entity("Q38277627",{ "zh-tw":"山田鐘人", ja:"山田鐘人", en:"Kanehito Yamada" }),
    entity("Q105258125",{ "zh-tw":"阿部司", ja:"アベツカサ", en:"Tsukasa Abe" }),
    entity(blueBox.id,{ "zh-hant":blueBox.title, ja:"アオのハコ", en:"Blue Box" },{
        P31:[item("Q21198342")], P8731:[value("132182")], P4087:[value("135545")], P50:[item("Q100454750")]
    }),
    entity("Q100454750",{ "zh-hant":"三浦糀", ja:"三浦糀", en:"Kōji Miura" })
].map(item => [item.id,item]));

// Only the first three entities share a title. The novel deliberately represents unrelated search noise.
const entriesByTitle = { [frieren.title]:[frieren.id,sameTitleAnime,syntheticNovel], [blueBox.title]:[blueBox.id] };

async function startCatalog(page, context, heldTitle = "") {
    page.setDefaultTimeout(15000);
    await context.addInitScript(({ entities, entriesByTitle, heldTitle }) => {
        if (location.pathname !== "/Anime/") return;
        const original = window.fetch.bind(window);
        const fixture = { calls:[], pending:false, released:false, aborted:false };
        window.mangaCatalogFixture = fixture;
        window.fetch = async (input, options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin !== "https://www.wikidata.org" || url.pathname !== "/w/api.php") return original(input,options);
            const action = url.searchParams.get("action");
            const query = url.searchParams.get("search");
            const ids = url.searchParams.get("ids")?.split("|");
            fixture.calls.push({ action,query,ids });
            if (action === "wbsearchentities") {
                if (query === heldTitle) {
                    fixture.pending = true;
                    await new Promise(resolve => { fixture.release = resolve; });
                    fixture.released = true;
                    fixture.aborted = Boolean(options?.signal?.aborted || (input instanceof Request && input.signal.aborted));
                }
                return Response.json({ search:(entriesByTitle[query] || []).map(id => ({
                    id, label:query, match:{ property:"label", language:"zh-tw", text:query }
                })), success:1 });
            }
            if (action === "wbgetentities" && ids?.length) {
                return Response.json({ entities:Object.fromEntries(ids.map(id => [id,entities[id] || { id,missing:"" }])), success:1 });
            }
            throw Error("Unexpected Wikidata manga catalog request");
        };
    },{ entities,entriesByTitle,heldTitle });

    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55000});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    return release;
}

async function openCatalog(page) {
    await page.locator('[data-v11-page="manga"]').click();
    const form = page.locator("#manga-catalog-form");
    if (!await form.isVisible()) await page.locator("#manga-catalog > summary").click();
    await expect(form).toBeVisible();
    return form;
}

async function search(form, title) {
    await form.locator('[name="title"]').fill(title);
    await form.getByRole("button",{ name:"搜尋漫畫",exact:true }).click();
}

function snapshot(page) {
    return page.evaluate(() => {
        const read = key => JSON.parse(localStorage.getItem(key) || "[]");
        return { anime:read("anime_list_v8_8"), works:read("anime_tracker_works_v1"), history:read("manga_read_history_v1") };
    });
}

test("title search adds only the typed manga and reopens its existing reading progress",async ({page,context}) => {
    const release = await startCatalog(page,context);
    const form = await openCatalog(page);
    expect(await snapshot(page)).toEqual({ anime:[],works:[],history:[] });
    await search(form,frieren.title);

    const results = page.locator("#manga-catalog-results");
    await expect(results.locator("article")).toHaveCount(1);
    await expect(results).toContainText("山田鐘人");
    await expect(results.locator("img")).toHaveCount(0);
    const requests = await page.evaluate(() => window.mangaCatalogFixture.calls);
    expect(requests.some(request => request.action === "wbsearchentities" && request.query === frieren.title)).toBe(true);
    expect(requests.flatMap(request => request.ids || [])).toEqual(expect.arrayContaining([frieren.id,sameTitleAnime,syntheticNovel]));
    expect(await snapshot(page)).toEqual({ anime:[],works:[],history:[] });

    const action = results.locator("[data-catalog-manga]");
    await expect(action).toHaveAccessibleName("加入收藏 " + frieren.title);
    await action.click();
    const detail = page.getByRole("dialog",{ name:frieren.title });
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 0 話");
    const created = await snapshot(page);
    expect(created.anime).toEqual([]);
    expect(created.works).toHaveLength(1);
    expect(created.works[0].mediaEntries).toHaveLength(1);
    const [{workId,mediaEntries:[entry]}] = created.works;
    expect(entry).toMatchObject({
        mediaType:"manga",title:frieren.title,author:"山田鐘人",sourceProvider:"wikidata",
        sourceId:frieren.id,sourceUrl:"https://www.wikidata.org/wiki/" + frieren.id,anilistMangaId:frieren.anilistId,
        currentChapter:0,totalChapters:null,totalVolumes:null
    });

    await detail.locator('[data-manga-progress="1"]').click();
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 1 話");
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await search(await openCatalog(page),frieren.title);
    await expect(results.locator("article")).toHaveCount(1);
    await expect(action).toHaveAccessibleName("查看收藏 " + frieren.title);
    await action.click();
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 1 話");

    const saved = await snapshot(page);
    expect(saved.anime).toEqual([]);
    expect(saved.works).toHaveLength(1);
    expect(saved.works[0]).toMatchObject({ workId,mediaEntries:[{ id:entry.id,sourceId:frieren.id,currentChapter:1 }] });
    expect(saved.history).toHaveLength(1);
    expect(saved.history[0]).toMatchObject({ workId,mediaId:entry.id,deltaChapters:1,deltaVolumes:0 });
});

test("a superseded title search cannot replace newer results and offline search offers manual entry",async ({page,context}) => {
    await startCatalog(page,context,frieren.title);
    const form = await openCatalog(page);
    await search(form,frieren.title);
    await page.waitForFunction(() => window.mangaCatalogFixture.pending);
    await search(form,blueBox.title);
    const results = page.locator("#manga-catalog-results");
    await expect(results.locator("[data-catalog-manga]")).toHaveAccessibleName("加入收藏 " + blueBox.title);

    await page.evaluate(() => window.mangaCatalogFixture.release());
    await page.waitForFunction(() => window.mangaCatalogFixture.released);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => window.mangaCatalogFixture.aborted)).toBe(true);
    await expect(results.locator("[data-catalog-manga]")).toHaveAccessibleName("加入收藏 " + blueBox.title);
    await expect(results).not.toContainText(frieren.title);

    await context.setOffline(true);
    await page.waitForFunction(() => navigator.onLine === false);
    const before = await page.evaluate(() => window.mangaCatalogFixture.calls.length);
    await search(form,"怪獸8號");
    await expect(page.locator("#manga-catalog-status")).toContainText("目前離線");
    await expect(results).toBeHidden();
    expect(await page.evaluate(() => window.mangaCatalogFixture.calls.length)).toBe(before);
    await page.locator("#cross-media-manual > summary").click();
    await expect(page.locator("#cross-media-add")).toBeVisible();
    expect(await snapshot(page)).toEqual({ anime:[],works:[],history:[] });
});

