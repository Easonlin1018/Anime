"use strict";

const {test,expect}=require("@playwright/test");
const {appReady}=require("./series-category-audit.cjs");
const V=require(require("../release-path.cjs")("v11-core.js"));
const release="series-storage-integration-48";
const at="2026-12-01T00:00:00Z";
const keySet=[V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY];
const stored=page=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),keySet);
const library="/Anime/library/";
const main="/Anime/";

async function inRoom(page){
    await expect(page).toHaveURL(/\/Anime\/library\/$/u);
    await expect(page).toHaveTitle("我的書房｜Anime Tracker");
    await expect(page.locator("body")).toHaveClass(/library-mode/u);
    await expect(page.locator(".v11-nav")).toBeHidden();
    await expect(page.getByRole("heading",{level:1,name:"我的書房"})).toBeVisible();
    await expect(page.locator("#library-studio [data-panel]")).toBeVisible();
    await expect(page.locator("#library-studio [data-tab]")).toHaveCount(5);
    const info=await page.evaluate(async()=>({
        base:new URL(document.baseURI).pathname,scope:new URL((await navigator.serviceWorker.ready).scope).pathname,
        manifest:new URL(document.querySelector('link[rel=manifest]').href).pathname,
        verified:(await window.AnimeLiveCategoryAudit.version()).verified
    }));
    expect(info).toEqual({base:main,scope:main,manifest:"/Anime/manifest.webmanifest",verified:true});
}

test.beforeEach(async({context})=>{
    await context.route(u=>u.hostname!=="127.0.0.1",route=>route.abort());
});

test("The first visible room tab is actionable even when local data takes time to load",async({page})=>{
    await page.addInitScript(()=>{
        const gate=new Promise(resolve=>{ window.finishReadingShelf=resolve; });
        Object.defineProperty(window,"LibraryBooks",{
            configurable:true,
            set(books) {
                Object.defineProperty(window,"LibraryBooks",{value:{...books,
                    async readTrustedPublicCatalog(...args) {
                        await gate;
                        return books.readTrustedPublicCatalog(...args);
                    }
                }});
            }
        });
    });
    await page.goto(library,{waitUntil:"commit"});
    const loading=page.locator("[data-library-loading]");
    const works=page.locator('#library-studio [data-tab="works"]');
    await expect(loading).toBeVisible();
    await expect(works).toBeHidden();
    await expect(page.locator(".lib-shelf-backup")).toBeHidden();
    await expect(page.locator("[data-library-body]")).toHaveAttribute("aria-busy","true");
    await page.evaluate(()=>window.finishReadingShelf());
    await expect(works).toBeVisible();
    expect(await works.isEnabled()).toBe(true);
    await works.click();
    await expect(page.locator('#library-studio [data-panel="works"]')).toBeVisible();
    await expect(loading).toBeHidden();
    await expect(page.locator("[data-library-body]")).toHaveAttribute("aria-busy","false");
});

test("New bookmark opens the standalone library, shares one app root and reopens offline",async({page,context})=>{
    const failures=[];
    page.on("pageerror",error=>failures.push(error.message));
    await page.goto(library,{waitUntil:"commit"});
    await inRoom(page);
    await page.getByRole("button",{name:"回主站"}).click();
    await expect(page.locator(".v11-nav")).toBeVisible();
    await expect(page).toHaveURL(/\/Anime\/$/u);
    await page.goBack();
    await inRoom(page);
    await page.getByRole("button",{name:"資料管理",exact:true}).click();
    await expect(page.locator('[data-v11-page="data"]')).toHaveAttribute("aria-current","page");
    await page.getByRole("button",{name:"前往雲端同步",exact:true}).click();
    await expect(page).toHaveURL(/\/Anime\/#v11-sync-controls$/u);
    // Interception bypasses native worker navigation on Firefox. Drop it only once offline.
    await context.setOffline(true);
    await context.unrouteAll({behavior:"wait"});
    await page.goto(library);
    await inRoom(page);
    await page.reload();
    await inRoom(page);
    await page.locator('[data-tab="books"]').click();
    await expect(page.locator('[data-panel="books"]')).toBeVisible();
    await page.getByRole("button",{name:"回主站"}).click();
    await expect(page.locator(".v11-nav")).toBeVisible();
    expect(failures).toEqual([]);
});

test("Library address keeps private titles, searches and notes out of history URLs and preserves the source collection",async({page})=>{
    await page.addInitScript(({k,anime})=>{
        if(!localStorage.getItem(k)) localStorage.setItem(k,JSON.stringify([anime]));
    },{k:V.STORAGE_KEY,anime:V.migrateAnime({id:"route-private",title:"星空資料室",category:"watching",
        currentEpisode:4,watched:4,totalEpisodes:12,notes:"私人備註",rating:9,createdAt:at,updatedAt:at},at)});
    await page.goto(main);
    await appReady(page,release);
    await page.waitForFunction(()=>window.LibraryStudio?.ready);
    await page.evaluate(()=>window.CrossMediaTracker?.initialReferencesReady);
    const before=await stored(page);
    await page.locator('button[data-v11-page="library"]').click();
    await inRoom(page);
    await page.locator('[data-tab="works"]').click();
    await expect(page.locator('[data-panel="works"]')).toContainText("星空資料室");
    await expect(page).toHaveURL(/\/Anime\/library\/$/u);
    await page.goBack();
    await expect(page.locator('[data-panel="home"]')).toBeVisible();
    await page.goBack();
    await expect(page.locator(".v11-nav")).toBeVisible();
    await page.goForward();
    await inRoom(page);
    expect(await stored(page)).toEqual(before);
    await page.reload();
    await inRoom(page);
    expect(await stored(page)).toEqual(before);
});
test("Opening the online bookmark from another document reuses the active main worker and its root files",async({page,context})=>{
    // Exercise real navigation interception, including Firefox. The isolated preview
    // itself denies external network destinations via Content-Security-Policy.
    await context.unrouteAll({behavior:"wait"});
    await page.goto(main,{waitUntil:"domcontentloaded"});
    await appReady(page,release);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller && window.LibraryStudio?.ready);
    await page.goto("about:blank");
    const nested=[], blocks=[];
    page.on("request",r=>{ if (r.url().includes("/Anime/library/releases/")) nested.push(r.url()); });
    page.on("console",msg=>{ if (/base-uri/.test(msg.text())) blocks.push(msg.text().slice(0,140)); });
    const response=await page.goto(library,{waitUntil:"domcontentloaded"});
    expect(response.status()).toBe(200);
    expect(nested).toEqual([]);
    expect(blocks).toEqual([]);
    await inRoom(page);
    await page.getByRole("button",{name:"回主站",exact:true}).click();
    await expect(page).toHaveURL(/\/Anime\/$/u);
});

test("Short screens can record spending from its own tab, keep a draft, and reach bookmarks and backup immediately",async({page})=>{
    await page.setViewportSize({width:320,height:500});
    await page.goto(library,{waitUntil:"commit"});
    await inRoom(page);
    await page.evaluate(()=>{ document.documentElement.style.fontSize="125%"; });
    await page.locator('[data-tab="books"]').click();
    const spending=page.locator('[data-books-page="spending"]');
    const form=page.locator('[data-books-form="copies"]');
    const add=page.getByRole("button",{name:"記一筆支出"});
    await spending.click();
    await expect(page.locator('[data-panel="books"]')).toContainText("實付金額");
    await add.click();
    await expect(form).toBeVisible();
    await form.locator('[name="title"]').fill("冬天的散步");
    await form.locator('[name="volume"]').fill("2");
    await form.locator('[name="cost"]').fill("280.25");
    await spending.click();
    await add.click();
    await expect(form.locator('[name="cost"]')).toHaveValue("280.25");
    await expect(form.locator('[name="title"]')).toHaveValue("冬天的散步");
    await form.locator('[name="purchasedOn"]').fill("2026-02-14");
    await form.locator('[type="submit"]').click();
    await expect(page.locator(".lib-receipt")).toContainText("280.25");
    await expect(page.locator("#toast-box")).toBeHidden();
    await page.getByRole("button",{name:"查看支出"}).click();
    await expect(page.locator("[data-books-month]")).toHaveValue("2026-02");
    await expect(page.locator(".lib-metrics strong").first()).toContainText("280.25");
    await expect(page.locator(".lib-metrics strong").last()).toHaveText("1");
    await page.locator('[data-books-page="bookmark"]').click();
    await page.getByText("新增頁碼或章節書籤",{exact:true}).click({timeout:2500});
    const bookmark=page.locator('[data-books-form="bookmarks"]');
    await bookmark.locator('[name="title"]').fill("冬天的散步");
    await bookmark.locator('[name="volume"]').fill("2");
    await bookmark.locator('[name="location"]').fill("35");
    await bookmark.locator('[type="submit"]').click();
    await expect(page.locator(".lib-receipt")).toContainText("已儲存書籤");
    await page.getByRole("button",{name:"備份",exact:true}).click({timeout:2500});
    await expect(page.locator('[data-panel="backup"]')).toContainText("換裝置");
    await expect(page.locator("#toast-box")).toBeHidden();
    await expect(page.locator(".lib-receipt")).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

const room = page=>page.locator("#library-studio");
const home = page=>room(page).locator('[data-panel="home"]');
const launch = page=>home(page).locator(".lib-launch");
const dest = (page,key)=>room(page).locator('[data-tab="'+key+'"]');
const homeLink = page=>room(page).getByRole("button",{name:"書房首頁",exact:true});
const hubButton = (page,action,key)=>room(page).locator('[data-hub="'+action+'"]'+(key?'[data-hub-key="'+key+'"]':''));
const reachable = el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0 && r.bottom<=innerHeight && r.height>=44 && r.left>=0 && r.right<=innerWidth &&
        el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
};
async function enter(page,{count=0,done=false,unknown=false,book=false,fromMain=false}={}) {
    const anime=Array.from({length:count},(_,i)=>V.migrateAnime({
        id:"room-"+i,title:"書房測試 "+String(i+1).padStart(2,"0"),category:done?"completed":"watching",
        status:done?"FINISHED":"RELEASING",format:"TV",currentEpisode:done?12:2,watched:done?12:2,
        totalEpisodes:12,releasedEpisodes:done?12:6,notes:"測試筆記",rating:8,
        ...(!unknown?{durationMinutes:i===12?24:46}:{}),createdAt:at,updatedAt:at
    },at));
    const works=V.migrateWorks(anime,book?[{workId:"room-work",title:"書房漫畫",createdAt:at,updatedAt:at,
        mediaEntries:[{id:"room-manga",mediaType:"manga",title:"書房漫畫",currentChapter:11,createdAt:at,updatedAt:at}]}]:[],at);
    if (count || book) await page.addInitScript(({keys,seed})=>{
        for (let i=0;i<keys.length;i++) {
            if (localStorage.getItem(keys[i])===null) localStorage.setItem(keys[i],JSON.stringify(seed[i]));
        }
    },{keys:keySet,seed:[anime,works,[],[]]});
    await page.goto(fromMain?main:library);
    if (fromMain) {
        await appReady(page,release);
        await page.locator('button[data-v11-page="library"]').click();
    }
    await inRoom(page);
    // The isolated harness prepends its own verification report above the product.
    // Measure the production layout after proving the release and shell in inRoom().
    await page.locator("#integration-preview-banner").evaluate(node=>node.hidden=true);
    await expect(home(page)).toBeVisible();
}
for (const [done,fromMain] of [[false,false],[true,false],[true,true]]) test("Home opens a usable search for "+
    (done?"a finished collection":"a first visit")+(fromMain?" from the main site":" via the library address"),async({page,hasTouch})=>{
    await page.setViewportSize({width:320,height:568});
    await enter(page,{done,count:done?1:0,fromMain});
    await expect(launch(page)).toContainText(done?"找下一部動畫":"找第一部動畫");
    const before=await stored(page);
    if (hasTouch) await launch(page).tap(); else await launch(page).click();
    const input=page.locator("#search-input");
    await expect(input).toBeVisible();
    await expect(input).toBeFocused({timeout:2500});
    await expect(input).toBeInViewport();
    await page.goBack();
    await expect(home(page)).toBeVisible();
    await dest(page,"works").click();
    await hubButton(page,"subpage","discover").click();
    await expect(hubButton(page,"budget")).toHaveCount(0);
    await expect(hubButton(page,"add-anime")).toBeVisible();
    expect(await stored(page)).toEqual(before);
});

for (const [width,height,count] of [[320,568,0],[320,568,17],[390,844,17],[1365,900,17]]) {
    test(`Library directory reveals all five journeys without scrolling at ${width} with ${count} works`,async({page},info)=>{
        await page.setViewportSize({width,height});
        await enter(page,{count});
        const menu=home(page).getByRole("navigation",{name:"書房功能"});
        const before=await stored(page);
        await expect(menu.getByRole("button")).toHaveCount(5);
        await expect(home(page).locator("[data-notice], [data-hub=filter]")).toHaveCount(0);
        await expect(launch(page)).toContainText(count?"幫我挑動畫":"找第一部動畫");
        expect(await launch(page).evaluate(reachable)).toBe(true);
        const journeys={feed:"續作",works:"原作接續",books:"查缺冊、記支出",explore:"網漫",reader:"年度回顧"};
        for (const [key,label] of Object.entries(journeys)) {
            const target=dest(page,key);
            await expect(target).toContainText(label);
            expect(await target.evaluate(reachable),key+" reachable on the first screen").toBe(true);
        }
        const overflow=await page.evaluate(()=>[scrollY,document.documentElement.scrollWidth-innerWidth,
            document.documentElement.scrollHeight-innerHeight]);
        expect(overflow).toEqual([0,0,0]);
        const badge=menu.locator(".lib-unread-badge");
        if (count) {
            await expect(badge).toHaveText(String(count));
            await expect(dest(page,"feed")).toHaveAccessibleName(/17 則未讀動態/u);
        } else await expect(badge).toBeHidden();
        if (info.project.name==="webkit-mobile") await info.attach("Library directory "+width+"-"+count,
            {body:await page.screenshot({scale:"css"}),contentType:"image/png"});
        const key=count?"reader":"books";
        await dest(page,key).click();
        await expect(room(page).locator('[data-panel="'+key+'"]')).toBeVisible();
        await homeLink(page).click();
        await expect(home(page)).toBeVisible();
        expect(await stored(page)).toEqual(before);
    });
}

test("The time picker and original guide are reachable without walking the 17-notice feed",async({page,hasTouch})=>{
    await page.setViewportSize({width:390,height:844});
    await enter(page,{count:17,fromMain:true});
    const before=await stored(page);
    const press=async target=>{
        expect(await target.evaluate(reachable)).toBe(true);
        if(hasTouch) await target.tap(); else await target.click();
    };
    await press(launch(page));
    await press(hubButton(page,"budget","30"));
    await press(hubButton(page,"roll"));
    await expect(room(page).locator(".lib-feature")).toContainText("書房測試 13");
    await page.goBack();
    await expect(home(page)).toBeVisible();
    await press(dest(page,"works"));
    await room(page).locator("[data-library-search]").fill("測試 13");
    await hubButton(page,"center").click();
    await expect(room(page).getByRole("heading",{name:"原作接續指南"})).toBeVisible();
    await hubButton(page,"back-list").click();
    await expect(room(page).locator("[data-library-search]")).toHaveValue("測試 13");
    await homeLink(page).click();
    await dest(page,"feed").click();
    await expect(room(page).locator("[data-notice]")).toHaveCount(10);
    await room(page).locator('[data-hub="read"]').first().click();
    await expect(room(page).locator("[data-hub=filter][data-hub-key=new]")).toHaveText("未讀");
    await expect(dest(page,"feed").locator(".lib-unread-badge")).toHaveText("16");
    await homeLink(page).click();
    await expect(home(page).locator(".lib-unread-badge")).toHaveText("16");
    await dest(page,"feed").click();
    await room(page).getByRole("button",{name:"回主站"}).click();
    await page.locator('button[data-v11-page="library"]').click();
    await expect(home(page)).toBeVisible();
    await page.goBack();
    await expect(page.locator(".v11-nav")).toBeVisible();
    await page.goBack();
    await expect(room(page).locator("[data-feed-list]")).toBeVisible();
    expect(await stored(page)).toEqual(before);
});

test("An unknown duration can still be picked without guessing that it fits half an hour",async({page})=>{
    await enter(page,{count:1,unknown:true});
    await launch(page).click();
    await hubButton(page,"budget","30").click();
    await expect(hubButton(page,"roll")).toHaveCount(0);
    await expect(room(page).locator(".lib-feature")).toContainText("不限時間");
    await hubButton(page,"budget","0").click();
    await hubButton(page,"roll").click();
    await expect(room(page).locator(".lib-feature")).toContainText("書房測試 01");
});

test("Book-only visits open publication, preserve drafts, and show missing volumes immediately on a short screen",async({page})=>{
    await page.setViewportSize({width:320,height:568});
    await enter(page,{book:true});
    const before=await stored(page);
    await expect(launch(page)).toContainText("查新書");
    await dest(page,"books").click();
    const book=room(page).locator('[data-panel="books"]');
    const open=key=>book.locator('[data-books-page="'+key+'"]').click();
    await open("bookmark");
    await book.getByText("新增頁碼或章節書籤",{exact:true}).click();
    const note=book.locator('[data-books-form="bookmarks"] [name="note"]');
    await note.fill("還沒寫完");
    await homeLink(page).click();
    await launch(page).click();
    await expect(book.locator("[data-books-page=publication]")).toHaveAttribute("aria-pressed","true");
    await expect(book.locator("[data-books-item] option:checked")).toHaveText("書房漫畫");
    await open("bookmark");
    await expect(note).toHaveValue("還沒寫完");
    await open("collection");
    await book.getByText("新增實體書或電子書",{exact:true}).click();
    const copy=book.locator("[data-books-form=copies]");
    await copy.locator('[name="volume"]').fill("1");
    await copy.locator('[type="submit"]').click();
    const result=book.locator(".lib-receipt");
    await expect(result).toContainText("已儲存藏書");
    await book.getByText("設定缺冊目標",{exact:true}).click();
    const range=book.locator("[data-books-form=ranges]");
    const save=async n=>{
        await range.locator('[name="through"]').fill(n);
        await range.locator('[type="submit"]').click();
    };
    await save("3");
    await expect(result).toContainText("缺 2、3 冊");
    await expect(result).toBeInViewport({ratio:0.99});
    await book.locator("[data-books-edit=ranges]").click();
    await save("9999");
    await expect(result).toContainText("共缺 9998 冊");
    await expect(result).toBeInViewport({ratio:0.99});
    const full=book.getByText(/缺 2、3、4、5、6、7、8、9、10、11/u);
    await expect(full).toBeHidden();
    await book.locator("summary").filter({hasText:"展開冊號"}).click();
    await expect(full).toContainText("9998、9999 冊");
    await book.locator("[data-books-edit=ranges]").click();
    await save("1");
    await expect(result).toContainText("已集齊目標冊數");
    expect(await stored(page)).toEqual(before);
});

test("Large type keeps all library journeys and the return path at 320px without horizontal scrolling",async({page})=>{
    await page.setViewportSize({width:320,height:568});
    await enter(page,{count:17});
    await page.evaluate(()=>{document.documentElement.style.fontSize="200%";});
    for (const key of ["feed","works","books","explore","reader"]) {
        await expect(home(page)).toBeVisible();
        const target=dest(page,key);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
        expect(await target.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        await target.click();
        await expect(room(page).locator('[data-panel="'+key+'"]')).toBeVisible();
        await homeLink(page).click();
    }
    await expect(home(page)).toBeVisible();
});
