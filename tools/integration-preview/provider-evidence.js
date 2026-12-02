(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.AnimePreviewProviderEvidence = factory();
})(globalThis, function () {
    "use strict";

    const cacheName = "anime-integration-public-anilist-evidence-v1";
    const path = "/Anime/.public-anilist-evidence";
    const source = "https://graphql.anilist.co";
    const relationTypes = new Set(["PREQUEL", "SEQUEL", "SIDE_STORY", "PARENT", "ALTERNATIVE"]);
    const id = value => Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : null;
    const text = value => typeof value === "string" ? value.slice(0,700) : null;
    const number = value => Number.isInteger(value) ? value : null;

    function normalize(value) {
        if (value?.source !== source || !Array.isArray(value.entries) || !value.entries.length || value.entries.length > 2000) {
            throw Error("請選擇已核對的 AniList 公開證據 JSON。");
        }
        const entries = [], distinct = new Set();
        for (const item of value.entries) {
            if (!id(item?.id) || distinct.has(item.id) || item.type !== "ANIME") {
                throw Error("公開證據包含無效或重複的 AniList 動畫 ID。");
            }
            distinct.add(item.id);
            const title = Object.fromEntries(["native","romaji","english"].map(key => [key,text(item.title?.[key])]));
            if (!Object.values(title).some(Boolean)) throw Error("公開證據缺少 AniList 標題。");
            const startDate = Object.fromEntries(["year","month","day"].map(key => [key,number(item.startDate?.[key])]));
            const edges = (Array.isArray(item.relations?.edges) ? item.relations.edges : []).slice(0,300)
                .filter(edge => relationTypes.has(edge?.relationType) && id(edge?.node?.id) && edge.node.type === "ANIME")
                .map(edge => ({ relationType:edge.relationType,
                    node:{ id:edge.node.id, type:"ANIME", format:text(edge.node.format) } }));
            const synonyms = (Array.isArray(item.synonyms) ? item.synonyms : []).slice(0,150).map(text).filter(Boolean);
            entries.push({ id:item.id, type:"ANIME", format:text(item.format), title, synonyms,
                startDate, seasonYear:number(item.seasonYear), relations:{edges},
                ...(typeof item.season === "string" && {season:text(item.season)}) });
        }
        return { source,retrievedAt:text(value.retrievedAt),entries };
    }

    async function bytesHash(bytes) {
        const digest = await crypto.subtle.digest("SHA-256",bytes);
        return Array.from(new Uint8Array(digest),value => value.toString(16).padStart(2,"0")).join("");
    }

    async function save(bytes) {
        if (bytes.byteLength > 2 * 1024 * 1024) throw Error("AniList 公開證據檔超過大小限制。");
        const evidence = normalize(JSON.parse(new TextDecoder().decode(bytes)));
        const sha256 = await bytesHash(bytes);
        const normalizedSha256 = await bytesHash(new TextEncoder().encode(JSON.stringify(evidence)));
        const value = { evidence, sha256, normalizedSha256 };
        const cache = await caches.open(cacheName);
        await cache.put(path,new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}}));
        return value;
    }

    async function read() {
        if (!await caches.has(cacheName)) return null;
        const response = await (await caches.open(cacheName)).match(path);
        if (!response) return null;
        const raw = await response.json();
        if (!/^[a-f0-9]{64}$/u.test(raw.sha256 || "")) throw Error("公開證據雜湊不完整。");
        const evidence = normalize(raw.evidence);
        if (await bytesHash(new TextEncoder().encode(JSON.stringify(evidence))) !== raw.normalizedSha256) {
            throw Error("公開證據快取校驗失敗，請重新選取證據檔。");
        }
        return { evidence,sha256:raw.sha256 };
    }

    return { normalize, save, read, cacheName, path };
});
