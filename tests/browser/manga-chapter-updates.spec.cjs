"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { migrateWorks } = require("../../releases/series-storage-integration-21/v11-core.js");

const worksKey = "anime_tracker_works_v1";
const historyKey = "manga_read_history_v1";
const animeKey = "anime_list_v8_8";
const cacheKey = "anime_tracker_manga_chapter_cache_v1";
const time = "2026-10-04T12:00:00.000Z";
const refreshInterval = 5 * 60 * 60 * 1000;

const onePiece = { id:"30013", title:"航海王", currentChapter:88, notes:"保留本機閱讀筆記" };
const frieren = { id:"118586", title:"葬送的芙莉蓮", currentChapter:14 };
const manual = { id:"777777", title:"手動加入的漫畫", currentChapter:7 };
const finished = { id:"53390", title:"進擊的巨人", currentChapter:139 };
const deleted = { id:"120760", title:"怪獸8號", currentChapter:20 };

function makeWork(manga, { fromAniList = true, ...overrides } = {}) {
    const media = {
        id:fromAniList ? "manga-" + manga.id : manga.id,
        mediaType:"manga", title:manga.title, currentChapter:manga.currentChapter, totalChapters:null,
        status:"releasing", readingStatus:"reading", notes:manga.notes || "", createdAt:time, updatedAt:time,
        ...(fromAniList ? {
            sourceProvider:"anilist", sourceId:manga.id, anilistMangaId:manga.id, sourceFormat:"MANGA",
            sourceUrl:"https://anilist.co/manga/" + manga.id, dataSource:"AniList"
        } : {}),
        ...overrides
    };
    return { workId:"work-" + manga.id, title:manga.title, createdAt:time, updatedAt:time, mediaEntries:[media] };
}

function seedLibrary(page, seed, history) {
    return page.evaluate(({ works, history, worksKey, historyKey, animeKey }) => {
        // Seed the isolated preview origin once, before the app reads the imported collection.
        localStorage.setItem(worksKey,JSON.stringify(works));
        localStorage.setItem(historyKey,JSON.stringify(history));
        localStorage.setItem(animeKey,"[]");
    },{ works:migrateWorks([],seed),history,worksKey,historyKey,animeKey });
}

function snapshot(page) {
    return page.evaluate(({ worksKey,historyKey,animeKey,cacheKey }) => ({
        works:localStorage.getItem(worksKey),
        history:localStorage.getItem(historyKey),
        anime:localStorage.getItem(animeKey),
        localStorageChapterCache:localStorage.getItem(cacheKey)
    }),{ worksKey,historyKey,animeKey,cacheKey });
}

function chapterCache(page) {
    return page.evaluate(name => new Promise(resolve => {
        const open = indexedDB.open(name);
        open.onupgradeneeded = () => open.transaction.abort();
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains("cache")) {
                db.close();
                resolve(null);
                return;
            }
            const transaction = db.transaction("cache","readonly");
            const get = transaction.objectStore("cache").get("current");
            get.onsuccess = () => resolve(get.result || null);
            get.onerror = () => resolve(null);
            transaction.oncomplete = transaction.onabort = () => db.close();
        };
    }),cacheKey);
}

async function openManga(page) {
    await page.locator('[data-v11-page="manga"]').click();
    await expect(page.locator("#cross-media-list")).toBeVisible();
}

function card(page, manga) {
    return page.locator("#cross-media-list .manga-card")
        .filter({ has:page.getByRole("button",{ name:manga.title,exact:true }) });
}

function published(page, manga) {
    return card(page,manga).locator(".manga-card-published");
}

function seenRequests(calls) {
    return calls.map(({method,id}) => method + " " + id).sort();
}

async function startPreview(page, context, seed, replies) {
    const calls = [];
    await context.exposeBinding("mangaBakaFixture", (_source, id, method) => {
        calls.push({id,method});
        if (!Object.hasOwn(replies,id)) throw Error("Unexpected MangaBaka query: " + method + " " + id);
        return replies[id];
    });
    await context.addInitScript(() => {
        if (location.pathname !== "/Anime/") return;
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = async (input, options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin !== "https://api.mangabaka.org") return fetchOriginal(input,options);
            const match = /^\/v1\/source\/anilist\/(\d+)\/?$/u.exec(url.pathname);
            if (!match) throw Error("Unexpected MangaBaka path: " + url.pathname);
            const id = match[1];
            const method = options?.method || (input instanceof Request ? input.method : "GET");
            const reply = await window.mangaBakaFixture(id,method);
            if (reply.status) return Response.json({ message:"Synthetic MangaBaka outage" },{ status:reply.status });
            return Response.json({ status:200, data:{ series:[{
                id:reply.seriesId, type:"manga", status:"releasing", total_chapters:String(reply.chapters),
                source:{ anilist:{ id:Number(id) } }
            }] } });
        };
    });

    const preview = await page.goto("/",{ waitUntil:"domcontentloaded" });
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{ timeout:55_000 });
    const history = [{
        id:"older-reading-event", workId:"work-" + onePiece.id, mediaId:"manga-" + onePiece.id,
        deltaChapters:2, deltaVolumes:0, timestamp:time
    }];
    await seedLibrary(page,seed,history);
    const baseline = await snapshot(page);
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    return { release,calls,baseline };
}

async function reopenManga(page, release) {
    await page.reload({ waitUntil:"domcontentloaded" });
    await appReady(page,release);
    await openManga(page);
}

test("ongoing AniList manga show published chapters in the card and detail without changing reading data", async ({page,context}) => {
    const recent = new Date().toISOString();
    const { release,calls,baseline } = await startPreview(page,context,[
        makeWork(onePiece),
        makeWork(frieren),
        makeWork(manual,{ fromAniList:false }),
        makeWork(finished,{ status:"finished", totalChapters:139 }),
        makeWork(deleted,{ deletedAt:recent })
    ],{
        [onePiece.id]:{ seriesId:377, chapters:1201 },
        [frieren.id]:{ seriesId:5927, chapters:145 }
    });

    await openManga(page);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");
    await expect(published(page,frieren)).toContainText("已出 145 話");
    await expect.poll(async () => (await chapterCache(page))?.entries?.["anilist:118586"]?.publishedChapters).toBe(145);
    await expect(card(page,manual)).toBeVisible();
    await expect(card(page,finished)).toBeVisible();
    await expect(card(page,deleted)).toHaveCount(0);
    const expectedRequests = ["GET 118586","GET 30013"];
    expect(seenRequests(calls)).toEqual(expectedRequests);

    await card(page,onePiece).getByRole("button",{ name:onePiece.title,exact:true }).click();
    const detail = page.getByRole("dialog",{ name:onePiece.title });
    await expect(detail.locator(".manga-card-published")).toContainText("已出 1201 話");
    await expect(detail.getByRole("link",{ name:/MangaBaka/iu })).toHaveAttribute("href",/^https:\/\/mangabaka\.org\/.+/u);
    await expect(detail.locator(".manga-detail-progress")).toHaveText("第 88 話");
    await expect(detail.locator('textarea[name="notes"]')).toHaveValue(onePiece.notes);
    expect(await snapshot(page)).toEqual(baseline);

    await reopenManga(page,release);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");
    await expect(published(page,frieren)).toContainText("已出 145 話");

    const second = await context.newPage();
    await second.goto("/Anime/",{ waitUntil:"domcontentloaded" });
    await appReady(second,release);
    await openManga(second);
    await expect(published(second,onePiece)).toContainText("已出 1201 話");
    expect(seenRequests(calls)).toEqual(expectedRequests);
    expect(await snapshot(second)).toEqual(baseline);
});

test.describe("Manga scheduling in Taipei", () => {
    test.use({timezoneId:"Asia/Taipei"});

    test("only a future custom date is shown and editing a wall-clock date preserves the instant", async ({page,context}) => {
        const lastChapterAt = "2026-10-04T19:35:00.000Z";
        const nextChapterAt = "2032-06-14T17:35:00.000Z";
        const updatedNextChapterAt = "2032-06-14T19:15:00.000Z";
        await page.clock.setSystemTime(new Date("2026-12-12T00:00:00.000Z"));
        const { release,calls } = await startPreview(page,context,[
            makeWork(onePiece,{fromAniList:false,lastChapterAt,nextChapterAt}),
            makeWork(frieren,{fromAniList:false,nextChapterAt:"2026-11-10T00:00:00.000Z"}),
            makeWork(manual,{fromAniList:false})
        ],{});
        await openManga(page);
        const custom = card(page,onePiece).locator(".manga-card-next");
        await expect(custom).toContainText("自訂");
        await expect(custom.locator("time")).toBeVisible();
        await expect(custom.locator("time")).toHaveAttribute("datetime",nextChapterAt);
        for (const manga of [frieren,manual]) {
            const unknown = card(page,manga).locator(".manga-card-next");
            await expect(unknown).toHaveText("下一話時間未確認");
            await expect(unknown.locator("time")).toHaveCount(0);
        }

        await card(page,onePiece).getByRole("button",{name:onePiece.title,exact:true}).click();
        const detail = page.getByRole("dialog",{name:onePiece.title,exact:true});
        await detail.getByText("編輯漫畫資料",{exact:true}).click();
        const previous = detail.locator('input[name="lastChapterAt"]');
        const next = detail.locator('input[name="nextChapterAt"]');
        await expect(previous).toHaveValue("2026-10-05T03:35");
        await expect(next).toHaveValue("2032-06-15T01:35");
        await next.fill("2032-06-15T03:15");
        await detail.getByRole("button",{name:"儲存漫畫資料",exact:true}).click();
        await expect.poll(async () => JSON.parse((await snapshot(page)).works)
            .find(work => work.workId === "work-" + onePiece.id).mediaEntries[0])
            .toMatchObject({lastChapterAt,nextChapterAt:updatedNextChapterAt});

        await reopenManga(page,release);
        await expect(custom.locator("time")).toHaveAttribute("datetime",updatedNextChapterAt);
        await card(page,onePiece).getByRole("button",{name:onePiece.title,exact:true}).click();
        await detail.getByText("編輯漫畫資料",{exact:true}).click();
        await expect(previous).toHaveValue("2026-10-05T03:35");
        await expect(next).toHaveValue("2032-06-15T03:15");
        expect(calls).toEqual([]);
    });
});

test("refreshes a stale published count and preserves the last good value after outage and offline reopen", async ({page,context}) => {
    const started = Date.now();
    await page.clock.setSystemTime(started);
    const replies = { [onePiece.id]:{ seriesId:377, chapters:1200 } };
    const { release,calls,baseline } = await startPreview(page,context,[makeWork(onePiece)],replies);
    await openManga(page);
    await expect(published(page,onePiece)).toContainText("已出 1200 話");
    await expect.poll(async () => (await chapterCache(page))?.entries?.["anilist:30013"]?.publishedChapters).toBe(1200);

    replies[onePiece.id] = { seriesId:377, chapters:1201 };
    await page.clock.setSystemTime(started + refreshInterval);
    await reopenManga(page,release);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");
    await expect.poll(() => seenRequests(calls)).toEqual(["GET 30013","GET 30013"]);
    await expect.poll(async () => (await chapterCache(page))?.entries?.["anilist:30013"]?.publishedChapters).toBe(1201);

    replies[onePiece.id] = { status:503 };
    await page.clock.setSystemTime(started + 2 * refreshInterval);
    await reopenManga(page,release);
    await expect.poll(async () => (await chapterCache(page))?.retryAt || 0)
        .toBeGreaterThan(started + 2 * refreshInterval);
    expect(seenRequests(calls)).toEqual(["GET 30013","GET 30013","GET 30013"]);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");

    await context.setOffline(true);
    await page.clock.setSystemTime(started + 3 * refreshInterval);
    await reopenManga(page,release);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");
    expect(seenRequests(calls)).toEqual(["GET 30013","GET 30013","GET 30013"]);
    expect(await snapshot(page)).toEqual(baseline);
});

test("clears a cached published count after MangaBaka returns 404", async ({page,context}) => {
    const started = Date.now();
    await page.clock.setSystemTime(started);
    const replies = { [onePiece.id]:{ seriesId:377, chapters:1201 } };
    const { release,calls,baseline } = await startPreview(page,context,[makeWork(onePiece)],replies);
    await openManga(page);
    await expect(published(page,onePiece)).toContainText("已出 1201 話");
    await expect.poll(async () => (await chapterCache(page))?.entries?.["anilist:30013"]?.publishedChapters).toBe(1201);

    replies[onePiece.id] = { status:404 };
    await page.clock.setSystemTime(started + refreshInterval);
    await reopenManga(page,release);
    await expect.poll(() => seenRequests(calls)).toEqual(["GET 30013","GET 30013"]);
    await expect(published(page,onePiece)).toBeHidden();
    await expect.poll(async () => (await chapterCache(page))?.entries?.["anilist:30013"])
        .toEqual({nextCheck:expect.any(Number)});

    await card(page,onePiece).getByRole("button",{ name:onePiece.title,exact:true }).click();
    const detail = page.getByRole("dialog",{ name:onePiece.title });
    await expect(detail.locator(".manga-card-published")).toHaveText("最新話數未確認");
    await expect(detail.getByRole("link",{ name:/MangaBaka/iu })).toHaveCount(0);
    await expect(detail.locator(".manga-detail-progress")).toHaveText("第 88 話");
    await expect(detail.locator('textarea[name="notes"]')).toHaveValue(onePiece.notes);

    await context.setOffline(true);
    await reopenManga(page,release);
    await expect(card(page,onePiece)).toBeVisible();
    await expect(published(page,onePiece)).toBeHidden();
    expect(seenRequests(calls)).toEqual(["GET 30013","GET 30013"]);
    expect(await snapshot(page)).toEqual(baseline);
});
