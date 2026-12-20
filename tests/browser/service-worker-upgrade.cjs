"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium, webkit } = require(process.env.POSTER_PLAYWRIGHT || "playwright");
const repo = path.resolve(process.env.POSTER_REPO || path.join(__dirname, "../.."));
const gitRepo = path.resolve(process.env.POSTER_GIT_REPO || repo);
const engine = process.env.POSTER_ENGINE === "webkit" ? "webkit" : "edge";
const legacySha = "53f12d5abca2ee8b29a965a2cede2d6b4421d868";
const predecessors = new Map([
    ["series-identity-1","b5c43d73500df5971f4c42165871d19939a83487"],
    ["legacy-series-7","ab9722649361d2a2468faf3eb191ec096aa39ac0"],
    ["storage-quota-1","7c6fe3d300a4f79a3baee3e1091771ae2d5baf01"],
    ["series-storage-integration-1","033c531c7516182334dab6f05d7b5c46f664527b"],
    ["series-storage-integration-2","492f6ec883f2f78ee45bac27f2466c30330269e2"],
    ["series-storage-integration-3","f1549d5c80bfebb57b995214b89d143b92c0d116"],
    ["series-storage-integration-4","3db29c329967f962f92b1796e7df5e00650cd0d9"],
    ["series-storage-integration-5","70d5307f61e7ca6c54c7658ae3618a076b6e04ea"],
    ["series-storage-integration-6","3ce78d42cd2bdbfb5b1f26ec04f159d5289e0745"],
    ["series-storage-integration-7","6a102a42fb0a4194acba6a6fec389c6490dd86fc"],
    ["series-storage-integration-8","eb92195ac8ff7402deecb019b19c74fbf8a8a91d"],
    ["series-storage-integration-10","69e5b7d5b8fffd8d725dedbb1b9cb4a56976ec3f"],
    ["series-storage-integration-11","32a0b53b63ed4b699f25e35400cc2b4de038c3e0"],
    ["series-storage-integration-12","56e6e0511cb153dd7be10f867192737c64ea77aa"],
    ["series-storage-integration-13","ae90f7967a2fff8d6c85503401f8676ac4b59da5"],
    ["series-storage-integration-14","bdcae50718ab0ef4558070e39c39390af6a479c8"],
    ["series-storage-integration-15","c6c2e42c5fd03f0284d96af17cfc5ec1c19ee888"],
    ["series-storage-integration-16","65ea1909e66ed88655b944c66de1212d91649083"],
    ["series-storage-integration-17","49c0208fae523f61c7abaedd405110ab213b5e25"],
    ["series-storage-integration-18","b7487635a2804100baa7e7b967b9a7154a1260dc"],
    ["series-storage-integration-19","dbb1fb2e531663dd89ba670d655e98425a3ebfb8"],
    ["series-storage-integration-20","38f4f470f91bd1611c14e1650612e9bf6b78f1e4"],
    ["series-storage-integration-21","eec30258f53eb2605ad117b94a8e178020ca94e9"],
    ["series-storage-integration-22","76ccee5241013a0e8a1ce5416b2707a34688dc6a"],
    ["series-storage-integration-23","b95e279f98d55805e71906e367a9bfcc08fc9060"],
    ["series-storage-integration-24","7de5136ea6946c7532d94fde61062a55c295b0d1"],
    ["series-storage-integration-25","ee30d6b556e26a8e512d66385c0f587c528eb134"],
    ["series-storage-integration-26","84c76e02e260d2de0e173d845374f757574fe43a"],
    ["series-storage-integration-27","4af7fc42e8229e8a5acf4791ab23d0881d924ac5"],
    ["series-storage-integration-28","c4d25bdc58c9fdc5985a231f5e441b57d62e9f76"],
    ["series-storage-integration-29","34b82574e4e0cd2f4bdaa46660cf1385627da9a6"],
    ["series-storage-integration-30","7a2eb25478c04d69af8effacff6ece0c2002d56c"],
    ["series-storage-integration-34","0ac936914974a3e225079a76c7de93e1e05c89f0"],
    ["series-storage-integration-35","35d234258417cbe347b3216145ecf69d245bfb7e"],
    ["series-storage-integration-37","afbaca07d8c0ab620e676be7fad9b05862287e5a"],
    ["series-storage-integration-38","b945976f281e2bae081f7762cdb0a96affed6a48"],
    ["series-storage-integration-39","45007c1ae35ad7d1144c82fe328f05f27f47cda4"],
    ["series-storage-integration-41","72480d18946acd11e614beabd860879a75994dfc"],
    ["series-storage-integration-43","5746d4005d9670a957dcf82360a610cdab1dc8af"],
    ["series-storage-integration-42","9b418aef47e6abc6befbeb01a92bac3a9532df2b"]
]);
const old = "currently-watching-1";
const legacyCache = "anime-tracker-v11-" + old;
const version = "series-storage-integration-44";
const release = "releases/" + version + "/";
const currentCache = "anime-tracker-v11-" + version;
const area = "/Anime/";
const worker = fs.readFileSync(path.join(repo, "sw.js"), "utf8");
const releaseFiles = Object.keys(JSON.parse(worker.match(/^const SHELL_HASHES = (\{[\s\S]*?^\});/m)[1]));
const rootFiles = ["index.html","v11-core.js","v11-ui.js","v11-styles.css","cross-media.js","spotify-themes.js",
    "vendor/opencc-js-1.4.1-full.js","manifest.webmanifest","icons/app-icon.svg"];
const sourceAt = (revision,file) => execFileSync("git",["show",revision + ":" + file],{cwd:gitRepo,maxBuffer:8*1024*1024});
const legacySource = file => sourceAt(legacySha,file);
const legacyWorker = legacySource("sw.js");
const previousWorkers = new Map([...predecessors].map(([version,sha])=>[version,sourceAt(sha,"sw.js")]));
const root = Object.fromEntries(rootFiles.map(file => [file,fs.readFileSync(path.join(repo,file))]));
const legacyRoot = Object.fromEntries(rootFiles.map(file => [file,legacySource(file)]));
const immutable = Object.fromEntries(releaseFiles.map(file => [file,Buffer.from(
    fs.readFileSync(path.join(repo,release,file),"utf8").replace(/^\uFEFF/u,"").replace(/\r\n/g,"\n"))]));
// v44 added files. Replay precisely the immutable assets listed by each historical worker.
const historicalFiles = version => {
    const text = previousWorkers.get(version).toString("utf8").replace(/\r\n/g,"\n");
    const match = text.match(/^const SHELL_HASHES = (\{[\s\S]*?^\});/m);
    return match ? Object.keys(JSON.parse(match[1])) : releaseFiles.filter(file => !file.startsWith("library-"));
};
const previousAssets = Object.fromEntries([...predecessors].flatMap(([version,sha]) => historicalFiles(version).map(file => {
    const name = "releases/" + version + "/" + file;
    const oldBytes = sourceAt(sha,name);
    assert.deepEqual(fs.readFileSync(path.join(repo,name)).toString("utf8").replace(/\r\n/g,"\n"),oldBytes.toString("utf8"));
    return [name,oldBytes];
})));
const digest = value => createHash("sha256").update(value).digest("hex");
const canonicalText = bytes => bytes.toString("utf8").replace(/^\uFEFF/u,"").replace(/\r\n/g,"\n");
const canonicalDigest = bytes => digest(canonicalText(bytes));
for (const file of rootFiles.filter(name => name !== "index.html")) {
    assert.equal(canonicalDigest(root[file]), canonicalDigest(legacyRoot[file]), file + " legacy compatibility");
}
const report = {engine,legacySha,isolation:"loopback synthetic records, temp browser contexts, no external API or profiles",
    sourceSha256:Object.fromEntries([["sw.js",worker],...Object.entries(root),...Object.entries(immutable).map(([file,value])=>[release+file,value])]
        .map(([file,body]) => [file,digest(body)])),cases:[]};
const trace = [];
const events = {meta:{fetchStatus:"success",updatedAt:"2026-11-01T00:00:00Z"},events:[],archive:[],synthetic:"legacy offline event cache"};
let phase = "legacy", fault = "", offline = false, origin, browser;
function mime(file) {
    if (file.endsWith(".html")) return "text/html; charset=utf-8";
    if (file.endsWith(".css")) return "text/css; charset=utf-8";
    if (file.endsWith(".svg")) return "image/svg+xml";
    if (file.endsWith(".webmanifest")) return "application/manifest+json";
    if (file.endsWith(".json")) return "application/json";
    return "text/javascript; charset=utf-8";
}
function respond(res,status,file,body) {
    res.writeHead(status,{"Content-Type":mime(file),"Cache-Control":"no-store"});
    res.end(body);
}
const server = http.createServer((req,res) => {
    if (offline) return req.socket.destroy();
    const url = new URL(req.url,"http://127.0.0.1");
    if (url.pathname === "/__probe") return respond(res,200,"index.html","<!doctype html><title>Isolated browser probe</title>");
    if (!url.pathname.startsWith(area)) return respond(res,404,"index.html","not the synthetic app");
    const file = url.pathname.slice(area.length) || "index.html";
    trace.push({phase,fault,file,query:url.search});
    if (file === "__uncontrolled") return respond(res,200,"index.html","<!doctype html><title>Older open tab</title>");
    if (file === "sw.js") {
        if (phase === "next" && fault === "worker") return respond(res,503,file,"Synthetic unavailable new worker");
        const source = phase === "legacy" ? legacyWorker : previousWorkers.get(phase) || worker;
        return respond(res,200,file,source);
    }
    if (root[file]) return respond(res,200,file,phase === "legacy" ? legacyRoot[file] : root[file]);
    if (file === "sync-config.js" || file === "spotify-config.js") return respond(res,200,file,"/* empty synthetic config */");
    if (file === "events.json") return fault === "events"
        ? respond(res,503,file,"Synthetic unavailable event feed") : respond(res,200,file,JSON.stringify(events));
    if (previousAssets[file]) return respond(res,200,file,previousAssets[file]);
    if (!file.startsWith(release) || phase !== "next") return respond(res,404,file,"No release fixture");
    const subpath = file.slice(release.length);
    if (subpath === "v11-core.js") {
        if (fault === "disconnect") return req.socket.destroy();
        if (fault === "missing") return respond(res,503,file,"Synthetic unavailable release core");
        if (fault === "stale") return respond(res,200,file,root["v11-core.js"]);
    }
    return immutable[subpath] ? respond(res,200,file,immutable[subpath]) : respond(res,404,file,"Fixture absent");
});

const V = require(path.join(repo,release,"v11-core.js"));
const at = "2026-11-01T00:00:00.000Z";
const record = V.migrateAnime({id:"fixture-one",title:"Synthetic direct upgrade",anilistId:781246,source:"anilist",sourceId:781246,
    category:"watching",categorySource:"manual",categoryManuallyEdited:true,format:"TV",status:"RELEASING",
    episodes:12,totalEpisodes:12,releasedEpisodes:6,watched:3,currentEpisode:3,rating:8,note:"Synthetic retained note",
    poster:"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E",
    notes:"Synthetic retained note",createdAt:at,addedAt:at,updatedAt:at,lastWatchedAt:at},at);
const mainKey = V.STORAGE_KEY, historyKey = V.HISTORY_KEY, undoKey = "anime_tracker_last_undo_v11";
const app = () => origin + area;
const nav = '[data-v11-page="currently-watching"]';
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(test,label,timeout=15000) {
    const deadline = Date.now()+timeout;
    let last;
    while (Date.now()<deadline) {
        try { if (await test()) return; } catch (error) { last=error; }
        await sleep(100);
    }
    throw Error("Timed out: " + label + (last ? " " + last.message : ""));
}
async function newContext() {
    const context = await browser.newContext({serviceWorkers:"allow",isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
    await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        if (url.origin === "https://cdn.jsdelivr.net" && url.pathname.includes("supabase-js")) {
            return route.fulfill({status:200,contentType:"text/javascript",body:"/* empty synthetic SDK */"});
        }
        return route.abort();
    });
    await context.addInitScript(({origin,record,mainKey,historyKey,undoKey,at}) => {
        if (location.origin !== origin || !location.pathname.startsWith("/Anime/")) return;
        if (localStorage.getItem(mainKey) === null) {
            localStorage.setItem(mainKey,JSON.stringify([record]));
            localStorage.setItem(historyKey,JSON.stringify([{id:"synthetic-history",animeId:record.id,delta:3,at}]));
            localStorage.setItem(undoKey,JSON.stringify({synthetic:true,at}));
            localStorage.setItem("anime_metadata_sync_v10_1",new Date().toISOString());
        }
        const nativeFetch = window.fetch;
        window.fetch = (input,options) => {
            const url = new URL(typeof input === "string" ? input : input.url,location.href);
            if (url.origin !== origin) return Promise.reject(Error("Synthetic test blocks external fetch"));
            return nativeFetch(input,options);
        };
    },{origin,record,mainKey,historyKey,undoKey,at});
    return context;
}
function snapshot(page) {
    return page.evaluate(keys => keys.map(key=>localStorage.getItem(key)),[mainKey,historyKey,undoKey]);
}
function message(page,type) {
    return page.evaluate(type => new Promise(resolve => {
        const controller = navigator.serviceWorker.controller;
        if (!controller) return resolve(null);
        const timer = setTimeout(() => { navigator.serviceWorker.removeEventListener("message",listener); channel.port1.close(); resolve(null); },1000);
        const channel = new MessageChannel();
        function listener(event) {
            if (!["ANIME_SW_CACHE_STATUS","ANIME_SW_STORAGE_CLIENTS"].includes(event.data?.type)) return;
            clearTimeout(timer);
            navigator.serviceWorker.removeEventListener("message",listener);
            channel.port1.close();
            resolve(event.data);
        }
        navigator.serviceWorker.addEventListener("message",listener);
        channel.port1.onmessage = listener;
        controller.postMessage({type},[channel.port2]);
    }),type);
}
const getCache = async page => (await message(page,"GET_CACHE_STATUS"))?.cacheVersion;
const safe = async page => (await message(page,"CHECK_STORAGE_CLIENTS"))?.safe;
async function assertShell(page,expected) {
    await page.locator(nav).waitFor({state:"visible"});
    assert.ok(page.url().startsWith(app()));
    const scriptPath = file => expected === old ? file + "?v=" + old : "releases/" + expected + "/" + file;
    const assets = await page.evaluate(() => [...document.querySelectorAll("script[src],link[rel=stylesheet]")]
        .map(node => node.getAttribute("src") || node.getAttribute("href")));
    for (const file of ["v11-core.js","v11-ui.js","cross-media.js","spotify-themes.js","v11-styles.css"]) {
        assert.ok(assets.includes(scriptPath(file)),file + " in " + expected);
    }
    assert.equal(await page.evaluate(() => !!window.AnimeTrackerV11),true);
    await page.locator(nav).click();
    await page.getByText(record.title,{exact:true}).first().waitFor({state:"visible"});
}
async function oldTab(context) {
    const page = await context.newPage();
    await page.goto(app());
    await until(async () => await getCache(page) === legacyCache,"old worker controlling");
    await assertShell(page,old);
    assert.deepEqual(await page.evaluate(()=>fetch("events.json?t=1").then(r=>r.json())),events);
    return page;
}
async function askUpdate(page) {
    return page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        try { await registration.update(); return true; } catch { return false; }
    });
}
async function currentTab(context,previous,activateOffline = false) {
    const monitor = await context.newPage();
    await monitor.goto(origin + "/__probe");
    offline = activateOffline;
    await previous.close();
    // On WebKit an immediate registration lookup can race the closing client.
    // Delay only the first probe, then require activation, control and exact offline data as usual.
    if (engine === "webkit") await sleep(350);
    await until(() => monitor.evaluate(url => navigator.serviceWorker.getRegistration(url)
        .then(r => r?.active?.state === "activated" && !r.waiting && !r.installing),app()),"new worker activated after old tab closes");
    await monitor.close();
    const page = await context.newPage();
    await page.goto(app());
    await until(async () => await getCache(page) === currentCache,"new worker controlling");
    return page;
}
async function limitQuota(context,page) {
    const cdp = await context.newCDPSession(page);
    const {usage} = await cdp.send("Storage.getUsageAndQuota",{origin});
    await cdp.send("Storage.overrideQuotaForOrigin",{origin,quotaSize:Math.ceil(usage)+1024});
    return async () => { await cdp.send("Storage.overrideQuotaForOrigin",{origin}); await cdp.detach(); };
}
async function assertNetworkCompatibility() {
    const response = await fetch(app());
    assert.equal(response.status,200);
    assert.equal(canonicalDigest(Buffer.from(await response.arrayBuffer())),canonicalDigest(root["index.html"]));
    const core = await fetch(app() + "v11-core.js?v=" + old);
    assert.equal(canonicalDigest(Buffer.from(await core.arrayBuffer())),canonicalDigest(root["v11-core.js"]));
}
async function upgrade(context,mode) {
    const page = await oldTab(context);
    const before = await snapshot(page);
    phase = "next";
    fault = mode;
    let removeLimit;
    try {
        if (mode === "quota") removeLimit = await limitQuota(context,page);
        await assertNetworkCompatibility();
        const start = trace.length;
        await askUpdate(page);
        await until(() => trace.slice(start).some(item => item.file === (mode==="worker" ? "sw.js" : release+"v11-core.js")),
            "direct update requests arrived");
        await until(() => page.evaluate(()=>navigator.serviceWorker.getRegistration().then(r=>!r.installing)),"failed update settled");
        assert.equal(await page.evaluate(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)),false);
        assert.equal(await getCache(page),legacyCache);
        assert.ok(!(await page.evaluate(()=>caches.keys())).some(name=>name.startsWith(currentCache+"-shell-")));
        offline = true;
        await page.reload();
        await assertShell(page,old);
        assert.deepEqual(await snapshot(page),before);
        assert.deepEqual(await page.evaluate(()=>fetch("events.json?t=2").then(r=>r.json())),events);
    } finally {
        offline = false;
        fault = "";
        if (removeLimit) await removeLimit();
    }
    await askUpdate(page);
    await until(() => page.evaluate(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)),"new release waiting");
    assert.equal(await getCache(page),legacyCache);
    // The first new-page request must read the old cache, not a refreshed feed.
    fault = "events";
    const latest = await currentTab(context,page,mode === "disconnect");
    await assertShell(latest,version);
    assert.equal(await safe(latest),true);
    assert.deepEqual(await latest.evaluate(()=>fetch("events.json?t=3").then(r=>r.json())),events);
    offline = true;
    await latest.reload();
    await assertShell(latest,version);
    assert.deepEqual(await snapshot(latest),before);
    assert.deepEqual(await latest.evaluate(()=>fetch("events.json?t=3").then(r=>r.json())),events);
    return {mode,legacyOffline:true,newReleaseOffline:true,eventsRetained:true,storageIdentical:true,noBridge:true};
}
async function repair(context) {
    const page = await oldTab(context);
    phase = "next";
    await askUpdate(page);
    await until(() => page.evaluate(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)),"new release waiting");
    const latest = await currentTab(context,page);
    await assertShell(latest,version);
    const before = await snapshot(latest);
    await latest.evaluate(async ({prefix,core})=>{
        const names = (await caches.keys()).filter(name=>name.startsWith(prefix+"-shell-"));
        for (const name of names) await (await caches.open(name)).delete(new URL(core,location.href));
    },{prefix:currentCache,core:release+"v11-core.js"});
    offline = true;
    assert.equal((await latest.reload()).status(),503);
    offline = false;
    fault = "stale";
    assert.equal((await latest.reload()).status(),503);
    fault = "";
    const count = trace.length;
    assert.equal((await latest.reload()).status(),200);
    assert.equal(new Set(trace.slice(count).filter(item=>item.file.startsWith(release)).map(item=>item.file)).size,releaseFiles.length);
    await assertShell(latest,version);
    offline = true;
    await latest.reload();
    await assertShell(latest,version);
    assert.deepEqual(await snapshot(latest),before);
    assert.deepEqual(await latest.evaluate(()=>fetch("events.json?t=3").then(r=>r.json())),events);
    return {offlineIncomplete503:true,wrongResponse503:true,fullVerifiedRepair:true,newOffline:true,storageIdentical:true};
}
async function gate(context) {
    phase = "next";
    const first = await context.newPage();
    await first.goto(app() + "__uncontrolled");
    assert.equal(await first.evaluate(()=>!!navigator.serviceWorker.controller),false);
    const latest = await context.newPage();
    await latest.goto(app());
    await assertShell(latest,version);
    assert.equal(await safe(latest),false);
    await first.close();
    await until(async()=>await safe(latest)===true,"legacy client gone and safety gate open");
    return {firstLegacyNotClaimed:true,blockedWhileUncontrolledLegacyOpen:true,unblockedAfterClose:true};
}

async function coldEntryRetry(context) {
    phase = "next";
    fault = "missing";
    const page = await context.newPage();
    const entry = app() + "index.html?view=installed#collection";
    await page.goto(entry);
    const retry = page.getByRole("button", {name:"重試"});
    await retry.waitFor();
    const before = await snapshot(page);
    assert.equal(await page.locator(nav).count(),0,"must not render the legacy app on failure");
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller),null);
    assert.equal(await page.evaluate(() => sessionStorage.length),0);
    assert.equal(before[0],JSON.stringify([record]),"failed startup left the original collection untouched");
    fault = "";
    await retry.click();
    await assertShell(page,version);
    assert.equal(page.url(),entry);
    const after = await snapshot(page);
    const [current] = JSON.parse(after[0]);
    assert.equal(JSON.parse(after[0]).length,1);
    for (const [key,value] of Object.entries(record)) assert.deepEqual(current[key],value,key);
    assert.deepEqual(after.slice(1),before.slice(1),"history and undo survived the retry");
    assert.equal(await safe(page),true);
    return { bootFailureVisible:true, retryOpenedCurrent:true, entryPreserved:true, storageIdentical:true };
}
async function upgradeFrom(context,previous) {
    phase = previous;
    const starter = await context.newPage();
    await starter.goto(origin + "/__probe");
    await starter.evaluate(releaseVersion => navigator.serviceWorker.register("/Anime/sw.js?v=" + releaseVersion),previous);
    await until(() => starter.evaluate(url => navigator.serviceWorker.getRegistration(url)
        .then(reg => reg?.active?.state === "activated"),app()),previous + " worker activated");
    await starter.close();
    const prior = await context.newPage();
    await prior.goto(app());
    await assertShell(prior,previous);
    assert.equal(await getCache(prior),"anime-tracker-v11-" + previous);
    const before = await snapshot(prior);
    assert.deepEqual(await prior.evaluate(()=>fetch("events.json?t=1").then(r=>r.json())),events);
    phase = "next";
    fault = "missing";
    const start = trace.length;
    await askUpdate(prior);
    await until(() => trace.slice(start).some(item => item.file === release+"v11-core.js"),version + " requests arrived");
    await until(() => prior.evaluate(()=>navigator.serviceWorker.getRegistration()
        .then(reg=>!reg.installing && !reg.waiting)),"failed " + version + " install settled");
    assert.equal(await getCache(prior),"anime-tracker-v11-" + previous);
    offline = true;
    await prior.reload();
    await assertShell(prior,previous);
    assert.deepEqual(await snapshot(prior),before);
    offline = false;
    fault = "";
    await askUpdate(prior);
    await until(() => prior.evaluate(()=>navigator.serviceWorker.getRegistration().then(reg=>!!reg.waiting)),version + " waiting");
    const latest = await currentTab(context,prior,true);
    await assertShell(latest,version);
    assert.deepEqual(await snapshot(latest),before);
    assert.deepEqual(await latest.evaluate(()=>fetch("events.json?t=2").then(r=>r.json())),events);
    return {previousRelease:previous,currentRelease:version,previousOffline:true,currentOffline:true,
        storageIdentical:true,eventsRetained:true};
}
async function run(name,scenario) {
    phase = "legacy"; fault = ""; offline = false;
    const context = await newContext();
    const result = {name};
    report.cases.push(result);
    try {
        result.details = await scenario(context);
        result.status = "PASS";
    } catch (error) {
        result.status = "FAIL"; result.error = error.stack;
    } finally {
        offline = false;
        await context.close();
    }
    console.log(result.status,name,result.error?.split("\n")[0] || "");
}
(async()=>{
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    origin = "http://127.0.0.1:"+server.address().port;
    browser = engine==="webkit" ? await webkit.launch({headless:true,timeout:10000})
        : await chromium.launch({...(process.env.POSTER_EDGE_EXECUTABLE
            ? { executablePath:process.env.POSTER_EDGE_EXECUTABLE } : { channel:"msedge" }), headless:true, args:["--disable-background-networking","--disable-component-update","--no-first-run"]});
    report.version = browser.version();
    const probe = await browser.newPage();
    await probe.goto("data:text/html,<title>engine probe</title>");
    await probe.close();
    for (const mode of ["disconnect","missing","stale","worker",...(engine === "edge" ? ["quota"] : [])]) {
        await run("Direct upgrade preserves legacy under " + mode,context=>upgrade(context,mode));
    }
    await run("Online recovery after physical cache eviction",repair);
    await run("First-install storage client gate",gate);
    await run("First entry fails safely and retries without running old app code",coldEntryRetry);
    for (const previous of predecessors.keys()) {
        await run("Direct " + previous + " to " + version + " upgrade preserves offline data on interrupted install",
            context=>upgradeFrom(context,previous));
    }
})().catch(error=>{ report.environmentError = error.stack; }).finally(async()=>{
    await browser?.close().catch(()=>{});
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    report.summary = {pass:report.cases.filter(item=>item.status==="PASS").length,total:report.cases.length};
    if (process.env.POSTER_BROWSER_REPORT) fs.writeFileSync(process.env.POSTER_BROWSER_REPORT,JSON.stringify(report,null,2));
    console.log(JSON.stringify({engine,version:report.version,summary:report.summary,environmentError:report.environmentError?.split("\n")[0]}));
    process.exitCode = report.environmentError || report.summary.pass !== report.summary.total ? 1 : 0;
});
