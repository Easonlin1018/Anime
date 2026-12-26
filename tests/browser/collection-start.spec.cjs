"use strict";

const {test,expect} = require("@playwright/test");
const {appReady} = require("./series-category-audit.cjs");

async function launch(page, stored) {
    if (stored !== undefined) await page.addInitScript(value => {
        const key = "anime_list_v8_8";
        if (localStorage.getItem(key) === null) localStorage.setItem(key,value);
    },stored);
    await page.goto("/Anime/",{waitUntil:"domcontentloaded"});
    const release = await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
}

test("first use directly offers searchable anime and the protected JSON picker", async ({page}) => {
    await launch(page);
    await expect(page.getByRole("textbox",{name:"搜尋要新增的動畫"})).toBeVisible();
    await expect(page.getByText(/收藏第一部動畫/)).toBeVisible();
    await expect(page.getByText(/找不到符合條件的動漫/)).toBeHidden();
    const pickerPromise = page.waitForEvent("filechooser");
    await page.getByRole("button",{name:"匯入主收藏備份"}).click();
    const picker = await pickerPromise;
    expect(await picker.element().getAttribute("id")).toBe("v11-import-file");

    await page.context().setOffline(true);
    await page.getByRole("textbox",{name:"搜尋要新增的動畫"}).fill("電影搜尋");
    await page.locator("#search-btn").click();
    await expect(page.locator("#anime-add-search-status")).toHaveText(/目前離線/);
});

test("the first import and file checker identify shelf backups and friend lists without changing the collection", async ({page}) => {
    await launch(page);
    const packets = await page.evaluate(async () => {
        const db = window.LibraryStore.create(window.animeStorageVault,{
            hub:window.LibraryCore, books:window.LibraryBooks, reader:window.LibraryReader, explore:window.LibraryExplore
        });
        await db.load();
        const friend = window.LibraryReader.createExchange(
            {id:crypto.randomUUID(),name:"測試讀者",revision:1},
            [{key:"one",work:{kind:"anime",provider:"anilist",id:"125",title:"測試作品"}}],
            new Set(["one"]),new Set()
        );
        return [db.backup(),friend];
    });
    const snapshot = () => page.evaluate(async () => {
        const V = window.AnimeTrackerV11;
        return {
            main:[V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY].map(key => localStorage.getItem(key)),
            library:await window.animeStorageVault.get(window.LibraryStore.KEY)
        };
    });
    const before = await snapshot();
    const files = packets.map(value => ({
        name:"backup.json",mimeType:"application/json",buffer:Buffer.from("\uFEFF"+JSON.stringify(value))
    }));
    const paths = ["「我的書房」→「備份」","「我的書房」→「足跡」→「好友書單」"];
    // Keep one subscription while the user chooses two files in succession.
    // Removing the last listener between clicks toggles browser interception.
    const pickers = [];
    const capture = picker => pickers.push(picker);
    page.on("filechooser",capture);
    try {
        for (const [index,file] of files.entries()) {
            await page.locator("[data-anime-first-import]").click();
            await expect.poll(() => pickers.length).toBe(index + 1);
            const picker = pickers[index];
            expect(await picker.element().getAttribute("id")).toBe("v11-import-file");
            await picker.setFiles(file);
            const notice = page.locator("#anime-first-import-error");
            await expect(notice).toBeVisible();
            await expect(notice).toContainText(paths[index]);
            await expect(notice).not.toContainText(/anime_list|測試讀者|測試作品/);
            await expect(page.locator("#v11-import-modal")).toBeHidden();
            expect(await snapshot()).toEqual(before);
            await expect(page.locator("#toast-box")).toBeHidden();
        }
    } finally {
        page.off("filechooser",capture);
    }
    await page.locator('button[data-v11-page="data"]').first().click();
    await page.locator("#v11-backup-tools summary").click();
    for (const [index,file] of files.entries()) {
        await page.locator("#v11-backup-verify").setInputFiles(file);
        await expect(page.locator("#v11-backup-report")).toContainText(paths[index]);
        expect(await snapshot()).toEqual(before);
    }
});

test("a filtered collection can clear the filter without showing first-use guidance", async ({page}) => {
    await launch(page,JSON.stringify([{id:"library-entry",title:"既有動漫",category:"backlog",watched:0,totalEpisodes:12}]));
    await expect(page.getByText("既有動漫",{exact:true}).and(page.locator(":visible")).first()).toBeVisible();
    await page.locator("#add-section > summary").click();
    await expect(page.getByRole("textbox",{name:"搜尋要新增的動畫"})).toBeVisible();
    await expect(page.locator("#anime-first-use")).toBeHidden();
    await page.getByRole("searchbox",{name:"搜尋收藏"}).fill("無法命中");
    await expect(page.getByText("找不到符合條件的動漫。",{exact:true})).toBeVisible();
    await page.getByRole("button",{name:"清除搜尋與篩選"}).click();
    await expect(page.getByText("既有動漫",{exact:true}).and(page.locator(":visible")).first()).toBeVisible();
});

test("unreadable collection is distinct from first use and keeps the original bytes", async ({page}) => {
    await launch(page,'{"malformed":');
    await expect(page.getByText("目前無法讀取收藏",{exact:true})).toBeVisible();
    await expect(page.locator("#anime-first-use")).toBeHidden();
    await expect(page.locator("#anime-list-no-results")).toBeHidden();
    await page.locator(".app-nav-secondary summary").click();
    await page.locator(".app-nav-secondary").getByRole("button",{name:"新手指導"}).click();
    await expect(page.getByRole("dialog",{name:"新手指導"})).toBeHidden();
    await expect(page.getByText(/目前無法開始指導/)).toBeVisible();
    await page.locator(".app-nav-secondary summary").click();
    await page.getByRole("button",{name:"前往資料管理"}).click();
    await expect(page.locator("#v11-export")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("anime_list_v8_8"))).toBe('{"malformed":');
});

test("the starter guide opens on request, returns focus and takes readers to the real searches", async ({page}) => {
    await launch(page);
    const start = page.locator("#anime-first-use").getByRole("button", {name:"新手指導"});
    const guide = page.getByRole("dialog", {name:"新手指導"});
    await expect(guide).toBeHidden();
    await expect(start).toBeVisible();
    const visibleWidth = await page.evaluate(() => document.documentElement.clientWidth);
    const keys = ["anime_list_v8_8", "anime_tracker_works_v1", "anime_tracker_watch_history_v1", "manga_read_history_v1"];
    const storage = () => page.evaluate(names => names.map(name => localStorage.getItem(name)), keys);
    const before = await storage();
    await start.click();
    await expect(guide).toBeVisible();
    await expect(guide.getByText(/完成搜尋、收藏和第一次進度紀錄/)).toBeVisible();
    expect((await guide.boundingBox()).width).toBeLessThan(visibleWidth);
    await guide.getByRole("button", {name:"關閉"}).click();
    await expect(guide).toBeHidden();
    await expect(start).toBeFocused();

    await start.click();
    await guide.getByRole("button", {name:"搜尋動畫"}).click();
    await expect(page.getByRole("textbox", {name:"搜尋要新增的動畫"})).toBeFocused();
    await expect(page.locator("#anime-add-search-status")).toBeHidden();
    const panel = page.getByRole("region",{ name:"操作指引" });
    await expect(panel).toHaveAttribute("data-guide-step","search");
    await panel.getByRole("button",{name:"跳過指導"}).click();
    await expect(panel).toBeHidden();
    await expect(start).toBeFocused();

    await start.click();
    await guide.getByRole("button", {name:"搜尋漫畫"}).click();
    await expect(page.getByRole("searchbox", {name:"漫畫名稱"})).toBeFocused();
    await expect(page.locator("#manga-catalog-status")).toBeHidden();
    await expect(page.locator('[data-v11-page="manga"]')).toHaveAttribute("aria-current", "page");
    expect(await storage()).toEqual(before);
    await page.goBack();
    await expect(start).toBeVisible();
});

test("a reader with saved manga only can reopen the guide offline without a first-use prompt", async ({page}) => {
    await page.addInitScript(() => {
        if (localStorage.getItem("anime_tracker_works_v1") === null) {
            localStorage.setItem("anime_tracker_works_v1", JSON.stringify([{
                workId:"saved-work", canonicalTitle:"已收藏漫畫", mediaEntries:[{
                    id:"saved-manga", mediaType:"manga", title:"已收藏漫畫", currentChapter:4
                }]
            }]));
        }
    });
    await launch(page);
    await expect(page.locator("#anime-first-use")).toBeVisible();
    await expect(page.locator("#anime-first-use [data-open-starter-guide]")).toBeHidden();
    await page.context().setOffline(true);
    await page.locator(".app-nav-secondary summary").click();
    await page.locator(".app-nav-secondary").getByRole("button", {name:"新手指導"}).click();
    const guide = page.getByRole("dialog", {name:"新手指導"});
    await expect(guide.getByText(/完成搜尋、收藏和第一次進度紀錄/)).toBeVisible();
    await guide.getByRole("button",{name:"搜尋漫畫"}).click();
    const input = page.getByRole("searchbox",{name:"漫畫名稱"});
    await expect(input).toBeFocused();
    await input.fill("目前離線作品");
    await page.locator("#manga-catalog-form").getByRole("button",{name:"搜尋漫畫"}).click();
    await expect(page.locator("#manga-catalog-status")).toHaveText(/目前離線/);
    const panel = page.getByRole("region",{ name:"操作指引" });
    await expect(panel).toHaveAttribute("data-guide-step","search");
    await panel.getByRole("button",{name:"跳過指導"}).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole("button",{name:"改用手動新增"})).toBeVisible();
});

async function mockAnimeSearch(page, title) {
    const media = { id:84031, type:"ANIME", format:"TV", status:"FINISHED", episodes:12,
        title:{ native:title }, startDate:{ year:2024 }, endDate:{ year:2024 }, relations:{ edges:[] } };
    await page.addInitScript(row => {
        const original = window.fetch.bind(window);
        window.fetch = async (input,options) => {
            const { hostname } = new URL(input?.url || input,location.href);
            if (hostname.endsWith(".wikipedia.org") || hostname === "translate.googleapis.com") return Response.json([]);
            if (hostname !== "graphql.anilist.co") return original(input,options);
            const { query,variables } = JSON.parse(options.body);
            if (variables?.search === "晚回來的搜尋") {
                await new Promise(resolve => { window.releaseGuideResult = resolve; });
            }
            const late = variables?.search === "晚回來的搜尋" || Number(variables?.id) === 84032;
            const matching = late ? { ...row,id:84032,title:{native:"較早的結果"} }
                : variables?.search === row.title.native || Number(variables?.id) === row.id ? row : null;
            const data = /\bPage\s*\(/u.test(query)
                ? { Page:{ pageInfo:{ hasNextPage:false },media:matching ? [matching] : [] } }
                : { Media:matching };
            return Response.json({ data });
        };
    },media);
}

test("first anime on a short screen can retry, reach its own progress and leave without dismissing notices", async ({page}) => {
    await page.setViewportSize({width:320,height:500});
    const title = "秋日信箱";
    await mockAnimeSearch(page, title);
    await launch(page,"[]");
    // Measure the product's actual first screen without the local QA-only revision header.
    await page.locator("#integration-preview-banner").evaluate(banner => banner.hidden = true);
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const press = element => touch ? element.tap() : element.click();
    const unobstructed = async element => {
        await expect(element).toBeInViewport({ratio:1});
        await expect.poll(() => element.evaluate(node => {
            const r = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(r.left + r.width/2,r.top + r.height/2));
        })).toBe(true);
    };
    const input = page.getByRole("textbox",{name:"搜尋要新增的動畫"});
    const search = page.locator("#search-btn");
    const status = page.locator("#anime-add-search-status");
    const notice = page.locator("#toast-box");
    await press(search);
    await expect(status).toContainText("請先輸入");
    await input.fill("拼錯的名稱");
    await press(search);
    await expect(status).toContainText("找不到相符");
    expect(await notice.isVisible()).toBe(false);
    await unobstructed(input);
    await unobstructed(search);
    await press(input);
    await input.fill(title);
    await press(search);
    const add = page.locator('[data-add-single-anime-search-result="84031"]');
    await unobstructed(add);
    await press(add);
    const jump = page.getByRole("button",{name:"已加入 · 前往作品"});
    await unobstructed(jump);
    expect(await notice.isVisible()).toBe(false);
    await expect(add).toHaveCount(0);
    await press(jump);
    const progress = page.locator(".anime-item").filter({hasText:title}).getByRole("button",{name:/看了 1 集/});
    await unobstructed(progress);
    const read = () => page.evaluate(() => ({
        anime:JSON.parse(localStorage.getItem("anime_list_v8_8")),
        history:JSON.parse(localStorage.getItem("anime_tracker_watch_history_v1") || "[]")
    }));
    const first = await read();
    expect(first.anime).toHaveLength(1);
    expect(first.anime[0].watched).toBe(0);
    expect(first.history).toHaveLength(0);
    await press(progress);
    await expect(notice).toContainText("正在看");
    await press(page.getByRole("button",{name:"我的書房",exact:true}));
    await expect(page.locator("#library-studio")).toBeVisible();
    expect(await notice.isVisible()).toBe(false);
    const saved = await read();
    expect(saved.anime).toHaveLength(1);
    expect(saved.anime[0].watched).toBe(1);
    expect(saved.history).toHaveLength(1);
    expect(String(saved.history[0].animeId)).toBe(String(first.anime[0].id));
    // The dedicated room replaces the main navigation with its own header.
    await expect(page.locator(".v11-nav")).toBeHidden();
    const data = page.locator("#library-studio").getByRole("button",{name:"資料管理",exact:true});
    await unobstructed(data);
    await press(data);
    await unobstructed(page.getByRole("button",{name:"前往書房備份"}));
});

test("the dynamic anime guide follows a real anime addition and only that title’s stored progress", async ({page}) => {
    const title = "導覽動畫案例";
    await mockAnimeSearch(page, title);
    await launch(page,JSON.stringify([{ id:"before-guide",title:"另一部動畫", category:"backlog", watched:0,totalEpisodes:12 }]));
    async function start() {
        await page.locator(".app-nav-secondary summary").click();
        await page.locator(".app-nav-secondary").getByRole("button",{name:"新手指導"}).click();
        await page.getByRole("dialog",{name:"新手指導"}).getByRole("button",{name:"搜尋動畫"}).click();
    }
    const panel = page.getByRole("region",{name:"操作指引"});
    const input = page.getByRole("textbox",{name:"搜尋要新增的動畫"});
    const search = async text => {
        await input.fill(text);
        await page.locator("#search-btn").click();
    };
    await start();
    await search("找不到的動畫");
    await expect(page.locator("#anime-add-search-status")).toContainText("找不到相符");
    await expect(panel).toHaveAttribute("data-guide-step","search");
    await search("晚回來的搜尋");
    await page.waitForFunction(() => typeof window.releaseGuideResult === "function");
    await panel.getByRole("button",{name:"跳過指導"}).click();
    await page.evaluate(() => window.releaseGuideResult());
    const lateCard = page.locator("[data-add-single-anime-search-result=\"84032\"]");
    await expect(lateCard).toBeVisible();
    await expect(panel).toBeHidden();

    await start();
    await search(title);
    await expect(panel).toHaveAttribute("data-guide-step","results");
    await page.locator("[data-add-single-anime-search-result=\"84031\"]").click();
    await expect(panel).toHaveAttribute("data-guide-step","progress");
    await expect(page.locator("#toast-box")).toBeHidden();
    await page.locator(".anime-item").filter({hasText:"另一部動畫"}).getByRole("button",{name:/看了 1 集/}).click();
    await expect(panel).toHaveAttribute("data-guide-step","progress");
    const toast = page.locator("#toast-box");
    if (await toast.isVisible()) await toast.getByRole("button",{name:"關閉"}).click();
    const filter = page.getByRole("searchbox",{name:"搜尋收藏"});
    await filter.fill("另一部動畫");
    const newCard = page.locator(".anime-item").filter({hasText:title}).and(page.locator(":visible"));
    await expect(newCard).toHaveCount(0);
    await panel.getByRole("button",{name:"前往剛加入的作品"}).click();
    const detail = page.locator("#v11-detail-modal");
    await expect(detail.getByRole("region",{name:"操作指引"})).toHaveAttribute("data-guide-step","progress");
    await detail.getByRole("button",{name:"增加 1 集"}).click();
    await expect(detail.getByRole("region",{name:"操作指引"})).toHaveAttribute("data-guide-step","done");
    await expect(filter).toHaveValue("另一部動畫");
    const saved = await page.evaluate(() => ({
        anime:JSON.parse(localStorage.getItem("anime_list_v8_8")),
        history:JSON.parse(localStorage.getItem("anime_tracker_watch_history_v1")),
    }));
    const added = saved.anime.find(item=>item.anilistId === 84031);
    expect(added.watched).toBe(1);
    expect(saved.history.filter(item=>String(item.animeId)===String(added.id))).toHaveLength(1);
    await panel.getByRole("button",{name:"結束指導"}).click();
    await expect(panel).toBeHidden();
    await detail.getByRole("button",{name:"關閉詳細資料"}).click();

    await start();
    await page.evaluate(() => { window.releaseGuideResult = null; });
    await search("晚回來的搜尋");
    await page.waitForFunction(() => typeof window.releaseGuideResult === "function");
    await input.fill("已換新查詢");
    await page.evaluate(() => window.releaseGuideResult());
    await expect(lateCard).toBeEnabled();
    await lateCard.click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("anime_list_v8_8")).some(row => row.anilistId === 84032))).toBe(true);
    await expect(panel).toHaveAttribute("data-guide-step","search");
});
