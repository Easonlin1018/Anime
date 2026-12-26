"use strict";

const {test,expect}=require("@playwright/test");
const {appReady}=require("./series-category-audit.cjs");
const V=require(require("../release-path.cjs")("v11-core.js"));
const release="series-storage-integration-46";
const at="2026-12-01T00:00:00Z";
const keySet=[V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY];
const stored=page=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),keySet);
const library="/Anime/library/";
const main="/Anime/";

async function inRoom(page){
    await expect(page).toHaveURL(/\/Anime\/library\/$/u);
    await expect(page).toHaveTitle("我的書房｜Anime Tracker");
    await expect(page.locator("body")).toHaveClass(/library-mode/u);
    await expect(page.locator(".v11-nav")).toBeHidden();
    await expect(page.getByRole("heading",{level:1,name:"我的書房"})).toBeVisible();
    await expect(page.locator("#library-studio [data-panel]")).toBeVisible();
    await expect(page.locator("#library-studio [data-tab]")).toHaveCount(5);
    const info=await page.evaluate(async()=>({
        base:new URL(document.baseURI).pathname,scope:new URL((await navigator.serviceWorker.ready).scope).pathname,
        manifest:new URL(document.querySelector('link[rel=manifest]').href).pathname,
        verified:(await window.AnimeLiveCategoryAudit.version()).verified
    }));
    expect(info).toEqual({base:main,scope:main,manifest:"/Anime/manifest.webmanifest",verified:true});
}

test.beforeEach(async({context})=>{
    await context.route(u=>u.hostname!=="127.0.0.1",route=>route.abort());
});

test("The first visible room tab is actionable even when local data takes time to load",async({page})=>{
    await page.addInitScript(()=>{
        const gate=new Promise(resolve=>{ window.finishReadingShelf=resolve; });
        Object.defineProperty(window,"LibraryBooks",{
            configurable:true,
            set(books) {
                Object.defineProperty(window,"LibraryBooks",{value:{...books,
                    async readTrustedPublicCatalog(...args) {
                        await gate;
                        return books.readTrustedPublicCatalog(...args);
                    }
                }});
            }
        });
    });
    await page.goto(library,{waitUntil:"commit"});
    const loading=page.locator("[data-library-loading]");
    const works=page.locator('#library-studio [data-tab="works"]');
    await expect(loading).toBeVisible();
    await expect(works).toBeHidden();
    await expect(page.locator(".lib-shelf-backup")).toBeHidden();
    await expect(page.locator("[data-library-body]")).toHaveAttribute("aria-busy","true");
    await page.evaluate(()=>window.finishReadingShelf());
    await expect(works).toBeVisible();
    expect(await works.isEnabled()).toBe(true);
    await works.click();
    await expect(page.locator('#library-studio [data-panel="works"]')).toBeVisible();
    await expect(loading).toBeHidden();
    await expect(page.locator("[data-library-body]")).toHaveAttribute("aria-busy","false");
});

test("New bookmark opens the standalone library, shares one app root and reopens offline",async({page,context})=>{
    const failures=[];
    page.on("pageerror",error=>failures.push(error.message));
    await page.goto(library,{waitUntil:"commit"});
    await inRoom(page);
    await page.getByRole("button",{name:"回主站"}).click();
    await expect(page.locator(".v11-nav")).toBeVisible();
    await expect(page).toHaveURL(/\/Anime\/$/u);
    await page.goBack();
    await inRoom(page);
    await page.getByRole("button",{name:"資料管理",exact:true}).click();
    await expect(page.locator('[data-v11-page="data"]')).toHaveAttribute("aria-current","page");
    await page.getByRole("button",{name:"前往雲端同步",exact:true}).click();
    await expect(page).toHaveURL(/\/Anime\/#v11-sync-controls$/u);
    // Interception bypasses native worker navigation on Firefox. Drop it only once offline.
    await context.setOffline(true);
    await context.unrouteAll({behavior:"wait"});
    await page.goto(library);
    await inRoom(page);
    await page.reload();
    await inRoom(page);
    await page.locator('[data-tab="books"]').click();
    await expect(page.locator('[data-panel="books"]')).toBeVisible();
    await page.getByRole("button",{name:"回主站"}).click();
    await expect(page.locator(".v11-nav")).toBeVisible();
    expect(failures).toEqual([]);
});

test("Library address keeps private titles, searches and notes out of history URLs and preserves the source collection",async({page})=>{
    await page.addInitScript(({k,anime})=>{
        if(!localStorage.getItem(k)) localStorage.setItem(k,JSON.stringify([anime]));
    },{k:V.STORAGE_KEY,anime:V.migrateAnime({id:"route-private",title:"星空資料室",category:"watching",
        currentEpisode:4,watched:4,totalEpisodes:12,notes:"私人備註",rating:9,createdAt:at,updatedAt:at},at)});
    await page.goto(main);
    await appReady(page,release);
    await page.waitForFunction(()=>window.LibraryStudio?.ready);
    await page.evaluate(()=>window.CrossMediaTracker?.initialReferencesReady);
    const before=await stored(page);
    await page.locator('button[data-v11-page="library"]').click();
    await inRoom(page);
    await page.locator('[data-tab="works"]').click();
    await expect(page.locator('[data-panel="works"]')).toContainText("星空資料室");
    await expect(page).toHaveURL(/\/Anime\/library\/$/u);
    await page.goBack();
    await expect(page.locator('[data-panel="feed"]')).toBeVisible();
    await page.goBack();
    await expect(page.locator(".v11-nav")).toBeVisible();
    await page.goForward();
    await inRoom(page);
    expect(await stored(page)).toEqual(before);
    await page.reload();
    await inRoom(page);
    expect(await stored(page)).toEqual(before);
});
test("Opening the online bookmark from another document reuses the active main worker and its root files",async({page,context})=>{
    // Exercise real navigation interception, including Firefox. The isolated preview
    // itself denies external network destinations via Content-Security-Policy.
    await context.unrouteAll({behavior:"wait"});
    await page.goto(main,{waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller && window.LibraryStudio?.ready);
    await page.goto("about:blank");
    const nested=[], blocks=[];
    page.on("request",r=>{ if (r.url().includes("/Anime/library/releases/")) nested.push(r.url()); });
    page.on("console",msg=>{ if (/base-uri/.test(msg.text())) blocks.push(msg.text().slice(0,140)); });
    const response=await page.goto(library,{waitUntil:"domcontentloaded"});
    expect(response.status()).toBe(200);
    expect(nested).toEqual([]);
    expect(blocks).toEqual([]);
    await inRoom(page);
    await page.getByRole("button",{name:"回主站",exact:true}).click();
    await expect(page).toHaveURL(/\/Anime\/$/u);
});

test("Short screens can record spending from its own tab, keep a draft, and reach bookmarks and backup immediately",async({page})=>{
    await page.setViewportSize({width:320,height:500});
    await page.goto(library,{waitUntil:"commit"});
    await inRoom(page);
    await page.evaluate(()=>{ document.documentElement.style.fontSize="125%"; });
    await page.locator('[data-tab="books"]').click();
    const spending=page.locator('[data-books-page="spending"]');
    const form=page.locator('[data-books-form="copies"]');
    const add=page.getByRole("button",{name:"記一筆支出"});
    await spending.click();
    await expect(page.locator('[data-panel="books"]')).toContainText("實付金額");
    await add.click();
    await expect(form).toBeVisible();
    await form.locator('[name="title"]').fill("冬天的散步");
    await form.locator('[name="volume"]').fill("2");
    await form.locator('[name="cost"]').fill("280.25");
    await spending.click();
    await add.click();
    await expect(form.locator('[name="cost"]')).toHaveValue("280.25");
    await expect(form.locator('[name="title"]')).toHaveValue("冬天的散步");
    await form.locator('[name="purchasedOn"]').fill("2026-02-14");
    await form.locator('[type="submit"]').click();
    await expect(page.locator(".lib-receipt")).toContainText("280.25");
    await expect(page.locator("#toast-box")).toBeHidden();
    await page.getByRole("button",{name:"查看支出"}).click();
    await expect(page.locator("[data-books-month]")).toHaveValue("2026-02");
    await expect(page.locator(".lib-metrics strong").first()).toContainText("280.25");
    await expect(page.locator(".lib-metrics strong").last()).toHaveText("1");
    await page.locator('[data-books-page="bookmark"]').click();
    await page.getByText("新增頁碼或章節書籤",{exact:true}).click({timeout:2500});
    const bookmark=page.locator('[data-books-form="bookmarks"]');
    await bookmark.locator('[name="title"]').fill("冬天的散步");
    await bookmark.locator('[name="volume"]').fill("2");
    await bookmark.locator('[name="location"]').fill("35");
    await bookmark.locator('[type="submit"]').click();
    await expect(page.locator(".lib-receipt")).toContainText("已儲存書籤");
    await page.getByRole("button",{name:"備份",exact:true}).click({timeout:2500});
    await expect(page.locator('[data-panel="backup"]')).toContainText("換裝置");
    await expect(page.locator("#toast-box")).toBeHidden();
    await expect(page.locator(".lib-receipt")).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
