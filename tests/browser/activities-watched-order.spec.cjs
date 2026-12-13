"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

test("activity order prioritizes explicitly completed anime without changing date order inside each group", async ({page}) => {
    await page.clock.setFixedTime(new Date("2026-12-13T02:00:00.000Z"));
    const title = {
        moon:"月面鐵路通信",
        clock:"齒輪向日葵",
        harbor:"白鯨港信箱",
        sky:"流星商隊日記"
    };
    const completed = "completed";
    const anime = (id,name,category,watched) => ({
        id,title:name,category,watched,currentEpisode:watched,totalEpisodes:12,
        notes:"保留個人筆記"
    });
    const works = [
        anime("clock",title.clock,"backlog",0),
        anime("harbor",title.harbor,"watching",4),
        anime("sky",title.sky,"backlog",0),
        anime("moon",title.moon,completed,12),
        anime("moon-sequel",title.moon+" 第二季","backlog",0),
        anime("library","雪鴞圖書館（週年紀念版）",completed,12),
        {...anime("deleted",title.harbor,completed,12),deletedAt:"2026-12-12T13:00:00.000Z",category:"_deleted"}
    ];
    const exhibition = (id,name,eventStartDate,eventEndDate) => ({
        id,title:name,eventStartDate,eventEndDate,url:"https://event.example/"+id,
        type:"展覽",locations:["台北"],dateEvidence:{kind:"verified",role:"event"}
    });
    const events = [
        exhibition("unwatched",title.clock+"・報到會","2026-12-01","2026-12-16"),
        exhibition("completed-later",title.moon+"・期間限定展","2026-12-17","2026-12-21"),
        exhibition("later-unwatched",title.sky+"・合作者市集","2026-12-09","2026-12-18"),
        exhibition("multi",Object.values(title).join(" × ")+"・聯合展","2026-12-15","2026-12-24"),
        exhibition("completed-active","《"+title.moon+"》第一季主題放映","2026-12-09","2026-12-17"),
        exhibition("excluded",title.moon+"・同名博覽會","2026-12-05","2026-12-15"),
        exhibition("only-deleted",title.harbor+"・海灣拍照會","2026-12-02","2026-12-16"),
        exhibition("sequel","《"+title.moon+" 第二季》先行放映","2026-12-03","2026-12-17"),
        exhibition("untracked-sequel","《"+title.moon+" 第三季》公開錄影","2026-12-04","2026-12-17"),
        exhibition("base-title","《雪鴞圖書館》紀念展","2026-12-07","2026-12-17"),
        exhibition("after-quote","《"+title.moon+"》動畫第二季試映","2026-12-05","2026-12-17"),
        exhibition("before-quote","劇場版《"+title.moon+"》首映","2026-12-06","2026-12-17"),
        exhibition("title-separator","《"+title.moon+"》 × 劇場版《"+title.clock+"》雙作展","2026-12-16","2026-12-20")
    ];
    const archive = [
        exhibition("recent-unwatched",title.sky+"・活動後記","2026-12-09","2026-12-12"),
        exhibition("older-completed",title.moon+"・活動紀錄","2026-12-05","2026-12-08")
    ];
    await page.addInitScript(({works,events,archive}) => {
        if (location.pathname !== "/Anime/") return;
        if (localStorage.getItem("anime_list_v8_8") === null) {
            localStorage.setItem("anime_list_v8_8",JSON.stringify(works));
            localStorage.setItem("anime_event_anime_overrides_v11",JSON.stringify({excluded:{excludeAnimeIds:["moon"]}}));
        }
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.pathname === "/Anime/events.json") return Promise.resolve(Response.json({events,archive,meta:{fetchStatus:"success"}}));
            return nativeFetch(input,options);
        };
    },{works,events,archive});
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    const navigation = name => page.locator('[data-v11-page="'+name+'"]');
    await navigation("events").click();
    const titles = page.locator("#event-list .event-title");
    const state = () => page.evaluate(() => {
        const keys = ["anime_list_v8_8","anime_event_prefs_v10","anime_event_anime_overrides_v11","anime_tracker_watch_history_v1"];
        return Object.fromEntries(keys.map(key => [key,localStorage.getItem(key)]));
    });
    const baseline = await state();
    await expect(titles).toHaveText([9,4,3,12,1,0,6,7,8,5,10,11,2].map(index => events[index].title));
    await page.locator('#event-tabs [data-tab="archive"]').click();
    await expect(titles).toHaveText([archive[1].title,archive[0].title]);
    await navigation("anime").click();
    expect(await state()).toEqual(baseline);

    // Complete a collection record through the normal storage path while the activity tab is in the background.
    expect(await page.evaluate(async () => {
        const original = checkAndAddSequel;
        checkAndAddSequel = async () => {};
        try { return await moveCategory("clock","completed"); }
        finally { checkAndAddSequel = original; }
    })).toBe(true);
    await navigation("events").click();
    await page.locator('#event-tabs [data-tab="all"]').click();
    await expect(titles).toHaveText([0,9,4,3,12,1,6,7,8,5,10,11,2].map(index => events[index].title));
    const updated = await state();
    expect(JSON.parse(updated.anime_list_v8_8).find(work=>work.id==="clock").category).toBe("completed");
    expect(updated.anime_event_prefs_v10).toBe(baseline.anime_event_prefs_v10);
    expect(updated.anime_event_anime_overrides_v11).toBe(baseline.anime_event_anime_overrides_v11);
    expect(updated.anime_tracker_watch_history_v1).toBe(baseline.anime_tracker_watch_history_v1);
});
