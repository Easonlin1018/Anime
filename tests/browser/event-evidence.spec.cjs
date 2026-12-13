"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

test("malformed event settings preserve raw settings and allow collection and history export", async ({page}) => {
    const damaged = {
        anime_event_prefs_v10:"{bad",
        anime_event_overrides_v10:'{"active-event":{"locations":"台北"}}',
        anime_event_anime_overrides_v11:"null",
        anime_event_settings_v10:'{"broken":'
    };
    const fixture = {
        id:"isolated-protected-example",title:"獨立收藏測試",category:"watching",watched:3,currentEpisode:3,
        totalEpisodes:12,note:"保留筆記",rating:8
    };
    const entry = {id:"isolated-history",animeId:fixture.id,change:1,delta:1,at:"2026-12-12T03:10:00.000Z"};
    await page.addInitScript(({damaged,fixture,entry}) => {
        if (location.pathname !== "/Anime/") return;
        if (localStorage.getItem("anime_list_v8_8") === null) {
            localStorage.setItem("anime_list_v8_8",JSON.stringify([fixture]));
            localStorage.setItem("anime_tracker_watch_history_v1",JSON.stringify([entry]));
            for (const [key,value] of Object.entries(damaged)) localStorage.setItem(key,value);
        }
        const originalFetch = window.fetch.bind(window);
        window.fetch = (input,options) => new URL(input instanceof Request ? input.url : String(input),location.href).pathname.endsWith("/events.json")
            ? Promise.resolve(Response.json({events:[{id:"active-event",title:"當期測試展覽",type:"展覽",locations:["台北"]}],archive:[],meta:{fetchStatus:"success"}}))
            : originalFetch(input,options);
        const createUrl = URL.createObjectURL.bind(URL);
        URL.createObjectURL = blob => {
            if (blob?.type === "application/json") window.testEventBackup = blob.text().then(JSON.parse);
            return createUrl(blob);
        };
    },{damaged,fixture,entry});
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.getByRole("button",{name:"正在看",exact:true}).click();
    await expect(page.getByText(fixture.title,{exact:true}).and(page.locator(":visible"))).toBeVisible();
    await page.getByRole("button",{name:"活動",exact:true}).click();
    await expect(page.locator("#event-storage-warning")).toBeVisible();
    await expect(page.locator(".event-card")).toContainText("當期測試展覽");
    expect(await page.evaluate(() => window.__ANIME_STARTUP_STORAGE__.recoveryPending)).toBe(false);
    await page.getByRole("button",{name:"資料管理",exact:true}).click();
    await page.locator("#v11-export").click();
    const backup = await page.evaluate(() => window.testEventBackup);
    expect(backup.anime_list_v8_8[0]).toMatchObject(fixture);
    expect(backup.watchHistory).toContainEqual(entry);
    expect(await page.evaluate(keys => Object.fromEntries(keys.map(key => [key,localStorage.getItem(key)])),Object.keys(damaged))).toEqual(damaged);
});



test("activity dates and source badges require evidence with a distinct role", async ({page}) => {
    await page.clock.setFixedTime(new Date("2026-12-13T02:00:00.000Z"));
    const fields = {type:"展覽",locations:["台北"],publishedAt:"2026-12-12T01:00:00.000Z"};
    const event = (id,title,extra) => ({...fields,id,title,url:"https://media.example/" + id,...extra});
    const rows = [
        event("cache-old","舊快取展覽",{eventStartDate:"2026-12-25",eventStatus:"upcoming",source:"Google News－官方主辦單位",
            discoverySource:"搜尋分類：官方",url:"https://media.example/facebook.com/unverified"}),
        event("closure-only","只找到截止日",{eventEndDate:"2026-12-14",dateEvidence:{kind:"verified",role:"closing"}}),
        event("official","有主辦公告的展覽",{eventStartDate:"2026-12-14",eventEndDate:"2027-01-03",
            dateEvidence:{kind:"verified",role:"event"},publisherVerification:{method:"organizer-page",role:"organizer",
                publisher:"主辦單位甲",url:"https://organizer.example/announcements/event"}}),
        event("recap","市集落幕回顧",{eventStartDate:null,eventEndDate:"2026-12-06",retrospective:true,eventStatus:"expired",
            dateEvidence:{kind:"verified",role:"closing"},publisherVerification:{method:"publisher-page",role:"media",
                publisher:"新聞媒體乙",url:"https://media.example/recap"}})
    ];
    await page.addInitScript(data => {
        const fetchSource = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const address = input instanceof Request ? input.url : String(input);
            if (new URL(address,location.href).pathname.endsWith("/events.json")) {
                return Promise.resolve(Response.json({events:data,archive:[],meta:{fetchStatus:"success"}}));
            }
            return fetchSource(input,options);
        };
    },rows);
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.getByRole("button",{name:"活動",exact:true}).click();
    const card = title => page.locator(".event-card").filter({has:page.getByText(title,{exact:true})});
    await expect(card("舊快取展覽")).toContainText("日期待確認");
    await expect(card("舊快取展覽")).toContainText("來源待確認");
    await expect(card("舊快取展覽")).not.toContainText("12/25");
    await expect(card("只找到截止日")).toContainText("開始日期待確認");
    await expect(card("只找到截止日")).not.toContainText("即將開始");
    await expect(card("有主辦公告的展覽")).toContainText("官方來源");
    await expect(card("有主辦公告的展覽").getByRole("link",{name:"查看核實依據"}))
        .toHaveAttribute("href","https://organizer.example/announcements/event");
    await expect(card("市集落幕回顧")).toHaveCount(0);
    await page.locator('#event-tabs [data-tab="archive"]').click();
    await expect(card("市集落幕回顧")).toContainText("媒體報導");
    await expect(card("市集落幕回顧")).toContainText("已結束");
});



test("the updated activity cache archives past reports under their original IDs", async ({page}) => {
    const catalog = require("./fixtures/activity-evidence-v29.json");
    const dates = [["gnn-309443","2026-08-05","2026-08-20"],
        ["gnn-315692","2026-11-27","2026-12-06"], ["gnn-316471",null,"2026-12-06"]];
    await page.clock.setFixedTime(new Date("2026-12-13T02:00:00.000Z"));
    const reports = dates.map(([id,start,end]) => {
        expect(catalog.events.some(row => row.id === id)).toBe(false);
        const row = catalog.archive.find(row => row.id === id);
        expect(row).toMatchObject({id,eventStartDate:start,eventEndDate:end,eventStatus:"expired",dateEvidence:{kind:"verified"},
            publisherVerification:{role:"media"}});
        return row;
    });
    await page.addInitScript(data => {
        const original = window.fetch.bind(window);
        window.fetch = (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            return url.pathname.endsWith("/events.json") ? Promise.resolve(Response.json(data)) : original(input,options);
        };
    },{events:[],archive:reports,meta:{fetchStatus:"success"}});
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.getByRole("button",{name:"活動",exact:true}).click();
    await expect(page.locator(".event-card")).toHaveCount(0);
    await page.locator('#event-tabs [data-tab="archive"]').click();
    await expect(page.locator(".event-card")).toHaveCount(2);
    await expect(page.getByText(reports[0].title,{exact:true})).toHaveCount(0);
    for (const [i,row] of reports.entries()) {
        if (i === 0) continue;
        const card = page.locator(".event-card").filter({has:page.getByText(row.title,{exact:true})});
        await expect(card).toContainText(i === 2 ? "落幕回顧" : "已結束");
        await expect(card).toContainText("媒體報導");
        const period = card.locator(".event-date");
        const expected = [row.eventStartDate,row.eventEndDate].filter(Boolean).map(date => date.replaceAll("-","/"));
        for (const day of expected) await expect(period).toContainText(day);
    }
});

test("invalid activity restore leaves valid stored preferences intact", async ({page}) => {
    const original = {fixture:{state:"going",dismissed:false}};
    await page.addInitScript(data => {
        if (localStorage.getItem("anime_event_prefs_v10") === null) {
            localStorage.setItem("anime_event_prefs_v10", JSON.stringify(data));
        }
    },original);
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.getByRole("button",{name:"活動",exact:true}).click();
    await page.locator("#event-import-file").setInputFiles({name:"invalid.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({prefs:[]}))});
    await expect(page.getByText(/活動資料格式錯誤/)).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("anime_event_prefs_v10")))).toEqual(original);
    await expect(page.locator("#event-storage-warning")).toBeHidden();
    await page.locator("#event-import-file").setInputFiles({name:"settings-only.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({settings:{region:"高雄"}}))});
    await expect(page.getByText(/活動收藏與修正資料已還原/)).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("anime_event_prefs_v10")))).toEqual(original);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("anime_event_settings_v10")))).toEqual({region:"高雄"});
});

test("activity restore rolls back every supplied field after a quota error", async ({page}) => {
    const keys = ["anime_event_prefs_v10","anime_event_settings_v10"];
    const original = ['{"fixture":{"state":"going","dismissed":false}}','{"region":"台北"}'];
    await page.addInitScript(({keys,original}) => {
        keys.forEach((key,i) => { if (localStorage.getItem(key) === null) localStorage.setItem(key,original[i]); });
    },{keys,original});
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.getByRole("button",{name:"活動",exact:true}).click();
    await page.evaluate(keys => {
        const originalWrite = Storage.prototype.setItem;
        window.activityWrites = [];
        Storage.prototype.setItem = function (key,value) {
            if (keys.includes(key)) window.activityWrites.push(key);
            if (key === keys[1]) throw new DOMException("Test quota","QuotaExceededError");
            return originalWrite.call(this,key,value);
        };
    },keys);
    await page.locator("#event-import-file").setInputFiles({name:"activity.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({prefs:{fixture:{state:"want"}},settings:{region:"台北市大安區"}}))});
    await expect(page.getByText(/活動資料尚未儲存/)).toBeVisible();
    expect(await page.evaluate(() => window.activityWrites)).toEqual([keys[0],keys[1],keys[0]]);
    expect(await page.evaluate(keys => keys.map(key => localStorage.getItem(key)),keys)).toEqual(original);
    expect(await page.evaluate(() => localStorage.getItem("anime_tracker_startup_pending_v1"))).toBeNull();
});
