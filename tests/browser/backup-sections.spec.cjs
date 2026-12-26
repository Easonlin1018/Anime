"use strict";

const { readFile } = require("node:fs/promises");
const { basename, dirname } = require("node:path");
const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const core = require("../release-path.cjs")("v11-core.js");
const V = require(core);
const release = basename(dirname(core));

const at = "2026-07-20T00:00:00.000Z";
const animeId = "backup-sections-anime";
const workId = "backup-sections-work";
const mangaId = "backup-sections-manga";
const seed = (name, episode, chapter) => {
    const anime = V.migrateAnime({id:animeId,title:"合成動畫",createdAt:at,updatedAt:at,
        category:"watching",currentEpisode:episode,totalEpisodes:12},at);
    const manga = {id:mangaId,mediaType:"manga",title:"合成漫畫",createdAt:at,updatedAt:at,currentChapter:chapter};
    return {
        [V.STORAGE_KEY]:[anime],
        [V.WORKS_KEY]:V.migrateWorks([anime],[{workId,title:manga.title,mediaEntries:[manga]}],at),
        [V.HISTORY_KEY]:[{id:name + "-watched",animeId,title:anime.title,episode,delta:1,at}],
        [V.MANGA_HISTORY_KEY]:[{id:name + "-read",workId,mediaId:mangaId,deltaChapters:1,deltaVolumes:0,timestamp:at}]
    };
};

async function openBackup(page, context, baseURL, data) {
    await context.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
    await context.addInitScript(data => {
        for (const [key,records] of Object.entries(data)) {
            if (localStorage.getItem(key) === null) localStorage.setItem(key,JSON.stringify(records));
        }
    },data);
    const response = await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    expect(response.ok()).toBe(true);
    await appReady(page,release);
    expect(await page.evaluate(() => window.__ANIME_STARTUP_STORAGE__?.recoveryPending)).toBe(false);
    await page.locator('[data-v11-page="data"]').click();
}

async function downloadJSON(page, button) {
    const [download] = await Promise.all([page.waitForEvent("download"),button.click()]);
    expect(download.suggestedFilename()).toMatch(/\.json$/u);
    return JSON.parse(await readFile(await download.path(),"utf8"));
}

function exportCollection(page) {
    return downloadJSON(page,page.locator("#v11-export"));
}

async function exportFromOtherProfile(browser, baseURL, data) {
    const context = await browser.newContext({baseURL,acceptDownloads:true});
    try {
        const page = await context.newPage();
        await openBackup(page,context,baseURL,data);
        return await exportCollection(page);
    } finally {
        await context.close();
    }
}

async function uploadBackup(page, backup) {
    await page.locator("#v11-import-file").setInputFiles({
        name:"synthetic-collection.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(backup))
    });
    const modal = page.locator("#v11-import-modal");
    await expect(modal).toBeVisible();
    return modal;
}

function recordConfirmations(page) {
    const messages = [];
    page.on("dialog",async dialog => {
        messages.push({type:dialog.type(),message:dialog.message()});
        await dialog.accept();
    });
    return messages;
}

function progress(backup) {
    const anime = backup[V.STORAGE_KEY].map(row => [row.id,row.currentEpisode]);
    const manga = backup.works.flatMap(work => work.mediaEntries)
        .filter(row => row.mediaType === "manga").map(row => [row.id,row.currentChapter]);
    return {anime,manga};
}

const historySections = [["watchHistory","觀看紀錄"],[V.MANGA_HISTORY_KEY,"漫畫閱讀紀錄"]];

for (const [omitted,label] of historySections) {
    test(`overwriting a partial export preserves the destination ${omitted}`,async ({browser,context,page,baseURL}) => {
        const source = await exportFromOtherProfile(browser,baseURL,seed("source",5,8));
        await openBackup(page,context,baseURL,seed("destination",2,3));
        const before = await exportCollection(page);
        const [included] = historySections.find(([key]) => key !== omitted);
        for (const [key] of historySections) {
            expect(source[key]).toHaveLength(1);
            expect(before[key]).toHaveLength(1);
            expect(source[key][0].id).not.toBe(before[key][0].id);
        }
        expect(progress(source)).not.toEqual(progress(before));

        const partial = { ...source };
        delete partial[omitted];
        const modal = await uploadBackup(page,partial);
        const preview = await modal.locator("#v11-import-preview").innerText();
        const replace = modal.locator('[data-import-mode="replace"]');
        expect.soft(preview).toContain("部分備份");
        expect.soft(preview).not.toContain("完整備份");
        expect.soft(preview).toMatch(new RegExp(`未包含[^｜。]*${label}|${label}[^｜。]*未包含`,"u"));
        expect.soft(await replace.innerText()).toBe("只覆蓋檔內資料");

        const confirmations = recordConfirmations(page);
        await replace.click();
        await expect(modal).toBeHidden();
        expect.soft(confirmations).toEqual([{type:"confirm",message:expect.stringContaining("未包含的資料會保留")}]);
        const after = await exportCollection(page);
        expect.soft(after[omitted],`${label}未包含在檔案內，目的地紀錄應保留`).toEqual(before[omitted]);
        expect(after[included]).toEqual(source[included]);
        expect(progress(after)).toEqual(progress(source));
    });
}

test("a complete empty export can clear both histories and restore them through the backup UI",async ({browser,context,page,baseURL}) => {
    const empty = await exportFromOtherProfile(browser,baseURL,{});
    for (const field of [V.STORAGE_KEY,"works","mediaEntries",...historySections.map(([key]) => key)]) {
        expect(empty[field]).toEqual([]);
    }
    await openBackup(page,context,baseURL,seed("destination",2,3));
    const before = await exportCollection(page);
    for (const [key] of historySections) expect(before[key]).toHaveLength(1);

    const modal = await uploadBackup(page,empty);
    await expect(modal.locator("#v11-import-preview")).toContainText("完整備份");
    const replace = modal.locator('[data-import-mode="replace"]');
    await expect(replace).toHaveText("完全覆蓋");
    const confirmations = recordConfirmations(page);
    await replace.click();
    await expect(modal).toBeHidden();
    expect(confirmations).toEqual([
        {type:"confirm",message:expect.stringMatching(/0 部作品|沒有任何作品/u)},
        {type:"confirm",message:expect.stringMatching(/完全覆蓋.*還原點/u)}
    ]);
    const cleared = await exportCollection(page);
    expect(progress(cleared)).toEqual({anime:[],manga:[]});
    for (const [key] of historySections) expect(cleared[key]).toEqual([]);

    const points = page.locator("#v11-restores");
    const downloadPoint = points.getByRole("button",{name:"匯出還原點 JSON",exact:true});
    await expect(downloadPoint).toHaveCount(1);
    const [point] = await downloadJSON(page,downloadPoint);
    expect(progress(point.data)).toEqual(progress(before));
    for (const [key] of historySections) expect(point.data[key]).toEqual(before[key]);
    await points.getByRole("button",{name:"還原",exact:true}).click();
    await expect(page.getByText("還原完成",{exact:true})).toBeVisible();
    expect(confirmations.at(-1)).toEqual({type:"confirm",message:expect.stringContaining("確定還原")});
    const restored = await exportCollection(page);
    expect(progress(restored)).toEqual(progress(before));
    for (const [key] of historySections) expect(restored[key]).toEqual(before[key]);
});
