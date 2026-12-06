"use strict";

const { execFileSync } = require("node:child_process");
const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { resolve, join } = require("node:path");
const { buildSync } = require("esbuild");

const repo = resolve(__dirname, "../..");
const output = join(__dirname, "generated", "public");
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
const worker = readFileSync(join(repo, "sw.js"), "utf8");
const shell = worker.match(/^const SHELL_RELEASE = "([a-z0-9-]+)";/m)?.[1];
if (!shell) throw Error("Unable to identify the app's shared immutable core");
const shared = join(repo, "releases", shell);

mkdirSync(output, { recursive: true });
for (const file of ["index.html", "tracker.css"]) {
    copyFileSync(join(__dirname, "www", file), join(output, file));
}
copyFileSync(join(shared, "v11-core.js"), join(output, "v11-core.js"));
copyFileSync(join(shared, "vendor", "opencc-js-1.4.1-full.js"), join(output, "opencc.js"));
buildSync({ entryPoints: [join(__dirname, "src", "app.js")], outfile: join(output, "app.js"),
    bundle: true, format: "esm", platform: "browser", target: "safari16.4" });

writeFileSync(join(__dirname, "generated", "capacitor.config.json"), JSON.stringify({
    appId: "org.animetracker.ios", appName: "Anime Tracker", webDir: "public",
    server: { hostname: "localhost", iosScheme: "capacitor" },
    ios: { contentInset: "never", preferredContentMode: "mobile" }
}, null, 2) + "\n");
const evidence = { sha, sharedRelease: shell };
writeFileSync(join(output, "build.json"), JSON.stringify(evidence) + "\n");
console.log(JSON.stringify(evidence));
