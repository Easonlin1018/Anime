(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.AnimeCategoryAudit = factory();
})(globalThis, function () {
    "use strict";

    const sourceCategories = ["watching", "backlog", "waiting", "review", "completed"];
    const displayCategories = [...sourceCategories, "currently-watching"];
    const idText = value => ["number", "string"].includes(typeof value) ? String(value) : "";

    function expectedCategory(row, core) {
        if (!sourceCategories.includes(row.category)) return null;
        if (row.category === "watching" || row.category === "backlog") {
            const { current, total } = core.getNormalAnimeProgress(row);
            if (current > 0 && (total === null || current < total)) return "currently-watching";
        }
        return row.category;
    }

    function append(map, key, value) {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(value);
    }

    function isDeleted(row) {
        return Boolean(row.deletedAt || row.category === "_deleted");
    }

    function audit(records, cards, { core, expandedCards } = {}) {
        if (!core || !Array.isArray(cards) || !Array.isArray(records)
            || records.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
            throw TypeError("需要有效的 Anime Tracker 作品記錄、卡片與系列檢查工具。");
        }

        const projected = core.projectAnimeSeries(records);
        const hasExpandedCards = Array.isArray(expandedCards);
        const measuredCards = hasExpandedCards ? expandedCards : cards;
        const sourceById = new Map();
        const originalCardsById = new Map();
        const cardsById = new Map();
        const groups = new Map();
        const renderedGroups = new Map();
        const issues = [];
        const counts = displayCategories.map(category => ({ category, expected:0, actual:0, visible:0, expandedVisible:0 }));
        const byCategory = new Map(counts.map(count => [count.category,count]));
        const rows = records.map((row, sourceIndex) => {
            const id = idText(row.id);
            const deleted = isDeleted(row);
            const work = {
                id, sourceIndex, deleted, title:idText(row.title), category:row.category ?? null,
                anilistId:idText(core.getConfirmedAnimeAniListId(row) || row.anilistId),
                expectedCategory:deleted ? null : expectedCategory(row, core),
                seriesKey:deleted ? "" : core.getAnimeSeriesKey(projected[sourceIndex])
            };
            if (id) append(sourceById,id,work);
            if (work.seriesKey) append(groups,work.seriesKey,work);
            if (work.expectedCategory) byCategory.get(work.expectedCategory).expected++;
            return work;
        });

        const complete = card => hasExpandedCards ? card.complete === true : card.complete !== false;
        const available = card => complete(card) && card.visible === true && card.operable === true;
        for (const card of measuredCards) {
            const id = idText(card.id);
            append(cardsById,id,card);
            if (card.seriesKey) append(renderedGroups,card.seriesKey,id);
            const count = byCategory.get(card.category);
            if (count && complete(card)) {
                count.actual++;
                if (card.visible !== false) count.expandedVisible++;
            }
        }
        for (const card of cards) {
            append(originalCardsById,idText(card.id),card);
            const count = byCategory.get(card.category);
            if (count && complete(card) && card.visible !== false) count.visible++;
        }

        const actualFor = work => (work.id && cardsById.get(work.id)) || [];
        const originalFor = work => originalCardsById.get(work.id) || [];
        const categoriesOf = matches => matches.map(card => card.category || null);
        function directWaitingProblem(matches) {
            if (!matches.length) return "no-card-before-expansion";
            if (matches.length > 1) return "duplicate-before-expansion";
            const [card] = matches;
            if (card.category !== "waiting") return "misplaced-before-expansion";
            if (card.complete !== true) return "incomplete-before-expansion";
            if (card.visible !== true) return card.hiddenBy || "not-visible";
            if (card.operable !== true) return "inoperable-before-expansion";
            return null;
        }
        function issue(type, work, matches, hiddenBy = matches
            .filter(card => card.visible === false).map(card => card.hiddenBy || "not-visible")) {
            issues.push({ type, ...work, actualCategories:categoriesOf(matches),
                actualCount:matches.length, hiddenBy:[...new Set(hiddenBy)] });
        }

        for (const work of rows) {
            const matches = actualFor(work);
            if (work.deleted) {
                if (matches.length && sourceById.get(work.id).every(candidate => candidate.deleted)) {
                    issue("deleted-card",work,matches);
                }
                continue;
            }
            if (!work.expectedCategory) issue("invalid-category",work,matches);
            if (!work.id) {
                issue("missing-source-id",work,matches);
                continue;
            }
            if (sourceById.get(work.id).length > 1) {
                issue("duplicate-source-id",work,matches);
                continue;
            }
            if (matches.length > 1) issue("duplicate",work,matches);
            if (matches.some(card => !complete(card))) issue("incomplete-card",work,matches);
            if (work.expectedCategory) {
                if (!matches.length) issue("missing",work,matches);
                if (matches.some(card => card.category !== work.expectedCategory)) issue("misplaced",work,matches);
                const correct = matches.filter(card => card.category === work.expectedCategory && complete(card));
                const hidden = correct.filter(card => card.visible === false
                    && (hasExpandedCards || card.hiddenBy !== "closed-series"));
                if (hidden.length) issue("hidden",work,matches,hidden.map(card => card.hiddenBy || "not-visible"));
                if (hasExpandedCards && correct.some(card => card.visible === true && card.operable !== true)) {
                    issue("inoperable-card",work,matches);
                }
                if (hasExpandedCards && work.expectedCategory === "waiting"
                    && matches.length === 1 && correct.length === 1 && available(correct[0])) {
                    const original = originalFor(work);
                    const problem = directWaitingProblem(original);
                    if (problem) issue("waiting-not-direct",work,original,[problem]);
                }
            }
        }
        for (const [id, matches] of cardsById) {
            if (!sourceById.has(id)) {
                issue("unexpected-card",{ id, title:idText(matches[0].title),
                    anilistId:idText(matches[0].anilistId), expectedCategory:null, seriesKey:"" },matches);
            }
        }

        const crossCategorySeries = [], normalGroups = [], normalCrossCategorySeries = [];
        for (const [key, members] of groups) {
            if (members.length < 2) continue;
            const categories = sourceCategories.filter(category => members.some(work => work.category === category));
            const entry = { key, categories,
                members:members.map(work => ({ ...work, actualCategories:categoriesOf(actualFor(work)) })) };
            if (categories.length >= 2) crossCategorySeries.push(entry);
            if (!hasExpandedCards || !members.every(work => {
                const matches = actualFor(work);
                return matches.length === 1 && matches[0].category === work.expectedCategory && available(matches[0])
                    && (work.expectedCategory !== "waiting" || !directWaitingProblem(originalFor(work)));
            })) continue;
            const observedKeys = new Set(members.map(work => actualFor(work)[0].seriesKey));
            const [observed] = observedKeys;
            const memberIds = new Set(members.map(work => work.id));
            const rendered = renderedGroups.get(observed);
            if (observedKeys.size !== 1 || !rendered || rendered.length !== members.length
                || rendered.some(id => !memberIds.has(id))) continue;
            const verified = { ...entry, renderedKey:observed };
            normalGroups.push(verified);
            if (categories.length >= 2) normalCrossCategorySeries.push(verified);
        }

        const cardInfo = card => {
            const id = idText(card.id);
            const candidates = sourceById.get(id);
            const work = candidates?.length === 1 ? candidates[0] : null;
            return { id, title:work?.title || idText(card.title),
                anilistId:work?.anilistId || idText(card.anilistId), expectedCategory:work?.expectedCategory || null,
                category:card.category || null, seriesKey:card.seriesKey || null, hiddenBy:card.hiddenBy || "not-visible" };
        };
        const normalCollapsed = hasExpandedCards ? cards.filter(card => {
            if (card.hiddenBy !== "closed-series" || card.category === "waiting") return false;
            const members = sourceById.get(idText(card.id));
            const [work] = members || [];
            const matches = work ? actualFor(work) : [];
            return members?.length === 1 && work.expectedCategory === card.category
                && matches.length === 1 && matches[0].category === card.category && available(matches[0]);
        }).map(cardInfo) : [];
        const hiddenCards = measuredCards.filter(card => complete(card) && card.visible === false
            && (hasExpandedCards || card.hiddenBy !== "closed-series")).map(cardInfo);
        return { counts, crossCategorySeries, normalCollapsed, normalGroups, normalCrossCategorySeries, hiddenCards, issues, totals:{
            active:rows.filter(work => !work.deleted).length,
            deleted:rows.filter(work => work.deleted).length,
            expected:counts.reduce((sum,count) => sum + count.expected,0),
            actual:measuredCards.filter(complete).length,
            visible:cards.filter(card => complete(card) && card.visible !== false).length,
            expandedVisible:measuredCards.filter(card => complete(card) && card.visible !== false).length,
            errors:issues.length,
            affected:new Set(issues.map(entry => entry.sourceIndex ?? entry.id)).size
        } };
    }

    function compare(beforeReport, afterReport) {
        const issueKey = issue => JSON.stringify([issue.type,issue.sourceIndex ?? null,issue.id,issue.expectedCategory]);
        const before = new Set(beforeReport.issues.map(issueKey));
        const after = new Set(afterReport.issues.map(issueKey));
        return {
            resolved:beforeReport.issues.filter(issue => !after.has(issueKey(issue))),
            persisting:afterReport.issues.filter(issue => before.has(issueKey(issue))),
            introduced:afterReport.issues.filter(issue => !before.has(issueKey(issue))),
            counts:displayCategories.map(category => ({ category,
                before:beforeReport.counts.find(entry => entry.category === category),
                after:afterReport.counts.find(entry => entry.category === category)
            }))
        };
    }

    return { audit, compare };
});
