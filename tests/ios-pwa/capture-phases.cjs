"use strict";

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [device, output] = process.argv.slice(2);
const logPath = path.join(output,"xcodebuild.log");
const destination = path.join(output,"screenshots");
const manifest = path.join(destination,"manifest.json");
fs.mkdirSync(destination,{recursive:true});

const captures = [];
const seen = new Set();
let cursor = 0;
let partial = "";
let capturing = false;
let stopped = false;
let nextCapture;

function saveManifest() {
    fs.writeFileSync(manifest,JSON.stringify(captures,null,2) + "\n");
}

function capture(phase) {
    capturing = true;
    phase.startedAt = new Date().toISOString();
    const fileName = phase.name + ".png";
    const pending = path.join(destination,phase.name + ".pending.png");
    execFile("xcrun",["simctl","io",device,"screenshot",pending],{timeout:8_000,killSignal:"SIGKILL"},error => {
        try {
            if (error) throw error;
            const png = fs.readFileSync(pending);
            if (png.length < 24 || png.subarray(0,8).toString("hex") !== "89504e470d0a1a0a"
                || png.toString("ascii",12,16) !== "IHDR" || !png.readUInt32BE(16) || !png.readUInt32BE(20)) {
                throw Error("simctl returned an invalid PNG");
            }
            fs.renameSync(pending,path.join(destination,fileName));
            phase.file = fileName;
            phase.status = "captured";
        } catch (failure) {
            phase.status = "failed";
            phase.error = failure.killed ? "simctl screenshot exceeded 8 seconds" : failure.message;
        } finally {
            fs.rmSync(pending,{force:true});
            phase.completedAt = new Date().toISOString();
            capturing = false;
            saveManifest();
            if (nextCapture) {
                const queued = nextCapture;
                nextCapture = undefined;
                capture(queued);
            }
        }
    });
}

function observe(line) {
    const name = /\bANIME_QA_PHASE ([a-z0-9-]+)\s*$/i.exec(line)?.[1];
    if (!name || seen.has(name)) return;
    seen.add(name);
    const phase = {name,observedAt:new Date().toISOString(),status:"pending"};
    captures.push(phase);
    if (capturing) {
        if (nextCapture) {
            nextCapture.status = "skipped";
            nextCapture.error = "Superseded by a newer phase";
        }
        nextCapture = phase;
    } else {
        capture(phase);
    }
    saveManifest();
}

function scan() {
    if (!fs.existsSync(logPath)) return;
    const log = fs.openSync(logPath,"r");
    try {
        const buffer = Buffer.alloc(65536);
        let count;
        while ((count = fs.readSync(log,buffer,0,buffer.length,cursor)) > 0) {
            cursor += count;
            const lines = (partial + buffer.toString("utf8",0,count)).split("\n");
            partial = lines.pop();
            lines.forEach(observe);
        }
    } finally {
        fs.closeSync(log);
    }
}

function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    scan();
    saveManifest();
}

saveManifest();
const timer = setInterval(scan,250);
const deadline = setTimeout(stop,20 * 60 * 1000);
deadline.unref();
process.on("SIGINT",stop);
process.on("SIGTERM",stop);
