"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { migrateAnime, migrateWorks } = require("../../releases/series-storage-integration-39/v11-core.js");

const keys = { anime:"anime_list_v8_8", works:"anime_tracker_works_v1", history:"manga_read_history_v1" };
const novel = {
    id:"Q900005001", title:"銀燈旅記", original:"銀灯旅記", alternate:"銀燈旅行記",
    authorId:"Q900005007", author:"秋山明", publisherId:"Q900005008", publisher:"銀河文庫"
};
const lateNovel = { id:"Q900005006", title:"星海密語" };
const emptyTitle = "沒有符合的作品";
const failedTitle = "來源暫時失敗";
const time = "2026-11-19T10:22:00.000Z";

const item = id => ({
    rank:"normal", mainsnak:{ snaktype:"value", datavalue:{ value:{ "entity-type":"item", id, "numeric-id":Number(id.slice(1)) } } }
});
const entity = (id,names,claims = {}) => ({
    id, type:"item", labels:Object.fromEntries(Object.entries(names).map(([language,value]) => [language,{language,value}])),
    aliases:{}, claims
});
const japaneseNovel = { P31:[item("Q104213567")], P495:[item("Q17")], P407:[item("Q5287")] };
const records = [
    entity(novel.id,{"zh-tw":novel.title,"zh-hant":novel.alternate,ja:novel.original,en:"Silver Lamp Chronicle"},{
        ...japaneseNovel, P2635:[item("Q1238720")], P50:[item(novel.authorId)], P123:[item(novel.publisherId)]
    }),
    entity("Q900005002",{"zh-tw":novel.title + "動畫版"},{...japaneseNovel,P31:[item("Q63952888"),item("Q104213567")]}),
    entity("Q900005003",{"zh-tw":novel.title + "漫畫版"},{...japaneseNovel,P31:[item("Q21198342")]}),
    entity("Q900005004",{"zh-tw":novel.title + "海外版"},{...japaneseNovel,P495:[item("Q148")],P407:[item("Q7850")]}),
    entity(lateNovel.id,{"zh-tw":lateNovel.title,ja:"星海の言葉"},{...japaneseNovel,P31:[item("Q747381")]}),
    entity("Q900005010",{ja:"空の灯籠"},japaneseNovel),
    entity("Q900005011",{ja:"月の灯籠"},japaneseNovel),
    entity("Q900005012",{zh:"星灯传说",ja:"星の灯籠"},japaneseNovel),
    entity(novel.authorId,{"zh-tw":novel.author,ja:"秋山明",en:"Akira Akiyama"}),
    entity(novel.publisherId,{"zh-tw":novel.publisher,ja:"銀河文庫",en:"Galaxy Books"})
];
const entities = Object.fromEntries(records.map(row => [row.id,row]));
const searchResults = { [novel.title]:records.slice(0,4).map(row => row.id), [lateNovel.title]:[lateNovel.id],
    "灯籠":["Q900005010","Q900005011","Q900005012"] };

function seededLibrary() {
    const anime = [migrateAnime({
        id:"other-anime",title:"驗收動畫收藏",category:"completed",watched:8,currentEpisode:8,totalEpisodes:8,
        note:"保留動畫筆記",createdAt:time,updatedAt:time
    },time)];
    const manga = { id:"other-manga",mediaType:"manga",title:"驗收漫畫收藏",currentChapter:12,notes:"保留漫畫筆記",
        createdAt:time,updatedAt:time,lastReadAt:time };
    const works = migrateWorks(anime,[{workId:"other-manga-work",title:manga.title,mediaEntries:[manga],createdAt:time,updatedAt:time}],time);
    const history = [{ id:"other-manga-history",workId:"other-manga-work",mediaId:manga.id,deltaChapters:2,deltaVolumes:0,timestamp:time }];
    return { anime,works,history };
}

async function openNovels(page) {
    const tab = page.locator('.app-nav-primary [data-v11-page="novels"]');
    await expect(tab).toBeVisible();
    await expect(tab).toHaveAccessibleName("輕小說");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current","page");
    await expect(page.locator("#novel-catalog-form")).toBeVisible();
}

async function prepare(page,context,{holdOlder = false,library} = {}) {
    await context.addInitScript(({entities,searchResults,holdOlder,older,failed}) => {
        if (location.pathname !== "/Anime/") return;
        const actualFetch = window.fetch.bind(window);
        let releaseOlder;
        const olderGate = new Promise(resolve => { releaseOlder = resolve; });
        const fixture = {calls:[],pending:false,delivered:false,releaseOlder};
        window.novelCatalogFixture = fixture;
        window.fetch = async (input,options) => {
            const url = new URL(input instanceof Request ? input.url : String(input),location.href);
            if (url.origin === "https://translate.googleapis.com") {
                const title = url.searchParams.get("q");
                fixture.calls.push({action:"translate",title});
                return title === "空の灯籠" ? Response.json([[["天空的灯笼"]]]) : new Response(null,{status:503});
            }
            if (url.origin !== "https://www.wikidata.org" || url.pathname !== "/w/api.php") {
                return actualFetch(input,options);
            }
            const method = options?.method || (input instanceof Request ? input.method : "GET");
            const action = url.searchParams.get("action");
            const query = url.searchParams.get("search");
            const language = url.searchParams.get("language");
            const ids = url.searchParams.get("ids")?.split("|") || [];
            const props = url.searchParams.get("props")?.split("|") || [];
            const sitefilter=url.searchParams.get("sitefilter");
            fixture.calls.push({method,action,query,language,ids,props,sitefilter});
            if (method !== "GET") throw Error("Unexpected Wikidata method " + method);
            if (action === "wbsearchentities") {
                if (query === failed) return Response.json({error:{info:"Fixture unavailable"}},{status:503});
                if (holdOlder && query === older) {
                    fixture.pending = true;
                    await olderGate;
                    fixture.delivered = true;
                }
                return Response.json({
                    search:(searchResults[query] || []).map(id => ({id,label:query,match:{type:"label",text:query,language}})),
                    success:1
                });
            }
            if (action === "wbgetentities") {
                const volume=props.includes("sitelinks") && sitefilter==="jawiki";
                if (volume && fixture.pauseVolume) {
                    fixture.pending=true;
                    await olderGate;
                }
                if (volume && fixture.failVolume) return new Response(null,{status:503});
                for (const id of ids) {
                    const claim = entities[id]?.claims?.P2635?.[0];
                    if (props.includes("sitelinks") && entities[id]) entities[id].sitelinks ||= {};
                    if (claim) claim.mainsnak.datavalue.value = {amount:"+"+(fixture.nextCount || 7),unit:"http://www.wikidata.org/entity/Q1238720"};
                }
                return Response.json({
                    entities:Object.fromEntries(ids.map(id => [id,entities[id] || {id,missing:""}])),success:1
                });
            }
            throw Error("Unexpected Wikidata action " + action);
        };
    },{ entities,searchResults,holdOlder,older:lateNovel.title,failed:failedTitle });

    const preview = await page.goto("/",{waitUntil:"domcontentloaded"});
    expect(preview?.ok()).toBe(true);
    const release = preview.headers()["x-anime-preview-release"];
    expect(release).toMatch(/^series-storage-integration-\d+$/u);
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    if (library) await page.evaluate(({keys,library}) => {
        for (const [name,key] of Object.entries(keys)) localStorage.setItem(key,JSON.stringify(library[name]));
    },{keys,library});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    await openNovels(page);
    return release;
}

async function search(page,title) {
    const form = page.locator("#novel-catalog-form");
    await form.locator('[name="title"]').fill(title);
    await form.getByRole("button",{name:/^搜尋/u}).click();
}

function results(page) {
    return page.locator("#novel-catalog-results article.novel-card");
}

function collection(page) {
    return page.locator("#novel-list .novel-card");
}

function snapshot(page) {
    return page.evaluate(keys => Object.fromEntries(Object.entries(keys)
        .map(([name,key]) => [name,JSON.parse(localStorage.getItem(key) || "[]")])),keys);
}

function novels(state) {
    return state.works.flatMap(work => work.mediaEntries.filter(entry => entry.mediaType === "novel"));
}

test("light novels stay beside manga on one primary row, including compact phones", async ({page,context}) => {
    await prepare(page,context);
    const nav = page.locator(".v11-nav");
    const primary = nav.locator(".app-nav-primary button");
    await expect(primary).toHaveText(["我的動漫","正在看","漫畫","輕小說","活動","資料管理"]);
    await expect(nav.locator('[data-v11-page="novels"]')).toHaveCount(1);
    await nav.locator('[data-v11-page="anime"]').click();
    await expect(nav.locator("#anime-category-jump")).toBeVisible();
    for (const width of [320,360,375,376,390,760,761,1280]) {
        await page.setViewportSize({width,height:844});
        const layout = await primary.evaluateAll(buttons => buttons.map(button => {
            const {top,left,right,width,height} = button.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(button);
            return {text:button.textContent,top,left,right,width,height,lines:range.getClientRects().length,textWidth:range.getBoundingClientRect().width};
        }));
        expect(new Set(layout.map(button => button.top)).size).toBe(1);
        for (const [i,button] of layout.entries()) {
            expect(button.width).toBeGreaterThanOrEqual(44);
            expect(button.height).toBeGreaterThanOrEqual(44);
            expect(button.left).toBeGreaterThanOrEqual(i ? layout[i-1].right : 0);
            expect(button.right).toBeLessThanOrEqual(width);
            expect(button.lines, width + 'px ' + button.text).toBe(1);
            expect(button.textWidth).toBeLessThanOrEqual(button.width);
        }
    }
    await page.setViewportSize({width:320,height:640});
    await nav.getByRole("button",{name:"漫畫",exact:true}).click();
    await page.locator("[data-novel-shortcut]").click();
    await expect(page.locator("#novel-catalog-form")).toBeVisible();
    await nav.locator('[data-v11-page="anime"]').click();
    await nav.locator(".app-nav-secondary summary").click();
    await openNovels(page);
    await expect(nav.locator(".app-nav-secondary")).not.toHaveAttribute("open","");
});

test("adds only the Japanese light novel, preserves other media, and reopens the edited collection", async ({page,context}) => {
    const release = await prepare(page,context,{library:seededLibrary()});
    const before = await snapshot(page);
    await search(page,novel.title);
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText(novel.title);
    await expect(results(page)).toContainText(novel.author);
    await expect(results(page)).toContainText(novel.publisher);

    const calls = await page.evaluate(() => window.novelCatalogFixture.calls);
    expect(calls).toEqual(expect.arrayContaining([
        expect.objectContaining({action:"wbsearchentities",method:"GET",query:novel.title,language:"zh"}),
        expect.objectContaining({action:"wbgetentities",ids:expect.arrayContaining(searchResults[novel.title]),
            props:expect.arrayContaining(["claims","labels"])}),
        expect.objectContaining({action:"wbgetentities",ids:expect.arrayContaining([novel.authorId,novel.publisherId]),props:["labels"]})
    ]));
    expect(await snapshot(page)).toEqual(before);

    const add = results(page).locator("[data-add-novel]");
    await expect(add).toHaveText("加入收藏");
    await add.click();
    await expect(results(page)).toHaveCount(0);
    await expect(collection(page)).toHaveCount(1);
    await collection(page).locator("[data-open-work]").click();
    const detail = page.getByRole("dialog",{name:novel.title,exact:true});
    const form = detail.locator(".cross-media-generic-form");
    await expect(form.locator('[name="author"]')).toHaveValue(novel.author);
    await expect(form.locator('[name="publisher"]')).toHaveValue(novel.publisher);
    await form.locator('[name="currentVolume"]').fill("3");
    await form.locator('[name="totalVolumes"]').fill("2");
    await form.getByRole("button",{name:"儲存小說資料",exact:true}).click();
    await expect(form.getByRole("status")).toContainText("目前冊數不能超過總冊數");
    expect(novels(await snapshot(page))[0].currentVolume).toBe(0);
    await form.locator('[name="totalVolumes"]').fill("15");
    await form.locator('[name="publisher"]').fill("自訂文庫");
    await form.locator('[name="notes"]').fill("讀到第三冊");
    await form.getByRole("button",{name:"儲存小說資料",exact:true}).click();
    await expect(form.getByRole("status")).toHaveText("小說資料已儲存");
    await expect.poll(async () => novels(await snapshot(page))[0]?.currentVolume).toBe(3);
    await detail.getByRole("button",{name:"關閉詳細資料"}).click();

    await search(page,novel.title);
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText(/已收藏|查看收藏/u);
    await expect(results(page).locator("[data-add-novel]:enabled")).toHaveCount(0);
    const saved = await snapshot(page);
    expect(novels(saved)).toEqual([expect.objectContaining({
        title:novel.title, originalTitle:novel.original, author:novel.author, publisher:"自訂文庫",
        totalVolumes:15,novelManualFields:expect.objectContaining({totalVolumes:true,publisher:true}),
        mediaType:"novel", sourceProvider:"wikidata", sourceId:novel.id,
        sourceUrl:"https://www.wikidata.org/wiki/" + novel.id, currentVolume:3, notes:"讀到第三冊"
    })]);
    expect(saved.anime).toEqual(before.anime);
    expect(saved.history).toEqual(before.history);
    expect(saved.works.filter(work => !work.mediaEntries.some(entry => entry.mediaType === "novel"))).toEqual(before.works);

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await openNovels(page);
    await expect(collection(page)).toHaveCount(1);
    await collection(page).locator("[data-open-work]").click();
    await expect(form.locator('[name="currentVolume"]')).toHaveValue("3");
    await expect(form.locator('[name="notes"]')).toHaveValue("讀到第三冊");
    await expect(form.locator('[name="totalVolumes"]')).toHaveValue("15");
    await expect(form.locator('[name="publisher"]')).toHaveValue("自訂文庫");
    expect(await snapshot(page)).toEqual(saved);
});

test("same local IDs in a shared work keep the novel editable without rewriting its anime sibling", async ({page,context}) => {
    const library = seededLibrary();
    const owner = library.works.find(work => work.mediaEntries.some(entry => entry.mediaType === "anime"));
    const id = library.anime[0].id;
    owner.mediaEntries.unshift({id,mediaType:"novel",title:"手動小說",author:"原作者",currentVolume:3,volumes:6,notes:"原筆記",
        rating:9,createdAt:time,updatedAt:time});
    const release = await prepare(page,context,{library});
    const before = await snapshot(page);
    expect(before.anime).toMatchObject(library.anime);
    await collection(page).locator("[data-open-work]").click();
    const form = page.locator(".cross-media-generic-form");
    await expect(form.locator('[name="title"]')).toHaveValue("手動小說");
    await expect(form.locator('[name="totalVolumes"]')).toHaveValue("6");
    await form.locator('[name="totalVolumes"]').fill("");
    await form.locator('[name="currentVolume"]').fill("4");
    await form.getByRole("button",{name:"儲存小說資料"}).click();
    await expect(form.getByRole("status")).toHaveText("小說資料已儲存");
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    const state = await snapshot(page);
    expect(state.anime).toEqual(before.anime);
    expect(state.history).toEqual(library.history);
    expect(novels(state)).toEqual([expect.objectContaining({id,title:"手動小說",currentVolume:4,totalVolumes:null,
        notes:"原筆記",rating:9})]);
    const entries = state.works.find(work => work.workId === owner.workId).mediaEntries;
    expect(entries.filter(entry => entry.mediaType === "anime" && entry.id === id)).toHaveLength(1);
});

test("prefers catalog Chinese, labels machine translations, and keeps the original on a translation outage", async ({page,context}) => {
    await prepare(page,context);
    await search(page,"灯籠");
    await expect(results(page)).toHaveCount(3);
    const translated = results(page).filter({hasText:"空の灯籠"});
    await expect(translated.locator("h3")).toHaveText("天空的燈籠");
    await expect(translated).toContainText("機器翻譯");
    await expect(results(page).filter({hasText:"月の灯籠"})).toContainText("原文書名");
    await expect(results(page).filter({hasText:"星の灯籠"}).locator("h3")).toHaveText("星燈傳說");
    const sent = await page.evaluate(() => window.novelCatalogFixture.calls.filter(call => call.action === "translate").map(call => call.title));
    expect(sent.sort()).toEqual(["月の灯籠","空の灯籠"].sort());
    await translated.locator("[data-add-novel]").click();
    await expect(collection(page)).toContainText("天空的燈籠");
    expect(novels(await snapshot(page))).toEqual([expect.objectContaining({
        sourceId:"Q900005010",originalTitle:"空の灯籠",title:"天空的燈籠",titleSource:"machine"
    })]);
});

test("keeps the newest novel query and distinguishes empty results from a failed provider", async ({page,context}) => {
    await prepare(page,context,{holdOlder:true});
    const before = await snapshot(page);
    await search(page,lateNovel.title);
    await expect.poll(() => page.evaluate(() => window.novelCatalogFixture.pending)).toBe(true);
    await search(page,novel.title);
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText(novel.title);
    await page.evaluate(() => window.novelCatalogFixture.releaseOlder());
    await expect.poll(() => page.evaluate(() => window.novelCatalogFixture.delivered)).toBe(true);
    await expect(results(page)).toHaveCount(1);
    await expect(results(page)).toContainText(novel.title);

    const status = page.locator("#novel-catalog-status");
    await search(page,emptyTitle);
    await expect(status).toContainText(/找不到|查無|沒有.*(符合|結果)/u);
    await expect(results(page)).toHaveCount(0);
    await search(page,failedTitle);
    await expect(status).toContainText(/暫時無法|查詢失敗|搜尋失敗|連線失敗/u);
    await expect(results(page)).toHaveCount(0);
    expect(await snapshot(page)).toEqual(before);
});

test("a failed novel write leaves the collection unchanged and can be retried", async ({page,context}) => {
    await prepare(page,context,{library:seededLibrary()});
    const before = await snapshot(page);
    await search(page,novel.title);
    const add = results(page).locator("[data-add-novel]");
    await expect(add).toBeVisible();
    await page.evaluate(({worksKey,id}) => {
        const original = Storage.prototype.setItem;
        window.allowNovelQaWrites = () => { Storage.prototype.setItem = original; };
        Storage.prototype.setItem = function (key,value) {
            if (this === localStorage && key === worksKey && value.includes(id)) {
                throw new DOMException("Fixture storage quota","QuotaExceededError");
            }
            return original.call(this,key,value);
        };
    },{worksKey:keys.works,id:novel.id});
    await add.click();
    await expect(page.getByText(/資料尚未儲存|儲存失敗|無法儲存/u).first()).toBeVisible();
    await expect(collection(page)).toHaveCount(0);
    expect(await snapshot(page)).toEqual(before);
    await page.evaluate(() => window.allowNovelQaWrites());
    await add.click();
    await expect(collection(page)).toHaveCount(1);
    expect(novels(await snapshot(page))).toHaveLength(1);
});

test("stored novels check published volumes automatically, keeping personal fields and surviving a provider outage", async ({page,context}) => {
    const library = seededLibrary();
    const V = require(require("../release-path.cjs")("v11-core.js"));
    const added = V.addSearchedNovel(library.works,{
        title:"只在自己書架上的名稱",sourceId:novel.id,sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",
        sourceUrl:"https://www.wikidata.org/wiki/"+novel.id,mediaType:"novel",
        novelEvidence:{id:novel.id,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}
    },time);
    Object.assign(added.entry,{currentVolume:3,totalVolumes:15,novelManualFields:{totalVolumes:true},
        titleManuallyEdited:true,notes:"仍在讀第三卷",rating:8});
    library.works = added.works;
    await prepare(page,context,{library});
    const info = collection(page).locator("[data-novel-publication]");
    await expect(info).toContainText("日版已出 7 卷");
    await expect(info).toContainText("未讀 4 卷");
    const state = await snapshot(page);
    expect(novels(state)[0]).toMatchObject({currentVolume:3,totalVolumes:15,notes:"仍在讀第三卷",rating:8,title:"只在自己書架上的名稱"});
    // The shelf checks Japanese volumes. My Library independently checks
    // Chinese publication links. Assert the exact multiset, including late calls.
    const lookups = () => page.evaluate(async()=>{
        await navigator.locks.request("anime-library-source-check",()=>{});
        return window.novelCatalogFixture.calls.filter(call=>call.props?.includes("sitelinks"))
            .sort((a,b)=>String(a.sitefilter).localeCompare(String(b.sitefilter)));
    });
    const source = sitefilter=>expect.objectContaining({action:"wbgetentities",ids:[novel.id],query:null,sitefilter,method:"GET"});
    const volumes=source("jawiki"), editions=source("zhwiki");
    await expect.poll(lookups,{timeout:12000}).toEqual([volumes,editions]);
    await collection(page).locator("[data-open-work]").click();
    const form = page.locator("#v11-detail-body .cross-media-generic-form");
    await expect(form.locator("[data-volume-detail]")).toContainText("日版已出 7 卷");
    await expect(form.locator('[name="totalVolumes"]')).toHaveValue("15");
    await form.locator('[name="notes"]').fill("這段還沒送出");
    await page.evaluate(() => {
        window.novelCatalogFixture.nextCount=9;
        const originalNow=Date.now;
        Date.now=()=>originalNow()+7*3600_000;
        window.dispatchEvent(new Event("online"));
    });
    await expect(info).toContainText("已出 9 卷");
    await expect(form.locator("[data-volume-detail]")).toContainText("未讀 6 卷");
    await expect(form.locator('[name="notes"]')).toHaveValue("這段還沒送出");
    // No Chinese page in this fixture. Its missing-link retry is due again after seven hours.
    await expect.poll(lookups).toEqual([volumes,volumes,editions,editions]);
    expect(await snapshot(page)).toEqual(state);
    await page.evaluate(()=>{window.novelCatalogFixture.failVolume=true;const now=Date.now;Date.now=()=>now()+7*3600_000;
        window.dispatchEvent(new Event("online"));});
    await expect(info).toContainText("上次查到");
    await expect(info).toContainText("已出 9 卷");
    await expect.poll(lookups).toEqual([volumes,volumes,volumes,editions,editions,editions]);
    expect(await snapshot(page)).toEqual(state);
    await page.evaluate(()=>{const now=Date.now;Date.now=()=>now()-14*3600_000;});
});

test("a newly collected novel retains its published count offline without inventing a final volume",async ({page,context}) => {
    const release = await prepare(page,context);
    await search(page,novel.title);
    await expect(results(page)).toContainText("已出 7 卷");
    await results(page).locator("[data-add-novel]").click();
    const count = collection(page).locator("[data-novel-publication]");
    await expect(count).toContainText("已出 7 卷");
    const state = await snapshot(page);
    expect(novels(state)[0]).toMatchObject({currentVolume:0,totalVolumes:null});
    await expect.poll(() => page.evaluate(async id => (await window.animeStorageVault.get("novel-publication-v1"))?.[id]?.published,novel.id)).toBe(7);
    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await openNovels(page);
    await expect(count).toContainText("已出 7 卷");
    expect(await snapshot(page)).toEqual(state);
    expect(await page.evaluate(()=>window.novelCatalogFixture.calls.filter(row=>row.props?.includes("sitelinks")))).toHaveLength(0);
});

test("delayed volume lookups never restore a deleted shelf entry",async ({page,context}) => {
    await prepare(page,context);
    await page.evaluate(()=>{window.novelCatalogFixture.pauseVolume = true;});
    await search(page,novel.title);
    await results(page).locator("[data-add-novel]").click();
    await expect.poll(()=>page.evaluate(()=>window.novelCatalogFixture.pending)).toBe(true);
    const saved=await snapshot(page);
    novels(saved)[0].deletedAt="2026-12-01T00:00:00.000Z";
    await page.evaluate(({keys,saved})=>{
        localStorage.setItem(keys.works,JSON.stringify(saved.works));
        window.dispatchEvent(new StorageEvent("storage",{key:keys.works}));
        window.novelCatalogFixture.releaseOlder();
    },{keys,saved});
    await expect(collection(page)).toHaveCount(0);
    await expect.poll(()=>page.evaluate(async()=>await window.animeStorageVault.get("novel-publication-v1"))).toEqual({});
    expect(await snapshot(page)).toEqual(saved);
});
