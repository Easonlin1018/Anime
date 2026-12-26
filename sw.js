const SHELL_RELEASE = "series-storage-integration-46";
const CACHE_VERSION = "anime-tracker-v11-series-storage-integration-46";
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
    "vendor/supabase-2.120.1.js": "cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246",
    "index.html": "b65515da16cb22730d8f971dfef8ddba64deacab73bf350c4751595639f6230a",
    "vendor/opencc-js-1.4.1-full.js": "f04e8f700d3a36b01a32bb0f051e6e5aff4b29dd1cb19f0787bb0c959abe36a8",
    "v11-core.js": "ab24781eaf1faff26868cf1bfb95f5291b7547d963215fc685cbaeb0a41072b5",
    "v11-ui.js": "ba6dff6f611158592a46cf75ec668ee35f35076970a2fa878add7ffa6dc3f667",
    "v11-styles.css": "acc5be698fdb81fed87a18d273705b4ba5efd27e93b62a7630cb7cda23685079",
    "cross-media.js": "efe4a328411606c85d619b8dc22be29082e6855adcd0775fe0b10d99cdf2410b",
    "spotify-themes.js": "02da871d9455209d732e66714f9c3509b12e10e793ae1a243993c5df51e2ea10",
    "library-core.js": "ecebbae5d0554b6ba7e4b449b9f30d27bc2b34805b35a7ae684ba29f5bbe3c4c",
    "library-sources.js": "3eb0566c31cfddfc8dad7d5ef7ce6f1c2b16a8b68a7839924514925c2da55036",
    "library-store.js": "f23580e1c90df2b6a709b0ee9407e6fc4d2486354af77f1f7104e2986235ba96",
    "library-books.js": "93bb55e127d0d6cfe295df2d80a2e8dc056131daab0fbac286dd9d0aabe2846c",
    "library-reader.js": "0b9394233b7389cf2922b952613a2848c8d20d119f15544a6600aaad2b991a87",
    "library-explore.js": "87490c14e76375821935dcb8777fdf3c53862e0c4bc70712a92aebe652b8f295",
    "library-studio.js": "f0f6935a2436f323f9201b9bfd51bb8e0bdbc0d868cc326b0342389f476940de"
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
    const received = new TextDecoder("utf-8", { ignoreBOM:true, fatal:true }).decode(await response.clone().arrayBuffer());
    const text = received.replace(/^\uFEFF/u, "").replace(/\r\n/g, "\n");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actual !== SHELL_HASHES[file]) throw new Error(`Shell release mismatch: ${file}`);
    if (text === received) return [url, response];

    // Cache the verified bytes so the served response and script SRI also match.
    const headers = new Headers(response.headers);
    for (const name of ["content-encoding", "content-length", "etag", "content-md5", "digest"]) headers.delete(name);
    return [url, new Response(text, { status:response.status, headers })];
}

async function findCompleteRelease() {
    const names = (await caches.keys()).filter(name => name.startsWith(SHELL_CACHE_PREFIX)).sort().reverse();
    for (const name of names) {
        const cache = await caches.open(name);
        const marker = await cache.match(READY_URL);
        if (!marker || await marker.text() !== shellFingerprint) continue;
        const files = await Promise.all(shellFiles.map(file => cache.match(releaseUrl(file))));
        if (files.every(Boolean)) return { cache, files };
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
        // Write distinct verified files together. Do not publish the marker or
        // discard the staging cache until every outstanding write has settled.
        const writes = await Promise.allSettled(entries.map(async ([url, response]) => cache.put(url, response)));
        const failed = writes.find(write => write.status === "rejected");
        if (failed) throw failed.reason;
        await cache.put(READY_URL, new Response(shellFingerprint));
        return cache;
    } catch (error) {
        await caches.delete(name).catch(() => {});
        throw error;
    }
}

function ensureRelease() {
    if (!preparingRelease) {
        preparingRelease = findCompleteRelease().then(found => found?.cache || stageRelease())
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

// Leave already-open app documents with their current worker. The network
// entry waits for the verified release before it opens an app document.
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
    const found = await findCompleteRelease();
    const assets = await Promise.all(shellFiles.map(async (file, index) => {
        const response = found?.files[index];
        const digest = response && await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
        return {
            file, url:releaseUrl(file), expectedSha256:SHELL_HASHES[file],
            sha256:digest ? Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("") : null
        };
    }));
    const verified = assets.every(asset => asset.sha256 === asset.expectedSha256);
    return { release:SHELL_RELEASE, cacheVersion:CACHE_VERSION, verified, cacheNames:await caches.keys(), assets };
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

// Keep this shape check aligned with the app's direct-fetch guard.
function isValidEventFeed(data) {
    const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
    const isId = id => (typeof id === "string" && id.trim()) || Number.isSafeInteger(id);
    const isEventList = value => Array.isArray(value) && value.every(item => isObject(item)
        && isId(item.id)
        && typeof item.title === "string" && item.title.trim()
        && ["locations","workTitles","matchedAliases","alternateSourceUrls"].every(key => item[key] == null
            || (Array.isArray(item[key]) && item[key].every(part => typeof part === "string")))
        && ["publishedAt","updatedAt","discoveredAt"].every(key => item[key] == null || typeof item[key] === "string")
        && (item.eventAliasIds == null || (Array.isArray(item.eventAliasIds) && item.eventAliasIds.every(isId)))
        && ["duplicateSources","eventSources"].every(key => item[key] == null
            || (Array.isArray(item[key]) && item[key].every(source => isObject(source) && typeof source.url === "string"))));
    return isObject(data) && isEventList(data.events)
        && (!Object.hasOwn(data, "archive") || isEventList(data.archive))
        && (!Object.hasOwn(data, "meta") || isObject(data.meta));
}

async function validEventResponse(response) {
    try { return response.ok && isValidEventFeed(await response.clone().json()); }
    catch { return false; }
}

async function matchData(cacheKey, events) {
    for (const name of [DATA_CACHE, LEGACY_CACHE]) {
        try {
            if (!await caches.has(name)) continue;
            const response = await (await caches.open(name)).match(cacheKey);
            if (response && (!events || await validEventResponse(response))) return response;
        } catch {}
    }
    return undefined;
}

async function networkFirstData(request, cacheKey, events = false) {
    let invalidFeed = false;
    try {
        const response = await fetch(request, { cache:"no-store" });
        if (!response.ok) throw new Error("網站資源暫時無法取得");
        if (events && !await validEventResponse(response)) {
            invalidFeed = true;
            throw new Error("活動資料格式無效");
        }
        try { await (await caches.open(DATA_CACHE)).put(cacheKey, response.clone()); }
        catch { /* Cache quota must not prevent a successful network response. */ }
        return response;
    } catch (error) {
        const cached = await matchData(cacheKey, events);
        if (events && (cached || invalidFeed)) {
            const headers = { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
                "X-Anime-Event-Fallback":invalidFeed ? "invalid-feed" : "unavailable" };
            return new Response(cached?.body ?? null, { status:cached ? 200 : 502, headers });
        }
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
