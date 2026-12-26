"use strict";

const prepare = document.getElementById("prepare");
const status = document.getElementById("status");
const openApp = document.getElementById("open-app");
const proofInput = document.getElementById("provider-evidence");
const proofStatus = document.getElementById("provider-evidence-status");
const publicProof = window.AnimePreviewProviderEvidence;
function showProof(proof) {
    proofStatus.textContent = proof ? `已在這台裝置保存 ${proof.evidence.entries.length} 筆公開證據，SHA-256 ${proof.sha256}`
        : "備份中可核對的關聯會自動比對。可補充公開證據以核對資料不足的作品。私人備份請在 App 資料管理選取。";
}
proofInput.addEventListener("change",async () => {
    if (!proofInput.files[0]) return;
    proofInput.disabled = true;
    try { showProof(await publicProof.save(await proofInput.files[0].arrayBuffer())); }
    catch (error) { proofStatus.textContent = error.message; }
    finally { proofInput.disabled = false; proofInput.value = ""; }
});
void publicProof.read().then(showProof,error => { proofStatus.textContent = error.message; })
    // The evidence status above Prepare can wrap to several lines. A pointer
    // released after that layout change would miss the button it pressed.
    .finally(() => { proofInput.disabled = false; prepare.disabled = false; });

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
    const channel = new MessageChannel();
    try {
        return await withDeadline(new Promise(resolve => {
            channel.port1.onmessage = event => {
                const report = event.data;
                const assets = report?.assets || [];
                resolve(report?.cacheVersion === preview.cacheVersion && Object.entries(preview.hashes)
                    .every(([file,expected]) => assets.some(asset => asset.file === file && asset.sha256 === expected)));
            };
            worker.postMessage({type:"GET_ACTIVE_SHELL_AUDIT"},[channel.port2]);
        }),2500);
    } catch { return false; }
    finally { channel.port1.close(); }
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
        void registration.update().catch(() => {});
        const deadline = Date.now() + 30000;
        for (;;) {
            const active = registration.active;
            if (active?.state === "activated" && !registration.installing && !registration.waiting && await readyCache()) {
                if (await checkActiveVersion(active)) break;
            }
            if (Date.now() >= deadline) {
                if (registration.waiting) {
                    throw new Error("新版已下載，仍有舊版驗收 App 開啟。請關閉本驗收站的 App 分頁及主畫面 App，再在此重試。");
                }
                throw new Error("無法確認新版離線資源。請確認連線，關閉舊版驗收 App 後重試。");
            }
            await new Promise(resolve => setTimeout(resolve,250));
        }
        // Cache stable settings/manifest before first launch so the isolated
        // App remains offline-capable even if network goes away immediately.
        const runtime = await caches.open(preview.runtimeCache);
        const required = ["sync-config.js","spotify-config.js","manifest.webmanifest","icons/app-icon.svg","events.json"];
        await withDeadline(Promise.all(required.map(async file => {
            const key = preview.base + file;
            const response = await fetch(key,{cache:"no-store",redirect:"error",credentials:"same-origin"});
            if (!response.ok) throw new Error("離線資源不完整：" + file);
            await runtime.put(key,response);
        })),15000);
        status.textContent = `離線資源已就緒 · ${preview.versionRoot.split("/")[1]}。開啟 App 後可核對實際運行版本。`;
        openApp.hidden = false;
    } catch (error) {
        status.textContent = error.message || String(error);
    } finally {
        prepare.disabled = false;
    }
});
