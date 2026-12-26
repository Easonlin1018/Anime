"use strict";

const { execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const { test, expect } = require("@playwright/test");
const { appReady, run: auditCollection } = require("./series-category-audit.cjs");
const { backup: seriesFixture } = require("./fixtures/series-category-audit.cjs");
const { buildPreview, respond } = require("../../tools/integration-preview/serve.cjs");

const rowsKey = "anime_list_v8_8";
const historyKey = "anime_tracker_watch_history_v1";
const restoreKey = "anime_tracker_restore_points_v1";
const nav = name => `[data-v11-page="${name}"]`;
const checkedOutSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const testSha = process.env.ANIME_TEST_SHA || checkedOutSha;

async function report(info, name, data) {
    await info.attach(name, { body: JSON.stringify(data, null, 2), contentType: "application/json" });
}

async function screenshot(info, page, name) {
    await info.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

async function releaseFromPreview(request, browser, project, info) {
    const response = await request.get("/");
    expect(response.ok()).toBe(true);
    expect(response.headers()["x-anime-preview-commit"]).toBe(testSha);
    const release = response.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await report(info, "run-environment", {
        sha: testSha,
        release,
        browser: browser.version(),
        browserEngine: browser.browserType().name(),
        platform: process.platform,
        project
    });
    return release;
}

async function openApp(page, release) {
    expect((await page.goto("/", { waitUntil: "domcontentloaded" })).ok()).toBe(true);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒", { timeout: 55_000 });
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page, release);
    await expect(page.locator("#anime-startup-storage-warning")).toBeHidden();
}

async function exportBackup(page) {
    await page.locator(nav("data")).click();
    const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.locator("#v11-export").click()
    ]);
    expect(download.suggestedFilename()).toMatch(/^anime_tracker_v11_.*\.json$/u);
    return JSON.parse(await readFile(await download.path(), "utf8"));
}

async function importBackup(page, data) {
    await page.locator(nav("data")).click();
    await page.locator("#v11-import-file").setInputFiles({
        name: "synthetic-backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data))
    });
}

function protectedFields(row) {
    return {
        id: row.id,
        title: row.title,
        anilistId: row.anilistId ?? null,
        category: row.category,
        watched: row.watched,
        rating: row.rating,
        note: row.notes ?? row.note,
        deletedAt: row.deletedAt || null
    };
}

function compareCollection(actual, expected) {
    expect(actual[rowsKey].map(protectedFields)).toEqual(expected[rowsKey].map(protectedFields));
    expect(actual.watchHistory).toEqual(expected.watchHistory);
}

const syntheticCollection = (() => {
    const at = "2025-05-02T12:00:00.000Z";
    const active = seriesFixture[rowsKey].filter(row => !row.deletedAt);
    const rows = Array.from({ length: 400 }, (_, index) => {
        if (index < active.length) return active[index];
        return {
            id: `legacy-load-${index}`, title: `負載驗收作品 ${index}`, category: "backlog",
            categorySource: "manual", categoryManuallyEdited: true,
            watched: index % 3, episodes: 12, note: `合成筆記 ${index}`, rating: 8,
            createdAt: at, updatedAt: at
        };
    });
    const watchHistory = Array.from({ length: 4000 }, (_, index) => ({
        id: `legacy-history-${index}`, animeId: rows[index % rows.length].id,
        episode: index % 12 + 1, delta: 1, at, type: "normal"
    }));
    const data = { schemaVersion: 10, [rowsKey]: rows, watchHistory };
    const points = Array.from({ length: 3 }, (_, index) => ({
        id: `legacy-point-${index}`, createdAt: at, reason: `舊版還原點 ${index}`,
        animeCount: rows.length, data
    }));
    return { data, points };
})();

test("fresh isolated launch is responsive and controlled by the verified worker",
    async ({ page, request, browser, isMobile, hasTouch, browserName }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const errors = [];
        const navigations = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("response", response => {
            if (response.request().isNavigationRequest()) {
                navigations.push({ path:new URL(response.url()).pathname, worker:response.fromServiceWorker() });
            }
        });
        const first = await page.goto("/Anime/", { waitUntil:"domcontentloaded" });
        expect(first.ok()).toBe(true);
        expect(await first.text()).toContain(`name="anime-startup-release" content="${release}"`);
        await appReady(page, release);
        await expect(page.locator("#anime-startup-storage-warning")).toBeHidden();
        expect(navigations).toEqual([{ path:"/Anime/", worker:false }, { path:"/Anime/", worker:true }]);

        const anime = page.locator(nav("anime"));
        const data = page.locator(nav("data"));
        if (hasTouch) {
            const sync = page.getByRole("button",{name:"前往雲端同步",exact:true});
            for (let visit = 0; visit < 2; visit++) {
                await data.tap();
                await expect(page.locator("#v11-export")).toBeVisible();
                for (const control of [data,sync]) {
                    expect(await control.evaluate(node => {
                        const style = getComputedStyle(node);
                        return style.webkitUserSelect || style.userSelect;
                    })).toBe("none");
                }
                await sync.tap();
                await expect(page.locator("#v11-sync-controls")).toBeVisible();
                await expect(page.locator("#appearance-dialog")).toBeHidden();
                expect(await page.locator("#v11-sync-status").evaluate(node =>
                    getComputedStyle(node).userSelect === "none")).toBe(false);
            }
            await anime.tap();
        } else {
            await data.click();
            await expect(page.locator("#v11-export")).toBeVisible();
            await anime.click();
        }
        await expect(page.locator("#search-input")).toBeVisible();
        await expect(page.getByRole("button",{name:"匯入主收藏備份"})).toBeVisible();
        const state = await page.evaluate(async () => {
            const registration = await navigator.serviceWorker.getRegistration();
            return {
                scope: new URL(registration.scope).pathname,
                controlledBy: new URL(navigator.serviceWorker.controller.scriptURL).pathname,
                scrollWidth: document.documentElement.scrollWidth,
                viewport: document.documentElement.clientWidth,
                touchPoints: navigator.maxTouchPoints
            };
        });
        expect(state.scope).toBe("/Anime/");
        expect(state.controlledBy).toBe("/Anime/sw.js");
        if (isMobile) expect(state.scrollWidth).toBeLessThanOrEqual(state.viewport + 1);
        if (hasTouch && browserName === "chromium") expect(state.touchPoints).toBeGreaterThan(0);
        expect(errors).toEqual([]);
        await report(info, "fresh-launch", { navigations, touchInputRequested: hasTouch, ...state });
        await screenshot(info, page, "fresh-launch");
    });

test("a slow first install waits for verified assets without a manual reload",
    async ({ page }) => {
        const preview = buildPreview();
        const navigations = [];
        let releaseAsset;
        let held = false;
        const gate = new Promise(resolve => { releaseAsset = resolve; });
        const server = createServer(async (request,response) => {
            const url = new URL(request.url,"http://127.0.0.1");
            const { status,headers,body } = respond(preview,request.method,url);
            if (url.pathname === "/Anime/releases/" + preview.release + "/v11-core.js") {
                held = true;
                await gate;
            }
            response.writeHead(status,headers).end(body);
        });
        page.on("response", response => {
            if (response.request().isNavigationRequest()) navigations.push(response.fromServiceWorker());
        });
        server.listen(0,"127.0.0.1");
        try {
            await once(server,"listening");
            await page.goto(`http://127.0.0.1:${server.address().port}/Anime/`,{waitUntil:"domcontentloaded"});
            await expect.poll(() => held).toBe(true);
            // Hold one required file beyond the former shared 15-second deadline.
            await page.waitForFunction(() => performance.now() >= 16_500);
            expect(navigations).toEqual([false]);
            expect(await page.locator("#startup-retry").isVisible(),await page.locator("#startup-status").innerText()).toBe(false);
            releaseAsset();
            await appReady(page,preview.release);
            expect(navigations).toEqual([false,true]);
            expect(await page.evaluate(async () => (await window.AnimeLiveCategoryAudit.version()).verified)).toBe(true);
        } finally {
            releaseAsset();
            server.closeAllConnections();
            await new Promise(resolve => server.close(resolve));
        }
    });

test("tracked preview entry links redirect to the same working app",
    async ({ page, request }) => {
        const tracked = "?utm_source=chatgpt.com&utm_medium=referral";
        for (const [entry,canonical] of [["/","/"],["/Anime","/Anime/"],["/Anime/","/Anime/"],["/Anime/index.html","/Anime/"]]) {
            const response = await request.get(entry + tracked,{ maxRedirects:0 });
            expect(response.status()).toBe(308);
            expect(response.headers().location).toBe(canonical);
        }
        expect((await request.get("/?next=https%3A%2F%2Fexample.com",{ maxRedirects:0 })).status()).toBe(404);
        expect((await request.get("/Anime/" + tracked + "&eventMatchDebug=1",{ maxRedirects:0 })).status()).toBe(404);
        expect((await request.get("/prepare.js" + tracked,{ maxRedirects:0 })).status()).toBe(404);
        await page.goto("/" + tracked,{ waitUntil:"domcontentloaded" });
        expect(new URL(page.url()).search).toBe("");
        await expect(page.getByRole("button",{ name:"準備離線驗收" })).toBeVisible();
    });

test("offline preparation retains same-origin access to a private preview's runtime files",
    async ({ page, context }) => {
        const cookie = "anime_qa_preview=authorized";
        const runtimeFiles = new Set(["sync-config.js","spotify-config.js","manifest.webmanifest","icons/app-icon.svg","events.json"]
            .map(file => "/Anime/" + file));
        const authenticated = new Set();
        const preview = buildPreview();
        const server = createServer((request,response) => {
            const url = new URL(request.url,"http://127.0.0.1");
            if (runtimeFiles.has(url.pathname)) {
                const cookies = (request.headers.cookie || "").split(/;\s*/u);
                if (!cookies.includes(cookie)) {
                    response.writeHead(401).end();
                    return;
                }
                authenticated.add(url.pathname);
            }
            const { status,headers,body } = respond(preview,request.method,url);
            if (url.pathname === "/") headers["Set-Cookie"] = `${cookie}; Path=/; HttpOnly; SameSite=Lax`;
            response.writeHead(status,headers).end(body);
        });
        server.listen(0,"127.0.0.1");
        try {
            await once(server,"listening");
            // Never resolve the optional evidence lookup. First tap and offline
            // launch must work independently of this unrelated cache.
            await page.addInitScript(() => {
                if (location.pathname !== "/") return;
                const has = caches.has.bind(caches);
                caches.has = key => key === window.AnimePreviewProviderEvidence?.cacheName
                    ? new Promise(() => {}) : has(key);
            });
            await page.goto(`http://127.0.0.1:${server.address().port}/`,{ waitUntil:"domcontentloaded" });
            const optionalEvidence = page.locator("#provider-evidence");
            await expect(optionalEvidence).toBeDisabled();
            await expect(page.locator("#prepare")).toBeEnabled();
            await page.locator("#prepare").click();
            const status = page.locator("#status");
            await expect(status).toContainText(/離線資源已就緒|離線資源不完整/u,{ timeout:55_000 });
            await expect(status).toContainText("離線資源已就緒",{ timeout:1000 });
            await expect(page.locator("#open-app")).toBeVisible();
            await expect(optionalEvidence).toBeDisabled();
            expect(authenticated).toEqual(runtimeFiles);
            await page.locator("#open-app").click();
            await appReady(page,preview.release);
            await context.setOffline(true);
            await page.reload({ waitUntil:"domcontentloaded" });
            await appReady(page,preview.release);
        } finally {
            await new Promise(resolve => {
                server.close(resolve);
                server.closeAllConnections();
            });
        }
    });

test("series, every category, sorting, search, local import and offline reopen agree with the collection audit",
    async ({ request, context, browser, baseURL }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const evidence = await auditCollection(context, baseURL, {
            expectedRelease: release,
            browserVersion: browser.version(),
            capture: (page, name) => screenshot(info, page, name)
        });
        await report(info, "collection-audit", evidence);
    });

test("event cards and search keep separate source articles and retain edited event identities",
    async ({ page, context }, info) => {
        const first = { id:"synthetic-exhibit", title:"北樓動畫展", url:"https://news.example/detail.php?article=111" };
        const second = { id:"synthetic-signing", title:"南樓簽名會", url:"https://news.example/detail.php?article=112" };
        const tracked = { ...second, id:"synthetic-tracked", url:second.url+"&utm_source=feed" };
        const preferencesKey = "anime_event_prefs_v10";
        const overridesKey = "anime_event_overrides_v10";
        const corrected = "南樓簽名會（已修正）";
        const rows = [first,tracked,second].map(event => ({ ...event, type:"展覽", eventStatus:"date-unknown", locations:["台北"] }));
        const preview = buildPreview();
        preview.files["/Anime/events.json"].body = Buffer.from(JSON.stringify({
            meta:{ fetchStatus:"success", updatedAt:"2026-12-08T10:54:47Z" },
            events:rows,
            archive:[]
        }));
        const server = createServer((request,response) => {
            const url = new URL(request.url,"http://127.0.0.1");
            if (url.pathname === "/Anime/events.json") url.search = "";
            const {status,headers,body} = respond(preview,request.method,url);
            if (url.pathname === `/Anime/releases/${preview.release}/index.html`) {
                headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace(/connect-src[^;]*/u,"connect-src 'self'");
            }
            response.writeHead(status,headers).end(body);
        });
        server.listen(0,"127.0.0.1");
        try {
            await once(server,"listening");
            const origin = `http://127.0.0.1:${server.address().port}`;
            await context.addInitScript(({ origin, itemId, preferencesKey, overridesKey, corrected }) => {
                if (location.origin !== origin || localStorage.getItem(preferencesKey)) return;
                localStorage.setItem(preferencesKey,JSON.stringify({ [itemId]:{ state:"want", dismissed:false } }));
                localStorage.setItem(overridesKey,JSON.stringify({ [itemId]:{ title:corrected } }));
            },{ origin,itemId:second.id,preferencesKey,overridesKey,corrected });
            await page.goto(origin,{waitUntil:"domcontentloaded"});
            await page.locator("#prepare").click();
            await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
            await page.locator("#open-app").click();
            await appReady(page,preview.release);
            await page.locator(nav("events")).click();
            const cards = page.locator("#event-list .event-card");
            await expect(cards).toHaveCount(2);
            await expect(cards.filter({ hasText:first.title })).toBeVisible();
            await expect(cards.filter({ hasText:corrected })).toBeVisible();
            await page.locator("#event-keyword").fill(second.title);
            await expect(cards).toHaveCount(1);
            await expect(cards.first()).toContainText(corrected);
            await page.locator("#event-keyword").clear();
            await page.locator('#event-tabs [data-tab="want"]').click();
            await expect(cards).toHaveCount(1);
            await expect(cards.first()).toContainText(corrected);
            const state = await page.evaluate(({ incoming, preferencesKey, overridesKey }) => {
                const added = mergeLiveSearchEvents([{ ...incoming, id:"from-live-search", url:incoming.url+"&fbclid=track" }]);
                return { added, rows:eventList.map(event=>event.id), prefs:JSON.parse(localStorage.getItem(preferencesKey)),
                    overrides:JSON.parse(localStorage.getItem(overridesKey)) };
            },{ incoming:second,preferencesKey,overridesKey });
            expect(state).toEqual({
                added:0, rows:[first.id,tracked.id,second.id],
                prefs:{ [second.id]:{ state:"want", dismissed:false } }, overrides:{ [second.id]:{ title:corrected } }
            });
            const refreshed = await page.evaluate(({ incoming, conflict }) => {
                eventArchive.push({ ...incoming, eventStatus:"expired" });
                const added = mergeLiveSearchEvents([{
                    ...incoming, url:"https://syndication.example/events/corrected", alternateSourceUrls:[incoming.url],
                    eventStartDate:"2027-02-06", eventStatus:"upcoming", dateEvidence:{kind:"verified",role:"event"}
                }]);
                mergeLiveSearchEvents([{ ...incoming, url:conflict.url, eventStartDate:"2027-01-05" }]);
                return { added, rows:eventList.filter(row => row.id === incoming.id).map(row => row.eventStartDate),
                    archived:eventArchive.some(row => row.id === incoming.id) };
            },{ incoming:second,conflict:first });
            expect(refreshed).toEqual({ added:0, rows:["2027-02-06"], archived:false });
            await report(info,"event-source-identity",state);
        } finally {
            await new Promise(resolve => {
                server.close(resolve);
                server.closeAllConnections();
            });
        }
    });

test("an app document that bypasses the worker shows the read-only gate without an unhandled rejection",
    async ({ page, request, browser }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const errors = [];
        page.on("pageerror", error => errors.push({ name: error.name, message: error.message, stack: error.stack }));
        const preview = buildPreview();
        const app = preview.files[`/Anime/releases/${release}/index.html`];
        await page.route("**/Anime/", route => route.fulfill({ contentType:app.type, body:app.body }), { times:1 });
        expect((await page.goto("/Anime/", { waitUntil: "domcontentloaded" })).ok()).toBe(true);
        await expect(page.locator('meta[name="anime-shell-release"]')).toHaveAttribute("content", release);
        await expect(page.locator(nav("anime"))).toBeVisible();
        await expect(page.locator("#anime-startup-storage-warning")).toBeVisible();
        await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === "activated");
        const state = await page.evaluate(() => ({
            controlled: Boolean(navigator.serviceWorker.controller),
            readOnly: window.__ANIME_STARTUP_STORAGE__?.recoveryPending,
            notice: document.getElementById("anime-startup-storage-warning").textContent
        }));
        await report(info, "cold-direct-launch", { ...state, errors });
        await screenshot(info, page, "cold-direct-launch");
        expect(state).toMatchObject({ controlled: false, readOnly: true });
        expect(errors).toEqual([]);
    });

test("ONA format and proven side stories use distinct badges, with one badge per streaming platform after reload",
    async ({ page, context, request, browser }, info) => {
        const release = await releaseFromPreview(request,browser,info.project.name,info);
        const streaming = {site:"Sample Streaming",url:"https://stream.example/title/502"};
        const pastAiring = { status:"FINISHED", startDate:{year:2024,month:10,day:3},
            endDate:{year:2025,month:3,day:20}, lastMetadataSync:"2025-04-01T00:00:00Z", finishedAiringEvidence:true };
        const records = [
            {id:"fixture-ona",anilistId:80711,sourceId:80711,source:"anilist",title:"青谷動畫（ONA外傳）（2024）",
                titleSource:"generated",format:"ONA",year:2024,customPlatform:"",streamingLinks:[streaming],
                category:"watching", ...pastAiring},
            {id:"fixture-child",anilistId:80712,sourceId:80712,source:"anilist",title:"白谷外傳",
                format:"ONA",year:2024,customPlatform:"ＳＡＭＰＬＥ　ＳＴＲＥＡＭＩＮＧ、租片收藏",
                streamingLinks:[streaming,{...streaming,site:" SAMPLE STREAMING ",url:streaming.url+"?edition=1"}],
                relations:[{relationType:"PARENT",node:{id:80715,type:"ANIME",format:"TV"}}]},
            {id:"fixture-manual-airing",anilistId:80713,sourceId:80713,source:"anilist",title:"手動保留分類作品",
                category:"watching",categorySource:"manual",categoryManuallyEdited:true,customPlatform:"", ...pastAiring}
        ].map(record=>({ category:"backlog",status:"FINISHED",episodes:25,releasedEpisodes:25,watched:0,currentEpisode:0,
            addedAt:"2024-11-01T00:00:00Z", ...record }));
        await context.addInitScript(({ rowsKey,records })=>{
            if (location.pathname==="/Anime/" && localStorage.getItem(rowsKey)===null)
                localStorage.setItem(rowsKey,JSON.stringify(records));
        },{ rowsKey,records });
        await openApp(page,release);
        for (const reload of [false,true]) {
            if (reload) {
                const response = await page.reload({waitUntil:"domcontentloaded"});
                expect(response.fromServiceWorker()).toBe(true);
                await appReady(page,release);
            }
            const cards = page.locator("#list-backlog .anime-item");
            const ordinary = cards.filter({has:page.locator('[data-open-detail="fixture-ona"]')});
            const sideStory = cards.filter({has:page.locator('[data-open-detail="fixture-child"]')});
            await expect(ordinary.locator(".anime-display-title")).toHaveText("青谷動畫（ONA）");
            await expect(ordinary.locator(".anime-title-content .badge")).toHaveText(["ONA"]);
            await expect(ordinary.locator(".platform-link")).toHaveText(["Sample Streaming"]);
            await expect(ordinary.locator(".anime-extra")).toContainText("已完播");
            await expect(ordinary.getByRole("link",{name:"Sample Streaming"})).toHaveAttribute("href",streaming.url);
            await expect(sideStory.locator(".anime-title-content .badge")).toHaveText(["ONA","外傳"]);
            await expect(sideStory.locator(".platform-link")).toHaveText(["Sample Streaming","租片收藏"]);
            const manual = page.locator("#list-watching .anime-item").filter({has:page.locator('[data-open-detail="fixture-manual-airing"]')});
            await expect(manual.locator(".anime-extra")).toContainText("已完播");
            const saved = await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),rowsKey);
            expect(saved.map(record=>record.customPlatform)).toEqual(records.map(record=>record.customPlatform));
            expect(saved.map(record=>record.streamingLinks)).toEqual(records.map(record=>record.streamingLinks));
            expect(saved.map(record=>[record.category,record.categorySource,record.watched])).toEqual(
                records.map(record=>[record.category,record.categorySource,record.watched])
            );
        }
    });

test("fresh ONA additions distinguish the automatic broadcast category from an explicit batch category",
    async ({ page, request, browser }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const medias = [80721, 80722].map((id, index) => ({ id, type:"ANIME", format:"ONA", status:"FINISHED", episodes:25,
            title:{ native:index === 0 ? "空白清單作品" : "批次清單作品" },
            startDate:{ year:2024, month:10, day:3 }, endDate:{ year:2025, month:3, day:20 },
            nextAiringEpisode:null, relations:{ edges:[] },
            externalLinks:[{ site:"Sample Streaming", url:`https://stream.example/title/${id}`, type:"STREAMING" }] }));
        await page.addInitScript(mediaFixtures => {
            if (location.pathname !== "/Anime/") return;
            const browserFetch = window.fetch.bind(window);
            window.fetch = (input, options) => {
                const { hostname } = new URL(input?.url || input, location.href);
                if (hostname.endsWith(".wikipedia.org") || hostname === "translate.googleapis.com") {
                    return Promise.resolve(Response.json([]));
                }
                if (hostname !== "graphql.anilist.co") return browserFetch(input, options);
                const { query, variables } = JSON.parse(options.body);
                const matches = mediaFixtures.filter(row => row.title.native === variables?.search
                    || row.id === Number(variables?.id) || variables?.ids?.includes(row.id));
                const data = /\bPage\s*\(/u.test(query)
                    ? { Page:{ pageInfo:{ hasNextPage:false }, media:matches } }
                    : { Media:matches[0] || null };
                return Promise.resolve(Response.json({ data }));
            };
        }, medias);
        await openApp(page, release);
        const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || "[]"), rowsKey);
        expect(await read()).toEqual([]);
        const titleSearch = page.locator("#search-input");
        if (!(await titleSearch.isVisible())) await page.locator("#add-section > summary").click();
        await titleSearch.fill(medias[0].title.native);
        await page.locator("#search-btn").click();
        const add = page.locator(`[data-add-single-anime-search-result="${medias[0].id}"]`);
        await expect(add).toBeVisible();
        await add.click();
        await expect.poll(read).toHaveLength(1);
        await expect(titleSearch).toBeVisible();
        await expect(page.locator("#anime-first-use")).toBeHidden();
        await page.locator("#batch-add-section > summary").click();
        await page.locator("#batch-input").fill(medias[1].title.native);
        await page.locator("#batch-category-target").selectOption("watching");
        await page.locator("#batch-btn").click();
        await expect.poll(read).toHaveLength(2);
        for (const reload of [false, true]) {
            if (reload) {
                expect((await page.reload({ waitUntil:"domcontentloaded" })).fromServiceWorker()).toBe(true);
                await appReady(page, release);
            }
            const rows = await read();
            for (const [index, category] of ["backlog", "watching"].entries()) {
                const row = rows.find(item => item.anilistId === medias[index].id);
                expect(row).toMatchObject({ category, categorySource:index === 0 ? "automatic" : "manual",
                    watched:0, releasedEpisodes:25, customPlatform:"", finishedAiringEvidence:true });
                const card = page.locator(`#list-${category} .anime-item`).filter({ has:page.locator(`[data-open-detail="${row.id}"]`) });
                await expect(card.locator(".anime-title-content .badge")).toHaveText(["ONA"]);
                await expect(card.locator(".anime-meta")).toContainText("0 / 25 集");
                await expect(card.locator(".anime-extra")).toContainText("已完播");
                await expect(card.locator(".platform-link")).toHaveText(["Sample Streaming"]);
            }
        }
    });

test("collection jumps reach distant categories and compact details preserve the removed fields",
    async ({ page, request, browser }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const fixture = { id:"compact-card", title:"手機清單測試作品", status:"RELEASING", category:"watching",
            episodes:25, currentEpisode:0, watched:0, customPlatform:"本機平台", tags:["收藏標籤"], synopsis:"原本劇情",
            broadcastDay:"週五", broadcastTime:"22:30", nextEpisodeAt:"2027-01-15T12:15:30.000Z", nextSeasonDate:"2027-05-01",
            reminderEnabled:true, season:"WINTER", year:2027, rating:7, notes:"完整筆記", note:"舊短評",
            createdAt:"2025-01-01T00:00:00.000Z", updatedAt:"2099-01-01T00:00:00.000Z", privateField:"retain" };
        const additional = Array.from({length:15}, (_, index) => ({ ...fixture, id:`mobile-${index}`,
            title:`清單測試作品 ${index}`, category:index === 14 ? "completed" : index === 13 ? "waiting" : "backlog" }));
        await page.addInitScript(({ rowsKey, fixture, additional }) => {
            if (location.pathname === "/Anime/" && localStorage.getItem(rowsKey) === null) {
                localStorage.setItem(rowsKey, JSON.stringify([fixture, ...additional]));
            }
        }, { rowsKey, fixture, additional });
        await openApp(page, release);
        const jump = page.locator(".v11-nav #anime-category-jump");
        await expect(jump).toBeVisible();
        await jump.selectOption("completed-section");
        await expect(page.locator("#completed-section")).toBeFocused();
        await expect(page.locator("#completed-section")).toBeInViewport();
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
        await jump.selectOption("waiting-section");
        await expect(page.locator('#list-waiting [data-open-detail="mobile-13"]')).toBeInViewport();
        await jump.selectOption("anime-section");
        const card = page.locator(`#list-watching .anime-item[data-anime-id="${fixture.id}"]`);
        await expect(card.getByText(/查活動|改名/u)).toHaveCount(0);
        await expect(card.getByRole("button", { name:/看了 1 集/u })).toBeVisible();
        await expect(card.locator("[data-open-themes]")).toBeHidden();
        const stored = () => page.evaluate(key => localStorage.getItem(key), rowsKey);
        const before = await stored();
        await card.locator("[data-open-detail]").click();
        const modal = page.locator("#v11-detail-modal");
        await expect(modal).toBeVisible();
        await expect(modal.locator(["synopsis", "category", "currentEpisode", "totalEpisodes", "platform", "tags", "year",
            "season", "rating", "broadcastDay", "broadcastTime", "nextEpisodeAt", "nextSeasonDate", "reminderEnabled", "notes"]
            .map(name => `#v11-detail-form [name="${name}"]`).join(","))).toHaveCount(0);
        await modal.getByRole("button", { name:"關閉詳細資料" }).click();
        expect(await stored()).toBe(before);
        await card.locator(".anime-card-more summary").click();
        await expect(modal).toBeHidden();
        await expect(card.locator("[data-open-themes]")).toBeVisible();
        const answers = ["8.5", "短清單中更新筆記"];
        const promptHandler = dialog => dialog.accept(answers.shift());
        page.on("dialog", promptHandler);
        try {
            await card.getByRole("button", { name:/評分筆記/u }).click();
            await expect.poll(async () => JSON.parse(await stored())[0].rating).toBe(8.5);
        } finally { page.off("dialog", promptHandler); }
        const [saved, ...siblings] = JSON.parse(await stored());
        const [previous, ...previousSiblings] = JSON.parse(before);
        expect(saved).toEqual({ ...previous, rating:8.5, notes:"短清單中更新筆記", note:"短清單中更新筆記", updatedAt:saved.updatedAt });
        expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(previous.updatedAt));
        expect(siblings).toEqual(previousSiblings);
        await card.locator("[data-open-detail]").click();
        const detailResponses = ["9", "短清單中更新筆記"];
        const detailPrompt = dialog => dialog.accept(detailResponses.shift());
        page.on("dialog", detailPrompt);
        try {
            await modal.locator("[data-open-anime-review]").click();
            await expect.poll(async () => JSON.parse(await stored())[0].rating).toBe(9);
        } finally { page.off("dialog", detailPrompt); }
        await modal.getByText("名稱與別名", { exact:true }).click();
        await modal.getByLabel("別名", { exact:true }).fill("同一視窗的別名");
        await modal.getByRole("button", { name:"儲存名稱與別名" }).click();
        await expect(modal).toBeHidden();
        const [after] = JSON.parse(await stored());
        expect(after).toEqual({ ...saved, rating:9, aliases:["同一視窗的別名"], updatedAt:after.updatedAt });
    });

test("manga can be added, read, and edited without opening a long form for progress",
    async ({ page, request, browser }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        await page.addInitScript(() => {
            if (location.pathname !== "/Anime/") return;
            const browserFetch = window.fetch.bind(window);
            window.fetch = (input,options) => {
                const { origin, pathname } = new URL(input?.url || input,location.href);
                if (origin === "https://graphql.anilist.co") {
                    return Promise.resolve(Response.json({data:{Page:{media:[],pageInfo:{hasNextPage:false}}}}));
                }
                if (origin === "https://www.wikidata.org" && pathname === "/w/api.php") {
                    return Promise.resolve(Response.json({search:[],success:1}));
                }
                return browserFetch(input,options);
            };
        });
        await openApp(page, release);
        await page.getByRole("button", { name:"漫畫", exact:true }).click();
        const catalog = page.locator("#manga-catalog");
        const form = catalog.locator("#manga-catalog-form");
        const catalogTitle = form.locator('[name="title"]');
        const addManualManga = async title => {
            if (!await form.isVisible()) await catalog.locator(":scope > summary").click();
            await catalogTitle.fill(title);
            await form.getByRole("button",{name:"搜尋漫畫",exact:true}).click();
            await catalog.getByRole("button",{name:"改用手動新增",exact:true}).click();
            const manual = catalog.locator("#manga-catalog-manual-form");
            await expect(manual.getByRole("textbox",{name:"新增漫畫名稱",exact:true})).toHaveValue(title);
            await manual.getByRole("button",{name:"加入收藏",exact:true}).click();
            await expect(form).toBeHidden();
            await expect(catalogTitle).toHaveValue("");
        };
        const title = "合成漫畫・遠方書店";
        await expect(page.locator("#cross-media-manual, #cross-media-add")).toHaveCount(0);
        await addManualManga(title);
        const modal = page.locator("#v11-detail-modal");
        const openDetail = page.getByRole("button", { name:title, exact:true });
        const card = page.locator(".manga-card").filter({ has:openDetail });
        await expect(openDetail).toBeFocused();
        await expect(modal).toBeHidden();
        await card.getByRole("button", { name:"+1 話", exact:true }).click();
        await expect(card.locator(".manga-card-progress")).toHaveText(/第 1 話/);

        await openDetail.focus();
        await page.keyboard.press("Enter");
        await expect(modal.getByRole("button", { name:"關閉詳細資料" })).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(modal.getByText("閱讀歷史", { exact:true })).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(openDetail).toBeFocused();

        await openDetail.click();
        const edit = modal.locator("details.manga-detail-edit");
        await expect(edit.locator("input[name=author]")).toBeHidden();
        await expect(modal.getByRole("button", { name:"+1 話", exact:true })).toBeVisible();
        await modal.getByText("編輯漫畫資料", { exact:true }).click();
        await edit.locator("input[name=author]").fill("合成作者");
        await edit.locator("textarea[name=notes]").fill("讀完第一話");
        await edit.getByRole("button", { name:"儲存漫畫資料" }).click();
        await expect(modal.locator(".manga-detail-progress")).toHaveText("第 1 話");
        await modal.getByText("閱讀歷史", { exact:true }).click();
        await expect(modal.getByText(/\+1 話｜\+0 冊/)).toHaveCount(1);

        await page.reload({ waitUntil:"domcontentloaded" });
        await appReady(page, release);
        await page.getByRole("button", { name:"漫畫", exact:true }).click();
        await page.getByRole("searchbox", { name:"搜尋漫畫收藏" }).fill("合成作者");
        await expect(card.locator(".manga-card-progress")).toHaveText(/第 1 話/);
        await openDetail.click();
        await modal.getByText("編輯漫畫資料", { exact:true }).click();
        await expect(edit.locator("textarea[name=notes]")).toHaveValue("讀完第一話");
        await modal.getByRole("button", { name:"關閉詳細資料" }).click();
        const search = page.getByRole("searchbox", { name:"搜尋漫畫收藏" });
        await addManualManga("合成漫畫・北方雨季");
        await expect(search).toHaveValue("合成作者");
        await expect(modal).toBeHidden();
        await page.getByRole("button", { name:"查看新作品" }).click();
        await expect(modal.getByRole("heading", { name:"合成漫畫・北方雨季" })).toBeVisible();
    });

test("theme lookup falls back by exact season ID and saves the OP and ED for offline reopen",
    async ({ page, request, browser, context }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const anime = {
            id:"browser-theme-fixture", anilistId:94002, sourceId:94002, source:"anilist", format:"TV",
            title:"測試動畫第二季", category:"completed", currentEpisode:3, notes:"測試筆記",
            createdAt:"2025-01-01T12:00:00.000Z", updatedAt:"2025-01-01T12:00:00.000Z"
        };
        await page.addInitScript(({ anime, rowsKey }) => {
            if (location.pathname !== "/Anime/") return;
            if (!sessionStorage.getItem("theme-test-seeded")) {
                localStorage.setItem(rowsKey, JSON.stringify([anime]));
                sessionStorage.setItem("theme-test-seeded", "true");
            }
            const browserFetch = window.fetch.bind(window);
            window.fetch = async (input, options) => {
                const url = new URL(input?.url || input, location.href);
                if (url.hostname === "api.animethemes.moe") return new Response("", { status:403 });
                if (url.hostname === "itunes.apple.com") return Response.json({ resultCount:0, results:[] });
                if (url.hostname === "api.jikan.moe") throw new Error("Jikan is unavailable in this fixture");
                if (url.hostname !== "anisongdb.com") return browserFetch(input, options);
                sessionStorage.setItem("theme-test-request", options.body);
                if (options.method !== "POST" || url.pathname !== "/api/anilist_ids_request") return new Response("", { status:404 });
                const makeSong = (id, songName, songType) => ({ linked_ids:{ anilist:id }, songType, songName, songArtist:"Synthetic Singer" });
                return Response.json([makeSong(94001, "Previous Season", "Opening 1"),
                    makeSong(94002, "Correct Opening", "Opening 1"), makeSong(94002, "Correct Ending", "Ending 1")]);
            };
        }, { anime, rowsKey });
        await openApp(page, release);
        const button = page.locator('[data-open-themes="browser-theme-fixture"]');
        const openThemes = async () => {
            await page.locator(".anime-card-more").filter({ has:button }).locator("summary").click();
            await button.click();
        };
        await openThemes();
        const titles = page.locator("#v11-theme-section .theme-song-title");
        await expect(titles).toHaveText(["Correct Opening", "Correct Ending"]);
        await expect(page.locator("#v11-theme-section .theme-status")).toHaveText("已載入 2 首主題曲");
        const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key))[0], rowsKey);
        const body = await page.evaluate(() => JSON.parse(sessionStorage.getItem("theme-test-request")));
        expect(body).toEqual({ anilist_ids:[94002] });
        expect(saved).toMatchObject({ id:anime.id, anilistId:anime.anilistId, currentEpisode:3, notes:"測試筆記" });
        expect(saved.themeSongs.openings[0].title).toBe("Correct Opening");
        expect(saved.themeSongs.endings[0].title).toBe("Correct Ending");
        await context.setOffline(true);
        await page.reload({ waitUntil:"domcontentloaded" });
        await appReady(page, release);
        await openThemes();
        await expect(titles).toHaveText(["Correct Opening", "Correct Ending"]);
        await expect(page.locator("#v11-theme-section .theme-status")).toContainText("目前離線");
        await report(info, "theme-provider-fallback", { request:body, selectedVersion:anime.anilistId, savedSongs:await titles.allTextContents(), offline:true });
    });

test("legacy 400-title, 4,000-history, three-point migration preserves export, restore and restart",
    async ({ page, request, browser }, info) => {
        const release = await releaseFromPreview(request, browser, info.project.name, info);
        const { data, points } = syntheticCollection;
        await page.addInitScript(({ values }) => {
            if (location.pathname !== "/Anime/" || sessionStorage.getItem("anime-qa-seeded")) return;
            for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
            sessionStorage.setItem("anime-qa-seeded", "1");
        }, { values: {
            [rowsKey]: JSON.stringify(data[rowsKey]),
            [historyKey]: JSON.stringify(data.watchHistory),
            [restoreKey]: JSON.stringify(points)
        } });

        const startupAt = Date.now();
        await openApp(page, release);
        const firstReadyMs = Date.now() - startupAt;
        await page.locator(nav("data")).click();
        await expect(page.locator("#v11-restores [data-restore-id]")).toHaveCount(3);
        const archive = await page.evaluate(async key => ({
            local: localStorage.getItem(key),
            raw: (await window.animeStorageVault.get("legacy:" + key))?.raw
        }), restoreKey);
        expect(archive.local).toBeNull();
        expect(JSON.parse(archive.raw)).toEqual(points);
        const first = await exportBackup(page);
        compareCollection(first, data);

        await importBackup(page, "{synthetic invalid JSON");
        await expect(page.locator("#v11-import-error")).toBeVisible();
        await expect(page.locator("#v11-import-error")).toContainText("匯入失敗");
        await expect(page.locator("#toast-box")).toBeHidden();
        await expect(page.locator("#v11-import-modal")).toBeHidden();
        compareCollection(await exportBackup(page), first);

        await expect(page.locator('[data-restore-id="legacy-point-0"]')).toBeVisible();
        page.once("dialog", dialog => dialog.accept());
        await page.locator('[data-restore-id="legacy-point-0"]').click();
        await expect(page.locator("#toast-msg")).toContainText("還原完成");
        compareCollection(await exportBackup(page), first);

        await importBackup(page, first);
        await page.locator('[data-import-mode="merge"]').click();
        await expect(page.locator("#toast-msg")).toContainText("匯入完成");
        compareCollection(await exportBackup(page), first);
        await page.reload({ waitUntil: "domcontentloaded" });
        await appReady(page, release);
        compareCollection(await exportBackup(page), first);
        await expect(page.locator("#v11-restores [data-restore-id^='legacy-point-']")).toHaveCount(3);
        await screenshot(info, page, "legacy-restores");
        await report(info, "legacy-load", {
            anime: first[rowsKey].length, history: first.watchHistory.length, archivedRestorePoints: points.length,
            firstReadyMs, backupBytes: Buffer.byteLength(JSON.stringify(first)),
            invalidImportPreserved: true, repeatedImportPreserved: true, restartPreserved: true
        });
    });
