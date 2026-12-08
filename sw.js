const SHELL_RELEASE = "series-storage-integration-14";
const CACHE_VERSION = "anime-tracker-v11-series-storage-integration-14";
const SHELL_CACHE_PREFIX = `${CACHE_VERSION}-shell-`;
const LEGACY_CACHE = "anime-tracker-v11-currently-watching-1";
const DATA_CACHE = "anime-tracker-runtime-v1";
const APP_SCOPE = new URL("./", self.location.href);
const appUrl = path => new URL(path, APP_SCOPE).href;
const releaseUrl = file => appUrl(`releases/${SHELL_RELEASE}/${file}`);
const HTML_PATHS = new Set([APP_SCOPE.pathname, new URL(appUrl("index.html")).pathname]);
const EVENTS_URL = appUrl("events.json");
const READY_URL = releaseUrl(".shell-ready");

// SHA-256 of the immutable UTF-8 release files, normalizing CRLF to LF.
const SHELL_HASHES = {
    "index.html": "f0b230e94be69ef19a6afc2c313b1c7b6b1a01beb1e18b273b10bc2ae5dbe921",
    "vendor/opencc-js-1.4.1-full.js": "f04e8f700d3a36b01a32bb0f051e6e5aff4b29dd1cb19f0787bb0c959abe36a8",
    "v11-core.js": "46b5dbfb5ec34ee27e319c8e4f798834166c87a16d08974b4e249cbbb0bfa7a6",
    "v11-ui.js": "50ac20231ee51f216d92c3d97b126d6d408c33ed06679933644b0b810f3c981c",
    "v11-styles.css": "8adb744d039b17dcd0b3471bb046a74f66d18611fb16478f831ec43a349b6f6a",
    "cross-media.js": "43717652508d44b16d6b192c49c82acedd3530bad71f2bf611532dfcf127ea01",
    "spotify-themes.js": "68c141762b9a0aaffa5af744b76ca3163f00eb54c34f0701a2e7972cbffe3266"
};

const shellFiles = Object.keys(SHELL_HASHES);
const shellPaths = new Map(shellFiles.map(file => [new URL(releaseUrl(file)).pathname, file]));
const shellFingerprint = JSON.stringify(SHELL_HASHES);
const stablePaths = new Set(["manifest.webmanifest", "icons/app-icon.svg", "spotify-config.js", "sync-config.js",
    ...shellFiles.filter(file => file !== "index.html")].map(file => new URL(appUrl(file)).pathname));
let preparingRelease;

function hasExpectedType(file, response) {
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (file.endsWith(".html")) return type === "text/html";
    if (file.endsWith(".css")) return type === "text/css";
    return /^(?:application|text)\/(?:javascript|ecmascript)$/u.test(type || "");
}

async function fetchShellAsset(file) {
    const url = releaseUrl(file);
    const response = await fetch(new Request(url, { cache:"no-store", redirect:"error" }));
    if (response.status !== 200 || response.redirected || !hasExpectedType(file, response)) {
        throw new Error(`Shell asset unavailable: ${file}`);
    }
    const text = (await response.clone().text()).replace(/\r\n/g, "\n");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actual !== SHELL_HASHES[file]) throw new Error(`Shell release mismatch: ${file}`);
    return [url, response];
}

async function findCompleteRelease() {
    const names = (await caches.keys()).filter(name => name.startsWith(SHELL_CACHE_PREFIX)).sort().reverse();
    for (const name of names) {
        const cache = await caches.open(name);
        const marker = await cache.match(READY_URL);
        if (!marker || await marker.text() !== shellFingerprint) continue;
        const files = await Promise.all(shellFiles.map(file => cache.match(releaseUrl(file))));
        if (files.every(Boolean)) return cache;
    }
    return null;
}

async function stageRelease() {
    // Keep the active cache untouched even when a fetch or Cache.put fails.
    const entries = await Promise.all(shellFiles.map(fetchShellAsset));
    const random = crypto.getRandomValues(new Uint32Array(2)).join("-");
    const name = `${SHELL_CACHE_PREFIX}${Date.now()}-${random}`;
    try {
        const cache = await caches.open(name);
        for (const [url, response] of entries) await cache.put(url, response);
        await cache.put(READY_URL, new Response(shellFingerprint));
        return cache;
    } catch (error) {
        await caches.delete(name).catch(() => {});
        throw error;
    }
}

function ensureRelease() {
    if (!preparingRelease) {
        preparingRelease = findCompleteRelease().then(cache => cache || stageRelease())
            .finally(() => { preparingRelease = undefined; });
    }
    return preparingRelease;
}

function shellUnavailable() {
    return new Response("目前無法讀取完整的網站快取，請在連線後重新開啟。", {
        status:503, headers:{ "Content-Type":"text/plain; charset=utf-8", "Cache-Control":"no-store" }
    });
}

async function serveRelease(file) {
    try {
        const cache = await ensureRelease();
        return await cache.match(releaseUrl(file)) || shellUnavailable();
    } catch { return shellUnavailable(); }
}

// Do not take over legacy documents before they close. The network still
// serves the complete legacy shell at its original paths while this waits.
self.addEventListener("install", event => event.waitUntil(ensureRelease()));

async function storageClientsAreSafe(sender) {
    try {
        if (!sender?.id) return false;
        const controlled = new Set((await self.clients.matchAll({ type:"window" })).map(client => client.id));
        if (!controlled.has(sender.id)) return false;
        const all = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
        return all.every(client => {
            const url = new URL(client.url);
            return url.origin !== APP_SCOPE.origin || !url.pathname.startsWith(APP_SCOPE.pathname)
                || controlled.has(client.id);
        });
    } catch { return false; }
}

async function getActiveShellAudit() {
    const cache = await findCompleteRelease();
    const assets = await Promise.all(shellFiles.map(async file => {
        const response = await cache?.match(releaseUrl(file));
        const digest = response && await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
        return {
            file, url:releaseUrl(file), expectedSha256:SHELL_HASHES[file],
            sha256:digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("") : null
        };
    }));
    return { release:SHELL_RELEASE, cacheVersion:CACHE_VERSION, cacheNames:await caches.keys(), assets };
}

self.addEventListener("message", event => {
    if (event.data?.type === "GET_ACTIVE_SHELL_AUDIT" && event.ports?.[0]) {
        const port = event.ports[0];
        event.waitUntil(getActiveShellAudit().then(report => port.postMessage(report),
            () => port.postMessage({ release:SHELL_RELEASE, cacheVersion:CACHE_VERSION, error:"無法讀取目前版本的快取" })));
        return;
    }
    if (event.data?.type === "CHECK_STORAGE_CLIENTS" && event.ports?.[0]) {
        event.waitUntil(storageClientsAreSafe(event.source).then(safe => event.ports[0].postMessage({
            type:"ANIME_SW_STORAGE_CLIENTS", release:SHELL_RELEASE, safe
        })));
        return;
    }
    if (event.data?.type !== "GET_CACHE_STATUS") return;
    event.waitUntil(caches.keys().then(cacheNames => event.source?.postMessage({
        type:"ANIME_SW_CACHE_STATUS", cacheVersion:CACHE_VERSION, cacheNames
    })));
});

async function matchData(cacheKey) {
    for (const name of [DATA_CACHE, LEGACY_CACHE]) {
        try {
            if (!await caches.has(name)) continue;
            const response = await (await caches.open(name)).match(cacheKey);
            if (response) return response;
        } catch {}
    }
    return undefined;
}

async function networkFirstData(request, cacheKey, events = false) {
    try {
        const response = await fetch(request, { cache:"no-store" });
        if (!response.ok) throw new Error("網站資源暫時無法取得");
        if (events) {
            const payload = await response.clone().json();
            if (!payload || typeof payload !== "object") throw new Error("活動資料格式無效");
        }
        try { await (await caches.open(DATA_CACHE)).put(cacheKey, response.clone()); }
        catch { /* Cache quota must not prevent a successful network response. */ }
        return response;
    } catch (error) {
        const cached = await matchData(cacheKey);
        if (cached) return cached;
        throw error;
    }
}

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    if (url.origin !== APP_SCOPE.origin || !url.pathname.startsWith(APP_SCOPE.pathname)) return;
    const navigation = event.request.mode === "navigate";
    if (navigation && HTML_PATHS.has(url.pathname)) {
        event.respondWith(serveRelease("index.html"));
        return;
    }
    const file = shellPaths.get(url.pathname);
    if (file) {
        // The app only runs at the canonical entry, keeping one manifest
        // identity and resolving legacy service URLs against the app root.
        if (file === "index.html" && navigation) event.respondWith(Response.redirect(APP_SCOPE.href));
        else event.respondWith(!navigation && url.href === releaseUrl(file)
            ? serveRelease(file) : Promise.resolve(shellUnavailable()));
        return;
    }
    if (url.pathname === new URL(EVENTS_URL).pathname) {
        const cacheKey = new URL(url);
        cacheKey.searchParams.delete("t");
        event.respondWith(networkFirstData(event.request, cacheKey.href, true));
        return;
    }
    if (!navigation && stablePaths.has(url.pathname)) {
        event.respondWith(networkFirstData(event.request, url.href));
    }
});
