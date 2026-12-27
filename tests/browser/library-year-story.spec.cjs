"use strict";

const {test,expect}=require("@playwright/test");
const {readFile}=require("node:fs/promises");
const {appReady}=require("./series-category-audit.cjs");
const V=require(require("../release-path.cjs")("v11-core.js"));

const created="2024-03-01T01:00:00Z";
const localTitles=["金色紙飛機","海邊的風鈴","夏日列車"];
const anime=localTitles.map((title,i)=>V.migrateAnime({id:"a"+i,title,format:"TV",currentEpisode:6,watched:6,
    category:"watching",totalEpisodes:12,notes:"本機私人筆記",createdAt:created,updatedAt:created},created));
const works=V.migrateWorks(anime,[{workId:"w",title:"旅途日記",createdAt:created,updatedAt:created,
    mediaEntries:[{id:"m",mediaType:"manga",title:"旅途日記",createdAt:created,updatedAt:created,currentChapter:9}]}],created);
const watch=[
    {id:"last",animeId:"a1",delta:10,at:"2024-12-31T15:59:59.000Z"},
    {id:"first",animeId:"a0",delta:2,at:"2024-12-31T16:00:00.000Z",title:"先前的片名"},
    {id:"a",animeId:"a2",delta:1,at:"2025-01-02T12:00:00Z"},
    {id:"b",animeId:"a1",delta:5,at:"2025-01-03T11:00:00Z",review:true},
    {id:"c",animeId:"a0",delta:2,at:"2025-02-02T11:00:00Z"}
];
const read=[{id:"first",mediaId:"m",workId:"w",deltaChapters:3,deltaVolumes:1,timestamp:"2025-01-02T12:00:00Z"}];
const seed={[V.STORAGE_KEY]:anime,[V.WORKS_KEY]:works,[V.HISTORY_KEY]:watch,[V.MANGA_HISTORY_KEY]:read};
const keys=Object.keys(seed);
const snapshot=page=>page.evaluate(ks=>ks.map(k=>localStorage.getItem(k)),keys);
const player=page=>page.locator("dialog.at-year-player[open]");
const hit=el=>{
    const r=el.getBoundingClientRect();
    return r.width>=44 && r.height>=44 && r.top>=0 && r.bottom<=innerHeight+1 &&
        r.left>=0 && r.right<=innerWidth+1 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
};
async function tap(locator) {
    await expect(locator).toBeVisible();
    await expect.poll(()=>locator.evaluate(hit)).toBe(true);
    if (await locator.evaluate(()=>navigator.maxTouchPoints>0)) await locator.tap();
    else await locator.click();
}
async function room(page,mode="full",width=320) {
    await page.setViewportSize(width===320?{width,height:568}:{width,height:844});
    await page.emulateMedia({reducedMotion:mode==="auto"?"no-preference":"reduce"});
    await page.context().route(url=>url.hostname!=="127.0.0.1",route=>route.abort());
    await page.addInitScript(records=>{
        for(const [k,v] of Object.entries(records)) if(localStorage.getItem(k)===null)localStorage.setItem(k,JSON.stringify(v));
        window.shared=[];
        Object.defineProperty(navigator,"canShare",{value:data=>data.files?.length===1});
        Object.defineProperty(navigator,"share",{value:async data=>{
            const [file]=data.files;
            window.shared.push([Object.keys(data).sort(),data.title,file.type,file.name]);
            throw new DOMException("User cancelled","AbortError");
        }});
    }, mode==="empty"?{}:seed);
    await page.goto("/Anime/library/");
    const release=await page.locator('meta[name="anime-shell-release"]').getAttribute("content");
    await appReady(page,release);
    await page.locator("#integration-preview-banner").evaluate(el=>el.hidden=true);
    await tap(page.locator('.lib-directory [data-tab="reader"]'));
    await expect(page.locator('[data-panel="reader"]')).toBeVisible();
}
async function start(page,year=2025) {
    await tap(page.getByRole("button",{name:"播放 "+year+" 年度回顧"}));
    await expect(player(page)).toHaveAttribute("data-step","opening");
}
async function assertFits(page) {
    const size=await player(page).evaluate(e=>{
        const panel=e.querySelector(".at-year-screen");
        return [e.scrollWidth-e.clientWidth,panel.scrollWidth-panel.clientWidth,panel.scrollHeight-panel.clientHeight];
    });
    expect(size.every(n=>n<=1),JSON.stringify(size)).toBe(true);
}

test("the chosen annual story plays offline with real rankings, a preview, guarded PNG and no collection writes",async ({page,context})=>{
    await room(page);
    const before=await snapshot(page);
    await expect(page.getByLabel("年份（台北時間）")).toHaveValue("2025");
    await context.setOffline(true);
    // As with the route acceptance test, remove Playwright's interception
    // so Firefox can let its real service worker handle an offline launch.
    await context.unrouteAll({behavior:"wait"});
    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,"series-storage-integration-48");
    expect(await page.evaluate(()=>navigator.onLine)).toBe(false);
    await page.locator("#integration-preview-banner").evaluate(el=>el.hidden=true);
    await page.locator(".lib-directory,.at-year-cover").first().waitFor({state:"visible"});
    if (await page.locator(".lib-directory").isVisible()) await tap(page.locator('.lib-directory [data-tab="reader"]'));
    await start(page);
    const story=player(page);
    await expect(story.getByRole("button",{name:"繼續播放"})).toBeVisible();
    await expect(story).toContainText("金色紙飛機");
    await expect(story.locator(".at-year-number")).toHaveText("4天");
    await assertFits(page);
    const next=story.locator(".at-year-next");
    await tap(next);
    await expect(story.locator(".at-year-number")).toHaveText("10集動畫");
    await expect(story.locator(".at-year-title")).toHaveText(["海邊的風鈴","金色紙飛機","夏日列車"]);
    await expect(story).toContainText("其中重看 5 集");
    await assertFits(page);
    await tap(next);
    await expect(story.locator(".at-year-number")).toHaveText("3話");
    await expect(story).toContainText("另有 1 冊");
    await expect(story).toContainText("旅途日記");
    await assertFits(page);
    await tap(next);
    await expect(story.locator(".at-year-number")).toHaveText("1月");
    await expect(story.locator(".at-year-bars")).toHaveAccessibleName(/1 月 3 天、2 月 1 天/u);
    await tap(next);
    await expect(story.locator(".at-year-number")).toHaveText("3天");
    await tap(next);
    await expect(story.locator(".at-year-word")).toHaveText("星夜收藏家");
    await expect(story.locator(".at-year-detail").first()).toContainText("夜晚");
    await assertFits(page);
    await tap(next);
    const poster=story.locator("img");
    await expect(poster).toBeInViewport({ratio:1});
    await assertFits(page);
    await expect(story).not.toContainText(/海邊的風鈴|金色紙飛機|本機私人筆記|先前的片名/u);
    expect(await page.evaluate(()=>window.shared)).toEqual([]);
    const [download]=await Promise.all([page.waitForEvent("download"),tap(story.getByRole("link",{name:"下載海報"}))]);
    expect(download.suggestedFilename()).toBe("anime-tracker-2025-story.png");
    const png=await readFile(await download.path());
    expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1080,1920]);
    await tap(story.getByRole("button",{name:"分享海報"}));
    expect(await page.evaluate(()=>window.shared)).toEqual([[["files","title"],"2025 年度回顧","image/png","anime-tracker-2025-story.png"]]);
    await expect(story.locator(".at-year-status")).toBeEmpty();
    await tap(next);
    await expect(story).toHaveAttribute("data-step","opening");
    await expect(story.locator("img,a")).toHaveCount(0);
    await tap(story.getByRole("button",{name:"關閉回顧"}));
    await expect(story).toHaveCount(0);
    await expect(page.locator(".at-year-cover")).toBeFocused();
    expect(await snapshot(page)).toEqual(before);
});

test("change year, see all names, use tap zones and keyboard, then Back returns to the selected year",async ({page})=>{
    await room(page,"full",390);
    const dates=page.getByLabel("年份（台北時間）");
    const list=page.locator(".at-year-list").first();
    await tap(list.locator("summary"));
    await expect(list).toContainText("旅途日記");
    await expect(list).toContainText("1 天 · 3 話 · 1 冊");
    await expect(list).toContainText("海邊的風鈴");
    await dates.selectOption("2024");
    await expect(list).not.toHaveAttribute("open","");
    await expect(list).not.toContainText("金色紙飛機");
    await start(page,2024);
    const story=player(page);
    await expect(story.locator(".at-year-counter")).toHaveText("1 / 3");
    const screen=story.locator(".at-year-screen");
    const touch=await page.evaluate(()=>navigator.maxTouchPoints>0);
    const point=async x=>touch?screen.tap({position:{x,y:80}}):screen.click({position:{x,y:80}});
    await point(195);
    await expect(story).toHaveAttribute("data-step","opening");
    await point(316);
    await expect(story).toHaveAttribute("data-step","anime");
    await expect(story.locator(".at-year-number")).toHaveText("10集動畫");
    await point(78);
    await expect(story).toHaveAttribute("data-step","opening");
    await page.keyboard.press("ArrowRight");
    await expect(story).toHaveAttribute("data-step","anime");
    await page.keyboard.press("ArrowLeft");
    await expect(story).toHaveAttribute("data-step","opening");
    await page.goBack();
    await expect(story).toHaveCount(0);
    await expect(dates).toHaveValue("2024");
    await start(page,2024);
    await page.keyboard.press("Escape");
    await expect(story).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>Boolean(history.state?.animeYearStory))).toBe(false);
    await page.goBack();
    await expect(page.locator(".lib-directory")).toBeVisible();
});

test("no year is fabricated from the current shelf and statistics lead back to the same review",async ({page})=>{
    await room(page,"empty");
    await expect(page.getByText("這一年還沒有足跡")).toBeInViewport({ratio:1});
    await expect(page.locator(".at-year-cover")).toHaveCount(0);
    await tap(page.getByRole("button",{name:"分享圖片",exact:true}));
    await expect(page.getByText(/尚無紀錄，年卡的統計會是 0/u)).toBeVisible();
    await page.locator('#library-studio [data-v11-go-to="anime"]').click();
    const stats=page.locator('button[data-v11-page="stats"]');
    if(!await stats.isVisible()) await page.locator(".v11-nav summary").first().click();
    await stats.click();
    await page.getByRole("button",{name:/到書房看年度回顧/u}).click();
    await expect(page.getByText("這一年還沒有足跡")).toBeVisible();
    await expect(page.locator(".at-year-cover")).toHaveCount(0);
    expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)||"[]"),V.HISTORY_KEY)).toEqual([]);
});

test("changing history revokes the story and pending or displayed poster before any native sharing",async ({page})=>{
    await room(page);
    await page.getByLabel("年份（台北時間）").selectOption("2024");
    await start(page,2024);
    const story=player(page);
    await tap(story.locator(".at-year-next"));
    await tap(story.locator(".at-year-next"));
    const share=story.getByRole("button",{name:"分享海報"});
    await expect(share).toBeVisible();
    await share.evaluate((el,key)=>{
        window.obsoleteURL=el.closest("dialog").querySelector("img").src;
        localStorage.setItem(key,"[]");
        el.click();
    },V.HISTORY_KEY);
    await expect(story).toHaveCount(0);
    await expect(page.getByText(/分享內容已清除/u)).toBeVisible();
    expect(await page.evaluate(()=>window.shared)).toEqual([]);
    expect(await page.evaluate(()=>fetch(window.obsoleteURL).then(()=>true,()=>false))).toBe(false);

    await page.locator(".lib-home-link").click();
    await page.locator('.lib-directory [data-tab="reader"]').click();
    await start(page);
    await page.evaluate(()=>{
        const orig=HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob=function(callback,...params){
            window.finishPoster=()=>orig.call(this,callback,...params);
        };
    });
    await tap(story.locator(".at-year-next"));
    await tap(story.locator(".at-year-next"));
    await expect(story).toHaveAttribute("data-step","poster");
    await tap(story.getByRole("button",{name:"上一頁"}));
    await page.evaluate(()=>window.finishPoster());
    await expect(story).toHaveAttribute("data-step","manga");
    await expect(story.locator("a,img,.at-year-send")).toHaveCount(0);
    expect(await page.evaluate(()=>window.shared)).toEqual([]);
});

test("share images uses the very same anonymous poster and retains an interrupted year if still available",async ({page})=>{
    await room(page);
    await page.getByLabel("年份（台北時間）").selectOption("2024");
    await tap(page.getByRole("button",{name:"分享圖片",exact:true}));
    await expect(page.getByLabel("分享暱稱",{exact:true})).toHaveValue("");
    await tap(page.getByRole("button",{name:"年度海報（不含暱稱）",exact:true}));
    const story=player(page);
    await expect(story.locator("img")).toHaveAccessibleName(/2024 年度海報預覽，1 天、動畫 10 集/u);
    await page.evaluate(key=>{
        const events=JSON.parse(localStorage.getItem(key));
        events[0].delta=11;
        localStorage.setItem(key,JSON.stringify(events));
        dispatchEvent(new StorageEvent("storage",{key}));
    },V.HISTORY_KEY);
    await expect(story).toHaveCount(0);
    await expect(page.getByText(/分享內容已清除/u)).toBeVisible();
    await page.locator(".lib-home-link").click();
    await page.locator('.lib-directory [data-tab="reader"]').click();
    await expect(page.getByLabel("年份（台北時間）")).toHaveValue("2024");
    await tap(page.getByRole("button",{name:"直接看海報"}));
    await expect(story.locator("img")).toHaveAccessibleName(/2024 年度海報預覽，1 天、動畫 11 集/u);
    expect(await page.evaluate(()=>window.shared)).toEqual([]);
});

test("automatic playback pauses, resumes and stops when the reader's tab is hidden",async ({page})=>{
    await room(page,"auto",390);
    await start(page);
    const story=player(page);
    await tap(story.getByRole("button",{name:"暫停播放"}));
    const bar=story.locator(".at-year-track i").first();
    const position=await bar.evaluate(el=>el.style.transform);
    await page.waitForTimeout(240);
    expect(await bar.evaluate(el=>el.style.transform)).toBe(position);
    await tap(story.getByRole("button",{name:"繼續播放"}));
    await expect(story).toHaveAttribute("data-step","anime",{timeout:17_000});
    await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{configurable:true,value:true});
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(story.getByRole("button",{name:"繼續播放"})).toBeVisible();
    await tap(story.getByRole("button",{name:"關閉回顧"}));
    await expect(story).toHaveCount(0);
});

test("an anonymous poster can be inspected directly, retried and dismissed without changing the chosen year",async ({page})=>{
    await room(page);
    const before=await snapshot(page);
    const openPoster=page.getByRole("button",{name:"直接看海報"});
    const story=player(page);
    await page.evaluate(()=>{
        const toBlob=HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob=function(callback){
            HTMLCanvasElement.prototype.toBlob=toBlob;
            callback(null);
        };
    });
    await tap(openPoster);
    await expect(story.getByText("未能製作海報。")).toBeVisible();
    await expect(story.getByRole("link")).toHaveCount(0);
    await tap(story.getByRole("button",{name:"重試"}));
    await expect(story.locator("img")).toBeInViewport({ratio:1});
    await expect(story.getByRole("link")).toHaveAccessibleName("下載海報");
    await tap(story.getByRole("button",{name:"關閉回顧"}));
    await expect(openPoster).toBeFocused();
    await expect.poll(()=>page.evaluate(()=>Boolean(history.state?.animeYearStory))).toBe(false);
    await page.getByLabel("年份（台北時間）").selectOption("2024");
    await tap(openPoster);
    await expect(story.locator("img")).toHaveAccessibleName(/2024 年度海報預覽，1 天、動畫 10 集/u);
    expect(await page.evaluate(()=>window.shared)).toEqual([]);
    await tap(story.getByRole("button",{name:"再看一次"}));
    await expect(story).toHaveAttribute("data-step","opening");
    await expect(story.locator("img,a")).toHaveCount(0);
    expect(await snapshot(page)).toEqual(before);
});
