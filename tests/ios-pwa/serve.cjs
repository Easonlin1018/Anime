"use strict";

const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { buildPreview, respond } = require("../../tools/integration-preview/serve.cjs");

const host = "127.0.0.1";
const preview = buildPreview();
assert.equal(preview.revision,process.env.ANIME_EXPECTED_SHA || preview.revision);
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

const app = createServer((request,response) => {
    const url = new URL(request.url,"http://" + host);
    const result = respond(preview,request.method,url);
    console.log(request.method,url.pathname,result.status);
    response.writeHead(result.status,result.headers);
    response.end(result.body ?? undefined);
});
app.listen(43277,host,() => console.log("Home Screen preview " + preview.revision));

const control = createServer((request,response) => {
    if (request.method === "GET" && request.url === "/status") {
        response.writeHead(200,{"Content-Type":"application/json"});
        return response.end(JSON.stringify({revision:preview.revision,release:preview.release,online:app.listening}));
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
