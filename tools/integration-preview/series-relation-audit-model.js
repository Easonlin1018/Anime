(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.AnimeSeriesRelationAudit = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
    "use strict";

    function indexCards(cards) {
        if (!Array.isArray(cards)) return null;
        const groups = new Map();
        for (const card of cards) {
            const id = String(card.id ?? "");
            if (!groups.has(id)) groups.set(id,[]);
            groups.get(id).push(card);
        }
        return groups;
    }

    function inspectComponent(members, byId) {
        if (!byId || members.length < 2) return { measured:false, grouped:null, keys:[], issues:[] };
        const keys = new Set();
        const issues = [];
        const evidence = [];
        for (const member of members) {
            const cards = byId.get(member.id) || [];
            evidence.push({ member, cards });
            if (cards.length !== 1 || cards[0].complete !== true) {
                issues.push({ member, reason:cards.length > 1 ? "duplicate-card" : "missing-complete-card" });
                continue;
            }
            const key = cards[0].seriesKey;
            if (typeof key !== "string" || !key) {
                issues.push({ member, reason:"no-dom-series-key" });
                continue;
            }
            keys.add(key);
        }
        if (keys.size > 1) issues.push({ reason:"split-dom-series-keys" });
        return { measured:true, grouped:keys.size === 1 && issues.length === 0, keys:[...keys], issues, evidence };
    }

    function analyze(rows, relationAudit, snapshots) {
        if (!relationAudit || !Array.isArray(relationAudit.components)
            || !Array.isArray(relationAudit.identities) || !Array.isArray(relationAudit.edges)) {
            throw Error("無法取得完整的 AniList 關聯驗證紀錄。");
        }
        const cardsByVersion = Object.fromEntries(Object.entries(snapshots).map(([version,cards]) => [version,indexCards(cards)]));
        const identityByIndex = new Map(relationAudit.identities.map(identity => [identity.index,identity]));
        const member = index => {
            const row = rows[index];
            const identity = identityByIndex.get(index);
            const mode = row.seriesMembership?.mode;
            return { index, id:String(row.id ?? ""), title:row.title,
                mediaId:identity?.mediaId || String(row.anilistId ?? row.sourceId ?? ""),
                rawSeriesKey:row.seriesKey, manual:mode === "link" || mode === "separate" ? mode : null };
        };
        const involved = new Set();
        const components = relationAudit.components.map(component => {
            const members = (component.memberIndexes || []).map(member);
            for (const work of members) involved.add(work.index);
            const automatic = members.filter(work => !work.manual);
            const measures = Object.fromEntries(Object.entries(cardsByVersion)
                .map(([version,cards]) => [version,inspectComponent(automatic,cards)]));
            return { key:component.key, members, measures, manual:members.filter(work => work.manual),
                automaticCount:automatic.length };
        }).filter(component => component.members.length >= 2);
        const activeCards = cardsByVersion.live;
        const remaining = new Map();
        const addReason = (index, reason) => {
            if (!Number.isInteger(index) || !rows[index] || rows[index].deletedAt || rows[index].category === "_deleted") return;
            if (!remaining.has(index)) remaining.set(index,{ ...member(index), reasons:new Set() });
            remaining.get(index).reasons.add(reason);
        };
        for (const component of components) {
            if (component.measures.live.grouped !== false) continue;
            for (const entry of component.measures.live.issues) {
                const indexes = entry.member ? [entry.member.index]
                    : component.members.filter(work => !work.manual).map(work => work.index);
                for (const index of indexes) addReason(index,entry.reason);
            }
        }
        for (const edge of relationAudit.edges) {
            if (edge.accepted) continue;
            for (const index of [edge.sourceIndex,edge.targetIndex]) {
                if (!Number.isInteger(index) || !rows[index] || involved.has(index)) continue;
                const cards = activeCards?.get(String(rows[index].id ?? "")) || [];
                if (activeCards && cards.some(card => card.seriesKey)) continue;
                addReason(index,edge.reason);
            }
        }
        for (const [index,row] of rows.entries()) {
            if (row.deletedAt || row.category === "_deleted" || involved.has(index)) continue;
            const cards = activeCards?.get(String(row.id ?? "")) || [];
            if (activeCards && cards.some(card => card.seriesKey)) continue;
            const identity = identityByIndex.get(index);
            addReason(index,member(index).manual ? "manual-choice" : identity?.accepted
                ? "no-confirmed-continuation-in-collection" : identity?.reason || "no-confirmed-identity");
        }
        const checkable = components.filter(component => component.automaticCount >= 2);
        return {
            components, checkable, liveMeasured:Boolean(activeCards),
            beforeMeasured:Boolean(cardsByVersion.before), afterMeasured:Boolean(cardsByVersion.after),
            originallySplit:checkable.filter(component => component.measures.before.grouped === false),
            recovered:checkable.filter(component => component.measures.before.grouped === false && component.measures.live.grouped === true),
            simulatedRecovered:checkable.filter(component => component.measures.before.grouped === false && component.measures.after.grouped === true),
            stillSplit:checkable.filter(component => component.measures.live.grouped === false),
            replaySplit:checkable.filter(component => component.measures.after.grouped === false),
            manual:components.filter(component => component.manual.length),
            ungrouped:[...remaining.values()].map(work => ({ ...work, reasons:[...work.reasons] }))
        };
    }

    return { analyze };
});
