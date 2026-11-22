"use strict";

const prepare = document.getElementById("prepare");
const status = document.getElementById("status");
const openApp = document.getElementById("open-app");

async function withDeadline(promise, delay) {
    let timer;
    try {
        return await Promise.race([promise,new Promise((_,reject) => {
            timer = setTimeout(() => reject(new Error("離線資源下載逾時。請檢查連線後重試。")),delay);
        })]);
    } finally { clearTimeout(timer); }
}

async function readyCache() {
    const root = new URL(preview.base + preview.versionRoot,location.origin);
    const expected = JSON.stringify(preview.hashes);
    for (const name of await caches.keys()) {
        if (!name.startsWith(preview.cacheVersion + "-shell-")) continue;
        const cache = await caches.open(name);
        const marker = await cache.match(new URL(".shell-ready",root).href);
        if (!marker || await marker.text() !== expected) continue;
        const assets = await Promise.all(Object.keys(preview.hashes)
            .map(file => cache.match(new URL(file,root).href)));
        if (assets.every(Boolean)) return true;
    }
    return false;
}

async function checkActiveVersion(worker) {
    let listener;
    try {
        return await withDeadline(new Promise(resolve => {
            listener = event => {
                if (event.source?.scriptURL !== worker.scriptURL || event.data?.type !== "ANIME_SW_CACHE_STATUS") return;
                resolve(event.data.cacheVersion === preview.cacheVersion);
            };
            navigator.serviceWorker.addEventListener("message",listener);
            worker.postMessage({type:"GET_CACHE_STATUS"});
        }),3000);
    } finally {
        if (listener) navigator.serviceWorker.removeEventListener("message",listener);
    }
}

prepare.addEventListener("click",async () => {
    prepare.disabled = true;
    openApp.hidden = true;
    status.textContent = "正在驗證 App 離線資源…";
    try {
        if (!isSecureContext || !navigator.serviceWorker || !window.indexedDB || !window.caches) {
            throw new Error("目前的瀏覽器無法使用安全離線儲存。請在一般 Safari 分頁開啟。");
        }
        const registration = await withDeadline(navigator.serviceWorker.register(preview.base + "sw.js",{
            scope:preview.base,updateViaCache:"none"
        }),15000);
        for (let attempt = 0; attempt < 120; attempt++) {
            const active = registration.active;
            if (active?.state === "activated" && !registration.installing && !registration.waiting && await readyCache()) {
                if (await checkActiveVersion(active)) break;
            }
            if (attempt === 119) throw new Error("離線 App 尚未完成安裝。請關閉舊的驗收分頁後重試。");
            await new Promise(resolve => setTimeout(resolve,250));
        }
        // Cache stable settings/manifest before first launch so the isolated
        // App remains offline-capable even if network goes away immediately.
        const runtime = await caches.open(preview.runtimeCache);
        const required = ["sync-config.js","spotify-config.js","manifest.webmanifest","icons/app-icon.svg","events.json"];
        await withDeadline(Promise.all(required.map(async file => {
            const key = preview.base + file;
            const response = await fetch(key,{cache:"no-store",redirect:"error",credentials:"omit"});
            if (!response.ok) throw new Error("離線資源不完整：" + file);
            await runtime.put(key,response);
        })),15000);
        status.textContent = "離線資源已就緒。請開啟整合版 App。";
        openApp.hidden = false;
    } catch (error) {
        status.textContent = error.message || String(error);
    } finally {
        prepare.disabled = false;
    }
});
