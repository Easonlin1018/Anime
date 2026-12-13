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
