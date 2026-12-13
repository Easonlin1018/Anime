"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { migrateWorks, parseMangaPublisherSchedules } = require(require("../release-path.cjs")("v11-core.js"));
const catalog = require("../../manga-next-chapter-schedules.json");
const historicalFeed = require("../fixtures/manga-publisher-schedule-dec2026.json");

const date = "2026-12-13T09:00:00.000Z";
const title = "FAIRY TAIL: 100 YEARS QUEST";
const note = "保留我的閱讀筆記";
const officialUrl = "https://kmanga.kodansha.com/title/10027/episode/369932";
const feedPath = "/Anime/manga-next-chapter-schedules.json";
const vaultKey = "manga-publisher-schedule-catalog-v1";
const keys = ["anime_tracker_works_v1","manga_read_history_v1","anime_list_v8_8"];

test.use({ timezoneId:"Asia/Taipei" });

function work(id, provider = "anilist") {
    return {workId:"work-" + id,title,createdAt:date,updatedAt:date,mediaEntries:[{
        id:"manga-" + id,title,mediaType:"manga",status:"releasing",readingStatus:"reading",
        sourceProvider:provider,sourceId:id,anilistMangaId:"103255",sourceFormat:"MANGA",
        sourceUrl:provider === "anilist" ? "https://anilist.co/manga/" + id : "https://www.wikidata.org/wiki/" + id,
        currentChapter:42,currentVolume:7,notes:note,createdAt:date,updatedAt:date
    }]};
}

async function openPage(page, name) {
    const button = page.locator('[data-v11-page="' + name + '"]');
    if (!await button.isVisible()) await page.locator(".app-nav-secondary > summary").click();
    await button.click();
}

async function storage(page) {
    return page.evaluate(keys => keys.map(key => localStorage.getItem(key)),keys);
}

async function press(page, locator) {
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await locator.tap();
    else await locator.click();
}

test("preview serves the current publisher catalog at the same app origin", async ({request}) => {
    const response = await request.get(feedPath);
    expect(response.ok()).toBe(true);
    const supplied = await response.json();
    expect(supplied).toEqual(catalog);
    expect(parseMangaPublisherSchedules(supplied)).not.toBeNull();
});

test("verified publisher calendar appears online and offline while manual reading data stays intact", async ({page,context}) => {
    await page.addInitScript(path => {
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = (input, options) => {
            const target = new URL(input instanceof Request ? input.url : input,location.href);
            if (target.pathname === path) {
                window.publisherScheduleRequestMode = {origin:target.origin,mode:options.mode,credentials:options.credentials,redirect:options.redirect};
            }
            return fetchOriginal(input,options);
        };
    },feedPath);
    // Replay an actual historic notice so catalog edits don’t invalidate the dated browser regression.
    await context.route("**" + feedPath,route => route.fulfill({json:historicalFeed}));
    await page.clock.setSystemTime(new Date(date));
    const preview = await page.goto("/");
    expect(preview.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    const history = [{id:"reading-before-schedule",workId:"work-103255",mediaId:"manga-103255",
        deltaChapters:2,deltaVolumes:0,timestamp:date}];
    const rows = migrateWorks([], [work("103255"), work("Q42","wikidata")]);
    await page.evaluate(({keys,rows,history}) => {
        [rows,history,[]].forEach((value,index) => localStorage.setItem(keys[index],JSON.stringify(value)));
    },{keys,rows,history});
    const feedFetch = page.waitForResponse(response => new URL(response.url()).pathname === feedPath && response.ok());
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    const response = await feedFetch;
    expect(await page.evaluate(() => window.publisherScheduleRequestMode)).toEqual({
        origin:new URL(page.url()).origin,mode:"same-origin",credentials:"same-origin",redirect:"error"
    });
    expect((await response.json()).records).toEqual(expect.arrayContaining([expect.objectContaining({
        manga:{provider:"anilist",id:"103255"},nextChapterDate:"2026-12-22"
    })]));
    await openPage(page,"manga");

    const list = page.locator("#cross-media-list");
    const trackedButton = list.locator('[data-manga-schedule="manga-103255"]');
    const unverifiedButton = list.locator('[data-manga-schedule="manga-Q42"]');
    const trackedCard = list.locator(".manga-card").filter({has:page.locator('[data-manga-schedule="manga-103255"]')});
    const article = trackedCard.getByRole("link",{name:"出版方公告"});
    const baseline = await storage(page);
    expect(JSON.parse(baseline[0])[0].mediaEntries[0]).toMatchObject({
        currentChapter:42,currentVolume:7,notes:note,nextChapterDate:null,nextChapterAt:null
    });
    expect(JSON.parse(baseline[1])).toEqual(history);
    await expect(trackedButton).toContainText("K MANGA 英文版");
    await expect(trackedButton.locator("time")).toHaveAttribute("datetime","2026-12-22");
    await expect(article).toHaveAttribute("href",officialUrl);
    await expect(unverifiedButton).toContainText("下一話時間未確認");
    expect(await storage(page)).toEqual(baseline);
    await expect.poll(() => page.evaluate(key => window.animeStorageVault.get(key),vaultKey)).toMatchObject({schemaVersion:1});

    await trackedCard.getByRole("button",{name:title,exact:true}).click();
    const detail = page.getByRole("dialog",{name:title,exact:true});
    await expect(detail.getByRole("link",{name:"出版方公告"})).toHaveAttribute("href",officialUrl);
    await expect(detail.locator(".manga-detail-progress")).toHaveText("第 42 話");
    await expect(detail.locator('textarea[name="notes"]')).toHaveValue(note);
    await detail.getByRole("button",{name:"關閉詳細資料",exact:true}).click();
    await openPage(page,"planner");
    await expect(page.locator('.v11-day[data-calendar-day="2026-12-22"]')).toContainText(title);

    await openPage(page,"manga");
    await trackedButton.click();
    const scheduleDialog = page.getByRole("dialog",{name:"下一話時間",exact:true});
    await expect(scheduleDialog.getByLabel("日期",{exact:true})).toHaveValue("");
    await scheduleDialog.getByLabel("日期",{exact:true}).fill("2026-12-20");
    await press(page,scheduleDialog.getByRole("button",{name:"儲存時間",exact:true}));
    await expect(scheduleDialog).toBeHidden();
    await expect(trackedButton.locator("time")).toHaveAttribute("datetime","2026-12-20");
    await expect(trackedButton).toContainText("自訂");
    await expect(article).toHaveCount(0);

    await trackedButton.click();
    await press(page,scheduleDialog.getByRole("button",{name:"清除日期",exact:true}));
    await press(page,scheduleDialog.getByRole("button",{name:"儲存時間",exact:true}));
    await expect(scheduleDialog).toBeHidden();
    await expect(trackedButton.locator("time")).toHaveAttribute("datetime","2026-12-22");
    await expect(article).toBeVisible();
    const saved = await storage(page);
    expect(JSON.parse(saved[0])[0].mediaEntries[0]).toMatchObject({
        currentChapter:42,currentVolume:7,notes:note,nextChapterDate:null,nextChapterAt:null
    });
    expect(saved.slice(1)).toEqual(baseline.slice(1));

    await context.unroute("**" + feedPath);
    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await openPage(page,"manga");
    await expect(trackedButton.locator("time")).toHaveAttribute("datetime","2026-12-22");
    await expect(article).toHaveAttribute("href",officialUrl);
    await page.clock.setSystemTime(new Date("2026-12-23T02:00:00Z"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(trackedButton).toContainText("下一話時間未確認");
    await expect(article).toHaveCount(0);
    expect(await storage(page)).toEqual(saved);
});


async function installCatalogResponse(tab, body) {
    await tab.exposeFunction("publisherCatalogTestBody",body);
    await tab.addInitScript(path => {
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = async (input,options) => {
            const url = new URL(input instanceof Request ? input.url : input,location.href);
            if (url.pathname !== path) return fetchOriginal(input,options);
            return new Response(await window.publisherCatalogTestBody(),{headers:{"Content-Type":"application/json"}});
        };
    },feedPath);
}

for (const newestIsValid of [true,false]) {
    test(newestIsValid ? "a later withdrawal beats a delayed older catalog in open and offline tabs"
        : "a malformed later response leaves an earlier valid catalog eligible", async ({page,context}) => {
        const withdrawn = {schemaVersion:1,records:[]};
        const readVault = tab => tab.evaluate(key => window.animeStorageVault.get(key),vaultKey);
        const schedule = tab => tab.locator('#cross-media-list [data-manga-schedule="manga-103255"]');
        const unknown = "下一話時間未確認";
        const known = "K MANGA 英文版";
        await page.clock.setSystemTime(new Date(date));
        let completeOlder;
        const olderResponse = new Promise(resolve => { completeOlder = resolve; });
        let requests = 0;
        await installCatalogResponse(page,async () => {
            if (++requests > 1) await olderResponse;
            return JSON.stringify(historicalFeed);
        });

        try {
            const preview = await page.goto("/");
            const release = preview.headers()["x-anime-preview-release"];
            await page.locator("#prepare").click();
            await expect(page.locator("#status")).toContainText("離線資源已就緒");
            const history = [{id:"previous-reading",workId:"work-103255",mediaId:"manga-103255",
                deltaChapters:2,deltaVolumes:0,timestamp:date}];
            const rows = migrateWorks([], [work("103255")]);
            await page.evaluate(({keys,rows,history}) => {
                [rows,history,[]].forEach((value,index) => localStorage.setItem(keys[index],JSON.stringify(value)));
            },{keys,rows,history});
            await page.locator("#open-app").click();
            await appReady(page,release);
            await openPage(page,"manga");
            await expect(schedule(page)).toContainText(known);
            await expect.poll(() => readVault(page)).toMatchObject({acceptedGeneration:1});
            const baseline = await storage(page);

            // Await the actual storage transaction on the older tab before asserting that
            // the delayed response left its UI and the durable cache in the same state.
            await page.bringToFront();
            await page.evaluate(key => {
                const vault = window.animeStorageVault;
                const update = vault.update;
                window.observedScheduleTransactions = 0;
                vault.update = async (...args) => {
                    const result = await update(...args);
                    if (args[0] === key) window.observedScheduleTransactions++;
                    return result;
                };
                window.dispatchEvent(new Event("online"));
            },vaultKey);
            await expect.poll(() => requests,{timeout:5000}).toBe(2);
            const newerTab = await context.newPage();
            await newerTab.clock.setSystemTime(new Date(date));
            await installCatalogResponse(newerTab,() => newestIsValid ? JSON.stringify(withdrawn) : "{");
            await newerTab.goto(page.url());
            await appReady(newerTab,release);
            await openPage(newerTab,"manga");
            await expect.poll(() => readVault(newerTab)).toMatchObject({
                requestGeneration:3,acceptedGeneration:newestIsValid ? 3 : 1
            });
            await page.bringToFront();
            await expect(schedule(page)).toContainText(newestIsValid ? unknown : known);
            await expect(schedule(newerTab)).toContainText(newestIsValid ? unknown : known);

            completeOlder();
            await expect.poll(() => page.evaluate(() => window.observedScheduleTransactions)).toBe(2);
            const accepted = {acceptedGeneration:newestIsValid ? 3 : 2,
                records:newestIsValid ? [] : historicalFeed.records};
            await expect.poll(() => readVault(page)).toMatchObject(accepted);
            await expect(schedule(page)).toContainText(newestIsValid ? unknown : known);
            await expect(schedule(newerTab)).toContainText(newestIsValid ? unknown : known);
            expect(await storage(page)).toEqual(baseline);

            await context.setOffline(true);
            const offlineTab = await context.newPage();
            await offlineTab.clock.setSystemTime(new Date(date));
            await offlineTab.goto(page.url(),{waitUntil:"domcontentloaded"});
            await appReady(offlineTab,release);
            await openPage(offlineTab,"manga");
            await expect(schedule(offlineTab)).toContainText(newestIsValid ? unknown : known);
            await expect.poll(() => readVault(offlineTab)).toMatchObject(accepted);
            expect(await storage(offlineTab)).toEqual(baseline);
        } finally {
            completeOlder();
        }
    });
}
