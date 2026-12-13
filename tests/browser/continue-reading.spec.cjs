"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const V = require(require("../release-path.cjs")("v11-core.js"));

const keys = { anime:V.STORAGE_KEY,works:V.WORKS_KEY,history:V.MANGA_HISTORY_KEY };
const created = "2026-11-01T08:00:00.000Z";
const firstRead = "2026-12-12T08:00:00.000Z";
const lastRead = "2026-12-13T08:00:00.000Z";

function library() {
    const anime = [V.migrateAnime({id:"qa-active-anime",title:"藥師少女的獨語",category:"watching",currentEpisode:3,
        totalEpisodes:24,lastWatchedAt:lastRead,createdAt:created,updatedAt:lastRead})];
    const manga = (id,title,fields = {}) => V.createStandaloneWork("manga",{
        id,workId:`work-${id}`,title,currentChapter:5,readingStatus:"reading",lastReadAt:firstRead,...fields
    },created);
    const former = manga("former","鋼之鍊金術師",{lastReadAt:null,readingStatus:"planning",currentChapter:7});
    const linked = V.migrateWorks(anime,[{
        workId:"work-linked",title:"葬送的芙莉蓮",createdAt:created,updatedAt:firstRead,
        mediaEntries:[{...anime[0],mediaType:"anime"},{id:"linked",mediaType:"manga",title:"葬送的芙莉蓮",
            currentChapter:3,totalChapters:12,readingStatus:"reading",lastReadAt:firstRead,notes:"已存的筆記",createdAt:created,
            sourceProvider:"anilist",sourceId:"118586",sourceUrl:"https://anilist.co/manga/118586",sourceFormat:"MANGA",anilistMangaId:"118586"}]
    }],created);
    const works = [...linked,former,
        manga("unstarted","等待開讀",{currentChapter:0}),
        manga("finished","已讀完的漫畫",{currentChapter:10,totalChapters:10}),
        manga("paused","暫停的漫畫",{readingStatus:"paused"}),
        manga("removed","已刪除的漫畫",{deletedAt:lastRead}),
        {...manga("removed-work","已刪除的作品"),deletedAt:lastRead},
        manga("duplicate","重複的漫畫"),
        {...manga("duplicate","另一筆重複漫畫"),workId:"work-distinct-duplicate"}
    ];
    const history = [
        {id:"history-linked",workId:"work-linked",mediaId:"linked",deltaChapters:3,deltaVolumes:0,timestamp:firstRead},
        {id:"history-former",workId:former.workId,mediaId:"former",deltaChapters:7,deltaVolumes:0,timestamp:lastRead},
        {id:"history-unstarted",workId:"work-unstarted",mediaId:"unstarted",deltaChapters:1,deltaVolumes:0,timestamp:lastRead}
    ];
    return {anime,works,history};
}

async function openFixture(page, context) {
    await context.addInitScript(() => {
        if (location.pathname !== "/Anime/") return;
        const request = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin !== location.origin) return Promise.resolve(Response.json({}, {status:404}));
            return request(input,options);
        };
    });
    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    await page.evaluate(({keys,fixture}) => {
        for (const [name,key] of Object.entries(keys)) localStorage.setItem(key,JSON.stringify(fixture[name]));
    },{keys,fixture:library()});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    await page.locator('[data-v11-page="currently-watching"]').click();
    await expect(page.getByRole("heading",{name:"正在讀的漫畫"})).toBeVisible();
    return release;
}

async function snapshot(page) {
    return page.evaluate(keys => Object.fromEntries(Object.entries(keys).map(([name,key]) =>
        [name,JSON.parse(localStorage.getItem(key) || "[]")])),keys);
}

function rawSnapshot(page) {
    return page.evaluate(keys => Object.fromEntries(Object.entries(keys).map(([name,key]) => [name,localStorage.getItem(key)])),keys);
}

function updateStoredManga(page,changes) {
    return page.evaluate(({key,changes}) => {
        const works = JSON.parse(localStorage.getItem(key));
        const entry = works.find(work => work.workId === "work-linked").mediaEntries.find(item => item.id === "linked");
        Object.assign(entry,changes);
        localStorage.setItem(key,JSON.stringify(works));
    },{key:keys.works,changes});
}

test("currently watching offers recent manga and offline +1 still records one reading event", async ({page,context}) => {
    const release = await openFixture(page,context);
    const list = page.getByRole("region",{name:"正在讀的漫畫"});
    await expect(page.locator("#v11-currently-list")).toContainText("藥師少女的獨語");
    await expect(list.locator(".cross-media-title button")).toHaveText(["鋼之鍊金術師","葬送的芙莉蓮"]);
    const card = list.getByRole("article").filter({hasText:"葬送的芙莉蓮"});
    await expect(card).toContainText("第 3／12 話");
    const before = await snapshot(page);

    await context.setOffline(true);
    await card.getByRole("button",{name:"葬送的芙莉蓮 +1 話"}).click();
    await expect(card).toContainText("第 4／12 話");
    const after = await snapshot(page);
    expect(after.anime).toEqual(before.anime);
    expect(after.history.slice(0,-1)).toEqual(before.history);
    expect(after.history.at(-1)).toMatchObject({workId:"work-linked",mediaId:"linked",deltaChapters:1,deltaVolumes:0});
    expect(after.works.find(work => work.workId === "work-linked").mediaEntries.find(entry => entry.id === "linked"))
        .toMatchObject({currentChapter:4,notes:"已存的筆記"});

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await page.locator('[data-v11-page="currently-watching"]').click();
    await expect(card).toContainText("第 4／12 話");
    await card.getByRole("button",{name:"葬送的芙莉蓮",exact:true}).click();
    await expect(page.getByRole("dialog",{name:"葬送的芙莉蓮"})).toBeVisible();
});

test("stale currently watching controls refuse deleted manga after acquiring the storage lock", async ({page,context}) => {
    await openFixture(page,context);
    const list = page.getByRole("region",{name:"正在讀的漫畫"});
    const button = list.getByRole("button",{name:"葬送的芙莉蓮 +1 話"});
    await expect(button).toBeVisible();
    const before = await snapshot(page);
    await page.evaluate(({key,deletedAt}) => {
        const works = JSON.parse(localStorage.getItem(key));
        const manga = works.find(work => work.workId === "work-linked").mediaEntries.find(entry => entry.id === "linked");
        manga.deletedAt = deletedAt;
        localStorage.setItem(key,JSON.stringify(works));
    },{key:keys.works,deletedAt:lastRead});

    await button.click();
    await expect(button).toHaveCount(0);
    const after = await snapshot(page);
    expect(after.history).toEqual(before.history);
    expect(after.works.find(work => work.workId === "work-linked").mediaEntries.find(entry => entry.id === "linked"))
        .toMatchObject({deletedAt:lastRead,currentChapter:3});
});

test("old controls cannot update different manga identity or a restored lifecycle with the same local IDs", async ({page,context}) => {
    await openFixture(page,context);
    const list = page.getByRole("region",{name:"正在讀的漫畫"});
    const old = list.getByRole("button",{name:"葬送的芙莉蓮 +1 話"});
    await expect(old).toBeVisible();

    await updateStoredManga(page,{title:"不同漫畫",sourceId:"188001",sourceUrl:"https://anilist.co/manga/188001",anilistMangaId:"188001",currentChapter:8});
    const rebound = await rawSnapshot(page);
    await old.click();
    const changed = list.getByRole("button",{name:"不同漫畫 +1 話"});
    await expect(changed).toBeVisible();
    expect(await rawSnapshot(page)).toEqual(rebound);

    await updateStoredManga(page,{deletedAt:null,mangaRestoredFromDeletedAt:firstRead,mangaRestoredAt:lastRead,currentChapter:9});
    const restored = await rawSnapshot(page);
    await changed.click();
    await expect(list.getByRole("article").filter({hasText:"不同漫畫"})).toContainText("第 9／12 話");
    expect(await rawSnapshot(page)).toEqual(restored);

    await updateStoredManga(page,{currentChapter:10,updatedAt:lastRead});
    await changed.click();
    await expect(list.getByRole("article").filter({hasText:"不同漫畫"})).toContainText("第 11／12 話");
    const logged = await snapshot(page);
    expect(logged.history).toHaveLength(JSON.parse(restored.history).length + 1);
    expect(logged.history.at(-1)).toMatchObject({workId:"work-linked",mediaId:"linked",deltaChapters:1,deltaVolumes:0});
});

test("a second-key quota failure rolls back manga and reading history, including offline reload", async ({page,context}) => {
    const release = await openFixture(page,context);
    const list = page.getByRole("region",{name:"正在讀的漫畫"});
    const card = list.getByRole("article").filter({hasText:"葬送的芙莉蓮"});
    const before = await rawSnapshot(page);
    await page.evaluate(keys => {
        const write = Storage.prototype.setItem;
        window.qaReadingWriteAttempts = [];
        Storage.prototype.setItem = function(key,value) {
            if (this === localStorage && [keys.works,keys.history].includes(key)) {
                window.qaReadingWriteAttempts.push(key);
                if (key === keys.history) throw new DOMException("simulated reading history quota","QuotaExceededError");
            }
            return write.call(this,key,value);
        };
    },keys);
    await context.setOffline(true);
    await card.getByRole("button",{name:"葬送的芙莉蓮 +1 話"}).click();
    await expect(page.getByText("閱讀進度尚未儲存，請稍後再試。",{exact:true})).toBeVisible();
    expect(await page.evaluate(() => window.qaReadingWriteAttempts)).toEqual([keys.works,keys.history,keys.works]);
    expect(await rawSnapshot(page)).toEqual(before);
    await expect(card).toContainText("第 3／12 話");

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await page.locator('[data-v11-page="currently-watching"]').click();
    await expect(card).toContainText("第 3／12 話");
    expect(await rawSnapshot(page)).toEqual(before);
});
