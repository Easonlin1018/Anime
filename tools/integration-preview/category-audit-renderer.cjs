"use strict";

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
            const cards = [];
            const waitingLinks = [...document.querySelectorAll("#list-waiting .series-category-link")].map(link => link.textContent.trim());
            for (const [category, selector] of Object.entries({
                watching:"#list-watching", backlog:"#list-backlog", waiting:"#list-waiting",
                review:"#list-review", completed:"#list-completed", "currently-watching":"#v11-currently-list"
            })) {
                const section = document.querySelector(selector);
                if (!section) throw Error("分類容器未完成載入");
                // Main and currently-watching live on separate pages. Read the
                // painted geometry with the relevant page selected.
                const page = section.closest("[data-v11-page-group]");
                if (page) page.hidden = false;
                for (const card of section.querySelectorAll(".anime-item")) {
                    const title = card.querySelector(".anime-display-title");
                    const group = card.closest("details:not([open])");
                    const series = card.closest("[data-groupkey], [id^='watch-series-']");
                    cards.push({
                        id:card.dataset.animeId || "",
                        title:title?.textContent || "",
                        category,
                        container:selector,
                        seriesKey:series?.dataset.groupkey
                            || (series?.id.startsWith("watch-series-") ? series.id.slice("watch-series-".length) : null),
                        visible:!group && card.getClientRects().length > 0,
                        complete:Boolean(title && card.querySelector(".anime-meta")
                            && card.querySelector(".btn-group button")
                            && card.querySelector("[data-open-detail]")),
                        hiddenBy:group ? "closed-series" : undefined
                    });
                }
            }
            port.postMessage({ cards, waitingLinks, trace });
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
    return replaceRequired(sanitized, "<head>", `<head><script>(${auditFrame.toString()})();</script>`)
        .replace(/<script(?=[\s>])/gu, '<script nonce="anime-category-audit-v1"');
}

module.exports = { buildAuditFrame };
