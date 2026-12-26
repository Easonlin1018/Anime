"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const root = "../releases/series-storage-integration-46/";
const Store = require(root+"library-store.js");
const modules = {hub:require(root+"library-core.js"),books:require(root+"library-books.js"),
    reader:require(root+"library-reader.js"),explore:require(root+"library-explore.js")};

function vault() {
    return {
        value:undefined,writes:0,attempts:0,quota:false,
        async get(key){assert.equal(key,Store.KEY);return structuredClone(this.value);},
        async getMany(keys){assert.deepEqual(keys,[Store.KEY,Store.CLOUD]);return [structuredClone(this.value),undefined];},
        async update(key,fn) {
            assert.equal(key,Store.KEY);
            this.attempts++;
            const next = fn(structuredClone(this.value));
            if (this.quota) throw new DOMException("full","QuotaExceededError");
            this.value = structuredClone(next);
            this.writes++;
            return next;
        }
    };
}
const withItem = (db,id="22") => ({...db.state("hub"),saved:[{id,kitsu:"20",title:"冬の駅",added:"2026-10-22"}]});
test("書房不把空讀取寫回，備份少任何區塊、必要欄位、含未知版本或被截斷都不接受",async()=>{
    const disk = vault(),db = Store.create(disk,modules);
    assert.equal(await db.load(),0);
    assert.equal(disk.writes,0);
    const file = db.backup();
    await db.save("hub",withItem(db));
    const raw = structuredClone(disk.value);
    for (const change of [
        x=>{delete x.data.reader;},x=>{delete x.data.books.copies;},x=>{delete x.data.hub.saved;},
        x=>{delete x.data.explore.entries;},x=>{delete x.data.reader.friends;},x=>{x.data.reader={};},
        x=>{x.data.books.version=4;},x=>{x.data.hub.futureField=[];},x=>{x.data.hub.enabled="false";},
        x=>{x.data.hub.saved=[{id:"1",kitsu:"1",title:"x",added:"2026-02-31"}];},
        x=>{x.data.hub.links=[["a","b"],["b","a"]];},x=>{x.data.hub.guides=[{url:"javascript:alert(1)"}];},
        x=>{x.schema="anime-tracker-library/2";},x=>{x.exportedAt="invalid";}
    ]) {
        const damaged = structuredClone(file); change(damaged);
        assert.throws(()=>db.preview(damaged),undefined,change.toString());
    }
    assert.throws(()=>db.preview(JSON.stringify(file).slice(0,-1)));
    assert.deepEqual(raw,disk.value);
    assert.equal(disk.writes,1);
});

async function fillPrivateLibrary(db) {
    const key = JSON.stringify(["manga","local-book","2026-04-07T00:00:00.000Z"]);
    const book = {key,title:"藏書標題",region:"TW",edition:"一般版",volume:16};
    await db.save("books",{
        ...db.state("books"),
        bookmarks:[
            {...book,id:"linked",position:"page",location:"57",note:"我的讀書筆記"},
            {...book,id:"manual",key:undefined,position:"chapter",location:"序章",note:"舊的手動書籤"}
        ],
        copies:[{...book,id:"owned",format:"paper",isbn:"9786264453592",purchasedOn:"2026-04-07",cents:25000}],
        watches:[{...book,id:"reminder",event:"release",date:"2026-04-07",source:"personal"}],
        ranges:[{...book,id:"range",through:16}]
    });
    await db.save("hub",{
        ...withItem(db),enabled:false,links:[[key,"anime:local"]],
        minutes:[{key,value:24}],guides:[{key,edition:"台版",unit:"volume",end:4,url:"",notes:"接續筆記",day:"2026-08-10"}]
    });
    await db.save("explore",{version:1,entries:[
        {id:"reading",kind:"webtoon",title:"同書房網漫",key,notes:"我的探索筆記",reminderDate:"2026-08-15"}
    ]});
    await db.save("reader",{
        profile:{id:"1b320956-6479-4d8f-819b-41908369de9e",name:"自己的暱稱",revision:0},
        friends:[{format:"anime-tracker-friend-v1",id:"2c20c458-5060-4395-b08d-03497b87f20d",name:"朋友",revision:1,
            works:[{kind:"anime",provider:"anilist",id:"15",title:"明確分享的作品"}]}]
    });
    return key;
}

test("備份與還原確認拒絕會靜默改值或丟失巢狀欄位的資料，完全不發起儲存",async()=>{
    const disk = vault(), db = Store.create(disk,modules);
    await db.load();
    const key = await fillPrivateLibrary(db);
    const original = db.backup(), previous = structuredClone(disk.value);
    const attempts = disk.attempts;
    for (const change of [
        data => {delete data.books.bookmarks[0].key;},
        data => {delete data.books.bookmarks[1].key;},
        data => {delete data.books.bookmarks[0].note;},
        data => {delete data.books.copies[0].key;},
        data => {delete data.books.watches[0].key;},
        data => {delete data.books.ranges[0].key;},
        data => {data.books.copies[0].key = " " + key + " ";},
        data => {data.books.copies[0].privateNote = "輸出未定義的內容";},
        data => {data.hub.minutes[0].privateNote = "時長備註";},
        data => {data.hub.guides[0].privateNote = "指南備註";},
        data => {data.hub.links[0].reverse();},
        data => {delete data.explore.entries[0].key;},
        data => {delete data.explore.entries[0].reminderDate;},
        data => {data.explore.entries[0].hiddenNotes = "另一筆探索筆記";},
        data => {data.reader.friends[0].works[0].title += " ";}
    ]) {
        const damaged = structuredClone(original);
        change(damaged.data);
        assert.throws(()=>db.preview(JSON.stringify(damaged)),/完整/u,change.toString());
        // A previously opened preview must still pass the same check before touching storage.
        const moved = db.preview(original);
        change(moved.data);
        assert.throws(()=>db.restore(moved),/完整/u,change.toString());
        assert.deepEqual(disk.value,previous);
        assert.equal(disk.attempts,attempts);
    }
    assert.throws(()=>db.preview({...original,privateDraft:{note:"未支援的私人備註"}}),/完整/u);
    assert.equal(db.previous,undefined);
    assert.equal(db.state("books").bookmarks[0].key,key);
});

test("跨裝置接受重排的物件鍵與明示的空連結，只剝離結構完整的公開書目快取",async()=>{
    const fromDisk = vault(), source = Store.create(fromDisk,modules);
    const toDisk = vault(), target = Store.create(toDisk,modules);
    await Promise.all([source.load(),target.load()]);
    const key = await fillPrivateLibrary(source);
    const original = source.backup();
    assert.equal(original.data.books.bookmarks[1].key,"");
    const raw = structuredClone(original);
    raw.data.books.catalog = modules.books.normalize({catalog:[{
        qid:"Q48751907",kind:"novel",revision:96107315,checkedAt:1750000000000,
        rows:[{region:"TW",edition:"一般版",volume:16,format:"paper",date:"2026-04-07",isbn:"9786264453592",publisher:"台灣角川"}]
    }]}).catalog;
    const order = (_,value) => value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse()) : value;
    const reversed = "\uFEFF" + JSON.stringify(raw,order,2);
    const invalidCache = structuredClone(raw);
    invalidCache.data.books.catalog[0].rows[0].privateNote = "這不是公開快取欄位";
    assert.throws(()=>target.preview(invalidCache),/完整/u);
    assert.equal(toDisk.attempts,0);
    const staged = target.preview(reversed);
    assert.deepEqual(staged.data,original.data);
    assert.equal(toDisk.attempts,0);
    await target.restore(staged);
    const reopened = Store.create(toDisk,modules);
    await reopened.load();
    assert.deepEqual(reopened.backup().data,original.data);
    assert.equal(reopened.state("books").bookmarks[0].key,key);
    assert.equal(reopened.state("books").bookmarks[1].key,"");
    assert.equal(reopened.state("books").catalog.length,0);
    assert.equal(toDisk.writes,1);

    // An old device record can omit its manual key. Reading it only normalizes memory;
    // exports from that device include the explicit empty key and remain portable.
    delete fromDisk.value.data.books.bookmarks[1].key;
    const oldAttempts = fromDisk.attempts;
    const legacy = Store.create(fromDisk,modules);
    await legacy.load();
    assert.equal(fromDisk.attempts,oldAttempts);
    assert.equal(Object.hasOwn(fromDisk.value.data.books.bookmarks[1],"key"),false);
    assert.deepEqual(reopened.preview(JSON.stringify(legacy.backup())).data,original.data);
});

test("舊分頁的資料寫入與過期預覽不能覆蓋新資料，驗證雙向切換和冷重開",async()=>{
    const disk = vault(),a=Store.create(disk,modules),b=Store.create(disk,modules);
    await Promise.all([a.load(),b.load()]);
    const empty = a.backup();
    const proposal = a.preview(empty);
    await b.save("hub",withItem(b,"131"));
    await assert.rejects(a.restore(proposal),/已在其他操作中更新/u);
    await assert.rejects(a.save("hub",withItem(a,"32")),/已在其他操作中更新/u);
    await a.load();
    const saved = a.backup().data;
    await a.restore(a.preview(JSON.stringify(empty)));
    assert.deepEqual(a.backup().data,empty.data);
    assert.ok(a.previous);
    const restart = Store.create(disk,modules);
    await restart.load();
    assert.deepEqual(restart.backup().data,empty.data);
    await restart.undo();
    assert.deepEqual(restart.backup().data,saved);
    await restart.undo();
    assert.deepEqual(restart.backup().data,empty.data);
    disk.value = undefined;
    await assert.rejects(restart.load());
    await assert.rejects(restart.save("hub",withItem(restart)));
    assert.equal(disk.value,undefined);
});

test("儲存空間不足、復原保護、取消、底層損壞均保留前一份資料，重試可以繼續",async()=>{
    const disk = vault(),reported = [];
    let writable = true;
    const db = Store.create(disk,modules,{writable:()=>writable,onChange:r=>reported.push(r)});
    await db.load();
    await db.save("hub",withItem(db));
    const prior = db.backup().data;
    const preview = db.preview(db.backup());
    disk.quota=true;
    await assert.rejects(db.restore(preview),{name:"QuotaExceededError"});
    await assert.rejects(db.save("hub",withItem(db,"66")),{name:"QuotaExceededError"});
    assert.deepEqual(db.backup().data,prior);
    assert.equal(db.previous,undefined);
    disk.quota=false;
    writable=false;
    await assert.rejects(db.save("hub",withItem(db,"67")),/修復/u);
    writable=true;
    const c = new AbortController();
    c.abort();
    await assert.rejects(db.save("hub",withItem(db,"68"),c.signal),{name:"AbortError"});
    assert.deepEqual(disk.value.data,prior);
    await db.save("hub",withItem(db,"69"));
    assert.deepEqual(reported,[1,2]);
    delete disk.value.data.explore.entries;
    const damaged = structuredClone(disk.value);
    await assert.rejects(db.load());
    await assert.rejects(db.save("hub",withItem(db,"70")));
    assert.deepEqual(disk.value,damaged);
    assert.equal(disk.writes,2);
});

test("等值還原與復原會跨分頁清除草稿，普通更新、寫入失敗和舊資料載入不清除",async()=>{
    const disk=vault(), events=[], local=[];
    const a=Store.create(disk,modules,{onReplacement:r=>events.push(r)});
    const b=Store.create(disk,modules,{onReplacement:r=>local.push(r)});
    await b.load();
    await b.save("hub",withItem(b));
    delete disk.value.replacedAt;
    await a.load();
    const file=a.backup();
    await b.save("hub",b.state("hub"));
    await a.load();
    disk.quota=true;
    await assert.rejects(b.restore(b.preview(file)),{name:"QuotaExceededError"});
    disk.quota=false;
    await a.load();
    assert.deepEqual([events,local],[[],[]]);
    await b.restore(b.preview(file));
    await b.save("reader",b.state("reader"));
    await a.load();
    await a.load();
    assert.deepEqual([events,local],[[3],[3]]);
    await b.undo();
    await a.load();
    assert.deepEqual([events,local],[[3,5],[3,5]]);
    assert.deepEqual(Object.keys(a.backup()).sort(),["data","exportedAt","schema"]);
    assert.deepEqual(a.backup().data,file.data);
    disk.value.replacedAt=6;
    await assert.rejects(a.load(),/完整/);
});
