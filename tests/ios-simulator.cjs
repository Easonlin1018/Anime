"use strict";

const { execFileSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const iosRuntime = "com.apple.CoreSimulator.SimRuntime.iOS-";
const iphoneType = "com.apple.CoreSimulator.SimDeviceType.iPhone-";
const validUdid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function versionNumber(version = "") {
    const [major, minor = 0, patch = 0] = version.split(".").map(Number);
    return major * 65_536 + minor * 256 + patch;
}

function simctl(args, timeout, evidence) {
    try {
        return execFileSync("xcrun",["simctl",...args],{
            encoding:"utf8", timeout, killSignal:"SIGKILL", maxBuffer:8 * 1024 * 1024
        }).trim();
    } catch (error) {
        writeFileSync(path.join(evidence,"simulator-command-errors.txt"),
            `xcrun simctl ${args.join(" ")}: ${error.message}\n`,{flag:"a"});
        throw error;
    }
}

function compatibleTypes(runtime, deviceTypes) {
    if (Array.isArray(runtime.supportedDeviceTypes)) return runtime.supportedDeviceTypes;
    const version = versionNumber(runtime.version);
    return deviceTypes.filter(type =>
        (type.minRuntimeVersion ?? versionNumber(type.minRuntimeVersionString)) <= version
        && version <= (type.maxRuntimeVersion ?? versionNumber(type.maxRuntimeVersionString || "65535.255.255")));
}

async function iphoneSimulator(evidence) {
    mkdirSync(evidence,{recursive:true});
    const inventoryPath = path.join(evidence,"simulators.json");
    const preferredName = process.env.ANIME_SIMULATOR_NAME || "iPhone 17";
    const requiredVersion = process.env.ANIME_SIMULATOR_IOS;
    console.error("Waiting for CoreSimulator to list installed iOS runtimes");
    let raw;
    try { raw = simctl(["list","--json"],120_000,evidence); }
    catch (error) {
        if (error.code !== "ETIMEDOUT") throw error;
        console.error("CoreSimulator inventory timed out after 120 seconds; retrying once");
        await delay(3000);
        raw = simctl(["list","--json"],90_000,evidence);
    }
    writeFileSync(inventoryPath,raw + "\n");
    const inventory = JSON.parse(raw);
    // The Home Screen XCTest relies on the iOS 26 Open as Web App control.
    const runtimes = (inventory.runtimes ?? []).filter(runtime => runtime.isAvailable
        && runtime.identifier.startsWith(iosRuntime) && versionNumber(runtime.version) >= versionNumber("26")
        && (!requiredVersion || runtime.version === requiredVersion))
        .sort((left,right) => versionNumber(right.version) - versionNumber(left.version)
            || left.identifier.localeCompare(right.identifier));
    if (!runtimes.length) {
        throw Error(`No available installed iOS ${requiredVersion || "26 or newer"} Simulator runtime. See ${inventoryPath}.`);
    }

    const available = runtimes.flatMap(runtime => (inventory.devices?.[runtime.identifier] ?? [])
        .filter(device => device.isAvailable && validUdid.test(device.udid)
            && (device.deviceTypeIdentifier?.startsWith(iphoneType) || /^iPhone(?:\s|$)/u.test(device.name)))
        .sort((left,right) => left.name.localeCompare(right.name,"en",{numeric:true}) || left.udid.localeCompare(right.udid))
        .map(device => ({runtime, device})));
    let selected = available.find(entry => entry.device.name === preferredName) ?? available[0];
    if (!selected) {
        for (const runtime of runtimes) {
            const types = compatibleTypes(runtime,inventory.devicetypes ?? [])
                .filter(type => type.identifier.startsWith(iphoneType))
                .sort((left,right) => left.identifier.localeCompare(right.identifier,"en",{numeric:true}));
            const type = types.find(entry => entry.name === preferredName) ?? types[0];
            if (!type) continue;
            const name = `Anime Tracker QA ${type.name}`;
            const udid = simctl(["create",name,type.identifier,runtime.identifier],45_000,evidence);
            if (!validUdid.test(udid)) throw Error("CoreSimulator returned an invalid device identifier");
            selected = {runtime, device:{name,udid,deviceTypeIdentifier:type.identifier,state:"Shutdown"}, created:true};
            break;
        }
    }
    if (!selected) throw Error(`No iPhone model is compatible with the installed runtimes. See ${inventoryPath}.`);
    const result = { ...selected.device, runtime:selected.runtime.identifier, ios:selected.runtime.version,
        created:selected.created ?? false };
    writeFileSync(path.join(evidence,"simulator.json"),JSON.stringify(result,null,2) + "\n");
    console.error(`Selected ${result.name} (${result.udid}), iOS ${result.ios}, created: ${result.created}`);
    return result;
}

module.exports = { iphoneSimulator };

if (require.main === module) {
    if (!process.argv[2]) throw Error("Specify an output directory for the Simulator inventory");
    iphoneSimulator(process.argv[2]).then(device => console.log(device.udid)).catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
