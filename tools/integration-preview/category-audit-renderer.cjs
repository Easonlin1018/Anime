"use strict";

const { readCategoryAuditDom } = require("./category-audit-dom.cjs");

// Audit frames run the release's actual renderer with an opaque origin,
// ephemeral rows and no startup, persistence, or network services.
function auditFrame() {
    const emptyStorage = Object.freeze({
        getItem: () => null,
        setItem: () => { throw Error("Audit storage is read-only"); },
        removeItem: () => { throw Error("Audit storage is read-only"); }
    });
    for (const [name, value] of Object.entries({ localStorage:emptyStorage, sessionStorage:emptyStorage, indexedDB:undefined })) {
        Object.defineProperty(window, name, { value });
    }
    let request;
    window.auditRows = new Promise(resolve => { request = resolve; });
    window.addEventListener("message", async function render(event) {
        const port = event.ports[0];
        if (event.source !== window.parent || event.data?.type !== "ANIME_CATEGORY_AUDIT_RENDER" || !port) return;
        window.removeEventListener("message", render);
        try {
            if (!Array.isArray(event.data.rows)) throw Error("沒有可驗收的作品資料");
            window.AnimeTrackerV11.configureAnimeContinuationEvidence?.(event.data.providerEvidence);
            request(event.data.rows);
            await window.animeUiReady;
            const core = window.AnimeTrackerV11;
            const projected = core.projectAnimeSeries(animeList);
            const trace = event.data.rows.map((raw,index) => {
                const view = projected[index];
                return { id:String(raw.id ?? ""), anilistId:String(core.getConfirmedAnimeAniListId(raw) || raw.anilistId || ""),
                    title:String(raw.title || ""), rawCategory:raw.category || null, projectedCategory:view?.category || null,
                    rawSeriesKey:raw.seriesKey || null, seriesKey:view ? core.getAnimeSeriesKey(view) : null,
                    seriesKeySource:view?.seriesKeySource || null };
            });
            // Exercise collapsing every waiting series that the release
            // allows to collapse, keeping the same interaction in both runs.
            document.querySelectorAll("#list-waiting details.series-group").forEach(group => { group.open = false; });
            const waitingLinks = [...document.querySelectorAll("#list-waiting .series-category-link")].map(link => link.textContent.trim());
            port.postMessage({ ...readCategoryAuditDom(), waitingLinks, trace });
        } catch (error) {
            port.postMessage({ error:error instanceof Error ? error.message : String(error) });
        } finally {
            port.close();
        }
    });
}

function replaceRequired(source, target, replacement) {
    if (!source.includes(target)) throw Error("Could not isolate audit startup: " + target);
    return source.replace(target, replacement);
}

function buildAuditFrame(read, release, base) {
    const root = `releases/${release}/`;
    const html = read(root + "index.html");
    const ui = read(root + "v11-ui.js");
    const auditUi = replaceRequired(
        replaceRequired(
            replaceRequired(ui, "onlineState();registerAppServiceWorker();", "onlineState();"),
            "void window.recoverAnimeCovers?.();", ""
        ),
        "void window.recoverAnimeSeriesMetadata?.();", ""
    );
    const startup = `window.animeStorageReady = window.auditRows.then(rows => {
        animeList = rows.filter(row => row && typeof row === "object" && !Array.isArray(row))
            .map(row => ({ ...AnimeTrackerV11.migrateAnime(row), id:row.id, category:row.category }));
        renderList();
    });`;
    const sanitized = replaceRequired(html, "window.animeStorageReady = startAnimeStorage();", startup)
        .replace(/<link\b[^>]*href="[^"]*"[^>]*>/giu, tag =>
            tag.includes(root + "v11-styles.css") ? tag.replace(root,base + root) : "")
        .replace(/<script src="([^"]+)"[^>]*><\/script>/gu, (_, src) => {
            if (src === root + "v11-ui.js") return `<script>${auditUi}</script>`;
            if (src === root + "v11-core.js" || src === root + "vendor/opencc-js-1.4.1-full.js") {
                return `<script src="${base + src}"></script>`;
            }
            return "";
        });
    return replaceRequired(sanitized, "<head>",
        `<head><script>${readCategoryAuditDom.toString()}\n(${auditFrame.toString()})();</script>`)
        .replace(/<script(?=[\s>])/gu, '<script nonce="anime-category-audit-v1"');
}

module.exports = { buildAuditFrame };
