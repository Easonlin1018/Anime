"use strict";

const assert = require("node:assert/strict");
const { execFile, execFileSync, spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");
const previewWorktree = process.env.ANIME_SAFARI_PREVIEW_WORKTREE || path.resolve(__dirname,"../..");
const { buildPreview, respond } = require(path.resolve(previewWorktree,"tools/integration-preview/serve.cjs"));
const { runNativeSync } = require("../ios-pwa/safari-sync.cjs");
const { backup, expected, groups } = require("./fixtures/series-category-audit.cjs");
const { assertProductionColdStart, observeProductionEntry, productionEntryEvidence, usesProductionEntry } = require("../ios-pwa/production-entry.cjs");
const { publication, sequel, studioResponses, withAnimeSourceEvidence } = require("./ios-library-studio-fixture.cjs");

const hosted = "https://anime-series-storage-qa.belovedquail1.chatgpt.site";
const hostedV7 = "6a102a42fb0a4194acba6a6fec389c6490dd86fc";
const hostedRelease = "series-storage-integration-7";
const appPath = "/Anime/";
const libraryPath = appPath + "library/";
const driverOrigin = "http://127.0.0.1:4444";
const target = process.env.ANIME_SAFARI_TARGET ?? "candidate";
const evidencePath = target === "hosted-v7" ? "test-results/ios-safari-hosted-v7" : "test-results/ios-safari";
const evidence = path.resolve(process.env.ANIME_SAFARI_RESULTS || evidencePath);
const report = { target, status:"failed", checks:[], interactions:[], screenshots:[] };
const execFileAsync = promisify(execFile);
const nav = page => `nav [data-v11-page="${page}"]`;
const progress = "#v11-currently-list [data-progress-action=increment][data-anime-id=category-audit-b-2]";
const watchedId = "category-audit-b-2";
const includesLibraryStudio = version => version === 44 || version >= 46;

function run(command, args, timeout = 45_000) {
    try {
        return execFileSync(command,args,{
            encoding:"utf8", timeout, killSignal:"SIGKILL", maxBuffer:4*1024*1024
        }).trim();
    } catch (error) {
        error.message = `${[command,...args.slice(0,2)].join(" ")}: ${error.message}`;
        throw error;
    }
}

async function waitFor(description, operation, timeout = 25_000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = await operation();
        if (result) return result;
        await delay(300);
    }
    throw Error("Timed out waiting for " + description);
}

async function webdriver(command, method = "GET", body, timeout = 60_000) {
    // safaridriver may close an idle socket while its remote iOS app starts.
    // Keep each command on a fresh HTTP connection and do not replay a write.
    const options = { method, headers:{ Connection:"close" }, signal:AbortSignal.timeout(timeout) };
    if (body !== undefined) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }
    let response, value;
    try {
        response = await fetch(driverOrigin + command,options);
        ({ value } = await response.json());
    } catch (error) {
        const cause = error.cause?.code || error.code || error.name;
        throw new Error(`${method} ${command} did not return a WebDriver response: ${error.message} (${cause})`,{ cause:error });
    }
    if (!response.ok || value?.error) {
        throw Error(`${method} ${command}: ${value?.error || response.status}: ${value?.message || ""}`);
    }
    return value;
}

class Safari {
    constructor(id) { this.id = id; }

    command(command, method, body, timeout) {
        return webdriver(`/session/${this.id}${command}`,method,body,timeout);
    }

    navigate(url) { return this.command("/url","POST",{url}); }

    js(script, ...args) { return this.command("/execute/sync","POST",{script,args}); }

    asyncJs(fn, ...args) {
        return this.command("/execute/async","POST",{
            script:`const done = arguments[arguments.length - 1];
                Promise.resolve().then(() => (${fn})(...Array.from(arguments).slice(0,-1)))
                    .then(value => done({value}), error => done({error:String(error)}));`,
            args
        }).then(result => {
            if (result.error) throw Error(result.error);
            return result.value;
        });
    }

    async element(selector) {
        const element = await this.command("/element","POST",{ using:"css selector", value:selector });
        const id = element["element-6066-11e4-a52e-4f735466cecf"];
        assert.ok(id, "Expected a W3C element for " + selector);
        return "/element/" + id;
    }

    async click(selector) {
        const url = await this.js(`
            const node = document.querySelector(arguments[0]);
            if (!node) throw Error("Missing control: " + arguments[0]);
            node.scrollIntoView({block:"center",behavior:"instant"});
            window.simSafariClick = null;
            node.addEventListener("click",event => {
                window.simSafariClick = event.isTrusted ? "trusted" : "untrusted";
            },{once:true,capture:true});
            return location.href;
        `,selector);
        const received = () => this.js("return location.href !== arguments[0] ? 'navigated' : window.simSafariClick;",url);
        const position = () => this.js(`
            const node = document.querySelector(arguments[0]);
            const rect = node?.getBoundingClientRect();
            if (!rect || !rect.width || !rect.height) return null;
            const x = rect.left + rect.width/2, y = rect.top + rect.height/2;
            return {x,y,hit:node.contains(document.elementFromPoint(x,y)),
                scale:window.visualViewport?.scale || 1,selected:window.getSelection()?.isCollapsed===false};
        `,selector);
        // The watching list restores its position just after switching tabs.
        // Prevent a moving card from sending an increment tap to plain text.
        if (selector === progress) {
            let last;
            await waitFor("visible, stationary progress button",async()=>{
                const now = await position();
                if (now && !now.hit && !last?.hit) {
                    await this.js('document.querySelector(arguments[0])?.scrollIntoView({block:"center",behavior:"instant"});',selector);
                }
                const same = now?.hit && last?.hit && Math.abs(now.x-last.x)<1 && Math.abs(now.y-last.y)<1;
                last = now;
                return same;
            },5000);
            report.progressBefore = last;
        }
        const element = await this.element(selector);
        // On a fresh iOS 26 device a native Safari tip can consume the first
        // click. Retry only while the target has received no click.
        for (let attempt = 1; attempt <= 3; attempt++) {
            await this.command(element + "/click","POST",{});
            let activation = await received();
            // Consecutive unacknowledged WebDriver commands can be tens of ms
            // apart. Let iOS finish its gesture and check for a late click
            // before retrying, including before the existing DOM fallback.
            if (!activation) {
                await delay(650);
                activation = await received();
            }
            if (activation) {
                report.interactions.push({ selector, method:"WebDriver click", activation, attempts:attempt });
                return;
            }
            const point = await position();
            (report.missedTaps ??= []).push({selector,attempt,point});
            if (selector === progress && (!point?.hit || point.scale > 1.01 || point.selected)) {
                throw Error("Progress tap missed or changed the viewport: " + JSON.stringify(point));
            }
            console.log(`Safari did not deliver click ${attempt} to ${selector}`);
        }
        console.log("Operating control through the page DOM after unconfirmed WebDriver clicks: " + selector);
        await this.domClick(selector,"no WebDriver click reached control after three attempts",selector === progress);
    }

    async domClick(selector, reason, verifyHitTarget = false) {
        // Navigation restores scroll on the next frame. Only retry a blocked
        // hit test, never a click or an unacknowledged WebDriver command.
        const blocked = [];
        for (let attempt = 0; attempt < 6; attempt++) {
            const obstruction = await this.js(`
                const node = document.querySelector(arguments[0]);
                if (!node || node.disabled || !node.getClientRects().length) throw Error("Inactive control: " + arguments[0]);
                if (arguments[1]) {
                    const rect = node.getBoundingClientRect();
                    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
                    const hit = document.elementFromPoint(x,y);
                    if (!node.contains(hit)) {
                        node.scrollIntoView({block:arguments[2],behavior:"instant"});
                        return {x,y,hit:hit?.tagName || null,id:hit?.id || null};
                    }
                }
                node.click();
                return null;
            `,selector,verifyHitTarget,attempt < 3 ? "center" : "end");
            if (!obstruction) {
                report.interactions.push({ selector, method:"DOM click", reason, blocked });
                return;
            }
            blocked.push(obstruction);
            await delay(250);
        }
        throw Error("Obstructed control: " + selector + " " + JSON.stringify(blocked));
    }

    async enterSearchFixture(selector, value) {
        // The iOS soft keyboard can stall this remote session during or immediately
        // after Unicode send-keys. Supply fixture text through the visible input.
        await this.js(`
            const input = document.querySelector(arguments[0]);
            if (!input || input.disabled || !input.getClientRects().length) throw Error("Inactive input: " + arguments[0]);
            input.value = arguments[1];
            input.dispatchEvent(new Event("input",{bubbles:true}));
        `,selector,value);
        report.interactions.push({ selector, method:"DOM input event", reason:"avoid stalling the iOS WebDriver session with the soft keyboard" });
    }

    text(selector) { return this.js("return document.querySelector(arguments[0])?.textContent || '';",selector); }
}

async function iphoneSimulator() {
    const args = ["simctl","list","devices","available","--json"];
    let inventory;
    console.log("Waiting for CoreSimulator to list available iOS runtimes");
    try { inventory = run("xcrun",args,120_000); }
    catch (error) {
        if (error.code !== "ETIMEDOUT") throw error;
        report.inventoryRetry = "The first CoreSimulator inventory command timed out after 120 seconds";
        saveReport();
        console.warn(report.inventoryRetry);
        await delay(3000);
        inventory = run("xcrun",args,90_000);
    }
    writeFileSync(path.join(evidence,"simulators.json"),inventory);
    const runtimes = Object.entries(JSON.parse(inventory).devices)
        .filter(([name]) => name.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-"))
        .sort(([left],[right]) => right.localeCompare(left,"en",{numeric:true}));
    const deviceName = process.env.ANIME_SIMULATOR_NAME || "iPhone 17";
    const requiredIOS = process.env.ANIME_SIMULATOR_IOS;
    for (const [runtime, devices] of runtimes) {
        if (requiredIOS && !runtime.endsWith("iOS-" + requiredIOS.replaceAll(".","-"))) continue;
        const device = devices.find(entry => entry.isAvailable && entry.name === deviceName);
        if (device) return { runtime, ...device };
    }
    throw Error("No available iOS Simulator named " + deviceName + (requiredIOS ? " on iOS " + requiredIOS : ""));
}

function assertScreenshotPng(bytes) {
    assert.ok(bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")) &&
        bytes.subarray(-12).equals(Buffer.from("0000000049454e44ae426082","hex")), "Expected a complete screenshot PNG");
}

async function screenshot(safari, label) {
    const output = path.join(evidence,label + ".png");
    const pending = path.join(evidence,label + ".pending.png");
    const capture = { label, errors:[] };
    report.screenshots.push(capture);
    async function nativeCapture() {
        try {
            await execFileAsync("xcrun",["simctl","io",report.simulator.udid,"screenshot",pending],{
                timeout:8_000, killSignal:"SIGKILL"
            });
            assertScreenshotPng(readFileSync(pending));
            renameSync(pending,output);
            capture.transport = "simctl";
        } finally {
            rmSync(pending,{force:true});
        }
    }
    let nativeError;
    try {
        await nativeCapture();
        return;
    } catch (error) {
        nativeError = error;
        capture.errors.push({ transport:"simctl", message:error.killed ? "Screenshot terminated (8 second limit)" : error.message });
        console.warn(`${label}: simctl capture failed: ${capture.errors[0].message}`);
    }
    if (!safari) throw nativeError;
    try {
        const encoded = await safari.command("/screenshot","GET",undefined,15_000);
        assert.equal(typeof encoded,"string","Expected a base64 WebDriver screenshot");
        const bytes = Buffer.from(encoded,"base64");
        assertScreenshotPng(bytes);
        writeFileSync(output,bytes);
        capture.transport = "WebDriver viewport";
    } catch (error) {
        capture.errors.push({ transport:"WebDriver viewport", message:error.message });
        // On busy hosts the next native capture can recover once the driver
        // times out. Stay on the same screen and still require a complete PNG.
        if (nativeError.killed && /timeout/i.test(error.message)) {
            await nativeCapture();
            return;
        }
        throw new Error(`${label}: WebDriver screenshot after simctl capture failure: ${error.message}`,{cause:error});
    }
}

async function check(name, operation) {
    const result = { name, status:"failed" };
    report.checks.push(result);
    saveReport();
    console.log("Running " + name);
    const start = Date.now();
    const details = await operation();
    if (details !== undefined) result.details = details;
    result.status = "passed";
    result.elapsedMs = Date.now() - start;
    saveReport();
    console.log(`Passed ${name} (${result.elapsedMs}ms)`);
}

function saveReport() {
    writeFileSync(path.join(evidence,"safari-report.json"),JSON.stringify(report,null,2) + "\n");
}

async function verifyHttp(origin, sha, release, productionEntry) {
    for (const route of ["/",appPath,appPath + "sw.js"]) {
        const response = await fetch(origin + route,{
            redirect:"error", signal:AbortSignal.timeout(10_000)
        });
        assert.equal(response.status,200,route);
        assert.equal(response.headers.get("x-anime-preview-commit"),sha,route);
        assert.equal(response.headers.get("x-anime-preview-release"),release,route);
        const body = await response.arrayBuffer();
        if (route === productionEntry?.pathname) {
            assert.equal(createHash("sha256").update(Buffer.from(body)).digest("hex"),productionEntry.rootSha256);
        }
    }
}

async function appReady(safari, origin, sha, release, pathname = appPath) {
    await waitFor("controlled MobileSafari App",() => safari.js(
        "return Boolean(window.animeUiReady && window.AnimeLiveCategoryAudit && navigator.serviceWorker.controller);"
    ),45_000);
    const verified = await safari.asyncJs(async () => {
        await window.animeUiReady;
        return window.AnimeLiveCategoryAudit.version();
    });
    assert.equal(verified.revision,sha);
    assert.equal(verified.shell,release);
    assert.equal(verified.ui,release);
    assert.equal(verified.registration.active,"activated");
    assert.equal(verified.verified,true,JSON.stringify(verified.errors));
    assert.ok(verified.assets.length > 0 && verified.assets.every(asset => asset.status === "verified"));
    assert.deepEqual(await safari.asyncJs(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return { scope:registration.scope, path:location.pathname };
    }),{ scope:origin + appPath, path:pathname });
    return verified;
}

async function openPreview(safari, origin, sha, release, productionEntry) {
    await verifyHttp(origin,sha,release,productionEntry);
    console.log("Opening " + origin + " in MobileSafari");
    if (productionEntry) {
        const pageUrl = origin + productionEntry.pathname;
        try {
            await safari.navigate(pageUrl);
        } catch (error) {
            if (!/\/url: timeout:/u.test(error.message) || productionEntry.firstSafariPath !== productionEntry.pathname) throw error;
            // The production bootstrap can reload before WebDriver confirms the first navigation.
            productionEntry.navigationTimeout = error.message;
        }
        const verified = await appReady(safari,origin,sha,release);
        assertProductionColdStart(productionEntry);
        return verified;
    }
    const pageUrl = origin + "/";
    const readyScript = `
        const prepare = document.querySelector("#prepare");
        return location.href === arguments[0] && document.readyState !== "loading"
            && !!prepare?.getClientRects().length && !prepare.disabled && getComputedStyle(prepare).visibility === "visible";
    `;
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            await safari.navigate(pageUrl);
            break;
        } catch (error) {
            if (!/\/url: timeout:/u.test(error.message)) throw error;
            // MobileSafari can render the initializer before confirming navigation to WebDriver.
            report.previewNavigationRetry ??= error.message;
            const recovery = { pageUrl, attempt, error:error.message };
            (report.previewNavigationTimeouts ??= []).push(recovery);
            try {
                recovery.pageReady = await safari.command("/execute/sync","POST",{script:readyScript,args:[pageUrl]},8_000);
            } catch (probeError) {
                recovery.probeError = probeError.message;
            }
            saveReport();
            if (recovery.pageReady) break;
            if (attempt === 2) throw error;
        }
    }
    await waitFor("preview document and prepare control",() => safari.js(readyScript,pageUrl));
    await safari.click("#prepare");
    await waitFor("offline shell preparation",async () =>
        (await safari.text("#status")).includes("離線資源已就緒"),55_000)
        .catch(async error => { throw Error(error.message + ": " + await safari.text("#status")); });
    await safari.click("#open-app");
    console.log("Verifying active controller and cached asset hashes in MobileSafari");
    return appReady(safari,origin,sha,release);
}

async function chooseImport(safari, contents) {
    // Exercise the app's real FileReader and confirmation flow. This supplies
    // the synthetic file to the input instead of using the system Files picker.
    await safari.js(`
        const input = document.querySelector("#v11-import-file");
        const transfer = new DataTransfer();
        transfer.items.add(new File([arguments[0]],"simulator-synthetic.json",{type:"application/json"}));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change",{bubbles:true}));
    `,contents);
}

async function importBackup(safari, source = backup, fixtureMergeReason = "") {
    await chooseImport(safari,JSON.stringify(source));
    await waitFor("import preview",() => safari.js("return !document.querySelector('#v11-import-modal').hidden;"));
    assert.match(await safari.text("#v11-import-preview"),/版本：11/u);
    const merge = '[data-import-mode="merge"]';
    if (fixtureMergeReason) {
        await safari.domClick(merge,fixtureMergeReason);
    } else {
        await safari.click(merge);
    }
    await waitFor("import commit",() => safari.js(`return document.querySelector("#v11-import-modal").hidden
        && document.querySelector("#toast-msg").textContent.includes("匯入完成");`),45_000);
    // The import confirmation can overlap the next tab or shelf shortcut.
    await waitFor("import confirmation cleared",() => safari.js(`
        return !document.querySelector("#toast-box").getClientRects().length;
    `),10_000);
}

async function storage(safari) {
    return safari.asyncJs(async () => {
        const core = window.AnimeTrackerV11;
        const raw = localStorage.getItem(core.STORAGE_KEY);
        const history = localStorage.getItem(core.HISTORY_KEY);
        const keys = await window.animeStorageVault.keys();
        return { raw, history, keys:keys.filter(key => key.startsWith("point:")).sort() };
    });
}

async function detectPageErrors(safari) {
    await safari.js(`
        window.simSafariErrors = [];
        window.addEventListener("error",event => { if (event.message) window.simSafariErrors.push(event.message); });
        window.addEventListener("unhandledrejection",event => window.simSafariErrors.push(String(event.reason)));
    `);
}

function capacityFixture(snapshot) {
    const createdAt = "2025-06-01T00:00:00.000Z";
    const imported = JSON.parse(snapshot.raw);
    const history = JSON.parse(snapshot.history);
    const active = imported.filter(row => row.category !== "_deleted" && !row.deletedAt);
    const rows = Array.from({length:400 - active.length},(_,index) => ({
        id:`sim-capacity-${index}`, title:`模擬器容量作品 ${index + 1}`,
        category:"backlog", categorySource:"manual", categoryManuallyEdited:true,
        episodes:12, watched:0, note:`合成容量筆記 ${index + 1}`, rating:7,
        createdAt, updatedAt:createdAt
    }));
    const records = Array.from({length:4000 - history.length},(_,index) => ({
        id:`sim-capacity-history-${index}`, animeId:rows[index % rows.length].id,
        episode:(index % 12) + 1, delta:1, at:createdAt, type:"normal"
    }));
    return {schemaVersion:11, anime_list_v8_8:rows, watchHistory:records};
}

function startServer(preview) {
    let server;
    const productionEntry = productionEntryEvidence(preview,previewWorktree);
    return {
        productionEntry,
        async listen(port = 0) {
            assert.equal(server,undefined);
            server = createServer((request,response) => {
                const url = new URL(request.url,"http://127.0.0.1:" + server.address().port);
                observeProductionEntry(productionEntry,request,url);
                const result = respond(preview,request.method,url);
                response.writeHead(result.status,result.headers);
                response.end(result.body ?? undefined);
            });
            await new Promise((resolve,reject) => {
                server.once("error",reject);
                server.listen(port,"127.0.0.1",resolve);
            });
            return server.address().port;
        },
        async stop() {
            if (!server) return;
            await new Promise((resolve,reject) => {
                server.close(error => error ? reject(error) : resolve());
                server.closeAllConnections();
            });
            server = undefined;
        }
    };
}

async function acceptMangaSource(safari, release) {
    const chapterUpdates = release === "series-storage-integration-22" || usesProductionEntry(release);
    const collectionFirst = Number(release.split("-").at(-1)) >= 24;
    const aniListCatalog = chapterUpdates || release === "series-storage-integration-21";
    const catalog = aniListCatalog || release === "series-storage-integration-20";
    const localizedManga = Number(release.split("-").at(-1)) >= 25;
    const catalogSearch = localizedManga ? "Sousou no Frieren" : "葬送的芙莉蓮";
    const animeId = "sim-frieren-source";
    const mangaId = aniListCatalog ? "118586" : "Q98642652";
    const mangaBakaUrl = chapterUpdates ? "https://api.mangabaka.org/v1/source/anilist/118586" : null;
    const createdAt = "2026-10-04T00:00:00.000Z";
    if (!catalog) await safari.domClick(nav("data"),"open the fixture import without invoking native text selection");
    if (!catalog) await importBackup(safari,{
        schemaVersion:11,
        anime_list_v8_8:[{
            id:animeId, title:"葬送的芙莉蓮", source:"anilist", sourceId:154587, anilistId:154587, format:"TV",
            category:"watching", categorySource:"manual", categoryManuallyEdited:true,
            watched:3, currentEpisode:3, episodes:28, createdAt, updatedAt:createdAt
        }]
    },"seed the manga fixture without invoking the native file preview gesture");

    // Replay provider records without changing the isolated preview network policy.
    await safari.js(`
        const fetchOriginal = window.fetch.bind(window);
        const mangaId = arguments[0];
        const mangaBakaUrl = arguments[1];
        const catalogSearch = arguments[2];
        const localizedManga = arguments[3];
        const wikidataId = "Q98642652";
        const core = window.AnimeTrackerV11;
        const originalWatchHistory = localStorage.getItem(core.HISTORY_KEY);
        const requests = window.simSafariMangaRequests = [];
        const chapterRequests = window.simSafariChapterRequests = [];
        const claim = value => ({
            rank:"normal",
            mainsnak:{ snaktype:"value", datavalue:{ value:value[0] === "Q" ? { id:value } : value } }
        });
        const entity = (id, label, fields) => ({
            id, labels:{ "zh-tw":{ value:label } },
            claims:Object.fromEntries(Object.entries(fields).map(([key,value]) => [key,[claim(value)]]))
        });
        const entities = {
            Q130377145:entity("Q130377145","葬送的芙莉蓮第一季",{ P31:"Q100269041", P8729:"154587", P179:"Q115792176" }),
            Q115792176:entity("Q115792176","葬送的芙莉蓮",{ P31:"Q63952888", P144:wikidataId }),
            [wikidataId]:entity(wikidataId,"葬送的芙莉蓮",{ P31:"Q21198342", P8731:"118586" })
        };
        window.fetch = async (request, options) => {
            const url = new URL(request instanceof Request ? request.url : String(request),location.href);
            if (mangaBakaUrl && url.origin === "https://api.mangabaka.org") {
                const method = options?.method ?? (request instanceof Request ? request.method : "GET");
                chapterRequests.push(method + " " + url.href);
                if (method !== "GET" || url.href !== mangaBakaUrl) throw Error("Unexpected MangaBaka chapter request");
                return Response.json({status:200,data:{series:[{
                    id:1995,type:"manga",status:"hiatus",total_chapters:"147",source:{anilist:{id:118586}}
                }]}});
            }
            if (url.origin === "https://graphql.anilist.co" && mangaId === "118586") {
                const body = JSON.parse(options.body);
                if (options.method !== "POST" || !Object.values(body.variables).includes(catalogSearch)) {
                    throw Error("Unexpected AniList manga title request");
                }
                requests.push("anilist-title=" + catalogSearch);
                return Response.json({data:{Page:{media:[{
                    id:118586,type:"MANGA",format:"MANGA",status:"RELEASING",isAdult:false,
                    title:{native:"葬送のフリーレン",romaji:"Sousou no Frieren",english:"Frieren: Beyond Journey's End"},
                    synonyms:localizedManga ? ["送葬旅録","葬送的芙莉蓮"] : ["葬送的芙莉蓮"],siteUrl:"https://anilist.co/manga/118586/Sousou-no-Frieren/",
                    chapters:null,volumes:null,startDate:{year:2020,month:4,day:28},
                    coverImage:{medium:"https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/118586.jpg"},
                    staff:{edges:[{role:"Story",node:{name:{full:"Kanehito Yamada",native:"山田鐘人"}}}]}
                }]}}});
            }
            if (url.origin !== "https://www.wikidata.org" || url.pathname !== "/w/api.php") return fetchOriginal(request,options);
            const parameters = url.searchParams;
            if (localizedManga && parameters.get("action") === "query" && parameters.get("srsearch") === "haswbstatement:P8731=118586") {
                requests.push("P8731=118586");
                return Response.json({query:{searchinfo:{totalhits:1},search:[{title:wikidataId}]}});
            }
            if (parameters.get("action") === "wbsearchentities" && parameters.get("search") === "葬送的芙莉蓮") {
                requests.push("title=葬送的芙莉蓮");
                return Response.json({search:[{id:"Q130377145"},{id:wikidataId}]});
            }
            if (parameters.get("action") === "query" && parameters.get("list") === "search"
                && parameters.get("srsearch") === "haswbstatement:P8729=154587") {
                requests.push("P8729=154587");
                return Response.json({ query:{ search:[{ title:"Q130377145" }] } });
            }
            if (parameters.get("action") === "wbgetentities") {
                const ids = parameters.get("ids").split("|");
                if (ids.every(id => Object.hasOwn(entities,id))) {
                    requests.push(...ids);
                    return Response.json({ entities:Object.fromEntries(ids.map(id => [id,entities[id]])) });
                }
            }
            throw Error("Unexpected Wikidata fixture request");
        };
        window.simSafariMangaStorage = animeId => {
            const stored = key => JSON.parse(localStorage.getItem(key) || "[]");
            const works = stored(core.WORKS_KEY);
            const owner = works.find(work => work.mediaEntries.some(item => item.mediaType === "anime" && item.id === animeId));
            return {
                anime:stored(core.STORAGE_KEY).find(item => item.id === animeId),
                animeCount:stored(core.STORAGE_KEY).length,
                manga:works.flatMap(work => work.mediaEntries.filter(item => item.mediaType === "manga" && item.sourceId === mangaId)
                    .map(item => ({ ...item, workId:work.workId }))),
                ownerId:owner?.workId,
                history:stored(core.MANGA_HISTORY_KEY),
                watchHistoryUnchanged:localStorage.getItem(core.HISTORY_KEY) === originalWatchHistory
            };
        };
    `,mangaId,mangaBakaUrl,catalogSearch,localizedManga);
    await detectPageErrors(safari);
    const saved = () => safari.js("return window.simSafariMangaStorage(arguments[0]);",animeId);
    const before = await saved();
    if (catalog) assert.equal(before.animeCount,0);
    else {
        assert.ok(before.ownerId);
        assert.equal(before.anime.watched,3);
        assert.equal(before.anime.currentEpisode,3);
    }
    assert.equal(before.manga.length,0);

    let panel, addManga;
    if (catalog) {
        await safari.domClick(nav("manga"),"open Manga without invoking native text selection",true);
        await safari.js(`
            const input = document.querySelector("#manga-catalog-form [name=title]");
            input.value = arguments[0];
            input.dispatchEvent(new Event("input",{bubbles:true}));
        `,catalogSearch);
        await safari.domClick("#manga-catalog-form [type=submit]","submit the manga title without the simulator keyboard",true);
        panel = "#manga-catalog-results";
        addManga = panel + " [data-catalog-manga]";
        await waitFor("typed manga title result",() => safari.js(`
            return document.querySelectorAll(arguments[0]).length === 1
                && document.querySelector(arguments[0]).textContent === "加入收藏";
        `,addManga),15_000);
    } else {
        await safari.click(nav("currently-watching"));
        await safari.click('#v11-currently-list .v11-currently-cover[data-open-detail="' + animeId + '"]');
        panel = '#v11-detail-modal [data-manga-suggestions][data-anime-id="' + animeId + '"]';
        addManga = panel + " [data-add-manga-suggestion]";
        await waitFor("Frieren source manga suggestion",() => safari.js(`
        const panel = document.querySelector(arguments[0]);
        return panel?.querySelector("[data-manga-suggestion-status]")?.dataset.state === "ready"
            && panel.querySelectorAll("[data-add-manga-suggestion]").length === 1;
        `,panel),15_000);
    }
    assert.match(await safari.text(panel),/葬送的芙莉蓮/u);
    assert.equal((await saved()).manga.length,0);
    await screenshot(safari,"06-frieren-source-manga-suggestion");
    if (catalog) await safari.domClick(addManga,"use the visible Manga search result",true);
    else await safari.click(addManga);

    const mangaScope = collectionFirst ? "#cross-media-list .manga-card" : "#v11-detail-modal";
    const chapter = mangaScope + (collectionFirst ? " .manga-card-progress" : " .manga-detail-progress");
    await waitFor("new manga progress",async () => (await safari.text(chapter)).includes("第 0 話"),15_000);
    if (collectionFirst) assert.equal(await safari.js(`
        const cards = document.querySelectorAll(arguments[0]);
        const title = cards[0]?.querySelector(".cross-media-title [data-open-work]");
        const catalog = document.querySelector("#manga-catalog");
        return cards.length === 1 && title?.textContent === "葬送的芙莉蓮" && document.activeElement === title
            && catalog?.open === false && document.querySelector("#manga-catalog-form [name=title]")?.value === ""
            && document.querySelector("#v11-detail-modal")?.hidden === true;
    `,mangaScope),true);
    if (chapterUpdates) await waitFor("automatic MangaBaka chapter count",() => safari.js(`
        const published = document.querySelector(arguments[0]);
        return !!published?.getClientRects().length && published.innerText.includes("已出 147 話");
    `,mangaScope + " .manga-card-published"),15_000);
    await safari.domClick(mangaScope + ' [data-manga-progress="1"]', collectionFirst
        ? "add a chapter directly from the focused Manga collection card"
        : "Safari WebDriver redirected the pointer to the adjacent media tab in the scrolling sheet",true);
    await waitFor("new manga reading progress",async () => (await safari.text(chapter)).includes("第 1 話"),15_000);
    if (collectionFirst) assert.equal(await safari.js('return document.querySelector("#v11-detail-modal")?.hidden;'),true);
    const after = await saved();
    assert.deepEqual(after.anime,before.anime);
    assert.equal(after.animeCount,before.animeCount);
    assert.equal(after.watchHistoryUnchanged,true);
    assert.equal(after.manga.length,1);
    const [manga] = after.manga;
    if (localizedManga) {
        assert.equal(manga.title,"葬送のフリーレン");
        const {title,kind,originalTitle} = manga.mangaTitleLocalization;
        assert.deepEqual({title,kind,originalTitle},{
            title:"葬送的芙莉蓮",kind:"catalog",originalTitle:"葬送のフリーレン"
        });
    }
    if (!catalog) assert.equal(manga.workId,before.ownerId);
    assert.equal(manga.sourceProvider,aniListCatalog ? "anilist" : "wikidata");
    assert.equal(manga.sourceId,mangaId);
    assert.equal(manga.anilistMangaId,"118586");
    assert.equal(manga.currentChapter,1);
    assert.equal(manga.readingStatus,"reading");
    if (aniListCatalog) {
        assert.equal(manga.author,"山田鐘人");
        assert.equal(manga.status,"releasing");
        assert.match(manga.coverUrl,/^https:\/\/s4\.anilist\.co\//u);
    }
    assert.equal(after.history.length,before.history.length + 1);
    assert.deepEqual(after.history.slice(0,-1),before.history);
    const lastRead = after.history.at(-1);
    assert.equal(lastRead.workId,manga.workId);
    assert.equal(lastRead.mediaId,manga.id);
    assert.equal(lastRead.deltaChapters,1);
    assert.equal(lastRead.deltaVolumes,0);
    assert.deepEqual(await safari.js("return window.simSafariErrors;"),[]);
    const providerRequests = await safari.js("return window.simSafariMangaRequests;");
    let chapterRequests;
    if (chapterUpdates) {
        chapterRequests = await safari.js("return window.simSafariChapterRequests;");
        assert.deepEqual(chapterRequests,["GET " + mangaBakaUrl]);
    }
    if (catalog) {
        if (aniListCatalog) assert.deepEqual(providerRequests,localizedManga
            ? ["anilist-title=" + catalogSearch,"P8731=118586","Q98642652"] : ["anilist-title=" + catalogSearch]);
        else assert.ok(providerRequests.includes("title=葬送的芙莉蓮") && providerRequests.includes(mangaId));
        if (!collectionFirst) assert.equal(await safari.text(addManga),"查看收藏");
    } else assert.deepEqual(providerRequests,["P8729=154587","Q130377145","Q115792176",mangaId]);
    await screenshot(safari,"07-frieren-manga-reading-progress");
    return {
        providerTransport:`Recorded ${aniListCatalog ? "AniList" : "Wikidata"} response replayed in MobileSafari`,
        providerRequests, sourceProvider:manga.sourceProvider, sourceId:manga.sourceId, sourceAniListId:manga.anilistMangaId,
        animeCount:after.animeCount, animeEpisodeBefore:before.anime?.currentEpisode, animeEpisodeAfter:after.anime?.currentEpisode,
        mangaChapter:manga.currentChapter, mangaHistoryAdded:1,
        ...(collectionFirst ? {collectionFocusedWithoutModal:true} : {}),
        ...(chapterUpdates ? { chapterRequests, publishedChapters:147 } : {})
    };
}

async function acceptStoredMangaTitles(safari) {
    const before = await safari.asyncJs(async () => {
        const V = window.AnimeTrackerV11;
        const originalFetch = window.fetch.bind(window);
        window.fetch = (request,options) => {
            const url = new URL(request instanceof Request ? request.url : String(request),location.href);
            if (url.origin === "https://graphql.anilist.co") {
                const body = JSON.parse(options?.body || "{}");
                if (body.query?.includes("id_in")) {
                    if (!Object.values(body.variables).some(ids => JSON.stringify(ids) === "[120760]")) {
                        throw Error("Unexpected manga IDs in the title backfill");
                    }
                    return Promise.resolve(Response.json({data:{Page:{media:[{
                        id:120760,type:"MANGA",format:"MANGA",siteUrl:"https://anilist.co/manga/120760/",
                        title:{native:"怪獣８号",english:"Kaiju No. 8"}
                    }]}}}));
                }
            }
            if (url.origin === "https://www.wikidata.org") {
                const params = url.searchParams;
                if (params.get("srsearch") === "haswbstatement:P8731=120760") {
                    return Promise.resolve(Response.json({query:{searchinfo:{totalhits:1},search:[{title:"Q103888159"}]}}));
                }
                if (params.get("action") === "wbgetentities" && params.get("ids") === "Q103888159") {
                    const value = data => ({rank:"normal",mainsnak:{snaktype:"value",datavalue:{value:data}}});
                    return Promise.resolve(Response.json({entities:{Q103888159:{id:"Q103888159",
                        labels:{"zh-tw":{language:"zh-tw",value:"怪獸8號"}},
                        claims:{ P31:[value({id:"Q21198342"})], P8731:[value("120760")] }
                    }}}));
                }
            }
            return originalFetch(request,options);
        };
        const createdAt = "2026-10-04T00:00:00.000Z";
        const source = (title,id) => ({
            title, status:"finished", readingStatus:"reading", currentChapter:23, totalChapters:129,
            sourceProvider:"anilist", sourceId:id, anilistMangaId:id,sourceFormat:"MANGA",
            sourceUrl:"https://anilist.co/manga/" + id, dataSource:"AniList",
            notes:"模擬器舊收藏筆記", rating:8, createdAt, updatedAt:createdAt
        });
        const auto = V.createStandaloneWork("manga",source("怪獣８号","120760"),createdAt);
        const custom = V.createStandaloneWork("manga",source("我自己的舊名稱","182696"),createdAt);
        custom.title = "ナイトライトハウンズ";
        const current = window.CrossMediaTracker.snapshot();
        const works = [...current.works,auto,custom];
        const history = [...current.mangaReadHistory,{ id:"legacy-sim-manga-read",
            workId:auto.workId,mediaId:auto.mediaEntries[0].id,timestamp:createdAt,deltaChapters:1,deltaVolumes:0 }];
        await window.withAnimeStorageWrite(() => {
            localStorage.setItem(V.WORKS_KEY,JSON.stringify(works));
            localStorage.setItem(V.MANGA_HISTORY_KEY,JSON.stringify(history));
            window.CrossMediaTracker.applyPersistedSnapshot(works,history);
        });
        window.CrossMediaTracker.renderMangaPage();
        return {works,history};
    });
    await waitFor("existing collection title repainted in Traditional Chinese",() => safari.js(
        `return [...document.querySelectorAll("#cross-media-list .cross-media-title button")]
            .some(node => node.textContent === "怪獸8號");`),15_000);
    const after = await safari.js(`
        const V = window.AnimeTrackerV11;
        return { works:JSON.parse(localStorage.getItem(V.WORKS_KEY)), history:JSON.parse(localStorage.getItem(V.MANGA_HISTORY_KEY)) };
    `);
    const stored = after.works.at(-2).mediaEntries[0];
    assert.equal(stored.mangaTitleLocalization.title,"怪獸8號");
    assert.equal(stored.mangaTitleLocalization.sourceId,"120760");
    assert.equal(stored.currentChapter,23);
    delete stored.mangaTitleLocalization;
    assert.deepEqual(after,before);
    assert.match(await safari.text("#cross-media-list"),/我自己的舊名稱/u);
    await screenshot(safari,"08-legacy-manga-traditional-title");
    return {localizedTitle:"怪獸8號",originalChapter:23,customTitlePreserved:true,nonDisplayDataIdentical:true};
}

async function acceptMangaSchedule(safari) {
    const current = () => safari.js(`
        const V = window.AnimeTrackerV11;
        const works = JSON.parse(localStorage.getItem(V.WORKS_KEY));
        const media = works.flatMap(work => work.mediaEntries).find(entry => entry.sourceId === "118586");
        return {media, history:localStorage.getItem(V.MANGA_HISTORY_KEY)};
    `);
    const before = await current();
    const selector = "#cross-media-list [data-manga-schedule=" + JSON.stringify(before.media.id) + "]";
    await safari.domClick(selector,"open the existing manga card's schedule editor",true);
    const day = await safari.js(`
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const day = window.AnimeTrackerV11.localCalendarDate(tomorrow);
        const dialog = document.getElementById("manga-schedule-dialog");
        if (!dialog.open) throw Error("Manga schedule editor did not open");
        const form = dialog.querySelector("form");
        form.elements.day.value = day;
        form.elements.clock.value = "";
        form.elements.reminder.checked = true;
        return day;
    `);
    await safari.domClick("#manga-schedule-dialog button[type=submit]","save a date-only manga schedule and enable the reminder",true);
    await waitFor("date-only schedule on existing card",() => safari.js(`
        const button = document.querySelector(arguments[0]);
        return !document.getElementById("manga-schedule-dialog").open &&
            button?.querySelector("time")?.getAttribute("datetime") === arguments[1] && button.innerText.includes("時間待定");
    `,selector,day),15_000);
    const after = await current();
    assert.equal(after.media.nextChapterDate,day);
    assert.equal(after.media.nextChapterAt,null);
    assert.equal(after.media.reminderEnabled,true);
    assert.ok(after.media.mangaScheduleUpdatedAt);
    assert.equal(after.history,before.history);
    const tracking = media => {
        const {nextChapterAt,nextChapterDate,reminderEnabled,mangaScheduleUpdatedAt,...fields} = media;
        return fields;
    };
    assert.deepEqual(tracking(after.media),tracking(before.media));
    await screenshot(safari,"09-manga-next-chapter");
    return { dateOnly:true,day,reminderEnabled:true,readingUnchanged:true,originalChapter:before.media.currentChapter };
}



async function acceptAppearance(safari) {
    const url = await safari.js("return location.href;");
    // The previous check deliberately seeds a legacy work with unnormalized aliases.
    // Let startup migrate it before the appearance test takes its raw-data baseline.
    await safari.navigate(url);
    await waitFor("existing collection normalized before appearance changes",() => safari.js(`
        const V = window.AnimeTrackerV11;
        const media = window.CrossMediaTracker;
        return !!(V && media && navigator.serviceWorker.controller &&
            localStorage.getItem(V.WORKS_KEY) === JSON.stringify(media.snapshot().works));
    `));
    const baseline = await safari.js("return [localStorage.getItem('anime_tracker_works_v1'),localStorage.getItem('manga_read_history_v1')];");
    await safari.domClick(".appearance-launch","open the appearance gallery",true);
    assert.deepEqual(await safari.js(`
        const dialog = document.getElementById("appearance-dialog");
        const items = [...dialog.querySelectorAll("[data-preview-theme]")];
        return [dialog.open, items.length, items.at(-1).dataset.previewTheme, document.documentElement.scrollWidth <= innerWidth + 1];
    `),[true,13,"photo",true]);
    await safari.domClick('[data-preview-theme="sakura"]',"choose a light preset",true);
    await waitFor("selected Sakura theme",() => safari.js('return document.documentElement.dataset.animeTheme === "sakura";'));
    await screenshot(safari,"10-appearance-gallery");
    await safari.domClick('[data-preview-theme="photo"]',"show the local photo controls",true);
    await safari.asyncJs(async () => {
        const file = document.getElementById("appearance-file");
        if (!file || file.disabled || !file.getClientRects().length) throw Error("Photo input is not visible");
        const canvas = document.createElement("canvas");
        canvas.width = 90;
        canvas.height = 120;
        const paint = canvas.getContext("2d");
        paint.fillStyle = "#2b4566";
        paint.fillRect(0,0,90,120);
        paint.fillStyle = "#ed9585";
        paint.fillRect(10,15,40,40);
        const png = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
        if (!png?.size || png.type !== "image/png") throw Error("WebKit did not encode the photo fixture");
        const transfer = new DataTransfer();
        transfer.items.add(new File([png],"local-picture.png",{type:"image/png"}));
        file.files = transfer.files;
        if (file.files[0]?.size !== png.size) throw Error("Photo fixture did not reach the file input");
        file.dispatchEvent(new Event("change",{bubbles:true}));
    });
    const ready = () => safari.js(`
        const root = document.documentElement;
        return root.dataset.animeTheme === "photo" && root.style.getPropertyValue("--appearance-photo").includes("blob:");
    `);
    try {
        await waitFor("local photo theme",ready,45_000);
    } catch (error) {
        report.photoFailure = await safari.js(`return {
            notice:document.querySelector(".appearance-status")?.textContent,
            busy:document.getElementById("appearance-file")?.disabled,
            theme:document.documentElement.dataset.animeTheme
        };`);
        throw error;
    }
    await safari.domClick("[data-appearance-close]","close the appearance gallery to preview the wallpaper",true);
    await screenshot(safari,"11-appearance-photo");
    await safari.navigate(url);
    await waitFor("saved photo after reload",ready);
    await safari.domClick(".appearance-launch","open the saved photo controls",true);
    await safari.domClick("[data-appearance-remove]","remove the stored photo",true);
    await waitFor("prior preset after removing the photo",() => safari.js(`
        const root = document.documentElement;
        return root.dataset.animeTheme === "sakura" && !root.hasAttribute("data-has-appearance-photo");
    `));
    assert.deepEqual(await safari.js("return [localStorage.getItem('anime_tracker_works_v1'),localStorage.getItem('manga_read_history_v1')];"),baseline);
    return {presets:12,lastOption:"photo",lightTheme:true,localPhoto:true,photoAfterReopen:true,removedPhoto:true,collectionUnchanged:true};
}

async function acceptPartialMainBackup(safari) {
    if (await safari.js('return document.querySelector("#appearance-dialog").open;')) {
        await safari.domClick("[data-appearance-close]","close the appearance gallery after its persistence check",true);
    }
    await safari.domClick(nav("data"),"open Data Management for the partial main collection backup",true);
    // The manga check already wrote real reading history. Seed viewing history
    // through the regular File import in this same isolated preview.
    await importBackup(safari,backup,"seed viewing history through the normal merge preview");
    const before = await storage(safari);
    const mediaBefore = await studioCollection(safari);
    const file = await safari.js(`
        const V = window.AnimeTrackerV11;
        const read = key => JSON.parse(localStorage.getItem(key) || "[]");
        const exported = V.createBackup({
            animeList:read(V.STORAGE_KEY), works:read(V.WORKS_KEY),
            watchHistory:read(V.HISTORY_KEY), mangaReadHistory:read(V.MANGA_HISTORY_KEY)
        },{preserveStoredRecords:true});
        delete exported.watchHistory;
        delete exported[V.MANGA_HISTORY_KEY];
        return JSON.stringify(exported);
    `);
    await chooseImport(safari,file);
    const modal = "#v11-import-modal";
    await waitFor("partial backup File preview",() => safari.js(`
        return !document.querySelector(arguments[0]).hidden;
    `,modal),15_000);
    const summary = await safari.text("#v11-import-preview");
    assert.match(summary,/備份格式：部分備份/u);
    assert.match(summary,/未包含觀看紀錄、漫畫閱讀紀錄。這些資料會保留在本機。/u);
    assert.equal(await safari.text(modal + ' [data-import-mode="replace"]'),"只覆蓋檔內資料");
    await safari.domClick(modal + " [data-close-modal]","cancel the real File preview without applying it",true);
    assert.equal(await safari.js("return document.querySelector(arguments[0]).hidden;",modal),true);
    assert.deepEqual(await storage(safari),before);
    assert.deepEqual(await studioCollection(safari),mediaBefore);

    // Exercise the same validation-to-replace handoff as the UI without
    // accepting a system confirmation or committing the destructive result.
    const replaced = await safari.js(`
        const V = window.AnimeTrackerV11;
        const read = key => JSON.parse(localStorage.getItem(key) || "[]");
        const current = { animeList:read(V.STORAGE_KEY), works:read(V.WORKS_KEY),
            watchHistory:read(V.HISTORY_KEY), mangaReadHistory:read(V.MANGA_HISTORY_KEY) };
        const replace = contents => {
            const checked = V.validateBackup(contents);
            if (!checked.valid) throw Error(checked.error);
            const result = V.importBackup(current,checked.normalized,"replace");
            return [result.watchHistory,result.mangaReadHistory];
        };
        const cleared = {...JSON.parse(arguments[0]),watchHistory:[],[V.MANGA_HISTORY_KEY]:[]};
        return { preserved:replace(arguments[0]), cleared:replace(JSON.stringify(cleared)) };
    `,file);
    const expectedHistories = [JSON.parse(before.history),JSON.parse(mediaBefore[1])];
    assert.ok(expectedHistories.every(history => history.length > 0),"Both local histories must have records before replace");
    assert.deepEqual(replaced.preserved,expectedHistories);
    assert.deepEqual(replaced.cleared,[[],[]]);
    return {partialPreview:true, cancelledWithoutWrites:true, omittedHistoriesPreserved:true, explicitEmptyHistoriesCleared:true};
}

async function acceptMangaInCleanPreview(safari, preview) {
    const server = startServer(preview);
    const port = await server.listen();
    try {
        await openPreview(safari,"http://127.0.0.1:" + port,preview.revision,preview.release,server.productionEntry);
        const result = await acceptMangaSource(safari,preview.release);
        const releaseNumber = Number(preview.release.split("-").at(-1));
        const storedTitles = releaseNumber >= 26 ? await acceptStoredMangaTitles(safari) : null;
        if (storedTitles) result.storedTitles = storedTitles;
        if (releaseNumber >= 27) result.mangaSchedule = await acceptMangaSchedule(safari);
        if (releaseNumber >= 28) result.appearance = await acceptAppearance(safari);
        if (includesLibraryStudio(releaseNumber)) result.partialMainBackup = await acceptPartialMainBackup(safari);
        return server.productionEntry ? { ...result, productionEntry:server.productionEntry } : result;
    } finally {
        await server.stop();
    }
}

async function installNovelSourceFixture(safari, responses = null) {
    await safari.js(`
        const actual = window.fetch.bind(window);
        const studio = arguments[0];
        const publication = arguments[1];
        const claim = id => [{rank:"normal",mainsnak:{snaktype:"value",datavalue:{value:{id}}}}];
        const book = (id,type) => ({id,labels:{"zh-tw":{value:"銀燈旅記"},ja:{value:"銀灯の旅"}},
            claims:{P31:claim(type),P495:claim("Q17"),P407:claim("Q5287"),P50:claim("Q900005007")}});
        const entities = {
            Q900005001:book("Q900005001","Q104213567"),
            Q900005003:book("Q900005003","Q21198342"),
            Q900005007:{id:"Q900005007",labels:{"zh-tw":{value:"秋山明"}}}
        };
        const novel = entities.Q900005001;
        novel.sitelinks = studio?.sitelinks || {};
        if (studio) {
            novel.type = "item";
            novel.claims.P8731 = [{rank:"normal",mainsnak:{snaktype:"value",datavalue:{value:publication.sourceId}}}];
        }
        novel.claims.P2635 = [{rank:"normal",mainsnak:{snaktype:"value",property:"P2635",datatype:"quantity",
            datavalue:{type:"quantity",value:{amount:"+7",unit:"http://www.wikidata.org/entity/Q1238720"}}}}];
        window.fetch = async (request,options) => {
            const url = new URL(request.url || request,location.href);
            const fields = url.searchParams;
            if (studio && url.origin === "https://kitsu.io" && Object.hasOwn(studio.kitsu,url.pathname)) {
                if (url.pathname === "/api/edge/mappings" && (fields.get("filter[externalSite]") !== "anilist/anime"
                    || fields.get("filter[externalId]") !== studio.source)) throw Error("Unexpected Kitsu source mapping");
                if (url.pathname === "/api/edge/mappings") window.studioAutomaticLookup = studio.source;
                return Response.json(studio.kitsu[url.pathname]);
            }
            if (studio && url.origin === "https://api.mangabaka.org" && url.pathname === "/v1/source/anilist/"+publication.sourceId) {
                if (options?.credentials !== "omit" || options?.referrerPolicy !== "no-referrer" || url.search) {
                    throw Error("Unexpected original guide request");
                }
                return Response.json(studio.guide);
            }
            if (studio && url.origin === "https://zh.wikipedia.org" && url.pathname === "/w/api.php"
                && fields.get("action") === "parse" && fields.get("page") === publication.title
                && fields.get("variant") === "zh-tw") return Response.json(studio.book);
            if (url.origin !== "https://www.wikidata.org") return actual(request,options);
            if (fields.get("action") === "wbsearchentities" && fields.get("search") === "銀燈旅記") {
                return Response.json({search:[{id:"Q900005001"},{id:"Q900005003"}]});
            }
            if (fields.get("action") === "wbgetentities") {
                const ids = (fields.get("ids") || "").split("|");
                // The shelf can load publication claims separately from the search and author labels.
                if (ids.every(id => Object.hasOwn(entities,id))) {
                    return Response.json({entities:Object.fromEntries(ids.map(id => [id,entities[id]]))});
                }
            }
            throw Error("Unexpected light novel query");
        };
    `,responses,publication);
}

async function waitForPublishedNovelVolumes(safari) {
    await waitFor("seven published light novel volumes with unchanged reading progress and unknown total",() => safari.js(String.raw`
        const publication = document.querySelector("#novel-list [data-novel-publication]");
        if (!publication?.getClientRects().length || !/已出\s*7\s*卷/u.test(publication.textContent)) return false;
        const works = JSON.parse(localStorage.getItem(window.AnimeTrackerV11.WORKS_KEY) || "[]");
        const novel = works.flatMap(work => work.mediaEntries)
            .find(entry => entry.mediaType === "novel" && entry.sourceId === "Q900005001");
        return novel?.currentVolume === 0 && novel.totalVolumes === null;
    `),15_000);
}

const studio = "#library-studio";
const sequelNotice = `${studio} [data-notice="related-${sequel.anilistId}"]`;
const sequelAction = `[data-hub="save-later"][data-hub-key="${sequel.anilistId}"]`;
const studioTab = name => `${studio} [data-tab="${name}"]`;

async function openStudio(safari, dedicated = false) {
    const alreadyOpen = dedicated && await safari.js(
        "return location.pathname === arguments[0];",libraryPath);
    if (!alreadyOpen) await safari.domClick(nav("library"),"open My Library from the main navigation",true);
    await waitFor("My Library ready",() => safari.js(`
        const [dedicated, libraryPath] = arguments;
        const heading = document.querySelector("#library-studio h1, #library-studio h2");
        const panel = document.querySelector("#library-studio [data-panel]");
        return heading?.textContent === "我的書房" && Boolean(panel?.getClientRects().length)
            && (!dedicated || (location.pathname === libraryPath && !location.search && !location.hash
                && document.title === "我的書房｜Anime Tracker"
                && document.body.classList.contains("library-mode")
                && !document.querySelector(".v11-nav").getClientRects().length));
    `,dedicated,libraryPath),15_000);
}

async function returnFromStudio(safari) {
    await safari.domClick(studio + ' [data-v11-go-to="anime"]',"return to the main site from the visible library header",true);
    await waitFor("main site restored from My Library",() => safari.js(`
        return location.pathname === arguments[0] && !location.hash
            && !document.body.classList.contains("library-mode")
            && document.querySelector(".v11-nav").getClientRects().length > 0;
    `,appPath),15_000);
}

async function verifyUpdateReader(safari,releaseNumber,fromLibrary) {
    const source = fromLibrary ? "#library-studio .lib-context" : ".app-brand";
    const reader = 'document.querySelector(".updates-dialog[open] > div")?.shadowRoot';
    const from = await safari.js("return location.href;");
    await safari.domClick(source+" [data-open-updates]","read the release log from the visible header",true);
    const latest = await safari.js(`
        const root=${reader};
        const filter=root.querySelector(".filter");
        const rect=filter.getBoundingClientRect();
        const first=root.querySelector(".entry[open]").id;
        if (rect.height<44 || root.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)!==filter)
            throw Error("Release filter is not tappable");
        filter.click();
        return first;
    `);
    assert.equal(latest,"v"+releaseNumber);
    const issue = await safari.js(`
        const root=${reader};
        const input=root.querySelector('input[type="search"]');
        input.value="v48";
        input.dispatchEvent(new Event("input",{bubbles:true}));
        const result=root.querySelector(".entry[open]");
        return {version:result.id, priceFix:result.querySelector(".fixed").textContent.includes("書價"),
            onlyFixes:!result.querySelector(".added").getClientRects().length,
            hasLink:result.querySelector(".copy").getBoundingClientRect().height>=44,
            fits:root.host.scrollWidth<=root.host.clientWidth+1};
    `);
    assert.deepEqual(issue,{version:"v48",priceFix:true,onlyFixes:true,hasLink:true,fits:true});
    await screenshot(safari,fromLibrary ? "14b-offline-updates" : "01b-release-notes");
    await safari.js(`${reader}.querySelector(".close").click();`);
    await waitFor("release log closes on the original page",()=>safari.js(
        'return !document.querySelector(".updates-dialog") && !history.state?.animeReleaseNotes && location.href===arguments[0];',from));
    return {latest, ...issue,returned:true};
}

async function verifyAnnualStory(safari,label) {
    const before=await storage(safari);
    const story="dialog.at-year-player[open]";
    const play=studio+" [data-panel=reader] .at-year-cover";
    await waitFor("annual story available",()=>safari.js(
        "return document.querySelector(arguments[0])?.getClientRects().length > 0;",play),12_000);
    await safari.domClick(play,"play this year's visible recap",true);
    const frame = await safari.js(`
        const dialog = document.querySelector(arguments[0]);
        if (dialog?.dataset.step!=="opening") throw Error("First story page not visible");
        const button = dialog.querySelector('button[aria-label="暫停播放"]')?.getBoundingClientRect();
        const view = window.visualViewport;
        return {paused:dialog.classList.contains("is-paused"),scale:view?.scale || 1,
            top:view?.offsetTop, left:view?.offsetLeft, height:view?.height, width:view?.width,
            pauseCenter:button ? [button.x+button.width/2, button.y+button.height/2] : null};
    `,story);
    (report.annualViewports ??= {})[label] = frame;
    const paused = frame.paused;
    if (!paused) await safari.domClick(story+' button[aria-label="暫停播放"]',"pause the story before reading it",true);
    const year=await safari.js("return document.querySelector(arguments[0])?.textContent;",story+" .at-year-brand span");
    assert.match(year,/^\d{4}$/u);
    const seen=[];
    for (let i=0;i<7;i++) {
        const step=await safari.js(`
            const dialog=document.querySelector(arguments[0]);
            if(!dialog || !dialog.classList.contains("is-paused") ||
                dialog.scrollWidth>dialog.clientWidth+1) throw Error("Unstable annual playback");
            return dialog.dataset.step;
        `,story);
        assert(!seen.includes(step),"each tap must reveal a different page");
        seen.push(step);
        if(step==="poster") break;
        if(step==="opening"||step==="anime") await screenshot(safari,"annual-"+label+"-"+step);
        await safari.domClick(story+" .at-year-next","turn one annual story page",true);
    }
    assert.equal(seen[0],"opening");
    assert.ok(seen.includes("anime"));
    assert.equal(seen.at(-1),"poster");
    await waitFor("9:16 PNG ready before download",()=>safari.js(`
        const root=document.querySelector(arguments[0]);
        const img=root?.querySelector(".at-year-preview img");
        const button=root?.querySelector(".at-year-save");
        const r=img?.getBoundingClientRect();
        return Boolean(img?.complete && img.naturalWidth===1080 && img.naturalHeight===1920
            && r.height>0 && r.top>=-1 && r.bottom<=innerHeight+1 && button?.getClientRects().length
            && !root.querySelector(".at-year-title"));
    `,story),15_000);
    await screenshot(safari,"annual-"+label+"-poster");
    await safari.domClick(story+' button[aria-label="關閉回顧"]',"exit to the same annual review",true);
    await waitFor("year selected after closing",()=>safari.js(`
        return !history.state?.animeYearStory && !document.querySelector(arguments[0])
            && document.querySelector("#library-studio .at-year-picker select")?.value===arguments[1];
    `,story,year),12_000);
    assert.deepEqual(await storage(safari),before);
    return {year,pages:seen,preview:[1080,1920],unchanged:true};
}

async function verifyStudioSyncEntry(safari) {
    await safari.domClick(studio + " [data-library-sync]","open library sync from the visible library header",true);
    await waitFor("library sync lands on the main account settings",() => safari.js(`
        return location.pathname === arguments[0] && location.hash === "#book-sync-controls"
            && document.querySelector("#v11-sync-controls").getClientRects().length > 0
            && document.querySelector("#v11-sync-status").innerText.includes("尚未設定雲端同步")
            && !document.querySelector('[data-book-sync="now"]').getClientRects().length;
    `,appPath),15_000);
}

async function waitForStudioSequel(safari, actionLabel) {
    await waitFor("verified Kitsu sequel and current Want to Watch action",() => safari.js(`
        const [selector, related, action, label] = arguments;
        const card = document.querySelector(selector);
        return Boolean(card?.getClientRects().length && card.querySelector("h4")?.textContent === related.title
            && card.querySelector(".lib-tag")?.textContent === "續作"
            && card.querySelector("a")?.href === related.url
            && card.querySelector(action)?.textContent === label);
    `,sequelNotice,sequel,sequelAction,actionLabel),20_000);
}

async function verifySavedStudioItem(safari) {
    await safari.domClick(studioTab("works"),"open the library Works tab",true);
    await safari.domClick(`${studio} [data-hub="subpage"][data-hub-key="later"]`,"open Want to Watch",true);
    await waitFor("the saved sequel in Want to Watch",() => safari.js(`
        const [selector, related] = arguments;
        const action = document.querySelector(selector);
        const card = action?.closest("article");
        return Boolean(card?.getClientRects().length && card.querySelector("h4")?.textContent === related.title
            && card.querySelector("a")?.href === related.url && action.textContent === "移出想看");
    `,`${studio} [data-works-content] ${sequelAction}`,sequel),15_000);
}

async function verifyNovelCenter(safari) {
    await waitFor("saved-library confirmation cleared",() => safari.js(`
        return !document.querySelector("#toast-box").getClientRects().length;
    `),10_000);
    await safari.domClick(`${studio} [data-hub="subpage"][data-hub-key="library"]`,"open the main shelf",true);
    await safari.domClick(`${studio} [data-hub="media"][data-hub-key="novel"]`,"choose only light novels",true);
    await safari.domClick(`${studio} [data-library-cards] [data-hub="center"]`,"open the original novel's work center",true);
    await waitFor("verified original novel has its linked animation and both seasonal ranges",()=>safari.js(`
        const root=document.querySelector("#library-studio .lib-center");
        const group=root?.querySelector("[data-center-group]");
        const ranges=root?.querySelectorAll(".lib-range strong");
        const source=root?.querySelector('a[href="https://mangabaka.org/series/1900000997"]');
        const license=root?.querySelector('a[href="https://mangabaka.org/about/data-license"]');
        return Boolean(root?.querySelector(".lib-feature h3")?.textContent===arguments[0]
            && group?.querySelector('[data-hub="center"]') && group.textContent.includes("台版")
            && ranges?.length===2 && ranges[0].textContent.includes("第 4 卷") && ranges[1].textContent.includes("第 7 卷")
            && source?.getClientRects().length && license?.getClientRects().length
            && document.documentElement.scrollWidth<=window.innerWidth+1);
    `,publication.title),20_000);
}

async function verifyStudioPublication(safari) {
    await safari.domClick(studioTab("books"),"open publication lookup for the saved book",true);
    await waitFor("Taiwan publication backed by the exact source revision",() => safari.js(`
        const expected = arguments[0];
        const group = document.querySelector("#library-studio [data-books-editions]");
        const source = group?.querySelector('a[href="https://zh.wikipedia.org/w/index.php?oldid=' + expected.revision + '"]');
        const item = document.querySelector("#library-studio [data-books-item]");
        const card = [...(group?.querySelectorAll("article.lib-card") || [])]
            .find(row => row.querySelector("h4")?.textContent === "台灣繁中版");
        const entry = card?.querySelector('[data-books-use-publication="' + expected.isbn + '"]')?.closest(".lib-row");
        return Boolean(group?.getClientRects().length && item?.selectedOptions[0]?.textContent === expected.title
            && source?.textContent.includes("中文維基百科固定修訂") && entry?.textContent.includes(expected.date)
            && entry.querySelector("strong")?.textContent === "第 " + expected.volume + " 冊");
    `,publication),20_000);
}

async function studioCollection(safari) {
    return safari.js(`
        const core = window.AnimeTrackerV11;
        return [localStorage.getItem(core.WORKS_KEY),localStorage.getItem(core.MANGA_HISTORY_KEY)];
    `);
}

async function verifyStudioReopen(safari, baseline, original, dedicated) {
    await openStudio(safari,dedicated);
    await safari.domClick(studioTab("feed"),"reopen the library updates",true);
    await safari.domClick(`${studio} [data-hub="filter"][data-hub-key="related"]`,"read the verified sequel feed",true);
    await waitForStudioSequel(safari,"移出想看");
    await verifySavedStudioItem(safari);
    await verifyNovelCenter(safari);
    await verifyStudioPublication(safari);
    assert.deepEqual(await studioCollection(safari),baseline);
    assert.deepEqual(await storage(safari),original);
}

async function acceptLocal(safari, preview, server) {
    const port = await server.listen();
    const origin = "http://127.0.0.1:" + port;
    const { revision, release } = preview;
    const releaseNumber = Number(release.split("-").at(-1));
    const checkNovels = releaseNumber >= 41;
    const checkNovelPublication = releaseNumber >= 43;
    const checkStudio = includesLibraryStudio(releaseNumber);
    const checkLibraryRoute = Object.hasOwn(preview.files,libraryPath);
    const importSource = checkStudio ? withAnimeSourceEvidence(backup,watchedId) : backup;
    await check("Same-SHA preview, cold launch, worker scope and shell integrity",async () => {
        const verified = await openPreview(safari,origin,revision,release,server.productionEntry);
        if (checkStudio) {
            // The studio can refresh as soon as the imported collection becomes available.
            const anime = importSource.anime_list_v8_8.find(row => row.id === watchedId);
            await installNovelSourceFixture(safari,studioResponses(anime));
        }
        await detectPageErrors(safari);
        const view = await safari.js(`return {
            userAgent:navigator.userAgent, touch:navigator.maxTouchPoints,
            width:window.innerWidth, scrollWidth:document.documentElement.scrollWidth
        };`);
        assert.match(view.userAgent,/iPhone.*Safari/u);
        assert.ok(view.touch > 0);
        assert.ok(view.width <= 440, JSON.stringify(view));
        assert.ok(view.scrollWidth <= view.width + 1, JSON.stringify(view));
        await screenshot(safari,"01-first-launch");
        const updates = releaseNumber >= 49 ? await verifyUpdateReader(safari,releaseNumber,false) : null;
        return { ...view, cache:verified.cacheVersion, verifiedFiles:verified.assets.length,
            ...(updates ? {updates} : {}),
            ...(server.productionEntry ? { productionEntry:server.productionEntry } : {}) };
    });

    let original;
    await check("Legacy JSON import, all protected fields, cross-category groups and waiting cards",async () => {
        await safari.click(nav("data"));
        await importBackup(safari,importSource);
        original = await storage(safari);
        const rows = JSON.parse(original.raw);
        const input = importSource.anime_list_v8_8;
        assert.deepEqual(rows.map(row => row.id).sort(),input.map(row => row.id).sort());
        const protectedFields = ["category","categorySource","categoryManuallyEdited","anilistId","sourceId",
            "watched","currentEpisode","reviewWatched","rating","note","favorite","deletedAt"];
        for (const row of input) {
            const saved = rows.find(item => item.id === row.id);
            for (const field of protectedFields) {
                if (row[field] !== undefined) assert.deepEqual(saved[field],row[field],`${row.id} ${field}`);
            }
        }
        assert.deepEqual(JSON.parse(original.history),backup.watchHistory);
        assert.equal(original.keys.length,1);
        const points = await safari.asyncJs(async (keys) => Promise.all(keys.map(key => window.animeStorageVault.get(key))),original.keys);
        assert.ok(points[0]?.id && points[0]?.data,"Expected an IndexedDB restore-point record");
        const grouping = await safari.js(`
            const core = window.AnimeTrackerV11;
            return Object.fromEntries(core.projectAnimeSeries(arguments[0]).map(row => [row.id,core.getAnimeSeriesKey(row)]));
        `,rows);
        const groupKeys = groups.map(group => [...new Set(group.map(row => grouping[row.id]))]);
        assert.ok(groupKeys.every(keys => keys.length === 1 && keys[0]));
        assert.equal(new Set(groupKeys.flat()).size,groups.length);
        await safari.click(nav("anime"));
        const visible = await safari.js(`
            return Array.from(document.querySelectorAll("#list-waiting .anime-item[data-anime-id]"))
                .filter(card => card.getClientRects().length && card.querySelector(".btn-group button"))
                .map(card => card.dataset.animeId);
        `);
        assert.deepEqual(visible.sort(),expected.filter(row => row.expected === "waiting").map(row => row.id).sort());
        await screenshot(safari,"02-imported-cards");
        return { records:rows.length, history:JSON.parse(original.history).length, groups:groupKeys.length,
            visibleWaitingCards:visible.length, indexedDbRestorePoints:original.keys.length };
    });

    await check("Search, invalid JSON rejection and duplicate import",async () => {
        await safari.enterSearchFixture("#anime-list-search","空白港灣");
        await waitFor("search update",async () => (await safari.text("#anime-list-summary")).includes("2／"));
        const matches = await safari.js(`
            return Array.from(document.querySelectorAll('#list-waiting .anime-item[data-anime-id]'))
                .map(card => card.dataset.animeId);
        `);
        assert.deepEqual(matches,["category-audit-f-2"]);
        await safari.domClick(nav("data"),"leave the focused search field without invoking native text selection",true);
        await chooseImport(safari,"{invalid JSON");
        await waitFor("inline invalid JSON rejection",() => safari.js(`
            const notice = document.querySelector("#v11-import-error");
            return notice?.getClientRects().length > 0 && notice.innerText.includes("匯入失敗") &&
                !document.querySelector("#toast-box").getClientRects().length &&
                document.querySelector("#v11-import-modal").hidden;
        `));
        assert.deepEqual(await storage(safari),original);
        await importBackup(safari,importSource);
        const duplicate = await storage(safari);
        assert.deepEqual(JSON.parse(duplicate.raw),JSON.parse(original.raw));
        assert.deepEqual(JSON.parse(duplicate.history),JSON.parse(original.history));
        assert.equal(duplicate.keys.length,2);
    });

    let updated;
    await check("Progress and history recorded through MobileSafari controls",async () => {
        await safari.click(nav("currently-watching"));
        await safari.click(progress);
        await waitFor("incremented episode and history",async () => {
            updated = await storage(safari);
            const row = JSON.parse(updated.raw).find(row => row.id === watchedId);
            return row.currentEpisode === 5 && JSON.parse(updated.history).some(entry => entry.animeId === watchedId && entry.episode === 5);
        });
        assert.equal(JSON.parse(updated.history).length,backup.watchHistory.length + 1);
        assert.deepEqual(await safari.js("return window.simSafariErrors;"),[]);
        await screenshot(safari,"03-progress");
    });

    await check("400 active records, 4,000 history entries and 3 retained IndexedDB restore points",async () => {
        const before = updated;
        const fixture = capacityFixture(before);
        await safari.click(nav("data"));
        await importBackup(safari,fixture,"avoid iOS text selection on the full capacity import preview");
        updated = await storage(safari);
        const rows = JSON.parse(updated.raw);
        const history = JSON.parse(updated.history);
        const active = rows.filter(row => row.category !== "_deleted" && !row.deletedAt);
        assert.equal(active.length,400);
        assert.equal(history.length,4000);
        const previousRows = JSON.parse(before.raw);
        const previousHistory = JSON.parse(before.history);
        assert.deepEqual(rows.map(row => row.id).sort(),[...previousRows,...fixture.anime_list_v8_8].map(row => row.id).sort());
        const byId = new Map(rows.map(row => [row.id,row]));
        for (const row of fixture.anime_list_v8_8) {
            const actual = byId.get(row.id);
            for (const key of ["title","category","watched","note","rating"]) assert.deepEqual(actual[key],row[key]);
        }
        for (const row of previousRows) assert.deepEqual(byId.get(row.id),row);
        const historyById = new Map(history.map(record => [record.id,record]));
        for (const entry of [...previousHistory,...fixture.watchHistory]) assert.deepEqual(historyById.get(entry.id),entry);
        assert.equal(updated.keys.length,3);
        const newPointKey = updated.keys.find(key => !before.keys.includes(key));
        const point = await safari.asyncJs(key => window.animeStorageVault.get(key),newPointKey);
        assert.deepEqual(point.data.anime_list_v8_8,previousRows);
        assert.deepEqual(point.data.watchHistory,previousHistory);
        return {active:active.length, raw:rows.length, history:history.length, restorePoints:updated.keys.length};
    });

    if (checkNovels) await check("Japanese light novel search, Traditional Chinese metadata and one-click save",async () => {
        if (releaseNumber >= 42) {
            const primary = '.app-nav-primary [data-v11-page="manga"] + [data-v11-page="novels"]';
            await safari.domClick(primary,"open light novels directly beside Manga",true);
            assert.equal(await safari.js(`
                const tab = document.querySelector(arguments[0]);
                return tab.getAttribute("aria-current") === "page" && !document.querySelector(".app-nav-secondary").open
                    && Boolean(document.querySelector("#novel-catalog-form").getClientRects().length);
            `,primary),true);
        } else {
            await safari.domClick(nav("manga"),"open the library shortcut from Manga",true);
            await safari.domClick("[data-novel-shortcut]","open the light novel bookshelf",true);
        }
        if (!checkStudio) await installNovelSourceFixture(safari);
        await safari.enterSearchFixture("#novel-catalog-form input","銀燈旅記");
        await safari.domClick("#novel-catalog-form button","submit the Japanese novel query",true);
        await waitFor("typed novel result",() => safari.js(`
            const cards = document.querySelectorAll("#novel-catalog-results article");
            return cards.length === 1 && cards[0].querySelector("h3").textContent === "銀燈旅記"
                && cards[0].innerText.includes("秋山明");
        `),15_000);
        await safari.domClick("[data-add-novel]","save the only novel, excluding the same-name manga",true);
        await waitFor("one saved light novel",() => safari.js(`
            const works = JSON.parse(localStorage.getItem(window.AnimeTrackerV11.WORKS_KEY));
            const novels = works.flatMap(work => work.mediaEntries).filter(entry => entry.mediaType === "novel");
            return novels.length === 1 && novels[0].sourceId === "Q900005001" && novels[0].title === "銀燈旅記"
                && novels[0].originalTitle === "銀灯の旅" && novels[0].author === "秋山明" && novels[0].currentVolume === 0
                && document.querySelectorAll("#novel-list [data-open-work]").length === 1;
        `),15_000);
        if (checkNovelPublication) await waitForPublishedNovelVolumes(safari);
        assert.deepEqual(await storage(safari),updated);
        await screenshot(safari,"12-novel-shelf");
        return {providerTransport:"Wikidata fixture replay",saved:1,matchingMangaExcluded:true,animeAndHistoryUnchanged:true,
            ...(checkNovelPublication ? { publishedVolumes:7,currentVolume:0,totalVolumes:null } : {})};
    });

    let studioBaseline, annualOnline, annualOffline, updatesOffline;
    if (checkStudio) await check("My Library verifies sequel and publication and saves Want to Watch",async () => {
        studioBaseline = await studioCollection(safari);
        await waitFor("automatic source check before opening My Library",()=>safari.js(`
            return Boolean(window.studioAutomaticLookup && document.querySelector("#library-studio")?.hidden);
        `),15_000);
        await openStudio(safari,checkLibraryRoute);
        if (releaseNumber>=47) {
            await waitFor("library directory explains its five destinations",()=>safari.js(`
                const room = document.querySelector('#library-studio [data-panel="home"]');
                const rows = [...room.querySelectorAll('.lib-directory > button')];
                const labels = ["續作","原作接續","缺冊","遊戲","年度回顧"];
                return room.querySelector(".lib-launch")?.getClientRects().length && !room.querySelector("[data-notice]")
                    && rows.length===labels.length && rows.every((row,i)=>row.textContent.includes(labels[i])
                        && row.getBoundingClientRect().height>=44 && row.scrollWidth<=row.clientWidth+1);
            `),15_000);
            await screenshot(safari,"12a-library-directory");
            await safari.domClick(studioTab("reader"),"open the annual review from the library directory",true);
            if (releaseNumber>=48) annualOnline=await verifyAnnualStory(safari,"online");
            await safari.domClick(studio+" .lib-home-link","go back to the library directory",true);
            await safari.domClick(studio+" .lib-directory [data-tab=feed]","open updates from the library directory",true);
        }
        await safari.domClick(`${studio} [data-hub="filter"][data-hub-key="related"]`,"show verified sequel notices",true);
        await waitForStudioSequel(safari,"加入想看");
        await safari.domClick(sequelNotice + " " + sequelAction,"save the verified sequel to Want to Watch",true);
        await waitForStudioSequel(safari,"移出想看");
        await verifySavedStudioItem(safari);
        await verifyStudioPublication(safari);
        await verifySavedStudioItem(safari);
        await verifyNovelCenter(safari);
        await screenshot(safari,"13-novel-work-center");
        return { sourceTransport:"Kitsu, Wikidata/Chinese Wikipedia and MangaBaka fixture replay",
            ...(releaseNumber>=47 ? {libraryDirectory:true,libraryDirectoryReturn:true} : {}),
            ...(annualOnline ? {annualOnline} : {}),
            automaticLookupBeforeVisit:true,animeLinkedFromNovel:true,seasonContinuationVolumes:[4,7],
            sequel:sequel.anilistId, publicationRevision:publication.revision, taiwanVolume:publication.volume };
    });

    if (checkStudio) await check("My Library retains saved items, editions and guides on online reload",async () => {
        const pathname = checkLibraryRoute ? libraryPath : appPath;
        await safari.navigate("about:blank");
        await safari.navigate(origin + pathname);
        await appReady(safari,origin,revision,release,pathname);
        assert.equal(await safari.js('return Boolean(window.simSyncProbe || localStorage.getItem("sb-mobile-sync-auth-token"));'),false);
        await verifyStudioReopen(safari,studioBaseline,updated,checkLibraryRoute);
        if (checkLibraryRoute) {
            await verifyStudioSyncEntry(safari);
            await openStudio(safari,true);
            await returnFromStudio(safari);
            assert.deepEqual(await storage(safari),updated);
            assert.deepEqual(await studioCollection(safari),studioBaseline);
        }
        return { wantToWatchRetained:true, collectionsAndHistoriesUnchanged:true, restorePointKeysUnchanged:true,
            ...(checkLibraryRoute ? { directLibraryPath:pathname, librarySyncEntryUnconfigured:true, returnedToMain:true } : {}) };
    });
    if (releaseNumber >= 45) {
        await safari.domClick(nav("novels"),"return to the Light Novel shelf before the existing offline check",true);
        await waitFor("active Light Novel shelf before going offline",()=>safari.js(`
            return document.querySelector(arguments[0])?.getAttribute("aria-current")==="page" &&
                document.querySelector("#novel-list .novel-card")?.getClientRects().length > 0;
        `,nav("novels")));
    }

    await check("Offline navigation, IndexedDB persistence and return online",async () => {
        await safari.navigate("about:blank");
        await server.stop();
        await assert.rejects(fetch(origin + "/",{signal:AbortSignal.timeout(2000)}));
        await safari.navigate(origin + appPath);
        await appReady(safari,origin,revision,release);
        assert.deepEqual(await storage(safari),updated);
        if (checkNovels) await waitFor("offline light novel shelf",() => safari.js(`
            const card = document.querySelector("#novel-list .novel-card");
            return Boolean(card?.getClientRects().length && card.querySelector("h3").textContent === "銀燈旅記"
                && card.innerText.includes("秋山明"));
        `),15_000);
        if (checkNovelPublication) await waitForPublishedNovelVolumes(safari);
        await screenshot(safari,"04-offline-reopen");
        if (checkStudio) {
            if (checkLibraryRoute) {
                await safari.navigate("about:blank");
                await safari.navigate(origin + libraryPath);
                await appReady(safari,origin,revision,release,libraryPath);
            }
            await verifyStudioReopen(safari,studioBaseline,updated,checkLibraryRoute);
            if (releaseNumber >= 49) updatesOffline=await verifyUpdateReader(safari,releaseNumber,true);
            if (releaseNumber>=48) {
                await safari.domClick(studioTab("reader"),"open the yearly review after offline relaunch",true);
                annualOffline=await verifyAnnualStory(safari,"offline");
                assert.deepEqual(annualOffline,annualOnline);
            }
            if (checkLibraryRoute) await returnFromStudio(safari);
        }
        await server.listen(port);
        await verifyHttp(origin,revision,release);
        await safari.navigate("about:blank");
        await safari.navigate(origin + appPath);
        await appReady(safari,origin,revision,release);
        assert.deepEqual(await storage(safari),updated);
        return { simulatedOutage:"loopback HTTP origin stopped for the offline navigation",
            ...(checkNovelPublication ? { novelPublishedVolumesRetained:true } : {}),
            ...(checkStudio ? { librarySequelPublicationAndSavedItemRetained:true, novelCenterEditionAndGuideRetained:true, libraryCollectionUnchanged:true } : {}),
            ...(annualOffline ? {annualOffline} : {}),
            ...(updatesOffline ? {updatesOffline} : {}),
            ...(checkLibraryRoute ? { directLibraryPath:libraryPath, libraryReturnedToMainWhileOffline:true } : {}) };
    });
    if (releaseNumber >= 45) {
        // The next stage opens normal Safari on the same simulator. Copy the
        // test library and the actual restore records, never a fresh empty set.
        const after=await storage(safari);
        assert.deepEqual(after,updated);
        assert.equal(after.keys.length,3);
        const media=await studioCollection(safari);
        if (checkStudio) assert.deepEqual(media,studioBaseline);
        const points=await safari.asyncJs(async keys=>JSON.stringify(await Promise.all(
            keys.map(async key=>[key,await window.animeStorageVault.get(key)]))),after.keys);
        return {revision,release,data:[after.raw,after.history,...media],points:JSON.parse(points)};
    }
}

async function startSafariDriver() {
    report.safariDriverAttempts = [];
    for (const attempt of [1, 2]) {
        const logName = attempt === 1 ? "safaridriver.log" : "safaridriver-retry.log";
        const startup = { attempt, log:logName, probes:0 };
        report.safariDriverAttempts.push(startup);
        const started = Date.now();
        const log = openSync(path.join(evidence,logName),"w");
        const driver = spawn("/usr/bin/safaridriver",["-p","4444"],{stdio:["ignore",log,log]});
        closeSync(log);
        const stopped = new Promise(resolve => {
            driver.once("close",(code,signal) => {
                startup.exit = { code, signal };
                console.log("Apple WebDriver process closed",JSON.stringify({ attempt, ...startup.exit }));
                resolve(true);
            });
        });
        driver.once("error",error => { startup.processError = error.message; });
        try {
            await waitFor("Apple safaridriver /status",async () => {
                if (startup.processError) throw Error(startup.processError);
                if (startup.exit) throw Error("Apple safaridriver exited before readiness: " + JSON.stringify(startup.exit));
                startup.probes++;
                try {
                    const status = await webdriver("/status","GET",undefined,2000);
                    startup.lastProbe = { ready:status?.ready ?? null, message:status?.message ?? null };
                    return status?.ready === true;
                } catch (error) {
                    startup.lastProbe = { error:error.message };
                    return false;
                }
            },75_000);
            startup.elapsedMs = Date.now() - started;
            saveReport();
            console.log("Apple WebDriver is accepting sessions",JSON.stringify(startup));
            return driver;
        } catch (error) {
            startup.elapsedMs = Date.now() - started;
            startup.failure = error.message;
            if (!startup.exit) startup.terminatedByHarness = driver.kill("SIGKILL");
            const exited = await Promise.race([stopped,delay(5000,false,{ref:false})]);
            saveReport();
            console.warn("Apple WebDriver startup failed",JSON.stringify(startup));
            if (!exited) throw Error("Apple safaridriver did not exit after its startup timeout",{cause:error});
            if (attempt === 2) throw error;
            console.warn("Restarting Apple WebDriver once before opening a Safari session");
        }
    }
}

async function startSafari(simulator) {
    console.log(`Booting ${simulator.name} on ${simulator.runtime}`);
    if (simulator.state !== "Booted") run("xcrun",["simctl","boot",simulator.udid]);
    execFileSync("xcrun",["simctl","bootstatus",simulator.udid,"-b"],{
        stdio:"inherit", timeout:240_000, killSignal:"SIGKILL"
    });
    console.log("Simulator boot verified, starting Apple WebDriver");
    const safariBundle = "com.apple.mobilesafari";
    const prelaunch = () => {
        try {
            console.log(run("xcrun",["simctl","launch",simulator.udid,safariBundle],40_000));
        } catch (error) {
            report.safariPrelaunchWarning = error.message;
            saveReport();
            console.warn("Optional MobileSafari prelaunch did not complete; Apple WebDriver will launch it:",error.message);
        }
    };
    prelaunch();
    const driver = await startSafariDriver();
    try {
        const request = {capabilities:{alwaysMatch:{
            browserName:"Safari", platformName:"iOS", pageLoadStrategy:"eager",
            "safari:useSimulator":true, "safari:deviceUDID":simulator.udid
        }}};
        let created;
        try { created = await webdriver("/session","POST",request,120_000); }
        catch (error) {
            if (!/session not created.*Safari|WebDriver response.*timeout/iu.test(error.message)) throw error;
            report.safariSessionRetry = error.message;
            saveReport();
            console.warn("Apple WebDriver did not find a remote Safari session, retrying once after restarting Safari");
            try { run("xcrun",["simctl","terminate",simulator.udid,safariBundle],30_000); }
            catch (terminateError) { console.warn("Safari restart did not find an active process:",terminateError.message); }
            prelaunch();
            created = await webdriver("/session","POST",request,120_000);
        }
        const capabilities = created.capabilities;
        assert.match(capabilities.platformName,/^ios$/iu);
        assert.match(capabilities.browserName,/^safari$/iu);
        assert.equal(capabilities["safari:useSimulator"],true);
        assert.equal(capabilities["safari:deviceUDID"].toUpperCase(),simulator.udid.toUpperCase());
        assert.ok(capabilities["safari:platformVersion"]);
        assert.ok(capabilities.browserVersion);
        report.capabilities = capabilities;
        return { driver, safari:new Safari(created.sessionId) };
    } catch (error) {
        driver.kill("SIGKILL");
        throw error;
    }
}

async function main() {
    assert.ok(["candidate","hosted-v7"].includes(target),"Expected a candidate or hosted-v7 Safari target");
    assert.equal(process.platform,"darwin","Apple iOS Simulator Safari requires macOS and Xcode");
    const preview = target === "candidate" ? buildPreview() : null;
    report.checkoutSha = run("git",["rev-parse","HEAD"]);
    report.sha = preview?.revision ?? hostedV7;
    report.release = preview?.release ?? hostedRelease;
    report.xcode = run("xcodebuild",["-version"]);
    report.macOS = run("sw_vers",[]);
    assert.equal(report.checkoutSha,process.env.ANIME_EXPECTED_SHA || report.checkoutSha);
    if (preview) assert.equal(preview.revision,process.env.ANIME_SAFARI_PREVIEW_SHA || report.checkoutSha);
    await check("Enumerate available iOS Simulator devices",async () => {
        report.simulator = await iphoneSimulator();
        return { runtime:report.simulator.runtime, device:report.simulator.name };
    });
    const server = preview ? startServer(preview) : null;
    let session;
    try {
        await check("Apple WebDriver starts genuine MobileSafari",async () => {
            session = await startSafari(report.simulator);
            await session.safari.command("/timeouts","POST",{script:35_000,pageLoad:25_000});
        });
        if (preview) {
            if (usesProductionEntry(preview.release)
                || ["series-storage-integration-19","series-storage-integration-20","series-storage-integration-21","series-storage-integration-22"].includes(preview.release)) {
                const label = preview.release.endsWith("-19")
                    ? "v19 source manga suggestion, one-click add and independent reading history"
                    : "Standalone manga title search, one-click add and reading history";
                await check(label,() =>
                    acceptMangaInCleanPreview(session.safari,preview));
            }
            const seed = await acceptLocal(session.safari,preview,server);
            if (seed) {
                // Do not drive a Safari window protected by a WebDriver session.
                await session.safari.command("","DELETE");
                session.driver.kill("SIGKILL");
                session = null;
                await server.stop();
                await check("Open cloud sync from Data Management, tap once and cancel first sync", async () => {
                    const result = await runNativeSync(preview,previewWorktree,seed,report.simulator.udid,evidence);
                    report.interactions.push(...result.interactions);
                    return result.details;
                });
            }
        } else {
            await check("Separately deployed v7 HTTPS preview and matching shell integrity",async () => {
                const deployed = await openPreview(session.safari,hosted,hostedV7,hostedRelease);
                await screenshot(session.safari,"05-hosted-v7");
                return { sha:deployed.revision, release:deployed.shell, cache:deployed.cacheVersion };
            });
        }
        report.status = "passed";
    } catch (error) {
        try { await screenshot(session?.safari,"failure"); } catch { /* Failure capture is best-effort. */ }
        throw error;
    } finally {
        if (session) {
            try { await session.safari.command("","DELETE"); }
            catch (error) { report.sessionCleanupError = String(error); }
            session.driver.kill("SIGKILL");
        }
        await server?.stop();
        try {
            // The simulator log alone can exceed the command helper's 4 MiB
            // buffer. Stream it to the evidence file, including partial diagnostics
            // on timeout, without changing the result of the Safari checks.
            const fd = openSync(path.join(evidence,"simulator-safari.log"),"w");
            try {
                execFileSync("xcrun",["simctl","spawn",report.simulator.udid,"log","show","--last","8m","--style","compact",
                    "--predicate",'process == "MobileSafari" OR process BEGINSWITH "com.apple.WebKit"'],{
                    // A busy simulator can need more than 25 seconds to read eight minutes of logs.
                    timeout:90_000, killSignal:"SIGKILL", stdio:["ignore",fd,"pipe"]
                });
            } finally {
                closeSync(fd);
            }
        } catch (error) {
            writeFileSync(path.join(evidence,"simulator-log-error.txt"),String(error));
        }
        if (report.simulator.state !== "Booted") {
            try { run("xcrun",["simctl","shutdown",report.simulator.udid],20_000); }
            catch (error) { report.simulatorCleanupError = String(error); }
        }
    }
}

mkdirSync(evidence,{recursive:true});
main().catch(error => {
    report.status = "failed";
    report.error = error.stack;
    process.exitCode = 1;
}).finally(() => {
    const output = JSON.stringify(report,null,2);
    saveReport();
    console.log(output);
});
