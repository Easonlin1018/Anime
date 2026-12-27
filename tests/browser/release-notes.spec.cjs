"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");
const log = require("../../updates/releases.json");
const release = "series-storage-integration-" + log[0].version;
const V = require(require("../release-path.cjs")("v11-core.js"));
const notes = page => page.getByRole("dialog",{name:"更新紀錄"});
const open = page => page.getByRole("link",{name:"更新紀錄"});
const snapshot = page => page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),
    [V.STORAGE_KEY,V.HISTORY_KEY,V.WORKS_KEY,V.MANGA_HISTORY_KEY]);
const target = data => "#v" + data.version + (data.edition ? "-"+data.edition : "");
const tap = async locator => {
    await expect(locator).toBeVisible();
    if (await locator.evaluate(()=>navigator.maxTouchPoints>0)) await locator.tap();
    else await locator.click();
};
const closed = async page => {
    await expect(notes(page)).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>Boolean(history.state?.animeReleaseNotes))).toBe(false);
};

test.beforeEach(async ({context})=>{
    await context.route(url=>url.hostname!=="127.0.0.1",route=>route.abort());
});

test("a small phone can open, search, filter, recover and return to an unfinished search",async({page})=>{
    await page.setViewportSize({width:320,height:568});
    await page.goto("/Anime/");
    await appReady(page,release);
    const draft = page.locator("#search-input");
    await draft.fill("尚未完成的搜尋");
    const before = await snapshot(page);
    await tap(open(page));
    const journal = notes(page);
    await expect(journal.locator("details[open]")).toContainText(log[0].title);
    const search = journal.getByRole("searchbox");
    await search.fill("Ｖ４８");
    await expect(journal.locator("details:visible")).toHaveCount(1);
    await expect(journal.locator("#v48 .tip")).toContainText("足跡");
    await tap(journal.getByRole("button",{name:"只看修復"}));
    await expect(journal.locator("#v48 .added")).not.toBeVisible();
    await expect(journal.locator("#v48 .fixed")).toContainText("書價");
    await search.fill("主題曲");
    await expect(journal.locator("#v14 .fixed")).toBeVisible();
    await search.fill("不存在的功能 987654");
    await expect(journal.locator(".count")).toHaveText("沒有符合條件的更新");
    await tap(journal.locator(".reset"));
    await expect(journal.locator(".entry:visible")).toHaveCount(6);
    for (let i=6;i<log.length;i+=6) await tap(journal.locator(".more"));
    await tap(journal.locator("#v12 summary"));
    await expect(journal.locator("#v12 .fixed")).toBeVisible();
    expect(await journal.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
    await tap(journal.locator(".close"));
    await closed(page);
    await expect(draft).toHaveValue("尚未完成的搜尋");
    expect(await snapshot(page)).toEqual(before);
});

test("a copy from the library opens the exact public update in a new session, with no private context",async({page,browser,baseURL})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto("/Anime/library/");
    await appReady(page,release);
    await page.evaluate(()=>{
        history.replaceState(history.state,"",location.pathname+"?private=test#sensitive");
        Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text;}}});
    });
    const before = await snapshot(page);
    await tap(open(page));
    const journal = notes(page);
    await tap(journal.locator("#v48 summary"));
    await tap(journal.locator("#v48 .copy"));
    await expect(journal.locator("#v48 .outcome")).toContainText("已複製");
    const link = await page.evaluate(()=>window.copied);
    expect(link).toBe(baseURL+"/Anime/updates/#v48");
    const friend = await browser.newPage();
    try {
        const calls = [];
        friend.on("request",req=>calls.push(req.url()));
        await friend.goto(link);
        await expect(friend.locator("details:visible")).toHaveCount(1);
        await expect(friend.locator("#v48 .added")).toContainText("海報");
        await expect(friend.locator("#v48 .fixed")).toContainText("書價");
        expect(await friend.evaluate(()=>[localStorage.length,sessionStorage.length,Boolean(navigator.serviceWorker.controller)])).toEqual([0,0,false]);
        expect(calls.map(url=>url.split("#")[0])).toEqual([baseURL+"/Anime/updates/"]);
        await tap(friend.locator(".reset"));
        await expect(friend.locator("details:visible")).toHaveCount(6);
        await expect(friend).toHaveURL(baseURL+"/Anime/updates/");
    } finally { await friend.close(); }
    await page.goBack();
    await closed(page);
    await expect(page).toHaveURL(baseURL+"/Anime/library/?private=test#sensitive");
    await expect(open(page)).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
});

test("an installed reader reopens offline, keeps links clean on denial and supports Back",async({page,context,baseURL})=>{
    await page.goto("/Anime/library/");
    await appReady(page,release);
    const before = await snapshot(page);
    await context.setOffline(true);
    // Drop interception only after going offline. Firefox otherwise bypasses its worker on navigation.
    await context.unrouteAll({behavior:"wait"});
    await page.reload();
    await appReady(page,release);
    await page.evaluate(()=>{
        Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{throw Error("denied");}}});
    });
    await tap(open(page));
    const journal = notes(page);
    await tap(journal.locator(".entry[open] .copy"));
    await expect(journal.locator(".entry[open] .url")).toHaveValue(baseURL+"/Anime/updates/"+target(log[0]));
    await expect(journal.locator(".entry[open] .outcome")).toContainText("手動複製");
    await page.goBack();
    await closed(page);
    await expect(page).toHaveURL(baseURL+"/Anime/library/");
    await page.goForward();
    await expect(notes(page)).toBeVisible();
    await tap(notes(page).locator(".close"));
    await closed(page);
    expect(await snapshot(page)).toEqual(before);
    await page.goto("/Anime/updates/#v18-preview");
    await expect(page.locator("#v18-preview .improved")).toContainText("預覽");
    await expect(page.locator(".entry:visible")).toHaveCount(1);
    expect(await snapshot(page)).toEqual(before);
});

test("public updates handle malformed fragments, keyboard navigation and entries sharing a version",async({page,baseURL})=>{
    await page.goto("/Anime/updates/index.html#%3Cinvalid%3E");
    await expect(page.locator(".count")).toContainText("找不到指定版本");
    await page.getByRole("searchbox").fill("v38");
    await expect(page.locator("details:visible")).toHaveCount(2);
    await expect(page.locator("#v38-login .added")).toBeVisible();
    await page.locator("#v38-login summary").press("Enter");
    await expect(page.locator("#v38-login .added")).not.toBeVisible();
    await page.evaluate(()=>{location.hash="v12";});
    await expect(page.locator("#v12 .fixed")).toBeVisible();
    await expect(page.locator("details:visible")).toHaveCount(1);
    await expect(page.locator(".home")).toHaveAttribute("href",baseURL+"/Anime/");
});

test("old links and release contents still work without scripts or storage",async({browser,baseURL})=>{
    const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:320,height:568}});
    try {
        await page.goto(baseURL+"/Anime/updates/");
        await expect(page.locator(".entry")).toHaveCount(log.length);
        await expect(page.locator(".tools")).not.toBeVisible();
        await page.locator("#v12 summary").click();
        await expect(page.locator("#v12 .fixed")).toBeVisible();
    } finally { await page.close(); }
});
