"use strict";

const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { promisify } = require("node:util");
const { assertProductionColdStart, observeProductionEntry, productionEntryEvidence } = require("./production-entry.cjs");
const { nativeSyncFlow } = require("./safari-sync-flow.cjs");
const { installSyncProbe } = require("./sync-probe.cjs");

const exec = promisify(execFile);
const host = "127.0.0.1";
const port = 43279;
const origin = "http://" + host + ":" + port;

// Only Safari's second, non-WebDriver session uses this origin. Use the first
// session's exact test data. Do not let this origin access the real backend.
function syncServer(preview, worktree, seed) {
    const { respond } = require(join(worktree,"tools/integration-preview/serve.cjs"));
    const entry = productionEntryEvidence(preview,worktree);
    const config = preview.files["/Anime/sync-config.js"];
    const script = ";(" + nativeSyncFlow.toString() + ")(" + installSyncProbe.toString() + ");\n";
    const isolated = { ...preview, files:{ ...preview.files,
        "/Anime/sync-config.js":{ ...config, body:config.body + script }
    } };
    const reports = [];
    const app = createServer((request,response) => {
        if (request.headers.host !== host + ":" + port) return response.writeHead(403).end();
        const url = new URL(request.url,origin);
        observeProductionEntry(entry,request,url);
        if (url.pathname.startsWith("/__qa/")) {
            if (request.headers["x-anime-qa"] !== "safari-sync" ||
                (request.headers.origin && request.headers.origin !== origin)) return response.writeHead(403).end();
            response.setHeader("Cache-Control","no-store");
            if (request.method==="GET" && url.pathname==="/__qa/seed") {
                return response.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(seed));
            }
            if (request.method==="POST" && url.pathname==="/__qa/result") {
                let message = "";
                request.setEncoding("utf8");
                request.on("data",chunk => {
                    if (message.length + chunk.length > 16384) request.destroy();
                    else message += chunk;
                });
                request.on("end",() => {
                    try { reports.push(JSON.parse(message)); }
                    catch { return response.writeHead(400).end(); }
                    response.writeHead(204).end();
                });
                return;
            }
            return response.writeHead(404).end();
        }
        const result = respond(isolated,request.method,url);
        // Add just the two local evidence endpoints to the test HTML policy.
        const csp = "Content-Security-Policy";
        if (result.headers["Content-Type"]?.startsWith("text/html")) {
            result.headers[csp] = result.headers[csp].replace("connect-src ",
                "connect-src " + origin + "/__qa/seed " + origin + "/__qa/result ");
        }
        response.writeHead(result.status,result.headers);
        response.end(result.body ?? undefined);
    });
    return { app, reports, entry };
}

function verifyResult(preview, reports, entry) {
    assertProductionColdStart(entry);
    assert.equal(reports.length,1,"Expected exactly one native result");
    const [result] = reports;
    assert.ok(!result.error,result.error);
    assert.equal(result.revision,preview.revision);
    assert.equal(result.release,preview.release);
    const prefix="/Anime/releases/"+preview.release+"/";
    assert.equal(result.verifiedFiles,Object.keys(preview.files).filter(k=>k.startsWith(prefix)).length);
    const nav='nav [data-v11-page="data"]', to='[data-v11-go-to="sync"]';
    assert.deepEqual(result.interactions.map(tap=>tap.selector),[nav,to,nav,to,'[data-sync="sync"]',
        'nav [data-v11-page="currently-watching"]',
        '#v11-currently-list [data-progress-action=increment][data-anime-id=category-audit-b-2]']);
    for (const tap of result.interactions) {
        assert.equal(tap.method,"XCTest tap");
        assert.equal(tap.activation,"trusted");
        assert.deepEqual(tap.events.map(e=>e.type),["touchstart","touchend","click"]);
        assert.ok(tap.events.every(e=>e.hit && e.trusted));
    }
    const d=result.details;
    assert.deepEqual([d.active,d.history,d.restorePointsVerified],[400,4000,3]);
    assert.deepEqual([d.taps,d.trusted,d.reads,d.confirmations,d.unexpected],[1,1,1,1,0]);
    assert.ok(d.unconfiguredVisible && d.inFlightVisible && d.nativeCancellation && d.unchanged && d.unbound);
    assert.deepEqual(d.progress,{from:5,to:6,historyBefore:4000,historyAfter:4001});
    return result;
}

async function runNativeSync(preview, worktree, seed, udid, evidence) {
    const {app,reports,entry} = syncServer(preview,worktree,seed);
    const dir=mkdtempSync(join(tmpdir(),"safari-sync-"));
    // Reuse the signing-free host and scheme without changing the Home Screen suite.
    mkdirSync(join(dir,"Generated"));
    for (const name of ["Project.yml","TestHost.swift"]) copyFileSync(join(__dirname,name),join(dir,name));
    copyFileSync(join(__dirname,"SafariSyncTests.swift"),join(dir,"HomeScreenTests.swift"));
    writeFileSync(join(dir,"Generated/ExpectedProduct.swift"),
        "let homeScreenExpectedRelease = " + JSON.stringify(preview.release) + "\n");
    await exec("xcodegen",["generate","--spec","Project.yml"],{cwd:dir,timeout:60000});
    await new Promise((resolve,reject) => {
        app.once("error",reject);
        app.listen(port,host,resolve);
    });
    const bundle=join(evidence,"SafariSync.xcresult");
    try {
        const result=await exec("xcodebuild",["test","-project","AnimeHomeScreenQA.xcodeproj","-scheme","AnimeHomeScreenQA",
            "-destination","platform=iOS Simulator,id="+udid,"-destination-timeout","120",
            "-parallel-testing-enabled","NO","-resultBundlePath",bundle],{cwd:dir,timeout:600000,maxBuffer:32*1024*1024});
        writeFileSync(join(evidence,"native-sync.log"),result.stdout + result.stderr);
        assert.ok(result.stdout.includes("ANIME_QA_SAFARI_NATIVE_CANCEL "+preview.release));
        assert.ok(result.stdout.includes("ANIME_QA_SAFARI_NATIVE_PROGRESS "+preview.release));
        assert.ok(result.stdout.includes("** TEST SUCCEEDED **"));
        return verifyResult(preview,reports,entry);
    } catch (error) {
        if (error.stdout || error.stderr) writeFileSync(join(evidence,"native-sync.log"),error.stdout + error.stderr);
        throw error;
    } finally {
        writeFileSync(join(evidence,"native-sync.json"),JSON.stringify({udid,entry,reports},null,2));
        app.close();
        app.closeAllConnections();
    }
}

module.exports={runNativeSync,syncServer,verifyResult};
