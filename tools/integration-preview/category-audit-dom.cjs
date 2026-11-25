"use strict";

function readCategoryAuditDom() {
    const cards = [], expandedCards = [];
    const sections = {
        watching:"#list-watching", backlog:"#list-backlog", waiting:"#list-waiting",
        review:"#list-review", completed:"#list-completed", "currently-watching":"#v11-currently-list"
    };
    const isVisible = node => {
        if (!node || node.closest("[hidden], [inert], [aria-hidden='true']")) return false;
        const style = getComputedStyle(node);
        if (style.visibility !== "visible" || ![...node.getClientRects()].some(rect => rect.width > 0 && rect.height > 0)) return false;
        for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
            const computed = getComputedStyle(ancestor);
            if (computed.opacity === "0" || computed.contentVisibility === "hidden") return false;
        }
        return true;
    };
    function measure(section, category, selector) {
        return [...section.querySelectorAll(".anime-item")].map(card => {
            const collapsed = card.closest("details:not([open])");
            const title = card.querySelector(".anime-display-title");
            const id = card.dataset.animeId || "";
            const detail = [...card.querySelectorAll("button[data-open-detail]")]
                .find(button => button.dataset.openDetail === id);
            const series = card.closest("[data-groupkey], [id^='watch-series-']");
            const visible = !collapsed && isVisible(card);
            return {
                id, title:title?.textContent || "", category, container:selector, visible,
                seriesKey:series?.dataset.groupkey
                    || (series?.id.startsWith("watch-series-") ? series.id.slice("watch-series-".length) : null),
                complete:Boolean(title?.textContent.trim() && card.querySelector(".anime-meta")
                    && card.querySelector(".btn-group button") && detail),
                hiddenBy:collapsed ? "closed-series" : visible ? undefined : "not-visible",
                operable:Boolean(visible && detail && !detail.matches(":disabled") && isVisible(detail)
                    && getComputedStyle(detail).pointerEvents !== "none")
            };
        });
    }
    for (const [category, selector] of Object.entries(sections)) {
        const section = document.querySelector(selector);
        if (!section) throw Error("實際 App 缺少分類容器 " + selector);
        const page = section.closest("[data-v11-page-group]");
        const pageWasHidden = Boolean(page?.hidden);
        if (pageWasHidden) page.hidden = false;
        const groups = [...section.querySelectorAll("details.series-group")].map(group => ({group, wasOpen:group.open}));
        try {
            cards.push(...measure(section,category,selector));
            for (const {group,wasOpen} of groups) if (!wasOpen) group.open = true;
            if (groups.some(({group}) => !group.open)) throw Error("無法展開分類的系列群組 " + selector);
            expandedCards.push(...measure(section,category,selector));
        } finally {
            for (const {group,wasOpen} of groups.reverse()) {
                if (group.open !== wasOpen) group.open = wasOpen;
            }
            if (pageWasHidden) page.hidden = true;
        }
    }
    return { auditProtocol:2, cards, expandedCards, expansionVerified:true };
}

module.exports = { readCategoryAuditDom };
