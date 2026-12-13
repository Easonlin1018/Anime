"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

async function openApp(page) {
    const response = await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    expect(response?.ok()).toBe(true);
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    expect(Number(release.split("-").at(-1))).toBeGreaterThanOrEqual(28);
    await appReady(page,release);
    return release;
}

async function openAppearance(page) {
    const launch = page.getByRole("button",{name:"外觀",exact:true});
    await launch.click();
    const dialog = page.getByRole("dialog",{name:"外觀",exact:true});
    await expect(dialog).toBeVisible();
    return {dialog,launch};
}

function readAppearance(page) {
    return page.evaluate(() => new Promise((resolve,reject) => {
        const request = indexedDB.open("anime-appearance-v1",1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction("appearance","readonly");
            const get = tx.objectStore("appearance").get("current");
            get.onsuccess = () => {
                const value = get.result;
                resolve({theme:value.theme,preset:value.preset,dim:value.dim,
                    photo:value.photo ? {id:value.photo.id,size:value.photo.bytes.byteLength,
                        signature:[...new Uint8Array(value.photo.bytes,0,3)]} : null});
            };
            get.onerror = () => reject(get.error);
            tx.oncomplete = tx.onabort = () => db.close();
        };
    }));
}

async function testPhoto(page, name, tint) {
    const direct = await page.evaluate((color) => {
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 128;
        const paint = canvas.getContext("2d");
        paint.fillStyle = color;
        paint.fillRect(0,0,96,128);
        paint.fillStyle = "#ffe2b1";
        paint.fillRect(8,16,48,54);
        return canvas.toDataURL("image/png").split(",")[1];
    },tint);
    return {name,mimeType:"image/png",buffer:Buffer.from(direct,"base64")};
}

test("appearance gallery has twelve presets, a last photo option and keeps the chosen theme offline", async ({page,context}) => {
    const release = await openApp(page);
    const root = page.locator("html");
    const {dialog,launch} = await openAppearance(page);
    const cards = dialog.locator("[data-preview-theme]");
    await expect(cards).toHaveCount(13);
    await expect(cards.last()).toHaveAttribute("data-preview-theme","photo");
    await expect(dialog.locator('[aria-pressed="true"]')).toHaveAttribute("data-preview-theme","midnight");
    const initial = await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor + getComputedStyle(el).backgroundImage);

    await dialog.getByRole("button",{name:/^櫻吹雪/u}).click();
    await expect(root).toHaveAttribute("data-anime-theme","sakura");
    await expect(dialog.locator('[aria-pressed="true"]')).toHaveAttribute("data-preview-theme","sakura");
    expect(await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor + getComputedStyle(el).backgroundImage)).not.toBe(initial);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await dialog.getByRole("button",{name:"關閉",exact:true}).click();
    await expect(launch).toBeFocused();
    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await expect(root).toHaveAttribute("data-anime-theme","sakura");
    const reopened = await openAppearance(page);
    await expect(reopened.dialog.locator('[aria-pressed="true"]')).toHaveAttribute("data-preview-theme","sakura");
});

test("photos survive offline use, are safely replaced and are removed in both open tabs", async ({page,context}) => {
    const release = await openApp(page);
    const root = page.locator("html");
    const networkWrites = [];
    page.on("request",request => { if (request.method() === "POST" || request.method() === "PUT") networkWrites.push(request.url()); });
    const {dialog} = await openAppearance(page);
    await dialog.getByRole("button",{name:/^自訂照片/u}).click();
    await expect(dialog.getByText("照片只會留在這個瀏覽器。")).toBeVisible();
    const file = dialog.locator('input[type="file"]');
    await file.setInputFiles(await testPhoto(page,"first.png","#244688"));
    await expect(root).toHaveAttribute("data-anime-theme","photo");
    const first = await readAppearance(page);
    expect(first).toMatchObject({theme:"photo",preset:"midnight",dim:55,photo:{signature:[255,216,255]}});
    expect(first.photo.size).toBeLessThan(2 * 1024 * 1024);
    await expect(dialog.locator('[data-preview-theme="photo"]')).toHaveAttribute("aria-pressed","true");

    await file.setInputFiles({name:"fake.png",mimeType:"image/png",buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"></svg>')});
    await expect(dialog.locator(".appearance-status")).toContainText("請選擇 JPEG");
    expect(await readAppearance(page)).toEqual(first);

    await file.setInputFiles(await testPhoto(page,"another.png","#635024"));
    await expect.poll(async () => (await readAppearance(page)).photo.id).not.toBe(first.photo.id);
    const latest = await readAppearance(page);
    const another = await context.newPage();
    await another.goto(page.url(),{waitUntil:"domcontentloaded"});
    await appReady(another,release);
    await expect(another.locator("html")).toHaveAttribute("data-anime-theme","photo");

    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await expect(root).toHaveAttribute("data-anime-theme","photo");
    expect((await readAppearance(page)).photo.id).toBe(latest.photo.id);
    expect(await root.evaluate(el => el.style.getPropertyValue("--appearance-photo"))).toMatch(/^url\("blob:/u);

    const offline = await openAppearance(page);
    const slider = offline.dialog.getByRole("slider",{name:/背景遮罩/u});
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
        await page.bringToFront();
        await slider.scrollIntoViewIfNeeded();
        const box = await slider.boundingBox();
        await page.touchscreen.tap(box.x + box.width - 5,box.y + box.height / 2);
    } else await slider.press("End");
    await expect.poll(async () => (await readAppearance(page)).dim).toBe(75);
    await expect.poll(async () => (await readAppearance(another)).dim).toBe(75);
    await page.evaluate(() => {
        const decode = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = function () {
            if (!this.src.startsWith("blob:")) return decode.call(this);
            HTMLImageElement.prototype.decode = decode;
            return new Promise(resolve => { window.finishAppearanceDecode = resolve; }).then(() => decode.call(this));
        };
    });
    await offline.dialog.locator('input[type="file"]').setInputFiles(await testPhoto(page,"late.png","#265342"));
    await expect.poll(() => page.evaluate(() => typeof window.finishAppearanceDecode)).toBe("function");
    const otherAppearance = await openAppearance(another);
    await otherAppearance.dialog.getByRole("button",{name:"移除照片",exact:true}).click();
    await expect(another.locator("html")).toHaveAttribute("data-anime-theme","midnight");
    await page.evaluate(() => window.finishAppearanceDecode());
    await expect(offline.dialog.locator(".appearance-status")).toContainText("外觀已在另一個分頁變更");
    await expect(root).toHaveAttribute("data-anime-theme","midnight");
    await expect(another.locator("html")).toHaveAttribute("data-anime-theme","midnight");
    expect((await readAppearance(page)).photo).toBeNull();
    expect(networkWrites).toEqual([]);
    await another.close();
});
