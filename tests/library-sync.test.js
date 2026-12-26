"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const Sync = require("../releases/series-storage-integration-46/library-sync.js");

const sample = {id:"fiction-local-copy",key:"",title:"同名收藏",region:"TW",edition:"一般版",volume:2};
const copy = (changes = {}) => ({...sample,format:"paper",isbn:"9786264453592",cents:25000,purchasedOn:"2026-04-07",...changes});
const bookmark = (changes = {}) => ({...sample,id:"fiction-bookmark",position:"page",location:"57",note:"讀到窗邊",...changes});
const range = (changes = {}) => ({...sample,id:"fiction-range",through:6,...changes});
const state = (changes = {}) => ({version:1,copies:[],bookmarks:[],ranges:[],...changes});
const packet = (changes = {},base = null) => Sync.project(state(changes),base);

function settle(base,local,remote,conflicts,choices) {
    return Sync.merge(base,local,remote,Object.fromEntries(conflicts.map(({id},index) => [id,choices[index]])));
}

test("projection syncs only personal book rows, their spending fields and bookmarks, and range targets",()=>{
    const input = state({copies:[copy()],bookmarks:[bookmark()],ranges:[range()],
        watches:[{title:"私人提醒"}],catalog:[{private:"快取範例"}],privateNotes:"其他區塊"});
    const before = structuredClone(input);
    const out = Sync.project(input);
    assert.deepEqual(Object.keys(out),["schema","copies","bookmarks","ranges","deleted"]);
    assert.equal(out.schema,"anime-tracker-books/1");
    assert.equal(out.copies[0].cents,25000);
    assert.equal(out.copies[0].purchasedOn,"2026-04-07");
    assert.equal(out.bookmarks[0].note,"讀到窗邊");
    assert.equal(out.ranges[0].through,6);
    assert.doesNotMatch(JSON.stringify(out),/私人提醒|快取範例|其他區塊/u);
    assert.deepEqual(input,before);
    assert.deepEqual(out.deleted,Sync.empty().deleted);
    assert.throws(()=>Sync.project({copies:[],bookmarks:[]},out),/格式/u);
    assert.throws(()=>Sync.project({...input,version:2},out),/版本/u);
});

test("three-way merge preserves disjoint fields, same-title additions stay independent, inputs stay unchanged",()=>{
    const base = packet({copies:[copy()],bookmarks:[bookmark()],ranges:[range()]});
    const local = packet({copies:[copy({cents:22000}),copy({id:"fiction-local-extra"})],
        bookmarks:[bookmark({note:"本機筆記"})],ranges:[range()]},base);
    const remote = packet({copies:[copy({platform:"BOOK☆WALKER"}),copy({id:"fiction-remote-extra"})],
        bookmarks:[bookmark({location:"58"})],ranges:[range({through:10})]},base);
    const prior = structuredClone([base,local,remote]);
    const result = Sync.merge(base,local,remote);
    assert.deepEqual(result.conflicts,[]);
    const {copies,bookmarks,ranges} = result.payload;
    assert.deepEqual(copies.map(row => row.id),["fiction-local-copy","fiction-local-extra","fiction-remote-extra"]);
    assert.equal(copies[0].cents,22000);
    assert.equal(copies[0].platform,"BOOK☆WALKER");
    assert.equal(bookmarks[0].note,"本機筆記");
    assert.equal(bookmarks[0].location,"58");
    assert.equal(ranges[0].through,10);
    assert.deepEqual([base,local,remote],prior);
    assert.deepEqual(Sync.merge(base,remote,local),result);
    assert.deepEqual(Sync.merge(result.payload,result.payload,result.payload),result);
    copies[0].title = "改動回傳值";
    assert.deepEqual([base,local,remote],prior);
});

test("a same-field conflict names its record and supports each explicit choice",()=>{
    const base = packet({bookmarks:[bookmark()]});
    const local = packet({bookmarks:[bookmark({note:"左側",location:"58"})]},base);
    const remote = packet({bookmarks:[bookmark({note:"右側",platform:"Kobo"})]},base);
    const result = Sync.merge(base,local,remote);
    assert.equal(result.payload,null);
    assert.deepEqual(result.conflicts,[{
        id:'["bookmarks","fiction-bookmark","note"]',section:"bookmarks",recordId:"fiction-bookmark",
        label:"閱讀書籤 · 書籤筆記",local:"左側",remote:"右側"
    }]);
    for (const choice of ["local","remote"]) {
        const {payload,conflicts} = settle(base,local,remote,result.conflicts,[choice]);
        assert.deepEqual(conflicts,[]);
        assert.deepEqual([payload.bookmarks[0].note,payload.bookmarks[0].location,payload.bookmarks[0].platform],
            [choice === "local" ? "左側" : "右側","58","Kobo"]);
    }
    assert.equal(settle(base,local,remote,result.conflicts,["newest"]).payload,null);
    assert.equal(Sync.merge(null,local,remote).payload,null);
});

test("only incompatible combinations require a paired purchase or bookmark choice",()=>{
    const base = packet({copies:[copy()],bookmarks:[bookmark()]});
    const local = packet({copies:[copy({cents:null,purchasedOn:"",title:"較新的書名"})],
        bookmarks:[bookmark({location:"58",note:"本機新筆記"})]},base);
    const remote = packet({copies:[copy({cents:23000,platform:"Kobo"})],
        bookmarks:[bookmark({position:"chapter",location:"序章",platform:"Kindle"})]},base);
    const result = Sync.merge(base,local,remote);
    assert.equal(result.payload,null);
    // Page 58 is a valid chapter label as well, so here only the conflicting location
    // needs the user's choice and unrelated edits can be combined.
    assert.deepEqual(result.conflicts.map(row=>JSON.parse(row.id).at(-1)),["purchase","location"]);
    const {payload} = settle(base,local,remote,result.conflicts,["remote","local"]);
    assert.deepEqual([payload.copies[0].cents,payload.copies[0].purchasedOn,payload.copies[0].title,payload.copies[0].platform],
        [23000,"2026-04-07","較新的書名","Kobo"]);
    assert.deepEqual([payload.bookmarks[0].position,payload.bookmarks[0].location,payload.bookmarks[0].note,payload.bookmarks[0].platform],
        ["chapter","58","本機新筆記","Kindle"]);

    const oldMark = packet({bookmarks:[bookmark({position:"chapter",location:"57"})]});
    const numbered = packet({bookmarks:[bookmark({position:"page",location:"57"})]},oldMark);
    const named = packet({bookmarks:[bookmark({position:"chapter",location:"序章",note:"新筆記"})]},oldMark);
    const incompatible = Sync.merge(oldMark,numbered,named);
    assert.deepEqual(incompatible.conflicts.map(row=>JSON.parse(row.id).at(-1)),["bookmarkLocation"]);
    const settled = settle(oldMark,numbered,named,incompatible.conflicts,["local"]).payload.bookmarks[0];
    assert.deepEqual([settled.position,settled.location,settled.note],["page","57","新筆記"]);

    const dateOnly = packet({copies:[copy({purchasedOn:"2026-04-08"})]});
    const priceOnly = packet({copies:[copy({cents:23000})]});
    const merged = Sync.merge(packet({copies:[copy()]}),dateOnly,priceOnly).payload.copies[0];
    assert.deepEqual([merged.cents,merged.purchasedOn],[23000,"2026-04-08"]);
});

test("deletion wins over unchanged or omitted records and survives both merge orders",()=>{
    const base = packet({copies:[copy()],bookmarks:[bookmark()],ranges:[range()]});
    const deleted = packet({},base);
    assert.deepEqual(deleted.deleted,{copies:["fiction-local-copy"],bookmarks:["fiction-bookmark"],ranges:["fiction-range"]});
    assert.deepEqual(Sync.merge(base,base,deleted),{payload:deleted,conflicts:[]});
    assert.deepEqual(Sync.merge(base,deleted,base),{payload:deleted,conflicts:[]});
    assert.deepEqual(Sync.merge(base,Sync.empty(),deleted),{payload:deleted,conflicts:[]});
    assert.deepEqual(Sync.merge(base,Sync.empty(),base),{payload:base,conflicts:[]});
    assert.deepEqual(Sync.merge(deleted,Sync.empty(),Sync.empty()),{payload:deleted,conflicts:[]});
    assert.deepEqual(packet({},deleted),deleted);
});

test("editing versus deletion, first sync with a tombstone and restoring a deleted ID all need a decision",()=>{
    const base = packet({copies:[copy()]});
    const deleted = packet({},base);
    const edit = packet({copies:[copy({cents:0})]},base);
    const conflict = Sync.merge(base,deleted,edit);
    assert.equal(conflict.payload,null);
    assert.equal(conflict.conflicts.length,1);
    assert.deepEqual(conflict.conflicts[0],{
        id:'["copies","fiction-local-copy","deleted"]',section:"copies",recordId:"fiction-local-copy",
        label:"藏書 · 保留紀錄或刪除",local:null,remote:edit.copies[0]
    });
    assert.deepEqual(settle(base,deleted,edit,conflict.conflicts,["local"]).payload,deleted);
    assert.deepEqual(settle(base,deleted,edit,conflict.conflicts,["remote"]).payload,edit);
    assert.equal(Sync.merge(null,base,deleted).payload,null);
    const restored = packet({copies:[copy()]},deleted);
    assert.deepEqual(restored,base);
    const revival = Sync.merge(deleted,restored,deleted);
    assert.equal(revival.payload,null);
    assert.deepEqual(settle(deleted,restored,deleted,revival.conflicts,["local"]).payload,restored);
    assert.deepEqual(settle(deleted,restored,deleted,revival.conflicts,["remote"]).payload,deleted);
    assert.equal(Sync.merge(deleted,restored,restored).payload,null);
    assert.equal(Sync.merge(deleted,Sync.empty(),restored).payload,null);
});

test("payload validation rejects missing, changed, duplicate and unapproved values",()=>{
    const safe = packet({copies:[copy()],bookmarks:[bookmark()],ranges:[range()]});
    for (const makeBad of [
        x=>{delete x.copies[0].key;}, x=>{x.copies[0].isbn = "9786264453593";},
        x=>{x.copies[0].cents = "25000";}, x=>{x.copies[0].purchasedOn = "2026-02-31";},
        x=>{x.bookmarks[0].url = "javascript:alert(1)";}, x=>{x.bookmarks[0].location = "序章";},
        x=>{x.ranges[0].through = 0;}, x=>{x.copies[0].unexpected = "不支援的私人欄位";},
        x=>{x.copies.push({...x.copies[0]});}, x=>{x.copies = Array(1);},
        x=>{delete x.bookmarks;}, x=>{x.watches = [];}, x=>{x.deleted.copies = [x.copies[0].id];},
        x=>{x.deleted.ranges = ["duplicate","duplicate"];}, x=>{x.deleted.bookmarks = [" 帶空格 "];},
        x=>{x.deleted.bookmarks = Array(1);}, x=>{x.schema = "anime-tracker-books/2";}
    ]) {
        const bad = structuredClone(safe);
        makeBad(bad);
        assert.throws(()=>Sync.validate(bad),undefined,makeBad.toString());
        assert.throws(()=>Sync.merge(null,safe,bad),undefined,makeBad.toString());
    }
    assert.throws(()=>Sync.project(state({copies:[copy(),copy()]})),/重複/u);
});

test("canonical comparison ignores array and object key order without conflating distinct IDs",()=>{
    const a = packet({copies:[copy({id:"copy-z"}),copy({id:"copy-a"})],
        bookmarks:[bookmark({id:"mark-a"}),bookmark({id:"mark-z"})]},packet({ranges:[range({id:"range-a"}),range({id:"range-z"})]}));
    const b = Object.fromEntries(Object.entries(structuredClone(a)).reverse());
    b.copies = b.copies.reverse().map(row => Object.fromEntries(Object.entries(row).reverse()));
    b.deleted.ranges.reverse();
    assert.equal(Sync.equal(a,b),true);
    assert.deepEqual(Sync.validate(a),Sync.validate(b));
    b.copies[0].id = "elsewhere";
    assert.equal(Sync.equal(a,b),false);
});

test("8 MiB is measured in compact UTF-8 JSON for both incoming and merged payloads",()=>{
    const rows = offset => Array.from({length:2000},(_,index) => bookmark({
        id:"size-"+(offset+index),title:"書".repeat(250),note:"頁".repeat(600)
    }));
    const left = packet({bookmarks:rows(0)}), right = packet({bookmarks:rows(2000)});
    const tooLarge = {...left,bookmarks:[...left.bookmarks,...right.bookmarks]};
    const json = JSON.stringify(tooLarge);
    assert.ok(json.length < 8*1024*1024);
    assert.ok(Buffer.byteLength(json) > 8*1024*1024);
    assert.throws(()=>Sync.validate(tooLarge),/8 MiB/u);
    assert.throws(()=>Sync.project(state({bookmarks:tooLarge.bookmarks})),/8 MiB/u);
    assert.throws(()=>Sync.merge(null,left,right),/8 MiB/u);
});
