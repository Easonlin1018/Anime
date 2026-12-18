"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const V = require(require("../release-path.cjs")("v11-core.js"));

const keys = { anime:V.STORAGE_KEY, works:V.WORKS_KEY, watched:V.HISTORY_KEY, read:V.MANGA_HISTORY_KEY };
const createdAt = "2026-10-01T08:00:00.000Z";
const trackedAt = "2026-12-01T08:00:00.000Z";
const animeId = "qa-rated-anime";
const unratedId = "qa-unrated-anime";
const mangaId = "qa-rated-manga";
const workId = "qa-rated-manga-work";
const animeNotes = "保留動畫筆記";
const mangaNotes = "保留漫畫筆記";
const mangaTitle = "葬送的芙莉蓮";

function library() {
    const anime = [
        V.migrateAnime({id:animeId,title:"藥師少女的獨語",category:"watching",rating:8.5,
            note:animeNotes,notes:animeNotes,currentEpisode:3,totalEpisodes:24,createdAt,updatedAt:trackedAt}),
        V.migrateAnime({id:unratedId,title:"青春之箱",category:"completed",currentEpisode:2,totalEpisodes:25,createdAt})
    ];
    const manga = V.createStandaloneWork("manga",{id:mangaId,workId,title:mangaTitle,rating:7,
        notes:mangaNotes,currentChapter:5,currentVolume:1,readingStatus:"reading",lastReadAt:trackedAt},createdAt);
    const works = V.migrateWorks(anime,[manga],createdAt);
    const watched = [{id:"qa-watched",animeId,delta:1,episode:3,at:trackedAt,type:"watch"}];
    const read = [{id:"qa-read",workId,mediaId:mangaId,deltaChapters:1,deltaVolumes:0,timestamp:trackedAt}];
    return {anime,works,watched,read};
}

async function prepare(page, context) {
    await context.addInitScript(() => {
        if (location.pathname !== "/Anime/") return;
        const original = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            return url.origin === location.origin ? original(input,options) : Promise.resolve(Response.json({}, {status:404}));
        };
    });
    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    await page.evaluate(({ keys,fixture }) => {
        for (const [name,key] of Object.entries(keys)) localStorage.setItem(key,JSON.stringify(fixture[name]));
    },{keys,fixture:library()});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    return release;
}

async function showTiers(page) {
    const menu = page.locator(".app-nav-secondary");
    if (!await menu.evaluate(node => node.open)) await menu.locator("summary").click();
    await menu.locator('[data-v11-page="tiers"]').click();
    const section = page.locator("#score-tiers-section");
    await expect(section).toBeVisible();
    return section;
}

const animeCard = (tiers,id = animeId) => tiers.locator(`.tier-work[data-score-anime="${id}"]`);
const mangaCard = tiers => tiers.locator(`.tier-work[data-score-manga="${mangaId}"]`);
const editorFor = page => page.locator("#score-editor");
const plotScore = editor => editor.locator('.score-group[data-score-key="plot"] .score-main select');

async function save(editor) {
    await editor.locator('[type="submit"]').click();
    await expect(editor).toBeHidden();
}

async function clear(page,editor) {
    const confirmation = page.waitForEvent("dialog").then(async dialog => {
        const type = dialog.type();
        await dialog.accept();
        return type;
    });
    const [type] = await Promise.all([confirmation,editor.locator("[data-score-clear]").click()]);
    expect(type).toBe("confirm");
    await expect(editor).toBeHidden();
}

function snapshot(page) {
    return page.evaluate(keys => {
        const read = name => JSON.parse(localStorage.getItem(keys[name]) || "[]");
        return {anime:read("anime"),manga:read("works").flatMap(work => work.mediaEntries)
            .find(entry => entry.mediaType === "manga"),watched:read("watched"),read:read("read")};
    },keys);
}

function expectLegacyPreserved(before, after) {
    expect(after.anime.find(row => row.id === animeId)).toMatchObject({rating:8.5,note:animeNotes,notes:animeNotes,currentEpisode:3});
    expect(after.manga).toMatchObject({id:mangaId,rating:7,notes:mangaNotes,currentChapter:5,currentVolume:1});
    expect(after.anime.map(row => row.updatedAt)).toEqual(before.anime.map(row => row.updatedAt));
    expect(after.manga.updatedAt).toBe(before.manga.updatedAt);
    expect(after.watched).toEqual(before.watched);
    expect(after.read).toEqual(before.read);
    expect(after.watched).toHaveLength(1);
    expect(after.read).toHaveLength(1);
}

test("tier chart distinguishes unrated and zero and preserves legacy anime and manga scores", async ({page,context}) => {
    const release = await prepare(page,context);
    const tiers = await showTiers(page);
    const editor = editorFor(page);
    const before = await snapshot(page);
    const initialAnimeGrade = await animeCard(tiers).evaluate(node => node.closest("[data-grade]")?.dataset.grade);
    const initialMangaGrade = await mangaCard(tiers).evaluate(node => node.closest("[data-grade]")?.dataset.grade);
    expect(initialAnimeGrade).toBeTruthy();
    expect(initialMangaGrade).toBeTruthy();
    await expect(animeCard(tiers)).toContainText("85");
    await expect(mangaCard(tiers)).toContainText("70");

    await tiers.locator('[data-tier-filter="anime"]').click();
    await expect(animeCard(tiers)).toBeVisible();
    await expect(mangaCard(tiers)).toBeHidden();
    await tiers.locator('[data-tier-filter="manga"]').click();
    await expect(mangaCard(tiers)).toBeVisible();
    await expect(animeCard(tiers)).toBeHidden();
    await tiers.locator('[data-tier-filter="all"]').click();
    await expect(animeCard(tiers)).toBeVisible();
    await expect(mangaCard(tiers)).toBeVisible();

    const unrated = tiers.locator(".tier-unrated");
    if (!await unrated.evaluate(node => node.open)) await unrated.locator("summary").click();
    const waiting = animeCard(unrated,unratedId);
    await expect(waiting).toBeVisible();
    await waiting.click();
    await expect(editor).toBeVisible();
    await expect(plotScore(editor)).toHaveValue("");
    await plotScore(editor).selectOption("0");
    await save(editor);
    const zero = animeCard(tiers.locator('[data-grade="F-"]'),unratedId);
    await expect(zero).toBeVisible();
    await expect(zero).toContainText(/\b0\b/u);
    await expect(waiting).toHaveCount(0);

    await animeCard(tiers).click();
    await expect(editor).toBeVisible();
    await plotScore(editor).selectOption("9.5");
    await save(editor);
    const updated = animeCard(tiers.locator('[data-grade="SSS"]'));
    await expect(updated).toContainText("95");
    expectLegacyPreserved(before,await snapshot(page));

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    if (!await tiers.isVisible()) await showTiers(page);
    await expect(zero).toBeVisible();
    await updated.click();
    await expect(plotScore(editor)).toHaveValue("9.5");
    await clear(page,editor);
    await expect(animeCard(tiers.locator(`[data-grade="${initialAnimeGrade}"]`))).toContainText("85");
    const final = await snapshot(page);
    expect(final.anime.find(row => row.id === animeId).scorecardUpdatedAt).toBeTruthy();
    expect(final.anime.find(row => row.id === animeId)).not.toHaveProperty("scorecard");
    expectLegacyPreserved(before,final);
});

test("manga scores saved from detail preserve the open notes draft and reading records", async ({page,context}) => {
    await prepare(page,context);
    const before = await snapshot(page);
    await page.locator('[data-v11-page="manga"]').click();
    const card = page.locator("#cross-media-list .manga-card").filter({hasText:mangaTitle});
    await expect(card.locator("[data-score-manga]")).toBeVisible();
    await card.getByRole("button",{name:mangaTitle,exact:true}).click();
    const detail = page.locator("#v11-detail-modal");
    await detail.locator(".manga-detail-edit summary").click();
    const notes = detail.locator('.cross-media-manga-form [name="notes"]');
    await expect(notes).toHaveValue(mangaNotes);
    const draft = "尚未儲存的漫畫筆記";
    await notes.fill(draft);
    const trigger = detail.locator(`[data-score-manga="${mangaId}"]`);
    await trigger.click();
    const editor = editorFor(page);
    await expect(editor).toBeVisible();
    await expect(editor.locator("#score-stage")).toBeVisible();
    await expect(editor.locator("#score-genre")).toBeVisible();
    await expect(editor.locator(".score-group")).toHaveCount(13);
    const plot = editor.locator('.score-group[data-score-key="plot"]');
    await plot.locator(".score-main button").click();
    await expect(plot.locator(".score-parts select")).toHaveCount(5);
    const firstPart = plot.locator(".score-parts select").first();
    await firstPart.selectOption("9.5");
    await save(editor);
    await expect(detail).toBeVisible();
    await expect(notes).toHaveValue(draft);
    await expect(trigger).toBeFocused();
    expectLegacyPreserved(before,await snapshot(page));

    await detail.getByRole("button",{name:"關閉詳細資料"}).click();
    await expect(detail).toBeHidden();
    const tiers = await showTiers(page);
    const updated = mangaCard(tiers.locator('[data-grade="SSS"]'));
    await expect(updated).toContainText("95");
    await updated.click();
    if (!await firstPart.isVisible()) await plot.locator(".score-main button").click();
    await expect(firstPart).toHaveValue("9.5");
    await clear(page,editor);
    await expect(mangaCard(tiers)).toContainText("70");
    const final = await snapshot(page);
    expect(final.manga.scorecardUpdatedAt).toBeTruthy();
    expect(final.manga).not.toHaveProperty("scorecard");
    expectLegacyPreserved(before,final);
});
