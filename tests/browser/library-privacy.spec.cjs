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
    await page.getByRole("button",{name:"製作具名年卡"}).click();
    const share = page.getByRole("button",{name:"系統分享"});
    await expect(share).toBeVisible();
    // Writing in this document deliberately produces no storage event here.
    await page.evaluate(key => localStorage.setItem(key,"[]"),V.HISTORY_KEY);
    await share.click();
    await expect(page.getByText(staleNotice)).toBeVisible();
    await expect(page.getByRole("link",{name:"下載 PNG"})).toHaveCount(0);
    await expect(page.getByRole("img",{name:"具名年卡預覽"})).toHaveCount(0);
    await expect(page.getByText("圖片已建立。",{exact:true})).toHaveCount(0);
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


test("the small-screen share result shows success and the PNG actions before the picture",async ({page,context,baseURL}) => {
    await page.setViewportSize({width:320,height:568});
    await seedLibrary(context,baseURL);
    await page.addInitScript(() => {
        window.readerShareCount = 0;
        Object.defineProperty(navigator,"canShare",{value:() => true});
        Object.defineProperty(navigator,"share",{value:async () => { window.readerShareCount++; }});
    });
    await open(page);
    await openReader(page,"分享圖片");
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const activate = locator => touch ? locator.tap() : locator.click();
    const name=page.getByLabel("分享暱稱",{exact:true});
    const create=page.getByRole("button",{name:"製作具名年卡"});
    for (const [invalid,hint] of [["  ","請先填寫分享暱稱。"],["字".repeat(33),"分享暱稱最多 32 個字。"]]) {
        await name.fill(invalid);
        await activate(create);
        await expect(name).toHaveAccessibleName("分享暱稱",{timeout:2500});
        await expect(name).toHaveAccessibleDescription(hint);
        await expect(name).toBeFocused();
        await expect(name).toHaveAttribute("aria-invalid","true");
        await expect(page.getByText(hint)).toBeInViewport({ratio:1});
        await expect(page.getByRole("link",{name:"下載 PNG"})).toHaveCount(0);
    }
    await name.fill("樹下讀者");
    await expect(name).not.toHaveAttribute("aria-invalid","true");
    await expect(name).toHaveAccessibleDescription("");
    await activate(create);

    const status = page.getByText("圖片已建立。",{exact:true});
    const download = page.getByRole("link",{name:"下載 PNG"});
    const share = page.getByRole("button",{name:"系統分享"});
    const preview = page.getByRole("img",{name:"具名年卡預覽"});
    await expect(status).toBeInViewport({ratio:1});
    await expect(download).toBeInViewport({ratio:1});
    await expect(share).toBeInViewport({ratio:1});
    await expect(download).toBeFocused();
    await expect(preview).toBeInViewport({ratio:1});
    expect(await download.evaluate(link => {
        const box = link.getBoundingClientRect();
        const picture = document.querySelector('img[alt="具名年卡預覽"]').getBoundingClientRect();
        return box.height >= 44 && box.bottom <= picture.top &&
            link.contains(document.elementFromPoint(box.left + box.width / 2,box.top + box.height / 2));
    })).toBe(true);
    expect(await page.evaluate(() => window.readerShareCount)).toBe(0);

    const [file] = await Promise.all([page.waitForEvent("download"),activate(download)]);
    expect(file.suggestedFilename()).toMatch(/^anime-tracker-\d+-recap\.png$/u);
    expect(await page.evaluate(() => window.readerShareCount)).toBe(0);

    await page.setViewportSize({width:1380,height:900});
    await expect.poll(()=>preview.evaluate(img=>img.complete && img.naturalWidth===1080 && img.naturalHeight===1440 &&
        img.getBoundingClientRect().width<=26*parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(true);
    await page.setViewportSize({width:320,height:568});
    await page.getByLabel("分享暱稱").fill("新的暱稱");
    await expect(status).toHaveCount(0);
    await expect(download).toHaveCount(0);
    await expect(share).toHaveCount(0);
    await expect(preview).toHaveCount(0);
});

test("the library keeps its navigation tappable while a light-theme toast remains visible",async ({page,context,baseURL}) => {
    await page.setViewportSize({width:390,height:844});
    await seedLibrary(context,baseURL);
    await open(page);
    await page.locator(".appearance-launch").click();
    await page.locator('[data-preview-theme="paper"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-anime-theme","paper");
    await page.locator("[data-appearance-close]").click();

    await page.evaluate(() => showToast("已加入收藏。",15000));
    const toast = page.locator("#toast-box");
    await expect(toast).toBeVisible();
    const original = await toast.boundingBox();
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const activate = locator => touch ? locator.tap() : locator.click();
    await activate(page.getByRole("button",{name:"我的書房",exact:true}));
    const works = page.locator('#library-studio [data-tab="works"]');
    await expect(works).toBeInViewport({ratio:1});
    expect(await works.evaluate(button => {
        const box = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(box.left + box.width / 2,box.top + box.height / 2));
    })).toBe(true);
    const moved = await toast.boundingBox();
    expect(moved.y).toBeGreaterThan(original.y);
    await activate(works);
    await expect(works).toHaveAttribute("aria-current","page");

    const dismiss = toast.getByRole("button",{name:"關閉"});
    await expect(dismiss).toBeInViewport({ratio:1});
    await expect(dismiss).toHaveCSS("color","rgb(255, 255, 255)");
    expect((await dismiss.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await activate(dismiss);
    await expect(toast).toBeHidden();
});
