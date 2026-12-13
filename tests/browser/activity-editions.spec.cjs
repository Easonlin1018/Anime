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
            headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace(/connect-src[^;]*/u,"connect-src 'self'");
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

        const original = { ...report("revived-a","「潮汐製本展」原公告","原刊媒體甲"),eventStartDate:dayAfter(-12),eventEndDate:dayAfter(-6),eventStatus:"expired" };
        const storedMirror = { ...report("revived-b","「潮汐製本展」媒體回顧","原刊媒體乙"),eventStartDate:dayAfter(-12),eventEndDate:dayAfter(-6),eventStatus:"expired" };
        const returning = { ...storedMirror,eventStartDate:dayAfter(4),eventEndDate:dayAfter(8),lastSeenAt:new Date().toISOString() };
        setCatalog([], [edition(original,storedMirror)]);
        await page.evaluate(({prefsKey,overridesKey,id}) => {
            const storedPrefs = JSON.parse(localStorage.getItem(prefsKey));
            const storedOverrides = JSON.parse(localStorage.getItem(overridesKey));
            localStorage.setItem(prefsKey,JSON.stringify({...storedPrefs,[id]:{state:"going"}}));
            localStorage.setItem(overridesKey,JSON.stringify({...storedOverrides,[id]:{title:"舊典藏的人工活動名稱"}}));
        },{prefsKey,overridesKey,id:original.id});
        await page.reload();
        await appReady(page,preview.release);
        await page.locator('[data-v11-page="events"]').click();
        await page.locator('#event-tabs [data-tab="archive"]').click();
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toContainText("舊典藏的人工活動名稱");

        const conflict = await page.evaluate(({returning,id}) => {
            const added = mergeLiveSearchEvents([{...returning,url:"https://unrelated.example/new-article"}]);
            return { added, archive:eventArchive.some(row=>row.id===id), active:eventList.length };
        },{returning,id:original.id});
        expect(conflict).toEqual({ added:0, archive:true, active:0 });
        const revived = await page.evaluate(({returning,id}) => {
            const added = mergeLiveSearchEvents([returning]);
            const repeated = mergeLiveSearchEvents([{...returning,eventStartDate:returning.eventEndDate}]);
            const row = eventList.find(row => row.id===id);
            setEventTab("all");
            return { added,repeated,alias:row?.eventAliasIds,period:[row?.eventStartDate,row?.eventEndDate],
                archives:eventArchive.map(row=>row.id),active:eventList.map(row=>row.id) };
        },{returning,id:original.id});
        expect(revived).toEqual({ added:0,repeated:0,alias:[original.id,storedMirror.id],period:[returning.eventEndDate,returning.eventEndDate],
            archives:[],active:[original.id] });
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toHaveAttribute("data-event-id",original.id);
        await expect(cards.first()).toContainText("舊典藏的人工活動名稱");
        await expect(cards.first().getByRole("button",{name:"要去"})).toHaveClass(/selected/);
        await expect(cards.first().getByRole("link",{name:"原刊媒體甲",exact:true})).toHaveAttribute("href",original.url);
        await expect(cards.first().getByRole("link",{name:"原刊媒體乙",exact:true})).toHaveAttribute("href",storedMirror.url);

        for (const [fixtureIndex,[scope,cities,sharedDiscovery]] of [
            ["青紋棲地",["新竹","台東"],false], ["冬日飛帖",["嘉義","花蓮"],true]
        ].entries()) {
            const key = encodeURIComponent(scope);
            const ticketUrl = `https://shared-booking.example/exhibitions/${key}`;
            const sharedNews = `https://feed.example/shared-link/${key}`;
            const tickets = cities.map((city,index) => {
                const source = `https://source.example/${key}/${index}`;
                return {
                    ...report(`live-${fixtureIndex}-${index}`,`「${scope}」${city}場原畫展`,`地方刊物${index}`),
                    url:ticketUrl,locations:[city],eventName:`${scope}${city}場`,
                    upstreamArticleUrl:source,
                    discoveryUrl:sharedDiscovery ? sharedNews : source
                };
            });
            const orphan = { id:`live-legacy-${fixtureIndex}`, title:`${scope}舊收藏`, url:ticketUrl,
                discoveryUrl:sharedDiscovery ? sharedNews : undefined, type:"展覽",locations:[],dateEvidence:{kind:"unknown"} };
            const first = await page.evaluate(({orphan,tickets,prefsKey}) => {
                eventPrefs[orphan.id] = {state:"going"};
                localStorage.setItem(prefsKey,JSON.stringify(eventPrefs));
                eventList = [orphan];
                eventArchive = [];
                const single = mergeLiveSearchEvents([tickets[0]]);
                const singleRows = eventList.map(row=>[row.id,row.eventAliasIds || []]);
                const thenBoth = mergeLiveSearchEvents(tickets);
                const thenBothRows = eventList.map(row=>[row.id,row.eventAliasIds || []]);
                eventList = [orphan];
                const added = mergeLiveSearchEvents(tickets);
                setEventTab("all");
                return {single,singleRows,thenBoth,thenBothRows,added,rows:eventList.map(row=>[row.id,row.eventAliasIds || []])};
            },{orphan,tickets,prefsKey});
            const separateRows = [[orphan.id,[]],...tickets.map(row=>[row.id,[]])];
            expect(first).toEqual({ single:1,singleRows:separateRows.slice(0,2),
                thenBoth:1,thenBothRows:[separateRows[0],[tickets[0].id,[tickets[0].id]],separateRows[2]],
                added:2,rows:separateRows });
            await expect(cards).toHaveCount(3);
            await expect(cards.locator(".going.selected")).toHaveCount(1);
            const refreshed = await page.evaluate(({ticket,id}) => {
                const added = mergeLiveSearchEvents([{...ticket,title:`${ticket.title} 最新資訊`,lastSeenAt:new Date().toISOString()}]);
                setEventTab("going");
                return {added,legacyAlias:eventList.some(row=>row.id!==id && row.eventAliasIds?.includes(id)),size:eventList.length};
            },{ticket:tickets[1],id:orphan.id});
            expect(refreshed).toEqual({ added:0,legacyAlias:false,size:3 });
            await expect(cards).toHaveCount(1);
            await expect(cards.first()).toHaveAttribute("data-event-id",orphan.id);
            await expect(cards.first()).toContainText(orphan.title);
            await expect(cards.first().getByRole("button",{name:"要去"})).toHaveClass(/selected/);
            if (sharedDiscovery) {
                const afterArchive = await page.evaluate(({orphan,tickets}) => {
                    eventArchive = [eventList.find(row=>row.id === tickets[0].id)];
                    eventList = [orphan];
                    const added = mergeLiveSearchEvents([tickets[1]]);
                    setEventTab("all");
                    return {added,active:eventList.map(row=>row.id),archived:eventArchive.map(row=>row.id)};
                },{orphan,tickets});
                expect(afterArchive).toEqual({ added:1,active:[orphan.id,tickets[1].id],archived:[tickets[0].id] });
                await expect(cards).toHaveCount(2);
                await expect(cards.locator(".going.selected")).toHaveCount(1);
                await page.evaluate(() => setEventTab("going"));
                await expect(cards.first()).toHaveAttribute("data-event-id",orphan.id);

                const directSource = await page.evaluate(({orphan,tickets}) => {
                    eventArchive = [];
                    eventList = [{...orphan,discoveryUrl:tickets[0].upstreamArticleUrl}];
                    const added = mergeLiveSearchEvents(tickets);
                    setEventTab("going");
                    return {added,rows:eventList.map(row=>[row.id,row.eventAliasIds || []])};
                },{orphan,tickets});
                expect(directSource).toEqual({added:1,rows:[[orphan.id,[orphan.id,tickets[0].id]],[tickets[1].id,[]]]});
                await expect(cards).toHaveCount(1);
                await expect(cards.first()).toHaveAttribute("data-event-id",orphan.id);
                await expect(cards.first().getByRole("button",{name:"要去"})).toHaveClass(/selected/);
            }
        }
    } finally {
        await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    }
});


test("published reports show one card per venue edition and keep the popup until its Taipei cutoff", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-13T02:00:00Z"));
    // Pin the verified Taipei editions and their original source counts across daily feed refreshes.
    const publicCatalog = require("./fixtures/published-venue-editions-v37.json");
    await page.addInitScript(catalog => {
        if (location.pathname !== "/Anime/") return;
        const original = window.fetch.bind(window);
        window.fetch = (input, options) => {
            const url = new URL(input instanceof Request ? input.url : String(input), location.href);
            return url.pathname === "/Anime/events.json" ? Promise.resolve(Response.json(catalog)) : original(input,options);
        };
    }, publicCatalog);
    await page.goto("/Anime/", { waitUntil:"domcontentloaded" });
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.locator('[data-v11-page="events"]').click();
    const cards = page.locator("#event-list .event-card");
    const songshan = cards.filter({ hasText:"偶像盛典感謝祭" });
    const huashan = cards.filter({ hasText:"動漫主場" });
    const popup = cards.filter({ hasText:"我們不可能成為戀人" });
    await expect(songshan).toHaveCount(1);
    await expect(songshan).toContainText("整合 3 筆同場來源");
    await expect(huashan).toHaveCount(1);
    await expect(huashan).toContainText("整合 5 筆同場來源");
    await expect(popup).toHaveCount(1);
    await expect(popup.getByRole("link",{name:"查看原始資料"})).toHaveAttribute("href","https://www.moelong.com/moelongnews/archives/70870");

    await page.clock.setFixedTime(new Date("2026-12-24T15:59:00Z"));
    await page.evaluate(() => refreshEventDay());
    await page.locator('#event-tabs [data-tab="archive"]').click();
    await expect(popup).toHaveCount(1);
    await page.clock.setFixedTime(new Date("2026-12-24T16:01:00Z"));
    await page.evaluate(() => refreshEventDay());
    await expect(popup).toHaveCount(0);
});
