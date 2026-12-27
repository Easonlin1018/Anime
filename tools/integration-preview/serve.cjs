"use strict";

const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const path = require("node:path");
const { buildAuditFrame } = require("./category-audit-renderer.cjs");
const { readCategoryAuditDom } = require("./category-audit-dom.cjs");

const repo = path.resolve(__dirname, "../..");
const currentRelease = "series-storage-integration-49";
const workAuditBaseline = "series-storage-integration-5";
const previousReleases = ["series-storage-integration-45","series-storage-integration-44","series-storage-integration-43","series-storage-integration-42","series-storage-integration-41","series-storage-integration-39","series-storage-integration-38","series-storage-integration-37","series-storage-integration-35","series-storage-integration-34","series-storage-integration-30","series-storage-integration-23","series-storage-integration-22","series-storage-integration-21","series-storage-integration-20","series-storage-integration-19","series-storage-integration-18","series-storage-integration-17","series-storage-integration-16","series-storage-integration-15","series-storage-integration-14","series-storage-integration-13","series-storage-integration-12","series-storage-integration-11","series-storage-integration-10","series-storage-integration-9","series-storage-integration-8","series-storage-integration-7","series-storage-integration-6",workAuditBaseline,"series-storage-integration-4","series-storage-integration-3","series-storage-integration-2","series-storage-integration-1"];
const base = "/Anime/";
const mime = {
    ".css":"text/css; charset=utf-8",
    ".html":"text/html; charset=utf-8",
    ".js":"text/javascript; charset=utf-8",
    ".json":"application/json; charset=utf-8",
    ".svg":"image/svg+xml",
    ".webmanifest":"application/manifest+json"
};

function buildPreview() {
    const revision = execFileSync("git",["rev-parse","HEAD"],{cwd:repo,encoding:"utf8"}).trim();
    const read = file => readFileSync(path.join(repo,file),"utf8").replace(/^\uFEFF/u,"").replace(/\r\n/g,"\n");
    const readPreview = file => readFileSync(path.join(__dirname,file),"utf8");
    const worker = read("sw.js");
    const release = worker.match(/^const SHELL_RELEASE = "([^"]+)";/m)?.[1];
    const cacheVersion = worker.match(/^const CACHE_VERSION = "([^"]+)";/m)?.[1];
    const runtimeCache = worker.match(/^const DATA_CACHE = "([^"]+)";/m)?.[1];
    const hashes = JSON.parse(worker.match(/^const SHELL_HASHES = (\{[\s\S]*?^\});/m)?.[1] || "null");
    if (release !== currentRelease || !cacheVersion || !runtimeCache || !hashes?.["index.html"]) {
        throw Error("The integrated app worker and preview release must match.");
    }
    const versionRoot = `releases/${release}/`;
    const files = {};
    const add = (route, body, type = mime[path.extname(route)] || mime[".html"]) => {
        files[route] = {body,type};
    };
    for (const [file, expected] of Object.entries(hashes)) {
        const body = read(versionRoot + file);
        const digest = createHash("sha256").update(body).digest("hex");
        if (digest !== expected) throw Error("Integration shell hash mismatch: " + file);
        add(base + versionRoot + file,body);
        for (const previous of previousReleases) {
            const previousFile = `releases/${previous}/${file}`;
            // Book tools first shipped with the v44 candidate. The local sign-in client arrived in v45.
            if ((file === "release-notes.js" || file.startsWith("library-") || file.startsWith("vendor/supabase-")) && !existsSync(path.join(repo,previousFile))) continue;
            add(base + previousFile,read(previousFile));
        }
    }
    add(base,read("index.html"));
    add(base + "index.html", files[base].body);
    add(base + "library/",read("library/index.html"));
    add(base + "library/index.html",files[base + "library/"].body);
    add(base + "updates/",read("updates/index.html"));
    add(base + "updates/index.html",files[base + "updates/"].body);
    add(base + "sw.js",worker);
    add(base + "icons/app-icon.svg",read("icons/app-icon.svg"));
    const integrity = Object.fromEntries(Object.entries(hashes).filter(([file]) => file.endsWith(".js"))
        .map(([file,digest]) => [file,"sha256-" + Buffer.from(digest,"hex").toString("base64")]));
    add(base + "sync-config.js",`const integrationAuditBuild = ${JSON.stringify({revision,release,cacheVersion,hashes,integrity})};\n`
        + readPreview("provider-evidence.js") + "\n"
        + readCategoryAuditDom.toString() + "\n"
        + readPreview("sync-config.js"));
    add(base + "spotify-config.js","/* Integration preview: media account configuration is absent. */\n");
    add(base + "events.json",JSON.stringify({events:[],archive:[]}));
    add(base + "manga-next-chapter-schedules.json",read("manga-next-chapter-schedules.json"));
    add(base + "manifest.webmanifest",JSON.stringify({
        name:"Anime Tracker 整合驗收",short_name:"追番整合驗收",id:"/anime-series-storage-qa",
        scope:base,start_url:base,display:"standalone",theme_color:"#111827",background_color:"#111827",
        icons:[{src:base+"icons/app-icon.svg",type:"image/svg+xml",sizes:"any",purpose:"any"}]
    }));
    add("/",readPreview("home.html"));
    add("/provider-evidence.js",readPreview("provider-evidence.js"));
    add("/prepare.js",`const preview = ${JSON.stringify({base,versionRoot,cacheVersion,runtimeCache,hashes})};\n`
        + readPreview("prepare.js"));
    add("/fixture.json",JSON.stringify(require("./fixture.cjs"),null,2));
    add("/report/",readPreview("report.html"));
    add("/report/report.js",readPreview("report.js"));
    add("/report/opencc.js",read(versionRoot + "vendor/opencc-js-1.4.1-full.js"));
    add("/report/v11-core.js",read(versionRoot + "v11-core.js"));
    add("/report/poster-fix-4-core.js",read("releases/poster-fix-4/v11-core.js"));
    add("/report/legacy-series-5-core.js",read("releases/legacy-series-5/v11-core.js"));
    add("/report/model.js",read("tools/private-series-preview/model.js"));
    add("/category-audit/",readPreview("category-audit.html"));
    add("/category-audit/audit.js",readPreview("category-audit.js"));
    add("/category-audit/model.js",readPreview("category-audit-model.js"));
    add("/category-audit/relation-model.js",readPreview("series-relation-audit-model.js"));
    add("/category-audit/raw-continuation-audit.js",readPreview("raw-continuation-audit.js"));
    add("/category-audit/opencc.js",read(versionRoot + "vendor/opencc-js-1.4.1-full.js"));
    add("/category-audit/v11-core.js",read(versionRoot + "v11-core.js"));
    add("/category-audit/renderer-before.html",buildAuditFrame(read,workAuditBaseline,base));
    add("/category-audit/renderer-after.html",buildAuditFrame(read,release,base));
    add("/category-audit/renderer-legacy.html",buildAuditFrame(read,previousReleases.at(-1),base));
    add("/category-audit/fixture.json",JSON.stringify(require("../../tests/browser/fixtures/series-category-audit.cjs").backup));
    add("/category-audit/fixture-six.json",JSON.stringify(require("../../tests/browser/fixtures/six-waiting-reproductions.cjs").backup));
    add("/category-audit/fixture-relations.json",JSON.stringify(require("../../tests/browser/fixtures/relation-chain-cases.cjs").backup));
    return {files,revision,release};
}

// Serialized into the hosted Worker so hosted and loopback response policies agree.
function respond(preview, method, url) {
    const browserPolicy = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
        + "img-src data: blob:; connect-src 'none'; worker-src 'self'; manifest-src 'self'; "
        + "font-src 'self' data:; frame-src 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'";
    const initializerPolicy = browserPolicy.replace("connect-src 'none'","connect-src 'self'");
    const schedulePath = "/Anime/manga-next-chapter-schedules.json";
    const appPolicy = browserPolicy.replace("connect-src 'none'",`connect-src ${url.origin}${schedulePath}`);
    const workerPolicy = "default-src 'none'; connect-src 'self'; script-src 'self'";
    const headers = {
        "Cache-Control":"no-store, no-transform", "Referrer-Policy":"no-referrer",
        "X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow, noarchive",
        "X-Anime-Preview-Commit":preview.revision,"X-Anime-Preview-Release":preview.release
    };
    if (method !== "GET" && method !== "HEAD") {
        return {status:405,headers:{...headers,Allow:"GET, HEAD"},body:null};
    }
    const entryPaths = ["/","/Anime","/Anime/","/Anime/index.html"];
    // The private sign-in flow preserves attribution added by shared links.
    // Drop those parameters at the entrance before the App or its worker runs.
    if (url.search && entryPaths.includes(url.pathname)
        && [...url.searchParams.keys()].every(key => /^utm_(source|medium|campaign|term|content|id)$/u.test(key))) {
        return {status:308,headers:{...headers,Location:url.pathname === "/" ? "/" : "/Anime/"},body:null};
    }
    const workerRequest = url.pathname === "/Anime/sw.js";
    const workerRelease = url.search.match(/^\?v=(series-storage-integration-[1-9]\d*)$/u)?.[1];
    const supportedWorkerVersion = workerRelease && Object.hasOwn(preview.files, "/Anime/releases/" + workerRelease + "/index.html");
    if (url.search && !(workerRequest && supportedWorkerVersion)) return {status:404,headers,body:null};
    if (url.pathname === "/Anime" || url.pathname === "/Anime/library" || url.pathname === "/Anime/updates") return {status:308,headers:{...headers,Location:url.pathname+"/"},body:null};
    const asset = Object.hasOwn(preview.files,url.pathname) ? preview.files[url.pathname] : null;
    if (!asset) return {status:404,headers,body:null};
    headers["Content-Type"] = asset.type;
    const auditFrame = /^\/category-audit\/renderer-(?:before|after|legacy)\.html$/u.test(url.pathname);
    const auditPolicy = url.pathname === "/category-audit/" ? browserPolicy.replace("frame-src 'none'", "frame-src 'self'")
        : auditFrame ? browserPolicy.replace("frame-ancestors 'none'", "frame-ancestors 'self'")
            .replace("script-src 'self' 'unsafe-inline'", "script-src 'self' 'nonce-anime-category-audit-v1'")
            .replace("worker-src 'self'", "worker-src 'none'") + "; sandbox allow-scripts"
        : null;
    const currentShellHtml = url.pathname === `/Anime/releases/${preview.release}/index.html`;
    // Only the verified app shell may anchor its paths at the same app root
    // while moving between /Anime/ and /Anime/library/. Keep audit pages isolated.
    const shellPolicy = appPolicy.replace("base-uri 'none'", "base-uri " + url.origin + "/Anime/");
    headers["Content-Security-Policy"] = auditPolicy || (workerRequest ? workerPolicy
        : url.pathname === "/" ? initializerPolicy : currentShellHtml ? shellPolicy
        : entryPaths.includes(url.pathname) ? appPolicy : browserPolicy);
    if (asset.type.startsWith("text/html")) headers["Content-Disposition"] = "inline";
    if (/\/fixture(?:-six|-relations)?\.json$/u.test(url.pathname)) {
        headers["Content-Disposition"] = 'attachment; filename="anime-integration-synthetic.json"';
    }
    return {status:200,headers,body:method === "HEAD" ? null : asset.body};
}

if (require.main === module) {
    const port = Number(process.argv[2] || 43236);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Expected a valid loopback port.");
    const preview = buildPreview();
    createServer((request,response) => {
        const result = respond(preview,request.method,new URL(request.url,"http://127.0.0.1:" + port));
        response.writeHead(result.status,result.headers);
        response.end(result.body ?? undefined);
    }).listen(port,"127.0.0.1",() => console.log(`Integration preview ${preview.revision} on http://127.0.0.1:${port}/`));
}

module.exports = {buildPreview,respond};
