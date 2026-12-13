"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const V = require(require("../release-path.cjs")("v11-core.js"));

const title = "葬送的芙莉蓮";
const mediaId = "qa-adaptation-media";
const workId = "qa-adaptation-work";
const stamp = "2026-12-09T09:00:00.000Z";

function fixture() {
    const work = V.createStandaloneWork("manga",{ id:mediaId,workId,title,
        animeAdaptedToChapter:59,animeAdaptedToVolume:7,currentChapter:95,currentVolume:12,rating:9,notes:"既有漫畫筆記"
    },stamp);
    return {works:[work],history:[{id:"qa-reading-progress",workId,mediaId,deltaChapters:1,deltaVolumes:0,timestamp:stamp}]};
}

async function openFixture(page,context,data = fixture()) {
    await context.addInitScript(() => {
        if (location.pathname !== "/Anime/") return;
        const request = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin !== location.origin) return Promise.resolve(Response.json({}, {status:404}));
            return request(input,options);
        };
    });
    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    await page.evaluate(({data,worksKey,historyKey}) => {
        localStorage.setItem(worksKey,JSON.stringify(data.works));
        localStorage.setItem(historyKey,JSON.stringify(data.history));
    },{data,worksKey:V.WORKS_KEY,historyKey:V.MANGA_HISTORY_KEY});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    return release;
}

async function openAdaptation(page) {
    await page.locator('[data-v11-page="manga"]').click();
    await page.locator("#cross-media-list").getByRole("button",{name:title,exact:true}).click();
    const details = page.getByRole("dialog",{name:title,exact:true}).locator("[data-manga-adaptation]");
    await details.getByText("動畫改編範圍",{exact:true}).click();
    return details;
}

async function addCoverage(panel,{ id,label,format,edition,editionLabel = "",chapters = "",volumes = "",citation = "" }) {
    await panel.getByText("新增改編範圍",{exact:true}).click();
    const form = panel.locator('.manga-adaptation-form[data-coverage-id=""]');
    await form.getByLabel("動畫的 AniList 網址或 ID").fill(id);
    await form.getByLabel("季別或劇場版名稱").fill(label);
    await form.getByLabel("動畫型態").selectOption(format);
    await form.getByLabel("漫畫版本",{exact:true}).selectOption(edition);
    if (editionLabel) await form.getByLabel("其他版本名稱").fill(editionLabel);
    if (chapters) await form.getByLabel("涵蓋話數").fill(chapters);
    if (volumes) await form.getByLabel("涵蓋冊數").fill(volumes);
    if (citation) {
        await form.getByLabel("來源網址").fill(citation);
        await form.getByLabel("核對日期").fill("2026-12-10");
    }
    await form.getByRole("button",{name:"儲存改編範圍"}).click();
}

test("manga adaptation keeps editions and cuts separate and preserves existing data through offline edit and removal", async ({page,context}) => {
    const release = await openFixture(page,context);
    const panel = await openAdaptation(page);
    await expect(panel).toContainText("目前沒有已記錄的改編範圍");
    await expect(panel).toContainText("舊版自填範圍未指定季別或漫畫版本 · 第 59 話 · 第 7 冊");
    await expect(panel).toContainText("目前沒有可核對的接續建議");

    await context.setOffline(true);
    await addCoverage(panel,{id:"https://anilist.co/anime/154587/",label:"第一季",format:"TV",edition:"ja-serialization",
        chapters:"1–3、5–8",citation:"https://example.org/manual-edition-note"});
    const season = panel.locator('[data-adaptation-anime="154587"]');
    await expect(season.getByText("1–3、5–8 話",{exact:true})).toBeVisible();
    await expect(season).toContainText("話數區間有跳章");
    await expect(season.getByRole("link",{name:"人工引用來源"})).toHaveAttribute("href","https://example.org/manual-edition-note");
    await expect(season).toContainText("核對日期 2026-12-10");
    await expect(panel.getByText(/可從第.*話接續/u)).toHaveCount(0);

    await addCoverage(panel,{id:"1900001773",label:"劇場版",format:"MOVIE",edition:"ja-volume",volumes:"2–3"});
    const movie = panel.locator('[data-adaptation-anime="1900001773"]');
    await expect(movie.getByText("2–3 冊",{exact:true})).toBeVisible();
    await expect(panel.locator("[data-adaptation-anime]")).toHaveCount(2);
    await expect(movie).toContainText("人工記錄");

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await openAdaptation(page);
    await movie.getByText("劇場版 · 日文單行本",{exact:true}).click();
    await movie.getByText("編輯這筆範圍",{exact:true}).click();
    await movie.getByLabel("涵蓋冊數").fill("3–4");
    await movie.getByRole("button",{name:"儲存改編範圍"}).click();
    await expect(movie.getByText("3–4 冊",{exact:true})).toBeVisible();
    await movie.getByText("編輯這筆範圍",{exact:true}).click();
    page.once("dialog",dialog => dialog.accept());
    await movie.getByRole("button",{name:"移除這筆範圍"}).click();
    await expect(movie).toHaveCount(0);
    await expect(season).toHaveCount(1);

    const stored = await page.evaluate(({worksKey,historyKey}) => ({
        entry:JSON.parse(localStorage.getItem(worksKey))[0].mediaEntries[0],history:JSON.parse(localStorage.getItem(historyKey))
    }),{worksKey:V.WORKS_KEY,historyKey:V.MANGA_HISTORY_KEY});
    expect(stored.entry).toMatchObject({id:mediaId,animeAdaptedToChapter:59,animeAdaptedToVolume:7,
        currentChapter:95,currentVolume:12,rating:9,notes:"既有漫畫筆記"});
    expect(stored.entry.adaptationCoverage.filter(item => item.deletedAt)).toHaveLength(1);
    expect(stored.history).toEqual(fixture().history);
});

test("the official Shangri-La Frontier continuation applies only to the exact manga, first season and English edition", async ({page,context}) => {
    const name = "Shangri-La Frontier";
    const works = [["official","122063"],["same-title","188001"]].map(([id,sourceId]) => V.createStandaloneWork("manga",{
        id,title:name,currentChapter:12,sourceProvider:"anilist",sourceId,anilistMangaId:sourceId,
        sourceUrl:`https://anilist.co/manga/${sourceId}`,sourceFormat:"MANGA",dataSource:"AniList"
    },stamp));
    works.push(V.createStandaloneWork("manga",{id:"raw-cross-id",title:name,currentChapter:12,
        sourceProvider:"wikidata",sourceId:"Q42",sourceUrl:"https://www.wikidata.org/wiki/Q42",dataSource:"Wikidata",anilistMangaId:"122063"
    },stamp));
    await openFixture(page,context,{works,history:[]});
    await page.locator('[data-v11-page="manga"]').click();
    const modal = page.getByRole("dialog",{name,exact:true});
    const panel = modal.locator("[data-manga-adaptation]");
    await page.locator('#cross-media-list button[data-media-id="official"][data-open-work]').click();
    await panel.getByText("動畫改編範圍",{exact:true}).click();
    await panel.getByText("第一季 · 講談社英文單行本",{exact:true}).click();
    const season = panel.locator('[data-adaptation-anime="151970"]');
    await expect(season.locator("[data-adaptation-recommendation]")).toHaveText("可從第 7 冊接續。");
    await expect(season).toContainText("接續話數與完整涵蓋範圍未確認");
    await expect(season).toContainText("核對日期 2026-12-13");
    await expect(season.getByRole("link",{name:"講談社官方來源"})).toHaveAttribute("href",
        "https://kodansha.us/2024/04/05/kodanshas-spring-2024-anime-season/");
    await expect(season.getByText(/第 59 話|1–6 冊/u)).toHaveCount(0);
    const stored = await page.evaluate(workKey => JSON.parse(localStorage.getItem(workKey)),V.WORKS_KEY);
    expect(stored.flatMap(work => work.mediaEntries).find(entry => entry.id === "official").adaptationCoverage).toBeUndefined();

    await addCoverage(panel,{id:"151970",label:"第一季",format:"TV",edition:"ja-volume",volumes:"1–12"});
    const official = panel.locator('[data-adaptation-anime="151970"][data-edition-kind="other"]');
    await official.getByText("第一季 · 講談社英文單行本",{exact:true}).click();
    await expect(official.locator("[data-adaptation-recommendation]")).toBeVisible();
    await addCoverage(panel,{id:"151970",label:"第一季",format:"TV",edition:"other",editionLabel:"講談社英文單行本",
        volumes:"1–9",citation:"https://example.org/alternative-range"});
    await expect(official).toContainText("範圍或來源有衝突");
    await expect(official.getByText("1–9 冊",{exact:true})).toBeVisible();
    await expect(official).toContainText("出版方記錄的接續冊數 · 第 7 冊");
    await expect(official.locator("[data-adaptation-recommendation]")).toHaveCount(0);
    for (const id of ["same-title","raw-cross-id"]) {
        await page.keyboard.press("Escape");
        await expect(modal).toBeHidden();
        await page.locator(`#cross-media-list button[data-media-id="${id}"][data-open-work]`).click();
        await panel.getByText("動畫改編範圍",{exact:true}).click();
        await expect(panel).toContainText("目前沒有可核對的接續建議");
        await expect(panel.locator("[data-adaptation-recommendation]")).toHaveCount(0);
    }
});
