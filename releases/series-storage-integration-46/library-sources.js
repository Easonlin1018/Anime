/* Public lookups use provider identifiers, never user titles, notes, progress or email. */
(function (root, factory) {
    "use strict";
    if (typeof module === "object" && module.exports) module.exports = factory(require("./library-core.js"),require("./v11-core.js"));
    else root.LibrarySources = factory(root.LibraryCore,root.AnimeTrackerV11);
})(globalThis, function (C,V) {
    "use strict";
    const array = x => Array.isArray(x) ? x : [];
    const positive = C.validNumberId;
    const slug = x => typeof x === "string" && /^[a-z][a-z\d-]{0,55}$/u.test(x);
    const simple = text => typeof text === "string" && text.length < 301 ? text.trim() : "";
    const short = s => simple(s).normalize("NFKC").toLowerCase().replace(/[\s'’]/gu,"");
    const kitsu = "https://kitsu.io/api/edge";
    const proxy = "https://api.mangabaka.org/v1/source/anilist/";
    const title = info => V.toTraditionalChinese(simple(info?.titles?.zh_tw) || simple(info?.titles?.zh_cn)) ||
        simple(info?.titles?.ja_jp) || simple(info?.canonicalTitle);
    const suitable = info => info && info.nsfw === false && !["R18","RX"].includes(info.ageRating) &&
        ["tv","movie","ova","ona","special"].includes(String(info.subtype).toLowerCase());
    const matches = (row,id,which) => String(row?.id) === id && row?.type === which;
    const refs = (entry,name,type) => array(entry?.relationships?.[name]?.data)
        .filter(e=>e?.type === type && positive(e.id)).map(e=>e.id);
    function included(response,kind,id) {
        const items = array(response?.included).filter(x => matches(x,id,kind));
        return items.length === 1 ? items[0] : null;
    }
    function fieldId(mapping,site) {
        if (mapping?.type !== "mappings" || mapping.attributes?.externalSite !== site) return "";
        const id = mapping.attributes.externalId;
        return positive(id) ? id : "";
    }
    function relationSource(mappings,entry) {
        const ids = mappings.map(x=>fieldId(x,"anilist/anime")).filter(Boolean);
        if (ids.length !== 1) return "";
        if (mappings.some(m=>m?.relationships?.item?.data && !matches(m.relationships.item.data,entry.id,"anime"))) return "";
        return ids[0];
    }
    function canonicalMapping(response,entry) {
        const ids = refs(entry,"mappings","mappings");
        const all = ids.map(id=>included(response,"mappings",id));
        if (!all.length || all.includes(null)) return "";
        return relationSource(all,entry);
    }
    function providerMatch(item,entry) {
        if (item?.kind !== "anime" || !item.id || item.id !== V.getConfirmedAnimeAniListId(item.raw) ||
            entry?.type !== "anime" || !positive(entry.id)) return false;
        const fields = entry.attributes, source = item.raw.anilistTitles;
        if (!suitable(fields) || !source) return false;
        const names = [fields.titles?.ja_jp,fields.titles?.en,fields.titles?.en_jp,fields.canonicalTitle].map(short).filter(Boolean);
        if (![source.native,source.romaji,source.english].map(short).some(n=>names.includes(n))) return false;
        const year = Number(item.raw.startDate?.year || item.raw.year);
        if (year && C.monthDay(fields.startDate) && Number(fields.startDate.slice(0,4)) !== year) return false;
        const format = simple(item.raw.format).toUpperCase();
        return !format || (format === "TV_SHORT" ? "TV" : format) === fields.subtype.toUpperCase();
    }
    function mappedAnime(payload,items) {
        const result = new Map();
        if (payload?.links?.next) return result;
        const mappings = array(payload?.data);
        for (const item of items) {
            const choices = mappings.filter(m=>fieldId(m,"anilist/anime") === item.id);
            if (choices.length !== 1) continue;
            const ref = choices[0].relationships?.item?.data;
            if (ref?.type !== "anime" || !positive(ref.id) ||
                mappings.filter(m=>matches(m?.relationships?.item?.data,ref.id,"anime")).length !== 1) continue;
            const row = included(payload,"anime",ref.id);
            if (providerMatch(item,row)) result.set(item.id,ref.id);
        }
        return result;
    }
    function detailsFor(payload,item,kitsuId) {
        const entry = payload?.data;
        if (!matches(entry,kitsuId,"anime") || !providerMatch(item,entry) || canonicalMapping(payload,entry) !== item.id) return null;
        const tags = refs(entry,"categories","categories").map(id=>included(payload,"categories",id)?.attributes?.slug).filter(slug);
        const duration = entry.attributes.episodeLength;
        const targets = new Map();
        for (const key of refs(entry,"mediaRelationships","mediaRelationships")) {
            const edge = included(payload,"mediaRelationships",key);
            const ref = edge?.relationships?.destination?.data;
            if (ref?.type !== "anime" || !positive(ref.id) || ref.id === kitsuId) continue;
            const destination = included(payload,"anime",ref.id);
            const fields = destination?.attributes;
            if (edge.attributes?.role !== "sequel" || targets.has(ref.id) || !suitable(fields) || !title(fields)) {
                targets.set(ref.id,null);
                continue;
            }
            targets.set(ref.id,{kitsu:ref.id,title:title(fields),format:fields.subtype,date:C.monthDay(fields.startDate),
                source:"Kitsu",url:"https://kitsu.app/anime/"+ref.id});
        }
        return {id:item.id,kitsu:kitsuId,tags:[...new Set(tags)],duration:Number.isInteger(duration) && duration > 0 && duration <= 1440 ? duration : null,
            targets:[...targets.values()].filter(Boolean)};
    }
    const stamp = item => JSON.stringify([item.id,item.raw?.anilistTitles?.native,item.raw?.anilistTitles?.english,
        item.raw?.anilistTitles?.romaji,item.raw?.format,item.raw?.startDate?.year || item.raw?.year]);

    function recommendations(payload,excluded) {
        const rows = new Map();
        for (const entry of array(payload?.data)) {
            if (entry?.type !== "anime" || !positive(entry.id) || !suitable(entry.attributes) || !title(entry.attributes)) continue;
            const id = canonicalMapping(payload,entry);
            if (!id || excluded.has(id) || ["unreleased","upcoming"].includes(entry.attributes.status)) continue;
            rows.set(id,rows.has(id) ? null : {id,kitsu:entry.id,title:title(entry.attributes),format:entry.attributes.subtype,
                date:C.monthDay(entry.attributes.startDate),url:"https://kitsu.app/anime/"+entry.id});
        }
        return [...rows.values()].filter(Boolean);
    }

    // Only uninterrupted, explicitly labelled ranges yield an automatic reading suggestion.
    function endpoint(raw) {
        const groups = simple(raw).split(/\s*\/\s*/u);
        if (!groups.length || groups.length > 12) return null;
        const result = new Map();
        for (const part of groups) {
            const found = part.match(/^(?:Vol(?:ume)?\.?\s*(\d{1,4}))?\s*(?:,?\s*(?:Ch(?:ap(?:ter)?)?\.?\s*)(\d{1,5}))?\s*(?:\((?:S|Season\s*)(\d{1,2})\))?$/iu);
            if (!found || (!found[1] && !found[2]) || found.slice(1).some(x=>x && !positive(x))) return null;
            const season = Number(found[3] || 0);
            if (result.has(season) || !season && groups.length > 1) return null;
            result.set(season,{chapter:Number(found[2] || 0),volume:Number(found[1] || 0)});
        }
        return result;
    }
    function parseCoverage(payload,target,nowMs = Date.now()) {
        if (!positive(target?.id) || !["MANGA","NOVEL"].includes(target.format) || payload?.status !== 200 ||
            !Array.isArray(payload?.data?.series) || payload.data.series.length !== 1) return null;
        const row = payload.data.series[0];
        if (!positive(String(row?.id)) || row.state !== "active" || row.merged_with || row.has_anime !== true ||
            String(row?.source?.anilist?.id) !== target.id || row.type !== target.format.toLowerCase() || row.original_language !== "ja") return null;
        const names = [row.native_title,row.romanized_title,row.title].map(short).filter(Boolean);
        if (!names.includes(short(target.title))) return null;
        const start = simple(row.anime?.start),end = simple(row.anime?.end);
        const evidence = {id:target.id,kind:row.type,title:V.toTraditionalChinese(simple(row.native_title)) || target.title,
            checked:C.localDay(nowMs),url:"https://mangabaka.org/series/"+row.id,start,end,ranges:[]};
        const first = endpoint(start),last = endpoint(end);
        if (!first || !last || first.size !== last.size) return evidence;
        const entries = [...first.keys()].sort((a,b)=>a-b);
        const ranges = [];
        for (const [index,season] of entries.entries()) {
            const from = first.get(season), to = last.get(season);
            if (!to || (season && season !== index+1)) return evidence;
            const unit = from.chapter && to.chapter ? "chapter" : "volume";
            const min = from[unit],max = to[unit];
            if (!min || !max || max < min || (unit === "volume" && (to.chapter || from.chapter)) ||
                from.volume && to.volume && from.volume > to.volume || (index === 0 && min !== 1) ||
                (index && (ranges.at(-1).unit !== unit || ranges.at(-1).end+1 !== min))) return evidence;
            const count = unit === "chapter" ? row.total_chapters : row.final_volume;
            const limit = positive(String(count)) ? Number(count) : null;
            if (limit && max > limit) return evidence;
            const final = ["completed","finished","cancelled"].includes(row.status) && max === limit;
            // A later verified range is evidence for the next part, even if the source omits its total.
            const exists = index+1 < entries.length || limit && limit > max;
            ranges.push({season,unit,start:min,end:max,next:exists ? max+1 : null,final});
        }
        return {...evidence,ranges};
    }

    function bookReference(entity) {
        if (entity?.type!=="item" || entity.missing!==undefined || entity.redirects || entity.redirect ||
            !entity.claims || typeof entity.claims!=="object") return null;
        const claims=prop=>array(entity.claims[prop]).filter(x=>x?.rank!=="deprecated");
        const value=claim=>claim?.mainsnak?.snaktype==="value" ? claim.mainsnak.datavalue?.value : null;
        const items=prop=>[...new Set(claims(prop).map(c=>value(c)?.id || ""))];
        // A scoped identifier (for example P518, applies to part) cannot identify
        // the whole work. Do not discard qualifiers while compacting public proof.
        const ids=claims("P8731");
        if (ids.some(x=>Object.keys(x?.qualifiers || {}).length || x?.["qualifiers-order"]?.length)) return null;
        const refs=[...new Set(ids.map(value))];
        if (refs.length!==1 || !positive(refs[0]) || claims("P8729").length) return null;
        const proof={id:entity.id,scope:"whole",reference:refs[0],classes:items("P31"),countries:items("P495"),languages:items("P407")};
        if (!V.verifiedLibraryBookReference(proof)) return null;
        return proof;
    }

    // Each lookup only commits the keys it requested. A missing result is retained as a timed
    // negative response so a slower tab cannot restore a withdrawn guide or sequel.
    function mergePublicCache(stored, changes = {}, now = Date.now()) {
        const validSeries = (id,entry) => {
            if (!positive(id) || typeof entry.stamp !== "string" || entry.stamp.length>4000 || typeof entry.failed !== "boolean") return false;
            const row=entry.row;
            if (row===null) return true;
            return row?.id===id && positive(row.kitsu) && row.stamp===entry.stamp &&
                (row.duration===null || Number.isInteger(row.duration) && row.duration>0 && row.duration<=1440) &&
                Array.isArray(row.tags) && row.tags.every(slug) && Array.isArray(row.sequels) && row.sequels.every(next=>
                    positive(next?.id) && next.id!==id && positive(next.kitsu) && simple(next.title) && next.source==="Kitsu" &&
                    next.url==="https://kitsu.app/anime/"+next.kitsu && (!next.date || C.monthDay(next.date)));
        };
        const validGuide = (key,entry) => {
            const row=entry.row;
            if (typeof key!=="string" || key.length>3000) return false;
            if (row===null) return true;
            if (!positive(row?.id) || !C.monthDay(row.checked) || !/^https:\/\/mangabaka\.org\/series\/[1-9]\d*$/u.test(row.url) ||
                !["novel","manga"].includes(row.kind) || !Array.isArray(row.ranges) || row.ranges.length>12) return false;
            try {
                const [format,id,label]=JSON.parse(key);
                if (format!==row.kind.toUpperCase() || row.id!==id || typeof label!=="string") return false;
            } catch { return false; }
            return row.ranges.every((r,i,all)=>r && ["chapter","volume"].includes(r.unit) &&
                Number.isInteger(r.start) && r.start===(i ? all[i-1].end+1 : 1) && Number.isInteger(r.end) && r.end>=r.start &&
                (r.season===i+1 || !r.season && all.length===1 && r.season===0) && typeof r.final==="boolean" &&
                (r.next===null || !r.final && r.next===r.end+1));
        };
        const merge = (name,limit,valid) => {
            const table=new Map();
            function apply(row,persisted) {
                if (!Array.isArray(row) || row.length!==2) return;
                const [key,incoming]=row;
                if (!Number.isSafeInteger(incoming?.at) || incoming.at<1 || incoming.at>now || !valid(key,incoming)) return;
                const prior=table.get(key);
                if (prior && (prior.at>incoming.at || prior.at===incoming.at && (!prior.row || incoming.row || incoming.failed))) return;
                const value=!persisted && incoming.failed ?
                    {...incoming,row:prior?.stamp===incoming.stamp ? prior.row : null} : incoming;
                table.set(key,value);
            }
            for (const row of array(stored?.[name])) apply(row,true);
            for (const row of array(changes?.[name])) apply(row,false);
            return [...table].sort((a,b)=>a[1].at-b[1].at).slice(-limit);
        };
        const validReference = (key,entry) => typeof key==="string" && /^Q[1-9]\d*$/u.test(key) &&
            (entry.row===null || V.verifiedLibraryBookReference(entry.row)?.id===key);
        return {entries:merge("entries",700,validSeries),guides:merge("guides",240,validGuide),
            sources:merge("sources",600,validReference)};
    }

    function createClient(fetcher = (...args)=>globalThis.fetch(...args)) {
        let retryAt = 0;
        async function request(url,signal,send=fetcher) {
            if (retryAt > Date.now()) throw Error("來源暫時限制查詢，請稍後再試。");
            signal?.throwIfAborted();
            const controller = new AbortController();
            const timer = setTimeout(()=>controller.abort(),9000);
            const cancel = () => controller.abort();
            signal?.addEventListener("abort",cancel,{once:true});
            try {
                const response = await send(url,{method:"GET",credentials:"omit",referrerPolicy:"no-referrer",
                    signal:controller.signal,redirect:"error",headers:{Accept:url.startsWith(kitsu+"/") ? "application/vnd.api+json" : "application/json"}});
                if (response.status === 429) {
                    const seconds = Number(response.headers?.get("Retry-After")) || 90;
                    retryAt = Date.now() + Math.min(86400,Math.max(60,seconds))*1000;
                }
                if (!response.ok) throw Error("來源暫時沒有回應。");
                const result = await response.json();
                signal?.throwIfAborted();
                return result;
            } finally {
                clearTimeout(timer);
                signal?.removeEventListener("abort",cancel);
            }
        }

        async function mappings(items,signal,send) {
            const valid = items.filter(item => item.kind === "anime" && positive(item.id) && item.raw.anilistTitles &&
                item.id === V.getConfirmedAnimeAniListId(item.raw)).slice(0,8);
            if (valid.length === 0) return new Map();
            const ids = valid.map(x=>x.id).join(",");
            const data = await request(kitsu+"/mappings?filter[externalSite]=anilist/anime&filter[externalId]="+ids+"&include=item",signal,send);
            if (!Array.isArray(data?.data) || data.links?.next || data.errors?.length) throw Error("續作來源資料不完整。");
            return mappedAnime(data,valid);
        }

        async function lookup(item,kitsuId,signal,send) {
            if (!positive(kitsuId) || !positive(item.id)) return null;
            const payload = await request(kitsu+"/anime/"+kitsuId+"?include=mediaRelationships.destination,categories,mappings",signal,send);
            const row = detailsFor(payload,item,kitsuId);
            if (!row) return null;
            const sequels = [];
            for (const next of row.targets.slice(0,3)) {
                const destination = await request(kitsu+"/anime/"+next.kitsu+"/mappings",signal,send);
                if (destination?.links?.next || !Array.isArray(destination?.data)) continue;
                const id = relationSource(destination.data,{id:next.kitsu});
                if (id && id !== item.id) sequels.push({...next,id});
            }
            return {id:row.id,kitsu:row.kitsu,tags:row.tags,duration:row.duration,sequels,stamp:stamp(item)};
        }

        async function more(tag,excluded,signal) {
            if (!slug(tag)) return [];
            const payload = await request(kitsu+"/anime?filter[categories]="+tag+"&sort=-userCount&page[limit]=16&include=mappings",signal);
            return recommendations(payload,excluded);
        }

        async function guide(target,signal) {
            if (!positive(target?.id) || !["MANGA","NOVEL"].includes(target.format)) return null;
            const payload=await request(proxy+target.id,signal);
            if (payload?.status!==200 || !Array.isArray(payload?.data?.series)) throw Error("原作來源資料不完整。");
            return parseCoverage(payload,target);
        }
        return {mappings,lookup,more,guide};
    }

    return {createClient,mergePublicCache,bookReference,stamp,providerMatch,mappedAnime,detailsFor,recommendations,parseCoverage};
});
