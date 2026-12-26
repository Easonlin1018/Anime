"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "sw.js"), "utf8");
const RELEASE = "series-storage-integration-46";
const VERSION = "anime-tracker-v11-series-storage-integration-46";
const LEGACY = "anime-tracker-v11-currently-watching-1";
const base = "https://isolated.example/Anime/";
const release = "releases/" + RELEASE + "/";
const absolute = value => new URL(typeof value === "string" ? value : value.url, base).href;
const releaseFile = url => new URL(url).pathname.slice(new URL(release, base).pathname.length);
const mime = file => file.endsWith(".html") ? "text/html" : file.endsWith(".css") ? "text/css" : "text/javascript";
const shellText = file => fs.readFileSync(path.join(root, release, file), "utf8").replace(/^\uFEFF/u, "").replace(/\r\n/g,"\n");
const eventFeed = id => JSON.stringify({events:[{id,title:id}]});

function runtime(options = {}) {
    const listeners = new Map(), stores = new Map();
    const trace = { requests:[], deleted:[], skips:0, claims:0, globalMatches:0, storage:[] };
    const originalUserData = {
        anime_list_v8_8:'[{"id":"synthetic-one","currentEpisode":5,"watched":5,"notes":"retain"},{"id":"synthetic-deleted","category":"_deleted","deletedAt":"2026-10-01"}]',
        anime_tracker_watch_history_v1:'[{"id":"history","animeId":"synthetic-one","delta":1}]',
        anime_tracker_last_undo_v11:'{"type":"synthetic-undo","record":{"retained":true}}',
        anime_tracker_restore_points_v1:'[{"id":"synthetic-backup","data":{"retained":true}}]'
    };
    const storedUserData = { ...originalUserData };
    const fetch = async (input, init = {}) => {
        const url = absolute(input), cache = init.cache ?? input.cache ?? "default";
        trace.requests.push({ url, cache, redirect:input.redirect });
        if (options.offline || options.failUrl?.(url)) throw new TypeError("Synthetic offline request");
        if (options.badUrl?.(url)) return new Response("Synthetic failed response", { status:503 });
        const physicalRelease = url.startsWith(absolute(release));
        const file = physicalRelease ? releaseFile(url) : new URL(url).pathname;
        const body = options.bodyOverride?.(url) ?? (physicalRelease ? shellText(file) : eventFeed("synthetic current"));
        const type = options.mimeOverride?.(url) ?? (physicalRelease ? mime(file) : "application/json");
        return new Response(body, { status:200, headers:{ "Content-Type":type } });
    };
    const open = async name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const rows = stores.get(name);
        return {
            async match(request) {
                const entry = rows.get(absolute(request));
                return entry ? new Response(entry.body, { status:entry.status, headers:entry.headers }) : undefined;
            },
            async put(request, response) {
                if (options.beforePut) await options.beforePut(absolute(request));
                if (options.quota?.(name, absolute(request))) throw new DOMException("Synthetic cache quota", "QuotaExceededError");
                rows.set(absolute(request), { body:await response.text(), status:response.status, headers:response.headers });
            }
        };
    };
    const caches = {
        open, async keys() { return [...stores.keys()]; }, async has(name) { return stores.has(name); },
        async delete(name) { trace.deleted.push(name); return stores.delete(name); },
        async match() { trace.globalMatches++; throw Error("A worker must not read another cache namespace"); }
    };
    const context = vm.createContext({
        URL, Request, Response, Headers, Promise, DOMException, TextDecoder, TextEncoder, crypto:webcrypto, caches, fetch, console:{ warn:() => {} },
        self:{ location:{ href:base + "sw.js?v=currently-watching-1", origin:new URL(base).origin },
            addEventListener:(name, handler) => listeners.set(name, handler),
            registration:options.registration,
            skipWaiting:async () => { trace.skips++; },
            clients:{ claim:async () => { trace.claims++; },
                matchAll:async filters => filters.includeUncontrolled
                    ? [...(options.controlled || []), ...(options.uncontrolled || [])] : options.controlled || [] } },
        localStorage:{
            getItem:key => { trace.storage.push(["get", key]); return storedUserData[key] ?? null; },
            setItem:(key, value) => { trace.storage.push(["set", key]); storedUserData[key] = String(value); },
            removeItem:key => { trace.storage.push(["remove", key]); delete storedUserData[key]; },
            clear:() => { trace.storage.push(["clear"]); for (const key of Object.keys(storedUserData)) delete storedUserData[key]; }
        }
    });
    vm.runInContext(source + "\nglobalThis.__config = { CACHE_VERSION, SHELL_CACHE_PREFIX, DATA_CACHE, READY_URL, shellFiles };", context);
    const config = JSON.parse(JSON.stringify(context.__config));
    const dispatch = async (type, data = {}) => {
        const promises = [];
        let responded = false, response;
        const event = { ...data, waitUntil:promise => promises.push(Promise.resolve(promise)),
            respondWith:promise => { responded=true; response=Promise.resolve(promise); } };
        listeners.get(type)?.(event);
        if (response) response = await response;
        await Promise.all(promises);
        return { responded, response };
    };
    return { trace, options, config, stores, originalUserData, storedUserData, open, dispatch,
        shells:() => [...stores.keys()].filter(name => name.startsWith(config.SHELL_CACHE_PREFIX)),
        seed(name, request, body, headers) {
            if (!stores.has(name)) stores.set(name, new Map());
            stores.get(name).set(absolute(request), { body, status:200, headers });
        },
        fetch:async (url, mode = "same-origin", method = "GET") => dispatch("fetch", { request:{ url:absolute(url), mode, method } }),
        async storageCheck(id) {
            let reply;
            await dispatch("message", { source:{ id }, data:{ type:"CHECK_STORAGE_CLIENTS" }, ports:[{ postMessage:value => { reply = value; } }] });
            return JSON.parse(JSON.stringify(reply));
        }
    };
}

async function requestRoom(run,source,type="OPEN_LIBRARY_ENTRY") {
    let response;
    await run.dispatch("message", { source, data:{type},
        ports:[{postMessage:value=>{ response=value; }}] });
    return response;
}

test("only a verified waiting worker can finish the standalone network entry's upgrade",async()=>{
    const source = {type:"window",id:"entry",url:absolute("library/"),frameType:"top-level"};
    const registration = {waiting:null};
    const run = runtime({registration,uncontrolled:[source]});
    await run.dispatch("install");
    assert.equal(await requestRoom(run,source),"unavailable");
    registration.waiting = {state:"installing"};
    assert.equal(await requestRoom(run,source),"unavailable");
    registration.waiting.state = "installed";
    const [name] = run.shells();
    const key = absolute(release+"library-sync.js");
    const rows = run.stores.get(name), original = rows.get(key);
    rows.set(key,{...original,body:"wrong release"});
    run.options.offline = true;
    assert.equal(await requestRoom(run,source),"unavailable");
    assert.equal(run.trace.skips,0);
    run.options.offline = false;
    assert.equal(await requestRoom(run,source),"activating");
    assert.equal(run.shells().length,2);
    assert.equal(rows.get(key).body,"wrong release","the failed download was not written over");
    assert.equal(await (await run.fetch(key)).response.text(),shellText("library-sync.js"));
    assert.equal(run.trace.skips,1);
    assert.equal(run.trace.claims,0);
    assert.deepEqual(run.trace.storage,[]);
    assert.deepEqual(run.storedUserData,run.originalUserData);
});

test("an automatically activated damaged release refuses bad bytes offline and repairs once on reconnect",async()=>{
    const source = {type:"window",id:"entry",url:absolute("library/"),frameType:"top-level"};
    const run = runtime({registration:{waiting:null},uncontrolled:[source]});
    run.seed(LEGACY,"./index.html","LEGACY");
    await run.dispatch("install");
    const [broken] = run.shells();
    const file = release + "library-sync.js";
    run.seed(broken,file,"/* corrupt */",{"Content-Type":"text/javascript"});
    run.options.offline = true;
    for (const page of ["./","library/","library/index.html"]) {
        assert.equal((await run.fetch(page,"navigate")).response.status,503);
    }
    assert.equal((await run.fetch(file)).response.status,503);
    assert.equal(await requestRoom(run,source,"REPAIR_LIBRARY_ENTRY"),"unavailable");
    run.options.offline = false;
    const requests = run.trace.requests.length;
    const [entry,home,script] = await Promise.all([
        requestRoom(run,source,"REPAIR_LIBRARY_ENTRY"),run.fetch("./","navigate"),run.fetch(file)
    ]);
    assert.equal(entry,"ready");
    assert.equal(await home.response.text(),shellText("index.html"));
    assert.equal(await script.response.text(),shellText("library-sync.js"));
    assert.equal(run.trace.requests.length - requests,run.config.shellFiles.length);
    run.options.offline = true;
    assert.equal(await (await run.fetch("library/","navigate")).response.text(),shellText("index.html"));
    assert.equal(await (await run.fetch(file)).response.text(),shellText("library-sync.js"));
    assert.equal(await (await (await run.open(LEGACY)).match("./index.html")).text(),"LEGACY");
    assert.equal(run.trace.skips,0);
    assert.equal(run.trace.claims,0);
    assert.deepEqual(run.trace.deleted,[]);
    assert.deepEqual(run.trace.storage,[]);
    assert.deepEqual(run.storedUserData,run.originalUserData);
});

test("the room entry never takes over a second tab, editor or older app in the same scope",async()=>{
    const source = {type:"window",id:"entry",url:absolute("library/index.html"),frameType:"top-level"};
    const registration = {waiting:{state:"installed"}};
    const run = runtime({registration,uncontrolled:[source]});
    await run.dispatch("install");
    for (const file of ["", "index.html#edit","library/","data/","releases/old/"]) {
        const second = {type:"window",id:"other",url:absolute(file),frameType:"top-level"};
        run.options.uncontrolled = [source,second];
        assert.equal(await requestRoom(run,source),"other-page",file);
    }
    assert.equal(run.trace.skips,0);
    run.options.uncontrolled = [source,{id:"elsewhere",url:absolute("../Other/")}];
    assert.equal(await requestRoom(run,source),"activating");
    assert.equal(run.trace.skips,1);
    assert.equal(run.trace.claims,0);
    assert.deepEqual(run.trace.storage,[]);
});

test("a missing, changed, unrelated or framed client cannot request an early library upgrade",async()=>{
    const source = {type:"window",id:"entry",url:absolute("library/"),frameType:"top-level"};
    const run = runtime({registration:{waiting:{state:"installed"}},uncontrolled:[source]});
    await run.dispatch("install");
    for (const other of [null,{}, {...source,id:""}, {...source,type:"worker"}, {...source,frameType:"nested"},
        {...source,url:absolute("")}, {...source,url:absolute("library/private")},
        {...source,url:"https://other.example/Anime/library/"}, {...source,id:"closed"}]) {
        assert.equal(await requestRoom(run,other),"unavailable");
        assert.equal(await requestRoom(run,other,"REPAIR_LIBRARY_ENTRY"),"unavailable");
    }
    run.options.uncontrolled = [{...source,url:absolute("index.html")}];
    assert.equal(await requestRoom(run,source),"unavailable");
    assert.equal(run.trace.skips,0);
    assert.equal(run.trace.claims,0);
    assert.deepEqual(run.trace.storage,[]);
});

test("the library launcher checks an old registration even when this navigation has no controller",async()=>{
    const {MessageChannel} = require("node:worker_threads");
    const html = fs.readFileSync(path.join(root,"library/index.html"),"utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/u)[1];
    const notice = {}, retry = { addEventListener(name,fn) { this[name]=fn; } };
    const routes = [];
    const registration = { scope:base,active:{scriptURL:absolute("sw.js?v=old")},update:async()=>{} };
    const worker = {
        scriptURL:absolute("sw.js?v=old"),state:"installed",
        postMessage(data,[port]) {
            if (data.type === "OPEN_LIBRARY_ENTRY") {
                if (!allowed) return port.postMessage("other-page");
                registration.waiting=null;
                registration.active=worker;
                worker.state="activated";
                return port.postMessage("activating");
            }
            port.postMessage({verified:true,libraryEntry:true});
        }
    };
    let allowed=false;
    registration.waiting=worker;
    await vm.runInNewContext(script,{
        document:{querySelector:name=>name==="button"?retry:notice},
        navigator:{serviceWorker:{controller:null,getRegistration:async()=>registration}},
        location:{href:absolute("library/"),replace:url=>routes.push(url.href)},
        URL,MessageChannel,setTimeout,clearTimeout,AbortController
    });
    assert.equal(retry.hidden,false);
    assert.match(notice.textContent,/請先儲存並關閉/u);
    assert.deepEqual(routes,[]);
    allowed=true;
    await retry.click();
    assert.deepEqual(routes,[absolute("library/")]);

    const calls=[];
    let verified=false;
    worker.postMessage=({type},[port])=>{
        calls.push(type);
        if (type==="REPAIR_LIBRARY_ENTRY") return port.postMessage("ready");
        port.postMessage({verified:verified && calls.length===3,libraryEntry:true});
    };
    for (verified of [false,true]) {
        calls.length=0;
        await retry.click();
        assert.deepEqual(calls,["GET_ACTIVE_SHELL_AUDIT","REPAIR_LIBRARY_ENTRY","GET_ACTIVE_SHELL_AUDIT"]);
        assert.equal(routes.length,verified?2:1);
    }
    assert.equal(routes[1],absolute("#library"));
});

test("the root bootstrap starts only the current immutable release", () => {
    const run = runtime();
    assert.equal(run.config.CACHE_VERSION, VERSION);
    const entry = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const html = shellText("index.html");
    assert.ok(entry.includes(`name="anime-startup-release" content="${RELEASE}"`));
    assert.doesNotMatch(entry,/currently-watching-1|localStorage|indexedDB/u);
    for (const file of ["v11-core.js", "v11-ui.js", "cross-media.js", "spotify-themes.js", "v11-styles.css"]) {
        assert.ok(!entry.includes(file), file + " must only run in the controlled app");
        assert.ok(html.includes(release + file), file);
        assert.ok(run.config.shellFiles.includes(file));
    }
    assert.match(html, /href="manifest\.webmanifest"/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8")).start_url, "./index.html");
});

test("staging waits for outstanding writes before publishing or discarding a cache", { timeout:5000 }, async () => {
    for (const fail of [false, true]) {
        const held = Promise.withResolvers();
        const started = Promise.withResolvers();
        let writes = 0, marked = false;
        const run = runtime({
            beforePut:async url => {
                if (url.endsWith("/.shell-ready")) { marked = true; return; }
                const number = ++writes;
                if (writes === run.config.shellFiles.length) started.resolve();
                if (number === 1) await held.promise;
                if (number === 2 && fail) throw Error("Storage interrupted");
            }
        });
        const install = run.dispatch("install");
        await started.promise;
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(marked,false);
        assert.deepEqual(run.trace.deleted,[]);
        held.resolve();
        if (fail) {
            await assert.rejects(install,/Storage interrupted/);
            assert.equal(marked,false);
            assert.equal(run.trace.deleted.length,1);
            assert.equal(run.shells().length,0);
        } else {
            await install;
            assert.equal(marked,true);
            assert.equal(run.shells().length,1);
        }
        assert.deepEqual(run.storedUserData,run.originalUserData);
    }
});

test("the active Worker attests exact cache bytes and exposes a mixed payload without repairing it during the audit", async () => {
    const run = runtime();
    await run.dispatch("install");
    const readReport = async () => {
        let result;
        await run.dispatch("message", {
            data:{type:"GET_ACTIVE_SHELL_AUDIT"}, ports:[{postMessage(report) { result = report; }}]
        });
        return result;
    };
    const original = await readReport();
    assert.equal(original.release, RELEASE);
    assert.equal(original.cacheVersion, VERSION);
    assert.equal(original.verified, true);
    assert.equal(original.assets.length, run.config.shellFiles.length);
    for (const asset of original.assets) {
        assert.equal(asset.sha256, asset.expectedSha256);
        if (!asset.file.endsWith(".js")) continue;
        const integrity = "sha256-" + Buffer.from(asset.sha256,"hex").toString("base64");
        assert.ok(shellText("index.html").includes(`src="${release}${asset.file}" integrity="${integrity}"`));
    }
    const downloads = run.trace.requests.length;
    run.seed(run.shells()[0], release + "v11-ui.js", "/* stale audit test */", {"Content-Type":"text/javascript"});
    const afterMutation = await readReport();
    assert.equal(afterMutation.verified, false);
    const changed = afterMutation.assets.find(asset => asset.file === "v11-ui.js");
    assert.notEqual(changed.sha256, changed.expectedSha256);
    assert.equal(run.trace.requests.length, downloads);
    assert.deepEqual(run.storedUserData, run.originalUserData);
});

test("a UTF-8 BOM and CRLF transfer are cached as the exact SRI-verified shell bytes", async () => {
    const run = runtime({ bodyOverride:url => url.startsWith(absolute(release))
        ? "\uFEFF" + shellText(releaseFile(url)).replace(/\n/g, "\r\n") : undefined });
    await run.dispatch("install");
    let audit;
    await run.dispatch("message", {
        data:{type:"GET_ACTIVE_SHELL_AUDIT"}, ports:[{postMessage(report) { audit = report; }}]
    });
    assert.equal(audit.verified,true);
    const response = (await run.fetch(release + "v11-core.js")).response;
    assert.equal(Buffer.from(await response.arrayBuffer()).toString("utf8"),shellText("v11-core.js"));
});

test("an original-query worker installs the verified release without replacing live legacy documents", async () => {
    const run = runtime();
    run.seed(LEGACY, "./index.html", "LEGACY");
    await run.dispatch("install");
    await run.dispatch("activate");
    assert.equal(run.trace.skips, 0);
    assert.equal(run.trace.claims, 0);
    assert.deepEqual(run.trace.deleted, []);
    assert.equal(run.trace.requests.length, run.config.shellFiles.length);
    assert.ok(run.trace.requests.every(item => item.url.startsWith(absolute(release)) && item.cache === "no-store" && item.redirect === "error"));
    assert.equal(run.shells().length, 1);
    const cache = await run.open(run.shells()[0]);
    assert.ok(await cache.match(run.config.READY_URL));
    for (const file of run.config.shellFiles) assert.equal(await (await cache.match(release + file)).text(), shellText(file));
    assert.equal(await (await (await run.open(LEGACY)).match("./index.html")).text(), "LEGACY");
});

for (const failure of ["network", "http", "old-response", "mime", "quota-mid-write", "quota-at-marker"]) {
    test(`a failed ${failure} direct install leaves the legacy offline shell unchanged`, async () => {
        const isCore = url => url.endsWith("/v11-core.js");
        const options = {
            network:{ failUrl:isCore },
            http:{ badUrl:isCore },
            "old-response":{ bodyOverride:url => isCore(url) ? "LEGACY JS under new URL" : undefined },
            mime:{ mimeOverride:url => isCore(url) ? "text/html" : undefined },
            "quota-mid-write":{ quota:(_name,url) => isCore(url) },
            "quota-at-marker":{ quota:(_name,url) => url.endsWith("/.shell-ready") }
        }[failure];
        const run = runtime(options);
        run.seed(LEGACY, "./index.html", "LEGACY HTML");
        run.seed(LEGACY, "./v11-core.js?v=currently-watching-1", "LEGACY CORE");
        run.seed("other-app", "./index.html", "FOREIGN HTML");
        const legacyBefore = [...run.stores.get(LEGACY)];
        await assert.rejects(run.dispatch("install"));
        assert.equal(run.shells().length, 0);
        assert.equal(run.trace.skips, 0);
        assert.equal(run.trace.claims, 0);
        assert.deepEqual([...run.stores.get(LEGACY)], legacyBefore);
        assert.ok(run.stores.has("other-app"));
        assert.ok(run.trace.deleted.every(name => name.startsWith(run.config.SHELL_CACHE_PREFIX)));
    });
}

test("the verified shell starts at both canonical URLs and reopens offline with exact-version resources", async () => {
    const run = runtime();
    await run.dispatch("install");
    run.options.offline = true;
    for (const route of ["./", "index.html?view=installed"]) {
        assert.equal(await (await run.fetch(route, "navigate")).response.text(), shellText("index.html"));
    }
    for (const file of run.config.shellFiles.filter(file => file !== "index.html")) {
        assert.equal(await (await run.fetch(release + file)).response.text(), shellText(file));
    }
    assert.equal((await run.fetch(release + "v11-core.js?wrong-version=1")).response.status, 503);
    const external = await run.fetch(release + "index.html", "navigate");
    assert.equal(external.response.headers.get("Location"), base);
    assert.equal(run.trace.requests.length, run.config.shellFiles.length);
    assert.equal(run.trace.globalMatches, 0);
});

test("parallel online navigations repair an evicted asset with one complete validated download", async () => {
    const run = runtime();
    await run.dispatch("install");
    const original = run.shells()[0];
    run.stores.get(original).delete(absolute(release + "v11-core.js"));
    run.options.offline = true;
    assert.equal((await run.fetch("./", "navigate")).response.status, 503);
    run.options.offline = false;
    const calls = run.trace.requests.length;
    const [first, second] = await Promise.all([run.fetch("./", "navigate"), run.fetch("./index.html", "navigate")]);
    assert.equal(await first.response.text(), shellText("index.html"));
    assert.equal(await second.response.text(), shellText("index.html"));
    assert.equal(run.trace.requests.length - calls, run.config.shellFiles.length);
    assert.equal(run.shells().length, 2);
    run.options.offline = true;
    assert.equal(await (await run.fetch("./", "navigate")).response.text(), shellText("index.html"));
    assert.equal(await (await run.fetch(release + "v11-core.js")).response.text(), shellText("v11-core.js"));
});

test("wrong-release and quota-failed repairs leave previous caches and events available for a later repair", async () => {
    const run = runtime();
    await run.dispatch("install");
    const original = run.shells()[0];
    run.stores.get(original).delete(absolute(release + "v11-core.js"));
    run.seed(LEGACY, "events.json", eventFeed("legacy cached"));
    run.seed("other-app", release + "v11-core.js", "FOREIGN CORE");
    const before = [...run.stores.get(original)];
    run.options.bodyOverride = url => url.endsWith("/v11-core.js") ? "OLD CORE" : undefined;
    assert.equal((await run.fetch("./", "navigate")).response.status, 503);
    run.options.bodyOverride = undefined;
    run.options.quota = (_name,url) => url.endsWith("/.shell-ready");
    assert.equal((await run.fetch("./", "navigate")).response.status, 503);
    assert.deepEqual([...run.stores.get(original)], before);
    assert.equal(run.shells().length, 1);
    assert.ok(run.stores.has("other-app"));
    assert.equal(run.trace.globalMatches, 0);
    run.options.offline = true;
    assert.equal(await (await run.fetch("./events.json?t=3")).response.text(), eventFeed("legacy cached"));
    run.options.offline = false;
    run.options.quota = undefined;
    assert.equal(await (await run.fetch("./", "navigate")).response.text(), shellText("index.html"));
});

test("legacy event snapshots survive update and are superseded only by valid online events", async () => {
    const run = runtime();
    run.seed(LEGACY, "./events.json?kind=upcoming", eventFeed("legacy"));
    run.seed("other-app", "./events.json?kind=archive", eventFeed("foreign"));
    await run.dispatch("install");
    await run.dispatch("activate");
    run.options.offline = true;
    const events = timestamp => run.fetch(`./events.json?t=${timestamp}&kind=upcoming`);
    assert.equal(await (await events(1)).response.text(), eventFeed("legacy"));
    await assert.rejects(run.fetch("./events.json?t=2&kind=archive"));
    run.options.offline = false;
    run.options.bodyOverride = url => url.includes("events.json") ? "<html>HTML is not an event feed</html>" : undefined;
    assert.equal(await (await events(3)).response.text(), eventFeed("legacy"));
    run.options.bodyOverride = undefined;
    const fresh = await (await events(4)).response.text();
    assert.equal(fresh, eventFeed("synthetic current"));
    assert.deepEqual(run.trace.requests.at(-1), { url:absolute("./events.json?t=4&kind=upcoming"), cache:"no-store", redirect:undefined });
    run.options.offline = true;
    assert.equal(await (await events(5)).response.text(), fresh);
    assert.equal(run.trace.globalMatches, 0);
});

test("a full runtime cache does not suppress valid online events or remove previous offline events", async () => {
    const run = runtime({ quota:() => true });
    run.seed(LEGACY, "./events.json", eventFeed("legacy"));
    assert.equal((await run.fetch("./events.json?t=1")).response.status, 200);
    run.options.offline = true;
    assert.equal(await (await run.fetch("./events.json?t=2")).response.text(), eventFeed("legacy"));
});

test("malformed event feeds do not overwrite cache or get served when already cached", async () => {
    const run = runtime();
    const runtimeCache = run.config.DATA_CACHE;
    const key = "./events.json";
    const broken = '{"events":{"error":"upstream failure"},"archive":[]}';
    run.options.bodyOverride = () => broken;
    assert.equal((await run.fetch(key)).response.status, 502);
    run.seed(runtimeCache,key,eventFeed("current"));
    const onlineFallback = (await run.fetch(key)).response;
    assert.equal(onlineFallback.headers.get("X-Anime-Event-Fallback"),"invalid-feed");
    assert.equal(await onlineFallback.text(),eventFeed("current"));
    assert.equal(await (await (await run.open(runtimeCache)).match(key)).text(),eventFeed("current"));

    run.seed(runtimeCache,key,broken);
    run.seed(LEGACY,key,eventFeed("legacy"));
    run.options.offline = true;
    const offlineFallback = (await run.fetch(key)).response;
    assert.equal(offlineFallback.headers.get("X-Anime-Event-Fallback"),"unavailable");
    assert.equal(await offlineFallback.text(),eventFeed("legacy"));
    assert.equal(await (await (await run.open(runtimeCache)).match(key)).text(),broken);
    assert.deepEqual(run.trace.deleted,[]);
});

test("the worker fails closed for uncontrolled legacy app windows", async () => {
    const client = { id:"new", url:base };
    const run = runtime({ controlled:[client] });
    assert.deepEqual(await run.storageCheck("new"), { type:"ANIME_SW_STORAGE_CLIENTS", release:RELEASE, safe:true });
    run.options.uncontrolled = [{ id:"legacy", url:base + "index.html" }];
    assert.equal((await run.storageCheck("new")).safe, false);
    assert.equal((await run.storageCheck("legacy")).safe, false);
    run.options.uncontrolled = [{ id:"another-app", url:"https://isolated.example/Other/" }];
    assert.equal((await run.storageCheck("new")).safe, true);
});

test("authentication, Supabase, provider APIs and non-GET requests stay outside the worker", async () => {
    const run = runtime();
    for (const request of ["https://synthetic.supabase.co/rest/v1/progress", "https://api.jikan.moe/v4/anime/1", "https://api.animethemes.moe/anime/1", "./sync-api/status", "./spotify-worker/token", "../Other/events.json"]) {
        assert.equal((await run.fetch(request)).responded, false);
    }
    assert.equal((await run.fetch("./index.html", "navigate", "POST")).responded, false);
    assert.equal(run.trace.requests.length, 0);
});

test("install, update and offline reads preserve original raw synthetic user data", async () => {
    const run = runtime();
    run.seed(LEGACY, "./index.html", "LEGACY");
    await run.dispatch("install");
    await run.dispatch("activate");
    run.options.offline = true;
    await run.fetch("./", "navigate");
    assert.deepEqual(run.storedUserData, run.originalUserData);
    assert.deepEqual(run.trace.storage, []);
});

function registeredWorker(options = {}) {
    const ui = shellText("v11-ui.js");
    const start = ui.indexOf("    function registerAppServiceWorker()");
    const end = ui.indexOf("    function wireStaticControls()", start);
    assert.ok(start >= 0 && end > start);
    const listeners = new Map(), registrations = [], session = new Map(), trace = { reloads:0, updates:0, messages:[], storage:[] };
    const worker = { scriptURL:base+"sw.js?v="+(options.existingRelease || RELEASE), postMessage:value => trace.messages.push(value) };
    const registration = { scope:options.scope || base, active:worker, addEventListener:() => {}, update:async () => { trace.updates++; } };
    const context = vm.createContext({
        window:{ __ANIME_STARTUP_STORAGE__:{ recoveryPending:!!options.recovery } },
        URL,
        navigator:{ serviceWorker:{ controller:worker, addEventListener:(name, handler) => listeners.set(name, handler),
            getRegistration:async () => options.existingRelease ? registration : undefined,
            register:async (url, settings) => { registrations.push({ url, settings }); return registration; } } },
        document:{ baseURI:base, documentElement:{ dataset:{} } }, location:{ reload:() => { trace.reloads++; } },
        sessionStorage:{ getItem:key => session.get(key) ?? null, setItem:(key, value) => session.set(key, String(value)) },
        localStorage:{ setItem:() => trace.storage.push("write"), clear:() => trace.storage.push("clear") },
        showToast:() => {}, console
    });
    vm.runInContext(ui.slice(start, end), context);
    context.registerAppServiceWorker();
    return { context, listeners, registrations, session, trace,
        settle:async () => { await new Promise(resolve => setImmediate(resolve)); } };
}

test("registration uses the new worker URL, fresh update checks and one reload per release", async () => {
    const run = registeredWorker();
    await run.settle();
    assert.equal(run.registrations[0].url, `./sw.js?v=${RELEASE}`);
    assert.equal(run.registrations[0].settings?.updateViaCache, "none");
    assert.equal(run.trace.updates, 1);
    run.session.set("anime_tracker_sw_reload_version", "theme-songs-native-title-1");
    run.listeners.get("controllerchange")();
    run.listeners.get("controllerchange")();
    assert.equal(run.trace.reloads, 1);
    assert.equal(run.session.get("anime_tracker_sw_reload_version"), RELEASE);
    assert.deepEqual(run.trace.storage, []);
});

test("an original legacy registration is reused even when its original script query is older", async () => {
    const run = registeredWorker({ existingRelease:"currently-watching-1" });
    await run.settle();
    assert.equal(run.registrations.length, 0);
    assert.equal(run.trace.updates, 1);
});

test("registration does not update an unrelated parent scope worker", async () => {
    const run = registeredWorker({ existingRelease:"other-app", scope:"https://isolated.example/" });
    await run.settle();
    assert.equal(run.registrations.length, 1);
    assert.equal(run.registrations[0].url, `./sw.js?v=${RELEASE}`);
});

test("a controller update keeps a recovery-pending original-data view open", async () => {
    const run = registeredWorker({ recovery:true });
    await run.settle();
    run.listeners.get("controllerchange")();
    assert.equal(run.trace.reloads, 0);
    assert.equal(run.session.size, 0);
    assert.deepEqual(run.trace.storage, []);
});
