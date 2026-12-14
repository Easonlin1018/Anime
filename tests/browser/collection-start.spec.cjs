"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

async function launch(page, stored) {
    if (stored !== undefined) await page.addInitScript(value => {
        const key = "anime_list_v8_8";
        if (localStorage.getItem(key) === null) localStorage.setItem(key,value);
    },stored);
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
}

test("first use directly offers searchable anime and the protected JSON picker", async ({page}) => {
    await launch(page);
    await expect(page.getByRole("textbox",{name:"搜尋要新增的動畫"})).toBeVisible();
    await expect(page.getByText(/收藏第一部動畫/)).toBeVisible();
    await expect(page.getByText(/找不到符合條件的動漫/)).toBeHidden();
    const pickerPromise = page.waitForEvent("filechooser");
    await page.getByRole("button",{name:"匯入 JSON 備份"}).click();
    const picker = await pickerPromise;
    expect(await picker.element().getAttribute("id")).toBe("v11-import-file");

    await page.context().setOffline(true);
    await page.getByRole("textbox",{name:"搜尋要新增的動畫"}).fill("電影搜尋");
    await page.locator("#search-btn").click();
    await expect(page.locator("#anime-add-search-status")).toHaveText(/目前離線/);
});

test("a filtered collection can clear the filter without showing first-use guidance", async ({page}) => {
    await launch(page,JSON.stringify([{id:"library-entry",title:"既有動漫",category:"backlog",watched:0,totalEpisodes:12}]));
    await expect(page.getByText("既有動漫",{exact:true}).and(page.locator(":visible")).first()).toBeVisible();
    await page.locator("#add-section > summary").click();
    await expect(page.getByRole("textbox",{name:"搜尋要新增的動畫"})).toBeVisible();
    await expect(page.locator("#anime-first-use")).toBeHidden();
    await page.getByRole("searchbox",{name:"搜尋收藏"}).fill("無法命中");
    await expect(page.getByText("找不到符合條件的動漫。",{exact:true})).toBeVisible();
    await page.getByRole("button",{name:"清除搜尋與篩選"}).click();
    await expect(page.getByText("既有動漫",{exact:true}).and(page.locator(":visible")).first()).toBeVisible();
});

test("unreadable collection is distinct from first use and keeps the original bytes", async ({page}) => {
    await launch(page,'{"malformed":');
    await expect(page.getByText("目前無法讀取收藏",{exact:true})).toBeVisible();
    await expect(page.locator("#anime-first-use")).toBeHidden();
    await expect(page.locator("#anime-list-no-results")).toBeHidden();
    await page.getByRole("button",{name:"前往資料管理"}).click();
    await expect(page.locator("#v11-export")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("anime_list_v8_8"))).toBe('{"malformed":');
});

test("the starter guide opens on request, returns focus and takes readers to the real searches", async ({page}) => {
    await launch(page);
    const start = page.locator("#anime-first-use").getByRole("button", {name:"新手指導"});
    const guide = page.getByRole("dialog", {name:"新手指導"});
    await expect(guide).toBeHidden();
    await expect(start).toBeVisible();
    const visibleWidth = await page.evaluate(() => document.documentElement.clientWidth);
    const keys = ["anime_list_v8_8", "anime_tracker_works_v1", "anime_tracker_watch_history_v1", "manga_read_history_v1"];
    const storage = () => page.evaluate(names => names.map(name => localStorage.getItem(name)), keys);
    const before = await storage();
    await start.click();
    await expect(guide).toBeVisible();
    await expect(guide.getByText(/看了 1 集/)).toBeVisible();
    expect((await guide.boundingBox()).width).toBeLessThan(visibleWidth);
    await guide.getByRole("button", {name:"關閉"}).click();
    await expect(guide).toBeHidden();
    await expect(start).toBeFocused();

    await start.click();
    await guide.getByRole("button", {name:"搜尋動畫"}).click();
    await expect(page.getByRole("textbox", {name:"搜尋要新增的動畫"})).toBeFocused();
    await expect(page.locator("#anime-add-search-status")).toBeHidden();

    await start.click();
    await guide.getByRole("button", {name:"搜尋漫畫"}).click();
    await expect(page.getByRole("searchbox", {name:"漫畫名稱"})).toBeFocused();
    await expect(page.locator("#manga-catalog-status")).toBeHidden();
    await expect(page.locator('[data-v11-page="manga"]')).toHaveAttribute("aria-current", "page");
    expect(await storage()).toEqual(before);
    await page.goBack();
    await expect(start).toBeVisible();
});

test("a reader with saved manga only can reopen the guide offline without a first-use prompt", async ({page}) => {
    await page.addInitScript(() => {
        if (localStorage.getItem("anime_tracker_works_v1") === null) {
            localStorage.setItem("anime_tracker_works_v1", JSON.stringify([{
                workId:"saved-work", canonicalTitle:"已收藏漫畫", mediaEntries:[{
                    id:"saved-manga", mediaType:"manga", title:"已收藏漫畫", currentChapter:4
                }]
            }]));
        }
    });
    await launch(page);
    await expect(page.locator("#anime-first-use")).toBeVisible();
    await expect(page.locator("#anime-first-use [data-open-starter-guide]")).toBeHidden();
    await page.context().setOffline(true);
    await page.locator(".app-nav-secondary summary").click();
    await page.locator(".app-nav-secondary").getByRole("button", {name:"新手指導"}).click();
    const guide = page.getByRole("dialog", {name:"新手指導"});
    await expect(guide.getByText(/匯入或匯出 JSON 備份/)).toBeVisible();
    await guide.getByRole("button", {name:"關閉"}).click();
    await expect(page.getByRole("textbox", {name:"搜尋要新增的動畫"})).toBeVisible();
});
