"use strict";

const {test,expect} = require("@playwright/test");
const {createServer} = require("node:http");
const {once} = require("node:events");
const {buildPreview,respond} = require("../../tools/integration-preview/serve.cjs");
const {appReady} = require("./series-category-audit.cjs");

const prefsKey = "anime_event_prefs_v10";
const overridesKey = "anime_event_overrides_v10";
const dayAfter = days => new Date(Date.now() + days * 86400000).toISOString().slice(0,10);

function report(id, title, publisher, venue = "華山1914") {
    const url = `https://${id}.example/exhibition`;
    return { id,title,venue,url,locations:["台北"],type:"展覽",source:publisher,
        eventStartDate:dayAfter(3),eventEndDate:dayAfter(10),
        dateEvidence:{kind:"verified", role:"event", url, text:"展期已核對"},
        publisherVerification:{method:"publisher-page",role:"media",publisher,url} };
}

function edition(primary, mirror) {
    return { ...primary,eventAliasIds:[primary.id,mirror.id],eventSources:[primary,mirror] };
}

test("one activity keeps old favorites, hidden states, manual overrides and original sources across refresh and archive", async ({ page, context }) => {
    const primary = report("edition-a","「山海旅行手帳」展覽原稿","源報導甲");
    const mirror = report("edition-a-old","「山海旅行手帳」第二篇報導","源報導乙");
    const hidden = report("edition-b","獨立展館中的星圖展","源報導丙","國家圖書館");
    const hiddenOld = report("edition-b-old","獨立展館中的星圖展同步報導","源報導丁","國家圖書館");
    const grouped = edition(primary,mirror);
    const hiddenGroup = edition(hidden,hiddenOld);
    const prefs = { [primary.id]:{state:"want"},[mirror.id]:{state:"visited"},[hiddenOld.id]:{state:"going",dismissed:true} };
    const overrides = { [mirror.id]:{title:"舊報導手動修正版"} };
    const preview = buildPreview();
    const setCatalog = (events,archive = []) => {
        preview.files["/Anime/events.json"].body = Buffer.from(JSON.stringify({events,archive,meta:{fetchStatus:"success"}}));
    };
    setCatalog([mirror,grouped,hiddenGroup]);
    const server = createServer((request,response) => {
        const url = new URL(request.url,"http://127.0.0.1");
        if (url.pathname === "/Anime/events.json") url.search = "";
        const { status,headers,body } = respond(preview,request.method,url);
        if (url.pathname === `/Anime/releases/${preview.release}/index.html`) {
            headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace("connect-src 'none'","connect-src 'self'");
        }
        response.writeHead(status,headers).end(body);
    });
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        await context.addInitScript(({origin,prefs,overrides,prefsKey,overridesKey}) => {
            if (location.origin !== origin || localStorage.getItem(prefsKey)) return;
            localStorage.setItem(prefsKey,JSON.stringify(prefs));
            localStorage.setItem(overridesKey,JSON.stringify(overrides));
        },{origin,prefs,overrides,prefsKey,overridesKey});
        await page.goto(origin);
        await page.locator("#prepare").click();
        await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
        await page.locator("#open-app").click();
        await appReady(page,preview.release);
        await page.locator('[data-v11-page="events"]').click();
        const cards = page.locator("#event-list .event-card");
        const card = cards.filter({ hasText:"舊報導手動修正版" });
        await expect(cards).toHaveCount(1);
        await expect(card).toHaveAttribute("data-event-id",primary.id);
        await expect(card.getByRole("button",{name:"去過"})).toHaveClass(/selected/);
        await expect(card.getByRole("link",{name:"源報導甲",exact:true})).toHaveAttribute("href",primary.url);
        await expect(card.getByRole("link",{name:"源報導乙",exact:true})).toHaveAttribute("href",mirror.url);

        await card.getByRole("button",{name:"要去"}).click();
        await expect(card.getByRole("button",{name:"要去"})).toHaveClass(/selected/);
        await card.getByRole("button",{name:"想去"}).click();
        await expect(card.getByRole("button",{name:"想去"})).toHaveClass(/selected/);
        const prompts = [];
        const revise = prompt => {
            prompts.push([prompt.message(),prompt.defaultValue()]);
            void prompt.accept(prompt.message() === "活動名稱" ? "這一場的新修正" : prompt.defaultValue());
        };
        page.on("dialog",revise);
        await card.getByRole("button",{name:"修正"}).click();
        await expect(cards.first()).toContainText("這一場的新修正");
        page.off("dialog",revise);
        expect(prompts[0]).toEqual(["活動名稱","舊報導手動修正版"]);

        const archived = { ...hiddenGroup,eventStartDate:dayAfter(-9),eventEndDate:dayAfter(-2),eventStatus:"expired" };
        setCatalog([grouped],[archived]);
        await page.reload();
        await appReady(page,preview.release);
        await page.locator('[data-v11-page="events"]').click();
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toContainText("這一場的新修正");
        await expect(cards.first().getByRole("button",{name:"想去"})).toHaveClass(/selected/);
        await expect(cards.first().getByRole("link",{name:"源報導乙",exact:true})).toHaveAttribute("href",mirror.url);
        await page.locator('#event-tabs [data-tab="archive"]').click();
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toHaveAttribute("data-event-id",hidden.id);
        await cards.first().locator("summary").click();
        await expect(cards.first().getByRole("button",{name:"要去"})).toHaveClass(/selected/);
        const stored = await page.evaluate(({prefsKey,overridesKey}) => ({ prefs:JSON.parse(localStorage.getItem(prefsKey)),
            overrides:JSON.parse(localStorage.getItem(overridesKey)) }),{prefsKey,overridesKey});
        expect(stored.prefs[mirror.id]).toEqual(prefs[mirror.id]);
        expect(stored.prefs[hiddenOld.id]).toEqual(prefs[hiddenOld.id]);
        expect(stored.overrides[mirror.id]).toEqual(overrides[mirror.id]);

        const ticket = report("ticket-app-original","「航海紀行」共同售票頁","活動原文");
        const first = { ...ticket,sessionTimes:["10:00"] };
        const other = { ...ticket,id:"ticket-app-evening",sessionTimes:["18:00"] };
        const corrected = { ...first,eventStartDate:dayAfter(4),sessionTimes:["11:00"],lastSeenAt:new Date().toISOString() };
        const live = await page.evaluate(({first,other,corrected}) => {
            const added = mergeLiveSearchEvents([first,other]);
            const corrections = mergeLiveSearchEvents([corrected]);
            return { added, corrections, rows:eventList.filter(row => row.id.startsWith("ticket-app-")).map(row => [row.id,row.eventStartDate,row.sessionTimes]) };
        },{first,other,corrected});
        expect(live).toEqual({ added:2, corrections:0, rows:[
            [first.id,corrected.eventStartDate,["11:00"]],[other.id,other.eventStartDate,["18:00"]]
        ] });
    } finally {
        await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    }
});
