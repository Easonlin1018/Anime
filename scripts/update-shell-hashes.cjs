"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const workerPath = path.join(root, "sw.js");
const worker = fs.readFileSync(workerPath, "utf8").replace(/\r\n/g, "\n");
const release = worker.match(/^const SHELL_RELEASE = "([a-z0-9-]+)";/m)[1];
require("./release-notes.cjs").build(root, release, process.argv.includes("--check"));
const hashBlock = /^const SHELL_HASHES = (\{[\s\S]*?^\});/m;
const files = Object.keys(JSON.parse(worker.match(hashBlock)[1]));
const releaseRoot = path.join(root, "releases", release);
const digest = text => createHash("sha256").update(text).digest("hex");
const hashes = Object.fromEntries(files.map(file => {
    const text = fs.readFileSync(path.join(releaseRoot, file), "utf8")
        .replace(/^\uFEFF/u, "").replace(/\r\n/g, "\n");
    return [file, digest(text)];
}));
const indexPath = path.join(releaseRoot, "index.html");
const index = fs.readFileSync(indexPath,"utf8").replace(/^\uFEFF/u,"").replace(/\r\n/g,"\n");
const scriptIntegrity = new RegExp(`(<script src="releases/${release}/([^"]+\\.js)" integrity=")[^"]+"`, "gu");
const updatedIndex = index.replace(scriptIntegrity, (_, before, file) => {
    if (!hashes[file]) throw Error("Integrity was specified for a JS file outside the verified shell: " + file);
    return before + "sha256-" + Buffer.from(hashes[file],"hex").toString("base64") + '"';
});
hashes["index.html"] = digest(updatedIndex);
const updated = worker.replace(hashBlock, `const SHELL_HASHES = ${JSON.stringify(hashes, null, 4)};`);
if (process.argv.includes("--check")) {
    if (updatedIndex !== index) throw new Error("App script integrity does not match the immutable release files");
    if (updated !== worker) throw new Error("SW shell hashes do not match the immutable release files");
} else {
    if (updatedIndex !== index) fs.writeFileSync(indexPath, updatedIndex);
    fs.writeFileSync(workerPath, updated);
}
