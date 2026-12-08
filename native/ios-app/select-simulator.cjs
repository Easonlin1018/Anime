"use strict";

const { execFileSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");

function simulator(args) {
    return execFileSync("xcrun", ["simctl", ...args], {
        // The first hosted Intel invocation can wait for the installed runtime images to mount.
        encoding: "utf8", timeout: args[0] === "list" ? 360_000 : 120_000, killSignal: "SIGKILL"
    }).trim();
}

const [output, expectedVersion] = process.argv.slice(2);
if (!output) throw Error("Specify where to record the selected iOS Simulator");
const inventory = JSON.parse(simulator(["list", "--json"]));
const runtime = inventory.runtimes.filter(entry => entry.isAvailable && entry.identifier.includes("SimRuntime.iOS-")
    && (!expectedVersion || entry.version === expectedVersion))
    .sort((left, right) => right.version.localeCompare(left.version, "en", { numeric: true }))[0];
if (!runtime) throw Error(`This Mac runner has no available iOS Simulator runtime${expectedVersion ? ` at version ${expectedVersion}` : ""}`);

const preferredType = "com.apple.CoreSimulator.SimDeviceType.iPhone-17";
const available = (inventory.devices[runtime.identifier] ?? []).filter(device => device.isAvailable);
const existing = available.find(device => device.deviceTypeIdentifier === preferredType)
    ?? available.find(device => device.name.startsWith("iPhone"));
let selected;
if (existing) {
    selected = { udid: existing.udid, name: existing.name, created: false };
} else {
    const type = inventory.devicetypes.find(entry => entry.identifier === preferredType)
        ?? inventory.devicetypes.find(entry => entry.name.startsWith("iPhone"));
    if (!type) throw Error("This Mac runner has no usable iPhone Simulator device type");
    const name = `${type.name} Anime Tracker QA`;
    const udid = simulator(["create", name, type.identifier, runtime.identifier]);
    selected = { udid, name, created: true };
}

if (!/^[0-9a-f-]{36}$/iu.test(selected.udid)) throw Error("CoreSimulator returned an invalid device ID");
writeFileSync(output, JSON.stringify({ ...selected, runtime: runtime.identifier, ios: runtime.version }, null, 2) + "\n");
console.log(selected.udid);
