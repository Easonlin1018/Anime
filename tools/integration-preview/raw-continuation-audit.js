(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.AnimeRawContinuationAudit = factory();
})(globalThis, function () {
    "use strict";

    const reverse = { PREQUEL:"SEQUEL", SEQUEL:"PREQUEL" };
    const animeFormats = new Set(["TV", "TV_SHORT", "MOVIE", "OVA", "ONA", "SPECIAL"]);
    const migratedSources = new Set(["legacy-title-year-format", "legacy-work-sourceId"]);
    const exists = value => value != null && value !== "";
    const provider = value => typeof value === "string" && value.trim().toLowerCase() === "anilist";
    const singleton = values => [...new Set(values)];
    const deleted = row => Boolean(row.deletedAt || row.category === "_deleted");
    const localId = row => String(row.id ?? "");
    const continuation = value => Object.hasOwn(reverse, value);

    function numericId(value) {
        if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/u.test(value.trim()))) return null;
        const number = Number(value);
        return Number.isInteger(number) && number > 0 && number <= 2147483647 ? String(number) : null;
    }

    function append(map, key, entry) {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(entry);
    }

    function claimsFor(row) {
        const claims = ["anilistId", "aniListId", "sourceId"].filter(field => exists(row[field]))
            .map(field => ({ field, value:numericId(row[field]) }));
        if (claims.length) return claims;
        if (provider(row.seriesMetadata?.source) && numericId(row.seriesMetadata.id)) {
            return [{ field:"seriesMetadata.id", value:numericId(row.seriesMetadata.id) }];
        }
        const fallback = numericId(row.id);
        return fallback ? [{ field:"numeric-local-id", value:fallback }] : [];
    }

    const labelKey = value => typeof value === "string" ? value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu,"") : "";
    const labels = value => value && typeof value === "object" ? Object.values(value) : [value];

    function verifyPublicIdentity(row, entry) {
        if (!entry) return null;
        const stored = [row.title,row.canonicalTitle,row.displayTitle,...labels(row.anilistTitles),...(Array.isArray(row.aliases) ? row.aliases : [])];
        const official = [...labels(entry.title),...(Array.isArray(entry.synonyms) ? entry.synonyms : [])].map(labelKey).filter(Boolean);
        if (!stored.some(value => official.includes(labelKey(value)))) return "provider-title-not-corroborated";
        const knownFormat = String(row.format || "").toUpperCase();
        if (knownFormat && entry.format && knownFormat !== entry.format) return "provider-format-contradiction";
        const year = entry.startDate?.year ?? entry.seasonYear;
        if (year && [row.year,row.startDate?.year].some(value => Number(value) > 0 && Number(value) !== Number(year))) return "provider-date-contradiction";
        if (["month","day"].some(field => Number(row.startDate?.[field]) > 0 && Number(entry.startDate?.[field]) > 0
            && Number(row.startDate[field]) !== Number(entry.startDate[field]))) return "provider-date-contradiction";
        return "verified-public-provider-identity";
    }

    function identityFor(row, claims, providerIds, ownerCounts, localCounts, publicEntry) {
        const sources = [row.source,row.dataSource].filter(exists);
        const hasProviderLabel = sources.some(provider);
        const [id] = providerIds;
        const namedId = claims.some(claim => ["anilistId","aniListId"].includes(claim.field));
        const copiedSourceId = [row.id,row.localIdReassignedFrom].map(numericId).includes(id);
        const matchingSnapshot = provider(row.seriesMetadata?.source) && numericId(row.seriesMetadata.id) === id;
        const inferred = migratedSources.has(row.identitySource);
        const result = (status, reason, canCorroborate = false) => ({ status,reason,claims,canCorroborate,legacyInferred:inferred });
        if (deleted(row)) return result("blocked","deleted-record");
        if (!localId(row) || localCounts.get(localId(row)) > 1) return result("blocked","ambiguous-local-id");
        if (sources.some(source => !provider(source))) return result("blocked","conflicting-provider-source");
        if (claims.some(claim => !claim.value) || providerIds.length > 1) return result("blocked","conflicting-provider-id");
        if (!id) return result("pending","no-explicit-provider-id");
        if (ownerCounts.get(id)?.length > 1) return result("blocked","duplicate-provider-id");
        if (claims.every(claim => claim.field === "numeric-local-id")) return result("pending","numeric-local-id-only");
        if (!namedId && copiedSourceId && !matchingSnapshot) return result("pending","potentially-copied-local-id");
        const publicProof = verifyPublicIdentity(row,publicEntry);
        if (publicProof === "verified-public-provider-identity") return result("verified",publicProof);
        if (publicProof) return result("pending",publicProof);
        if (hasProviderLabel && !inferred && (namedId || numericId(row.sourceId) === id)) {
            return result("verified","explicit-provider-identity");
        }
        return result("pending",inferred ? "legacy-identity-needs-corroboration" : "provider-provenance-incomplete",
            !inferred && (matchingSnapshot || namedId || hasProviderLabel && !copiedSourceId));
    }

    function readEdges(value) {
        const edges = value?.relations;
        return Array.isArray(edges) ? edges : Array.isArray(edges?.edges) ? edges.edges : [];
    }

    function directionFor(edge,evidence) {
        const relation = String(edge?.relationType || edge?.relation_type || edge?.relation || "").trim().toUpperCase();
        if (!continuation(relation)) return null;
        const node = edge.node || edge.media || edge.entry || {};
        const targets = [node.id,node.anilistId,node.aniListId].filter(exists).map(numericId);
        const targetIds = singleton(targets.filter(Boolean));
        const type = String(node.type || "").trim().toUpperCase();
        const format = String(node.format || "").trim().toUpperCase();
        const media = type && type !== "ANIME" || format && !animeFormats.has(format) ? "incompatible"
            : type === "ANIME" || animeFormats.has(format) ? "anime" : "untyped";
        const titleKeys = labels(node.title).map(labelKey).filter(Boolean);
        return { relation,evidence,targetIds,media,type,format,titleKeys,
            conflictingTarget:targets.includes(null) || targetIds.length > 1 };
    }

    function readPublicEntries(evidence) {
        if (evidence?.source !== "https://graphql.anilist.co" || !Array.isArray(evidence.entries)) return new Map();
        const entries = evidence.entries.filter(entry => entry?.type === "ANIME" && numericId(entry.id));
        const unique = new Map();
        const duplicates = new Set();
        for (const entry of entries) {
            const id = numericId(entry.id);
            if (unique.has(id)) duplicates.add(id);
            unique.set(id,entry);
        }
        for (const id of duplicates) unique.delete(id);
        return unique;
    }

    function findPairs(rows, members, ownerCounts, deletedOwners, publicEntries) {
        const edges = [], evidenceByPair = new Map();
        for (const [index,row] of rows.entries()) {
            const member = members[index];
            const sourceDeleted = deleted(row);
            const snapshot = row.seriesMetadata;
            const snapshotId = numericId(snapshot?.id);
            const isBoundSnapshot = provider(snapshot?.source) && member.mediaIds.includes(snapshotId);
            const directions = [
                ...readEdges(row).map(edge => directionFor(edge,"stored-row-relation")),
                ...readEdges(snapshot).map(edge => directionFor(edge,isBoundSnapshot ? "matching-anilist-snapshot" : "unbound-snapshot"))
            ].filter(Boolean);
            for (const direction of directions) {
                for (const targetId of direction.targetIds.length ? direction.targetIds : [null]) {
                    const owners = ownerCounts.get(targetId) || [];
                    const targets = owners.filter(other => other !== index);
                    const removed = deletedOwners.get(targetId) || [];
                    for (const targetIndex of targets.length ? targets : removed.length ? removed : [null]) {
                        const targetDeleted = targetIndex !== null && deleted(rows[targetIndex]);
                        const reason = sourceDeleted ? "deleted-source-record" : targetDeleted ? "deleted-target-record"
                            : direction.evidence === "unbound-snapshot" ? "unbound-provider-snapshot"
                            : direction.conflictingTarget || !targetId ? "invalid-or-conflicting-target-id"
                            : direction.media === "incompatible" ? "non-anime-target"
                            : targetIndex === null ? owners.length ? "self-reference" : "target-not-in-active-collection"
                            : null;
                        const observed = { ...direction,sourceId:member.mediaId,sourceIndex:index,targetIndex,targetId,
                            sourceDeleted,targetDeleted,reason };
                        edges.push(observed);
                        if (targetIndex === null || sourceDeleted || targetDeleted) continue;
                        const left = Math.min(index,targetIndex), right = Math.max(index,targetIndex);
                        append(evidenceByPair,`${left}:${right}`,observed);
                    }
                }
            }
        }

        const pairs = [], oneWay = [];
        for (const [key,directions] of evidenceByPair) {
            const [left,right] = key.split(":").map(Number);
            const fromLeft = directions.filter(direction => direction.sourceIndex === left);
            const fromRight = directions.filter(direction => direction.sourceIndex === right);
            const reciprocal = (a,b) => reverse[a.relation] === b.relation
                && members[left].mediaIds.includes(b.targetId) && members[right].mediaIds.includes(a.targetId);
            if (!fromLeft.some(a => fromRight.some(b => reciprocal(a,b)))) {
                if (directions.some(direction => !direction.reason && direction.media === "anime")) {
                    oneWay.push({left,right,directions,reason:"reciprocal-direction-missing"});
                }
                continue;
            }
            const supported = fromLeft.some(a => fromRight.some(b => reciprocal(a,b) && !a.reason && !b.reason
                && (a.media === "anime" || b.media === "anime")));
            const nonAnime = !fromLeft.some(a => fromRight.some(b => reciprocal(a,b) && a.media !== "incompatible" && b.media !== "incompatible"));
            const publicDirections = index => readEdges(publicEntries.get(members[index].mediaId))
                .map(edge => directionFor(edge,"public-provider-api")).filter(Boolean);
            const publicReciprocal = publicDirections(left).some(a => publicDirections(right).some(b =>
                reciprocal({...a,targetId:a.targetIds[0]},{...b,targetId:b.targetIds[0]})
                    && a.targetIds.length === 1 && b.targetIds.length === 1 && !a.conflictingTarget && !b.conflictingTarget
                    && a.media === "anime" && b.media === "anime"));
            const publicRelationMissing = publicEntries.has(members[left].mediaId)
                && publicEntries.has(members[right].mediaId) && !publicReciprocal;
            const namesTarget = (direction,index) => {
                const row = rows[index];
                const knownFormat = String(row.format || "").toUpperCase();
                return direction.media === "anime" && (!direction.format || !knownFormat || direction.format === knownFormat)
                    && labels(row.anilistTitles).some(title => direction.titleKeys.includes(labelKey(title)));
            };
            const storedCorroboration = fromLeft.some(a => fromRight.some(b => reciprocal(a,b)
                && !a.reason && !b.reason && namesTarget(a,right) && namesTarget(b,left)));
            pairs.push({ left,right,directions,supported,nonAnime,publicReciprocal,publicRelationMissing,storedCorroboration });
        }
        return { edges,pairs,oneWay };
    }

    function corroborate(members, pairs) {
        for (const pair of pairs) {
            if (!pair.storedCorroboration || pair.publicRelationMissing) continue;
            const endpoints = [members[pair.left].identity,members[pair.right].identity];
            const allowed = identity => identity.status === "verified"
                || ["legacy-identity-needs-corroboration","provider-provenance-incomplete"].includes(identity.reason)
                    && identity.claims.some(claim => ["anilistId","aniListId"].includes(claim.field));
            if (!endpoints.every(allowed)) continue;
            for (const identity of endpoints) {
                if (identity.status === "pending") Object.assign(identity,
                    {status:"verified",reason:"cross-matched-stored-provider-titles"});
            }
        }
        let changed;
        do {
            changed = false;
            for (const pair of pairs) {
                if (!pair.supported) continue;
                const left = members[pair.left].identity, right = members[pair.right].identity;
                for (const [identity, anchor] of [[left,right],[right,left]]) {
                    if (!identity.canCorroborate || identity.status !== "pending" || anchor.status !== "verified") continue;
                    Object.assign(identity,{status:"verified",reason:"typed-reciprocal-with-verified-endpoint"});
                    changed = true;
                }
            }
        } while (changed);
    }

    function scanKeys(members, keys, componentPairs) {
        const observed = member => Array.isArray(keys) && keys[member.index] !== undefined;
        const keyOf = index => keys[index] || `independent:${index}`;
        if (!members.every(observed)) return {status:"unmeasured",split:null,seriesKeys:[]};
        const seriesKeys = singleton(members.map(member => keyOf(member.index)));
        const split = seriesKeys.length > 1;
        const compared = componentPairs.filter(pair => keyOf(pair.left) !== keyOf(pair.right));
        const status = !split ? "grouped" : compared.some(pair => pair.status === "verified") ? "confirmed-split"
            : compared.some(pair => pair.status === "pending") ? "pending-verification" : "reasonable-split";
        return {status,split,seriesKeys};
    }

    function analyze(rows, {beforeKeys,afterKeys,providerEvidence} = {}) {
        if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
            throw TypeError("需要原始作品清單才能建立獨立的前後作候選清冊。");
        }
        const owners = new Map(), deletedOwners = new Map(), localCounts = new Map();
        const members = rows.map((row,index) => {
            const claims = claimsFor(row);
            const mediaIds = singleton(claims.map(claim => claim.value).filter(Boolean));
            const id = localId(row);
            const isDeleted = deleted(row);
            for (const mediaId of mediaIds) append(isDeleted ? deletedOwners : owners,mediaId,index);
            if (!isDeleted) localCounts.set(id,(localCounts.get(id) || 0) + 1);
            return {index,id,title:row.title || "",mediaIds,mediaId:mediaIds[0] || null,claims,
                originalKey:row.seriesKey || null,beforeKey:beforeKeys?.[index] ?? null,afterKey:afterKeys?.[index] ?? null,
                category:row.category ?? null,identitySource:row.identitySource || null,deleted:isDeleted};
        });
        const publicEntries = readPublicEntries(providerEvidence);
        members.forEach(member => {
            member.identity = identityFor(rows[member.index],member.claims,member.mediaIds,owners,localCounts,publicEntries.get(member.mediaId));
        });
        const {pairs,edges,oneWay} = findPairs(rows,members,owners,deletedOwners,publicEntries);
        corroborate(members,pairs);
        const adjacent = new Map();
        for (const pair of pairs) {
            append(adjacent,pair.left,pair);
            append(adjacent,pair.right,pair);
        }

        const components = [], visited = new Set();
        for (const seed of adjacent.keys()) {
            if (visited.has(seed)) continue;
            const indexes = [seed], componentPairs = new Set();
            visited.add(seed);
            for (const index of indexes) {
                for (const pair of adjacent.get(index)) {
                    componentPairs.add(pair);
                    const next = pair.left === index ? pair.right : pair.left;
                    if (visited.has(next)) continue;
                    visited.add(next);
                    indexes.push(next);
                }
            }
            indexes.sort((a,b) => a - b);
            const componentMembers = indexes.map(index => members[index]);
            const componentIds = new Set(componentMembers.map(member => member.id));
            const manualOverride = index => {
                const setting = rows[index].seriesMembership;
                return setting?.mode === "separate" || setting?.mode === "link" && !componentIds.has(String(setting.anchor));
            };
            for (const pair of componentPairs) {
                const endpoints = [pair.left,pair.right].map(index => members[index].identity);
                const blocked = endpoints.find(identity => identity.status === "blocked");
                const manual = [pair.left,pair.right].some(manualOverride);
                const needsIndependentRelations = endpoints.some(identity => identity.legacyInferred)
                    && !pair.publicReciprocal && (!pair.storedCorroboration || pair.publicRelationMissing);
                pair.status = blocked || manual || pair.nonAnime ? "blocked" : !pair.supported || needsIndependentRelations
                    || endpoints.some(identity => identity.status !== "verified") ? "pending" : "verified";
                pair.reason = manual ? "manual-series-override" : blocked ? blocked.reason : pair.nonAnime ? "non-anime-target" : !pair.supported ? "unverified-reciprocal-evidence"
                    : needsIndependentRelations ? "legacy-relations-not-independently-verified"
                        : pair.status === "verified" ? "typed-reciprocal-provider-relations" : "unverified-provider-identity";
            }
            const present = [...componentPairs];
            components.push({ key:`raw-candidate:${indexes.join("-")}`, mediaIds:singleton(componentMembers.flatMap(member => member.mediaIds)),
                members:componentMembers,pairs:present,before:scanKeys(componentMembers,beforeKeys,present),
                after:scanKeys(componentMembers,afterKeys,present) });
        }
        return { components,edges,oneWay,members,totals:{ candidates:components.length,
            beforeSplitCandidates:components.filter(group => group.before.split).length,
            afterSplitCandidates:components.filter(group => group.after.split).length,
            beforeSplitWorks:components.filter(group => group.before.split).reduce((sum,group) => sum + group.members.length,0),
            afterSplitWorks:components.filter(group => group.after.split).reduce((sum,group) => sum + group.members.length,0) } };
    }

    return { analyze };
});
