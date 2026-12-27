"use strict";
const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");
const V = require("../../releases/series-storage-integration-49/v11-core.js");

const stamp = "2026-05-22T02:00:00.000Z";
const novelQid = "Q48751907";
const sampleISBN = "9786264453592";
const pane = page => page.locator("#library-studio [data-panel=books]");
const form = page => pane(page).locator("[data-books-form=copies]");
const title = page => form(page).locator("[name=title]");
const studio = page => page.locator("#library-studio");
const tab = (page,name) => studio(page).locator('[data-tab="'+name+'"]');
const view = (page,name) => pane(page).locator('[data-books-page="'+name+'"]');
const item = page => pane(page).locator("[data-books-item]");
const archive = page => page.evaluate(()=>window.animeStorageVault.get(window.LibraryStore.KEY));
const backup = page => studio(page).locator('[data-hub="tab"][data-hub-key="backup"]');
const save = page => form(page).getByRole("button",{name:"儲存藏書",exact:true}).click();

async function boot(page,withNovel = false) {
    const works = V.migrateWorks([],["紙岸線","天窗郵局"].map((title,index)=>({
        workId:"draft-work-"+index,title,createdAt:stamp,updatedAt:stamp,
        mediaEntries:[{id:"draft-book-"+index,mediaType:"manga",title,createdAt:stamp,updatedAt:stamp}]
    })),stamp);
    let seeded = works;
    if (withNovel) {
        const added = V.addSearchedNovel(works,{title:"藥師少女的獨語",mediaType:"novel",sourceProvider:"wikidata",
            sourceFormat:"LIGHT_NOVEL",sourceId:novelQid,sourceUrl:"https://www.wikidata.org/wiki/"+novelQid,
            novelEvidence:{id:novelQid,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}},stamp);
        expect(added.status).toBe("added");
        seeded = added.works;
    }
    const response = await page.goto("/");
    const release = response.headers()["x-anime-preview-release"];
    await page.locator("#prepare").click();
    await expect(page.locator("#status")).toContainText("離線資源已就緒",{timeout:55_000});
    await page.evaluate(({key,rows})=>localStorage.setItem(key,JSON.stringify(rows)),{key:V.WORKS_KEY,rows:seeded});
    await page.locator("#open-app").click();
    await page.waitForURL("**/Anime/");
    await appReady(page,release);
    await page.locator('button[data-v11-page="library"]').first().click();
    await tab(page,"books").click();
    return release;
}

async function fillCopy(page,value) {
    const summary = form(page).locator("xpath=ancestor::details[1]").locator("summary");
    if (!(await title(page).isVisible())) await summary.click();
    await title(page).fill(value);
    await form(page).locator("[name=volume]").fill("5");
    await form(page).locator("[name=purchasedOn]").fill("2026-05-22");
    await form(page).locator("[name=cost]").fill("333.50");
}

test("a private copy draft survives the current tab, switching books and Back from backup, then clears after save or cancel",async({page})=>{
    const release = await boot(page);
    await view(page,"collection").click();
    const options = await item(page).locator("option").evaluateAll(rows=>rows.filter(o=>o.value).map(o=>o.value));
    await item(page).selectOption(options[1]);
    await fillCopy(page,"未儲存藏書草稿");
    const before = await archive(page);
    await view(page,"collection").click();
    await expect(title(page)).toHaveValue("未儲存藏書草稿");
    await view(page,"spending").click();
    await view(page,"collection").click();
    await expect(title(page)).toHaveValue("未儲存藏書草稿");
    await item(page).selectOption(options[0]);
    await expect(title(page)).not.toHaveValue("未儲存藏書草稿");
    await item(page).selectOption(options[1]);
    await expect(title(page)).toHaveValue("未儲存藏書草稿");
    await backup(page).click();
    await expect(studio(page).locator("[data-panel=backup]")).toBeVisible();
    const saved = page.waitForEvent("download");
    await studio(page).locator('[data-hub="download"]').click();
    const file = JSON.parse(require("node:fs").readFileSync(await (await saved).path(),"utf8"));
    expect(file.data.books.copies).toEqual([]);
    expect(await archive(page)).toEqual(before);
    await page.goBack();
    await expect(view(page,"collection")).toHaveAttribute("aria-pressed","true");
    await expect(item(page)).toHaveValue(options[1]);
    await expect(title(page)).toHaveValue("未儲存藏書草稿");
    await expect(form(page).locator("[name=cost]")).toHaveValue("333.50");
    expect(await page.evaluate(()=>JSON.stringify(history.state))).not.toContain("未儲存藏書草稿");

    const date = form(page).getByLabel("購書日期",{exact:true});
    const hint = form(page).getByText("填寫實付金額時，請一併填寫購書日期。");
    await expect(hint).toBeVisible();
    await expect(date).toHaveValue("2026-05-22");
    await expect(date).toHaveAttribute("aria-required","true");
    await form(page).evaluate(el=>{
        const input=el.elements.namedItem("purchasedOn");
        window.purchaseEvents=[];
        for (const type of ["input","click","invalid","submit"]) {
            el.addEventListener(type,event=>{
                window.purchaseEvents.push({type,target:event.target.name || event.target.tagName,
                    empty:!input.value,badInput:input.validity.badInput,valid:input.validity.valid});
            },true);
        }
    });
    await date.fill("");
    await expect(date).toHaveValue("");
    // Finish editing the native control. Focus after saving must come back to the date,
    // rather than merely staying there from fill().
    await date.blur();
    await expect(date).not.toBeFocused();
    await expect(date).toHaveValue("");
    await save(page);
    const events=await page.evaluate(()=>window.purchaseEvents);
    console.log("Purchase date after Back",JSON.stringify(events));
    expect(events.some(e=>e.type==="submit" || e.type==="invalid" && e.target==="purchasedOn")).toBe(true);
    await expect(date).toBeFocused();
    await expect(date).toHaveAttribute("aria-invalid","true");
    await expect(hint).toBeInViewport({ratio:1});
    await expect(form(page).locator("[name=cost]")).toHaveValue("333.50");
    expect(await archive(page)).toEqual(before);
    await date.fill("2026-05-22");
    await expect(date).not.toHaveAttribute("aria-invalid","true");

    await form(page).locator("[name=isbn]").fill("9786264453593");
    await save(page);
    await expect(form(page).getByRole("status")).toHaveText("ISBN 校驗未通過。");
    await backup(page).click();
    await page.goBack();
    await expect(form(page).locator("[name=isbn]")).toHaveValue("9786264453593");
    expect(await archive(page)).toEqual(before);
    await form(page).locator("[name=isbn]").fill(sampleISBN);
    await page.evaluate(()=>{
        const vault = window.animeStorageVault, update = vault.update;
        vault.update = function(key,write) {
            if (key!==LibraryStore.KEY) return update.call(vault,key,write);
            vault.update = update;
            return update.call(vault,key,()=>{throw new DOMException("test archive full","QuotaExceededError");});
        };
    });
    await save(page);
    await expect(form(page).getByRole("status")).toContainText("這次未儲存");
    expect(await archive(page)).toEqual(before);
    await backup(page).click();
    await page.goBack();
    await expect(form(page).locator("[name=isbn]")).toHaveValue(sampleISBN);
    await expect(form(page).locator("[name=cost]")).toHaveValue("333.50");
    await page.evaluate(()=>{
        const {WORKS_KEY} = AnimeTrackerV11;
        const rows = JSON.parse(localStorage.getItem(WORKS_KEY));
        rows[0].mediaEntries[0].notes = "新增無關筆記";
        localStorage.setItem(WORKS_KEY,JSON.stringify(rows));
    });
    await save(page);
    await expect.poll(async()=> (await archive(page))?.data.books.copies[0]?.key).toBe(options[1]);
    const committed = await archive(page);
    await pane(page).locator('[data-books-edit=copies]').click();
    await title(page).fill("明確取消的文字");
    await form(page).getByRole("button",{name:"取消修改"}).click();
    await backup(page).click();
    await page.goBack();
    await expect(title(page)).not.toHaveValue("明確取消的文字");
    expect(await archive(page)).toEqual(committed);

    await fillCopy(page,"替換前尚未儲存的藏書");
    await page.evaluate(()=>{
        const {WORKS_KEY} = AnimeTrackerV11;
        const rows = JSON.parse(localStorage.getItem(WORKS_KEY));
        const work = rows.find(row=>row.mediaEntries.some(child=>child.id==="draft-book-1"));
        work.title = "同識別碼的另一部作品";
        work.mediaEntries.find(child=>child.id==="draft-book-1").title = work.title;
        localStorage.setItem(WORKS_KEY,JSON.stringify(rows));
    });
    await save(page);
    await expect(form(page).getByRole("status")).toContainText("這筆書架作品已變更");
    expect(await archive(page)).toEqual(committed);
    await page.getByRole("button",{name:"回主站",exact:true}).click();
    await page.locator('button[data-v11-page="library"]').first().click();
    await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
    await tab(page,"books").click();
    await expect(view(page,"collection")).toHaveAttribute("aria-pressed","true");
    await expect(title(page)).not.toHaveValue("替換前尚未儲存的藏書");
    await expect(item(page)).toHaveValue(options[1]);

    await page.reload({waitUntil:"domcontentloaded"});
    await appReady(page,release);
    if (!(await pane(page).isVisible())) await tab(page,"books").click();
    await view(page,"collection").click();
    await expect(pane(page).locator('[data-books-edit=copies]')).toBeVisible();
    expect(await archive(page)).toEqual(committed);
});

test("a publication result fills the copy form without saving and an explicit discard clears it",async({page})=>{
    await boot(page,true);
    await page.evaluate(async ({qid,isbn})=>{
        await animeStorageVault.put("library-books-public-catalog-v1",{version:1,records:[{
            id:qid,qid,kind:"novel",revision:96107315,checkedAt:Date.now(), rows:[
                {region:"TW",edition:"一般版",volume:16,format:"paper",isbn,date:"2026-04-07",publisher:"台灣角川"}
            ]
        }]});
    },{qid:novelQid,isbn:sampleISBN});
    await tab(page,"feed").click();
    await tab(page,"books").click();
    await item(page).selectOption({label:"藥師少女的獨語"});
    await pane(page).getByRole("button",{name:"填入藏書",exact:true}).click();
    await expect(pane(page).getByText("確認帶入的藏書資料")).toBeVisible();
    await expect(form(page).getByText(/尚未儲存.*儲存藏書/u)).toBeVisible();
    await expect(form(page).locator("[name=isbn]")).toHaveValue(sampleISBN);
    expect((await archive(page))?.data.books.copies || []).toEqual([]);
    await backup(page).click();
    await page.goBack();
    await expect(form(page).locator("[name=isbn]")).toHaveValue(sampleISBN);
    await form(page).getByRole("button",{name:"取消",exact:true}).click();
    await view(page,"spending").click();
    await view(page,"collection").click();
    await expect(form(page).locator("[name=isbn]")).toHaveValue("");
    expect((await archive(page))?.data.books.copies || []).toEqual([]);
});

test("a copy save rejects a book identity changed at the vault write callback and keeps the input",async({page})=>{
    await boot(page);
    await view(page,"collection").click();
    await item(page).selectOption({label:"紙岸線"});
    await fillCopy(page,"原本儲存的藏書");
    await save(page);
    await expect.poll(async()=> (await archive(page))?.data.books.copies.length).toBe(1);
    const before = await archive(page);
    const originalKey = before.data.books.copies[0].key;
    await pane(page).locator('[data-books-edit=copies]').click();
    await title(page).fill("交易等待期間的私人草稿");
    await form(page).locator("[name=cost]").fill("399.50");

    await page.evaluate(()=>{
        const vault = window.animeStorageVault, update = vault.update;
        vault.update = function(key,write) {
            if (key!==LibraryStore.KEY) return update.call(vault,key,write);
            vault.update = update;
            return update.call(vault,key,stored=>{
                const {WORKS_KEY} = AnimeTrackerV11;
                const rows = JSON.parse(localStorage.getItem(WORKS_KEY));
                const holder = rows.find(work=>work.mediaEntries.some(entry=>entry.id==="draft-book-0"));
                const manga = holder.mediaEntries.find(entry=>entry.id==="draft-book-0");
                const title = "不同來源但本機識別碼相同";
                holder.title = title;
                Object.assign(manga,{title,sourceProvider:"anilist",sourceId:"19593012",sourceFormat:"MANGA",
                    sourceUrl:"https://anilist.co/manga/19593012",anilistMangaId:"19593012"});
                // Put the change at the write boundary without requesting a second Web Lock
                // or relying on a storage event to refresh the submitting panel.
                localStorage.setItem(WORKS_KEY,JSON.stringify(rows));
                window.bookDraftReplacement = LibraryCore.buildItems({works:rows})
                    .find(row=>row.raw.id===manga.id).key;
                return write(stored);
            }).finally(()=>{window.bookDraftWriteCompleted = true;});
        };
    });
    await save(page);
    await expect.poll(()=>page.evaluate(()=>window.bookDraftReplacement)).toBe(originalKey);
    await page.waitForFunction(()=>window.bookDraftWriteCompleted===true);
    expect(await archive(page)).toEqual(before);
    await expect(form(page).getByRole("status")).toContainText("這筆書架作品已變更");
    await expect(form(page).getByRole("button",{name:"儲存藏書",exact:true})).toBeEnabled();
    await expect(title(page)).toHaveValue("交易等待期間的私人草稿");
    await expect(form(page).locator("[name=cost]")).toHaveValue("399.50");
});

test("an equivalent restore in another tab clears a parked copy draft without BroadcastChannel",async({page,context})=>{
    await page.addInitScript(()=>{
        Object.defineProperty(window,"BroadcastChannel",{value:undefined,configurable:true});
    });
    const release = await boot(page);
    expect(await page.evaluate(()=>typeof window.BroadcastChannel)).toBe("undefined");
    await view(page,"collection").click();
    await fillCopy(page,"等值還原的已存紀錄");
    await save(page);
    await expect.poll(async()=> (await archive(page))?.data.books.copies.length).toBe(1);
    const before = await archive(page);

    await fillCopy(page,"離開前的私人草稿");
    await page.getByRole("button",{name:"回主站",exact:true}).click();
    await expect(pane(page)).toHaveCount(0);

    const other = await context.newPage();
    try {
        await other.goto("/Anime/",{waitUntil:"domcontentloaded"});
        await appReady(other,release);
        await other.locator('button[data-v11-page="library"]').first().click();
        await backup(other).click();
        const download = other.waitForEvent("download");
        await studio(other).locator('[data-hub="download"]').click();
        const file = require("node:fs").readFileSync(await (await download).path());
        expect(JSON.parse(file.toString()).data).toEqual(before.data);
        await studio(other).locator("[data-library-file]").setInputFiles({name:"same-library.json",mimeType:"application/json",buffer:file});
        other.once("dialog",dialog=>dialog.accept());
        await studio(other).locator('[data-hub="restore"]').click();
        await expect.poll(async()=> (await archive(other))?.revision).toBe(before.revision+1);
        const restored = await archive(other);
        expect(restored.data).toEqual(before.data);

        await page.locator('button[data-v11-page="library"]').first().click();
        await expect(studio(page).locator('[data-panel="home"]')).toBeVisible();
        await tab(page,"books").click();
        await expect(view(page,"collection")).toHaveAttribute("aria-pressed","true");
        await expect(title(page)).not.toHaveValue("離開前的私人草稿");
        expect(await archive(page)).toEqual(restored);
    } finally {
        await other.close();
    }
});
