"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");

async function openPage(page, name) {
    const button = page.locator('[data-v11-page="' + name + '"]');
    if (!await button.isVisible()) await page.locator(".app-nav-secondary > summary").click();
    await button.click();
}

async function openPreview(page) {
    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{ timeout:55_000 });
    await page.locator("#open-app").click();
    await appReady(page,preview.headers()["x-anime-preview-release"]);
}

test("data tools show one local backup flow before diagnostics, with clear reminder and event information", async ({ page }, info) => {
    const narrow = page.viewportSize().width < 480;
    if (narrow) await page.setViewportSize({width:320,height:667});
    async function checkLayout(name) {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if (narrow) await info.attach(name,{body:await page.screenshot(),contentType:"image/png"});
    }
    const episodeDate = "2099-06-18T12:30:00.000Z";
    const mangaDate = "2099-06-19";
    const event = {
        id:"t09-event",title:"測試動畫展",source:"主辦單位官方公告",url:"https://event.example/exhibition",
        eventStartDate:"2099-06-20",eventEndDate:"2099-06-22",eventStatus:"upcoming",type:"展覽",locations:["台北"],
        dateEvidence:{kind:"verified",role:"event",url:"https://event.example/exhibition"},
        publisherVerification:{method:"organizer-page",role:"organizer",publisher:"展覽主辦",url:"https://organizer.example/exhibition"}
    };
    await page.addInitScript(({ episodeDate, mangaDate, event }) => {
        if (location.pathname !== "/Anime/") return;
        if (!sessionStorage.getItem("seed-t09")) {
            localStorage.setItem("anime_list_v8_8",JSON.stringify([{
                id:"t09-anime",title:"測試動畫",category:"watching",currentEpisode:1,totalEpisodes:12,
                reminderEnabled:true,nextEpisodeAt:episodeDate
            }]));
            localStorage.setItem("anime_tracker_works_v1",JSON.stringify([{
                workId:"t09-manga",title:"測試漫畫",mediaEntries:[{
                    id:"t09-manga-entry",title:"測試漫畫",mediaType:"manga",status:"releasing",
                    reminderEnabled:true,nextChapterDate:mangaDate
                }]
            }]));
            sessionStorage.setItem("seed-t09","1");
        }
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.pathname === "/Anime/events.json" && url.origin === location.origin) {
                return Promise.resolve(Response.json({ events:[event],archive:[],meta:{ fetchStatus:"success" } }));
            }
            return fetchOriginal(input,options);
        };
    },{ episodeDate,mangaDate,event });

    await openPreview(page);

    await openPage(page,"data");
    await expect(page.locator(".data-status-list")).toContainText("這台裝置的瀏覽器");
    await expect(page.locator("#v11-data-sync-status")).toHaveText("尚未設定");
    await expect(page.locator("#v11-last-export")).toHaveText("尚未記錄");
    await expect(page.locator("#v11-storage-diagnostics")).toBeHidden();
    await expect(page.locator("#v11-backup-verify")).toBeHidden();
    await expect(page.locator("#v11-import-file")).toHaveCount(1);
    await checkLayout("data-management");
    const [download] = await Promise.all([page.waitForEvent("download"),page.locator("#v11-export").click()]);
    expect(download.suggestedFilename()).toMatch(/^anime_tracker_v11_.*\.json$/u);
    await expect(page.locator("#v11-last-export")).not.toHaveText("尚未記錄");
    await page.locator("#v11-storage-tools > summary").click();
    await expect(page.locator("#v11-storage-diagnostics")).toBeVisible();
    await page.locator("#v11-backup-tools > summary").click();
    await expect(page.locator("#v11-backup-verify")).toBeVisible();

    await openPage(page,"sync");
    await expect(page.locator("#v11-sync-status")).toContainText("尚未設定雲端同步");
    await expect(page.locator("#v11-sync-email")).toBeHidden();
    await expect(page.locator("#settings-section")).not.toContainText(/匯出資料|匯入還原/u);

    await openPage(page,"reminders");
    const reminders = page.locator("#v11-reminders");
    await expect(reminders.getByRole("heading",{ name:"動畫下一集" })).toBeVisible();
    await expect(reminders.getByRole("heading",{ name:"漫畫下一話" })).toBeVisible();
    await expect(reminders.locator("time").first()).toHaveAttribute("datetime",episodeDate);
    await expect(reminders.getByRole("button",{ name:"設定下一話時間 測試漫畫" })).toBeVisible();
    await expect(page.locator("#v11-notifications")).toBeHidden();
    await checkLayout("reminders");

    await openPage(page,"events");
    const card = page.locator("#event-list .event-card");
    const facts = card.locator(".event-key-facts");
    await expect(facts.locator(".event-date")).toBeVisible();
    await expect(facts.locator(".event-trust")).toContainText("官方來源");
    await expect(facts.getByRole("link",{name:"查看核實依據"})).toHaveAttribute("href",event.publisherVerification.url);
    await expect(facts.getByRole("link",{ name:"查看原始資料" })).toHaveAttribute("href",event.url);
    await expect(page.locator("#event-secondary-tools .event-toolbar")).toBeHidden();
    await checkLayout("events");
});

test("activity status leaves raw source, fetch and render diagnostics inside the collapsed tools", async ({ page }) => {
    const lastSuccessfulUpdateAt = "2026-12-12T09:30:00.000Z";
    const lastAttemptAt = "2026-12-13T09:30:00.000Z";
    const event = { id:"event-diagnostic",title:"活動診斷測試展",url:"https://event.example/exhibition",locations:["台北"] };
    await page.addInitScript(() => {
        if (location.pathname !== "/Anime/") return;
        window.eventFixture = { status:503 };
        const fetchOriginal = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.pathname === "/Anime/events.json" && url.origin === location.origin) {
                const { status, ...data } = window.eventFixture;
                return Promise.resolve(status ? new Response(null,{status}) : Response.json(data));
            }
            return fetchOriginal(input,options);
        };
    });
    await openPreview(page);
    await openPage(page,"events");

    const status = page.locator("#event-status");
    const statusTime = status.locator("time");
    const diagnostics = page.locator("#event-diagnostics");
    const tools = page.locator("#event-secondary-tools > summary");
    const card = page.locator("#event-list").getByText(event.title,{ exact:true });
    const reloadWith = async data => {
        await page.evaluate(value => { window.eventFixture = value; },data);
        await page.getByRole("button",{name:"重新載入",exact:true}).click();
    };
    const expectDiagnostics = async (message,details) => {
        await expect(status).toContainText(message);
        await expect(status).not.toContainText(/429|HTTP|events\.json|快取沿用|新活動|測試技術訊息/i);
        await expect(diagnostics).toBeHidden();
        await tools.click();
        await expect(diagnostics).toBeVisible();
        await expect(diagnostics).toContainText(details);
        await tools.click();
    };

    await expectDiagnostics("暫時無法取得活動資料","events.json HTTP 503");
    await expect(statusTime).toHaveCount(0);

    await reloadWith({ events:[],archive:[],meta:{fetchStatus:"not-run"} });
    await expect(status).toHaveText("活動資料尚未更新。");

    await reloadWith({ events:[event],archive:[],meta:{fetchStatus:"success",updatedAt:lastSuccessfulUpdateAt} });
    await expect(status).toContainText("目前的活動資料可查看");
    await expect(statusTime).toHaveAttribute("datetime",lastSuccessfulUpdateAt);
    await expect(card).toBeVisible();

    await reloadWith({ events:[event],archive:[],meta:{fetchStatus:"partial",lastSuccessfulUpdateAt,
        rateLimitedCount:2,sourceErrors:[{source:"RSS",error:"HTTP 429 測試技術訊息"}] } });
    await expectDiagnostics("部分來源尚未更新，仍可查看","HTTP 429 測試技術訊息");
    await expect(statusTime).toHaveAttribute("datetime",lastSuccessfulUpdateAt);
    await expect(card).toBeVisible();

    await reloadWith({ events:[event],archive:[],meta:{fetchStatus:"error",updatedAt:lastAttemptAt,lastAttemptAt,
        lastSuccessfulUpdateAt,lastError:"上游 RSS 測試技術訊息"} });
    await expectDiagnostics("更新暫時失敗，仍可查看先前","上游 RSS 測試技術訊息");
    await expect(statusTime).toHaveAttribute("datetime",lastSuccessfulUpdateAt);
    await expect(card).toBeVisible();

    await reloadWith({ status:429 });
    await expectDiagnostics("更新暫時失敗，仍可查看先前","events.json HTTP 429");
    await expect(card).toBeVisible();

    await reloadWith({ events:[{ ...event, title:"載入失敗的活動",locations:42 }],archive:[],
        meta:{fetchStatus:"success",updatedAt:lastAttemptAt} });
    await expectDiagnostics("更新暫時失敗，仍可查看先前","顯示失敗");
    await expect(statusTime).toHaveAttribute("datetime",lastSuccessfulUpdateAt);
    await expect(card).toBeVisible();
    await expect(page.locator("#event-list")).not.toContainText("載入失敗的活動");
});
