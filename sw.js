const SHELL_RELEASE = "series-storage-integration-49";
const CACHE_VERSION = "anime-tracker-v11-series-storage-integration-49";
const SHELL_CACHE_PREFIX = `${CACHE_VERSION}-shell-`;
const LEGACY_CACHE = "anime-tracker-v11-currently-watching-1";
const DATA_CACHE = "anime-tracker-runtime-v1";
const APP_SCOPE = new URL("./", self.location.href);
const appUrl = path => new URL(path, APP_SCOPE).href;
const releaseUrl = file => appUrl(`releases/${SHELL_RELEASE}/${file}`);
const HTML_PATHS = new Set(["","index.html","library","library/","library/index.html"]
    .map(path => new URL(appUrl(path)).pathname));
const EVENTS_URL = appUrl("events.json");
const READY_URL = releaseUrl(".shell-ready");

// SHA-256 of the immutable UTF-8 release files, normalizing CRLF to LF.
const SHELL_HASHES = {
    "vendor/supabase-2.120.1.js": "cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246",
    "index.html": "95a5c3f5aad005822480d829e08690835cfad1069461db2b42a99456f24ce4c0",
    "vendor/opencc-js-1.4.1-full.js": "f04e8f700d3a36b01a32bb0f051e6e5aff4b29dd1cb19f0787bb0c959abe36a8",
    "v11-core.js": "1d35ee0f0c37e687610202b92418a86b5e31fea49a9e00a748f67f2d104509ce",
    "v11-ui.js": "13d05ad57de545662b354ccdb0594f7146b387f35a1a936f5dc0d4538b16b0ec",
    "v11-styles.css": "64f4dfec490ca736761e839093ab737bc1245aeae43fbddf2556c0a91bea9d41",
    "cross-media.js": "5366e91377ac972820824b5bb4fa5cf2f8b3421ae5bb6a33d79e0d33e93e4404",
    "spotify-themes.js": "02da871d9455209d732e66714f9c3509b12e10e793ae1a243993c5df51e2ea10",
    "library-core.js": "ecebbae5d0554b6ba7e4b449b9f30d27bc2b34805b35a7ae684ba29f5bbe3c4c",
    "library-sources.js": "3eb0566c31cfddfc8dad7d5ef7ce6f1c2b16a8b68a7839924514925c2da55036",
    "library-store.js": "a2ff69bf3d87cfe28f19d2744704b1b78dac8f6a9597582ee5299bfef15ee4fe",
    "library-books.js": "5b3ba93bf5dd21822f3b5802e6a8561a81fc87a31833b669d1e211e927e6b3b6",
    "library-sync.js": "3760ab7acd1957cacb2649e6100ec2dfde70ef25a21475c6ad22b6a33203c060",
    "library-cloud.js": "c53e21b4eadf75e3fdee5b0223bea75da9f3f254eb57ca560230c622af592e82",
    "library-year-poster.js": "8d3ecdbe648bcd4265ab3c5bbcf49afc1eda228f5e681bde42eaf204905f0fd3",
    "library-story.js": "7f3ea321ea3b5239c0b8287167dc16bef80fcee0ba27a3c3c68ecde5a015efd9",
    "library-reader.js": "28b3d9ab20dc744ddf89df031b58da2256669a9b7a1f226bbbf5c8756b53ff60",
    "library-explore.js": "87490c14e76375821935dcb8777fdf3c53862e0c4bc70712a92aebe652b8f295",
    "release-notes.js": "3ce95024dab56922a1e97936b9f4030e59054384c88a11a20e9a0861cb1983d5",
    "library-studio.js": "c6d578f1bb338aae5ae387d7240fa6b849dcdc814f7437518a16974e5fe4e162"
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

async function assetHash(file, response) {
    if (!response || response.status !== 200 || response.redirected || !hasExpectedType(file, response)) return null;
    const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
}

async function inspectCache(cache) {
    const assets = await Promise.all(shellFiles.map(async file => {
        const url = releaseUrl(file);
        let sha256 = null;
        try { sha256 = await assetHash(file,await cache?.match(url)); }
        catch { /* Unreadable bytes must fail verification too. */ }
        return { file, url, expectedSha256:SHELL_HASHES[file], sha256 };
    }));
    return { cache, assets, verified:assets.every(asset => asset.sha256 === asset.expectedSha256) };
}

// A ready marker identifies a candidate, not proof that its bytes are still intact.
// This inspection never downloads, repairs or deletes anything.
async function inspectRelease() {
    const names = (await caches.keys()).filter(name => name.startsWith(SHELL_CACHE_PREFIX)).sort().reverse();
    let damaged;
    for (const name of names) {
        const cache = await caches.open(name);
        const marker = await cache.match(READY_URL).catch(() => null);
        if (!marker || await marker.text().catch(() => "") !== shellFingerprint) continue;
        const report = await inspectCache(cache);
        if (report.verified) return report;
        damaged ??= report;
    }
    return damaged || inspectCache(null);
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
        if (!(await inspectCache(cache)).verified) throw new Error("Incomplete staged release");
        await cache.put(READY_URL, new Response(shellFingerprint));
        return cache;
    } catch (error) {
        await caches.delete(name).catch(() => {});
        throw error;
    }
}

let servingCache;
function ensureRelease() {
    if (!preparingRelease) {
        preparingRelease = inspectRelease().then(found => found.verified ? found.cache : stageRelease())
            .then(cache => { servingCache = cache; return cache; })
            .finally(() => { preparingRelease = undefined; });
    }
    return preparingRelease;
}

function shellUnavailable() {
    return new Response("目前無法讀取完整的網站快取，請在連線後重新開啟。", {
        status:503, headers:{ "Content-Type":"text/plain; charset=utf-8", "Cache-Control":"no-store" }
    });
}

async function verifiedAsset(cache,file) {
    try {
        const response = await cache.match(releaseUrl(file));
        if (response && await assetHash(file,response.clone()) === SHELL_HASHES[file]) return response;
    } catch { /* Try a complete repair before giving up. */ }
    return null;
}

async function serveRelease(file) {
    try {
        // Recheck the full set for each document, including a browser-activated
        // waiting worker. Verify just the requested bytes for each script/style.
        if (file !== "index.html" && servingCache) {
            const cached = await verifiedAsset(servingCache,file);
            if (cached) return cached;
        }
        return await verifiedAsset(await ensureRelease(),file) || shellUnavailable();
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
    const {verified,assets} = await inspectRelease();
    return { release:SHELL_RELEASE, cacheVersion:CACHE_VERSION, verified, libraryEntry:true, cacheNames:await caches.keys(), assets };
}

// The v45 worker does not recognize /library/. It gives this static, data-free
// entry to the network but would serve its old home page on a redirect. Only
// the entry by itself may finish this upgrade. Never claim another tab.
function isLibraryEntry(client) {
    if (client?.type !== "window" || !client.id || client.frameType !== "top-level") return false;
    const url = new URL(client.url);
    return url.origin === APP_SCOPE.origin &&
        ["library/","library/index.html"].some(file => url.pathname === new URL(appUrl(file)).pathname);
}

async function entryBlocker(sender,activating) {
    if (!isLibraryEntry(sender) || (activating && self.registration.waiting?.state !== "installed")) return "unavailable";
    const windows = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    if (!windows.some(client => client.id === sender.id && isLibraryEntry(client))) return "unavailable";
    if (activating && windows.some(client => {
        const url = new URL(client.url);
        return client.id !== sender.id && url.origin === APP_SCOPE.origin && url.pathname.startsWith(APP_SCOPE.pathname);
    })) return "other-page";
    return null;
}

async function prepareLibraryEntry(sender,activating) {
    const blocked = await entryBlocker(sender,activating);
    if (blocked) return blocked;
    await ensureRelease();
    // A repair can take long enough for another editor to open.
    const changed = await entryBlocker(sender,activating);
    if (changed) return changed;
    if (!activating) return "ready";
    await self.skipWaiting();
    return "activating";
}

self.addEventListener("message", event => {
    const type = event.data?.type;
    if ((type === "OPEN_LIBRARY_ENTRY" || type === "REPAIR_LIBRARY_ENTRY") && event.ports?.[0]) {
        const port = event.ports[0];
        event.waitUntil(prepareLibraryEntry(event.source,type === "OPEN_LIBRARY_ENTRY").then(state => port.postMessage(state),
            () => port.postMessage("unavailable")));
        return;
    }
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
    // Online readers should receive newly published notes even when an older
    // tab still controls the app. Offline, reuse the verified bundled reader.
    if (navigation && ["updates","updates/","updates/index.html"].some(path =>
        url.pathname === new URL(appUrl(path)).pathname)) {
        event.respondWith(fetch(event.request).catch(() => new Response(
            '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
            '<title>更新紀錄 · Anime Tracker</title><body><p>離線更新紀錄無法開啟，請連線後再試。</p>' +
            '<script data-offline-updates src="' + releaseUrl("release-notes.js") + '"></script></body></html>',
            {headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}}
        )));
        return;
    }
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
