"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { backup } = require("./fixtures/series-category-audit.cjs");
const V = require(require("../release-path.cjs")("v11-core.js"));

const at = "2026-12-01T00:00:00Z";
const anime = [...backup[V.STORAGE_KEY], ...Array.from({ length:48 }, (_, index) => ({
    id:`nav-anime-${index}`, title:`導覽測試動畫 ${index}`, category:index < 24 ? "backlog" : "watching",
    currentEpisode:index < 24 ? 0 : 3, totalEpisodes:12, createdAt:at, updatedAt:at
}))];
const manga = Array.from({ length:18 }, (_, index) => V.createStandaloneWork("manga", {
    id:`nav-manga-${index}`, workId:`nav-work-${index}`, title:`導覽測試漫畫 ${index}`, currentChapter:1
}, at));

const current = (page, id) => expect(page.locator(`[data-v11-page="${id}"]`)).toHaveAttribute("aria-current", "page");
const nav = (page, id) => page.locator(`[data-v11-page="${id}"]`);

async function tapVisibleNav(page, id) {
    const button = nav(page,id);
    await expect(button).toBeVisible();
    // Tap the sticky control where it is already displayed. Locator.click() can first scroll the control's normal layout position into view.
    const { x, y, width, height } = await button.boundingBox();
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(x + width / 2, y + height / 2);
    else await page.mouse.click(x + width / 2, y + height / 2);
}

const verified = (page, release) => expect(page.getByText(`正在運行 ${release} · 快取及 JS 已驗證`, { exact:true })).toBeVisible();

async function openFixture(page, context, events = null) {
    await context.addInitScript(events => {
        const request = window.fetch.bind(window);
        window.fetch = (input, options) => {
            const url = new URL(input instanceof Request ? input.url : String(input), location.href);
            if (events && url.origin === location.origin && url.pathname === "/Anime/events.json") {
                const response = Response.json({ events });
                if (window.delayNavigationFixtureEvents) {
                    return new Promise(resolve => { window.finishNavigationFixtureEvents = () => resolve(response); });
                }
                return Promise.resolve(response);
            }
            return url.origin === location.origin ? request(input, options) : Promise.resolve(Response.json({}, { status:404 }));
        };
    },events);
    const preview = await page.goto("/", { waitUntil:"domcontentloaded" });
    const release = preview.headers()["x-anime-preview-release"];
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒", { timeout:55_000 });
    await page.evaluate(({ animeKey, mangaKey, anime, manga }) => {
        localStorage.setItem(animeKey, JSON.stringify(anime));
        localStorage.setItem(mangaKey, JSON.stringify(manga));
    }, { animeKey:V.STORAGE_KEY, mangaKey:V.WORKS_KEY, anime, manga });
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page, release);
    await verified(page,release);
    await current(page,"anime");
    return release;
}

async function scrollByTest(page, value) {
    await page.evaluate(top => window.scrollTo({ top, behavior:"instant" }), value);
    await nearPosition(page,value);
}

function nearPosition(page, value) {
    return expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - value)).toBeLessThan(5);
}

async function settings(page, value) {
    await page.locator(".app-nav-secondary summary").click();
    await nav(page,"sync").click();
    await page.getByLabel("開啟時顯示").selectOption(value);
}

for (const [media,action] of [["manga","tab"],["novels","back"]]) {
    test(`a later ${action} navigation cancels a pending ${media} page`, async ({ page, context }) => {
        // Keep the primary bar interactive while the separate book module waits for startup.
        await context.addInitScript(() => {
            if (location.pathname !== "/Anime/") return;
            let ready;
            const gate = new Promise(resolve => { window.releaseBooks = resolve; });
            Object.defineProperty(window,"animeUiReady",{
                configurable:true,
                get:() => ready?.then(() => gate),
                set:value => { ready = value; }
            });
        });
        await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
        await current(page,"anime");
        await expect(page.locator("#novel-catalog-form")).toHaveCount(0);
        const route = () => page.evaluate(() => history.state?.animeTrackerNavigation?.page);
        await nav(page,media).click();
        await expect.poll(route).toBe(media);
        if (action === "back") await page.evaluate(() => history.back());
        else await nav(page,"anime").click();
        await expect.poll(route).toBe("anime");
        await page.evaluate(() => window.releaseBooks());
        await page.locator("#novel-catalog-form").waitFor({state:"attached"});
        await current(page,"anime");
        await expect.poll(route).toBe("anime");
        await expect(page.locator("#novel-catalog-form")).toBeHidden();
        await nav(page,media).click();
        await current(page,media);
    });
}

test("Back closes Anime detail before changing route and restores each page position", async ({ page, context }) => {
    await openFixture(page,context);
    await scrollByTest(page,680);
    await tapVisibleNav(page,"currently-watching");
    await current(page,"currently-watching");
    await nearPosition(page,0);
    const card = page.locator(".v11-currently-cover").nth(6);
    await card.scrollIntoViewIfNeeded();
    const watchingTop = await page.evaluate(() => scrollY);
    expect(watchingTop).toBeGreaterThan(0);
    const modal = page.locator("#v11-detail-modal");
    await card.click();
    await expect(modal).toBeVisible();
    await page.goBack();
    await expect(modal).toBeHidden();
    await current(page,"currently-watching");
    await nearPosition(page,watchingTop);
    await page.goBack();
    await current(page,"anime");
    await nearPosition(page,680);

    await page.goForward();
    await current(page,"currently-watching");
    await nearPosition(page,watchingTop);
    await page.goForward();
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name:"關閉詳細資料" }).click();
    await expect(modal).toBeHidden();
    await page.goBack();
    await current(page,"anime");
    await nearPosition(page,680);
});

test("startup preference, saved scroll and explicit series/category links survive reopening", async ({ page, context }) => {
    const release = await openFixture(page,context);
    const seriesLink = page.locator('#list-completed [data-v11-series-link="currently-watching"]').first();
    const fragment = await seriesLink.getAttribute("href");
    expect(fragment).toMatch(/^#watch-series-/);
    await settings(page,"manga");
    await tapVisibleNav(page,"anime");
    await page.close();

    const reopened = await context.newPage();
    await reopened.goto("/Anime/");
    await appReady(reopened,release);
    await verified(reopened,release);
    await current(reopened,"manga");
    await expect(reopened.getByLabel("收藏快速跳轉")).toBeHidden();
    await expect(reopened.getByRole("button", { name:"導覽測試漫畫 0", exact:true })).toBeVisible();
    await settings(reopened,"last");
    await tapVisibleNav(reopened,"currently-watching");
    await scrollByTest(reopened,620);
    await reopened.close();

    const returned = await context.newPage();
    await returned.goto("/Anime/");
    await appReady(returned,release);
    await verified(returned,release);
    await current(returned,"currently-watching");
    await nearPosition(returned,620);
    await returned.goto("/Anime/#completed-section");
    await current(returned,"anime");
    await expect.poll(() => returned.locator("#completed-section").evaluate(element => element.getBoundingClientRect().top))
        .toBeLessThan(180);
    await returned.goto(`/Anime/${fragment}`);
    await current(returned,"currently-watching");
    await expect(returned.locator('[id^="watch-series-"]:visible')).not.toHaveCount(0);
});

test("reopening activities restores the saved position after the delayed feed renders", async ({ page, context }) => {
    const upcoming = new Date(Date.now() + 4 * 86400000).toISOString().slice(0,10);
    const events = Array.from({ length:20 }, (_, index) => ({
        id:`nav-event-${index}`, title:`導覽測試活動 ${index}`, type:"展覽", locations:["台北"],
        eventStatus:"upcoming", eventStartDate:upcoming, eventEndDate:upcoming, venue:"合成活動場館"
    }));
    const release = await openFixture(page,context,events);
    await tapVisibleNav(page,"events");
    await expect(page.getByText("導覽測試活動 12",{ exact:true })).toBeVisible();
    await scrollByTest(page,950);
    await page.close();

    const reopened = await context.newPage();
    await reopened.addInitScript(() => { window.delayNavigationFixtureEvents = true; });
    await reopened.goto("/Anime/");
    await appReady(reopened,release);
    await current(reopened,"events");
    await reopened.waitForFunction(() => typeof window.finishNavigationFixtureEvents === "function");
    await expect(reopened.getByText("導覽測試活動 12",{ exact:true })).toHaveCount(0);
    expect(await reopened.evaluate(() => scrollY)).toBeLessThan(950);
    await reopened.evaluate(() => { window.finishNavigationFixtureEvents(); });
    await expect(reopened.getByText("導覽測試活動 12",{ exact:true })).toBeVisible();
    await nearPosition(reopened,950);
});

test("Back closes Manga details before returning to the previous page", async ({page,context}) => {
    await openFixture(page,context);
    await tapVisibleNav(page,"manga");
    await current(page,"manga");
    const title = page.getByRole("button",{name:"導覽測試漫畫 0",exact:true});
    await title.click();
    const detail = page.getByRole("dialog",{name:"導覽測試漫畫 0"});
    await expect(detail).toBeVisible();
    await page.goBack();
    await expect(detail).toBeHidden();
    await current(page,"manga");
    await page.goForward();
    await expect(detail).toBeVisible();
    await page.goBack();
    await expect(detail).toBeHidden();
    await page.goBack();
    await current(page,"anime");
});
