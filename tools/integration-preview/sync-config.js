"use strict";

// Served only by the isolated preview. This reads the running tab without
// importing, re-rendering, writing storage, or sending its rows over a network.
const categoryAuditCache = () => {
    const controller = navigator.serviceWorker?.controller;
    if (!controller) return Promise.resolve(null);
    const channel = new MessageChannel();
    return new Promise(resolve => {
        const finish = result => { clearTimeout(timeout); channel.port1.close(); resolve(result); };
        const timeout = setTimeout(() => finish(null), 2000);
        channel.port1.onmessage = event => finish(event.data);
        try { controller.postMessage({type:"GET_ACTIVE_SHELL_AUDIT"},[channel.port2]); }
        catch { finish(null); }
    });
};

async function categoryAuditVersion() {
    const workers = navigator.serviceWorker;
    const controller = workers?.controller;
    const appRoot = new URL("/Anime/",location.href);
    const registration = await workers?.getRegistration(appRoot.href).catch(() => null);
    const cached = await categoryAuditCache();
    const shell = document.querySelector('meta[name="anime-shell-release"]')?.content || null;
    const ui = document.documentElement.dataset.animeUiRelease || null;
    const cacheVersion = cached?.cacheVersion || document.documentElement.dataset.swCacheVersion || null;
    const errors = [];
    if (shell !== integrationAuditBuild.release || ui !== integrationAuditBuild.release) errors.push("目前 App 的 HTML 或介面程式不是本次發布版本");
    if (!controller || cached?.release !== integrationAuditBuild.release || cacheVersion !== integrationAuditBuild.cacheVersion) {
        errors.push("無法確認這個分頁由新版 Service Worker 接管");
    }
    if (controller !== workers?.controller) errors.push("掃描期間 Service Worker 已更換，請重新掃描");
    const runtimeScripts = [...document.scripts].filter(script =>
        script.src.startsWith(appRoot.href + "releases/"));
    if (runtimeScripts.length !== Object.keys(integrationAuditBuild.integrity).length
        || runtimeScripts.some(script => !script.src.startsWith(appRoot.href + `releases/${integrationAuditBuild.release}/`))) {
        errors.push("實際載入的 JS 路徑與這一版不一致");
    }
    const assets = Object.entries(integrationAuditBuild.hashes).map(([file, expectedSha256]) => {
        const url = new URL(`releases/${integrationAuditBuild.release}/${file}`,appRoot).href;
        const fromCache = cached?.assets?.find(asset => asset.url === url);
        const loaded = runtimeScripts.find(script => script.src === url);
        const integrity = loaded?.integrity;
        const executed = !file.endsWith(".js") || Boolean(loaded?.dataset.shellLoaded === "true"
            && integrity === integrationAuditBuild.integrity[file]);
        return { file, url, expectedSha256, sha256:fromCache?.sha256 || null,
            status:fromCache?.sha256 === expectedSha256 && executed ? "verified" : "unverified",
            integrity:integrity || null, executed };
    });
    if (assets.some(asset => asset.status !== "verified")) errors.push("至少一份資源尚未通過快取 SHA-256 或瀏覽器載入驗證");
    return { shell, ui, controller:controller?.scriptURL || null, cacheVersion, cacheNames:cached?.cacheNames || [],
        registration:{active:registration?.active?.state || null, waiting:registration?.waiting?.state || null,
            installing:registration?.installing?.state || null},
        loadedScriptUrls:runtimeScripts.map(script => script.src), assets, errors, verified:errors.length === 0 };
}

function categoryAuditCards() {
    const cards = [];
    const sections = {
        watching:"#list-watching", backlog:"#list-backlog", waiting:"#list-waiting",
        review:"#list-review", completed:"#list-completed", "currently-watching":"#v11-currently-list"
    };
    for (const [category, selector] of Object.entries(sections)) {
        const section = document.querySelector(selector);
        if (!section) throw Error("實際 App 缺少分類容器 " + selector);
        const page = section.closest("[data-v11-page-group]");
        const selectedElsewhere = Boolean(page?.hidden);
        if (selectedElsewhere) page.hidden = false;
        try {
            for (const card of section.querySelectorAll(".anime-item")) {
                const group = card.closest("details:not([open])");
                const title = card.querySelector(".anime-display-title");
                const detail = card.querySelector("button[data-open-detail]:not([disabled])");
                const style = getComputedStyle(card);
                const visible = !group && card.getClientRects().length > 0
                    && style.visibility !== "hidden" && style.visibility !== "collapse";
                const series = card.closest("[data-groupkey], [id^='watch-series-']");
                cards.push({ id:card.dataset.animeId || "", title:title?.textContent || "", category,
                    container:selector, visible,
                    seriesKey:series?.dataset.groupkey
                        || (series?.id.startsWith("watch-series-") ? series.id.slice("watch-series-".length) : null),
                    complete:Boolean(title?.textContent && card.querySelector(".anime-meta")
                        && card.querySelector(".btn-group button") && detail),
                    hiddenBy:group ? "closed-series" : visible ? undefined : "not-visible",
                    operable:Boolean(detail) });
            }
        } finally { if (selectedElsewhere) page.hidden = true; }
    }
    return cards;
}

async function snapshotLiveCategoryAudit() {
    await window.animeUiReady;
    const core = window.AnimeTrackerV11;
    const raw = window.getAnimeStartupStoredItem
        ? window.getAnimeStartupStoredItem(core.STORAGE_KEY) : localStorage.getItem(core.STORAGE_KEY);
    const rows = JSON.parse(raw ?? "[]");
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
        throw Error("無法讀取實際 App 的收藏副本");
    }
    const { projected:projection, relationAudit } = core.describeAnimeSeriesProjection(animeList);
    const byId = new Map(projection.map(row => [String(row.id),row]));
    const trace = rows.map(row => {
        const projected = byId.get(String(row.id));
        return { id:String(row.id ?? ""), anilistId:String(core.getConfirmedAnimeAniListId(row) || row.anilistId || ""),
            title:String(row.title || ""), rawCategory:row.category || null, projectedCategory:projected?.category || null,
            rawSeriesKey:row.seriesKey || null, seriesKey:projected ? core.getAnimeSeriesKey(projected) : null,
            seriesKeySource:projected?.seriesKeySource || null,
            currentlyWatching:Boolean(projected && core.isAnimeCurrentlyWatching(projected)) };
    });
    const query = document.getElementById("anime-list-search")?.value.trim() || "";
    const details = [...document.querySelectorAll("#v11-filter-chips .v11-chip")].map(chip => chip.textContent.trim());
    const filters = { query, details, active:Boolean(query || details.length) };
    const cards = categoryAuditCards();
    return { rows, trace, relationAudit, filters, cards, version:await categoryAuditVersion() };
}

window.AnimeLiveCategoryAudit = Object.freeze({ snapshot:snapshotLiveCategoryAudit, version:categoryAuditVersion });

document.addEventListener("DOMContentLoaded", () => {
    const banner = document.createElement("p");
    banner.id = "integration-preview-banner";
    const status = document.createElement("span");
    status.textContent = "正在核對目前 App 的版本與快取…";
    status.setAttribute("role","status");
    const audit = document.createElement("a");
    audit.href = "/category-audit/";
    audit.target = "_blank";
    audit.rel = "opener";
    audit.textContent = "稽核這個 App 分頁";
    audit.style.color = "#a5e1ff";
    banner.append("整合驗收副本 · ",status,document.createElement("br"),audit);
    banner.style.cssText = "width:100%;max-width:620px;margin:0 auto 1rem;padding:.65rem;text-align:center;background:#1e3a54;color:#e0f2fe;border-radius:.5rem";
    document.body.prepend(banner);
    async function refreshVersion() {
        try {
            await window.animeUiReady;
            const version = await categoryAuditVersion();
            status.textContent = version.verified ? `正在運行 ${version.shell} · 快取及 JS 已驗證`
                : `正在運行 ${version.shell || "未知版本"} · 更新待確認，請開啟稽核查看`;
        } catch {
            status.textContent = "無法驗證目前運行版本，請從驗收首頁開啟 App";
        }
    }
    void refreshVersion();
    navigator.serviceWorker?.addEventListener("controllerchange",refreshVersion);
    window.addEventListener("pageshow",event => { if (event.persisted) void refreshVersion(); });
});
