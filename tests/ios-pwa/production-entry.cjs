"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const appPath = "/Anime/";
const manifestPath = appPath + "manifest.webmanifest";
const usesProductionEntry = release => Number(release.match(/^series-storage-integration-(\d+)$/u)?.[1]) >= 23;
const productionFile = (worktree, file) => readFileSync(resolve(worktree,file),"utf8").replace(/\r\n/g,"\n");
const sha256 = body => createHash("sha256").update(body).digest("hex");

function productionEntryEvidence(preview, worktree) {
    if (!usesProductionEntry(preview.release)) return null;
    const rootSha256 = sha256(productionFile(worktree,"index.html"));
    for (const pathname of [appPath,appPath + "index.html"]) {
        assert.equal(sha256(preview.files[pathname].body),rootSha256,`${pathname} must serve the exact production root HTML`);
    }
    return { pathname:appPath, rootSha256, firstSafariPath:null, prepareRequests:0 };
}

function observeProductionEntry(entry, request, url) {
    if (!entry || request.method !== "GET") return;
    if (url.pathname === "/prepare.js") entry.prepareRequests++;
    if (request.headers["user-agent"]?.includes("Safari/")) entry.firstSafariPath ??= url.pathname;
}

function assertProductionColdStart(entry) {
    assert.equal(entry?.firstSafariPath,appPath,"First Safari request must be for the production root");
    assert.equal(entry.prepareRequests,0,"The production root must start without preview preparation");
}

function productionManifest(worktree) {
    return productionFile(worktree,"manifest.webmanifest");
}

if (require.main === module) {
    const [worktree, release] = process.argv.slice(2);
    const production = usesProductionEntry(release);
    const iconName = production ? JSON.parse(productionManifest(worktree)).short_name : "追番整合驗收";
    assert.ok(iconName,"Expected the installed icon name");
    console.log(`let homeScreenExpectedRelease = ${JSON.stringify(release)}
let homeScreenEntryPath = ${JSON.stringify(production ? appPath : "/")}
let homeScreenAppDisplayName = ${JSON.stringify(iconName)}
let homeScreenHasLibraryRoute = ${production && existsSync(resolve(worktree,"library/index.html"))}`);
}

module.exports = { assertProductionColdStart, manifestPath, observeProductionEntry, productionEntryEvidence,
    productionManifest, usesProductionEntry };
