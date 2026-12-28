"use strict";
const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const { studioResponses, sequel, publication } = require("./ios-library-studio-fixture.cjs");
const V = require("../../releases/series-storage-integration-49/v11-core.js");
const keys = [V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY];
const time = "2026-07-20T00:00:00.000Z";
const title = "秋庭郵局";
function shelf() {
    const anime = [V.migrateAnime({
        id:"test-a",title,anilistId:1900000011,source:"AniList",sourceId:"1900000011",anilistTitles:{native:title},
        category:"watching",status:"RELEASING",format:"TV",year:2026,currentEpisode:2,watched:2,releasedEpisodes:4,
        totalEpisodes:12,notes:"不公開備忘錄",rating:8,createdAt:time,updatedAt:time,
        relations:[{relationType:"SOURCE",node:{type:"MANGA",format:"MANGA",id:1900000012,title:{native:"秋庭郵局 漫畫"}}}]
    },time)];
    const book = { id:"test-m",mediaType:"manga",title:"星光號外",currentChapter:6,notes:"不公開閱讀筆記",
        lastReadAt:time,updatedAt:time,createdAt:time };
    const works = V.migrateWorks(anime,[{workId:"test-w",title:book.title,mediaEntries:[book],updatedAt:time,createdAt:time}],time);
    return [anime,works,[],[{id:"history-m",workId:"test-w",mediaId:book.id,deltaChapters:1,deltaVolumes:0,timestamp:time}]];
}
const stored = page=>page.evaluate(keys=>keys.map(key=>localStorage.getItem(key)),keys);
const studio = page=>page.locator("#library-studio");
const tab = (page,key)=>studio(page).locator('[data-tab="'+key+'"]');
const hub = (page,key,value)=>studio(page).locator('[data-hub="'+key+'"]'+(value==null?"":'[data-hub-key="'+value+'"]'));
const entry = page=>page.locator('button[data-v11-page="library"]');
async function boot(page,context,seed = null,enter = true) {
    if (seed) {
        const responses = studioResponses(seed[0][0]);
        responses.kitsu["/api/edge/anime/1900000990"].data.attributes.episodeLength=24;
        const isNovel=seed[0][0].relations?.[0]?.node?.format==="NOVEL";
        const coverage = {status:200,data:{series:[{
            id:121,state:"active",source:{anilist:{id:1900000012}},has_anime:true,original_language:"ja",
            ...(isNovel ? {
                native_title:"銀灯旅記",type:"novel",status:"releasing",final_volume:"14",
                anime:{start:"Vol. 1 (S1) / Vol. 4 (S2)",end:"Vol. 3 (S1) / Vol. 6 (S2)"}
            } : {
                native_title:"秋庭郵局 漫畫",type:"manga",status:"completed",total_chapters:"50",
                anime:{start:"Ch. 1 (S1) / Ch. 21 (S2)",end:"Ch. 20 (S1) / Ch. 50 (S2)"}
            })
        }]}};
        await context.addInitScript(({responses,coverage})=>{
            if (!["/Anime/","/Anime/library/"].includes(location.pathname)) return;
            const native = window.fetch.bind(window);
            window.studioProbes = [];
            window.fetch = async function(uri,opts) {
                const url = new URL(uri instanceof Request ? uri.url : uri,location.href);
                if (["kitsu.io","api.mangabaka.org"].includes(url.host)) {
                    if (!navigator.onLine) throw new TypeError("offline");
                    window.studioProbes.push([url.href,opts?.credentials,opts?.referrerPolicy]);
                    if (url.pathname===window.holdStudioPath) await new Promise(resolve=>{window.releaseStudioRequest=resolve;});
                    const reply = url.pathname==="/v1/source/anilist/1900000012" ? coverage : responses.kitsu[url.pathname];
                    if (!reply) return new Response("{}",{status:404});
                    return new Response(JSON.stringify(reply),{headers:{"Content-Type":"application/json"}});
                }
                return native(uri,opts);
            };
        },{responses,coverage});
    }
    const response = await page.goto("/",{waitUntil:"domcontentloaded"});
    const release = response.headers()["x-anime-preview-release"];
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    if (seed) await page.evaluate(({keys,seed})=>{
        keys.forEach((key,i)=>localStorage.setItem(key,JSON.stringify(seed[i])));
    },{keys,seed});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    if (!enter) return release;
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await expect(studio(page).locator("[data-feed-list]")).toBeVisible();
    return release;
}

test("first library visit supports Back, Forward, direct search and compact mobile controls",async({page,context})=>{
    await page.setViewportSize({width:320,height:790});
    await boot(page,context);
    await expect(hub(page,"add-anime")).toBeVisible();
    await tab(page,"works").click();
    await expect(tab(page,"works")).toHaveAttribute("aria-current","page");
    await page.goBack();
    await expect(tab(page,"feed")).toHaveAttribute("aria-current","page");
    await page.goForward();
    await expect(tab(page,"works")).toHaveAttribute("aria-current","page");
    for (const key of ["books","explore","reader","feed"]) {
        await tab(page,key).click();
        const pane = studio(page).locator('[data-panel="'+key+'"]');
        await expect(pane).toBeVisible();
        expect(await pane.evaluate(el=>el.scrollWidth-el.clientWidth),key+" has no horizontal scroll").toBeLessThanOrEqual(1);
    }
    await hub(page,"add-anime").click();
    await expect(page.locator("#search-input")).toBeVisible();
    await expect(page.locator("#search-input")).toBeFocused();
});

test("enlarged text keeps all update filters reachable inside the library",async({page,context})=>{
    await page.setViewportSize({width:320,height:568});
    await boot(page,context);
    const group = studio(page).getByRole("group",{name:"更新篩選"});
    const filters = group.getByRole("button");
    await expect(filters).toHaveCount(5);
    for (const [width,height,scale] of [[320,568,125],[320,568,200],[390,844,150],[620,380,200],[844,390,200]]) {
        await page.setViewportSize({width,height});
        await page.evaluate(percent=>document.documentElement.style.setProperty("font-size",percent+"%","important"),scale);
        const bounds = await group.evaluate(el=>{
            const rect = el.getBoundingClientRect();
            return [...el.querySelectorAll("button")].map(b=>{
                const r = b.getBoundingClientRect();
                return {
                    name:b.textContent, width:r.width, height:r.height,
                    overflow:Math.max(rect.left-r.left,r.right-rect.right,b.scrollWidth-b.clientWidth,b.scrollHeight-b.clientHeight)
                };
            });
        });
        for (const b of bounds) {
            const which = width+"px at "+scale+"% "+b.name;
            expect(b.overflow,which).toBeLessThanOrEqual(1);
            expect(Math.min(b.width,b.height),which).toBeGreaterThanOrEqual(44);
        }
        const actions = ["read","related","schedule","all","new"];
        for (const key of actions) {
            await hub(page,"filter",key).click();
            await expect(hub(page,"filter",key)).toHaveAttribute("aria-pressed","true");
        }
        for (const key of actions) {
            await hub(page,"filter",key).press("Enter");
            await expect(hub(page,"filter",key)).toHaveAttribute("aria-pressed","true");
        }
    }

    await page.setViewportSize({width:320,height:568});
    await context.setOffline(true);
    const badge = studio(page).locator("[data-lib-offline]");
    await expect(badge).toBeVisible();
    const {left,right,limit} = await badge.evaluate(el=>{
        const rect = el.getBoundingClientRect();
        const title = el.parentElement.getBoundingClientRect();
        return {left:rect.left,right:rect.right,limit:Math.min(title.right,innerWidth)};
    });
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(limit+1);
    await hub(page,"tab","backup").click();
    await expect(studio(page).locator('[data-panel="backup"]')).toBeVisible();
});

test("verified sequel, source ranges, duration and manual links survive offline without changing the shelf",async({page,context})=>{
    const release = await boot(page,context,shelf());
    const panel = studio(page);
    const before = await stored(page);
    const notice = panel.locator("[data-notice]").filter({hasText:sequel.title});
    await expect(notice).toBeVisible({timeout:20000});
    const indicator=tab(page,"feed").locator(".lib-unread-badge");
    await expect(indicator).toBeVisible();
    const unread=Number(await indicator.textContent());
    await notice.locator('[data-hub="save-later"]').click();
    await expect(notice.getByText("移出想看")).toBeVisible();
    await notice.locator('[data-hub="read"]').click();
    await expect(notice).toHaveCount(0);
    await expect(indicator).toHaveText(String(unread-1));
    await hub(page,"filter","read").click();
    await expect(notice).toBeVisible();
    await notice.getByText("還原未讀").click();
    await hub(page,"filter","new").click();
    await expect(notice).toBeVisible();
    await tab(page,"works").click();
    await panel.locator("[data-library-search]").fill("秋庭");
    await hub(page,"center").click();
    const guide = panel.locator("[data-guides]");
    await expect(guide).toContainText("第 21 話");
    await expect(guide).toContainText("原作已到末尾");
    await expect(panel.locator(".lib-feature")).toContainText("24 分");
    await panel.locator(".lib-feature summary").filter({hasText:"我的筆記"}).click();
    await expect(panel.locator(".lib-personal-note")).toContainText("不公開備忘錄");
    await expect(hub(page,"find-original")).toHaveText("搜尋漫畫");
    const link = panel.locator("details").filter({has:page.locator('[data-form="link"]')});
    await link.locator("summary").click();
    await link.locator("select").selectOption({index:1});
    await link.getByText("加入連結").click();
    await expect(panel.getByRole("heading",{name:"星光號外"})).toBeVisible();
    const privateGuide = panel.locator("details").filter({has:page.locator('[data-form="guide"]')});
    await privateGuide.locator("summary").click();
    await privateGuide.locator('[name="edition"]').fill("自存版本");
    await privateGuide.locator('[name="end"]').fill("17");
    await privateGuide.locator('[name="notes"]').fill("略過的部分");
    await privateGuide.getByText("儲存個人紀錄").click();
    await expect(guide).toContainText("請先核對版本");
    await expect(guide).not.toContainText("可從第");
    await hub(page,"back-list").click();
    await expect(panel.locator("[data-library-search]")).toHaveValue("秋庭");
    await hub(page,"subpage","discover").click();
    await hub(page,"budget","15").click();
    await expect(hub(page,"roll")).toHaveCount(0);
    await hub(page,"budget","30").click();
    await hub(page,"roll").click();
    await expect(panel.locator(".lib-feature")).toContainText(title);
    const requests = await page.evaluate(()=>window.studioProbes);
    expect(requests.length).toBeGreaterThanOrEqual(4);
    for (const [url,credentials,policy] of requests) {
        expect([credentials,policy]).toEqual(["omit","no-referrer"]);
        expect(decodeURIComponent(url)).not.toMatch(/不公開|秋庭|略過|test-[amw]/u);
    }
    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    if (!await panel.isVisible()) await entry(page).click();
    await tab(page,"works").click();
    await hub(page,"subpage","later").click();
    await expect(panel).toContainText(sequel.title);
    await hub(page,"subpage","library").click();
    await panel.locator("[data-library-search]").fill("秋庭");
    await hub(page,"center").click();
    await expect(guide).toContainText("上次紀錄");
    await expect(panel).toContainText("略過的部分");
    await expect(panel.getByRole("heading",{name:"星光號外"})).toBeVisible();
    const linked = panel.locator("details").filter({has:page.locator('[data-hub="unlink"]')});
    await linked.locator("summary").click();
    await hub(page,"unlink").click();
    await expect(panel.getByRole("heading",{name:"星光號外"})).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
});

// Dispatch at the visible position. A locator click would wait for an overlay to go away.
async function pressAtCenter(page, target, touch, scroll = true) {
    if (scroll) await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    expect(box).toBeTruthy();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(page.viewportSize().height);
    expect(await target.evaluate((node,{x,y})=>node.contains(document.elementFromPoint(x,y)),{x,y})).toBe(true);
    if (touch) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
}

test("data status rows open sync and library from their visible values",async({page,context,hasTouch})=>{
    await boot(page,context,shelf(),false);
    const before = await stored(page);
    const data = page.getByRole("button",{name:"資料管理",exact:true});
    for (const [width,height] of [[390,844],[320,500],[1024,768]]) {
        await page.setViewportSize({width,height});
        await data.click();
        await pressAtCenter(page,page.locator("#v11-data-sync-status"),hasTouch);
        await expect(page.locator("#v11-sync-controls")).toBeVisible({timeout:3500});
        await data.click();
        await pressAtCenter(page,page.locator(".data-status-list").getByText("僅存於這台裝置",{exact:true}),hasTouch);
        await expect(hub(page,"download")).toBeVisible({timeout:3500});
    }
    expect(await stored(page)).toEqual(before);
});

test("a rejected main import never covers immediate retry or follows the reader to sync",async({page,context,hasTouch})=>{
    await page.setViewportSize({width:320,height:500});
    await boot(page,context,shelf());
    const before = await stored(page);
    const download = async button => {
        const [file] = await Promise.all([page.waitForEvent("download"),button.click()]);
        return {name:"backup.json",mimeType:"application/json",buffer:require("node:fs").readFileSync(await file.path())};
    };
    const data = page.getByRole("button",{name:"資料管理",exact:true});
    await data.click();
    const main = await download(page.locator("#v11-export"));
    await page.locator("[data-library-backup]").click();
    const wrong = await download(hub(page,"download"));
    await data.click();
    const retry = page.locator("#v11-import");
    const notice = page.locator("#v11-import-error");
    const modal = page.locator("#v11-import-modal");
    // Keep file interception active across immediate same-position reselections.
    // A one-shot listener disables it between the two Firefox picker events.
    const pickers = [];
    let selections = 0;
    page.on("filechooser", picker => pickers.push(picker));
    const choose = async (file,scroll) => {
        expect(pickers).toHaveLength(selections);
        await pressAtCenter(page,retry,hasTouch,scroll);
        await expect.poll(()=>pickers.length,{timeout:5000}).toBe(selections+1);
        const picker = pickers[selections++];
        expect(await picker.element().getAttribute("id")).toBe("v11-import-file");
        await picker.setFiles(file);
    };
    for (const [width,height] of [[320,500],[390,844]]) {
        await page.setViewportSize({width,height});
        await choose(wrong,true);
        await expect(page.getByText(/匯入失敗/)).toBeVisible();
        await expect(page.locator("#toast-box")).toBeHidden({timeout:500});
        await expect(notice).toContainText("書房");
        await expect(notice).toBeInViewport({ratio:0.95});
        await expect(modal).toBeHidden();
        await choose(main,false);
        await expect(modal).toBeVisible();
        await expect(notice).toBeHidden();
        await modal.locator("[data-close-modal]").click();
        await choose(wrong,true);
        await expect(notice).toBeVisible();
        await pressAtCenter(page,page.locator("#v11-data-sync-status"),hasTouch,width===320);
        await expect(page.locator("#v11-sync-controls")).toBeVisible({timeout:3500});
        await expect(page.locator("#toast-box")).toBeHidden();
        await data.click();
        await expect(notice).toBeHidden();
        expect(await stored(page)).toEqual(before);
    }

    // Finish the file read only after leaving and re-entering the original page.
    await page.evaluate(()=>{
        const read = File.prototype.text;
        File.prototype.text = async function() {
            const text = await read.call(this);
            if (this.name === "slow-main.json") await new Promise(resolve=>{ window.finishMainRead=resolve; });
            return text;
        };
    });
    for (const file of [main,wrong]) {
        await choose({...file,name:"slow-main.json"},true);
        await page.waitForFunction(()=>typeof window.finishMainRead==="function");
        await page.locator('[data-v11-go-to="sync"]').click();
        await expect(page.locator("#v11-sync-controls")).toBeVisible();
        await data.click();
        await page.evaluate(async()=>{
            window.finishMainRead();
            delete window.finishMainRead;
            await new Promise(requestAnimationFrame);
        });
        await expect(modal).toBeHidden();
        await expect(notice).toBeHidden();
        await expect(page.locator("#toast-box")).toBeHidden();
        expect(await stored(page)).toEqual(before);
    }
});

test("a partial library archive cannot replace the shelf and a valid restore can be undone",async({page,context})=>{
    await boot(page,context,shelf());
    const panel=studio(page);
    await expect(hub(page,"save-later")).toBeVisible();
    const before=await stored(page);
    await hub(page,"save-later").click();
    await expect(panel.getByText("移出想看")).toBeVisible();
    await page.getByRole("button",{name:"資料管理",exact:true}).click();
    await expect(page.locator("#v11-export")).toHaveText("匯出主收藏 JSON");
    await expect(page.getByText(/使用書房時，請另外備份/)).toBeVisible();
    await page.locator("[data-library-backup]").click();
    await expect(hub(page,"download")).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await hub(page,"download").click();
    const file=await downloaded;
    const saved=JSON.parse(require("node:fs").readFileSync(await file.path(),"utf8"));
    expect(saved.data.hub.saved.length).toBe(1);
    expect(JSON.stringify(saved)).not.toContain("不公開");
    await page.setViewportSize({width:320,height:500});
    const field = panel.locator("[data-library-file]");
    const preview = panel.locator("[data-library-preview]");
    const touch = await page.evaluate(()=>navigator.maxTouchPoints > 0);
    // Keep native chooser interception active between error and retry. Using
    // separate waitForEvent calls repeatedly removes the only listener.
    const pickers = [];
    const capture = chooser => pickers.push(chooser);
    page.on("filechooser",capture);
    const importFile = async (content, retry=false) => {
        const index = retry ? 1 : 0;
        expect(pickers).toHaveLength(index);
        await expect(field).toBeEnabled();
        // Desktop: click the chooser, then retry by keyboard instead of
        // synthesizing two rapid clicks at identical coordinates. Touch uses two taps.
        if (retry && !touch) await field.focus();
        await field.evaluate(input => input.scrollIntoView({block:"end",behavior:"instant"}));
        await expect(field).toBeInViewport();
        if (retry && !touch) {
            await expect(field).toBeFocused();
            await field.press("Enter");
        } else if (touch) await field.tap();
        else await field.click();
        await expect.poll(()=>pickers.length,{timeout:15000}).toBe(index+1);
        const picker = pickers[index];
        expect(await picker.element().evaluate(node =>
            node === document.querySelector("#library-studio [data-library-file]"))).toBe(true);
        await page.evaluate(() => showToast("已儲存。",15000,{pageOnly:true}));
        await expect(page.locator("#toast-box")).toBeVisible();
        await picker.setFiles({name:"library-backup.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(content))});
        await expect(field).toBeEnabled();
        await expect(preview).toContainText(/保留原本的資料|已讀取書房備份/);
        await expect(preview).toBeInViewport({ratio:1,timeout:3000});
        const bounds = await preview.evaluate(node => ({
            top:node.getBoundingClientRect().top,
            nav:document.querySelector(".v11-nav").getBoundingClientRect().bottom
        }));
        expect(bounds.top).toBeGreaterThanOrEqual(bounds.nav);
    };
    const bad=structuredClone(saved);
    delete bad.data.hub.saved;
    await importFile(bad);
    expect(await page.locator("#toast-box").isVisible()).toBe(false);
    await expect(preview).toContainText("完整");
    await expect(preview).toContainText("主收藏備份，請到「資料管理」");
    await expect(field).toHaveValue("");
    await expect(hub(page,"restore")).toHaveCount(0);
    const good=structuredClone(saved);
    good.data.hub.saved=[];
    await importFile(good,true);
    await expect(preview).toContainText("想看 0 部");
    await expect(field).toHaveValue(/library-backup\.json$/);
    await expect(preview).toBeFocused();
    await expect(hub(page,"restore")).toBeInViewport({ratio:1});
    await expect(hub(page,"undo")).toHaveCount(0);
    expect(pickers).toHaveLength(2);
    page.off("filechooser",capture);
    expect(await stored(page)).toEqual(before);
    page.on("dialog",d=>d.accept());
    await hub(page,"restore").click();
    await expect(hub(page,"undo")).toBeVisible();
    await tab(page,"works").click();
    await expect(hub(page,"subpage","later")).toContainText("想看 0");
    await hub(page,"tab","backup").click();
    await hub(page,"undo").click();
    await tab(page,"works").click();
    await expect(hub(page,"subpage","later")).toContainText("想看 1");
    expect(await stored(page)).toEqual(before);
});

test("a late backup read cannot move focus or replace the preview in a different panel",async({page,context})=>{
    await boot(page,context);
    const panel=studio(page);
    await hub(page,"tab","backup").click();
    const [download]=await Promise.all([page.waitForEvent("download"),hub(page,"download").click()]);
    const bytes=require("node:fs").readFileSync(await download.path());
    const before=await stored(page);
    await page.evaluate(()=>{
        const read=File.prototype.text;
        File.prototype.text=async function(){
            const text=await read.call(this);
            if(this.name==="slow-library.json") await new Promise(resolve=>{ window.finishShelfRead=resolve; });
            return text;
        };
    });
    const input=panel.locator("[data-library-file]");
    const preview=panel.locator("[data-library-preview]");
    await input.setInputFiles({name:"slow-library.json",mimeType:"application/json",buffer:bytes});
    await page.waitForFunction(()=>typeof window.finishShelfRead==="function");
    await expect(preview).toContainText("正在讀取");
    await expect(hub(page,"restore")).toHaveCount(0);
    await tab(page,"works").click();
    await hub(page,"tab","backup").click();
    await input.setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from("{}")});
    await expect(preview).toContainText("已保留原本的資料");
    await tab(page,"works").focus();
    await page.evaluate(async()=>{
        window.finishShelfRead();
        await new Promise(resolve=>requestAnimationFrame(resolve));
    });
    await expect(tab(page,"works")).toBeFocused();
    await expect(preview).toContainText("已保留原本的資料");
    await expect(hub(page,"restore")).toHaveCount(0);
    expect(await stored(page)).toEqual(before);
});

function novelShelf() {
    const seed=shelf();
    const link=seed[0][0].relations[0];
    Object.assign(link.node,{format:"NOVEL",title:{native:"銀灯旅記"}});
    const added=V.addSearchedNovel(seed[1],{title:publication.title,mediaType:"novel",
        sourceProvider:"wikidata",sourceFormat:"LIGHT_NOVEL",sourceId:publication.qid,
        sourceUrl:"https://www.wikidata.org/wiki/"+publication.qid,
        novelEvidence:{id:publication.qid,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}},time);
    expect(added.status).toBe("added");
    Object.assign(added.entry,{currentVolume:2,title:"自訂書名不變",titleManuallyEdited:true,notes:"未公開"});
    seed[1]=added.works;
    return {seed,link};
}

async function stubBook(context,seed,link) {
    await context.addInitScript(({responses,pub,sourceId})=>{
        if (!["/Anime/","/Anime/library/"].includes(location.pathname)) return;
        const native=window.fetch.bind(window);
        const claim=value=>({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
        const book={id:pub.qid,type:"item",sitelinks:responses.sitelinks,claims:{P31:[claim({id:"Q104213567"})],
            P495:[claim({id:"Q17"})],P407:[claim({id:"Q5287"})],P8731:[claim(String(sourceId))]}};
        window.fetch=async (uri,opts)=>{
            const url=new URL(uri instanceof Request ? uri.url : uri,location.href);
            if (url.hostname==="www.wikidata.org" || url.hostname==="zh.wikipedia.org") {
                if (!navigator.onLine) throw new TypeError("offline");
                return Response.json(url.hostname==="www.wikidata.org" ? {entities:{[pub.qid]:book}} : responses.book);
            }
            return native(uri,opts);
        };
    },{responses:studioResponses(seed[0][0]),pub:publication,sourceId:link.node.id});
}

async function delayInitialReferences(context,holdMapping=false) {
    await context.addInitScript(hold=>{
        // Queue a real writer ahead of the cross-media startup commit.
        const request=navigator.locks.request.bind(navigator.locks);
        navigator.locks.request=function(name,...args) {
            if (name==="anime-tracker-v11-storage" && window.CrossMediaTracker && !window.releaseReferenceWrite) {
                const gate=new Promise(resolve=>{window.releaseReferenceWrite=resolve;});
                void request(name,()=>gate);
            }
            return request(name,...args);
        };
        if (hold) window.holdStudioPath="/api/edge/mappings";
    },holdMapping);
}

test("first source check waits for derived work references without blocking the local shelf",async({page,context})=>{
    // Keep the first response pending so a premature snapshot would fail on the next request.
    await delayInitialReferences(context,true);
    await boot(page,context,shelf());
    await expect(studio(page).locator("[data-feed-list]")).toContainText(title);
    await page.waitForFunction(()=>typeof window.releaseReferenceWrite==="function");
    const before=await stored(page);
    const early=await page.evaluate(async()=>{
        const requests=window.studioProbes.length;
        window.releaseReferenceWrite();
        await navigator.locks.request("anime-tracker-v11-storage",()=>{});
        return requests;
    });
    const after=await stored(page);
    expect(after[1]).not.toBe(before[1]);
    expect([after[0],...after.slice(2)]).toEqual([before[0],...before.slice(2)]);
    expect(early).toBe(0);
    await page.waitForFunction(()=>typeof window.releaseStudioRequest==="function");
    await page.evaluate(()=>window.releaseStudioRequest());
    await expect(hub(page,"save-later")).toBeVisible();
    await expect(studio(page).locator("[data-feed-list]")).toContainText(sequel.title);
    expect(await stored(page)).toEqual(after);
});

async function reenableDuringStartup(page,context) {
    await delayInitialReferences(context);
    await boot(page,context,shelf(),false);
    // Wait for the real idle lookup to own its lock while the work write is pending.
    await page.waitForFunction(async()=>window.releaseReferenceWrite &&
        (await navigator.locks.query()).held.some(lock=>lock.name==="anime-library-source-check"));
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await studio(page).getByText("更新來源與設定").click();
    const toggle=studio(page).locator("[data-hub-autocheck]");
    await toggle.uncheck();
    await expect(studio(page).locator("[data-autocheck-state]")).toContainText("已暫停");
    await toggle.check();
    await expect.poll(()=>page.evaluate(async()=>(await animeStorageVault.get(LibraryStore.KEY))?.data.hub.enabled)).toBe(true);
    await expect(hub(page,"refresh")).toBeVisible();
    expect(await page.evaluate(()=>window.studioProbes)).toEqual([]);
    return toggle;
}

test("re-enabling automatic checks during startup runs one fresh lookup after the write",async({page,context})=>{
    await reenableDuringStartup(page,context);
    await page.evaluate(()=>window.releaseReferenceWrite());
    await expect(hub(page,"save-later")).toBeVisible();
    const mappings=await page.evaluate(()=>window.studioProbes.filter(([url])=>new URL(url).pathname==="/api/edge/mappings"));
    expect(mappings).toHaveLength(1);
});

test("pausing again during startup cancels a pending re-enable",async({page,context})=>{
    const toggle=await reenableDuringStartup(page,context);
    await toggle.uncheck();
    await expect(studio(page).locator("[data-autocheck-state]")).toContainText("已暫停");
    await page.evaluate(async()=>{
        window.releaseReferenceWrite();
        await navigator.locks.request("anime-library-source-check",()=>{});
    });
    await expect(hub(page,"refresh")).toBeHidden();
    expect(await page.evaluate(async()=>(await animeStorageVault.get(LibraryStore.KEY)).data.hub.enabled)).toBe(false);
    expect(await page.evaluate(()=>window.studioProbes)).toEqual([]);
    await expect(hub(page,"save-later")).toHaveCount(0);
});

test("a failed reference write keeps the shelf readable and skips automatic requests",async({page,context})=>{
    await page.setViewportSize({width:320,height:500});
    await context.addInitScript(()=>{
        const request=navigator.locks.request.bind(navigator.locks);
        navigator.locks.request=function(name,...args) {
            if (name==="anime-tracker-v11-storage" && window.CrossMediaTracker && !sessionStorage.getItem("qa-rejected-reference-write")) {
                sessionStorage.setItem("qa-rejected-reference-write","1");
                return Promise.reject(new DOMException("storage unavailable","AbortError"));
            }
            return request(name,...args);
        };
    });
    const seed=shelf();
    const release=await boot(page,context,seed,false);
    await page.waitForFunction(()=>sessionStorage.getItem("qa-rejected-reference-write")==="1");
    await expect(page.locator("#toast-box")).toBeHidden({timeout:1200});
    await expect(page.locator("#anime-reference-warning")).toContainText("原收藏仍可查看");
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await expect(studio(page).locator("[data-feed-list]")).toContainText(title);
    await expect(studio(page).locator("[data-refresh-state]")).toContainText("已暫停查詢新消息");
    expect(await page.evaluate(()=>window.studioProbes)).toEqual([]);
    const [anime,works,,history]=(await stored(page)).map(value=>JSON.parse(value));
    expect(anime[0]).toMatchObject({id:"test-a",watched:2,notes:seed[0][0].notes,rating:8});
    expect(works).toEqual(seed[1]);
    expect(history).toEqual(seed[3]);
    await expect(hub(page,"refresh")).toBeHidden();
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await expect(page.locator("#anime-reference-warning")).toBeHidden();
    await expect(hub(page,"save-later")).toBeVisible();
    expect(JSON.parse((await stored(page))[3])).toEqual(history);
});

test("an existing shelf gets local notices and verified updates before the first library visit",async({page,context})=>{
    const {seed,link}=novelShelf();
    await stubBook(context,seed,link);
    seed[0].push({...seed[0][0],id:"deleted-anime",deletedAt:time,anilistId:1900000404,sourceId:"1900000404"});
    await boot(page,context,seed,false);
    const badge=entry(page).locator(".lib-unread-badge");
    const before=await stored(page);
    await expect(studio(page)).toBeHidden();
    await expect(badge).toBeVisible({timeout:10000});
    await expect.poll(()=>page.evaluate(()=>window.studioProbes.length)).toBeGreaterThanOrEqual(3);
    await expect.poll(()=>page.evaluate(async()=>Boolean((await animeStorageVault.get(LibraryStore.CACHE))?.entries?.some(
        ([,x])=>x.row?.sequels?.length)))).toBe(true);
    await expect.poll(()=>page.evaluate(async id=>Boolean((await animeStorageVault.get("library-books-public-catalog-v1"))?.records?.some(
        row=>row.qid===id && row.rows?.some(edition=>edition.volume===4))),publication.qid)).toBe(true);
    // A first launch may cache public facts, but never create an empty private library.
    expect(await page.evaluate(()=>animeStorageVault.get(LibraryStore.KEY))).toBeUndefined();
    expect(await stored(page)).toEqual(before);
    const calls=await page.evaluate(()=>window.studioProbes);
    expect(calls.map(([url])=>new URL(url).searchParams.get("filter[externalId]")).filter(Boolean)).toEqual(["1900000011"]);
    for (const [url,credentials,policy] of calls) {
        expect([credentials,policy]).toEqual(["omit","no-referrer"]);
        expect(decodeURIComponent(url)).not.toMatch(/不公開|自訂書名|未公開|test-a|test-m|history-m|1900000404/u);
    }
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await expect(studio(page).locator("[data-shelf-count]")).toContainText("動畫 1 · 漫畫 1 · 輕小說 1");
    await expect(studio(page).locator("[data-feed-list]")).toContainText(sequel.title);

    expect(await page.evaluate(()=>window.studioProbes)).toEqual(calls);
    expect(await stored(page)).toEqual(before);
});

for (const [change,hold] of [["delete","/api/edge/mappings"],["pause","/api/edge/anime/1900000990"]]) {
    test("a late "+change+" prevents the next automatic request even without a tab notification",async({page,context})=>{
        await context.addInitScript(path=>{
            Object.defineProperty(window,"BroadcastChannel",{value:undefined,configurable:true});
            window.holdStudioPath=path;
        },hold);
        await boot(page,context,shelf(),false);
        await page.waitForFunction(()=>typeof window.releaseStudioRequest==="function");
        const before=await page.evaluate(()=>window.studioProbes);
        expect(new URL(before.at(-1)[0]).pathname).toBe(hold);
        // Commit like a second writer without sending a storage event to this view.
        await page.evaluate(async ({change,key})=>{
            if (change==="delete") {
                const list=JSON.parse(localStorage.getItem(key));
                list[0].deletedAt=new Date().toISOString();
                list[0].category="_deleted";
                localStorage.setItem(key,JSON.stringify(list));
            } else {
                const other=LibraryStore.create(animeStorageVault,{hub:LibraryCore,reader:LibraryReader,books:LibraryBooks,explore:LibraryExplore});
                await other.load();
                await other.save("hub",{...other.state("hub"),enabled:false});
            }
            window.releaseStudioRequest();
            // Queue behind the real scan to observe completion, without an arbitrary sleep.
            await navigator.locks.request("anime-library-source-check",()=>{});
        },{change,key:keys[0]});
        expect(await page.evaluate(()=>window.studioProbes)).toEqual(before);
        expect(await page.evaluate(()=>animeStorageVault.get(LibraryStore.CACHE))).toBeUndefined();
    });
}

test("first library upgrade projects notices offline, reconnects automatically, and honors pause on later starts",async({page,context})=>{
    const seed=shelf();
    await context.addInitScript(()=>{
        if (!["/Anime/","/Anime/library/"].includes(location.pathname)) return;
        Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>false});
    });
    const release=await boot(page,context,seed,false);
    const before=await stored(page);
    const reconnect=()=>page.evaluate(()=>{
        delete navigator.onLine;
        window.dispatchEvent(new Event("online"));
    });
    await expect(entry(page).locator(".lib-unread-badge")).toBeVisible({timeout:10000});
    expect(await page.evaluate(()=>window.studioProbes)).toEqual([]);
    await reconnect();
    await expect.poll(()=>page.evaluate(()=>window.studioProbes.length)).toBeGreaterThanOrEqual(3);
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await expect(studio(page).locator("[data-feed-list]")).toContainText(sequel.title);
    await studio(page).getByText("更新來源與設定").click();
    await studio(page).locator("[data-hub-autocheck]").uncheck();
    await expect.poll(()=>page.evaluate(async()=>(await animeStorageVault.get(LibraryStore.KEY))?.data.hub.enabled)).toBe(false);
    await expect(studio(page).locator("[data-autocheck-state]")).toContainText("已暫停");
    await expect(hub(page,"refresh")).toBeHidden();
    // Remove only the disposable public cache so the paused check cannot pass due to freshness.
    await page.evaluate(()=>animeStorageVault.update(LibraryStore.CACHE,()=>({entries:[],sources:[],guides:[]})));
    await page.getByRole("button",{name:"回主站",exact:true}).click();
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await expect(entry(page).locator(".lib-unread-badge")).toBeVisible();
    await reconnect();
    await entry(page).click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"feed").click();
    await expect(studio(page).locator("[data-refresh-state]")).toContainText("已暫停");
    expect(await page.evaluate(()=>window.studioProbes)).toEqual([]);
    expect(await stored(page)).toEqual(before);
});

test("a verified novel and its Taiwan edition appear in the anime center, including after offline reopen",async({page,context})=>{
    const {seed,link}=novelShelf();
    const cover="https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1900000011-failure.jpg";
    seed[0][0].coverImage={large:cover};
    await context.route(cover,route=>route.abort());
    await stubBook(context,seed,link);
    const release=await boot(page,context,seed);
    const before=await stored(page);
    for (const offline of [false,true]) {
        if (offline) {
            // A Playwright route handler bypasses Firefox service-worker reloads, even
            // for other requests. Exercise native offline navigation with no interception.
            await context.unroute(cover);
            await context.setOffline(true);
            await page.reload({waitUntil:"domcontentloaded"});
            await appReady(page,release);
            if (!await studio(page).isVisible()) await entry(page).click();
        }
        await tab(page,"works").click();
        await studio(page).locator("[data-library-search]").fill(title);
        await hub(page,"center").click();
        const associated=studio(page).locator("[data-center-group]");
        await expect(studio(page).locator(".lib-focus-row .lib-spine")).toHaveText(title[0]);
        await expect(associated).toContainText("自訂書名不變");
        await expect(associated).toContainText("第 2 卷");
        await expect(associated,offline ? "offline Taiwan catalogue" : "online Taiwan catalogue").toContainText("台版");
        await expect(associated).toContainText("第 4 冊");
        await expect(associated).not.toContainText("未公開");
        const guide=studio(page).locator("[data-guides]");
        await expect(guide).toContainText("第 4 卷接續");
        await expect(hub(page,"find-original")).not.toBeVisible();
        await hub(page,"back-list").click();
        await studio(page).locator("[data-library-search]").fill("自訂書名不變");
        await hub(page,"center").click();
        await expect(associated).toContainText(title);
        await expect(guide).toContainText("第 7 卷接續");
        await expect(guide).not.toContainText("自訂書名不變");
        await expect(studio(page).locator(".lib-feature h3")).toHaveText("自訂書名不變");
        if (offline) {
            await expect(studio(page).locator("[data-lib-offline]")).toBeVisible();
            await expect(page.locator("#v11-offline")).toBeHidden();
            await expect(guide).toContainText("上次紀錄");
            const link=guide.getByRole("link",{name:/來源授權/});
            await link.scrollIntoViewIfNeeded();
            await link.click({trial:true});
            await expect(link).toHaveAttribute("href","https://mangabaka.org/about/data-license");
            await page.getByRole("button",{name:"回主站",exact:true}).click();
            await expect(page.locator("#v11-offline")).toBeVisible();
        }
        expect(await stored(page)).toEqual(before);
    }
});

test("a withdrawn original stays withdrawn when an older tab finishes later, even offline",async({page,context})=>{
    const {seed,link}=novelShelf();
    const qid=publication.qid, sourceId=String(link.node.id);
    const lookup=async (p,older)=>p.addInitScript(({qid,sourceId,older})=>{
        if (!["/Anime/","/Anime/library/"].includes(location.pathname)) return;
        const native=window.fetch.bind(window);
        window.fetch=async (uri,opts)=>{
            const url=new URL(uri instanceof Request ? uri.url : uri,location.href);
            if (url.hostname!=="www.wikidata.org" || url.searchParams.get("props")!=="sitelinks|claims" ||
                url.searchParams.get("ids")!==qid) return native(uri,opts);
            if (!navigator.onLine) throw Error("offline");
            const claim=value=>({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value}}});
            const claims={P31:[claim({id:"Q104213567"})],P495:[claim({id:"Q17"})],P407:[claim({id:"Q5287"})]};
            if (older) {
                claims.P8731=[claim(sourceId)];
                await new Promise(resolve=>{window.finishOldLookup=resolve;});
            }
            return Response.json({entities:{[qid]:{id:qid,type:"item",claims,sitelinks:{}}}});
        };
    },{qid,sourceId,older});
    const read=p=>p.evaluate(async id=>(await animeStorageVault.get(LibraryStore.CACHE))?.sources?.find(row=>row[0]===id)?.[1],qid);
    await lookup(page,true);
    const release=await boot(page,context,seed);
    const before=await stored(page);
    await page.waitForFunction(()=>typeof window.finishOldLookup==="function");
    const newer=await context.newPage();
    await lookup(newer,false);
    await newer.goto("/Anime/");
    await appReady(newer,release);
    if (!await studio(newer).isVisible()) await entry(newer).click();
    await expect.poll(async()=>(await read(newer))?.row).toBeNull();
    const withdrawal=await read(newer);
    await page.evaluate(()=>window.finishOldLookup());
    await expect(studio(page).locator("[data-refresh-state]")).toContainText("已核對");
    expect(await read(page)).toEqual(withdrawal);
    await context.setOffline(true);
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    if (!await studio(page).isVisible()) await entry(page).click();
    await tab(page,"works").click();
    await studio(page).locator("[data-library-search]").fill(title);
    await hub(page,"center").click();
    const associated=studio(page).locator("[data-center-group]");
    await expect(studio(page).locator(".lib-feature h3")).toHaveText(title);
    await expect(associated).toHaveCount(1);
    await expect(associated).toBeEmpty();
    expect(await read(page)).toEqual(withdrawal);
    expect(await stored(page)).toEqual(before);
});

test("a late guide cannot revive a removed novel or discard a draft in another tab",async({page,context})=>{
    const {seed,link}=novelShelf();
    await stubBook(context,seed,link);
    const release=await boot(page,context,seed);
    await page.waitForFunction(async id=>(await animeStorageVault.get(LibraryStore.CACHE))?.sources?.some(
        ([qid,entry])=>qid===id && entry.row?.scope==="whole"),publication.qid);
    await page.evaluate(()=>{
        const source=window.fetch;
        window.fetch=async(uri,options)=>{
            const url=new URL(uri instanceof Request ? uri.url : uri,location.href);
            if (url.hostname!=="api.mangabaka.org") return source(uri,options);
            const reply=await source(uri,options);
            await new Promise(resolve=>{window.finishOldGuide=resolve;});
            window.guideDelivered=true;
            return reply;
        };
    });
    await tab(page,"works").click();
    await studio(page).locator("[data-library-search]").fill("自訂書名不變");
    await hub(page,"center").click();
    await page.waitForFunction(()=>typeof window.finishOldGuide==="function");
    const guide=studio(page).locator("[data-guides]");
    await expect(guide).toContainText("正在核對");
    const form=studio(page).locator('[data-form="guide"]');
    await form.locator("..").locator("summary").click();
    await form.locator('[name="edition"]').fill("待比較的版本");
    await form.locator('[name="notes"]').fill("正在編輯，先保留");
    const other=await context.newPage();
    await other.goto("/Anime/");
    await appReady(other,release);
    await other.evaluate(async({id,key})=>window.runAnimeStorageWrite(()=>{
        const works=JSON.parse(localStorage.getItem(key));
        const novel=works.flatMap(x=>x.mediaEntries).find(x=>x.sourceId===id);
        novel.deletedAt=new Date().toISOString();
        localStorage.setItem(key,JSON.stringify(works));
    }),{id:publication.qid,key:V.WORKS_KEY});
    const afterRemoval=await stored(other);
    await expect(guide).toContainText("收藏已變動");
    await page.evaluate(()=>window.finishOldGuide());
    await page.waitForFunction(()=>window.guideDelivered);
    await expect(guide).not.toContainText("接續");
    await expect(studio(page).locator("[data-center-group]")).toBeEmpty();
    await expect(form.locator('[name="notes"]')).toHaveValue("正在編輯，先保留");
    await expect(form.locator('[name="edition"]')).toHaveValue("待比較的版本");
    await expect(form.getByRole("button",{name:"儲存個人紀錄"})).toBeDisabled();
    await hub(page,"back-list").click();
    await expect(hub(page,"center")).toHaveCount(0);
    expect(await stored(page)).toEqual(afterRemoval);
});

function longLibrarySeed() {
    const rows=Array.from({length:17},(_,i)=>{
        const name="長清單 "+String(i+1).padStart(2,"0");
        return V.migrateAnime({id:"list-"+i,title:name,category:"watching",status:"RELEASING",format:"TV",
            currentEpisode:2,watched:2,releasedEpisodes:6,totalEpisodes:12,createdAt:time,updatedAt:time},time);
    });
    return [rows,V.migrateWorks(rows,[],time),[],[]];
}

test("a publication change on a different row does not interrupt a press in the feed",async({page,context})=>{
    await page.setViewportSize({width:390,height:844});
    const release=await boot(page,context,longLibrarySeed());
    const other=await context.newPage();
    await other.goto("/Anime/");
    await appReady(other,release);
    await page.bringToFront();
    await hub(page,"filter","all").click();
    await hub(page,"more-feed").click();
    const rows=studio(page).locator("[data-notice]");
    await expect(rows).toHaveCount(17);
    const first=rows.first(), chosen=rows.nth(12);
    const changed=await first.locator("h4").innerText();
    const title=await chosen.locator("h4").innerText();
    const before=await stored(page);
    const next=JSON.parse(before[0]);
    const entry=next.find(a=>a.title===changed);
    expect(entry.releasedEpisodes).toBe(6);
    entry.releasedEpisodes=9;
    const button=chosen.locator('[data-hub="notice"]');
    const point=await button.evaluate(el=>{
        el.scrollIntoView({block:"center",behavior:"instant"});
        const r=el.getBoundingClientRect();
        return [r.left+r.width/2,r.top+r.height/2];
    });
    await page.mouse.move(...point);
    await page.mouse.down();
    try {
        await other.evaluate(([key,value])=>localStorage.setItem(key,value),[keys[0],JSON.stringify(next)]);
        await expect(rows.filter({hasText:changed})).toContainText("已播 9 集");
        await expect(chosen.locator("h4")).toHaveText(title);
        expect(await button.evaluate((el,xy)=>el.contains(document.elementFromPoint(...xy)),point)).toBe(true);
    } finally { await page.mouse.up(); }
    await expect(studio(page).locator(".lib-focus-row h3")).toHaveText(title);
    await page.goBack();
    await expect(rows).toHaveCount(17);
    await expect(rows.filter({hasText:changed})).toContainText("已播 9 集");
    expect(await stored(page)).toEqual([JSON.stringify(next),...before.slice(1)]);
});

test("Back and the visible return control keep an expanded update or collection within reach",async({page,context,hasTouch})=>{
    await page.setViewportSize({width:390,height:844});
    await boot(page,context,longLibrarySeed());
    const before=await stored(page);
    const reachable=el=>{
        const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        // The returning view may redraw between lookup and this sample. A
        // detached row isn't a hit; poll for its mounted replacement.
        return el.isConnected && r.top>=0 && r.bottom<=innerHeight && el.contains(el.getRootNode().elementFromPoint(x,y));
    };
    // Locator clicks can scroll a sticky element back towards its static position.
    // Hit the center actually visible to the user, before any automatic scrolling.
    const tapVisible = async target=>{
        await expect.poll(()=>target.evaluate(reachable)).toBe(true);
        const coords=await target.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return [r.x+r.width/2,r.y+r.height/2];
        });
        if (hasTouch) await page.touchscreen.tap(...coords);
        else await page.mouse.click(...coords);
    };
    for (const area of ["feed","works"]) {
        const feed=area==="feed";
        if(feed) await hub(page,"filter","all").click();
        else await tab(page,"works").click();
        const cards=studio(page).locator(feed?"[data-notice]":"[data-library-cards] article");
        const chosen=cards.nth(12);
        const open=chosen.locator(feed?'button[data-hub="notice"]':'button[data-hub="center"]');
        await expect(cards).toHaveCount(10);
        await hub(page,feed?"more-feed":"more-items").click();
        await expect(cards).toHaveCount(17);
        const name=await chosen.locator("h4").innerText();
        // Closing the journal must leave the existing controls in place. A
        // visually identical replacement can swallow the next pointer-up.
        const original = await open.elementHandle();
        // A nested overlay and browser Back must not restore just the first ten rows.
        await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
        await tapVisible(studio(page).locator("[data-open-updates]"));
        const journal=page.getByRole("dialog",{name:"更新紀錄"});
        await expect(journal).toBeVisible();
        if(feed) await tapVisible(journal.locator(".close"));
        else await page.goBack();
        await expect.poll(()=>page.evaluate(()=>!history.state?.animeReleaseNotes)).toBe(true);
        await expect(journal).toHaveCount(0);
        expect(await cards.count()).toBe(17);
        await expect(chosen.locator("h4")).toHaveText(name);
        await open.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await expect.poll(()=>open.evaluate(reachable)).toBe(true);
        const y=await page.evaluate(()=>scrollY);
        expect(await original.evaluate(el=>el.isConnected)).toBe(true);
        await original.dispose();
        for(const back of ["browser","page"]){
            if(feed && back==="browser"){
                // A no-change background check finishes 180ms after scheduling.
                // Hold a real press through it and require exactly that card.
                await open.evaluate(el=>el.addEventListener("pointerdown",
                    ()=>window.LibraryStudio.publicationChanged(),{once:true}));
                await open.click({delay:250});
            } else await open.click();
            await expect(studio(page).locator(".lib-focus-row h3")).toHaveText(name);
            if (back==="browser") await page.goBack();
            else await studio(page).getByRole("button",{name:feed?"‹ 回新動態":"‹ 回作品清單",exact:true}).click();
            await expect(cards).toHaveCount(17,{timeout:3500});
            await expect(chosen.locator("h4")).toHaveText(name);
            if(feed) await expect(hub(page,"filter","all")).toHaveAttribute("aria-pressed","true");
            // Never use a locator action before measuring. Playwright would scroll the target into view.
            await expect.poll(()=>open.evaluate(reachable)).toBe(true);
            await expect.poll(()=>page.evaluate(prev=>Math.abs(scrollY-prev),y)).toBeLessThan(8);
            await expect(open).toBeFocused();
        }
        const home=studio(page).getByRole("button",{name:"書房首頁",exact:true});
        await tapVisible(home);
        await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
        await page.goBack();
        await expect(cards).toHaveCount(17);
        await expect.poll(()=>open.evaluate(reachable)).toBe(true);
        await expect.poll(()=>page.evaluate(prev=>Math.abs(scrollY-prev),y)).toBeLessThan(8);

        // A Home Screen installation may not expose the browser Back button.
        await tapVisible(home);
        await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
        await tab(page,"reader").click();
        await home.click();
        // The picker and the collection share the works tab, but only the
        // collection owns its position. A detour must not discard either list.
        await tapVisible(studio(page).getByRole("button",{name:/幫我挑動畫/}));
        await expect(hub(page,"budget","30")).toBeVisible();
        await tapVisible(home);
        await tapVisible(tab(page,area));
        await expect(cards).toHaveCount(17);
        await expect.poll(()=>page.evaluate(prev=>Math.abs(scrollY-prev),y)).toBeLessThan(8);
        expect(await open.evaluate(reachable)).toBe(true);
        await tapVisible(hub(page,"list-top"));
        await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
        await expect(tab(page,area)).toBeFocused();
        await expect(studio(page).locator(".lib-shelf-backup")).toBeVisible();
        await home.click();
        await tab(page,area).click();
        await expect(cards).toHaveCount(10);
    }
    expect(await stored(page)).toEqual(before);
});

test("cancelling a restore keeps private drafts while confirmed restore and undo invalidate them across tabs",async ({page,context})=>{
    const release=await boot(page,context);
    const other=await context.newPage();
    await other.goto("/Anime/",{waitUntil:"domcontentloaded"});
    await appReady(other,release);
    if (!await studio(other).isVisible()) await entry(other).click();
    const title=p=>studio(p).locator('[data-books-form="copies"] [name="title"]');
    const showForm=async p=>{
        await tab(p,"books").click();
        await studio(p).locator('[data-books-page="collection"]').click();
        if (!await title(p).isVisible()) await p.getByText("新增實體書或電子書",{exact:true}).click();
    };
    for(const p of [page,other]){
        await showForm(p);
        await title(p).fill("暫存的私人草稿");
        await hub(p,"tab","backup").click();
    }
    const [download]=await Promise.all([page.waitForEvent("download"),hub(page,"download").click()]);
    const saved=require("node:fs").readFileSync(await download.path(),"utf8");
    expect(saved).not.toContain("暫存的私人草稿");
    const load=()=>studio(page).locator("[data-library-file]").setInputFiles({
        name:"library.json",mimeType:"application/json",buffer:Buffer.from(saved)
    });
    await load();
    page.once("dialog",d=>d.dismiss());
    await hub(page,"restore").click();
    await showForm(page);
    await expect(title(page)).toHaveValue("暫存的私人草稿");
    await hub(page,"tab","backup").click();
    await load();
    page.on("dialog",d=>d.accept());
    await hub(page,"restore").click();
    await expect(hub(page,"undo")).toBeVisible();
    await expect(studio(other).locator("[data-library-status]")).toContainText("另一分頁");
    for(const p of [page,other]){
        await showForm(p);
        await expect(title(p)).toHaveValue("");
    }
    await title(page).fill("復原前的草稿");
    await hub(page,"tab","backup").click();
    await hub(page,"undo").click();
    await expect(page.locator("#toast-msg")).toHaveText("書房已還原。");
    await showForm(page);
    await expect(title(page)).toHaveValue("");
});
