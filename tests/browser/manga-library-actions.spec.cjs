"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { migrateAnime, migrateWorks } = require("../../releases/series-storage-integration-21/v11-core.js");

const animeKey = "anime_list_v8_8";
const worksKey = "anime_tracker_works_v1";
const historyKey = "manga_read_history_v1";
const title = "葬送的芙莉蓮";
const aniListId = "118586";
const workId = "qa-linked-work";
const mangaId = "qa-older-manual-manga";
const animeId = "qa-related-anime";
const createdAt = "2025-04-03T12:30:00.000Z";
const lastReadAt = "2026-11-22T19:16:00.000Z";
const notes = "保留既有漫畫筆記";
const media = {
    id:Number(aniListId), idMal:126287, type:"MANGA", format:"MANGA", status:"RELEASING",
    title:{ native:"葬送のフリーレン", romaji:"Sousou no Frieren", english:"Frieren: Beyond Journey's End" },
    synonyms:[title], chapters:null, volumes:null, isAdult:false,
    siteUrl:"https://anilist.co/manga/" + aniListId + "/",
    startDate:{year:2020,month:4,day:28}, staff:{edges:[]}
};

function importedLibrary() {
    const anime = [migrateAnime({
        id:animeId, title:"回歸測試關聯動畫", category:"completed", currentEpisode:3, watched:3,
        totalEpisodes:12, note:"保留關聯動畫筆記", createdAt, updatedAt:lastReadAt
    })];
    const works = migrateWorks(anime,[{
        workId, title, createdAt, updatedAt:lastReadAt, mediaEntries:[
            { id:mangaId, mediaType:"manga", title, currentChapter:12, currentVolume:2, status:"unknown",
                readingStatus:"reading", notes, createdAt, lastReadAt, updatedAt:lastReadAt, relationLocked:true,
                manuallyLinked:true },
            { ...anime[0], mediaType:"anime", relationLocked:true, manuallyLinked:true }
        ]
    }]);
    const history = [{ id:"qa-reading-event", workId, mediaId:mangaId, deltaChapters:2, deltaVolumes:0, timestamp:lastReadAt }];
    return { anime,works,history };
}

async function prepare(page, context, { unavailable = false, library } = {}) {
    await page.setViewportSize({width:320,height:744});
    await context.addInitScript(({ unavailable, media }) => {
        if (location.pathname !== "/Anime/") return;
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = async (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin === "https://graphql.anilist.co") {
                if (unavailable) return Response.json({errors:[{message:"Unavailable"}]},{status:503});
                return Response.json({data:{Page:{media:[media],pageInfo:{hasNextPage:false}}}});
            }
            if (url.origin === "https://www.wikidata.org") {
                if (unavailable) return Response.json({error:{info:"Unavailable"}},{status:503});
                return Response.json({search:[],entities:{},success:1});
            }
            if (url.origin === "https://api.mangabaka.org") return Response.json({status:404},{status:404});
            return fetchOriginal(input,options);
        };
    },{ unavailable,media });

    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    if (library) {
        await page.evaluate(({keys, library}) => {
            for (const [name,key] of Object.entries(keys)) localStorage.setItem(key,JSON.stringify(library[name]));
        },{ keys:{anime:animeKey,works:worksKey,history:historyKey},library });
    }

    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    await openManga(page);
    return release;
}

async function openManga(page) {
    await page.locator('[data-v11-page="manga"]').click();
    await expect(page.locator("#cross-media-list")).toBeVisible();
}

async function queryCatalog(page, name) {
    const form = page.locator("#manga-catalog-form");
    if (!await form.isVisible()) await page.locator("#manga-catalog summary").first().click();
    await form.getByRole("searchbox",{name:"漫畫名稱"}).fill(name);
    await form.getByRole("button",{name:"搜尋漫畫",exact:true}).click();
}

function catalogResults(page) {
    return page.locator("#manga-catalog-results");
}

function collectionTitle(page, name) {
    return page.locator("#cross-media-list").getByRole("button",{name,exact:true});
}

function mangaDetail(page, name) {
    return page.getByRole("dialog",{name,exact:true});
}

function snapshot(page) {
    return page.evaluate(keys => Object.fromEntries(Object.entries(keys)
        .map(([name,key]) => [name,JSON.parse(localStorage.getItem(key) || "[]")])),
        {anime:animeKey,works:worksKey,history:historyKey});
}

function linkedWork(state) {
    return state.works.find(work => work.workId === workId);
}

function linkedMedia(state, id) {
    return linkedWork(state)?.mediaEntries.find(entry => entry.id === id);
}

async function answerConfirmation(page, button, accept) {
    // Register before the click so headless native confirm dialogs cannot auto-dismiss.
    const answered = page.waitForEvent("dialog").then(async dialog => {
        const details = { type:dialog.type(),message:dialog.message() };
        await (accept ? dialog.accept() : dialog.dismiss());
        return details;
    });
    const [details] = await Promise.all([answered,button.click()]);
    expect(details.type).toBe("confirm");
    expect(details.message).toContain(title);
}

test("a failed catalog lookup offers manual manga creation even when the collection is filtered", async ({page,context}) => {
    const manualName = "找不到的測試漫畫";
    await prepare(page,context,{unavailable:true});
    const search = page.locator("#cross-media-search");
    const readingStatus = page.getByRole("combobox",{name:"閱讀狀態",exact:true});
    await search.fill("不相符的收藏搜尋");
    await page.getByText("篩選漫畫與其他媒體",{exact:true}).click();
    await readingStatus.selectOption("completed");
    await queryCatalog(page,manualName);

    const fallback = page.getByRole("button",{name:"改用手動新增",exact:true});
    await expect(fallback).toBeVisible();
    const rect = await fallback.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(320);
    await fallback.click();

    const form = page.locator("#manga-catalog #manga-catalog-manual-form");
    await expect(form).toBeVisible();
    await expect(form.getByRole("textbox",{name:"新增漫畫名稱",exact:true})).toHaveValue(manualName);
    await expect(page.locator("#cross-media-manual, #cross-media-add")).toHaveCount(0);
    await form.getByRole("button",{name:"加入收藏",exact:true}).click();

    const added = collectionTitle(page,manualName);
    await expect(page.locator("#manga-catalog-form")).toBeHidden();
    await expect(page.locator('#manga-catalog-form [name="title"]')).toHaveValue("");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
    await expect(added).toHaveCount(0);
    await expect(search).toHaveValue("不相符的收藏搜尋");
    await expect(readingStatus).toHaveValue("completed");
    await expect(page.getByRole("button",{name:"查看新作品",exact:true})).toBeVisible();
    await page.getByRole("button",{name:"顯示於收藏",exact:true}).click();
    await expect(search).toHaveValue("");
    await expect(readingStatus).toHaveValue("");
    await expect(added).toBeFocused();
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
    const state = await snapshot(page);
    expect(state.works).toHaveLength(1);
    expect(state.works[0].mediaEntries).toHaveLength(1);
    expect(state.works[0].mediaEntries[0]).toMatchObject({mediaType:"manga",title:manualName,currentChapter:0});
    expect(state.anime).toEqual([]);
});

test("linking, deleting and restoring a same-name manual manga preserve its original record and related anime", async ({page,context}) => {
    const release = await prepare(page,context,{library:importedLibrary()});
    const baseline = await snapshot(page);
    await queryCatalog(page,title);
    const results = catalogResults(page);
    const detail = mangaDetail(page,title);
    await results.getByRole("button",{name:"核對同名收藏 " + title,exact:true}).click();
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 12 話");
    await detail.getByRole("button",{name:"關閉詳細資料"}).click();
    const link = results.getByRole("button",{name:"加入來源 " + title,exact:true});
    await answerConfirmation(page,link,true);

    await expect.poll(async () => linkedMedia(await snapshot(page),mangaId)?.anilistMangaId).toBe(aniListId);
    const linked = await snapshot(page);
    expect(linked.works).toHaveLength(1);
    expect(linkedWork(linked).mediaEntries).toHaveLength(2);
    expect(linkedMedia(linked,mangaId)).toMatchObject({
        id:mangaId, title, sourceProvider:"anilist", sourceId:aniListId, anilistMangaId:aniListId,
        currentChapter:12, currentVolume:2, notes, createdAt, lastReadAt
    });
    expect(linkedMedia(linked,animeId)).toEqual(linkedMedia(baseline,animeId));
    expect(linked.anime).toEqual(baseline.anime);
    expect(linked.history).toEqual(baseline.history);

    const cardTitle = collectionTitle(page,title);
    await expect(cardTitle).toBeFocused();
    await expect(page.locator("#manga-catalog-form")).toBeHidden();
    await expect(page.locator('#manga-catalog-form [name="title"]')).toHaveValue("");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();
    await cardTitle.click();
    await expect(detail.locator(".manga-detail-progress")).toContainText("第 12 話");
    await expect(detail.locator('textarea[name="notes"]')).toHaveValue(notes);
    await detail.getByRole("button",{name:"關閉詳細資料"}).click();

    const remove = page.getByRole("button",{name:"刪除漫畫 " + title,exact:true});
    await answerConfirmation(page,remove,false);
    await expect(collectionTitle(page,title)).toBeVisible();
    expect(await snapshot(page)).toEqual(linked);

    await answerConfirmation(page,remove,true);
    await expect(collectionTitle(page,title)).toHaveCount(0);
    let stored = await snapshot(page);
    expect(linkedMedia(stored,mangaId)?.deletedAt).toEqual(expect.any(String));
    expect(linkedMedia(stored,mangaId)).toMatchObject({currentChapter:12,notes,createdAt,lastReadAt});
    expect(linkedMedia(stored,animeId)).toEqual(linkedMedia(baseline,animeId));
    expect(stored.anime).toEqual(baseline.anime);
    expect(stored.history).toEqual(baseline.history);

    const undo = page.locator("#manga-library-feedback").getByRole("button",{name:"復原刪除",exact:true});
    await undo.click();
    await expect(collectionTitle(page,title)).toBeVisible();

    await answerConfirmation(page,remove,true);
    await expect(collectionTitle(page,title)).toHaveCount(0);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await openManga(page);
    await expect(collectionTitle(page,title)).toHaveCount(0);
    await queryCatalog(page,title);
    const restore = results.getByRole("button",{name:"恢復收藏 " + title,exact:true});
    await restore.click();
    await expect.poll(async () => Boolean(linkedMedia(await snapshot(page),mangaId)?.deletedAt)).toBe(false);
    await expect(cardTitle).toBeFocused();
    await expect(page.locator("#manga-catalog-form")).toBeHidden();
    await expect(page.locator('#manga-catalog-form [name="title"]')).toHaveValue("");
    await expect(page.locator("#v11-detail-modal")).toBeHidden();

    stored = await snapshot(page);
    expect(stored.works).toHaveLength(1);
    expect(linkedWork(stored).mediaEntries).toHaveLength(2);
    expect(linkedMedia(stored,mangaId)).toMatchObject({ anilistMangaId:aniListId,currentChapter:12,
        currentVolume:2,notes,createdAt,lastReadAt });
    expect(linkedMedia(stored,animeId)).toEqual(linkedMedia(baseline,animeId));
    expect(stored.anime).toEqual(baseline.anime);
    expect(stored.history).toEqual(baseline.history);
});

test("a stale manga editor cannot change a record deleted in another tab", async ({page,context}) => {
    const release = await prepare(page,context,{library:importedLibrary()});
    const initial = await snapshot(page);
    await collectionTitle(page,title).click();
    const detail = mangaDetail(page,title);
    await detail.getByText("編輯漫畫資料",{exact:true}).click();
    const form = detail.locator(".cross-media-manga-form");
    await expect(form.locator('textarea[name="notes"]')).toHaveValue(notes);
    await form.locator('textarea[name="notes"]').fill("舊分頁尚未儲存的筆記");
    await form.locator('input[name="currentChapter"]').fill("19");

    const removalTab = await context.newPage();
    await removalTab.goto("/Anime/",{waitUntil:"domcontentloaded"});
    await appReady(removalTab,release);
    await openManga(removalTab);
    const remove = removalTab.getByRole("button",{name:"刪除漫畫 " + title,exact:true});
    await answerConfirmation(removalTab,remove,true);
    await expect(collectionTitle(removalTab,title)).toHaveCount(0);
    const deleted = await snapshot(removalTab);
    expect(linkedMedia(deleted,mangaId)).toMatchObject({deletedAt:expect.any(String),currentChapter:12,notes});
    expect(deleted.anime).toEqual(initial.anime);
    expect(deleted.history).toEqual(initial.history);

    await page.bringToFront();
    await form.getByRole("button",{name:"儲存漫畫資料",exact:true}).click();
    await expect(page.getByText("這筆漫畫已刪除或變動，無法儲存。",{exact:true})).toBeVisible();
    expect(await snapshot(page)).toEqual(deleted);
    expect(await snapshot(removalTab)).toEqual(deleted);
});
