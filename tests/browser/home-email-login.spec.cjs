"use strict";

const {test,expect}=require("@playwright/test");
const {installEmailProbe}=require("../ios-pwa/email-probe.cjs");
const V=require("../../releases/series-storage-integration-48/v11-core.js");
const email="home@example.invalid";
const key="sb-email-check-auth-token";
const code="01234567";
const record=V.migrateAnime({id:"home-one",title:"主畫面收藏",category:"completed",watched:12,currentEpisode:12,totalEpisodes:12,notes:"原始筆記"},"2026-12-01T03:00:00.000Z");
const watch=V.createWatchRecord(record,12,"2026-12-01T04:00:00.000Z");
const authURL="/Anime/#v11-sync-controls";

async function isolated(browser,standalone=true) {
    const context=await browser.newContext({hasTouch:true,viewport:{width:390,height:844}});
    await context.route(url=>url.hostname!=="127.0.0.1",route=>route.abort());
    await context.addInitScript(({key,record,standalone,watch,historyKey})=>{
        if(location.hostname!=="127.0.0.1")return;
        Object.defineProperty(navigator,"standalone",{value:standalone});
        if(standalone && !localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([record]));
        if(standalone && !localStorage.getItem(historyKey))localStorage.setItem(historyKey,JSON.stringify([watch]));
    },{key:V.STORAGE_KEY,record,standalone,watch,historyKey:V.HISTORY_KEY});
    await context.addInitScript(installEmailProbe);
    return context;
}

async function open(context) {
    const page=await context.newPage();
    await page.goto(authURL);
    const status=page.locator("#v11-sync-status");
    await expect(status).toContainText("尚未登入");
    const before=await page.evaluate(key=>localStorage.getItem(key),V.STORAGE_KEY);
    return {page,status,before};
}

async function request(page) {
    await page.locator("#v11-sync-email").fill(email);
    await page.getByRole("button",{name:"寄送登入信",exact:true}).tap();
    await expect(page.locator("#v11-sync-status")).toContainText("已寄出");
    await expect(page.locator("#v11-sync-code")).toHaveAttribute("autocomplete","one-time-code");
    await expect(page.locator("#v11-sync-code")).toHaveAttribute("inputmode","numeric");
    await expect(page.getByRole("button",{name:"驗證並登入"})).toBeEnabled();
}

const checkIdle=async(page,before)=>{
    expect(await page.evaluate(key=>localStorage.getItem(key),V.STORAGE_KEY)).toBe(before);
    expect(await page.evaluate(()=>window.animeStorageVault.get("sync:local-library-v1"))).toBeUndefined();
    expect(await page.evaluate(()=>[emailProbe.reads,emailProbe.writes,emailProbe.unexpected])).toEqual([0,0,0]);
};

test("another browser can open a link but the original Home app still needs its own login",async({browser})=>{
    const home=await isolated(browser);
    const external=await isolated(browser,false);
    try {
        const {page,status,before}=await open(home);
        await expect(page.locator("#v11-sync-code-guide")).toContainText("主畫面 App");
        await request(page);
        const other=await external.newPage();
        await other.goto("/Anime/#access_token=local-access&refresh_token=local-refresh&expires_in=3600&token_type=bearer&type=magiclink");
        await expect(other.locator("#v11-sync-status")).toContainText("已登入此瀏覽器");
        await expect(other.locator("#v11-sync-status")).toContainText("回原 App");
        await expect(other.locator('[data-sync="sync"]')).toBeVisible();
        expect(await other.evaluate(()=>[emailProbe.reads,emailProbe.writes])).toEqual([0,0]);
        await page.bringToFront();
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
        await checkIdle(page,before);

        await page.getByRole("button",{name:"重寄登入信"}).tap();
        await expect(status).toContainText("已寄出");
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await expect(status).toContainText("已登入");
        await expect(page.locator("#v11-sync-code")).toHaveValue("");
        await expect(page.locator("#v11-sync-email")).toHaveValue("");
        await expect(page.locator("#v11-sync-account")).toContainText("h•••@example.invalid");
        expect(await page.evaluate(()=>[emailProbe.sends,emailProbe.verifies,emailProbe.identities])).toEqual([2,1,1]);
        await checkIdle(page,before);
        const prompts=[];
        page.on("dialog",dialog=>{
            prompts.push(dialog.message());
            return prompts.length===1?dialog.dismiss():dialog.accept();
        });
        const button=page.getByRole("button",{name:"立即同步",exact:true});
        await button.tap();
        await expect(status).toContainText("已取消首次同步");
        expect(await page.evaluate(()=>emailProbe.writes)).toBe(0);
        expect(await page.evaluate(()=>window.animeStorageVault.get("sync:local-library-v1"))).toBeUndefined();
        await button.tap();
        await expect(status).toContainText("同步完成");
        expect(prompts).toHaveLength(2);
        expect(prompts.every(text=>text.includes(email))).toBe(true);
        expect(await page.evaluate(()=>[emailProbe.reads,emailProbe.writes,emailProbe.unexpected])).toEqual([2,1,0]);
        expect(await page.evaluate(k=>emailProbe.remote.payload[k],V.STORAGE_KEY)).toEqual(JSON.parse(before));
        expect(await page.evaluate(()=>emailProbe.remote.payload.watchHistory)).toEqual([watch]);
        expect(await page.evaluate(k=>localStorage.getItem(k),V.STORAGE_KEY)).toBe(before);
        expect(await other.evaluate(()=>[emailProbe.reads,emailProbe.writes])).toEqual([0,0]);
        await page.reload();
        await expect(status).toContainText("已登入");
        expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k))[0].watched,V.STORAGE_KEY)).toBe(12);
        expect(await page.evaluate(()=>[emailProbe.sends,emailProbe.verifies,emailProbe.writes])).toEqual([0,0,0]);
    }finally { await Promise.all([home.close(),external.close()]); }
});

test("return after the Home app was terminated, no second email, leading zero preserved, no autosync",async({browser})=>{
    const home=await isolated(browser);
    try {
        const {page,before}=await open(home);
        await request(page);
        await page.close();
        const next=await open(home);
        expect(next.before).toBe(before);
        await next.page.evaluate(()=>localStorage.setItem("anime_tracker_auto_sync_v11","1"));
        await next.page.getByRole("button",{name:"已有驗證碼"}).tap();
        await next.page.locator("#v11-sync-email").fill(email);
        const input=next.page.locator("#v11-sync-code");
        await input.fill(code);
        await input.press("Enter");
        await expect(next.status).toContainText("已登入");
        await next.page.clock.install();
        await next.page.evaluate(()=>window.requestAnimeAutoSync());
        await next.page.clock.fastForward(2000);
        expect(await next.page.evaluate(()=>[emailProbe.sends,emailProbe.verifies])).toEqual([0,1]);
        expect(await next.page.evaluate(()=>JSON.stringify(localStorage))).not.toContain(code);
        expect(next.page.url()).not.toContain(code);
        await checkIdle(next.page,before);
    }finally{ await home.close(); }
});

test("invalid, offline and expired codes never write, echo a code, or display a false signed-in state",async({browser})=>{
    const home=await isolated(browser);
    try {
        const {page,status,before}=await open(home);
        await request(page);
        const input=page.locator("#v11-sync-code");
        const submit=page.getByRole("button",{name:"驗證並登入"});
        await input.fill("bad input");
        await submit.tap();
        await expect(status).toContainText("數字驗證碼");
        expect(await page.evaluate(()=>emailProbe.verifies)).toBe(0);
        await input.fill("98765432");
        await page.locator("#v11-sync-email").fill("others@example.invalid");
        await expect(input).toHaveValue("");
        await page.locator("#v11-sync-email").fill(email);
        await input.fill("98765432");
        await home.setOffline(true);
        await expect(submit).toBeDisabled();
        await home.setOffline(false);
        await expect(submit).toBeEnabled();
        await submit.tap();
        await expect(status).toContainText("已使用或已過期");
        await expect(page.locator("#v11-sync-controls")).not.toContainText("98765432");
        await expect(page.locator("#v11-sync-error")).not.toContainText("98765432");
        await expect(input).toHaveValue("");
        expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain("98765432");
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        await checkIdle(page,before);
        await input.fill(code);
        await submit.tap();
        await expect(status).toContainText("已登入");
        expect(await page.evaluate(()=>[emailProbe.sends,emailProbe.verifies])).toEqual([1,2]);
        await checkIdle(page,before);
    }finally{await home.close();}
});

test("a verified code without a verified identity cannot bind or upload",async({browser})=>{
    const home=await isolated(browser);
    try {
        const {page,status,before}=await open(home);
        await request(page);
        await page.evaluate(()=>emailProbe.rejectIdentity=true);
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await expect(status).toContainText("登入尚未確認");
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        await checkIdle(page,before);
        await page.evaluate(()=>emailProbe.rejectIdentity=false);
        await page.getByRole("button",{name:"重新核對登入"}).tap();
        await expect(status).toContainText("已登入");
        expect(await page.evaluate(()=>[emailProbe.sends,emailProbe.verifies])).toEqual([1,1]);
        await checkIdle(page,before);
    }finally{await home.close();}
});

for(const after of ["timeout","different session"])test("stalled code response cannot replace a session after "+after,async({browser})=>{
    const home=await isolated(browser);
    try {
        const {page,status,before}=await open(home);
        await request(page);
        await page.clock.install();
        await page.evaluate(()=>emailProbe.stall=true);
        await page.locator("#v11-sync-code").fill(code);
        const submit=page.locator('[data-sync="code"]');
        await submit.tap();
        await page.waitForFunction(()=>!!emailProbe.resume);
        await expect(submit).toBeDisabled();
        await submit.evaluate(el=>el.click());
        if(after==="timeout"){
            await page.clock.fastForward(16000);
            await expect(status).toContainText("驗證逾時");
            await expect(page.getByRole("button",{name:"重新載入並核對登入"})).toBeEnabled();
        }else{
            await page.evaluate(key=>{
                const value=JSON.stringify({access_token:"second-account",refresh_token:"local-alt",
                    token_type:"bearer",user:{id:"second"},expires_at:Math.floor(Date.now()/1000)+3600});
                localStorage.setItem(key,value);
                window.dispatchEvent(new StorageEvent("storage",{key,newValue:value}));
            },key);
        }
        expect(await page.evaluate(()=>emailProbe.signal.aborted)).toBe(true);
        await page.evaluate(()=>emailProbe.resume());
        await expect(page.getByRole("button",{name:"重新核對登入",exact:true})).toBeEnabled();
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.user?.id,key)).toBe(after==="timeout"?undefined:"second");
        expect(await page.evaluate(()=>[emailProbe.sends,emailProbe.verifies])).toEqual([1,1]);
        await checkIdle(page,before);
    }finally{await home.close();}
});

test("a code response for a different mailbox must never become the saved session",async({browser})=>{
    const home=await isolated(browser);
    try {
        const {page,status,before}=await open(home);
        await request(page);
        await page.evaluate(()=>emailProbe.replyOwner={id:"other",email:"other@example.invalid"});
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await expect(status).toContainText("登入尚未確認");
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
        await checkIdle(page,before);
        await page.reload();
        await expect(status).toContainText("尚未登入");
    }finally{await home.close();}
});

test("a different session saved before its change notification wins over a pending email login",async({browser})=>{
    const home=await isolated(browser);
    try{
        const {page,status,before}=await open(home);
        await request(page);
        await page.evaluate(()=>emailProbe.stall=true);
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await page.waitForFunction(()=>!!emailProbe.resume);
        // The shared key has changed but the asynchronous storage event is still queued.
        const saved=await page.evaluate(key=>{
            const different=JSON.stringify({access_token:"second-account",refresh_token:"local-alt",
                token_type:"bearer",user:{id:"second"},expires_at:Math.floor(Date.now()/1000)+3600});
            localStorage.setItem(key,different);
            emailProbe.resume();
            return different;
        },key);
        await expect(status).toContainText("無法核對登入");
        expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(saved);
        await checkIdle(page,before);
    }finally{await home.close();}
});

test("the smallest Home Screen reveals the code input and action without raising the keyboard",async({browser})=>{
    const home=await isolated(browser);
    try{
        const page=await home.newPage();
        await page.setViewportSize({width:320,height:500});
        await page.addInitScript(()=>localStorage.setItem("anime_tracker_appearance_theme","paper"));
        await page.goto("/Anime/");
        await page.getByRole("button",{name:"資料管理",exact:true}).tap();
        await page.getByRole("button",{name:"前往雲端同步"}).tap();
        await expect(page.locator("#v11-sync-status")).toContainText("尚未登入");
        await page.evaluate(()=>scrollTo({top:0,behavior:"instant"}));
        await request(page);
        await expect(page.locator("#v11-sync-status")).toContainText("別點連結");
        for(const selector of ["#v11-sync-status","#v11-sync-code",'[data-sync="code"]']){
            await expect.poll(()=>page.locator(selector).evaluate(el=>{
                const rect=el.getBoundingClientRect();
                return rect.top>=document.querySelector(".v11-nav").getBoundingClientRect().bottom &&
                    rect.bottom<=window.innerHeight && rect.left>=0 && rect.right<=window.innerWidth;
            })).toBe(true);
        }
        await expect(page.locator("#v11-sync-code")).not.toBeFocused();
    }finally{await home.close();}
});

for(const variant of ["mismatch","another window","reopen"])test("unconfirmed login stays out of persistent storage during identity check: "+variant, async({browser})=>{
    const home=await isolated(browser);
    try{
        const {page,status,before}=await open(home);
        await request(page);
        await page.evaluate(variant=>{
            emailProbe.holdIdentity=true;
            if(variant==="mismatch")emailProbe.verifiedOwner={id:"00000000-0000-4000-8000-000000000220",email:"different@example.invalid"};
        },variant);
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await page.waitForFunction(()=>!!emailProbe.allowIdentity);
        expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
        await checkIdle(page,before);
        if(variant==="another window"){
            const saved=await page.evaluate(key=>{
                const value=JSON.stringify({access_token:"second-account",refresh_token:"local-alt",
                    token_type:"bearer",user:{id:"second"},expires_at:Math.floor(Date.now()/1000)+3600});
                localStorage.setItem(key,value);
                emailProbe.allowIdentity();
                return value;
            },key);
            await expect(status).toContainText("無法核對登入");
            expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(saved);
        }else{
            if(variant==="mismatch"){
                await page.evaluate(()=>emailProbe.allowIdentity());
                await expect(status).toContainText("登入尚未確認");
                expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
            }
            await page.reload();
            await expect(status).toContainText("尚未登入");
        }
        await expect(page.locator('[data-sync="sync"]')).toBeHidden();
        await checkIdle(page,before);
    }finally{await home.close();}
});

test("confirming a Home Screen backup syncs the original collection and leaves the private bookshelf on the device",async({browser})=>{
    const home=await isolated(browser);
    try {
        const stamp="2026-12-01T03:00:00.000Z";
        const works=V.migrateWorks([], [{workId:"shelf-work",title:"漫畫收藏",createdAt:stamp,updatedAt:stamp,
            mediaEntries:[{id:"shelf-manga",mediaType:"manga",title:"漫畫收藏",createdAt:stamp,updatedAt:stamp}]}],stamp);
        await home.addInitScript(({key,works})=>{
            if (location.hostname==="127.0.0.1" && localStorage.getItem(key)===null) localStorage.setItem(key,JSON.stringify(works));
        },{key:V.WORKS_KEY,works});
        const {page,status,before}=await open(home);
        const privateTitle="僅存本機的第六卷";
        const shelf=page.locator("#library-studio");
        const copies=()=>page.evaluate(async()=> (await window.animeStorageVault.get(window.LibraryStore.KEY))?.data.books.copies);
        await page.locator('button[data-v11-page="library"]').first().tap();
        await shelf.locator('[data-tab="books"]').tap();
        await shelf.locator('[data-books-page="collection"]').tap();
        const form=shelf.locator('[data-books-form="copies"]');
        if (!await form.isVisible()) await form.locator("xpath=ancestor::details[1]").locator("summary").tap();
        await form.locator('[name="title"]').fill(privateTitle);
        await form.locator('[name="volume"]').fill("6");
        await form.locator('[name="purchasedOn"]').fill("2026-12-01");
        await form.locator('[name="cost"]').fill("317.75");
        await form.getByRole("button",{name:"儲存藏書",exact:true}).tap();
        await expect.poll(async()=> (await copies())?.length).toBe(1);
        const saved=await copies();
        expect(saved[0].title).toBe(privateTitle);
        await page.getByRole("button",{name:"資料管理",exact:true}).tap();
        await expect(page.getByText(/使用書房時，請另外備份/)).toBeVisible();
        await page.getByRole("button",{name:"前往雲端同步"}).tap();
        await request(page);
        await page.locator("#v11-sync-code").fill(code);
        await page.getByRole("button",{name:"驗證並登入"}).tap();
        await expect(status).toContainText("已登入");
        await expect(page.locator("#v11-sync-scope")).toContainText("僅同步主收藏");
        await checkIdle(page,before);
        page.once("dialog",dialog=>dialog.accept());
        await page.getByRole("button",{name:"立即同步",exact:true}).tap();
        await expect(status).toContainText("同步完成");
        const remote=await page.evaluate(()=>emailProbe.remote.payload);
        expect(remote[V.STORAGE_KEY]).toEqual(JSON.parse(before));
        expect(JSON.stringify(remote.works)).toContain("shelf-manga");
        expect(JSON.stringify(remote)).not.toContain(privateTitle);
        expect(JSON.stringify(remote)).not.toContain("317.75");
        expect(await page.evaluate(()=>[emailProbe.writes,emailProbe.unexpected])).toEqual([1,0]);
        expect(await copies()).toEqual(saved);
        // Firefox routes bypass native worker navigation. Go offline before
        // removing the test's external-request guard so no service can be reached.
        await home.setOffline(true);
        await home.unrouteAll({behavior:"wait"});
        await page.reload();
        await expect(status).toContainText("離線");
        const offline=await page.evaluate(async()=>({
            online:navigator.onLine,
            controller:new URL(navigator.serviceWorker.controller.scriptURL).pathname,
            shell:(await window.AnimeLiveCategoryAudit.version()).verified
        }));
        expect(offline).toEqual({online:false,controller:"/Anime/sw.js",shell:true});
        expect(await copies()).toEqual(saved);
        expect(await page.evaluate(k=>localStorage.getItem(k),V.STORAGE_KEY)).toBe(before);
    }finally{await home.close();}
});
