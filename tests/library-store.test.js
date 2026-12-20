"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const root = "../releases/series-storage-integration-44/";
const Store = require(root+"library-store.js");
const modules = {hub:require(root+"library-core.js"),books:require(root+"library-books.js"),
    reader:require(root+"library-reader.js"),explore:require(root+"library-explore.js")};

function vault() {
    return {
        value:undefined,writes:0,quota:false,
        async get(key){assert.equal(key,Store.KEY);return structuredClone(this.value);},
        async update(key,fn) {
            assert.equal(key,Store.KEY);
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
