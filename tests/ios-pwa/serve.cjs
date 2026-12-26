"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createServer } = require("node:http");
const { resolve } = require("node:path");
const { manifestPath, observeProductionEntry, productionEntryEvidence, productionManifest } = require("./production-entry.cjs");

const host = "127.0.0.1";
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

const acceptSync = identity.target === "candidate" && Number(preview.release.split("-").at(-1)) >= 45;
if (acceptSync) {
    const { installEmailProbe } = require("./email-probe.cjs");
    const { standaloneEmailFlow } = require("./standalone-email.cjs");
    config.body += ";(" + standaloneEmailFlow.toString() + ")(" + installEmailProbe.toString() + ");\n";
}

const app = createServer((request,response) => {
    const url = new URL(request.url,"http://" + host);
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
app.listen(43277,host,() => console.log("Home Screen preview " + JSON.stringify(identity)));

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
        const url = new URL(request.url,"http://" + host);
        const result = respond(isolated,request.method,url);
        console.log("sync tap",request.method,url.pathname,result.status);
        response.writeHead(result.status,result.headers);
        response.end(result.body ?? undefined);
    }).listen(43279,host);
}
