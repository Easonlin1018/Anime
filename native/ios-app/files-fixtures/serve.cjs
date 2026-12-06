"use strict";

const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const host = "0.0.0.0";
const port = 43279;
const fixtures = new Map([
    ["/collection", "Anime QA Collection.json"],
    ["/archive", "Anime QA Restore Archive.json"]
]);
const contents = new Map([...fixtures].map(([route, name]) => [route, readFileSync(join(__dirname, name))]));
const index = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Anime Files QA</title></head>
<body><h1>Anime Files QA</h1>
<p><a href="/collection" download="${fixtures.get("/collection")}">Download collection fixture</a></p>
<p><a href="/archive" download="${fixtures.get("/archive")}">Download restore archive fixture</a></p>
</body></html>`;

createServer((request, response) => {
    const route = request.url;
    if (request.method !== "GET" && request.method !== "HEAD") {
        return response.writeHead(405, { Allow: "GET, HEAD" }).end();
    }
    if (route === "/") {
        if (request.method === "GET") {
            console.log(`Served fixture index to ${request.headers["user-agent"] ?? "unknown"}`);
        }
        return response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(index);
    }
    const body = contents.get(route);
    if (!body) return response.writeHead(404).end();
    response.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${fixtures.get(route)}"`,
        "Content-Length": body.length,
        "Cache-Control": "no-store"
    });
    if (request.method === "GET") {
        response.on("finish", () => console.log(`Served ${route} ${body.length} bytes to ${request.headers["user-agent"] ?? "unknown"}`));
    }
    response.end(body);
}).listen(port, host, () => console.log(`Files fixture server at http://${host}:${port}/`));
