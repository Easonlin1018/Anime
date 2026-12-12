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
    const legacy = await snapshot(page);
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    const { works:legacyWorks,...legacyRest } = legacy;
    const expectedWorks = JSON.parse(legacyWorks);
    for (const work of expectedWorks) {
        for (const entry of work.mediaEntries) {
            if (entry.mediaType === "manga" && Number(release.split("-").at(-1)) >= 27) entry.nextChapterDate ??= null;
        }
    }
    let baseline;
    await expect.poll(async () => {
        baseline = await snapshot(page);
        return JSON.parse(baseline.works);
    }).toEqual(expectedWorks);
    const { works:currentWorks,...currentRest } = baseline;
    expect(currentRest).toEqual(legacyRest);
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

    const scheduleButton = (page,manga) => card(page,manga).getByRole("button",{name:"設定下一話時間 " + manga.title,exact:true});
    const scheduleDialog = page => page.getByRole("dialog",{name:"下一話時間",exact:true});
    async function pressScheduleButton(page, name) {
        const button = scheduleDialog(page).getByRole("button",{name,exact:true});
        if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await button.tap();
        else await button.click();
    }
    async function fillDate(page, day, time = "") {
        const dialog = scheduleDialog(page);
        const clock = dialog.getByLabel("時間（可留空）",{exact:true});
        if (time) await clock.fill(time);
        else if (await clock.inputValue()) await pressScheduleButton(page,"清除日期");
        await dialog.getByLabel("日期",{exact:true}).fill(day);
        await expect(clock).toHaveValue(time);
        await pressScheduleButton(page,"儲存時間");
    }
    async function openSecondary(page,name) {
        const button = page.locator('[data-v11-page="' + name + '"]');
        if (!await button.isVisible()) await page.locator(".app-nav-secondary > summary").click();
        await button.click();
    }
    async function savedEntry(page,manga) {
        return JSON.parse((await snapshot(page)).works)
            .find(work => work.workId === "work-" + manga.id).mediaEntries[0];
    }

    test("card schedule keeps an exact local time and displays expired plans without claiming a release", async ({page,context}) => {
        const lastChapterAt = "2026-10-04T19:35:00.000Z";
        const nextChapterAt = "2032-06-14T17:35:23.000Z";
        const updatedNextChapterAt = "2032-06-14T19:15:00.000Z";
        await page.clock.setSystemTime(new Date("2026-12-12T00:00:00.000Z"));
        const { release,calls } = await startPreview(page,context,[
            makeWork(onePiece,{fromAniList:false,lastChapterAt,nextChapterAt}),
            makeWork(frieren,{fromAniList:false,nextChapterAt:"2026-11-10T00:00:00.000Z",reminderEnabled:true}),
            makeWork(manual,{fromAniList:false})
        ],{});
        await openManga(page);
        const custom = card(page,onePiece).locator(".manga-card-next");
        await expect(custom).toContainText("自訂");
        await expect(custom.locator("time")).toHaveAttribute("datetime",nextChapterAt);
        await expect(scheduleButton(page,frieren)).toContainText(/已過.*更新待確認/u);
        await expect(scheduleButton(page,frieren)).not.toContainText("已更新但未閱讀");
        await expect(scheduleButton(page,manual)).toContainText("下一話時間未確認");

        await scheduleButton(page,onePiece).click();
        const dialog = scheduleDialog(page);
        await expect(dialog.getByLabel("日期",{exact:true})).toHaveValue("2032-06-15");
        await expect(dialog.getByLabel("時間（可留空）",{exact:true})).toHaveValue("01:35");
        await dialog.getByRole("checkbox",{name:"加入提醒中心"}).check();
        await dialog.getByRole("button",{name:"儲存時間",exact:true}).click();
        await expect(dialog).toBeHidden();
        await expect.poll(async () => (await savedEntry(page,onePiece)).nextChapterAt).toBe(nextChapterAt);
        await expect(scheduleButton(page,onePiece)).toBeFocused();
        await scheduleButton(page,onePiece).click();
        await fillDate(page,"2032-06-15","03:15");
        await expect(dialog).toBeHidden();
        await expect.poll(() => savedEntry(page,onePiece)).toMatchObject({
            lastChapterAt,nextChapterAt:updatedNextChapterAt,currentChapter:onePiece.currentChapter,notes:onePiece.notes
        });

        await reopenManga(page,release);
        await expect(custom.locator("time")).toHaveAttribute("datetime",updatedNextChapterAt);
        await card(page,onePiece).getByRole("button",{name:onePiece.title,exact:true}).click();
        const detail = page.getByRole("dialog",{name:onePiece.title,exact:true});
        await detail.getByText("編輯漫畫資料",{exact:true}).click();
        await expect(detail.locator('input[name="lastChapterAt"]')).toHaveValue("2026-10-05T03:35");
        await detail.getByRole("button",{name:"設定下一話時間 " + onePiece.title,exact:true}).click();
        await expect(dialog.getByLabel("時間（可留空）",{exact:true})).toHaveValue("03:15");
        await dialog.getByRole("button",{name:"關閉",exact:true}).click();
        await expect(detail).toBeVisible();
        expect(calls).toEqual([]);
    });

    test("a date-only schedule appears on the local calendar and in reminders without a fake time", async ({page,context}) => {
        await page.clock.setSystemTime(new Date("2026-12-12T15:30:00.000Z"));
        const {release,baseline} = await startPreview(page,context,[
            makeWork(onePiece,{fromAniList:false}),makeWork(deleted,{fromAniList:false,category:"_deleted",
                nextChapterAt:"2026-12-13T00:00:00.000Z",reminderEnabled:true})
        ],{});
        await openManga(page);
        await scheduleButton(page,onePiece).click();
        await scheduleDialog(page).getByRole("checkbox",{name:"加入提醒中心"}).check();
        await fillDate(page,"2026-12-13");
        await expect(scheduleDialog(page)).toBeHidden();
        await expect(scheduleButton(page,onePiece)).toContainText("明天");
        await expect(scheduleButton(page,onePiece)).toContainText("時間待定");
        await expect(scheduleButton(page,onePiece).locator("time")).toHaveAttribute("datetime","2026-12-13");
        await expect.poll(() => savedEntry(page,onePiece)).toMatchObject({
            nextChapterAt:null,nextChapterDate:"2026-12-13",reminderEnabled:true
        });

        await openSecondary(page,"reminders");
        const reminder = page.locator("#v11-reminders");
        await expect(reminder).toContainText("明天");
        await expect(reminder).not.toContainText(deleted.title);
        await openSecondary(page,"planner");
        const day = page.locator('.v11-day[data-calendar-day="2026-12-13"]');
        await expect(day).toContainText(onePiece.title);
        await expect(page.locator('.v11-day[data-calendar-day="2026-12-12"]')).not.toContainText(onePiece.title);
        await day.getByRole("button",{name:"設定下一話時間 " + onePiece.title,exact:true}).click();
        await expect(page.locator("#v11-day-items")).toContainText(onePiece.title);
        await expect(scheduleDialog(page).getByLabel("日期",{exact:true})).toHaveValue("2026-12-13");
        await expect(scheduleDialog(page).getByLabel("時間（可留空）",{exact:true})).toHaveValue("");
        await scheduleDialog(page).getByRole("button",{name:"關閉",exact:true}).click();

        await page.clock.setSystemTime(new Date("2026-12-13T16:01:00.000Z"));
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(day).not.toContainText(onePiece.title);
        await expect(page.locator("#v11-day-items")).not.toContainText(onePiece.title);
        await context.setOffline(true);
        await reopenManga(page,release);
        await expect(scheduleButton(page,onePiece)).toContainText(/已過.*更新待確認/u);
        await scheduleButton(page,onePiece).click();
        await pressScheduleButton(page,"清除日期");
        await expect(scheduleDialog(page).getByLabel("日期",{exact:true})).toHaveValue("");
        await pressScheduleButton(page,"儲存時間");
        await expect(scheduleDialog(page)).toBeHidden();
        await expect(scheduleButton(page,onePiece)).toContainText("下一話時間未確認");
        await expect.poll(() => savedEntry(page,onePiece)).toMatchObject({
            nextChapterAt:null,nextChapterDate:null,currentChapter:onePiece.currentChapter,notes:onePiece.notes
        });
        expect((await snapshot(page)).history).toBe(baseline.history);
    });

    test("saving a schedule keeps newer reading progress and rejects a newer schedule from another tab", async ({page,context}) => {
        const {release,baseline} = await startPreview(page,context,[makeWork(onePiece,{fromAniList:false})],{});
        await openManga(page);
        await scheduleButton(page,onePiece).click();
        const other = await context.newPage();
        await other.goto(page.url());
        await appReady(other,release);
        await openManga(other);
        await card(other,onePiece).getByRole("button",{name:"+1 話",exact:true}).click();
        await expect(card(other,onePiece).locator(".manga-card-progress")).toContainText("第 89 話");
        await fillDate(page,"2032-06-15","03:15");
        await expect(scheduleDialog(page)).toBeHidden();
        await expect.poll(() => savedEntry(page,onePiece)).toMatchObject({
            currentChapter:89,notes:onePiece.notes,nextChapterAt:"2032-06-14T19:15:00.000Z"
        });

        await scheduleButton(page,onePiece).click();
        await scheduleButton(other,onePiece).click();
        await fillDate(other,"2032-06-16");
        await expect(scheduleDialog(other)).toBeHidden();
        await fillDate(page,"2032-06-17");
        await expect(scheduleDialog(page).getByRole("alert")).toContainText("這筆排程已在其他地方變更");
        await expect.poll(() => savedEntry(page,onePiece)).toMatchObject({
            currentChapter:89,notes:onePiece.notes,nextChapterAt:null,nextChapterDate:"2032-06-16"
        });
        expect(JSON.parse((await snapshot(page)).history)).toHaveLength(JSON.parse(baseline.history).length + 1);
        await other.close();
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
