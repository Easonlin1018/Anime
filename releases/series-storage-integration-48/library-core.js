/* Read-only projections for the library. No library record participates in anime grouping. */
(function (root, factory) {
    "use strict";
    if (typeof module === "object" && module.exports) module.exports = factory(require("./v11-core.js"));
    else root.LibraryCore = factory(root.AnimeTrackerV11);
})(globalThis, function (V) {
    "use strict";
    const list = x => Array.isArray(x) ? x : [];
    const clean = value => typeof value === "string" ? value.trim() : "";
    const active = x => x && !x.deletedAt && x.category !== "_deleted";
    const natural = value => (typeof value === "number" || typeof value === "string" && /^[0-9]+$/u.test(value)) &&
        Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
    const score = value => Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 10 ? Number(value) : null;
    const monthDay = value => {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return "";
        const time = Date.parse(value);
        return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : "";
    };
    const localDay = ms => V.localCalendarDate(new Date(ms));
    const counts = xs => {
        const out = new Map();
        for (const key of xs) if (key) out.set(key, (out.get(key) || 0) + 1);
        return out;
    };
    const entryRef = (kind, id) => JSON.stringify([kind, String(id)]);
    const validLocal = x => (typeof x === "number" && Number.isSafeInteger(x)) ||
        (typeof x === "string" && x.trim().length > 0 && x.length <= 256 && !/[\x00-\x1f]/u.test(x));
    const stableKey = (kind,id,identity) => JSON.stringify([kind,String(id),String(identity || "")]);
    const edges = item => list(item?.relations?.edges ?? item?.relations);
    const releases = ["TV","TV_SHORT","MOVIE","ONA","OVA","SPECIAL"];
    const titleOf = x => clean(x?.native) || clean(x?.romaji) || clean(x?.english);
    const nonempty = v => v !== undefined && v !== null && v !== "";

    function relationTarget(edge, kind) {
        const node = edge?.node;
        if (node?.type !== kind || (kind === "ANIME" && node.format && !releases.includes(node.format))) return "";
        const id = V.normalizeAniListMediaId(node.id);
        if (!id || [node.anilistId,node.aniListId].some(x => nonempty(x) && V.normalizeAniListMediaId(x) !== id)) return "";
        return id;
    }

    function currentIdentity(row) {
        if (row.identityConfirmedAt == null) return true;
        const confirmed = Date.parse(row.identityConfirmedAt), seen = Date.parse(row.lastMetadataSync || "");
        return Number.isFinite(seen) && Number.isFinite(confirmed) && seen >= confirmed;
    }
    function airedCount(row, total, now, verifiedFinish) {
        if (!currentIdentity(row)) return null;
        const current = natural(row.releasedEpisodes);
        const observedAt = natural(row.airedEpisode?.airingAt);
        const last = observedAt && observedAt * 1000 <= now ? natural(row.airedEpisode?.episode) : null;
        // The same identity, observed-at and calendar validation used by the original card.
        const finished = row.status === "FINISHED" && verifiedFinish?.(row,new Date(now)) === true;
        const next = natural(row.nextEpisode), time = natural(row.nextAiringAt);
        let released = Math.max(current || 0, last || 0, finished && total ? total : 0);
        if (next && (!total || next<=total) && time && time * 1000 > now && row.status !== "NOT_YET_RELEASED") {
            released = Math.max(released,next - 1);
        }
        if (row.status === "NOT_YET_RELEASED") return null;
        return released && (!total || released <= total) ? released : null;
    }

    // Membership is computed before filtering. Deleted/ambiguous records continue to guard identifiers.
    function buildItems({anime = [], works = [], publications = [], verifiedFinish, sources = new Map()}, now = Date.now()) {
        const out = [];
        const projected = V.projectAnimeSeries(anime);
        const animeCounts = counts(anime.map(x => String(x?.id)));
        const parents = new Map();
        const ownerCounts = counts(works.map(x => String(x?.workId)));
        const media = works.flatMap(work => list(work?.mediaEntries).map(raw => ({raw,work})));
        const childCounts = counts(media.map(({raw}) => entryRef(raw?.mediaType,raw?.id)));
        const mangaCounts = counts(media.flatMap(({raw}) => {
            if (raw?.mediaType !== "manga") return [];
            const claims = V.mangaProviderClaims(raw);
            return [...claims.wikidata,...claims.anilist];
        }));
        // Include tombstones and competing sources. Reject conflicting references across media.
        const wikiClaims = counts(media.flatMap(({raw})=>[...new Set([
            raw?.sourceId,raw?.wikidataMangaId,/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9]\d*)\/?$/u.exec(raw?.sourceUrl || "")?.[1]
        ].filter(x=>typeof x==="string" && /^Q[1-9]\d*$/u.test(x)))]));
        const references = new Map();
        const referenceCounts = counts([...sources].flatMap(([wiki,claim])=>{
            if (!wikiClaims.has(wiki) || !claim?.at || claim.at>now || now-claim.at>7*86400000) return [];
            const verified=V.verifiedLibraryBookReference(claim.row);
            if (!verified || verified.id!==wiki) return [];
            references.set(wiki,verified);
            return [verified.reference];
        }));
        const pubRows = new Map(publications.map(row => [entryRef(row.kind,row.id),row]));
        const novels = V.novelVolumeTargets(works);
        for (const {raw,work} of media) {
            if (!active(work) || !active(raw) || !validLocal(work.workId) || !validLocal(raw.id) ||
                ownerCounts.get(String(work.workId)) !== 1 || childCounts.get(entryRef(raw.mediaType,raw.id)) !== 1) continue;
            const kind = raw.mediaType;
            if (kind === "anime") { parents.set(String(raw.id),{workId:String(work.workId),entry:raw}); continue; }
            if (!["manga","novel"].includes(kind)) continue;
            const novel = kind === "novel";
            let id = "", wiki = "";
            if (novel) {
                const source = V.verifiedNovelSource(raw);
                if (source && novels.get(source.id)?.id === raw.id) wiki = source.id;
            } else {
                const provider = V.verifiedStoredMangaProvider(raw);
                if (provider && [provider.anilistId,provider.wikidataId].filter(Boolean).every(x => mangaCounts.get(x) === 1)) {
                    id = provider.anilistId || "";
                    wiki = provider.wikidataId || "";
                }
            }
            const reference = wiki && references.get(wiki);
            let originalId=id;
            if (reference) {
                const conflicts = reference.kind!==kind || id && reference.reference!==id ||
                    wikiClaims.get(wiki)!==1 || referenceCounts.get(reference.reference)!==1 ||
                    !id && mangaCounts.has(reference.reference);
                originalId = conflicts ? "" : reference.reference;
            }
            const cached = pubRows.get(entryRef(kind,raw.id));
            const evidence = cached?.source && [id,wiki].includes(cached.source) ? cached : null;
            const total = natural(novel ? raw.totalVolumes : raw.totalChapters);
            const published = natural(evidence?.published) || (!novel && raw.status === "finished" ? total : null);
            const progress = Math.max(0, Number(novel ? raw.currentVolume : raw.currentChapter) || 0);
            const title = !novel && V.mangaTitleLocalization(raw)?.title || raw.title || work.title;
            out.push({kind, raw, key:stableKey(kind,raw.id,raw.createdAt || work.workId), title:String(title || "未命名"),
                workId:String(work.workId), id, wiki, originalId, progress, total, published, rating:score(raw.rating),
                completed:raw.readingStatus === "completed", evidence, unit:novel ? "卷" : "話"});
        }
        anime.forEach((raw,index) => {
            if (!active(raw) || !validLocal(raw.id) || animeCounts.get(String(raw.id)) !== 1) return;
            const row = projected[index], owner = parents.get(String(raw.id));
            const {current:progress,total} = V.getNormalAnimeProgress(raw);
            const id = V.hasUniqueConfirmedAnimeAniListId(anime,raw) ? V.getConfirmedAnimeAniListId(raw) : "";
            const ownerId = owner && V.getConfirmedAnimeAniListId(owner.entry);
            const claims = owner && V.getAnimeAniListClaims(owner.entry);
            const workId = owner && (!claims.length || ownerId && ownerId === id) ? owner.workId : "";
            const category = raw.category;
            const title = V.getAnimeTitlePresentation(raw)?.title || raw.title || "未命名";
            out.push({kind:"anime",raw,key:stableKey("anime",raw.id,raw.createdAt || raw.addedAt || id),
                title:String(title),workId,id,wiki:"",progress,total,published:airedCount(raw,total,now,id ? verifiedFinish : null),
                completed:category === "completed" || Boolean(total && progress >= total), rating:score(raw.rating),
                unit:"集",series:V.getAnimeSeriesKey(row),seriesLabel:V.getAnimeSeriesDisplayLabel(row)});
        });
        return out;
    }

    // Direct links only. A shared manga can never bridge two seasons that the user split.
    function mediaGroup(items,selected,links = []) {
        const base = items.find(x => x.key === selected);
        if (!base) return [];
        const result = new Set([base]);
        const workPair = (a,b) => a.workId && a.workId === b.workId;
        const pair = (a,b) => {
            if (a.kind === b.kind) return false;
            if (links.some(([x,y]) => x === a.key && y === b.key || x === b.key && y === a.key)) return true;
            if (b.kind === "anime") [a,b] = [b,a];
            const explicit = row => row.raw.manuallyLinked === true || row.raw.relationLocked === true;
            if (workPair(a,b) && (explicit(b) || a.kind !== "anime" && explicit(a))) return true;
            if (a.kind !== "anime" || !a.id || !b.originalId) return false;
            if (b.kind === "manga" && workPair(a,b) && b.raw.relationType === "SOURCE" &&
                V.normalizeAniListMediaId(b.raw.animeSourceId) === a.id) return true;
            return adaptations(a).some(target => target.id === b.originalId && target.format === b.kind.toUpperCase());
        };
        const seasons = new Set();
        if (base.kind === "anime") seasons.add(base.series);
        else for (const animation of items.filter(x => x.kind === "anime" && pair(base,x))) seasons.add(animation.series);
        const animations = items.filter(x => x.kind === "anime" && seasons.has(x.series));
        for (const row of animations) result.add(row);
        for (const row of items) {
            if (row.kind !== "anime" && (pair(base,row) || animations.some(a => pair(a,row)))) result.add(row);
        }
        return [...result];
    }

    function orderOf(rows) {
        const all = rows.filter(row => row.kind === "anime");
        const bySource = new Map(all.filter(x => x.id).map(x => [x.id,x]));
        const precedes = new Map(all.map(x => [x,new Set()]));
        const compare = (a,b) => V.compareAnimeSeriesRelease(a.raw,b.raw);
        for (const row of all) {
            if (!row.id) continue;
            const snapshot = V.getVerifiedAnimeSeriesMetadata(row.raw);
            for (const edge of edges(snapshot || row.raw)) {
                const other = bySource.get(relationTarget(edge,"ANIME"));
                if (!other || other === row || row.series !== other.series) continue;
                if (edge.relationType === "SEQUEL") precedes.get(row).add(other);
                if (edge.relationType === "PREQUEL") precedes.get(other).add(row);
            }
        }
        const degree = new Map(all.map(x => [x,0]));
        let edgeCount = 0;
        for (const targets of precedes.values()) for (const t of targets) {
            degree.set(t,degree.get(t)+1);
            edgeCount++;
        }
        const sequence = [], queue = all.filter(x => !degree.get(x));
        while (queue.length) {
            const row = queue.sort(compare).shift();
            sequence.push(row);
            for (const next of precedes.get(row)) {
                degree.set(next,degree.get(next)-1);
                if (!degree.get(next)) queue.push(next);
            }
        }
        const conflict = sequence.length !== all.length;
        return {sequence:conflict ? all.slice().sort(compare) : sequence, conflict, edgeCount};
    }

    function normalize(state) {
        const fail = () => { throw Error("書房的設定或連結格式不正確，未寫入資料。"); };
        const record = x => x && typeof x === "object" && !Array.isArray(x);
        if (!record(state) || Object.keys(state).some(k => !["links","read","minutes","guides","enabled","saved"].includes(k))) fail();
        const text = (x,max = 1050) => typeof x === "string" && x.trim() && !/[\u0000-\u001F]/u.test(x) && x.length <= max ? x : fail();
        const arr = (name,max = 3000) => {
            if (!Object.hasOwn(state,name)) return [];
            if (!Array.isArray(state[name]) || state[name].length > max) fail();
            return state[name];
        };
        const unique = (rows,key) => {
            if (new Set(rows.map(key)).size !== rows.length) fail();
            return rows;
        };
        const links = unique(arr("links").map(pair => {
            if (pair?.length !== 2 || !Array.isArray(pair) || pair[0] === pair[1]) fail();
            return pair.map(k => text(k)).sort();
        }),row => JSON.stringify(row));
        const read = [...new Set(arr("read",2000).map(x => text(x,1500)))];
        const minutes = unique(arr("minutes").map(o => {
            if (!record(o) || !Number.isInteger(o.value) || o.value < 1 || o.value > 1440) fail();
            return {key:text(o.key),value:o.value};
        }), x => x.key);
        const guides = unique(arr("guides").map(o => {
            if (!record(o) || !Number.isSafeInteger(o.end) || o.end < 1 || o.end > 99999 ||
                !["chapter","volume"].includes(o.unit) || !monthDay(o.day) ||
                typeof o.notes !== "string" || o.notes.length > 400 || typeof o.url !== "string" ||
                (o.url && !safeUrl(o.url))) fail();
            return {key:text(o.key),edition:text(o.edition,60),unit:o.unit,end:o.end,url:o.url,notes:o.notes,day:o.day};
        }),x=>x.key);
        const saved = unique(arr("saved").map(o => {
            if (!record(o) || !validNumberId(o.kitsu) || !validNumberId(o.id) || !monthDay(o.added)) fail();
            return {kitsu:o.kitsu,id:o.id,title:text(o.title,300),added:o.added};
        }),row=>row.id);
        if (Object.hasOwn(state,"enabled") && typeof state.enabled !== "boolean") fail();
        return {links,read,minutes,guides,saved,enabled:state.enabled !== false};
    }

    function validNumberId(x) {
        return typeof x === "string" && /^[1-9][0-9]{0,12}$/u.test(x);
    }

    function safeUrl(url) {
        if (typeof url !== "string" || url.length > 2048 || !/^https:\/\//u.test(url)) return "";
        try {
            const loc = new URL(url);
            return loc.protocol === "https:" && loc.hostname && !(loc.username || loc.password) ? loc.href : "";
        } catch { return ""; }
    }

    // Track only explicit source relations; never infer sequels or adaptation identity from a display title.
    function adaptations(item) {
        if (item?.kind !== "anime" || !item.id) return [];
        const grouped = new Map();
        for (const edge of edges(item.raw)) {
            if (!["ADAPTATION","SOURCE"].includes(edge?.relationType)) continue;
            const id = relationTarget(edge,"MANGA");
            if (!id) continue;
            const {format,title} = edge.node;
            if (!["MANGA","NOVEL"].includes(format) || !titleOf(title)) continue;
            const previous = grouped.get(id);
            if (previous === null || previous && previous.format !== format) grouped.set(id,null);
            else grouped.set(id,{id,format,title:titleOf(title)});
        }
        return [...grouped.values()].filter(Boolean);
    }

    // The same source key permits the verified guide to be read from either side.
    // A personal link, a similar title, or an old title on its own never supplies an ID.
    function guideEditions(item,group) {
        if (item?.kind==="anime") return adaptations(item);
        if (!["manga","novel"].includes(item?.kind) || !item.originalId ||
            item.kind==="manga" && item.id && item.raw.sourceFormat!=="MANGA") return [];
        const id=item.originalId,format=item.kind.toUpperCase();
        const matches=list(group).flatMap(adaptations).filter(x=>x.id===id);
        if (matches.some(x=>x.format!==format)) return [];
        const names=new Set(matches.map(x=>x.title));
        if (names.size===1) return [matches[0]];
        if (names.size>1) return [];
        // A standalone book can have an independently verified external identifier.
        // Only use its original source title for the second, textual check.
        const title=clean(item.raw.originalTitle) || clean(item.raw.sourceTitle);
        return title ? [{id,format,title}] : [];
    }

    function seriesReleases(anime,items,details) {
        const onFile = new Set(anime.flatMap(V.getAnimeAniListClaims));
        const rows = new Map();
        for (const book of items) {
            if (book.kind !== "anime" || !book.id) continue;
            const verified = V.getVerifiedAnimeSeriesMetadata(book.raw);
            const local = edges(book.raw);
            const blocked = new Set();
            for (const edge of [...local,...edges(verified)]) {
                const id = relationTarget(edge,"ANIME");
                if (id && edge.relationType !== "SEQUEL") blocked.add(id);
            }
            const offer = next => {
                if (!validNumberId(next.id) || blocked.has(next.id) || onFile.has(next.id) || rows.has(next.id)) return;
                rows.set(next.id,{...next,parent:book.title,key:book.key});
            };
            for (const next of list(details?.get(book.key)?.sequels)) offer(next);
            for (const edge of edges(verified || book.raw)) {
                if (edge?.relationType !== "SEQUEL") continue;
                const id = relationTarget(edge,"ANIME");
                const source = local.find(link => link?.relationType === "SEQUEL" && relationTarget(link,"ANIME") === id);
                const title = titleOf(source?.node?.title);
                if (id && title && (!source.node.format || !edge.node.format || source.node.format === edge.node.format)) {
                    offer({id,title,format:edge.node.format || "",date:"",url:"https://anilist.co/anime/"+id,source:"收藏關聯"});
                }
            }
        }
        return [...rows.values()];
    }

    function updates(items,{anime = [],details = new Map(),extra = [],now = Date.now()} = {}) {
        const rows = [];
        const push = (type,item,text,event,date="",url="") => {
            rows.push({id:JSON.stringify([type,item.key,event]),key:item.key,title:item.title,text,date,url:safeUrl(url),type});
        };
        const today = localDay(now);
        const cutoff = localDay(now + 31 * 86400000);
        for (const item of items) {
            const {raw,progress,published,total,unit,kind} = item;
            const remaining = published - progress;
            if (published && remaining > 0 && (!item.completed || kind !== "anime") && (!total || published <= total)) {
                const label = kind === "anime" ? "已播" : kind === "novel" ? "日版已出" : "已出";
                const stale = item.evidence?.stale ? " · 上次紀錄" : "";
                push(kind,item,label+" "+published+" "+unit+" · "+(kind === "anime" ? "待看" : "未讀")+" "+remaining+" "+unit+stale,
                    published,"",item.evidence?.url);
            }
            if (kind === "anime" && currentIdentity(raw) && natural(raw.nextAiringAt) && natural(raw.nextEpisode) &&
                (!total || raw.nextEpisode <= total) && raw.nextEpisode > progress &&
                raw.nextAiringAt * 1000 > now && !item.completed && raw.status !== "FINISHED") {
                const date = new Date(raw.nextAiringAt * 1000);
                if (Number.isFinite(date.getTime()) && localDay(date) <= cutoff) {
                    push("schedule",item,"第 "+raw.nextEpisode+" 集 · "+date.toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit",hour12:false}),
                        raw.nextAiringAt,localDay(date));
                }
            }
            const schedule = item.evidence?.schedule;
            if (schedule?.known && monthDay(schedule.dateKey) && schedule.dateKey >= today && schedule.dateKey <= cutoff) {
                push("schedule",item,"漫畫下一話",schedule.dateKey,schedule.dateKey,schedule.url);
            }
        }
        for (const related of seriesReleases(anime,items,details)) {
            const format = related.format === "MOVIE" || related.format === "movie" ? "劇場版" : "續作";
            const known = monthDay(related.date);
            const timing = known ? known>today ? " · 預定" : " · 首播日" : "";
            rows.push({id:"related-"+related.id,key:related.key,title:related.title,
                text:"《"+related.parent+"》"+format+timing+" · "+related.source,date:known,url:safeUrl(related.url),
                type:"related",related});
        }
        for (const entry of extra) {
            if (!entry?.id || !entry.title || !entry.text) continue;
            rows.push({id:entry.id,key:entry.key || "",title:entry.title,text:entry.text,
                date:monthDay(entry.date),type:entry.type,url:safeUrl(entry.url),target:entry.target});
        }
        return rows.sort((a,b) => {
            const priority = x => x.date === today ? 0 : x.type === "related" ? 1 : !x.date ? 2 : x.date > today ? 3 : 4;
            return priority(a)-priority(b) || (a.date < today ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date));
        });
    }

    function minutesFor(item,manual,details) {
        const edit = list(manual).find(x => x.key === item.key);
        const minutes = edit?.value || natural(details?.get(item.key)?.duration) || natural(item.raw.durationMinutes ?? item.raw.duration);
        return minutes && minutes <= 1440 ? minutes : null;
    }

    function canWatch(item,now) {
        if (item.kind !== "anime" || item.completed || ["waiting","_deleted","review"].includes(item.raw.category) ||
            ["NOT_YET_RELEASED","CANCELLED"].includes(item.raw.status) || item.published && item.progress >= item.published) return false;
        const {nextEpisode,nextAiringAt} = item.raw;
        if (nextEpisode && nextEpisode <= item.progress+1 && nextAiringAt*1000 > now) return false;
        return !item.total || item.progress < item.total;
    }

    function watchChoices(items,{budget = 0,manual = [],details = new Map(),now = Date.now()} = {}) {
        return items.filter(x => canWatch(x,now)).map(item => ({item, minutes:minutesFor(item,manual,details)}))
            .filter(x => !budget || x.minutes && x.minutes <= budget);
    }

    function recommend(items,details = new Map()) {
        const vector = row => {
            const values = [...list(row.raw.tags),...list(row.raw.genres),...list(details.get(row.key)?.tags)];
            return [...new Set(values.filter(t => clean(t) && t.length <= 70).map(t=>t.trim().toLowerCase()))];
        };
        const weights = new Map();
        for (const row of items) {
            const impact = row.rating ? row.rating-6 : row.completed ? 1 : 0;
            for (const tag of vector(row)) weights.set(tag,(weights.get(tag) || 0) + impact);
        }
        const rank = new Map([...weights.entries()].filter(([,w])=> w>0).sort((a,b)=>b[1]-a[1]));
        const result = watchChoices(items,{details}).map(({item}) => {
            const tags = vector(item);
            const score = tags.reduce((sum,t)=>sum + (weights.get(t) || 0),item.raw.favorite ? 5 : 0);
            const reason = tags.filter(t => rank.has(t)).sort((a,b)=>rank.get(b)-rank.get(a))[0];
            const remaining = item.published - item.progress;
            return {item,score,reason:reason ? "符合偏好 · "+reason : item.raw.favorite ? "你標記的最愛" :
                remaining > 0 ? "還有 "+remaining+" 集可以看" : item.progress ? "接續上次的進度" : "從待看清單開始"};
        }).sort((a,b)=>b.score-a.score || Number(Boolean(b.item.progress))-Number(Boolean(a.item.progress)));
        return {result,interests:[...rank.keys()]};
    }
    return {buildItems,mediaGroup,orderOf,adaptations,guideEditions,seriesReleases,updates,minutesFor,watchChoices,recommend,
        normalize,validNumberId,monthDay,localDay,safeUrl};
});
