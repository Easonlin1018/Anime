"use strict";

const {createServer,get} = require("node:http");
const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

test.use({timezoneId:"America/Los_Angeles"});

test("ended events expire at Taipei midnight after seven days even with an offline feed", async ({page,baseURL}) => {
    const row = (id, title, eventEndDate, fields = {}) => ({
        id,title,eventEndDate,type:"展覽",locations:["台北"],url:"https://event.example/"+id,
        dateEvidence:{kind:"verified",role:"event"},...fields
    });
    const feed = {
        events:[
            row("ends-today","年初最後一天的展覽","2027-01-01",{eventStartDate:"2026-12-31"}),
            row("too-old-active","來源仍放在現行的舊活動","2026-12-24"),
            row("seventh-day","留存最後一天的展覽","2026-12-25",{sourceTag:"即時搜尋"}),
            row("mark-ended","原訂之後舉辦的活動","2027-01-06",{eventStartDate:"2027-01-05"})
        ],
        archive:[
            row("sixth-day","仍可保留一天的展覽","2026-12-26"),
            row("old","超過七天的收藏","2026-12-24"),
            row("extended","已改期的展覽","2026-12-09",{eventStartDate:"2026-12-01"}),
            row("unknown-end","只有落幕消息的展覽",null,{eventStatus:"expired",dateEvidence:{kind:"verified",role:"closing"},
                archivedAt:"2026-10-01T00:00:00.000Z",publishedAt:"2026-09-01T00:00:00.000Z"}),
            row("unknown-status","沒有結束證據的舊來源",null,{dateEvidence:{kind:"unknown"}})
        ],
        meta:{fetchStatus:"success",updatedAt:"2027-01-01T15:00:00.000Z"}
    };
    const prefsKey = "anime_event_prefs_v10";
    const overridesKey = "anime_event_overrides_v10";
    const prefs = { "seventh-day":{state:"visited"}, old:{state:"want"}, extended:{state:"going"} };
    const overrides = { extended:{eventEndDate:"2027-01-06",title:"已延期的修正展覽"},old:{title:"過期收藏的人工更名"} };

    let offline = false;
    const server = createServer((request,response) => {
        if (offline) return request.socket.destroy();
        const url = new URL(request.url,baseURL);
        if (url.pathname === "/Anime/events.json") {
            response.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
            return response.end(JSON.stringify(feed));
        }
        get(url,upstream => {
            const headers = {...upstream.headers};
            if (headers["content-type"]?.startsWith("text/html")) {
                headers["content-security-policy"] = headers["content-security-policy"]?.replace("connect-src 'none'","connect-src 'self'");
            }
            response.writeHead(upstream.statusCode,headers);
            upstream.pipe(response);
        }).on("error",() => response.destroy());
    });

    await new Promise((resolve,reject) => server.once("error",reject).listen(0,"127.0.0.1",resolve));
    const url = "http://127.0.0.1:" + server.address().port + "/Anime/";
    const card = title => page.locator("#event-list .event-card").filter({has:page.getByText(title,{exact:true})});
    const archive = page.getByRole("button",{name:"已結束",exact:false}).and(page.locator('#event-tabs [data-tab="archive"]'));
    const stored = () => page.evaluate(keys => keys.map(key => JSON.parse(localStorage.getItem(key))),[prefsKey,overridesKey]);

    try {
        await page.clock.install({time:new Date("2027-01-01T15:57:00.000Z")});
        await page.addInitScript(({prefsKey,overridesKey,prefs,overrides}) => {
            if (location.pathname !== "/Anime/" || localStorage.getItem(prefsKey) !== null) return;
            localStorage.setItem(prefsKey,JSON.stringify(prefs));
            localStorage.setItem(overridesKey,JSON.stringify(overrides));
        },{prefsKey,overridesKey,prefs,overrides});
        await page.goto(url,{waitUntil:"domcontentloaded"});
        const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
        await appReady(page,release);
        await page.locator('[data-v11-page="events"]').click();
        await expect(card("年初最後一天的展覽")).toBeVisible();
        await expect(card("已延期的修正展覽")).toBeVisible();
        await expect(card("來源仍放在現行的舊活動")).toHaveCount(0);
        await expect(page.locator("#event-count")).toContainText("收藏 0");
        await card("原訂之後舉辦的活動").getByRole("button",{name:"📦 已結束",exact:true}).click();
        await expect(card("原訂之後舉辦的活動")).toHaveCount(0);

        await page.evaluate(async () => {
            const previousResolve = resolveWorkAliases;
            const previousSearch = startLiveEventSearch;
            resolveWorkAliases = async () => [];
            startLiveEventSearch = async () => {};
            try { await searchEventsByWork("留存最後一天"); }
            finally {
                resolveWorkAliases = previousResolve;
                startLiveEventSearch = previousSearch;
            }
        });
        await page.locator("#event-keyword").fill("");
        await archive.click();
        await expect(page.locator("#event-retention-note")).toBeVisible();
        await expect(card("留存最後一天的展覽")).toBeVisible();
        await expect(card("仍可保留一天的展覽")).toBeVisible();
        await expect(card("過期收藏的人工更名")).toHaveCount(0);
        await expect(card("只有落幕消息的展覽")).toBeVisible();
        await expect(card("沒有結束證據的舊來源")).toHaveCount(0);
        await expect(card("已延期的修正展覽")).toHaveCount(0);
        await expect(card("原訂之後舉辦的活動").locator(".event-date")).toContainText("2027/01/01");
        await expect(card("原訂之後舉辦的活動").getByRole("button",{name:"📦 已結束",exact:true})).toHaveCount(0);

        const originalSettings = await stored();
        expect(originalSettings[0]).toEqual(prefs);
        expect(originalSettings[1]).toMatchObject({...overrides,"mark-ended":{eventEndDate:"2027-01-01",eventStatus:"expired"}});
        offline = true;
        await page.clock.fastForward(180_000);
        await expect(card("留存最後一天的展覽")).toHaveCount(0);
        await expect(card("仍可保留一天的展覽")).toBeVisible();
        await expect(card("年初最後一天的展覽")).toBeVisible();

        await page.goto(url,{waitUntil:"domcontentloaded"});
        await appReady(page,release);
        await archive.click();
        await expect(card("留存最後一天的展覽")).toHaveCount(0);
        await expect(card("仍可保留一天的展覽")).toBeVisible();
        await expect(card("只有落幕消息的展覽")).toBeVisible();
        await expect(page.locator("#event-status")).toContainText("仍可查看先前的活動資料");
        expect(await stored()).toEqual(originalSettings);
        const retainedFeed = await page.evaluate(async endpoint => {
            const cache = await caches.open("anime-tracker-runtime-v1");
            return (await cache.match(endpoint))?.json();
        },url+"events.json");
        expect(retainedFeed).toEqual(feed);
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
});
