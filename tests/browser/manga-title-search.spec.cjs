"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");

const frieren = { id:"Q98642652", title:"葬送的芙莉蓮", anilistId:"118586", malId:"126287" };
const blueBox = { id:"Q106447820", title:"青春之箱" };

const kaiju = { id:"Q103888159", title:"怪獸8號", anilistId:"120760", malId:"127907" };
const titan = { id:"Q586025", title:"進擊的巨人", anilistId:"53390", malId:"23390" };
const kaijuCover = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/small/bx120760-MtXvMgujLBpe.jpg";
const titanCover = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/small/bx53390-1RsuABC34P9D.jpg";
const time = "2026-10-04T12:00:00.000Z";

const staff = (role,full,native) => ({ role, node:{ name:{full,native} } });
const frierenMedia = {
    id:118586,idMal:126287,type:"MANGA",format:"MANGA",status:"RELEASING",chapters:null,volumes:null,isAdult:false,
    title:{native:"葬送のフリーレン",english:"Frieren: Beyond Journey's End"},synonyms:[frieren.title],
    siteUrl:"https://anilist.co/manga/118586/Sousou-no-Frieren/",startDate:{year:2020,month:4,day:28},
    staff:{edges:[staff("Story","Kanehito Yamada","山田鐘人")]}
};
const kaijuMedia = {
    id:120760,idMal:127907,type:"MANGA",format:"MANGA",status:"FINISHED",chapters:129,volumes:16,isAdult:false,
    title:{native:"怪獣８号",english:"Kaiju No.8",romaji:"Kaijuu 8-gou"},synonyms:["怪兽8号","怪獸8號"],
    siteUrl:"https://anilist.co/manga/120760/Kaijuu-8gou/",startDate:{year:2020,month:7,day:3},
    coverImage:{medium:kaijuCover,large:kaijuCover},staff:{edges:[
        staff("Story & Art","Naoya Matsumoto","松本直也"), staff("Assistant (Firearm Design)","Mantohihi Binta",null)
    ]}
};
const titanMedia = {
    id:53390,idMal:23390,type:"MANGA",format:"MANGA",status:"FINISHED",chapters:141,volumes:34,isAdult:false,
    title:{native:"進撃の巨人",english:"Attack on Titan",romaji:"Shingeki no Kyojin"},synonyms:[titan.title],
    siteUrl:"https://anilist.co/manga/53390/Shingeki-no-Kyojin/",startDate:{year:2009,month:9,day:9},
    coverImage:{medium:titanCover,large:titanCover},staff:{edges:[
        staff("Assistant","Tatsuya Endou","遠藤達哉"), staff("Story & Art","Hajime Isayama","諫山創")
    ]}
};
const nightLight = {
    id:182696,type:"MANGA",format:"MANGA",status:"RELEASING",countryOfOrigin:"JP",
    title:{native:"ナイトライトハウンズ",english:"Night Light Hounds"},synonyms:[]
};
const kaijuSpinoff = {
    ...kaijuMedia,id:177806,idMal:null,format:"MANGA",title:{native:"怪獣８号 RELAX",english:"Kaiju No. 8: Relax"},
    synonyms:["怪獸8號 RELAX"],siteUrl:"https://anilist.co/manga/177806/"
};
const kaijuSearch = [
    { ...kaijuMedia,id:160159,format:"NOVEL",siteUrl:"https://anilist.co/manga/160159/" },
    { ...kaijuMedia,id:153288,type:"ANIME",format:"TV",siteUrl:"https://anilist.co/anime/153288/" },
    kaijuMedia
];

const sameTitleAnime = "Q115792176";
const syntheticNovel = "Q900000501";

const value = value => ({ rank:"normal", mainsnak:{ snaktype:"value", datavalue:{ value } } });
const item = id => value({ id, "entity-type":"item", "numeric-id":Number(id.slice(1)) });
const date = at => value({ time:at, precision:11, calendarmodel:"http://www.wikidata.org/entity/Q1985727" });
const quantity = (count,unit) => value({ amount:"+" + count,unit:"http://www.wikidata.org/entity/" + unit });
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
    entity("Q100454750",{ "zh-hant":"三浦糀", ja:"三浦糀", en:"Kōji Miura" }),

    entity(kaiju.id,{ "zh-tw":kaiju.title,ja:"怪獣８号",en:"Kaiju No. 8" },{
        P31:[item("Q21198342")], P8731:[value(kaiju.anilistId)], P4087:[value(kaiju.malId)], P50:[item("Q11531207")]
    }),
    entity("Q11531207",{ "zh-tw":"松本直也",ja:"松本直也" }),
    entity(titan.id,{ "zh-tw":titan.title,ja:"進撃の巨人",en:"Attack on Titan" },{
        P31:[item("Q21198342")], P8731:[value(titan.anilistId)], P4087:[value(titan.malId)], P50:[item("Q3782468")],
        P582:[date("+2021-04-09T00:00:00Z")], P2635:[quantity(34,"Q125632018"),quantity(139,"Q53460949")]
    }),
    entity("Q3782468",{ "zh-tw":"諫山創",ja:"諫山創" }),
].map(item => [item.id,item]));

// Only the first three entities share a title. The novel deliberately represents unrelated search noise.
const entriesByTitle = { [frieren.title]:[frieren.id,sameTitleAnime,syntheticNovel], [blueBox.title]:[blueBox.id], [kaiju.title]:[kaiju.id], [titan.title]:[titan.id], "怪獸":[kaiju.id] };
const wikiByAniListId = { [frieren.anilistId]:frieren.id, [kaiju.anilistId]:kaiju.id, [titan.anilistId]:titan.id };
const aniFixtures = { [frieren.title]:[frierenMedia], [kaiju.title]:kaijuSearch, [titan.title]:[titanMedia], "怪獸":[kaijuSpinoff],
    "Sousou no Frieren":[{...frierenMedia,title:{...frierenMedia.title,romaji:"Sousou no Frieren"},synonyms:["送葬旅録",frieren.title]}],
    "Night Light":[nightLight]
};

async function startCatalog(page, context, { heldTitle = "", aniMode = "empty", wikiUnavailable = false, works = [], history = [], translationMode = "ok", heldStoredLookup = false, extraAniList = {} } = {}) {
    page.setDefaultTimeout(15000);
    await context.addInitScript(({ entities, entriesByTitle, heldTitle, aniMode, wikiUnavailable, works, history, wikiByAniListId, aniFixtures, kaijuSpinoff, translationMode, heldStoredLookup, legacyTitleFixtures }) => {
        if (location.pathname !== "/Anime/") return;
        if (localStorage.getItem("anime_tracker_works_v1") === null && works.length) {
            localStorage.setItem("anime_tracker_works_v1",JSON.stringify(works));
            localStorage.setItem("manga_read_history_v1",JSON.stringify(history));
        }
        const original = window.fetch.bind(window);
        const fixture = { calls:[], pending:false, released:false, aborted:false, aniMode, wikiUnavailable };
        window.mangaCatalogFixture = fixture;
        window.fetch = async (input, options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);

            if (url.origin === "https://graphql.anilist.co" && url.pathname === "/") {
                const payload = JSON.parse(options?.body || await input.clone().text());
                const ids = Object.values(payload.variables || {}).find(Array.isArray);
                if (ids && payload.query.includes("id_in")) {
                    fixture.calls.push({ action:"stored-anilist", ids, variables:payload.variables });
                    if (heldStoredLookup) await new Promise(resolve => { fixture.releaseStoredLookup = resolve; });
                    if (fixture.aniMode === "blocked") return new Response(null,{ status:503 });
                    const media = legacyTitleFixtures.filter(item => ids.includes(item.id));
                    return Response.json({data:{Page:{media}}});
                }
                const title = [payload.variables?.search,payload.variables?.title,payload.variables?.query]
                    .find(query => typeof query === "string") || Object.values(payload.variables || {}).find(query => typeof query === "string");
                fixture.calls.push({ action:"anilist",query:title,mode:fixture.aniMode });
                if (fixture.aniMode === "blocked") throw new TypeError("Failed to fetch");
                if (fixture.aniMode === "limited") return Response.json({ errors:[{ message:"Too Many Requests" }] },
                    { status:429,headers:{ "Retry-After":"2" } });
                const media = fixture.aniMode === "live-fixture" ? aniFixtures[title] || []
                    : fixture.aniMode === "partial" ? [kaijuSpinoff] : [];
                return Response.json({ data:{ Page:{ media } } });
            }
            if (url.origin === "https://api.mangabaka.org") return Response.json({status:200,data:{series:[]}});
            if (url.origin === "https://translate.googleapis.com") {
                const input = url.searchParams.get("q");
                fixture.calls.push({ action:"translate",query:input,language:url.searchParams.get("tl") });
                if (translationMode === "late") {
                    await new Promise(resolve => { fixture.releaseTranslation = resolve; });
                    fixture.translationAborted = options.signal.aborted;
                }
                if (translationMode === "hold") {
                    await new Promise((resolve, reject) => {
                        options.signal.addEventListener("abort", () => reject(options.signal.reason), {once:true});
                    });
                }
                if (translationMode === "fail") return new Response(null,{ status:503 });
                const translation = ["Night Light Hounds","ナイトライトハウンズ"].includes(input) ? "夜光猎犬" : "";
                return Response.json([[[translation]]]);
            }
            if (url.origin !== "https://www.wikidata.org" || url.pathname !== "/w/api.php") return original(input,options);
            const action = url.searchParams.get("action");
            const query = url.searchParams.get("search");
            const ids = url.searchParams.get("ids")?.split("|");
            fixture.calls.push({ action,query,ids });
            if (fixture.wikiUnavailable) return Response.json({error:{info:"Unavailable"}},{status:503});
            if (action === "query") {
                const id = url.searchParams.get("srsearch")?.match(/^haswbstatement:P8731=(\d+)$/u)?.[1];
                const title = wikiByAniListId[id];
                return Response.json({ query:{ searchinfo:{ totalhits:title ? 1 : 0 },search:title ? [{title}] : [] } });
            }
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
    },{ entities,entriesByTitle,heldTitle,aniMode,wikiUnavailable,works,history,wikiByAniListId,aniFixtures:{...aniFixtures,...extraAniList},kaijuSpinoff,translationMode,heldStoredLookup,legacyTitleFixtures:[frierenMedia,kaijuMedia,nightLight] });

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

function collectionCard(page, title) {
    return page.locator("#cross-media-list .manga-card").filter({has:page.getByRole("button",{name:title,exact:true})});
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
    const card = collectionCard(page,frieren.title);
    const detail = page.getByRole("dialog",{ name:frieren.title });
    await expect(card.getByRole("button",{name:frieren.title,exact:true})).toBeFocused();
    await expect(card.locator(".manga-card-progress")).toContainText("第 0 話");
    await expect(form).toBeHidden();
    await expect(form.locator('[name="title"]')).toHaveValue("");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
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

    await card.getByRole("button",{name:"+1 話",exact:true}).click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 1 話");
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
    await startCatalog(page,context,{heldTitle:frieren.title});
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
    await page.locator("#manga-catalog-manual").click();
    const manual = page.locator("#manga-catalog #manga-catalog-manual-form");
    await expect(manual.getByRole("textbox",{name:"新增漫畫名稱",exact:true})).toHaveValue("怪獸8號");
    await expect(manual.getByRole("button",{name:"加入收藏",exact:true})).toBeVisible();
    await expect(page.locator("#cross-media-manual, #cross-media-add")).toHaveCount(0);
    expect(await snapshot(page)).toEqual({ anime:[],works:[],history:[] });
});

test("an exact AniList manga is added with its cover, author and supported totals",async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture" });
    const form = await openCatalog(page);
    const results = page.locator("#manga-catalog-results");
    await search(form,"怪獸");
    await expect(results.locator("[data-catalog-manga]")).toHaveAccessibleName(/加入收藏 .*RELAX/u);
    await search(form,kaiju.title);
    await expect(results.locator("article")).toHaveCount(1);
    await expect(results.locator("img")).toHaveAttribute("src",kaijuCover);
    await expect(results).toContainText(/松本直也|Naoya Matsumoto/u);
    await expect(results).not.toContainText("Mantohihi Binta");
    await expect(results).toContainText("全 129 話");
    await expect(results).toContainText("全 16 冊");
    await expect(results.locator("[data-catalog-manga]")).toHaveAccessibleName("加入收藏 " + kaiju.title);

    const calls = await page.evaluate(() => window.mangaCatalogFixture.calls);
    expect(calls.filter(call => call.query === kaiju.title)[0]).toMatchObject({ action:"anilist" });
    expect(calls.some(call => call.action === "wbsearchentities" && call.query === kaiju.title)).toBe(true);
    await results.locator("[data-catalog-manga]").click();
    const card = collectionCard(page,kaiju.title);
    const cardTitle = card.getByRole("button",{name:kaiju.title,exact:true});
    await expect(cardTitle).toBeFocused();
    await expect(card.locator(".manga-card-progress")).toContainText("第 0／129 話");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
    await cardTitle.click();
    const detail = page.getByRole("dialog",{ name:kaiju.title });
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 0 話");
    const saved = await snapshot(page);
    expect(saved.anime).toEqual([]);
    expect(saved.works).toHaveLength(1);
    expect(saved.works[0].mediaEntries).toHaveLength(1);
    expect(saved.works[0].mediaEntries[0]).toMatchObject({
        mediaType:"manga",sourceProvider:"anilist",anilistMangaId:kaiju.anilistId,coverUrl:kaijuCover,
        title:kaiju.title,totalChapters:129,totalVolumes:16,status:"finished",currentChapter:0
    });
    await page.setViewportSize({ width:320,height:720 });
    const summary = detail.locator(".manga-detail-summary");
    await summary.locator(".tiny-note").evaluate(note => {
        note.textContent = "LongUninterruptedMangaAuthorName".repeat(3) + " · 2020 · AniList";
    });
    await expect.poll(() => summary.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test("a conflicting chapter total stays unknown without blocking Manga progress", async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture" });
    await search(await openCatalog(page),titan.title);
    const results = page.locator("#manga-catalog-results");
    await expect(results).toContainText("來源話數不同");
    await expect(results).not.toContainText("來源冊數不同");
    await expect(results).toContainText("全 34 冊");
    await expect(results.locator("img")).toHaveAttribute("src",titanCover);
    await results.locator("[data-catalog-manga]").click();
    const card = collectionCard(page,titan.title);
    await expect(card.getByRole("button",{name:titan.title,exact:true})).toBeFocused();
    await card.getByRole("button",{name:"+1 話",exact:true}).click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 1 話");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
    const saved = await snapshot(page);
    expect(saved.works).toHaveLength(1);
    expect(saved.works[0].mediaEntries[0]).toMatchObject({
        sourceProvider:"anilist",anilistMangaId:titan.anilistId,coverUrl:titanCover,totalChapters:null,totalVolumes:34,currentChapter:1
    });
    expect(saved.history).toHaveLength(1);
    expect(saved.history[0]).toMatchObject({ mediaId:saved.works[0].mediaEntries[0].id,deltaChapters:1 });
});

for (const {manga,wikiUnavailable} of [{manga:frieren,wikiUnavailable:false},{manga:kaiju,wikiUnavailable:true}]) {
    test(`a second tab importing a renamed Wikidata-only manga invalidates an AniList add when Wikidata ${wikiUnavailable ? "returns 503" : "was skipped"}`, async ({page,context}) => {
        const release = await startCatalog(page,context,{aniMode:"live-fixture",wikiUnavailable});
        const form = await openCatalog(page);
        const result = page.locator("#manga-catalog-results [data-catalog-manga]");
        const wikiSearchCount = () => page.evaluate(title => window.mangaCatalogFixture.calls
            .filter(call => call.action === "wbsearchentities" && call.query === title).length,manga.title);
        await search(form,manga.title);
        await expect(result).toHaveAccessibleName("加入收藏 " + manga.title);
        expect(await wikiSearchCount()).toBe(wikiUnavailable ? 1 : 0);

        const older = {
            id:"older-q-only-manga",mediaType:"manga",title:"舊收藏的不同名稱",sourceProvider:"wikidata",sourceId:manga.id,
            sourceUrl:"https://www.wikidata.org/wiki/" + manga.id,currentChapter:6,notes:"保留舊收藏筆記",createdAt:time
        };
        const other = await context.newPage();
        await other.goto("/Anime/",{waitUntil:"domcontentloaded"});
        await appReady(other,release);
        await other.locator('[data-v11-page="data"]').click();
        await other.locator("#v11-import-file").setInputFiles({name:"older-wikidata.json",mimeType:"application/json",
            buffer:Buffer.from(JSON.stringify({schemaVersion:11,anime_list_v8_8:[],works:[{
                workId:"older-q-only-work",title:older.title,createdAt:time,mediaEntries:[older]
            }]}))});
        await other.locator('[data-import-mode="merge"]').click();
        await expect(other.locator("#toast-msg")).toContainText("匯入完成");
        const imported = await snapshot(other);
        expect(imported.works[0].mediaEntries[0]).toMatchObject(older);
        expect(imported.works[0].mediaEntries[0].anilistMangaId).toBeUndefined();

        await page.bringToFront();
        await result.click();
        await expect(page.locator("#manga-catalog-status")).toContainText("收藏剛更新");
        await expect(page.locator("#v11-detail-modal")).toBeHidden();
        expect(await snapshot(page)).toEqual(imported);

        await search(form,manga.title);
        const action = wikiUnavailable ? "加入收藏 " : "查看收藏 ";
        await expect(result).toHaveAccessibleName(action + manga.title);
        expect(await wikiSearchCount()).toBe(wikiUnavailable ? 2 : 1);
        await result.click();
        if (wikiUnavailable) {
            await expect(page.locator("#manga-catalog-status")).toContainText("舊收藏的來源暫時無法核對");
            await expect(page.locator("#v11-detail-modal")).toBeHidden();
        } else {
            await expect(page.getByRole("dialog",{name:older.title,exact:true}).locator(".manga-detail-progress")).toHaveText("第 6 話");
        }
        expect(await snapshot(page)).toEqual(imported);
    });
}

test("AniList and Wikidata fallback open the original v20 manga without altering reading data", async ({page,context}) => {
    const mediaId = "qa-v20-manga";
    const workId = "qa-v20-work";
    const history = [{ id:"qa-v20-history",workId,mediaId,deltaChapters:6,deltaVolumes:0,timestamp:time }];
    const protectedEntry = {
        id:mediaId,mediaType:"manga",title:kaiju.title,sourceId:kaiju.id,sourceProvider:"wikidata",
        sourceUrl:"https://www.wikidata.org/wiki/" + kaiju.id,anilistMangaId:kaiju.anilistId,
        currentChapter:6,currentVolume:2,notes:"保留原來的閱讀筆記",readingStatus:"reading",createdAt:time
    };
    const release = await startCatalog(page,context,{ aniMode:"live-fixture",history,works:[
        { workId,title:kaiju.title,createdAt:time,updatedAt:time,mediaEntries:[protectedEntry] }
    ] });
    const modes = ["live-fixture","blocked","limited","partial"];
    for (const mode of modes) {
        if (mode !== "live-fixture") {
            await page.reload({waitUntil:"domcontentloaded"});
            await appReady(page,release);
            await page.evaluate(mode => { window.mangaCatalogFixture.aniMode = mode; },mode);
        }
        await search(await openCatalog(page),kaiju.title);
        const result = page.locator("#manga-catalog-results [data-catalog-manga]");
        await expect(result).toHaveAccessibleName("查看收藏 " + kaiju.title);
        const calls = await page.evaluate(() => window.mangaCatalogFixture.calls);
        expect(calls.find(call => call.query === kaiju.title)).toMatchObject({ action:"anilist",mode,query:kaiju.title });
        if (mode !== "live-fixture") expect(calls.some(call => call.action === "wbsearchentities")).toBe(true);
        await result.click();
        const detail = page.getByRole("dialog",{ name:kaiju.title });
        await expect(detail.locator(".manga-detail-progress")).toContainText("第 6 話");
        const saved = await snapshot(page);
        expect(saved.anime).toEqual([]);
        expect(saved.works).toHaveLength(1);
        expect(saved.works[0]).toMatchObject({ workId,mediaEntries:[protectedEntry] });
        expect(saved.history).toEqual(history);
    }
});

test("a verified catalog match reopens a historical Wikidata ID and preserves a deleted Manga", async ({page,context},info) => {
    const activeTitle = "防衛隊舊藏";
    const deletedTitle = "城牆舊藏";
    const deletedAt = new Date().toISOString();
    const active = {
        id:"qa-q-only-kaiju",mediaType:"manga",title:activeTitle,sourceProvider:"wikidata",
        sourceId:kaiju.id,sourceUrl:"https://www.wikidata.org/wiki/" + kaiju.id,
        currentChapter:12,readingStatus:"reading",notes:"舊收藏的第十二話筆記",createdAt:time
    };
    const removed = {
        id:"qa-q-only-titan",mediaType:"manga",title:deletedTitle,sourceProvider:"wikidata",
        sourceId:titan.id,sourceUrl:"https://www.wikidata.org/wiki/" + titan.id,deletedAt,createdAt:time
    };
    const workId = "qa-q-only-active";
    const history = [{ id:"qa-q-only-reading",workId,mediaId:active.id,deltaChapters:12,deltaVolumes:0,timestamp:time }];
    await startCatalog(page,context,{ aniMode:"live-fixture",history,works:[
        { workId,title:activeTitle,createdAt:time,updatedAt:time,mediaEntries:[active] },
        { workId:"qa-q-only-deleted",title:deletedTitle,createdAt:time,updatedAt:time,mediaEntries:[removed] }
    ] });

    const form = await openCatalog(page);
    const before = await snapshot(page);
    expect(before.works).toHaveLength(2);
    expect(before.history).toEqual(history);
    for (const [index,provider] of [kaiju,titan].entries()) {
        const historical = before.works[index].mediaEntries[0];
        expect(historical.sourceId).toBe(provider.id);
        expect(historical.anilistMangaId).toBeUndefined();
        expect([historical.title,...historical.aliases]).not.toContain(provider.title);
    }

    const results = page.locator("#manga-catalog-results");
    await search(form,kaiju.title);
    await expect(results.locator("article")).toHaveCount(1);
    await expect(results).toContainText("AniList");
    await expect(results.getByRole("button",{ name:"查看收藏 " + kaiju.title })).toBeVisible();
    await results.getByRole("button",{ name:"查看收藏 " + kaiju.title }).click();
    const detail = page.getByRole("dialog",{ name:activeTitle });
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 12 話");
    await expect(detail.locator("textarea[name=notes]")).toHaveValue(active.notes);
    if (info.project.name === "webkit-mobile") {
        await info.attach("historical-wikidata-manga",{ body:await page.screenshot(),contentType:"image/png" });
    }
    expect(await snapshot(page)).toEqual(before);
    await detail.getByRole("button",{ name:"關閉詳細資料" }).click();

    await search(form,titan.title);
    await expect(results.locator("article")).toHaveCount(1);
    await expect(results).toContainText("AniList");
    await expect(results).toContainText("這部作品曾刪除");
    await expect(results.locator("[data-catalog-manga]")).toHaveCount(0);
    if (info.project.name === "webkit-mobile") {
        await info.attach("deleted-wikidata-manga",{ body:await page.screenshot(),contentType:"image/png" });
    }
    expect(await snapshot(page)).toEqual(before);
});


test("catalog Chinese names win for a romanized search and survive opening the collection", async ({page,context}) => {
    await context.addInitScript(() => { Object.defineProperty(AbortSignal,"any",{value:undefined,configurable:true}); });
    await startCatalog(page,context,{ aniMode:"live-fixture" });
    await search(await openCatalog(page),"Sousou no Frieren");
    const result = page.locator("#manga-catalog-results");
    await expect(result.locator("strong")).toHaveText(frieren.title);
    await expect(result).toContainText("葬送のフリーレン");
    await result.getByRole("button",{name:"加入收藏 " + frieren.title,exact:true}).click();
    const cardTitle = collectionCard(page,frieren.title).getByRole("button",{name:frieren.title,exact:true});
    await expect(cardTitle).toBeFocused();
    await cardTitle.click();
    await expect(page.getByRole("dialog",{name:frieren.title})).toBeVisible();
    const calls = await page.evaluate(() => window.mangaCatalogFixture.calls);
    expect(calls.some(call => call.action === "query")).toBe(true);
    expect(calls.some(call => call.action === "translate")).toBe(false);
    const saved = (await snapshot(page)).works[0].mediaEntries[0];
    expect(saved).toMatchObject({ sourceId:frieren.anilistId,title:"葬送のフリーレン",
        mangaTitleLocalization:{ title:frieren.title,kind:"catalog",originalTitle:"葬送のフリーレン" } });
});

test("machine Chinese is labeled, searchable and offline without changing provider title or progress", async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture" });
    const form = await openCatalog(page);
    await search(form,"Night Light");
    const result = page.locator("#manga-catalog-results");
    await expect(result.locator("strong")).toHaveText("夜光獵犬");
    await expect(result).toContainText("機器翻譯 · 原名 ナイトライトハウンズ");
    const translations = await page.evaluate(() => window.mangaCatalogFixture.calls.filter(call => call.action === "translate"));
    expect(translations).toHaveLength(1);
    expect(translations[0]).toMatchObject({language:"zh-TW"});
    expect(["Night Light Hounds","ナイトライトハウンズ"]).toContain(translations[0].query);
    await result.getByRole("button",{ name:"加入收藏 夜光獵犬",exact:true }).click();
    let card = collectionCard(page,"夜光獵犬");
    await card.getByRole("button",{name:"+1 話",exact:true}).click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 1 話");
    const initial = (await snapshot(page)).works[0].mediaEntries[0];
    expect(initial).toMatchObject({ sourceId:"182696",title:"ナイトライトハウンズ",currentChapter:1,
        mangaTitleLocalization:{ title:"夜光獵犬",kind:"translation",originalTitle:"ナイトライトハウンズ" } });
    expect(initial.aliases).not.toContain("夜光獵犬");
    const matches = await page.evaluate(() => {
        const V = window.AnimeTrackerV11;
        const {works} = window.CrossMediaTracker.snapshot();
        return [V.searchWorks(works,"夜光獵犬").length,V.searchWorks(works,"Night Light").length];
    });
    expect(matches).toEqual([1,1]);

    await context.setOffline(true);
    await page.reload();
    await page.locator('[data-v11-page="manga"]').click();
    card = collectionCard(page,"夜光獵犬");
    await expect(card.locator(".manga-card-progress")).toContainText("第 1 話");
    await card.getByRole("button",{name:"夜光獵犬",exact:true}).click();
    await page.getByText("編輯漫畫資料",{exact:true}).click();
    const editor = page.locator(".cross-media-manga-form");
    await expect(editor.getByLabel("漫畫名稱")).toHaveValue("夜光獵犬");
    await editor.getByLabel("筆記").fill("只改筆記");
    await editor.getByRole("button",{ name:"儲存漫畫資料" }).click();
    await expect(editor).toBeHidden();
    const saved = await snapshot(page);
    expect(saved.works[0].mediaEntries[0]).toMatchObject({...initial,notes:"只改筆記",updatedAt:expect.any(String)});
    expect(saved.history).toHaveLength(1);

    await page.getByText("編輯漫畫資料",{exact:true}).click();
    await editor.getByLabel("漫畫名稱").fill("自己取的名字");
    await editor.getByRole("button",{ name:"儲存漫畫資料" }).click();
    await expect(page.getByRole("dialog",{name:"自己取的名字"})).toBeVisible();
    const edited = await snapshot(page);
    expect(edited.works[0].mediaEntries[0]).toMatchObject({
        id:initial.id,sourceId:"182696",title:"自己取的名字",currentChapter:1,notes:"只改筆記",titleManuallyEdited:true
    });
    expect(edited.works[0].mediaEntries[0].mangaTitleLocalization).toBeUndefined();
    expect(edited.history).toEqual(saved.history);
});

test("translation timeout leaves the source name available to add", async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture",translationMode:"hold" });
    await search(await openCatalog(page),"Night Light");
    const result = page.locator("#manga-catalog-results");
    await expect(result.locator("strong")).toHaveText("ナイトライトハウンズ");
    await expect(result).not.toContainText("機器翻譯");
    await result.getByRole("button",{name:"加入收藏 ナイトライトハウンズ",exact:true}).click();
    await expect(collectionCard(page,"ナイトライトハウンズ")).toBeVisible();
});

test("a late machine translation cannot replace a more recent manga search", async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture",translationMode:"late" });
    const form = await openCatalog(page);
    await search(form,"Night Light");
    await expect.poll(() => page.evaluate(() => typeof window.mangaCatalogFixture.releaseTranslation)).toBe("function");
    await search(form,"Sousou no Frieren");
    const result = page.locator("#manga-catalog-results");
    await expect(result.locator("strong")).toHaveText(frieren.title);
    await page.evaluate(() => window.mangaCatalogFixture.releaseTranslation());
    await expect.poll(() => page.evaluate(() => window.mangaCatalogFixture.translationAborted)).toBe(true);
    await expect(result.locator("strong")).toHaveText(frieren.title);
});


function olderAniListManga({id, source, native, name = native, chapter, manuallyEdited}) {
    const workId = "old-work-" + id;
    return {
        workId,title:native,aliases:[native],createdAt:time,updatedAt:time,
        mediaEntries:[{
            id,mediaType:"manga",title:name,sourceProvider:"anilist",sourceId:source,anilistMangaId:source,
            sourceUrl:"https://anilist.co/manga/" + source,sourceFormat:"MANGA",dataSource:"AniList",
            aliases:[native,"舊別名"],currentChapter:chapter,currentVolume:3,rating:8,notes:"原本的閱讀筆記",
            status:"releasing",readingStatus:"reading",createdAt:time,updatedAt:time,lastReadAt:time,
            ...(manuallyEdited ? {titleManuallyEdited:true} : {})
        }]
    };
}

const olderFrieren = olderAniListManga({id:"old-reading-frieren",source:frieren.anilistId,native:"葬送のフリーレン",chapter:23});
const olderManualKaiju = olderAniListManga({
    id:"old-manual-kaiju",source:kaiju.anilistId,native:"怪獣８號",name:"週末留給怪獸",chapter:41
});
const olderHistory = [{ id:"old-history-frieren",mediaId:"old-reading-frieren",workId:"old-work-old-reading-frieren",
    timestamp:time,deltaChapters:1,deltaVolumes:0 }];

test("existing sourced manga displays Traditional Chinese without moving the record or touching progress", async ({page,context}) => {
    await startCatalog(page,context,{ works:[olderFrieren,olderManualKaiju],history:olderHistory });
    const before = await snapshot(page);
    await page.locator('[data-v11-page="manga"]').click();
    const card = collectionCard(page,frieren.title);
    await expect(card.locator(".manga-card-progress")).toContainText("第 23 話");
    await expect(card).toContainText("原名 葬送のフリーレン");
    await expect(collectionCard(page,"週末留給怪獸").locator(".manga-card-progress")).toContainText("第 41 話");
    const after = await snapshot(page);
    expect(after.works).toHaveLength(2);
    const patched = after.works[0].mediaEntries[0].mangaTitleLocalization;
    expect(patched).toMatchObject({title:frieren.title,kind:"catalog",originalTitle:"葬送のフリーレン",sourceProvider:"anilist",sourceId:frieren.anilistId});
    delete after.works[0].mediaEntries[0].mangaTitleLocalization;
    expect(after).toEqual(before);
    const wire = await page.evaluate(() => window.mangaCatalogFixture.calls);
    expect(wire.filter(call => call.action === "stored-anilist")).toEqual([
        expect.objectContaining({ids:[118586]})
    ]);
    expect(wire.filter(call => call.action === "anilist")).toHaveLength(0);
    expect(JSON.stringify(wire)).not.toContain("原本的閱讀筆記");
    expect(JSON.stringify(wire)).not.toContain("週末留給怪獸");
    await card.getByRole("button",{name:"+1 話",exact:true}).click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 24 話");
    await context.setOffline(true);
    await page.reload();
    await page.locator('[data-v11-page="manga"]').click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 24 話");
    await card.getByRole("button",{name:frieren.title,exact:true}).click();
    await expect(page.getByRole("dialog",{name:frieren.title})).toBeVisible();
    expect((await snapshot(page)).history).toHaveLength(2);
});

test("a title edited in another tab wins over the delayed backfill", async ({page,context}) => {
    const release = await startCatalog(page,context,{ works:[olderFrieren],history:olderHistory,heldStoredLookup:true });
    await page.locator('[data-v11-page="manga"]').click();
    await expect.poll(() => page.evaluate(() => typeof window.mangaCatalogFixture.releaseStoredLookup)).toBe("function");
    const other = await context.newPage();
    await other.goto(page.url());
    await appReady(other,release);
    await other.locator('[data-v11-page="manga"]').click();
    await collectionCard(other,"葬送のフリーレン").getByRole("button",{name:"葬送のフリーレン",exact:true}).click();
    await other.getByText("編輯漫畫資料",{exact:true}).click();
    const form = other.locator(".cross-media-manga-form");
    await form.getByLabel("漫畫名稱").fill("自己的芙莉蓮");
    await form.getByRole("button",{name:"儲存漫畫資料"}).click();
    await expect(other.getByRole("dialog",{name:"自己的芙莉蓮"})).toBeVisible();
    const beforeResponse = await snapshot(other);
    await page.evaluate(() => window.mangaCatalogFixture.releaseStoredLookup());
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held
        .some(lock => lock.name === "anime-manga-title-refresh"))).toBe(false);
    expect(await snapshot(other)).toEqual(beforeResponse);
    expect(beforeResponse.works[0].mediaEntries[0]).toMatchObject({
        id:"old-reading-frieren",title:"自己的芙莉蓮",currentChapter:23,titleManuallyEdited:true
    });
    expect(beforeResponse.works[0].mediaEntries[0].mangaTitleLocalization).toBeUndefined();
    expect(beforeResponse.history).toEqual(olderHistory);
    await other.close();
});

test("a full storage quota keeps the old name usable for reading progress", async ({page,context}) => {
    await startCatalog(page,context,{ works:[olderFrieren],history:olderHistory });
    const before = await snapshot(page);
    await page.evaluate(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key,value) {
            if (this === localStorage && key === "anime_tracker_works_v1" && value.includes("mangaTitleLocalization")) {
                window.testTitleQuotaReached = true;
                throw new DOMException("Test storage quota","QuotaExceededError");
            }
            return setItem.call(this,key,value);
        };
    });
    await page.locator('[data-v11-page="manga"]').click();
    await expect.poll(() => page.evaluate(() => window.testTitleQuotaReached)).toBe(true);
    expect(await snapshot(page)).toEqual(before);
    const card = collectionCard(page,"葬送のフリーレン");
    await card.getByRole("button",{name:"+1 話",exact:true}).click();
    await expect(card.locator(".manga-card-progress")).toContainText("第 24 話");
    expect((await snapshot(page)).history).toHaveLength(2);
});


test("an interrupted catalog lookup does not save a machine name and the stored manga can retry", async ({page,context}) => {
    await startCatalog(page,context,{ works:[olderFrieren],history:olderHistory,aniMode:"blocked",wikiUnavailable:true });
    const before = await snapshot(page);
    await page.locator('[data-v11-page="manga"]').click();
    await expect.poll(() => page.evaluate(() => window.mangaCatalogFixture.calls.some(call => call.action === "stored-anilist"))).toBe(true);
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held
        .some(lock => lock.name === "anime-manga-title-refresh"))).toBe(false);
    expect(await snapshot(page)).toEqual(before);
    await page.evaluate(() => {
        window.mangaCatalogFixture.aniMode = "live-fixture";
        window.dispatchEvent(new Event("online"));
    });
    await expect.poll(() => page.evaluate(() => window.mangaCatalogFixture.calls.some(call => call.action === "query"))).toBe(true);
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held
        .some(lock => lock.name === "anime-manga-title-refresh"))).toBe(false);
    expect(await snapshot(page)).toEqual(before);
    expect(await page.evaluate(() => window.mangaCatalogFixture.calls.some(call => call.action === "translate"))).toBe(false);
    await expect(collectionCard(page,"葬送のフリーレン")).toBeVisible();

    await page.evaluate(() => {
        window.mangaCatalogFixture.wikiUnavailable = false;
        window.dispatchEvent(new Event("online"));
    });
    await expect(collectionCard(page,frieren.title)).toBeVisible();
    const after = await snapshot(page);
    expect(after.works[0].mediaEntries[0].mangaTitleLocalization.title).toBe(frieren.title);
    delete after.works[0].mediaEntries[0].mangaTitleLocalization;
    expect(after).toEqual(before);
});

test("an older machine display can receive a confirmed catalog name in place", async ({page,context}) => {
    const existing = {
        ...olderFrieren,mediaEntries:[{
            ...olderFrieren.mediaEntries[0],
            mangaTitleLocalization:{title:"先前的機器譯名",kind:"translation",originalTitle:"葬送のフリーレン",
                sourceProvider:"anilist",sourceId:frieren.anilistId,sourceFormat:"MANGA"}
        }]
    };
    await startCatalog(page,context,{ works:[existing],history:olderHistory });
    const before = await snapshot(page);
    await page.locator('[data-v11-page="manga"]').click();
    await expect(collectionCard(page,frieren.title).locator(".manga-card-progress")).toContainText("第 23 話");
    const after = await snapshot(page);
    const entry = after.works[0].mediaEntries[0];
    expect(entry.mangaTitleLocalization).toMatchObject({title:frieren.title,kind:"catalog"});
    entry.mangaTitleLocalization = before.works[0].mediaEntries[0].mangaTitleLocalization;
    expect(after).toEqual(before);
    expect(await page.evaluate(() => window.mangaCatalogFixture.calls.some(call => call.action === "translate"))).toBe(false);
});

test("the dynamic manga guide follows the saved card after catalog collapse",async ({page,context}) => {
    await startCatalog(page,context,{ aniMode:"live-fixture" });
    await page.locator("#anime-first-use").getByRole("button",{name:"新手指導"}).click();
    await page.getByRole("dialog",{name:"新手指導"}).getByRole("button",{name:"搜尋漫畫"}).click();
    const panel = page.getByRole("region",{name:"操作指引"});
    const form = page.locator("#manga-catalog-form");
    await expect(panel).toHaveAttribute("data-guide-step","search");
    await search(form,kaiju.title);
    await expect(panel).toHaveAttribute("data-guide-step","results");
    expect((await snapshot(page)).works).toEqual([]);
    const filter = page.getByRole("searchbox",{name:"搜尋漫畫收藏"});
    await filter.fill("刻意隱藏剛加入的漫畫");
    await page.locator("#manga-catalog-results [data-catalog-manga]").click();
    await expect(form).toBeHidden();
    await expect(panel).toHaveAttribute("data-guide-step","progress");
    await expect(collectionCard(page,kaiju.title)).toHaveCount(0);
    await panel.getByRole("button",{name:"前往剛加入的作品"}).click();
    const detail = page.getByRole("dialog",{name:kaiju.title});
    await expect(detail.getByRole("region",{name:"操作指引"})).toHaveAttribute("data-guide-step","progress");
    await detail.getByRole("button",{name:"+1 話",exact:true}).click();
    const completed = detail.getByRole("region",{name:"操作指引"});
    await expect(completed).toHaveAttribute("data-guide-step","done");
    const summary = completed.getByText("完成指導",{exact:true});
    await expect.poll(() => summary.evaluate(element => {
        const {x,y,width,height} = element.getBoundingClientRect();
        return document.elementFromPoint(x+width/2,y+height/2) === element;
    })).toBe(true);
    await completed.getByRole("button",{name:"結束指導"}).click();
    await expect(panel).toBeHidden();
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("button",{name:"關閉詳細資料"})).toBeFocused();
    await expect(filter).toHaveValue("刻意隱藏剛加入的漫畫");
    const saved = await snapshot(page);
    expect(saved.works[0].mediaEntries[0].currentChapter).toBe(1);
    expect(saved.history).toHaveLength(1);
});

test("marking a one-shot as read does not complete the dynamic plus-one instruction",async ({page,context}) => {
    const title = "光之小屋";
    const fixture = { id:87221,type:"MANGA",format:"ONE_SHOT",status:"FINISHED",chapters:1,volumes:1,isAdult:false,
        title:{native:title},synonyms:[],startDate:{year:2024,month:1,day:2},siteUrl:"https://anilist.co/manga/87221/" };
    await startCatalog(page,context,{ aniMode:"live-fixture", extraAniList:{[title]:[fixture]} });
    await page.locator("#anime-first-use").getByRole("button",{name:"新手指導"}).click();
    await page.getByRole("dialog",{name:"新手指導"}).getByRole("button",{name:"搜尋漫畫"}).click();
    const form = page.locator("#manga-catalog-form");
    await search(form,title);
    const panel = page.getByRole("region",{name:"操作指引"});
    await expect(panel).toHaveAttribute("data-guide-step","results");
    await page.locator("#manga-catalog-results [data-catalog-manga]").click();
    const card = collectionCard(page,title);
    await card.getByRole("button",{name:title,exact:true}).click();
    const detail = page.getByRole("dialog",{name:title});
    await detail.getByRole("button",{name:"標記讀完"}).click();
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 1 話");
    await expect(panel).toHaveAttribute("data-guide-step","progress");
    expect((await snapshot(page)).history).toHaveLength(1);
});
