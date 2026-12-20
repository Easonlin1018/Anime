"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const V = require(require("../release-path.cjs")("v11-core.js"));

const id = "reader-privacy-work";
const sourceId = "19110012";
const title = "小樹書房";
const at = "2026-07-11T08:00:00.000Z";
const anime = V.projectAnimeSeries([V.migrateAnime({
    id, title, source:"anilist", sourceId, anilistId:Number(sourceId), anilistTitles:{native:title},
    note:"只留在本機", rating:7, currentEpisode:2, category:"watching", createdAt:at, updatedAt:at
},at)]);
const seed = {
    [V.STORAGE_KEY]:anime,
    [V.WORKS_KEY]:V.migrateWorks(anime,[],at),
    [V.HISTORY_KEY]:[{ id:"reader-history",animeId:id,title,at,episode:2,delta:1 }],
    [V.MANGA_HISTORY_KEY]:[]
};

async function open(page) {
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const navigation = await page.waitForFunction(() => {
        const release = document.querySelector('meta[name="anime-shell-release"]')?.content;
        if (release) return {release};
        if (document.getElementById("startup-retry")?.hidden === false) {
            return {error:document.getElementById("startup-status")?.textContent || "Startup stopped"};
        }
        return false;
    },null,{timeout:20_000});
    const {release,error} = await navigation.jsonValue();
    await navigation.dispose();
    expect(error,"The initial app navigation must reach the verified shell").toBeUndefined();
    await appReady(page,release);
    await page.waitForFunction(() => window.LibraryStudio && window.CrossMediaTracker,null,{timeout:15_000});
}

async function expectWritable(page) {
    const startup = await page.evaluate(async () => {
        await window.animeStorageReady;
        const {persisted,recoveryPending,warnings} = window.__ANIME_STARTUP_STORAGE__ || {};
        return {persisted,recoveryPending,warnings,controlled:Boolean(navigator.serviceWorker.controller)};
    });
    expect(startup,"Both live tabs must finish startup with writable storage").toMatchObject({
        persisted:true,recoveryPending:false,controlled:true
    });
}

async function openReader(page, tab) {
    await page.locator('[data-v11-page="library"]').click();
    await page.locator('#library-studio [data-tab="reader"]').click();
    await page.getByRole("button",{name:tab,exact:true}).click();
    if (tab !== "年度回顧") await page.getByLabel("分享暱稱").fill("樹下讀者");
}

async function seedLibrary(context, baseURL, data = seed) {
    await context.route(url => url.origin !== new URL(baseURL).origin,route => route.abort());
    await context.addInitScript(records => {
        for (const [key,rows] of Object.entries(records)) {
            if (localStorage.getItem(key) === null) localStorage.setItem(key,JSON.stringify(rows));
        }
    },data);
}

const staleNotice = /分享內容已清除.*核對後再分享/u;

test("deleting a shared work in another tab clears the old packet and keeps import text",async ({page,context,baseURL}) => {
    await seedLibrary(context,baseURL);
    // Finish first-time installation before exercising two live tabs.
    await open(page);
    await expectWritable(page);
    const other = await context.newPage();
    await open(other);
    await expectWritable(other);
    await expectWritable(page);
    other.on("dialog",dialog => dialog.accept());
    await openReader(page,"好友書單");
    await page.getByLabel(title + "（動畫）",{exact:true}).check();
    await page.getByLabel("分享 " + title + " 的評分").check();
    await page.getByRole("button",{name:"建立好友書單"}).click();
    const exchange = page.getByLabel("書單交換文字");
    await expect(exchange).toHaveValue(new RegExp(sourceId));
    const download = page.waitForEvent("download");
    await page.getByRole("link",{name:"下載好友書單"}).click();
    expect((await download).suggestedFilename()).toBe("anime-tracker-friends.json");
    const paste = page.getByLabel("好友書單文字");
    await paste.fill("正在輸入的好友資料");

    await other.evaluate(({id,sourceId}) => window.deleteAnime(id,sourceId),{id,sourceId});
    await expect.poll(() => other.evaluate(({key,id}) => {
        const rows = JSON.parse(localStorage.getItem(key) || "[]");
        return rows.some(row => row.id === id && Boolean(row.deletedAt));
    },{key:V.STORAGE_KEY,id}),{message:"The second tab must persist the deletion"}).toBe(true);
    await expect(page.getByText(staleNotice)).toBeVisible();
    await expect(exchange).toHaveCount(0);
    await expect(page.getByRole("link",{name:"下載好友書單"})).toHaveCount(0);
    await expect(page.getByRole("button",{name:"複製書單文字"})).toHaveCount(0);
    await expect(page.getByLabel(title + "（動畫）",{exact:true})).toHaveCount(0);
    await expect(page.getByRole("button",{name:"建立好友書單"})).toBeDisabled();
    await expect(paste).toHaveValue("正在輸入的好友資料");
    await expect(page.getByLabel("分享暱稱")).toHaveValue("樹下讀者");
});

test("an obsolete PNG cannot start sharing before a storage event arrives",async ({page,context,baseURL}) => {
    await seedLibrary(context,baseURL);
    await page.addInitScript(() => {
        window.readerShareCount = 0;
        Object.defineProperty(navigator,"canShare",{value:() => true});
        Object.defineProperty(navigator,"share",{value:async () => { window.readerShareCount++; }});
    });
    await open(page);
    await openReader(page,"分享圖片");
    await page.getByRole("button",{name:"製作年度回顧"}).click();
    const share = page.getByRole("button",{name:"系統分享"});
    await expect(share).toBeVisible();
    // Writing in this document deliberately produces no storage event here.
    await page.evaluate(key => localStorage.setItem(key,"[]"),V.HISTORY_KEY);
    await share.click();
    await expect(page.getByText(staleNotice)).toBeVisible();
    await expect(page.getByRole("link",{name:"下載 PNG"})).toHaveCount(0);
    await expect(page.getByRole("img",{name:"年度回顧預覽"})).toHaveCount(0);
    expect(await page.evaluate(() => window.readerShareCount)).toBe(0);
});

test("a PNG finishing after a history edit produces no preview or download",async ({page,context,baseURL}) => {
    await seedLibrary(context,baseURL);
    await open(page);
    await openReader(page,"分享圖片");
    await page.evaluate(() => {
        const encode = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (done,...args) {
            return encode.call(this,blob => { window.finishReaderImage = () => done(blob); },...args);
        };
    });
    await page.getByRole("button",{name:"製作個人名片"}).click();
    await page.waitForFunction(() => typeof window.finishReaderImage === "function");
    await page.evaluate(key => {
        localStorage.setItem(key,"[]");
        window.finishReaderImage();
    },V.HISTORY_KEY);
    await expect(page.getByText(staleNotice)).toBeVisible();
    await expect(page.getByRole("link",{name:"下載 PNG"})).toHaveCount(0);
    await expect(page.getByRole("img",{name:"個人名片預覽"})).toHaveCount(0);
    await expect(page.getByLabel("分享暱稱")).toHaveValue("樹下讀者");
});

test("the mobile friends view can jump from the share chooser to the import text",async ({page,context,baseURL}) => {
    await page.setViewportSize({width:320,height:640});
    const collection = Array.from({length:24},(_,index) => ({
        ...anime[0], id:"reader-import-" + index, title:"測試作品 " + index, anilistTitles:{native:"測試作品 " + index},
        sourceId:String(19110100 + index), anilistId:19110100 + index
    }));
    await seedLibrary(context,baseURL,{...seed,[V.STORAGE_KEY]:collection,[V.WORKS_KEY]:V.migrateWorks(collection,[],at)});
    await open(page);
    await openReader(page,"好友書單");
    const shortcut = page.getByRole("button",{name:"接收書單",exact:true});
    const destination = page.getByLabel("好友書單文字");
    await expect(shortcut).toBeVisible();
    expect(await destination.evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThan(640);
    await shortcut.click();
    await expect(destination).toBeFocused();
    await expect(destination).toBeInViewport({ratio:.8});
    expect(await destination.evaluate(element => element.getBoundingClientRect().top >=
        (document.querySelector(".v11-nav")?.getBoundingClientRect().bottom || 0))).toBe(true);
});
