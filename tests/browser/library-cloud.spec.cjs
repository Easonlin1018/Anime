"use strict";

const {test,expect}=require("@playwright/test");
const {PGlite}=require("@electric-sql/pglite");
const {readFileSync}=require("node:fs");
const {join,dirname}=require("node:path");
const {mkdtempDisposable,realpath}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const V=require(require("../release-path.cjs")("v11-core.js"));
const stamp="2026-12-01T01:23:45Z";
const reader="00000000-0000-4000-8000-000000000117";
const other="00000000-0000-4000-8000-000000000118";
const route="/Anime/library/";
const shelf=page=>page.locator("#library-studio");
const now=page=>page.locator('[data-book-sync="now"]');
const notice=page=>page.locator("#book-sync-status");
const snapshot=page=>page.evaluate(async()=>window.LibraryStudio.cloud.cloudSnapshot());
const books=async page=>(await snapshot(page)).books;
const status=page=>page.locator("[data-library-sync]");

// Only the HTTP transport and identities are fixtures. Use the shipped Supabase
// JS client, app storage, two browser profiles and the actual PostgreSQL migration.
async function database() {
    const db=new PGlite();
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        create table auth.users(id uuid primary key);
        create function auth.uid() returns uuid language sql stable as
            $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        grant usage on schema auth to authenticated,anon;
    `);
    await db.query("insert into auth.users values ($1),($2)",[reader,other]);
    await db.exec(readFileSync(join(__dirname,"..","..","supabase-library-sync.sql"),"utf8"));
    const traffic=[];
    const devices=[];
    async function request({id,read,write}) {
        traffic.push({id,read,write});
        return db.transaction(async tx=>{
            await tx.exec("set local role authenticated");
            await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
            if (read) return (await tx.query("select * from public.anime_tracker_library where user_id=$1",[read])).rows;
            const args=[write.expected_user_id,write.expected_revision,JSON.stringify(write.incoming_payload),write.mutation_id];
            return (await tx.query("select public.anime_tracker_library_compare_and_save($1,$2,$3::jsonb,$4) as result",args)).rows[0].result;
        });
    }
    const inspect=async(id=reader)=>(await db.query("select * from public.anime_tracker_library where user_id=$1",[id])).rows[0];
    return {devices,request,traffic,inspect,close:async()=>{
        await Promise.all(devices.map(async ctx=>ctx.close()));
        await db.close();
    }};
}

function isolatedGateway({reader,key,works}) {
    if (location.hostname !== "127.0.0.1") throw Error("Loopback only");
    const origin="https://shelf-sync.example.invalid";
    const authKey="sb-shelf-sync-auth-token";
    const user={id:sessionStorage.getItem("identity") || reader,email:"reader@example.invalid"};
    const session={user,access_token:"local-only",refresh_token:"local-refresh",token_type:"bearer",
        expires_in:7200,expires_at:Math.floor(Date.now()/1000)+7200};
    localStorage.setItem(authKey,JSON.stringify(session));
    if (works && !localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(works));
    window.ANIME_SYNC_CONFIG={supabaseUrl:origin,anonKey:"isolated"};
    const platform=window.fetch.bind(window);
    window.fetch=async(input,init)=>{
        const url=new URL(input.url || input,location.href);
        if (url.origin===location.origin) return platform(input,init);
        const auth=new Headers(init?.headers || input.headers).get("authorization");
        if (url.origin!==origin || auth!=="Bearer local-only" || !navigator.onLine) throw Error("Offline");
        if (url.pathname==="/auth/v1/user") return Response.json(user);
        const id=user.id;
        if (url.pathname==="/rest/v1/anime_tracker_library" && (init?.method || "GET")==="GET") {
            if (window.unavailable) return Response.json({code:"PGRST205"},{status:404});
            const read=url.searchParams.get("user_id");
            if (read!=="eq."+id) throw Error("Wrong filter");
            const rows=await window.shelfRequest({id,read:id});
            if (window.damaged && rows.length) delete rows[0].payload.bookmarks;
            return Response.json(rows);
        }
        if (url.pathname==="/rest/v1/rpc/anime_tracker_library_compare_and_save" && init.method==="POST") {
            const result=await window.shelfRequest({id,write:JSON.parse(init.body)});
            if (window.lostResponse) return Response.json({message:"No reply"},{status:400});
            return Response.json(result);
        }
        throw Error("Unexpected endpoint");
    };
}
async function launch(browser,server,viewport={width:390,height:844},profile) {
    const options={hasTouch:true,viewport};
    const context=profile ? await browser.launchPersistentContext(profile.path,{...options,baseURL:profile.baseURL}) :
        await browser.newContext(options);
    server.devices.push(context);
    await context.route(url=>url.hostname!=="127.0.0.1",r=>r.abort());
    const works=profile?.restored ? null : V.migrateWorks([], [{workId:"shelf-work",title:"漫畫收藏",createdAt:stamp,updatedAt:stamp,
        mediaEntries:[{id:"shelf-manga",mediaType:"manga",title:"漫畫收藏",currentChapter:9,notes:"僅在主收藏",
            createdAt:stamp,updatedAt:stamp}]}],stamp);
    await context.exposeFunction("shelfRequest",server.request);
    await context.addInitScript(isolatedGateway,{reader,key:V.WORKS_KEY,works});
    const page=await context.newPage();
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(route,{waitUntil:"commit"});
    await expect(status(page)).toBeVisible();
    if (!profile?.restored) await expect(status(page)).toContainText("設定書房同步");
    await page.waitForFunction(()=>document.querySelector("#v11-sync-account")?.textContent.includes("example.invalid"));
    return {page,context,errors};
}
async function settings(page) {
    await status(page).tap();
    await expect(page).toHaveURL(/\/Anime\/#book-sync-controls$/u);
    await expect(now(page)).toBeVisible();
}
async function back(page) {
    await page.getByRole("button",{name:"回到我的書房",exact:true}).tap();
    await expect(page).toHaveURL(/\/Anime\/library\/$/u);
    await expect(status(page)).toBeVisible();
}
async function enable(page) {
    await settings(page);
    const dialogPromise=page.waitForEvent("dialog");
    const click=now(page).tap();
    const dialog=await dialogPromise;
    expect(dialog.message()).toContain("實付金額");
    await dialog.accept();
    await click;
    await expect(notice(page)).toContainText("上次核對");
    await expect(now(page)).toHaveText("同步書房");
}
async function tab(page,view) {
    const panel=shelf(page);
    if (!await panel.locator('[data-panel="books"]').isVisible()) await panel.locator('[data-tab="books"]').tap();
    await panel.locator('[data-books-page="'+view+'"]').tap();
}
async function edit(page,type,fields,modify=false) {
    await tab(page,type==="copies"?"collection":"bookmark");
    if (modify) await page.locator('[data-books-edit="'+type+'"]').first().tap();
    const form=shelf(page).locator('[data-books-form="'+type+'"]');
    if (!await form.isVisible()) await form.locator("xpath=ancestor::details[1]").locator("summary").tap();
    for (const [key,value] of Object.entries(fields)) await form.locator('[name="'+key+'"]').fill(value);
    await form.locator('button[type="submit"]').tap();
    await expect.poll(async()=>{
        const record=(await books(page))[type][0];
        return Object.entries(fields).every(([key,value])=>key==="cost" ? record?.cents===Math.round(Number(value)*100) :
            String(record?.[key])===value);
    }).toBe(true);
}
const addPair=async page=>{
    await edit(page,"copies",{title:"紅茶時間",volume:"6",cost:"317.75",purchasedOn:"2026-12-01"});
    await edit(page,"bookmarks",{title:"紅茶時間",volume:"6",location:"49",note:"保留位置"});
};

test("Books, spending and bookmarks travel between profiles through the SDK and the SQL revision gate",async({browser})=>{
    test.setTimeout(120000);
    const server=await database();
    try {
        const a=await launch(browser,server,{width:320,height:500});
        const b=await launch(browser,server);
        const main=page=>page.evaluate(k=>localStorage.getItem(k),V.WORKS_KEY);
        const original=await main(a.page);
        await addPair(a.page);
        const local=await books(a.page);
        expect(server.traffic).toEqual([]);
        await enable(a.page);
        const row=await server.inspect();
        expect(row.payload.copies).toEqual(local.copies);
        expect(row.payload.bookmarks).toEqual(local.bookmarks);
        expect(Object.keys(row.payload).sort()).toEqual(["bookmarks","copies","deleted","ranges","schema"]);
        expect(JSON.stringify(row)).not.toContain("僅在主收藏");
        expect(row.revision).toBe(1);
        await enable(b.page);
        expect(await books(b.page)).toEqual(local);
        await back(b.page);
        await tab(b.page,"spending");
        const month=b.page.locator("[data-books-month]");
        await month.fill("2026-12");
        await month.dispatchEvent("change");
        await expect(b.page.locator(".lib-metrics strong").first()).toContainText("317.75");
        await expect(b.page.locator(".lib-metrics strong").nth(1)).toHaveText("1");
        await back(a.page);
        await b.context.setOffline(true);
        await edit(b.page,"bookmarks",{location:"83"},true);
        await expect(status(b.page)).toContainText("待連線");
        await edit(a.page,"copies",{cost:"290.50"},true);
        await expect.poll(async()=>(await server.inspect()).payload.copies[0].cents).toBe(29050);
        await b.context.setOffline(false);
        await expect.poll(async()=>(await server.inspect()).payload.bookmarks[0].location).toBe("83");
        await expect.poll(async()=>(await books(b.page)).copies[0].cents).toBe(29050);
        await a.page.reload({waitUntil:"domcontentloaded"});
        // The entry document can finish loading before the controlled room
        // opens its vault. Observe the room and its ready state before reading.
        await expect(a.page).toHaveURL(/\/Anime\/library\/$/u);
        await expect(status(a.page)).toBeVisible();
        await a.page.waitForFunction(()=>window.LibraryStudio?.ready===true);
        await expect.poll(async()=>(await books(a.page)).bookmarks[0].location).toBe("83");
        expect(await books(a.page)).toEqual(await books(b.page));
        expect((await server.inspect()).revision).toBe(3);
        expect(await main(a.page)).toBe(original);
        expect(a.errors.concat(b.errors)).toEqual([]);
    } finally {await server.close();}
});

test("Conflicting bookmark edits require a decision and stale devices respect deletions",async({browser})=>{
    test.setTimeout(120000);
    const server=await database();
    try {
        const a=await launch(browser,server);
        const b=await launch(browser,server,{width:320,height:500});
        await addPair(a.page);
        await enable(a.page);
        await enable(b.page);
        await back(a.page);
        await back(b.page);
        await b.context.setOffline(true);
        await edit(b.page,"bookmarks",{location:"67"},true);
        await edit(a.page,"bookmarks",{location:"120"},true);
        await expect.poll(async()=>(await server.inspect()).payload.bookmarks[0].location).toBe("120");
        await b.context.setOffline(false);
        await expect(status(b.page)).toContainText("待確認");
        await settings(b.page);
        await expect(notice(b.page)).toContainText("不同修改");
        await now(b.page).tap();
        const modal=b.page.locator("#book-sync-conflict");
        await expect(modal).toContainText("紅茶時間");
        await expect(modal).toContainText("67");
        await expect(modal).toContainText("120");
        await modal.getByRole("button",{name:"取消同步"}).tap();
        await expect(notice(b.page)).toContainText("已取消");
        expect((await books(b.page)).bookmarks[0].location).toBe("67");
        expect((await server.inspect()).payload.bookmarks[0].location).toBe("120");
        await now(b.page).tap();
        await modal.getByRole("button",{name:/保留此裝置/}).tap();
        await expect(notice(b.page)).toContainText("上次核對");
        expect((await server.inspect()).payload.bookmarks[0].location).toBe("67");
        await back(b.page);
        await tab(b.page,"collection");
        b.page.once("dialog",d=>d.accept());
        await b.page.locator('[data-books-remove="copies"]').tap();
        await expect.poll(async()=>(await server.inspect()).payload.copies).toEqual([]);
        expect((await server.inspect()).payload.deleted.copies).toHaveLength(1);
        await settings(a.page);
        await now(a.page).tap();
        await expect.poll(async()=>(await books(a.page)).copies).toEqual([]);
        expect((await books(a.page)).bookmarks[0].location).toBe("67");
        expect(a.errors.concat(b.errors)).toEqual([]);
    } finally {await server.close();}
});

test("Consent, faults, lost replies, pause and a switched account never silently replace a shelf",async({browser})=>{
    test.setTimeout(120000);
    const server=await database();
    try {
        const {page,errors}=await launch(browser,server);
        await addPair(page);
        const initial=await books(page);
        await settings(page);
        await page.evaluate(()=>{window.unavailable=true;});
        await now(page).tap();
        await expect(notice(page)).toContainText("雲端尚未開通");
        expect((await snapshot(page)).checkpoint).toBeUndefined();
        await page.evaluate(()=>{window.unavailable=false;});
        page.once("dialog",d=>d.dismiss());
        await now(page).tap();
        await expect(notice(page)).toContainText("已取消");
        expect(await server.inspect()).toBeUndefined();
        expect((await snapshot(page)).checkpoint).toBeUndefined();
        await page.evaluate(()=>{window.lostResponse=true;});
        page.once("dialog",d=>d.accept());
        await now(page).tap();
        await expect(notice(page)).toContainText("未能核對");
        const first=await server.inspect();
        expect((await snapshot(page)).checkpoint.pending.mutation).toBe(first.last_mutation_id);
        await page.evaluate(()=>{window.lostResponse=false;});
        await now(page).tap();
        await expect(notice(page)).toContainText("上次核對");
        expect((await snapshot(page)).checkpoint.pending).toBeNull();
        expect((await server.inspect()).revision).toBe(1);
        await page.evaluate(()=>{window.damaged=true;});
        await now(page).tap();
        await expect(notice(page)).toContainText("內容無法核對");
        expect(await books(page)).toEqual(initial);
        expect((await server.inspect()).revision).toBe(1);
        await page.locator('[data-book-sync="pause"]').tap();
        await expect(notice(page)).toContainText("已暫停");
        const traffic=server.traffic.length;
        await back(page);
        await edit(page,"bookmarks",{location:"58"},true);
        await page.evaluate(id=>sessionStorage.setItem("identity",id),other);
        await page.reload({waitUntil:"domcontentloaded"});
        await expect(status(page)).toContainText("暫停");
        await settings(page);
        await expect(now(page)).toBeDisabled();
        await expect(notice(page)).toContainText("其他帳號");
        expect(server.traffic.length).toBe(traffic);
        expect((await books(page)).bookmarks[0].location).toBe("58");
        expect(await server.inspect(other)).toBeUndefined();
        expect(await server.inspect()).toEqual(first);
        expect(errors).toEqual([]);
    } finally {await server.close();}
});

test("An imported note unsupported by jsonb remains local with an actionable warning until corrected",async({browser})=>{
    test.setTimeout(80000);
    const server=await database();
    try {
        const {page,errors}=await launch(browser,server,{width:320,height:500});
        await addPair(page);
        await shelf(page).getByRole("button",{name:"備份",exact:true}).tap();
        const file=page.waitForEvent("download");
        await shelf(page).locator('[data-hub="download"]').tap();
        const backup=JSON.parse(readFileSync(await (await file).path(),"utf8"));
        const broken="原樣\u0000保存";
        backup.data.books.bookmarks[0].note=broken;
        await page.locator("[data-library-file]").setInputFiles({name:"book-shelf.json",mimeType:"application/json",
            buffer:Buffer.from(JSON.stringify(backup))});
        page.once("dialog",d=>d.accept());
        await page.locator('[data-hub="restore"]').tap();
        await expect(page.locator('[data-hub="undo"]')).toBeVisible();
        await settings(page);
        page.once("dialog",d=>d.accept());
        await now(page).tap();
        await expect(notice(page)).toContainText("「紅茶時間」的書籤筆記");
        await expect(notice(page)).toContainText("本機原文已保留");
        expect(await server.inspect()).toBeUndefined();
        expect((await snapshot(page)).checkpoint).toBeUndefined();
        expect((await books(page)).bookmarks[0].note).toBe(broken);
        await back(page);
        await edit(page,"bookmarks",{note:"📚 繼續看"},true);
        await enable(page);
        const row=await server.inspect();
        expect(row.revision).toBe(1);
        expect(row.payload.bookmarks[0].note).toBe("📚 繼續看");
        expect(errors).toEqual([]);
    } finally {await server.close();}
});

test("An earlier book check completing during a local save cannot drop its next sync",async({browser})=>{
    const server=await database();
    try {
        const {page,errors}=await launch(browser,server);
        await addPair(page);
        await enable(page);
        // Let the automatic return-to-library check read revision 1. Queue its
        // checkpoint behind the next actual IDB edit. No data or errors are injected.
        await page.evaluate(()=>{
            const vault=window.animeStorageVault, db=window.LibraryStudio.cloud;
            const update=vault.update, checkpoint=db.saveCloud;
            let editing;
            const writeStarted=new Promise(resolve=>{editing=resolve;});
            db.saveCloud=async(...args)=>{
                db.saveCloud=checkpoint;
                window.bookCheckReady=true;
                await writeStarted;
                return checkpoint(...args);
            };
            vault.update=function(...args) {
                if (args[0]!==window.LibraryStore.KEY) return update.apply(this,args);
                vault.update=update;
                editing();
                return update.apply(this,args);
            };
        });
        await back(page);
        await page.waitForFunction(()=>window.bookCheckReady,undefined,{timeout:15000});
        await edit(page,"copies",{cost:"290.50"},true);
        await expect.poll(async()=>(await server.inspect()).revision).toBe(2);
        await expect.poll(async()=>(await snapshot(page)).checkpoint.pending).toBeNull();
        await expect(status(page)).toContainText("書房已同步");
        const local=await books(page), remote=(await server.inspect()).payload;
        expect(remote.copies).toEqual(local.copies);
        expect(remote.copies[0].cents).toBe(29050);
        expect(remote.bookmarks).toEqual(local.bookmarks);
        expect(remote.bookmarks[0].location).toBe("49");
        expect(server.traffic.filter(r=>r.write)).toHaveLength(2);
        expect(errors).toEqual([]);
    } finally {await server.close();}
});

test("Offline bookmark survives a full browser restart and a second device's price edit",async({browser,browserName,playwright,baseURL})=>{
    const server=await database();
    // Use a real disk profile on a different engine. Never re-inject the main
    // collection when this profile reopens: missing data must fail the test.
    const engine=browserName==="chromium" ? playwright.webkit : playwright.chromium;
    // A deep test-output path can exceed the Windows cache filename limit.
    const tempRoot=await realpath(tmpdir());
    const directory=await mkdtempDisposable(join(tempRoot,"at-books-"));
    const profile={baseURL,path:directory.path};
    const viewport={width:390,height:844};
    try {
        const a=await launch(browser,server);
        const b=await launch(engine,server,viewport,profile);
        await addPair(a.page);
        await enable(a.page);
        await enable(b.page);
        await Promise.all([back(a.page),back(b.page)]);
        const original=await books(b.page);
        const main=page=>page.evaluate(key=>localStorage.getItem(key),V.WORKS_KEY);
        const before=await main(b.page);
        expect(before).toContain("僅在主收藏");
        await b.context.setOffline(true);
        await expect(status(b.page)).toContainText("待連線");
        await edit(b.page,"bookmarks",{location:"33",note:"離線下修 33 🔖"},true);
        await b.context.close();
        expect((await server.inspect()).revision).toBe(1);
        await edit(a.page,"copies",{cost:"290.50"},true);
        await expect.poll(async()=>(await server.inspect()).revision).toBe(2);
        const reopened=await launch(engine,server,viewport,{...profile,restored:true});
        await expect.poll(async()=>(await server.inspect()).revision).toBe(3);
        await expect.poll(async()=>(await books(reopened.page)).copies[0].cents).toBe(29050);
        const merged=await books(reopened.page);
        expect(merged.copies).toEqual([{...original.copies[0],cents:29050}]);
        expect(merged.bookmarks).toEqual([{...original.bookmarks[0],location:"33",note:"離線下修 33 🔖"}]);
        expect(await main(reopened.page)).toBe(before);
        await a.page.reload({waitUntil:"domcontentloaded"});
        await expect(status(a.page)).toBeVisible();
        await a.page.waitForFunction(()=>window.LibraryStudio?.ready===true);
        await expect.poll(async()=>books(a.page)).toEqual(merged);
        expect((await server.inspect()).revision).toBe(3);
        expect(server.traffic.filter(r=>r.write)).toHaveLength(3);
        expect([...a.errors,...b.errors,...reopened.errors]).toEqual([]);
    } finally {
        await server.close();
        expect(dirname(await realpath(directory.path))).toBe(tempRoot);
        await directory.remove();
    }
});

test("Simultaneous date and amount edits count a purchase exactly once across years",async({browser})=>{
    const server=await database();
    const request=server.request;
    const writes=[];
    let release;
    const both=new Promise(resolve=>{release=resolve;});
    let waiting=0;
    // Neither device sees the other's update before both have submitted revision 1.
    server.request=async input=>{
        if (input.write?.expected_revision===1) {
            if (++waiting===2) release();
            await both;
        }
        const response=await request(input);
        if (input.write) writes.push([input.write.expected_revision,response.status,response.revision]);
        return response;
    };
    try {
        const a=await launch(browser,server);
        const b=await launch(browser,server,{width:320,height:500});
        const main=page=>page.evaluate(key=>localStorage.getItem(key),V.WORKS_KEY);
        const before=await main(a.page);
        await addPair(a.page);
        await enable(a.page);
        await enable(b.page);
        const original=await books(a.page);
        await Promise.all([back(a.page),back(b.page)]);
        for (const device of [a,b]) {
            await device.context.setOffline(true);
            await expect(status(device.page)).toContainText("待連線");
        }
        await edit(a.page,"copies",{purchasedOn:"2027-01-03"},true);
        await edit(b.page,"copies",{cost:"279.05"},true);
        expect((await server.inspect()).revision).toBe(1);
        await Promise.all([a.context.setOffline(false),b.context.setOffline(false)]);
        await expect.poll(()=>waiting,{timeout:14000}).toBe(2);
        await expect.poll(async()=>(await server.inspect()).revision).toBe(3);
        const saved=await server.inspect();
        expect(saved.payload.copies).toEqual([{...original.copies[0],purchasedOn:"2027-01-03",cents:27905}]);
        expect(saved.payload.bookmarks).toEqual(original.bookmarks);
        for (const device of [a,b]) {
            const {page}=device;
            await expect(status(page)).toContainText("已同步");
            await settings(page);
            await now(page).tap();
            await expect.poll(async()=>(await snapshot(page)).checkpoint.revision).toBe(3);
            await expect(now(page)).toBeEnabled();
            await back(page);
            await tab(page,"spending");
            for (const [date,cents,count] of [["2026-12",0,0],["2027-01",27905,1]]) {
                const month=page.locator("[data-books-month]");
                await month.fill(date);
                await month.dispatchEvent("change");
                await expect(month).toHaveValue(date);
                const metrics=page.locator(".lib-metrics strong");
                await expect(metrics.nth(1)).toHaveText(String(count));
                const price=(await metrics.first().innerText()).replace(/[^\d.]/gu,"");
                expect(price).not.toBe("");
                expect(Math.round(Number(price)*100)).toBe(cents);
            }
            expect((await books(page)).copies).toEqual(saved.payload.copies);
            expect((await books(page)).bookmarks).toEqual(original.bookmarks);
            expect(await main(page)).toBe(before);
            expect(device.errors).toEqual([]);
        }
        expect(writes).toEqual([[0,"saved",1],[1,"saved",2],[1,"conflict",2],[2,"saved",3]]);
    } finally {
        release();
        await server.close();
    }
});
