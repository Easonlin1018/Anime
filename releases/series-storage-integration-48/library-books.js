(function (host, factory) {
    const library = factory(host);
    if (typeof module === "object" && module.exports) module.exports = library;
    else host.LibraryBooks = library;
})(typeof window === "object" ? window : globalThis, function (host) {
    "use strict";

    const regions = { TW:"台灣繁中版", JP:"日本版" };
    const formats = { paper:"實體書", ebook:"電子書", unknown:"書目未標示" };
    const sources = { wikipedia:"中文維基書目", publisher:"手動核對出版社", personal:"手動提醒", ndl:"日本國立國會圖書館", cached:"待核對的藏書快取" };
    const platforms = ["BOOK☆WALKER", "Readmoo 讀墨", "Kobo", "博客來電子書", "Kindle", "Google Play 圖書", "其他"];
    const catalogLifetime = 24 * 60 * 60 * 1000;
    const newsLifetime = 7 * catalogLifetime;
    const catalogVaultKey = "library-books-public-catalog-v1";
    const sameDay = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit" });
    const money = new Intl.NumberFormat("zh-TW", { style:"currency", currency:"TWD", maximumFractionDigits:2 });
    const sourceQid = /^Q[1-9]\d*$/;
    const external = 'target="_blank" rel="noopener noreferrer"';

    function bookDate(at = Date.now()) {
        const parts = Object.fromEntries(sameDay.formatToParts(at).map(part => [part.type,part.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    function isbn13(value) {
        const isbn = typeof value === "string" ? value.normalize("NFKC").replace(/[\s\-‐‑‒–—−]/gu, "").toUpperCase() : "";
        const checksum = text => (10 - [...text].reduce((sum,digit,index) => sum + Number(digit) * (index % 2 ? 3 : 1),0) % 10) % 10;
        if (/^\d{9}[\dX]$/.test(isbn)) {
            const valid = [...isbn].reduce((sum,digit,index) => sum + (digit === "X" ? 10 : Number(digit)) * (10 - index),0) % 11 === 0;
            if (!valid) return "";
            const base = "978" + isbn.slice(0,-1);
            return base + checksum(base);
        }
        if (!/^97[89]\d{10}$/.test(isbn) || isbn.startsWith("9790")) return "";
        return checksum(isbn.slice(0,-1)) === Number(isbn.at(-1)) ? isbn : "";
    }

    function isRecord(value) {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        const prototype = Object.getPrototypeOf(value);
        return prototype === null || Object.getPrototypeOf(prototype) === null;
    }

    function requireRecord(value) {
        if (!isRecord(value)) throw Error("藏書資料格式有誤。");
        return value;
    }

    function string(value, max = 250, required = false) {
        if (value === undefined && !required) return "";
        if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) throw Error("藏書文字資料有誤。");
        return value.trim();
    }

    function integer(value, { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false } = {}) {
        if (optional && (value === undefined || value === null)) return null;
        if (!Number.isSafeInteger(value) || value < min || value > max) throw Error("請確認冊數、頁數或金額。");
        return value;
    }

    function date(value, required = false) {
        if (!value && !required) return "";
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) throw Error("請輸入有效日期。");
        const time = new Date(value);
        if (!Number.isFinite(time.getTime()) || time.toISOString().slice(0,10) !== value) throw Error("請輸入有效日期。");
        return value;
    }

    function webUrl(value, required = false) {
        if (!value && !required) return "";
        try {
            const url = new URL(string(value,2048,true));
            if (url.protocol === "https:" && url.hostname && !url.username && !url.password && !url.port) return url.href;
        } catch {}
        throw Error("請輸入完整的 HTTPS 來源網址。");
    }

    function fromChoice(value, choices) {
        if (typeof value !== "string" || !choices.includes(value)) throw Error("請選擇有效版別、媒體或來源。");
        return value;
    }

    function bookEdition(entry) {
        return {
            region:fromChoice(entry.region,Object.keys(regions)), edition:string(entry.edition,100,true),
            volume:integer(entry.volume,{min:1,max:9999,optional:true})
        };
    }

    function optionalISBN(value) {
        if (value === "" || value === undefined) return "";
        const id = isbn13(value);
        if (!id) throw Error("ISBN 校驗未通過。");
        return id;
    }

    function storedBook(entry) {
        return { id:string(entry.id,160,true), key:string(entry.key,1050), title:string(entry.title,250,true) };
    }

    function normalizeCopy(entry) {
        const format = fromChoice(entry.format,["paper","ebook"]);
        const cents = integer(entry.cents,{optional:true,max:100_000_000_00});
        const purchasedOn = date(entry.purchasedOn, cents !== null);
        return { ...storedBook(entry), ...bookEdition(entry), format, isbn:optionalISBN(entry.isbn), cents, purchasedOn,
            platform:string(entry.platform,100), url:webUrl(entry.url) };
    }

    function normalizeBookmark(entry) {
        const position = fromChoice(entry.position,["page","chapter"]);
        const location = string(entry.location,80,true);
        if (position === "page" && (!/^\d+$/u.test(location) || !Number.isSafeInteger(Number(location)) || Number(location) < 1)) {
            throw Error("書籤頁碼須為正整數。");
        }
        return { ...storedBook(entry), ...bookEdition(entry), position, location, note:string(entry.note,600),
            platform:string(entry.platform,100), url:webUrl(entry.url) };
    }

    const publishers = {
        "kadokawa.com.tw":/\/(?:[\w-]+\/)?(?:products\/[^/]+|blog\/posts\/[^/]+)\/?$/u,
        "tongli.com.tw":/\/(?:BooksDetail|WebPages\/BookDetail|news)[^/]*(?:\/[^/]+)?/iu,
        "chonghong.com.tw":/\/(?:product|products|news|book)\/[^/]+/iu,
        "sharp-point.com.tw":/\/(?:product|products|news|book)\/[^/]+/iu,
        "ching-win.com.tw":/^\/(?:product-detail|about-news-detail)\/\d+\/?$/u,
        "spp.com.tw":/^\/(?:v2\/official\/)?salepage\/index\/\d+\/?$/iu,
        "kadokawa.co.jp":/^\/product\/[^/]+/u,
        "dengekibunko.jp":/^\/product\/[^/]+\/.+/u,
        "herobunko.com":/^\/(?:books|news)\/[^/]+/u,
        "tobooks.jp":/^\/contents\/\d+\/?$/u
    };

    const publisherSites = [
        {name:"台灣角川",labels:["台灣角川","臺灣角川"],section:"最新預購",url:"https://www.kadokawa.com.tw/categories/%E7%89%B9%E8%A3%9D%E7%89%88%E9%99%90%E5%AE%9A%E7%89%88-3"},
        {name:"東立",labels:["東立","東立出版","東立出版社"],section:"預定出書",url:"https://www.tongli.com.tw/Search1.aspx?Page=1"},
        {name:"青文",labels:["青文","青文出版","青文出版社"],section:"青文報",url:"https://www.ching-win.com.tw/aohuminews/"},
        {name:"尖端",labels:["尖端","尖端出版","尖端出版社"],section:"最新商品",url:"https://www.spp.com.tw/v2/Official/NewestSalePage/41817"}
    ];

    function publisherSite(name) {
        const label = name.normalize("NFKC").replace(/\s+/gu,"").replace(/(?:股份有限公司|有限公司)$/u,"");
        return publisherSites.find(site => site.labels.includes(label));
    }

    function publisherEvidence(value, region) {
        try {
            const url = new URL(webUrl(value,true));
            const domain = url.hostname.replace(/^www\./u,"");
            const expectedRegion = /\.tw$/u.test(domain) ? "TW" : "JP";
            return expectedRegion === region && Boolean(publishers[domain]?.test(url.pathname));
        } catch { return false; }
    }

    function normalizeWatch(entry) {
        const record = { ...storedBook(entry), ...bookEdition(entry), event:fromChoice(entry.event,["release","preorder"]),
            date:date(entry.date,true), url:webUrl(entry.url), publisher:string(entry.publisher,100),
            source:fromChoice(entry.source,["publisher","personal"]) };
        if (record.source === "publisher" && !publisherEvidence(record.url,record.region)) throw Error("請提供該版本出版社的書目或公告連結。");
        return record;
    }

    function normalizeRange(entry) {
        return { ...storedBook(entry), ...bookEdition(entry), through:integer(entry.through,{min:1,max:9999}) };
    }

    function normalizePublication(entry) {
        requireRecord(entry);
        return { ...bookEdition(entry), format:fromChoice(entry.format,Object.keys(formats)),
            isbn:optionalISBN(entry.isbn), date:date(entry.date,true), publisher:string(entry.publisher,120),
            title:string(entry.title,250), reference:webUrl(entry.reference) };
    }

    function normalizeCatalog(entry) {
        const qid = string(entry.qid,30,true);
        if (!sourceQid.test(qid)) throw Error("出版書目的作品識別碼無效。");
        const revision = integer(entry.revision,{min:1});
        const rows = records(entry.rows,normalizePublication,false);
        return { id:qid, qid, kind:fromChoice(entry.kind,["manga","novel"]), revision, rows,
            checkedAt:integer(entry.checkedAt,{min:1,max:253402300799999}) };
    }

    function records(value, process, withId = true) {
        if (value === undefined) return [];
        if (!Array.isArray(value)) throw Error("藏書清單格式有誤。");
        const seen = new Set();
        return value.map(raw => {
            const row = process(requireRecord(raw));
            if (withId && seen.has(row.id)) throw Error("藏書資料有重複識別碼。");
            seen.add(row.id);
            return row;
        });
    }

    function normalize(state) {
        requireRecord(state);
        if (state.version !== undefined && state.version !== 1) throw Error("此藏書備份版本目前無法讀取。");
        return { version:1,copies:records(state.copies,normalizeCopy), bookmarks:records(state.bookmarks,normalizeBookmark),
            watches:records(state.watches,normalizeWatch),ranges:records(state.ranges,normalizeRange),
            catalog:records(state.catalog,normalizeCatalog) };
    }

    function withoutCatalog(state) {
        return normalize({...requireRecord(state),catalog:[]});
    }

    function priceInCents(value) {
        if (typeof value !== "string" || !value.trim()) return null;
        const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/u.exec(value.trim());
        if (!match) throw Error("台幣金額可輸入至小數後兩位。");
        return Number(match[1]) * 100 + Number((match[2] || "").padEnd(2,"0"));
    }

    function monthlySpending(copies,month) {
        return copies.filter(copy => copy.purchasedOn.slice(0,7) === month && copy.cents !== null)
            .reduce((report,copy) => ({ count:report.count + 1, cents:report.cents + copy.cents }),{count:0,cents:0});
    }

    const sameEdition = (a,b) => (a.key || b.key ? a.key === b.key : a.title === b.title) && a.region === b.region && a.edition === b.edition;
    function missingVolumes(range,copies,confirmedVolumes = null) {
        const owned = new Set(copies.filter(copy => copy.format === "paper" && sameEdition(copy,range)).map(copy => copy.volume));
        const expected = confirmedVolumes ?? Array.from({length:range.through},(_, index) => index + 1);
        return [...new Set(expected)].filter(volume => Number.isSafeInteger(volume) && volume > 0 && !owned.has(volume)).sort((a,b) => a - b);
    }

    function trustedCatalog(target,nowMs = Date.now()) {
        const catalog = verifiedPublicCatalog.get(target.qid);
        return catalog?.kind === target.kind && catalog.checkedAt <= nowMs ? catalog : null;
    }

    function datedVolumes(catalog,region) {
        const counts = new Map();
        const rows = catalog.rows.filter(row => row.region === region && row.isbn);
        for (const row of rows) counts.set(row.isbn,(counts.get(row.isbn) || 0) + 1);
        return rows.filter(row => row.volume && counts.get(row.isbn) === 1);
    }

    function publicationSummaries(items,works,nowMs = Date.now()) {
        const today = bookDate(nowMs);
        const summaries = [];
        for (const target of publicationTargets(items,works)) {
            const catalog = trustedCatalog(target,nowMs);
            if (!catalog) continue;
            const url = `https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`;
            const stale = nowMs - catalog.checkedAt > newsLifetime;
            for (const region of Object.keys(regions)) {
                const latest = new Map();
                for (const row of datedVolumes(catalog,region)) {
                    if (row.date > today) continue;
                    const prior = latest.get(row.edition);
                    if (!prior || row.date > prior.date || (row.date === prior.date && row.volume > prior.volume)) latest.set(row.edition,row);
                }
                for (const {edition,volume,date} of latest.values()) summaries.push({key:target.item.key,region,edition,volume,date,url,stale});
            }
        }
        return summaries;
    }

    function upcomingTaiwanVolumes(catalog,nowMs = Date.now()) {
        if (!catalog?.verified || catalog.checkedAt > nowMs || nowMs - catalog.checkedAt > newsLifetime) return [];
        const today = bookDate(nowMs), end = bookDate(nowMs + 90 * catalogLifetime);
        return datedVolumes(catalog,"TW").filter(row => row.date >= today && row.date <= end)
            .sort((a,b) => a.date.localeCompare(b.date) || a.volume - b.volume);
    }

    function updates(state,items,nowMs = Date.now(),works) {
        const stored = normalize(state);
        const active = items.filter(item => !deletedBook(item.raw));
        const keys = new Map();
        for (const item of active) keys.set(item.key,(keys.get(item.key) || 0) + 1);
        const titles = new Map(active.filter(item => keys.get(item.key) === 1).map(item => [item.key,item.title]));
        const since = bookDate(nowMs - 7 * 86400000);
        const watches = stored.watches.filter(row => row.date >= since && row.source === "publisher" && (!row.key || titles.has(row.key))).map(row => {
            const activity = row.event === "preorder" ? "預購開始" : "發售";
            const title = titles.get(row.key) || row.title;
            return { id:"books:" + row.id,title,text:`${regions[row.region]}・${row.edition}${row.volume ? `・第 ${row.volume} 冊` : ""}・${activity}提醒（${sources[row.source]}）`,
                date:row.date,...(titles.has(row.key) ? {key:row.key} : {}),...(row.url ? {url:row.url} : {}) };
        });
        const today = bookDate(nowMs), recent = bookDate(nowMs - 30 * catalogLifetime), upcoming = bookDate(nowMs + 90 * catalogLifetime);
        const automatic = [];
        for (const target of publicationTargets(items,works)) {
            const catalog = trustedCatalog(target,nowMs);
            if (!catalog || nowMs - catalog.checkedAt > newsLifetime) continue;
            const editions = new Map();
            for (const row of datedVolumes(catalog,"TW")) {
                if (row.date < recent || row.date > upcoming) continue;
                const future = row.date > today;
                const key = JSON.stringify([row.edition,row.format,future]);
                const old = editions.get(key);
                if (!old || (future ? row.date < old.date : row.date > old.date) || (row.date === old.date && row.volume > old.volume)) editions.set(key,row);
            }
            for (const row of editions.values()) {
                const dateLabel = row.date > today ? "書目預定出版" : "書目記載發售";
                automatic.push({id:`books:catalog:${target.qid}:TW:${row.isbn}`,title:target.item.title,
                    text:`台灣繁中版・${row.edition}・第 ${row.volume} 冊・${row.format === "unknown" ? "書目未標格式" : formats[row.format]}・${dateLabel}・ISBN ${row.isbn}（${sources.wikipedia}）`,
                    date:row.date,key:target.item.key,url:`https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`});
            }
        }
        return [...watches,...automatic];
    }

    // EAN-13 GS1 digit encodings expressed as four run widths (space/bar/space/bar for L).
    const widthsL = ["3211","2221","2122","1411","1132","1231","1114","1312","1213","3112"];
    const widthsG = widthsL.map(width => [...width].reverse().join(""));
    const parity = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];

    function decodeRuns(runs) {
        const scan = (offset,n) => runs.slice(offset,offset + n).map(run => run.width);
        const within = (observed,unit,tolerance = 0.62) => observed.every(width => Math.abs(width / unit - 1) <= tolerance);
        const scaled = values => {
            const unit = values.reduce((sum,value) => sum + value,0) / 7;
            const estimated = values.map(value => Math.round(value / unit));
            return values.every((value,index) => Math.abs(value / unit - estimated[index]) <= 0.45) ? estimated.join("") : "";
        };
        for (let start = 1; start + 58 < runs.length; start++) {
            if (!runs[start].dark) continue;
            const startGuard = scan(start,3), middleGuard = scan(start + 27,5), endGuard = scan(start + 56,3);
            const unit = (runs[start].width + runs[start + 1].width + runs[start + 2].width) / 3;
            if (runs[start - 1].width < unit * 2.5 || !within(startGuard,unit) || !within(middleGuard,unit) || !within(endGuard,unit)) continue;
            let left = "", right = "", keys = "";
            for (let i = 0; i < 6; i++) {
                const a = scaled(scan(start + 3 + i * 4,4)), b = scaled(scan(start + 32 + i * 4,4));
                const l = widthsL.indexOf(a), g = widthsG.indexOf(a), r = widthsL.indexOf(b);
                if ((l < 0 && g < 0) || r < 0) break;
                left += l >= 0 ? l : g;
                keys += l >= 0 ? "L" : "G";
                right += r;
            }
            const first = parity.indexOf(keys);
            const code = first >= 0 && right.length === 6 ? isbn13(String(first) + left + right) : "";
            if (code) return code;
        }
        return "";
    }

    function decodeScanline(samples) {
        let min = 255, max = 0;
        for (const sample of samples) { min = Math.min(sample,min); max = Math.max(max,sample); }
        if (max - min < 50) return "";
        const pivot = (min + max) / 2;
        const runs = [];
        for (const sample of samples) {
            const dark = sample < pivot, last = runs.at(-1);
            if (last?.dark === dark) last.width++;
            else runs.push({dark,width:1});
        }
        return decodeRuns(runs) || decodeRuns(runs.reverse());
    }

    function decodeBookPhoto({data,width,height}) {
        const span = Math.ceil(Math.hypot(width,height));
        for (const direction of [0,90,-10,10,80,100,-22,22,68,112,45,135]) {
            const angle = direction * Math.PI / 180, dx = Math.cos(angle), dy = Math.sin(angle);
            for (const shift of [0,-0.1,0.1,-0.22,0.22,-0.36,0.36]) {
                const offset = Math.min(width,height) * shift;
                const x0 = width / 2 - dy * offset, y0 = height / 2 + dx * offset;
                const samples = [];
                for (let i = -span / 2; i <= span / 2; i++) {
                    const x = Math.round(x0 + dx * i), y = Math.round(y0 + dy * i);
                    if (x < 0 || x >= width || y < 0 || y >= height) continue;
                    const pos = 4 * (y * width + x);
                    samples.push((data[pos] + data[pos + 1] * 2 + data[pos + 2]) / 4);
                }
                const code = decodeScanline(samples);
                if (code) return code;
            }
        }
        return "";
    }

    async function scanPhoto(file) {
        if (!file) return "";
        if (file.size > 25 * 1024 * 1024) throw Error("照片太大。請裁切到條碼附近，或輸入 ISBN。");
        const url = host.URL.createObjectURL(file);
        try {
            const image = new host.Image();
            image.src = url;
            await image.decode();
            const ratio = Math.min(1,1600 / Math.max(image.naturalWidth,image.naturalHeight));
            const canvas = host.document.createElement("canvas");
            canvas.width = Math.max(1,Math.round(image.naturalWidth * ratio));
            canvas.height = Math.max(1,Math.round(image.naturalHeight * ratio));
            const context = canvas.getContext("2d",{willReadFrequently:true});
            if (!context) return "";
            context.fillStyle = "white";
            context.fillRect(0,0,canvas.width,canvas.height);
            context.drawImage(image,0,0,canvas.width,canvas.height);
            if (typeof host.BarcodeDetector === "function") {
                try {
                    const detector = new host.BarcodeDetector({formats:["ean_13"]});
                    const found = [...new Set((await detector.detect(canvas)).map(hit => isbn13(hit.rawValue)).filter(Boolean))];
                    if (found.length === 1) return found[0];
                    if (found.length > 1) return "";
                } catch { /* A canvas-only reader works without BarcodeDetector. */ }
            }
            return decodeBookPhoto(context.getImageData(0,0,canvas.width,canvas.height));
        } finally { host.URL.revokeObjectURL(url); }
    }

    const alreadyChecked = new Map();
    const verifiedPublicCatalog = new Map();
    let retryCatalogAt = 0;
    let pendingRefresh;
    let writing = Promise.resolve();

    function mutate(ctx,change,validateBinding) {
        const operation = writing.then(async () => {
            ctx.signal?.throwIfAborted();
            const live = normalize(ctx.state);
            await ctx.save(normalize(change(live)),validateBinding);
        });
        writing = operation.catch(() => {});
        return operation;
    }

    async function sourceRequest(endpoint,params,signal,fetcher = host.fetch) {
        signal?.throwIfAborted();
        const response = await fetcher(endpoint + "?" + new URLSearchParams(params),{
            credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000)
        });
        if (response.status === 429 && !endpoint.startsWith("https://ndlsearch.ndl.go.jp/")) {
            const delay = response.headers.get("Retry-After");
            const seconds = delay?.trim() && /^\d+$/u.test(delay) ? Number(delay) * 1000 : Date.parse(delay) - Date.now();
            retryCatalogAt = Date.now() + (seconds > 0 ? Math.min(seconds,3600000) : 60000);
        }
        if (!response.ok) throw Error("出版來源暫時無法查詢。");
        return response;
    }

    const deletedBook = record => Boolean(record?.deletedAt || record?.category === "_deleted");

    function publicationTarget(item, core = host.AnimeTrackerV11) {
        if (!item || !core || deletedBook(item.raw)) return null;
        const source = item.kind === "novel" ? core.verifiedNovelSource?.(item.raw)?.id
            : item.kind === "manga" ? core.verifiedStoredMangaProvider?.(item.raw)?.wikidataId : "";
        return sourceQid.test(source || "") ? {qid:source,kind:item.kind} : null;
    }

    function publicationTargets(items,works) {
        const sources = new Map(), keys = new Map(), itemIds = new Map(), workIds = new Map();
        const count = (map,key) => map.set(key,(map.get(key) || 0) + 1);
        const mediaId = (kind,entry) => {
            const id = entry?.id;
            return (typeof id === "string" && id.trim()) || Number.isSafeInteger(id) ? JSON.stringify([kind,String(id)]) : "";
        };
        const claims = record => new Set([record?.sourceId,record?.wikidataMangaId,
            /^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9]\d*)\/?$/u.exec(record?.sourceUrl || "")?.[1]].filter(value => sourceQid.test(value || "")));
        const workClaims = new Map();
        for (const work of Array.isArray(works) ? works : []) for (const entry of Array.isArray(work?.mediaEntries) ? work.mediaEntries : []) {
            const id = mediaId(entry?.mediaType,entry);
            if (id) count(workIds,id);
            for (const id of claims(entry)) {
                const result = workClaims.get(id) || {count:0,deleted:false};
                result.count++;
                result.deleted ||= deletedBook(work) || deletedBook(entry);
                workClaims.set(id,result);
            }
        }
        const targets = [];
        for (const item of items) {
            const target = publicationTarget(item);
            count(keys,item.key);
            const id = mediaId(item.kind,item.raw);
            if (id) count(itemIds,id);
            const candidates = claims(item.raw);
            if (target) {
                candidates.add(target.qid);
                targets.push({...target,item,id});
            }
            for (const id of candidates) count(sources,id);
        }
        return targets.filter(({qid,item,id}) => keys.get(item.key) === 1 && sources.get(qid) === 1
            && (!id || (itemIds.get(id) === 1 && (workIds.get(id) || 0) <= 1))
            && (workClaims.get(qid)?.count || 0) <= 1 && !workClaims.get(qid)?.deleted);
    }

    function preciseBookDate(value) {
        const match = /^([12]\d{3})\s*(?:年|[/.\-])\s*(\d{1,2})\s*(?:月|[/.\-])\s*(\d{1,2})\s*日?\s*$/u.exec(value.trim());
        if (!match) return "";
        try { return date(`${match[1]}-${match[2].padStart(2,"0")}-${match[3].padStart(2,"0")}`,true); }
        catch { return ""; }
    }

    function rowGrid(rows) {
        const result = [];
        for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
            const row = result[rowIndex] ||= [];
            let column = 0;
            for (const cell of rows[rowIndex]) {
                while (row[column]) column++;
                const height = Math.min(64,cell.rowSpan || 1,rows.length - rowIndex);
                const width = Math.min(24,cell.colSpan || 1);
                for (let y = rowIndex; y < rowIndex + height; y++) {
                    const mapped = result[y] ||= [];
                    for (let x = column; x < column + width; x++) mapped[x] = cell;
                }
                column += width;
            }
        }
        return result;
    }

    function publicationTable(table,reportLayout = false) {
        const grid = rowGrid(table.rows);
        const empty = reportLayout ? null : [];
        if (grid.length < 2) return empty;
        const headings = grid[0], first = grid[1];
        const volumeColumn = headings.findIndex(cell => /^(?:[卷巻冊册集]數|[卷巻冊册]数|編號)$/u.test(cell?.text.trim()));
        if (volumeColumn < 0) return empty;
        const columns = [];
        for (let index = 0; index < headings.length; index++) {
            const dateCell = first[index], codeCell = first[index + 1], publisher = headings[index];
            if (!publisher || publisher !== headings[index + 1] || !dateCell || !codeCell || dateCell === codeCell
                || !/(?:[發発]售|出版|上市)[日]期/u.test(dateCell.text) || !/ISBN/iu.test(codeCell.text)) continue;
            const hints = [publisher.text,...publisher.hints].join(" ");
            const tw = /(?:臺灣|台灣|台湾|Taiwan)/iu.test(hints);
            const jp = /(?:日本|Japan|ASCII Media Works|主婦の友|電撃文庫|講談社|集英社|小学館)/iu.test(hints);
            if (tw !== jp) columns.push({region:tw ? "TW" : "JP",publisher:publisher.text.trim(),index});
        }
        if (!columns.length) return empty;
        const result = [];
        for (const row of grid.slice(2)) {
            const rawVolume = row[volumeColumn]?.text.trim();
            if (!/^\d{1,4}$/u.test(rawVolume || "") || Number(rawVolume) < 1) continue;
            for (const {region,publisher,index} of columns) {
                const issued = preciseBookDate(row[index]?.text || "");
                if (!issued || !row[index + 1]) continue;
                for (const line of row[index + 1].text.split(/\r?\n/u)) {
                    const hit = /ISBN\s*((?:\d[\s\-‐‑‒–—−]?){9,12}[\dXx])(?:[^\d]|$)/u.exec(line);
                    const isbn = isbn13(hit?.[1]);
                    if (!isbn || /特裝|限定|豪華|BOX|套書|取消|延期|未定|撤回|中止/u.test(line)) continue;
                    const format = /電子|電子書|EPUB|e[- ]?book/iu.test(line) ? "ebook"
                        : /實體|纸|紙|印刷/u.test(line) ? "paper" : "unknown";
                    result.push({region,publisher,date:issued,isbn,format,volume:Number(rawVolume),edition:table.edition || "一般版"});
                }
            }
        }
        return reportLayout ? {rows:result} : result;
    }

    function collectWikiTables(html,kind,document = host.document) {
        // A template's contents stay inert and are never attached to the app.
        const safe = document.createElement("template");
        safe.innerHTML = html;
        const sections = [];
        const subject = kind === "novel" ? /^(?:輕小說|轻小说|小說|小说|原作小說|文庫版|文库版)$/u : /^(?:漫畫|漫画|漫畫版|漫画版)$/u;
        const other = kind === "novel" ? /漫畫|漫画|動畫|动画|廣播|廣播劇|游戏|遊戲/u : /小說|小说|動畫|动画|遊戲|游戏/u;
        const tables = [];
        for (const node of safe.content.querySelectorAll("h2,h3,h4,h5,table.wikitable")) {
            if (node.tagName !== "TABLE") {
                const level = Number(node.tagName[1]);
                sections.length = level;
                sections[level] = node.querySelector(".mw-headline")?.textContent.trim() || node.textContent.trim();
                continue;
            }
            const headings = sections.filter(Boolean);
            if (!headings.some(value => subject.test(value)) || headings.some(value => other.test(value) || /外傳|外传|番外|試閱|续篇|續篇|漫畫版|画集/u.test(value) && kind === "novel")) continue;
            // Distinct adaptations cannot inherit the main manga identification from a franchise page.
            if (kind === "manga" && headings.some(value => /外傳|外传|番外|衍生|續集|续集/u.test(value))) continue;
            const edition = headings.at(-1)?.match(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}A-Za-z]{1,14}(?:文庫|文库|愛藏|愛蔵|完全|新裝|新装|珍藏|精裝|平裝)版$/u)?.[0]
                || (/^(?:文庫|文库|愛藏|愛蔵|完全|新裝|新装|珍藏|精裝|平裝)版$/u.test(headings.at(-1) || "") ? headings.at(-1) : "一般版");
            const rows = [...node.rows].filter(row => row.closest("table") === node).map(row => [...row.cells].map(cell => {
                const hints = [...cell.querySelectorAll("img[alt],a[title]")].map(link => link.alt || link.title);
                const clone = cell.cloneNode(true);
                for (const note of clone.querySelectorAll("sup,.mw-editsection,.sortkey")) note.remove();
                for (const br of clone.querySelectorAll("br")) br.replaceWith(document.createTextNode("\n"));
                return {text:clone.textContent.trim(),hints,rowSpan:cell.rowSpan,colSpan:cell.colSpan};
            }));
            tables.push({edition,rows});
        }
        return tables;
    }

    function matchesPublicationPage(page,target) {
        return sourceQid.test(target.qid) && page?.properties?.wikibase_item === target.qid
            && Number.isSafeInteger(page.revid) && page.revid > 0 && typeof page.text === "string";
    }

    function parsePublicationResponse(payload, target, options = {}) {
        const page = payload?.parse;
        if (!matchesPublicationPage(page,target)) return null;
        const tables = (options.readTables || collectWikiTables)(page.text,target.kind);
        const layouts = tables.map(table => publicationTable(table,true)).filter(Boolean);
        if (!layouts.length) return null;
        const matches = layouts.flatMap(layout => layout.rows);
        const byEdition = new Map();
        for (const row of matches) {
            const id = JSON.stringify([row.region,row.edition,row.volume,row.format]);
            if (!byEdition.has(id)) byEdition.set(id,row);
            else if (byEdition.get(id)?.isbn !== row.isbn || byEdition.get(id)?.date !== row.date) byEdition.set(id,null);
        }
        const rows = [...byEdition.values()].filter(Boolean).sort((a,b) => a.region.localeCompare(b.region) || b.volume - a.volume);
        return normalizeCatalog({...target,revision:page.revid,checkedAt:options.now || Date.now(),rows});
    }

    async function fetchCatalog(targets,signal,fetcher) {
        // Across tabs the response that arrives last is not necessarily the latest lookup.
        const startedAt = Date.now();
        const wiki = await (await sourceRequest("https://www.wikidata.org/w/api.php",{
            action:"wbgetentities",format:"json",formatversion:2,origin:"*",props:"sitelinks|claims",sitefilter:"zhwiki",ids:targets.map(row => row.qid).join("|")
        },signal,fetcher)).json();
        if (wiki?.error || !isRecord(wiki?.entities)) throw Error("出版來源暫時無法查詢。");
        const records = [];
        let failed = false, checked = 0;
        const markChecked = qid => { alreadyChecked.set(qid,Date.now()); checked++; };
        let missing = 0;
        const markMissing = qid => { markChecked(qid); missing++; };
        for (const target of targets) {
            if (signal?.aborted) break;
            const entity = wiki?.entities?.[target.qid];
            if (entity?.id !== target.qid) { failed = true; continue; }
            const itemMissing = entity.missing === true || entity.missing === "";
            if (!itemMissing && (entity.type !== "item" || !isRecord(entity.claims))) { failed = true; continue; }
            try { await host.LibraryStudio?.observeBookSource?.(entity,startedAt); } catch {}
            if (signal?.aborted) break;
            if (itemMissing) { markMissing(target.qid); continue; }
            if (!isRecord(entity.sitelinks)) { failed = true; continue; }
            if (!Object.hasOwn(entity.sitelinks,"zhwiki")) { markMissing(target.qid); continue; }
            const page = entity.sitelinks.zhwiki?.title;
            if (typeof page !== "string" || !page.trim() || page.includes(":")) { failed = true; continue; }
            try {
                const payload = await (await sourceRequest("https://zh.wikipedia.org/w/api.php",{
                    action:"parse",format:"json",formatversion:2,origin:"*",prop:"text|revid|properties",page,variant:"zh-tw",disableeditsection:1
                },signal,fetcher)).json();
                if (payload?.error?.code === "missingtitle") { markMissing(target.qid); continue; }
                if (payload?.error || !matchesPublicationPage(payload?.parse,target)) throw Error("出版來源暫時無法查詢。");
                const record = parsePublicationResponse(payload,target);
                if (record) records.push(record);
                if (record?.rows.length) markChecked(target.qid);
                else markMissing(target.qid);
            } catch {
                if (signal?.aborted) break;
                failed = true;
                if (retryCatalogAt > Date.now()) break;
            }
        }
        return {records,failed,checked,missing};
    }

    function readPublicCatalog(value) {
        if (value?.version !== 1) return [];
        try { return records(value.records,normalizeCatalog); }
        catch { return []; }
    }

    function adoptPublicCatalog(rows) {
        let changed = false;
        for (const row of rows) {
            const previous = verifiedPublicCatalog.get(row.qid);
            if (!previous || row.revision > previous.revision || (row.revision === previous.revision && row.checkedAt > previous.checkedAt)) {
                verifiedPublicCatalog.set(row.qid,row);
                changed = true;
            }
        }
        return changed;
    }

    async function readTrustedPublicCatalog() {
        try { return adoptPublicCatalog(readPublicCatalog(await host.animeStorageVault?.get(catalogVaultKey))); }
        catch { return false; }
    }

    async function savePublicCatalog(rows) {
        const vault = host.animeStorageVault;
        if (typeof vault?.update !== "function") return adoptPublicCatalog(rows);
        try {
            const saved = await vault.update(catalogVaultKey,raw => {
                const merged = new Map(readPublicCatalog(raw).map(row => [row.qid,row]));
                for (const row of rows) {
                    const previous = merged.get(row.qid);
                    if (!previous || row.revision > previous.revision || (row.revision === previous.revision && row.checkedAt > previous.checkedAt)) merged.set(row.qid,row);
                }
                return {version:1,records:[...merged.values()]};
            });
            return adoptPublicCatalog(readPublicCatalog(saved));
        } catch { return adoptPublicCatalog(rows); }
    }

    async function refresh(ctx, focusKey = ctx.focusKey, explicit = false) {
        if (ctx.signal?.aborted) return {changed:false,failed:false,checked:0};
        if (pendingRefresh) {
            if (!explicit) return pendingRefresh;
            // A manual check can target a different book from the running background request.
            await pendingRefresh;
            return refresh(ctx,focusKey,true);
        }
        pendingRefresh = (async () => {
            const changed = await readTrustedPublicCatalog();
            const idle = {changed,failed:false,checked:0};
            if ((!explicit && ctx.autoEnabled === false) || host.navigator?.onLine === false || ctx.signal?.aborted) return idle;
            const duration = explicit ? 60000 : catalogLifetime, attempted = explicit ? 60000 : 60 * 60 * 1000;
            const batch = publicationTargets(ctx.items,ctx.works)
                .filter(target => !explicit || target.item.key === focusKey)
                .sort((a,b) => Number(b.item.key === focusKey) - Number(a.item.key === focusKey))
                .filter(target => Date.now() - (verifiedPublicCatalog.get(target.qid)?.checkedAt || 0) >= duration
                    && Date.now() - (alreadyChecked.get(target.qid) || 0) >= attempted)
                .slice(0,3).map(({qid,kind}) => ({qid,kind}));
            if (!batch.length) return idle;
            if (Date.now() < retryCatalogAt) return {...idle,failed:true};
            try {
                const result = await fetchCatalog(batch,ctx.signal,explicit ? undefined : ctx.autoFetch);
                if (ctx.signal?.aborted) return idle;
                const saved = result.records.length ? await savePublicCatalog(result.records) : false;
                return {changed:saved || changed,failed:result.failed,checked:result.checked,...(result.missing ? {missing:result.missing} : {})};
            } catch { return {...idle,failed:!ctx.signal?.aborted}; }
        })().finally(() => { pendingRefresh = null; });
        return pendingRefresh;
    }

    function parseNDL(xml, isbn, parseXML = content => new host.DOMParser().parseFromString(content,"application/xml")) {
        const document = parseXML(xml);
        if (document.getElementsByTagName("parsererror").length) return null;
        const text = (entry,tag) => entry.getElementsByTagName(tag)[0]?.textContent.trim() || "";
        for (const entry of document.getElementsByTagName("item")) {
            const ids = [...entry.getElementsByTagName("dc:identifier")];
            const matched = ids.some(value => value.getAttribute("xsi:type") === "dcndl:ISBN" && isbn13(value.textContent) === isbn);
            const title = text(entry,"title"), url = text(entry,"link");
            if (!matched || !title || !/^https:\/\/ndlsearch\.ndl\.go\.jp\/books\/[A-Za-z0-9-]+$/u.test(url)
                || text(entry,"dcndl:publicationPlace") !== "JP") continue;
            const volume = text(entry,"dcndl:volume");
            return { title,isbn,url,region:"JP",volume:/^\d{1,4}$/u.test(volume) ? Number(volume) : null,
                publisher:text(entry,"dc:publisher"), edition:text(entry,"dcndl:seriesTitle") || "一般版",source:"ndl" };
        }
        return null;
    }

    async function lookupISBN(value,state,signal) {
        const isbn = isbn13(value);
        if (!isbn) throw Error("請輸入有效的 ISBN-10 或 ISBN-13。");
        const isbns = (records,source) => records.flatMap(record => record.rows.filter(row => row.isbn === isbn)
            .map(row => ({...row,url:`https://zh.wikipedia.org/w/index.php?oldid=${record.revision}`,qid:record.qid,source})));
        const local = isbns([...verifiedPublicCatalog.values()],"wikipedia");
        if (local.length) return local;
        const unconfirmed = isbns(normalize(state).catalog,"cached");
        if (!isbn.startsWith("9784") || host.navigator?.onLine === false) return unconfirmed;
        try {
            const response = await sourceRequest("https://ndlsearch.ndl.go.jp/api/opensearch",{
                dpid:"iss-ndl-opac-national",isbn,cnt:3
            },signal);
            const book = parseNDL(await response.text(),isbn);
            return book ? [book] : unconfirmed;
        } catch (error) {
            if (signal?.aborted || !unconfirmed.length) throw error;
            return unconfirmed;
        }
    }

    // Views and unfinished forms stay in this document, separate from the stored library.
    const bookView = {page:"publication",selected:"",hadItems:false};
    const bookDrafts = new Map();
    const draftKey = (page,selected) => JSON.stringify([page,selected]);
    let draftEpoch = 0;
    function clearDrafts() {
        bookDrafts.clear();
        draftEpoch++;
    }

    function changedControl(input) {
        if (input.tagName === "SELECT") return input.selectedIndex !== Math.max(0,[...input.options].findIndex(option => option.defaultSelected));
        if (input.type === "checkbox") return input.checked !== input.defaultChecked;
        return ["INPUT","TEXTAREA"].includes(input.tagName) && input.value !== input.defaultValue;
    }

    function bookIdentity(item) {
        if (!item) return "";
        const {kind,workId,raw} = item;
        const {id,createdAt,sourceProvider,sourceId,sourceUrl,anilistMangaId,wikidataMangaId,title} = raw || {};
        return JSON.stringify([kind,workId,id,createdAt,sourceProvider,sourceId,sourceUrl,anilistMangaId,wikidataMangaId,
            sourceProvider && sourceId ? "" : title]);
    }

    function mount(root,ctx) {
        const esc = ctx.escape;
        const items = ctx.items.filter(item => item.kind === "manga" || item.kind === "novel");
        const buttons = {publication:"出版查詢", collection:"我的藏書", spending:"購書支出", bookmark:"閱讀書籤"};
        const hasItem = key => items.some(item => item.key === key);
        const identityOf = key => bookIdentity(items.find(item => item.key === key));
        const focus = hasItem(ctx.focusKey);
        let page = focus ? "publication" : bookView.page;
        const previousSelection = hasItem(bookView.selected) || bookView.selected === "" && bookView.hadItems;
        let selected = focus ? ctx.focusKey : previousSelection ? bookView.selected : items[0]?.key || "";
        let month = bookDate().slice(0,7), editing = null, isbnResult = [], lookupSequence = 0, publicationSequence = 0;
        let disposed = false;
        const epoch = draftEpoch;
        const signal = ctx.signal;
        const active = () => !disposed && !signal?.aborted && root.isConnected;
        const getItem = () => items.find(item => item.key === selected);
        const title = entry => entry.key && items.find(item => item.key === entry.key)?.title || entry.title;
        const state = () => normalize(ctx.state);
        const inputAttrs = 'type="number" min="1" max="9999" inputmode="numeric"';
        const button = (label,attrs,extra = "") => `<button class="lib-btn ${extra}" type="button" ${attrs}>${label}</button>`;
        const link = (label,url,cls = "lib-link") => `<a class="${cls}" href="${esc(url)}" ${external}>${label}</a>`;
        const option = (value,label,selectedValue) => `<option value="${esc(value)}"${value === selectedValue ? " selected" : ""}>${esc(label)}</option>`;
        const selection = selectedValue => Object.entries(regions).map(([key,label]) => option(key,label,selectedValue)).join("");
        const selectedTitle = () => getItem()?.title || "";
        const field = (label,name,value,attrs = "") => `<label>${label}<input name="${name}" value="${esc(value ?? "")}" ${attrs}></label>`;
        const queryLinks = value => {
            const q = encodeURIComponent(value);
            return `<div class="lib-actions">${link("台灣角川",`https://www.kadokawa.com.tw/search?query=${q}`)}
                ${link("國圖新書書目","https://isbn.ncl.edu.tw/NEW_ISBNNet/" )}${link("博客來",`https://search.books.com.tw/search/query/key/${q}/cat/all`)}
                ${link("日本國會圖書館",`https://ndlsearch.ndl.go.jp/search?keyword=${q}`)}</div>`;
        };
        const platformOptions = value => `<option value="">未記錄平台</option>${platforms.map(platform => option(platform,platform,value)).join("")}`;
        const detail = (label,content,open = false) => `<details class="lib-details"${open ? " open" : ""}><summary>${label}</summary><div class="lib-stack">${content}</div></details>`;

        for (const [key,draft] of bookDrafts) {
            if (draft.selected && (!hasItem(draft.selected) || identityOf(draft.selected) !== draft.anchor)) bookDrafts.delete(key);
            else for (const form of draft.forms) if (form.key && (!hasItem(form.key) || identityOf(form.key) !== form.anchor)) forgetForm(key,form.type);
        }

        const currentDraftKey = () => draftKey(page,selected);
        function formDraft(form) {
            const {booksForm:type,booksId:id,booksKey:key,booksCatalogIsbn:catalogIsbn} = form.dataset;
            const values = [...form.elements].filter(input => input.name).map(input =>
                [input.name,input.type === "checkbox" ? input.checked : input.value]);
            return {type,id,key,anchor:identityOf(key),catalogIsbn,values};
        }
        const matchesForm = (form,draft) => form?.dataset.booksId === draft.id && form.dataset.booksKey === draft.key;
        const formOf = type => root.querySelector(`[data-books-form="${type}"]`);

        function rememberDraft() {
            if (epoch !== draftEpoch) return;
            const forms = [...root.querySelectorAll("[data-books-form]")].filter(form =>
                [...form.elements].some(changedControl) || editing?.type === form.dataset.booksForm && !editing.record.id).map(formDraft);
            const key = currentDraftKey();
            if (forms.length) bookDrafts.set(key,{selected,anchor:identityOf(selected),editing,forms});
            else bookDrafts.delete(key);
        }

        function forgetForm(key,type,awaited) {
            const draft = bookDrafts.get(key);
            if (!draft) return;
            draft.forms = draft.forms.filter(form => form.type !== type || awaited && JSON.stringify(form) !== JSON.stringify(awaited));
            if (!draft.forms.length) bookDrafts.delete(key);
            else if (draft.editing?.type === type && !draft.forms.some(form => form.type === type)) draft.editing = null;
        }

        function restoreEditor() {
            editing = bookDrafts.get(currentDraftKey())?.editing || null;
            if (!editing?.record.id) return;
            const live = state()[editing.type].find(row => row.id === editing.record.id);
            if (JSON.stringify(editing.record) !== JSON.stringify(live)) {
                forgetForm(currentDraftKey(),editing.type);
                editing = null;
                ctx.toast("原本的藏書紀錄已變更。請重新開啟編輯。");
            }
        }

        function restoreFormInputs() {
            for (const draft of bookDrafts.get(currentDraftKey())?.forms || []) {
                const form = formOf(draft.type);
                if (!matchesForm(form,draft)) continue;
                if (draft.catalogIsbn) form.dataset.booksCatalogIsbn = draft.catalogIsbn;
                else delete form.dataset.booksCatalogIsbn;
                for (const [name,value] of draft.values) {
                    const input = form.elements.namedItem(name);
                    if (!input) continue;
                    if (input.type === "checkbox") input.checked = value;
                    else input.value = value;
                }
                const details = form.closest("details");
                if (details) details.open = true;
                form.querySelector("[role=status]").textContent = "已保留草稿，尚未儲存。";
            }
        }

        function goToView(nextPage,nextSelection = selected) {
            if (page === nextPage && selected === nextSelection) return false;
            rememberDraft();
            page = nextPage;
            selected = nextSelection;
            restoreEditor();
            render();
            return true;
        }

        function currentCatalog(stored = state()) {
            const target = publicationTargets(ctx.items,ctx.works).find(row => row.item.key === selected);
            if (!target) return null;
            const trusted = verifiedPublicCatalog.get(target.qid);
            if (trusted?.kind === target.kind) return {...trusted,verified:true};
            const local = stored.catalog.find(record => record.qid === target.qid && record.kind === target.kind);
            return local ? {...local,verified:false} : null;
        }

        function bookFields(initial = {},hasTitle = true) {
            return `${hasTitle ? field("書名","title",initial.title || selectedTitle(),'maxlength="250" required') : ""}
                <div class="lib-fields"><label>版本地區<select name="region">${selection(initial.region || "TW")}</select></label>
                ${field("版別","edition",initial.edition || "一般版",'maxlength="100" required')}
                ${field("冊數","volume",initial.volume,inputAttrs)}</div>`;
        }

        function copyForm(initial = {},prefilled = false) {
            const defaultAmount = initial.cents === null || initial.cents === undefined ? "" : String(initial.cents / 100);
            return `<form class="lib-form" data-books-form="copies" data-books-id="${esc(initial.id || "")}" data-books-key="${esc(initial.key ?? selected)}">
                ${prefilled ? '<p class="lib-meta">已帶入書目，尚未儲存。核對資料後點「儲存藏書」。</p>' : ""}
                ${bookFields(initial)}
                <div class="lib-fields"><label>收藏格式<select name="format">${option("paper",formats.paper,initial.format || "paper")}${option("ebook",formats.ebook,initial.format)}</select></label>
                ${field("ISBN","isbn",initial.isbn,'maxlength="36" inputmode="text"')}
                ${field("購書日期","purchasedOn",initial.purchasedOn || "",'type="date" aria-describedby="lib-purchase-hint"')}
                ${field("實付金額（台幣）","cost",defaultAmount,'inputmode="decimal" maxlength="12" aria-describedby="lib-purchase-hint"')}</div>
                <p id="lib-purchase-hint" class="lib-meta">填寫實付金額時，請一併填寫購書日期。</p>
                <div class="lib-fields"><label>電子平台<select name="platform">${platformOptions(initial.platform)}</select></label>
                ${field("書籍／平台網址","url",initial.url,'type="url"')}</div>
                <p class="lib-status" role="status"></p><div class="lib-actions">
                <button class="lib-btn lib-primary" type="submit">儲存藏書</button>
                ${button(initial.id ? "取消修改" : "取消",'data-books-cancel','lib-quiet')}</div></form>`;
        }

        function bookmarkForm(initial = {}) {
            return `<form class="lib-form" data-books-form="bookmarks" data-books-id="${esc(initial.id || "")}" data-books-key="${esc(initial.key ?? selected)}">
                ${bookFields(initial)}<div class="lib-fields">
                <label>位置類型<select name="position">${option("page","頁碼",initial.position || "page")}${option("chapter","章節",initial.position)}</select></label>
                ${field("頁碼或章節名稱","location",initial.location,'maxlength="80" required')}
                <label>電子平台<select name="platform">${platformOptions(initial.platform)}</select></label>${field("閱讀連結","url",initial.url,'type="url"')}</div>
                <label>書籤筆記<textarea name="note" maxlength="600">${esc(initial.note || "")}</textarea></label>
                <p class="lib-status" role="status"></p><div class="lib-actions"><button class="lib-btn lib-primary" type="submit">儲存書籤</button>
                ${button(initial.id ? "取消修改" : "取消",'data-books-cancel','lib-quiet')}</div></form>`;
        }

        function watchForm(initial = {}) {
            return `<form class="lib-form" data-books-form="watches" data-books-id="${esc(initial.id || "")}" data-books-key="${esc(initial.key ?? selected)}"${initial.isbn ? ` data-books-catalog-isbn="${initial.isbn}"` : ""}>
                ${initial.isbn ? `<p class="lib-meta">已填入書目出版日，ISBN ${initial.isbn}。若要追蹤預購開始，請改選提醒項目，再依出版社公告填日期。</p>` : ""}
                ${bookFields(initial)}<div class="lib-fields"><label>提醒項目<select name="event">
                ${option("release","發售",initial.event || "release")}${option("preorder","預購開始",initial.event)}</select></label>
                ${field("日期","date",initial.date,'type="date" required')}
                ${field("出版社","publisher",initial.publisher,'maxlength="100"')}
                ${field("來源網址","url",initial.url,'type="url"')}</div>
                <p class="lib-meta">預購開始請填開放預購日。預購截止與發售日請另外核對官網同一冊、同一版別的公告。</p>
                <label class="lib-check"><input type="checkbox" name="official"${initial.source === "publisher" ? " checked" : ""}><span>我已核對出版社公告上的版別和日期，加入新動態</span></label>
                <p class="lib-status" role="status"></p><div class="lib-actions"><button class="lib-btn lib-primary" type="submit">儲存提醒</button>
                ${button("取消",'data-books-cancel','lib-quiet')}</div></form>`;
        }

        const bookLabel = row => `${regions[row.region]}・${esc(row.edition)}${row.volume ? `・第 ${row.volume} 冊` : ""}`;
        const recordActions = (type,row) => `<div class="lib-actions">
            ${button("修改",`data-books-edit="${type}" data-books-id="${esc(row.id)}"`,'lib-small')}
            ${button("刪除",`data-books-remove="${type}" data-books-id="${esc(row.id)}"`,'lib-small lib-danger')}</div>`;

        function watchRows(stored) {
            const rows = [...stored.watches].sort((a,b) => a.date.localeCompare(b.date));
            return rows.length ? `<div class="lib-grid">${rows.map(row => `<article class="lib-card"><div class="lib-row"><div class="lib-grow"><h4>${esc(title(row))}</h4>
                <p>${bookLabel(row)}</p><p><time datetime="${row.date}">${row.date}</time> ${row.event === "preorder" ? "預購開始" : "發售"}</p>
                <p class="lib-meta">${sources[row.source]}${row.publisher ? `・${esc(row.publisher)}` : ""}${row.url ? `・${link("來源",row.url)}` : ""}</p></div></div>
                ${recordActions("watches",row)}</article>`).join("")}</div>` : '<p class="lib-empty">尚未追蹤發售或預購。</p>';
        }

        function nextTaiwanVolumes(nearby) {
            const nextByEdition = new Map();
            for (const row of nearby) {
                const key = JSON.stringify([row.edition,row.format]);
                if (!nextByEdition.has(key)) nextByEdition.set(key,row);
            }
            return [...nextByEdition.values()];
        }

        function publisherDiscovery(catalog,nearby) {
            const matched = knownPublisherSites(catalog);
            const siteLinks = sites => `<div class="lib-actions">${[...sites].map(site => link(`${site.name}・${site.section}`,site.url)).join("")}</div>`;
            const otherSites = publisherSites.filter(site => !matched.has(site));
            const volumes = nearby.map(row => `<div class="lib-row"><div class="lib-grow"><strong>${bookLabel(row)}・${formats[row.format]}</strong>
                <p class="lib-meta">書目預定出版 <time datetime="${row.date}">${row.date}</time>・ISBN ${row.isbn}</p></div>
                ${button("追蹤發售",`data-books-watch-publication="${row.isbn}"`,'lib-small')}</div>`).join("");
            return `<article class="lib-card lib-stack"><h4>出版社新書與預購</h4>
                ${volumes || '<p class="lib-meta">目前沒有近期可核對的台版出版日期。</p>'}
                ${matched.size ? siteLinks(matched) : ""}
                ${otherSites.length ? detail(matched.size ? "其他出版社" : "查出版社公告",siteLinks(otherSites)) : ""}
                <p class="lib-meta">出版日來自書目。開啟出版社公告可核對預購開始、截止和實際發售。</p>
                <div class="lib-actions">${button("新增預購提醒",'data-books-new-preorder','lib-small')}</div></article>`;
        }

        function knownPublisherSites(catalog) {
            return new Set(catalog?.verified ? datedVolumes(catalog,"TW").map(row => publisherSite(row.publisher)).filter(Boolean) : []);
        }

        function editionCard(region,catalog,today,knownJapanese,additionalTracks) {
            const rows = catalog ? datedVolumes(catalog,region) : [];
            const latest = new Map();
            for (const row of rows) {
                if (row.date <= today && row.volume > (latest.get(row.edition) || 0)) latest.set(row.edition,row.volume);
            }
            const action = row => catalog.verified ? button("填入藏書",`data-books-use-publication="${row.isbn}" data-books-region="${region}"`,'lib-small') : "";
            const dateAndISBN = (row,label) => `${label} <time datetime="${row.date}">${row.date}</time>・<span class="lib-book-isbn">ISBN ${row.isbn}</span>`;
            const lead = [...latest].map(([edition,volume]) => {
                const variants = rows.filter(row => row.edition === edition && row.volume === volume && row.date <= today);
                const issue = `第 ${volume} 冊`;
                return `<div class="lib-book-release lib-row"><div class="lib-grow"><h5><strong>${issue}</strong></h5>
                    <p class="lib-book-edition-label">${esc(edition)}</p>
                    ${variants.map(row => `<div class="lib-book-edition-meta"><div class="lib-grow">
                        <p class="lib-book-edition-format">${formats[row.format]}${row.publisher ? `・${esc(row.publisher)}` : ""}</p>
                        <p class="lib-meta">${dateAndISBN(row,"書目出版日")}</p></div>${action(row)}
                        ${region === "TW" && additionalTracks.has(row.isbn) ? button("追蹤發售",`data-books-watch-publication="${row.isbn}"`,'lib-small') : ""}</div>`).join("")}</div></div>`;
            }).join("");
            const previous = rows.filter(row => row.date > today || latest.get(row.edition) !== row.volume);
            const entries = previous.map(row => `<div class="lib-row"><div class="lib-grow"><strong>第 ${row.volume} 冊</strong>・${esc(row.edition)}・${formats[row.format]}
                <p class="lib-meta">${dateAndISBN(row,row.date > today ? "書目預定出版" : "書目出版日")}</p></div>
                <div class="lib-actions">${action(row)}${region === "TW" && additionalTracks.has(row.isbn) ? button("追蹤發售",`data-books-watch-publication="${row.isbn}"`,'lib-small') : ""}</div></div>`).join("");
            const fallback = region === "JP" && knownJapanese ? `<p>輕小說書架來源已出 ${knownJapanese} 冊</p>` : '<p class="lib-empty">尚無可核對的已出版冊數。</p>';
            return `<article class="lib-card lib-book-edition"><h4>${regions[region]}</h4>${lead || fallback}${entries ? detail(lead ? "其他卷冊" : "逐冊資料",entries) : ""}</article>`;
        }

        function publicationResults() {
            const stored = state(), catalog = currentCatalog(stored), item = getItem(), target = publicationTarget(item);
            const knownJapanese = item?.kind === "novel" && Number.isSafeInteger(item.published) && item.published > 0 ? item.published : null;
            if (!item) return `<p class="lib-empty">可先選擇書架作品，或使用 ISBN 查詢。</p>${publisherDiscovery(null,[])}`;
            const today = bookDate();
            const upcoming = upcomingTaiwanVolumes(catalog);
            const prominent = nextTaiwanVolumes(upcoming.filter(row => row.date > today));
            const additionalTracks = new Set(upcoming.filter(row => !prominent.includes(row)).map(row => row.isbn));
            const provenance = catalog?.verified ? `・核對於 ${bookDate(catalog.checkedAt)}${Date.now() - catalog.checkedAt > newsLifetime ? "・資料較舊" : ""}` : "・待重新核對的快取";
            const source = catalog ? `<p class="lib-meta lib-book-edition-source">${link("中文維基百科固定修訂",`https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`)}${provenance}</p>` : "";
            const targetConflict = target && !publicationTargets(ctx.items,ctx.works).some(row => row.item.key === selected);
            const diagnostic = catalog ? "" : targetConflict ? '<p class="lib-meta">此作品的來源紀錄有重複或衝突，尚未核對出版書目。</p>'
                : !target ? '<p class="lib-meta">此作品缺少可核對的來源身分。</p>' : "";
            return `<div class="lib-grid lib-book-editions">${Object.keys(regions).map(region => editionCard(region,catalog,today,knownJapanese,additionalTracks)).join("")}</div>
                ${source}${publisherDiscovery(catalog,prominent)}${diagnostic}${detail("其他書目查詢",queryLinks(item.title))}`;
        }

        function lookupMarkup() {
            return `<form class="lib-form" data-books-isbn-form><div class="lib-search">${field("ISBN-10 或 ISBN-13","isbn","",'maxlength="36" inputmode="text" required')}
                <button class="lib-btn lib-primary" type="submit">查書</button></div><div class="lib-actions">
                ${button("拍條碼",'data-books-photo="camera"','lib-small')}${button("選條碼照片",'data-books-photo="photo"','lib-small')}
                <input data-books-image="camera" type="file" accept="image/*" capture="environment" hidden>
                <input data-books-image="photo" type="file" accept="image/*" hidden></div>
                <p class="lib-meta">日版 ISBN 由 ${link("NDL Search API", "https://ndlsearch.ndl.go.jp/en/help/api")} 提供。</p>
                <p class="lib-status" data-books-isbn-status role="status"></p><div data-books-isbn-result></div></form>`;
        }

        function publicationPage(stored) {
            return `<section class="lib-section"><header class="lib-head"><h3>出版查詢</h3>${button("重新核對",'data-books-refresh','lib-quiet')}</header>
                <div class="lib-stack" data-books-editions>${publicationResults()}</div><p role="status" class="lib-status" data-books-publication-status></p>
                ${detail("用 ISBN 查書或掃條碼",lookupMarkup())}</section>
                <section class="lib-section"><header class="lib-head"><h3>發售與預購提醒</h3></header>
                ${detail(editing?.type === "watches" && editing.record.id ? "修改提醒" : "新增提醒",watchForm(editing?.type === "watches" ? editing.record : {}),editing?.type === "watches")}
                ${watchRows(stored)}</section>`;
        }

        // Keep large targets readable without listing thousands of volumes by default.
        function gapSummary(numbers,complete="已集齊目標冊數") {
            if (!numbers.length) return complete;
            if (numbers.length<=8) return "缺 "+numbers.join("、")+" 冊";
            return "共缺 "+numbers.length+" 冊，從第 "+numbers[0]+" 冊起";
        }
        function gapReport(numbers,complete) {
            const summary = gapSummary(numbers,complete);
            return numbers.length<=8 ? `<p>${summary}</p>` :
                detail(summary+" · 展開冊號",`<p>缺 ${numbers.join("、")} 冊</p>`);
        }

        function collectionPage(stored) {
            const rows = [...stored.copies].sort((a,b) => title(a).localeCompare(title(b),"zh-Hant") || (a.volume || 0) - (b.volume || 0));
            const ranges = stored.ranges.filter(row => !selected || row.key === selected);
            const gapReports = ranges.map(range => {
                const numbers = missingVolumes(range,stored.copies);
                return `<p><strong>${esc(title(range))}・${bookLabel(range)}</strong>・目標 ${range.through} 冊</p>${gapReport(numbers)}
                    ${recordActions("ranges",range)}`;
            }).join("");
            const sourceVolumes = new Map();
            const catalog = currentCatalog(stored);
            for (const copy of catalog?.verified ? catalog.rows : []) {
                const group = {...copy,key:selected,title:selectedTitle()};
                if (copy.format !== "paper" || copy.date > bookDate() || ranges.some(row => sameEdition(row,group))) continue;
                const id = JSON.stringify([copy.region,copy.edition]);
                if (!sourceVolumes.has(id)) sourceVolumes.set(id,{group,volumes:[]});
                sourceVolumes.get(id).volumes.push(copy.volume);
            }
            const catalogGaps = [...sourceVolumes.values()].map(({group,volumes}) => {
                const numbers = missingVolumes(group,stored.copies,volumes);
                return `<p><strong>${regions[group.region]}・${esc(group.edition)}</strong>・依已核對的紙本書目</p>
                    ${gapReport(numbers,"已擁有書目所列紙本冊數")}`;
            }).join("");
            const range = editing?.type === "ranges" ? editing.record : {};
            const rangeForm = `<p class="lib-meta">依版別與目標冊數，比對你已收藏的實體書。</p><form class="lib-form" data-books-form="ranges" data-books-id="${esc(range.id || "")}" data-books-key="${esc(range.key ?? selected)}">
                ${field("書名","title",range.title || selectedTitle(),'maxlength="250" required')}
                <div class="lib-fields"><label>版本地區<select name="region">${selection(range.region || "TW")}</select></label>
                ${field("版別","edition",range.edition || "一般版",'maxlength="100" required')}
                ${field("從第 1 冊追蹤至","through",range.through,`${inputAttrs} required`)}</div><p class="lib-status" role="status"></p>
                <div class="lib-actions"><button class="lib-btn lib-primary" type="submit">儲存集數目標</button>${button(range.id ? "取消修改" : "取消",'data-books-cancel','lib-quiet')}</div></form>`;
            const copy = editing?.type === "copies" ? editing : null;
            return `<section class="lib-section"><header class="lib-head"><h3>我的藏書</h3><span class="lib-counter">${rows.length} 筆</span></header>
                ${detail(copy?.record.id ? "編輯藏書" : copy?.prefilled ? "確認帶入的藏書資料" : "新增實體書或電子書",copyForm(copy?.record,copy?.prefilled),Boolean(copy))}
                ${detail("設定缺冊目標",rangeForm,editing?.type === "ranges")}
                ${catalogGaps || ""}${gapReports || ""}
                ${rows.length ? `<div class="lib-grid">${rows.map(row => `<article class="lib-card"><div class="lib-row"><div class="lib-grow">
                    <h4>${esc(title(row))}</h4><p>${bookLabel(row)}・${formats[row.format]}</p><p class="lib-meta">${row.isbn ? `ISBN ${row.isbn}` : ""}
                    ${row.platform ? `・${esc(row.platform)}` : ""}${row.url ? `・${link("開啟書籍",row.url)}` : ""}</p></div></div>${recordActions("copies",row)}</article>`).join("")}</div>` : '<p class="lib-empty">還沒有記錄藏書。</p>'}
                </section>`;
        }

        function spendingPage(stored) {
            const purchases = stored.copies.filter(row => row.purchasedOn.slice(0,7) === month && row.cents !== null);
            const summary = monthlySpending(purchases,month);
            return `<section class="lib-section"><header class="lib-head"><h3>購書支出</h3>
                ${button("記一筆支出","data-books-purchase","lib-primary")}</header>
                <p class="lib-meta">支出來自「我的藏書」的購書日期與實付金額。已收藏的書可直接編輯原紀錄。</p><div class="lib-form">
                <label>購書月份<input type="month" value="${esc(month)}" data-books-month></label></div>
                <div class="lib-metrics"><div><strong>${esc(money.format(summary.cents / 100))}</strong><span>當月台幣實付</span></div>
                <div><strong>${summary.count}</strong><span>有金額的紀錄</span></div></div>
                ${purchases.length ? `<div class="lib-list">${purchases.sort((a,b) => b.purchasedOn.localeCompare(a.purchasedOn)).map(row => `<article class="lib-card lib-row"><div class="lib-grow">
                    <h4>${esc(title(row))}</h4><p class="lib-meta">${row.purchasedOn}・${bookLabel(row)}</p></div><strong>${esc(money.format(row.cents / 100))}</strong></article>`).join("")}</div>`
                    : '<p class="lib-empty">這個月份沒有購書金額紀錄。</p>'}</section>`;
        }

        function bookmarkPage(stored) {
            return `<section class="lib-section"><header class="lib-head"><h3>閱讀書籤</h3></header>
                ${detail(editing?.type === "bookmarks" ? "修改書籤" : "新增頁碼或章節書籤",bookmarkForm(editing?.type === "bookmarks" ? editing.record : {}),editing?.type === "bookmarks")}
                ${stored.bookmarks.length ? `<div class="lib-grid">${stored.bookmarks.map(row => `<article class="lib-card"><h4>${esc(title(row))}</h4>
                    <p>${bookLabel(row)}・${row.position === "page" ? `第 ${esc(row.location)} 頁` : `章節 ${esc(row.location)}`}</p>
                    ${row.note ? `<p class="lib-meta">${esc(row.note)}</p>` : ""}${row.url ? link(esc(row.platform || "開啟閱讀連結"),row.url) : ""}
                    ${recordActions("bookmarks",row)}</article>`).join("")}</div>` : '<p class="lib-empty">還沒有閱讀書籤。</p>'}</section>`;
        }

        function render() {
            if (!active()) return;
            Object.assign(bookView,{page,selected,hadItems:items.length > 0});
            const stored = state();
            root.innerHTML = `<nav class="lib-switch" aria-label="藏書工具">${Object.entries(buttons).map(([key,label]) =>
                button(label,`data-books-page="${key}" aria-pressed="${page === key}"`)).join("")}</nav>
                ${page === "spending" ? "" : `<div class="lib-form"><label>書架作品<select data-books-item>
                    ${option("","其他書籍／直接輸入",selected)}${items.map(item => option(item.key,item.title,selected)).join("")}</select></label></div>`}
                ${page === "publication" ? publicationPage(stored) : page === "collection" ? collectionPage(stored)
                    : page === "spending" ? spendingPage(stored) : bookmarkPage(stored)}`;
            restoreFormInputs();
            const copies = formOf("copies");
            if (copies) purchaseHint(copies);
        }

        // A floating confirmation can cover the next action on shorter phones.
        // Keep the receipt in this view only, directly below the book navigation.
        function receipt(message,paidMonth) {
            const node = host.document.createElement("div");
            node.className = "lib-row lib-receipt";
            node.tabIndex = -1;
            node.setAttribute("role","status");
            node.textContent = message;
            if (paidMonth) {
                month = paidMonth;
                node.insertAdjacentHTML("beforeend",button("查看支出","data-books-receipt","lib-quiet"));
            }
            root.querySelector(".lib-switch").after(node);
            node.focus({preventScroll:true});
            node.scrollIntoView({block:"nearest"});
        }

        async function refreshVisible(explicit = false) {
            if (!active() || page !== "publication" || !getItem()) return;
            const item = getItem(), status = root.querySelector("[data-books-publication-status]");
            const attempt = ++publicationSequence;
            if (explicit && status) status.textContent = "核對出版資料中…";
            const result = await refresh(ctx,item.key,explicit);
            if (!active() || page !== "publication" || item.key !== selected || publicationSequence !== attempt) return;
            const area = root.querySelector("[data-books-editions]");
            if (area && result.changed) area.innerHTML = publicationResults();
            if (!status?.isConnected) return;
            const catalog = currentCatalog();
            const cached = catalog?.verified && catalog.rows.length > 0;
            if (result.failed) {
                status.textContent = cached ? "出版來源暫時未回應，仍顯示上次核對的資料。" : "出版來源暫時未回應，請稍後再試。";
            } else if (explicit) {
                status.textContent = host.navigator?.onLine === false ? (cached ? "目前離線，顯示上次核對的資料。" : "目前離線，沒有已核對的書目快取。")
                    : result.missing ? (cached ? "此次查無可核對的出版書目，請參考上次資料。" : "此次查無可核對的出版書目。")
                        : result.changed && result.checked ? "已更新可用的出版書目。"
                        : cached ? "目前顯示上次核對的資料。" : "此次未能確認可用的出版書目。";
            } else status.textContent = "";
        }

        function focusWatchDraft() {
            const details = root.querySelector('[data-books-form="watches"]')?.closest("details");
            if (details) {
                details.open = true;
                details.querySelector("summary")?.focus();
            }
        }

        function hasWatchDraftChanges() {
            const form = root.querySelector('[data-books-form="watches"]');
            const dirty = [...(form?.elements || [])].some(changedControl);
            if (dirty) {
                form.querySelector("[role=status]").textContent = "已保留提醒草稿。請先儲存或取消，再帶入其他資料。";
                focusWatchDraft();
            }
            return dirty;
        }

        function editFromPublication(isbn,region) {
            const catalog = currentCatalog();
            const row = catalog?.verified && datedVolumes(catalog,region).find(row => row.isbn === isbn);
            if (!row || !getItem() || hasWatchDraftChanges()) return;
            prefillCopy({key:selected,title:selectedTitle(),...row,
                format:row.format === "ebook" ? "ebook" : "paper",url:`https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`});
        }

        function focusForm(type,message) {
            const form = formOf(type);
            if (!form) return;
            if (message) form.querySelector("[role=status]").textContent = message;
            const details = form.closest("details");
            if (details) {
                details.open = true;
                details.querySelector("summary")?.focus();
            }
        }

        function prefillCopy(record) {
            goToView("collection");
            const pending = bookDrafts.get(currentDraftKey())?.forms.find(form => form.type === "copies" || form.type === editing?.type);
            if (pending) {
                focusForm(pending.type,"已保留原本的草稿。可先儲存或取消，再填入書目。");
                return;
            }
            editing = {type:"copies",record,prefilled:true};
            render();
            focusForm("copies");
        }

        function editWatchDraft(record) {
            if (hasWatchDraftChanges()) return;
            forgetForm(currentDraftKey(),"watches");
            editing = {type:"watches",record:{key:selected,title:selectedTitle(),region:"TW",...record}};
            render();
            focusWatchDraft();
        }

        function watchFromPublication(isbn) {
            const catalog = currentCatalog();
            const row = upcomingTaiwanVolumes(catalog).find(volume => volume.isbn === isbn);
            if (!row || !getItem()) return;
            editWatchDraft({edition:row.edition,volume:row.volume,isbn:row.isbn,date:row.date,publisher:row.publisher,event:"release",
                url:`https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`});
        }

        function showISBNResults(form,isbn,results) {
            const area = form.querySelector("[data-books-isbn-result]");
            if (!area) return;
            isbnResult = results;
            area.innerHTML = results.length ? `<div class="lib-list">${results.map((row,index) => `<article class="lib-card">
                <h4>${esc(row.title || `${regions[row.region]} 第 ${row.volume} 冊`)}</h4>
                <p>${bookLabel(row)}・ISBN ${row.isbn}</p><p class="lib-meta">${esc(row.publisher || "")}${row.date ? `・書目日期 ${row.date}` : ""}
                ・${link(sources[row.source],row.url)}</p>
                ${button("填入藏書",`data-books-use-isbn="${index}"`,'lib-small')}</article>`).join("")}</div>`
                : `<p class="lib-empty">ISBN ${isbn} 有效，內建書目未找到對應版本。</p>${queryLinks(isbn)}`;
        }

        async function runLookup(form) {
            const input = form.elements.isbn, status = form.querySelector("[data-books-isbn-status]");
            const isbn = isbn13(input.value);
            const attempt = ++lookupSequence;
            if (!isbn) {
                status.textContent = "請輸入通過校驗的 ISBN-10 或 ISBN-13。";
                form.querySelector("[data-books-isbn-result]").innerHTML = "";
                return;
            }
            input.value = isbn;
            status.textContent = "查詢書目中…";
            try {
                if (pendingRefresh) await pendingRefresh;
                const results = await lookupISBN(isbn,ctx.state,signal);
                if (!active() || !form.isConnected || lookupSequence !== attempt || isbn13(input.value) !== isbn) return;
                status.textContent = results.some(row => row.source === "cached") ? "找到同 ISBN 的快取，尚未重新核對。"
                    : results.length ? "找到相同 ISBN 的書目。" : "";
                showISBNResults(form,isbn,results);
            } catch {
                if (!active() || !form.isConnected || lookupSequence !== attempt) return;
                status.textContent = "書目來源暫時無法查詢。";
                showISBNResults(form,isbn,[]);
            }
        }

        async function saveForm(form) {
            const list = form.dataset.booksForm;
            const data = new host.FormData(form);
            const status = form.querySelector("[role=status]");
            const id = form.dataset.booksId || host.crypto.randomUUID();
            const values = Object.fromEntries(data);
            const view = currentDraftKey(), submitted = formDraft(form);
            const controls = [...form.elements];
            const initial = editing?.type === list && editing.record.id === id ? editing.record : null;
            const numberOrNull = value => value ? Number(value) : null;
            try {
                const isbn = form.dataset.booksCatalogIsbn;
                if (isbn && values.event === "preorder") throw Error("請依出版社公告重新填寫預購開始日期。");
                if (isbn && editing?.record.url === values.url) {
                    const catalog = currentCatalog();
                    const published = upcomingTaiwanVolumes(catalog).find(volume => volume.isbn === isbn);
                    if (!published || values.url !== `https://zh.wikipedia.org/w/index.php?oldid=${catalog.revision}`) {
                        throw Error("書目已更新或逾期。請重新核對出版資料，或改用手動來源。");
                    }
                }
                const base = {id,key:form.dataset.booksKey,title:values.title,region:values.region,edition:values.edition,
                    volume:numberOrNull(values.volume)};
                const cents = list === "copies" ? priceInCents(values.cost) : null;
                if (list === "copies" && !purchaseHint(form,"submit")) return;
                const row = list === "copies" ? normalizeCopy({...base,format:values.format,isbn:values.isbn,
                    purchasedOn:values.purchasedOn,cents,platform:values.platform,url:values.url})
                    : list === "watches" ? normalizeWatch({...base,event:values.event,date:values.date,publisher:values.publisher,
                        url:values.url,source:data.has("official") ? "publisher" : "personal"})
                        : list === "ranges" ? normalizeRange({...base,through:Number(values.through)})
                            : normalizeBookmark({...base,position:values.position,location:values.location,note:values.note,
                                platform:values.platform,url:values.url});
                rememberDraft();
                controls.forEach(control => control.disabled = true);
                const validateBinding = () => {
                    if (epoch !== draftEpoch) throw Error("書房已還原。請重新開啟藏書再試。");
                    if (submitted.key && bookIdentity(ctx.currentBookItem?.(submitted.key)) !== submitted.anchor) {
                        throw Error("這筆書架作品已變更。已保留草稿，請離開書房後重新核對。");
                    }
                };
                await mutate(ctx,stored => {
                    validateBinding();
                    const previous = stored[list].find(item => item.id === id);
                    if (initial && JSON.stringify(initial) !== JSON.stringify(previous)) throw Error("這筆紀錄已變更，請重新開啟再試。");
                    const duplicate = !initial && list === "copies" && row.isbn && stored.copies.some(copy =>
                        copy.isbn === row.isbn && sameEdition(copy,row) && copy.format === row.format && copy.purchasedOn === row.purchasedOn);
                    if (duplicate) throw Error("相同 ISBN、版別與購買日期已有紀錄。");
                    return {...stored,[list]:previous ? stored[list].map(item => item.id === id ? row : item) : [...stored[list],row]};
                },submitted.key ? validateBinding : undefined);
                if (active() && form.isConnected) rememberDraft();
                if (epoch === draftEpoch) forgetForm(view,list,submitted);
                if (!active() || !form.isConnected) return;
                if (editing?.type === list) editing = null;
                render();
                if (list === "copies" && row.cents !== null) {
                    receipt("已記錄 " + money.format(row.cents / 100) + " 支出",row.purchasedOn.slice(0,7));
                } else if (list === "ranges") {
                    receipt("已儲存缺冊目標 · "+gapSummary(missingVolumes(row,state().copies)));
                } else receipt(({copies:"已儲存藏書",bookmarks:"已儲存書籤",watches:"已儲存提醒"})[list]);
            } catch (error) {
                if (status.isConnected) status.textContent = error.message || "儲存未完成，請稍後再試。";
            } finally { controls.forEach(control => control.disabled = false); }
        }

        async function removeRecord(list,id) {
            const row = state()[list].find(item => item.id === id);
            if (!row || !host.confirm(`刪除「${title(row)}」這筆紀錄？`)) return;
            try {
                await mutate(ctx,stored => {
                    const fresh = stored[list].find(item => item.id === id);
                    if (JSON.stringify(fresh) !== JSON.stringify(row)) throw Error("這筆紀錄已變更，請重新確認。");
                    return {...stored,[list]:stored[list].filter(item => item.id !== id)};
                });
                if (active()) {
                    rememberDraft();
                    if (editing?.type === list && editing.record.id === id) {
                        forgetForm(currentDraftKey(),list);
                        editing = null;
                    }
                    render();
                    receipt("已刪除紀錄");
                }
            } catch (error) { if (active()) ctx.toast(error.message || "刪除未完成。"); }
        }

        function onClick(event) {
            const target = event.target.closest("button");
            if (!target) return;
            const data = target.dataset;
            if (data.booksPurchase !== undefined) {
                goToView("collection");
                // The existing form restores any pending edit and keeps one ID per purchase.
                focusForm("copies");
            } else if (data.booksPage || data.booksReceipt !== undefined) {
                if (!goToView(data.booksPage || "spending")) return;
                root.querySelector(`[data-books-page="${page}"]`)?.focus();
                void refreshVisible();
            } else if (data.booksRefresh !== undefined) {
                void refreshVisible(true);
            } else if (data.booksPhoto) {
                root.querySelector(`[data-books-image="${data.booksPhoto}"]`)?.click();
            } else if (data.booksUsePublication) {
                editFromPublication(data.booksUsePublication,data.booksRegion);
            } else if (data.booksWatchPublication) {
                watchFromPublication(data.booksWatchPublication);
            } else if (data.booksNewPreorder !== undefined) {
                const sites = [...knownPublisherSites(currentCatalog())];
                editWatchDraft({event:"preorder",publisher:sites.length === 1 ? sites[0].name : ""});
            } else if (data.booksUseIsbn !== undefined) {
                const record = isbnResult[Number(data.booksUseIsbn)];
                if (!record || hasWatchDraftChanges()) return;
                const item = record.source === "wikipedia" && record.qid && publicationTargets(ctx.items,ctx.works).find(row => row.qid === record.qid)?.item;
                prefillCopy({...record,title:record.title || item?.title || "",key:item?.key || "",
                    format:record.format === "ebook" ? "ebook" : "paper"});
            } else if (data.booksEdit) {
                const record = state()[data.booksEdit]?.find(row => row.id === data.booksId);
                if (!record) return;
                rememberDraft();
                const pending = bookDrafts.get(currentDraftKey())?.forms.find(form =>
                    form.type === data.booksEdit || form.type === editing?.type);
                if (pending) {
                    const sameRecord = pending.type === data.booksEdit && pending.id === record.id;
                    focusForm(pending.type,sameRecord ? "" : "已保留原本的草稿。請先儲存或取消，再編輯另一筆紀錄。");
                    return;
                }
                editing = {type:data.booksEdit,record};
                render();
                root.querySelector(`[data-books-form="${data.booksEdit}"] input`)?.focus();
            } else if (data.booksRemove) {
                void removeRecord(data.booksRemove,data.booksId);
            } else if (data.booksCancel !== undefined) {
                const type = target.closest("[data-books-form]")?.dataset.booksForm;
                if (!type) return;
                rememberDraft();
                forgetForm(currentDraftKey(),type);
                if (editing?.type === type) editing = null;
                render();
            }
        }

        async function onChange(event) {
            const input = event.target, data = input.dataset;
            if (data.booksItem !== undefined) {
                if (!goToView(page,input.value)) return;
                root.querySelector("[data-books-item]")?.focus();
                void refreshVisible();
            } else if (data.booksMonth !== undefined) {
                if (/^\d{4}-\d{2}$/u.test(input.value)) month = input.value;
                render();
            } else if (input.name === "event" && input.value === "preorder" && input.form?.dataset.booksCatalogIsbn) {
                const form = input.form;
                form.elements.date.value = "";
                if (form.elements.url.value === editing?.record.url) form.elements.url.value = "";
                form.elements.official.checked = false;
                delete form.dataset.booksCatalogIsbn;
            } else if (data.booksImage !== undefined) {
                const file = input.files[0], form = input.closest("form");
                if (!file) return;
                input.value = "";
                const status = form.querySelector("[data-books-isbn-status]");
                const attempt = ++lookupSequence;
                status.textContent = "正在辨識條碼照片…";
                try {
                    const isbn = await scanPhoto(file);
                    if (!active() || !form.isConnected || lookupSequence !== attempt) return;
                    if (isbn) {
                        form.elements.isbn.value = isbn;
                        await runLookup(form);
                    } else status.textContent = "未辨識到書籍條碼。請平拍完整條碼，或直接輸入 ISBN。";
                } catch (error) {
                    if (active() && form.isConnected && lookupSequence === attempt) status.textContent = error.message || "無法讀取照片。";
                }
            }
        }

        function purchaseHint(form,reason = "") {
            const input = form.elements.namedItem("purchasedOn");
            const required = Boolean(form.elements.namedItem("cost").value.trim());
            const hint = form.querySelector("#lib-purchase-hint");
            input.setAttribute("aria-required",String(required));
            // A segmented date can have an empty value while a partially edited segment is invalid.
            let incomplete = input.validity.badInput;
            if (input.value) {
                try { date(input.value,true); }
                catch { incomplete = true; }
            }
            const valid = !incomplete && (!required || Boolean(input.value));
            const submitted = reason === "invalid" || reason === "submit";
            const warn = !valid && (submitted || reason === "purchasedOn" || input.hasAttribute("aria-invalid"));
            hint.classList.toggle("lib-alert",warn);
            hint.textContent = warn && incomplete && !required ? "請輸入完整的購書日期，或清空日期欄。" :
                "填寫實付金額時，請一併填寫購書日期。";
            if (warn) input.setAttribute("aria-invalid","true");
            else input.removeAttribute("aria-invalid");
            if (warn && submitted) {
                form.querySelector("[role=status]").textContent = "";
                input.focus({preventScroll:true});
                input.scrollIntoView({block:"center",behavior:"instant"});
            }
            return valid;
        }

        function updatePurchaseHint(event) {
            const {name,form} = event.target;
            if (form?.dataset.booksForm !== "copies" || !["cost","purchasedOn"].includes(name)) return;
            if (event.type === "invalid" && name !== "purchasedOn") return;
            purchaseHint(form,event.type === "invalid" ? "invalid" : name);
        }

        function onSubmit(event) {
            const form = event.target;
            if (form.matches("[data-books-isbn-form]")) { event.preventDefault(); void runLookup(form); }
            else if (form.matches("[data-books-form]")) { event.preventDefault(); void saveForm(form); }
        }

        root.addEventListener("click",onClick);
        root.addEventListener("change",onChange);
        root.addEventListener("input",updatePurchaseHint);
        // Native constraint validation may stop a submission before submit. invalid does not bubble.
        root.addEventListener("invalid",updatePurchaseHint,true);
        root.addEventListener("submit",onSubmit);
        restoreEditor();
        render();
        void refreshVisible();
        return () => {
            rememberDraft();
            disposed = true;
            root.removeEventListener("click",onClick);
            root.removeEventListener("change",onChange);
            root.removeEventListener("input",updatePurchaseHint);
            root.removeEventListener("invalid",updatePurchaseHint,true);
            root.removeEventListener("submit",onSubmit);
        };
    }

    function editingBooks(panel) {
        if ([...bookDrafts.values()].some(draft=>draft.forms?.some(form=>form.id))) return true;
        return Boolean(panel && [...panel.querySelectorAll("[data-books-form]")].some(form =>
            form.dataset.booksId || [...form.elements].some(changedControl)));
    }

    return {mount,clearDrafts,editingBooks,normalize,withoutCatalog,updates,publicationSummaries,readTrustedPublicCatalog,refresh,isbn13,monthlySpending,missingVolumes,decodeScanline,decodeBookPhoto,scanPhoto,
        preciseBookDate,publicationTable,parsePublicationResponse,parseNDL,lookupISBN};
});
