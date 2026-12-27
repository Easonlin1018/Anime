"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {build,validate,digest} = require("../scripts/release-notes.cjs");
const entries = require("../updates/releases.json");
const releasePath = require("./release-path.cjs");
const current = path.basename(path.dirname(releasePath("index.html")));
const version = Number(current.split("-").at(-1));
const root = path.resolve(__dirname, "..");

test("public page, installed reader, release and newest record agree",()=>{
    build(root,current,true);
    const doc = fs.readFileSync(path.join(root,"updates/index.html"),"utf8");
    const js = fs.readFileSync(releasePath("release-notes.js"),"utf8");
    assert.equal(entries[0].version,version);
    assert.ok(js.includes("// History " + entries.length + " " + digest(entries)));
    assert.ok(/<details id="v\d+(-[a-z0-9-]+)?" class="entry" open>/.test(doc));
    assert.equal((doc.match(/<details /g)||[]).length,entries.length);
    assert.doesNotMatch(doc,/localStorage|sessionStorage|indexedDB|sync-config|<script[^>]+src=|<iframe|<img\s|fetch\(/iu);
});

test("archive follows actual deployments, including separate changes within a version",()=>{
    const keys = entries.map(item=>"v"+item.version+(item.edition ? "-"+item.edition : ""));
    const history = [49,48,46,45,43,42,41,39,"38-login",38,37,35,34,30,28,27,26,25,24,23,22,21,20,19,"18-preview",18,17,16,15,14,13,12];
    assert.deepEqual(keys.slice(-history.length),history.map(n=>"v"+n));
    const recap = entries.find(entry=>entry.version===48);
    assert.match(recap.title,/書房.*年度回顧/);
    assert.match(recap.tip,/足跡/);
    assert.ok(recap.fixed.some(line=>line.includes("書價")));
    assert.ok(entries.find(item=>item.version===30).fixed.some(line=>line.includes("截止日")));
});

test("release check rejects missing records, empty changes, malformed dates and duplicate or unsafe anchors",()=>{
    const now = entries[0], previous = entries[1];
    assert.throws(()=>validate([],version));
    assert.throws(()=>validate(entries,version+1));
    assert.throws(()=>validate([now,now],version));
    assert.throws(()=>validate([now,{...previous,date:"2999-02-02"}],version));
    for (const change of [{title:" "},{added:[],improved:[],fixed:[]},{fixed:undefined},{improved:[" "]},
        {date:"2026-02-29"},{edition:'x" onclick="bad'},{edition:null},{fixes:["undisplayed"]}]) {
        assert.throws(()=>validate([{...now,...change}],version),JSON.stringify(change));
    }
});

test("a later build can append a correction but cannot silently drop or rewrite archived issues",()=>{
    const sealed = {count:entries.length,hash:digest(entries)};
    const next = {...entries[0],version:version+1};
    assert.doesNotThrow(()=>validate([next,...entries],next.version,sealed));
    assert.throws(()=>validate([next,...entries.slice(1)],next.version,sealed));
    const changed = structuredClone(entries);
    changed.find(item=>item.version===48).fixed = [];
    assert.throws(()=>validate([next,...changed],next.version,sealed));
});
