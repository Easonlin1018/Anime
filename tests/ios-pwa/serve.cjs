"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createServer } = require("node:http");
const { resolve } = require("node:path");
const { manifestPath, observeProductionEntry, productionEntryEvidence, productionManifest } = require("./production-entry.cjs");

const host = "127.0.0.1";
const appPort = 43277;
const syncTapPort = 43279;
const repo = resolve(__dirname,"../..");
const checkoutSha = execFileSync("git",["rev-parse","HEAD"],{cwd:repo,encoding:"utf8"}).trim();
assert.equal(checkoutSha,process.env.ANIME_EXPECTED_SHA || checkoutSha);
const worktree = process.env.ANIME_PWA_PREVIEW_WORKTREE || repo;
const { buildPreview, respond } = require(resolve(worktree,"tools/integration-preview/serve.cjs"));
const preview = buildPreview();
assert.equal(preview.revision,process.env.ANIME_PWA_PREVIEW_SHA || checkoutSha);
if (process.env.ANIME_PWA_PREVIEW_RELEASE) assert.equal(preview.release,process.env.ANIME_PWA_PREVIEW_RELEASE);
const identity = { target:process.env.ANIME_PWA_TARGET || "candidate", checkoutSha,
    revision:preview.revision, release:preview.release };
const productionEntry = productionEntryEvidence(preview,worktree);
if (productionEntry) {
    preview.files[manifestPath].body = productionManifest(worktree);
    identity.productionEntry = productionEntry;
}
const config = preview.files["/Anime/sync-config.js"];
config.body += `
;(() => {
    const addMarker = () => {
        const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
        const marker = document.createElement("p");
        marker.id = "ios-qa-display-mode";
        marker.textContent = "QA display mode: " + (standalone ? "standalone" : "browser");
        document.body.prepend(marker);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",addMarker,{once:true});
    else addMarker();
})();\n`;

if (Object.hasOwn(preview.files,"/Anime/library/")) {
    config.body += `
;(() => {
    if (navigator.standalone !== true && !matchMedia("(display-mode: standalone)").matches) return;
    window.__ANIME_QA_HOME_SHELL_AUDIT__ = true;
    const start = () => {
        const receipt = document.createElement("span");
        receipt.style.cssText = "position:fixed;right:0;bottom:env(safe-area-inset-bottom,0px);font:11px sans-serif;pointer-events:none;background:#142030;color:white;z-index:1000";
        const update = () => {
            const nav = document.querySelector(".v11-nav");
            const library = document.body.classList.contains("library-mode");
            const path = location.pathname;
            const roomVisible = path === "/Anime/library/" && !location.hash && !location.search
                && library && window.LibraryStudio?.ready && !nav?.getClientRects().length;
            const mainVisible = path === "/Anime/" && !library && nav?.getClientRects().length > 0;
            const label = roomVisible || mainVisible ? "QA route " + path + location.hash : "";
            if (receipt.textContent !== label) receipt.textContent = label;
        };
        const gestures = [];
        document.addEventListener("click",event => {
            if (!document.body.classList.contains("library-mode") || location.pathname !== "/Anime/library/") return;
            const backup = event.target.closest?.("#library-studio .lib-shelf-backup");
            const back = event.target.closest?.("#library-studio .lib-return");
            if (!backup && !back) return;
            gestures.push((event.isTrusted ? "" : "miss-") + (backup ? "backup" : "return"));
        },{capture:true,passive:true});
        const evidence = document.createElement("span");
        const showEvidence = () => {
            const value = gestures.length ? "QA library tap " + gestures.join("/") : "";
            if (evidence.textContent !== value) evidence.textContent = value;
        };
        evidence.style.cssText = receipt.style.cssText + ";bottom:calc(env(safe-area-inset-bottom,0px) + 14px)";
        document.body.append(receipt,evidence);
        update();
        // The app uses history.pushState for these same-document transitions.
        setInterval(() => { update(); showEvidence(); },250);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",start,{once:true});
    else start();
})();\n`;
}

const acceptSync = identity.target === "candidate" && Number(preview.release.split("-").at(-1)) >= 45;
if (acceptSync) {
    const { installEmailProbe } = require("./email-probe.cjs");
    const { standaloneEmailFlow } = require("./standalone-email.cjs");
    const yearStory = Number(preview.release.split("-").at(-1)) >= 48;
    config.body += ";(" + standaloneEmailFlow.toString() + ")(" + installEmailProbe.toString() + "," + yearStory + ");\n";
}

const app = createServer((request,response) => {
    const url = new URL(request.url,"http://" + host + ":" + appPort);
    observeProductionEntry(productionEntry,request,url);
    const result = respond(preview,request.method,url);
    const started = Date.now();
    response.once("finish", () => {
        console.log(request.method,url.pathname,result.status,"sent",Buffer.byteLength(result.body ?? ""),"bytes",Date.now()-started,"ms",new Date().toISOString());
    });
    response.once("close", () => {
        if (!response.writableFinished) console.log("Incomplete response",request.method,url.pathname);
    });
    response.writeHead(result.status,result.headers);
    response.end(result.body ?? undefined);
});
app.listen(appPort,host,() => console.log("Home Screen preview " + JSON.stringify(identity)));

const control = createServer((request,response) => {
    if (request.method === "GET" && request.url === "/status") {
        response.writeHead(200,{"Content-Type":"application/json"});
        return response.end(JSON.stringify({ ...identity, online:app.listening }));
    }
    if (request.method === "POST" && request.url === "/offline") {
        if (!app.listening) return response.writeHead(409).end();
        app.close(() => {
            console.log("Stopped Home Screen preview origin");
            response.writeHead(200).end("origin stopped");
        });
        app.closeAllConnections();
        return;
    }
    response.writeHead(404).end();
});
control.listen(43278,host);

// Keep the browser tap test on a separate origin. Its local test login
// cannot reach the installed app, including during its offline relaunch.
if (acceptSync) {
    const { installSyncProbe } = require("./sync-probe.cjs");
    const isolated = { ...preview, files:{ ...preview.files,
        "/Anime/sync-config.js":{ ...config, body:config.body + ";(" + installSyncProbe.toString() + ")(true,true);\n" }
    } };
    createServer((request,response) => {
        const url = new URL(request.url,"http://" + host + ":" + syncTapPort);
        const result = respond(isolated,request.method,url);
        console.log("sync tap",request.method,url.pathname,result.status);
        response.writeHead(result.status,result.headers);
        response.end(result.body ?? undefined);
    }).listen(syncTapPort,host);
}
