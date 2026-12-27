(function (root, factory) {
    const api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.LibraryExplore = api;
})(globalThis, function (platform) {
    "use strict";

    const BGM = "https://api.bgm.tv";
    const WIKI = "https://www.wikidata.org/w/api.php";
    const DAY = 86400000;
    const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
    const GROUPS = [
        { label: "閱讀", kinds: ["webtoon", "webnovel"] },
        { label: "遊戲", kinds: ["visualNovel", "game"] },
        { label: "人物與公司", kinds: ["voice", "studio"] },
        { label: "周邊與地點", kinds: ["merchandise", "place"] }
    ];
    const READING = { planned: "想讀", active: "追讀中", paused: "暫停", done: "已讀完" };
    const PLAYING = { planned: "想玩", active: "遊玩中", paused: "暫停", done: "已完成" };
    const FOLLOWING = { active: "追蹤中", paused: "暫停追蹤" };
    const KINDS = {
        webtoon: { label: "韓國網漫", placeholder: "網漫名稱", statuses: READING, fields: [["progress", "已讀話數"]] },
        webnovel: { label: "日本網路小說", placeholder: "網路小說名稱", statuses: READING, fields: [["progress", "已讀章節"]] },
        visualNovel: { label: "視覺小說", placeholder: "視覺小說或 Galgame 名稱", statuses: PLAYING, fields: [["route", "攻略路線"], ["progress", "遊玩進度"], ["platform", "遊玩平台"]] },
        game: { label: "動漫遊戲", placeholder: "遊戲名稱", statuses: PLAYING, fields: [["progress", "遊玩進度"], ["platform", "遊玩平台"]] },
        voice: { label: "聲優", placeholder: "聲優姓名", statuses: FOLLOWING, fields: [] },
        studio: { label: "製作公司", placeholder: "公司名稱", statuses: FOLLOWING, fields: [] },
        merchandise: {
            label: "周邊模型", placeholder: "周邊或模型名稱",
            statuses: { planned: "想買", ordered: "已預購", received: "已到貨", cancelled: "已取消" },
            fields: [["variant", "版本或規格"], ["preorderDate", "預購日期", "date"], ["arrivalDate", "預計到貨日期", "date"], ["receivedDate", "實際到貨日期", "date"]]
        },
        place: {
            label: "聖地巡禮", placeholder: "地標名稱",
            statuses: { planned: "想造訪", scheduled: "已安排", visited: "已造訪" },
            fields: [["landmark", "地標或所在地"], ["visitedDate", "造訪日期", "date"]]
        }
    };
    const CURRENCIES = ["TWD", "JPY", "KRW", "USD", "HKD", "EUR"];
    const isFollow = kind => kind === "voice" || kind === "studio";
    const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
    const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
    const array = value => Array.isArray(value) ? value : [];
    const clean = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
    const escape = text => String(text ?? "").replace(/[&<>"']/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
    let pendingWrite = Promise.resolve();
    let pendingRefresh;
    let lastAttempt = 0;
    let keptDraft = null;
    let convertTraditional;

    function invalid(message) {
        throw new Error(message || "探索資料格式不正確。");
    }

    function string(value, limit, message) {
        if (value === undefined) return "";
        if (typeof value !== "string" || value.length > limit) invalid(message);
        return value.trim();
    }

    function date(value) {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000")) return "";
        const dateValue = new Date(value + "T00:00:00Z");
        return Number.isFinite(dateValue.valueOf()) && dateValue.toISOString().slice(0, 10) === value ? value : "";
    }

    function dateField(value) {
        if (value === undefined || value === "") return "";
        return date(value) || invalid("請確認日期格式。");
    }

    function localDate(now = Date.now()) {
        return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    }

    function safeUrl(value) {
        if (typeof value !== "string" || value.length > 2000) return "";
        try {
            const url = new URL(value);
            return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : "";
        } catch { return ""; }
    }

    function coordinate(value) {
        if (value === undefined || value === null) return null;
        if (!object(value) || !Number.isFinite(value.lat) || Math.abs(value.lat) > 90 ||
            !Number.isFinite(value.lon) || Math.abs(value.lon) > 180) invalid("座標超過有效範圍。");
        return { lat: value.lat, lon: value.lon };
    }

    function sourceRecord(value, kind) {
        if (value === undefined || value === null) return null;
        if (!object(value)) invalid();
        const { provider, id } = value;
        const numberId = typeof id === "string" && /^[1-9][0-9]{0,11}$/u.test(id);
        if (isFollow(kind) ? provider !== "bangumi-person" || !numberId :
            !((provider === "wikidata" && typeof id === "string" && /^Q[1-9][0-9]{0,14}$/u.test(id)) ||
              (provider === "bangumi-subject" && numberId && kind !== "place"))) invalid("公開來源識別格式不正確。");
        const title = string(value.title, 200);
        if (!title) invalid("公開來源缺少識別名稱。");
        return { provider, id, title };
    }

    function sourceUrl(source) {
        if (!source) return "";
        if (source.provider === "wikidata") return "https://www.wikidata.org/wiki/" + source.id;
        return "https://bgm.tv/" + (source.provider === "bangumi-person" ? "person/" : "subject/") + source.id;
    }

    function sourceName(source) {
        return source.provider === "wikidata" ? "Wikidata · " + source.id : "Bangumi · #" + source.id;
    }

    function sourceKey(source) {
        return source.provider + ":" + source.id;
    }

    function creditRecord(raw) {
        if (!object(raw) || typeof raw.id !== "string" || !/^[1-9][0-9]{0,11}$/u.test(raw.id)) invalid();
        const title = string(raw.title, 200);
        const role = string(raw.role, 120);
        if (!title || !role || !date(raw.seen)) invalid();
        return { id: raw.id, title, role, seen: raw.seen };
    }

    function normalizeEntry(raw) {
        if (!object(raw) || typeof raw.kind !== "string" || !own(KINDS, raw.kind) ||
            typeof raw.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/u.test(raw.id)) invalid();
        const kind = KINDS[raw.kind];
        const title = string(raw.title, 200, "名稱最多 200 個字。");
        if (!title) invalid("請輸入名稱。");
        const status = raw.status === undefined ? Object.keys(kind.statuses)[0] : raw.status;
        if (typeof status !== "string" || !own(kind.statuses, status)) invalid("狀態格式不正確。");
        const url = string(raw.url, 2000);
        const normalizedUrl = safeUrl(url);
        if (url && !normalizedUrl) invalid("請使用 HTTPS 網址。");
        const row = {
            id: raw.id, kind: raw.kind, title, status, url: normalizedUrl, source: sourceRecord(raw.source, raw.kind),
            key: string(raw.key, 240), notes: string(raw.notes, 3000), reminderDate: dateField(raw.reminderDate)
        };
        for (const [field, , inputType] of kind.fields) {
            row[field] = inputType === "date" ? dateField(raw[field]) : string(raw[field], 200);
        }
        if (raw.kind === "merchandise") {
            row.currency = raw.currency === undefined ? "TWD" : raw.currency;
            row.amount = string(raw.amount, 12);
            if (!CURRENCIES.includes(row.currency) || (row.amount && !/^\d{1,9}(?:\.\d{1,2})?$/u.test(row.amount))) invalid("請輸入有效的金額。");
        }
        if (raw.kind === "place") row.coordinate = coordinate(raw.coordinate);
        if (isFollow(raw.kind)) {
            const credits = raw.credits === undefined ? [] : raw.credits;
            if (!Array.isArray(credits)) invalid();
            row.credits = credits.map(creditRecord);
            if (new Set(row.credits.map(credit => credit.id)).size !== row.credits.length) invalid();
            row.checkedAt = raw.checkedAt === undefined ? 0 : raw.checkedAt;
            if (!Number.isSafeInteger(row.checkedAt) || row.checkedAt < 0 || row.checkedAt > 8640000000000000) invalid();
            if (!row.source && (row.credits.length || row.checkedAt)) invalid();
        }
        return row;
    }

    function normalize(state) {
        if (!object(state) || (state.version !== undefined && state.version !== 1)) invalid();
        const entries = state.entries === undefined ? [] : state.entries;
        if (!Array.isArray(entries)) invalid();
        const rows = entries.map(normalizeEntry);
        const sourced = rows.filter(row => row.source).map(row => [row.kind, row.source.provider, row.source.id].join(":"));
        if (new Set(rows.map(row => row.id)).size !== rows.length || new Set(sourced).size !== sourced.length) invalid("探索資料包含重複身分。");
        return { version: 1, entries: rows };
    }

    function mutate(ctx, update) {
        const task = pendingWrite.then(async () => {
            ctx.signal?.throwIfAborted();
            const next = normalize(ctx.state);
            if (update(next) !== false) await ctx.save(normalize(next));
        });
        pendingWrite = task.catch(() => {});
        return task;
    }

    function updates(state, items, nowMs = Date.now()) {
        const today = localDate(nowMs);
        const keys = new Set(array(items).map(item => item.key));
        const output = [];
        for (const row of normalize(state).entries) {
            const key = keys.has(row.key) ? row.key : undefined;
            if (row.reminderDate && row.status !== "cancelled") {
                output.push({ id: "explore:" + row.id + ":reminder", title: row.title, text: "自訂提醒", date: row.reminderDate, key, url: row.url || undefined });
            }
            if (row.kind === "merchandise" && row.status !== "received" && row.status !== "cancelled" && !row.receivedDate) {
                if (row.preorderDate && row.status === "planned") output.push({
                    id: "explore:" + row.id + ":preorder", title: row.title, text: "周邊預購日期", date: row.preorderDate, key, url: row.url || undefined
                });
                if (row.arrivalDate) output.push({
                    id: "explore:" + row.id + ":arrival", title: row.title, text: "周邊預計到貨", date: row.arrivalDate, key, url: row.url || undefined
                });
            }
            if (isFollow(row.kind) && row.source && row.status === "active") {
                for (const credit of row.credits.filter(credit => credit.seen <= today)) output.push({
                    id: "explore:" + row.id + ":credit:" + credit.id, title: credit.title,
                    text: row.source.title + " · " + credit.role + " · 首次查見於 Bangumi", date: credit.seen, key,
                    url: "https://bgm.tv/subject/" + credit.id
                });
            }
        }
        return output.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    }

    function network(ctx = {}) {
        return ctx.fetch || platform.fetch?.bind(platform);
    }

    async function json(fetch, url, signal, body) {
        const controller = new AbortController();
        const abort = () => controller.abort(signal.reason);
        signal?.throwIfAborted();
        signal?.addEventListener("abort", abort, { once: true });
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
            const settings = { credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal };
            if (body) Object.assign(settings, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const response = await fetch(url, settings);
            if (!response.ok) throw new Error(response.status === 429 ? "公開來源查詢達到上限，請稍後再試。" : "公開來源目前無法使用。");
            const value = await response.json();
            if (!value || value.error) throw new Error("公開來源未回傳有效的結果。");
            return value;
        } finally {
            clearTimeout(timeout);
            signal?.removeEventListener("abort", abort);
        }
    }

    function rows(value) {
        if (!Array.isArray(value)) throw new Error("公開來源未回傳有效的結果。");
        return value;
    }

    function claim(entity, property) {
        const statements = array(entity.claims?.[property]).filter(item => item?.rank !== "deprecated" && item?.mainsnak?.snaktype === "value");
        const preferred = statements.filter(item => item.rank === "preferred");
        return (preferred.length ? preferred : statements).map(item => item.mainsnak.datavalue?.value);
    }

    function claimIds(entity, ...properties) {
        return properties.flatMap(property => claim(entity, property).map(value => value?.id)).filter(Boolean);
    }

    function website(entity, allowed) {
        return claim(entity, "P856").map(safeUrl).find(url => url && allowed(new URL(url))) || "";
    }

    function wikiLabel(labels) {
        for (const locale of ["zh-tw", "zh-hant", "zh-hk", "zh", "ja", "ko", "en"]) {
            const result = clean(labels?.[locale]?.value, 200);
            if (result) return result;
        }
        return "";
    }

    function wikiResult(entity, kind) {
        if (!object(entity) || !/^Q[1-9][0-9]{0,14}$/u.test(entity.id || "")) return null;
        const title = wikiLabel(entity.labels);
        if (!title) return null;
        const classes = claimIds(entity, "P31", "P136", "P437", "P7937");
        const origins = claimIds(entity, "P495", "P17", "P407");
        const matches = (...ids) => ids.some(id => classes.includes(id));
        const korean = origins.some(id => id === "Q884" || id === "Q9176");
        const japanese = origins.some(id => id === "Q17" || id === "Q5287");
        const officialNovel = website(entity, url =>
            (url.hostname === "ncode.syosetu.com" && /^\/n\d{4}[a-z]{1,4}\/?$/iu.test(url.pathname)) ||
            (url.hostname === "kakuyomu.jp" && /^\/works\/\d+\/?$/u.test(url.pathname)));
        const officialWebtoon = website(entity, url =>
            ((url.hostname === "www.webtoons.com" || url.hostname === "webtoons.com") && url.searchParams.has("title_no")) ||
            (url.hostname === "comic.naver.com" && url.searchParams.has("titleId")));
        let url = "";
        let point = null;
        if (kind === "place") {
            const coordinates = claim(entity, "P625");
            const earth = coordinates.filter(value => /\/Q2$/u.test(value?.globe || ""));
            if (earth.length !== 1) return null;
            try { point = coordinate({ lat: earth[0].latitude, lon: earth[0].longitude }); } catch { return null; }
        } else if (kind === "webtoon" && matches("Q7978994") && (korean || officialWebtoon.includes("comic.naver.com"))) {
            url = officialWebtoon;
        } else if (kind === "webnovel" && (matches("Q137169253") || (matches("Q2552040") && japanese) || officialNovel)) {
            url = officialNovel;
        } else if (kind === "visualNovel" && matches("Q689445")) {
            // Wikidata records a format claim for the original item.
        } else {
            return null;
        }
        return { source: { provider: "wikidata", id: entity.id, title }, url, coordinate: point,
            detail: wikiLabel(entity.descriptions) };
    }

    async function wikidataSearch(kind, term, fetch, signal) {
        const params = args => new URLSearchParams({ format: "json", origin: "*", ...args });
        const search = await json(fetch, WIKI + "?" + params({
            action: "wbsearchentities", language: "zh-tw", uselang: "zh-tw", search: term, limit: "12"
        }), signal);
        const ids = rows(search.search).map(item => item?.id).filter(id => typeof id === "string" && /^Q[1-9][0-9]{0,14}$/u.test(id));
        if (!ids.length) return [];
        const data = await json(fetch, WIKI + "?" + params({
            action: "wbgetentities", ids: [...new Set(ids)].join("|"), props: "labels|descriptions|claims",
            languages: "zh-tw|zh-hant|zh-hk|zh|ja|ko|en"
        }), signal);
        if (!object(data.entities)) throw new Error("Wikidata 查詢結果不完整。");
        return ids.map(id => data.entities[id]?.id === id && wikiResult(data.entities[id], kind)).filter(Boolean);
    }

    function traditional(value) {
        if (!value || !platform.OpenCC) return value || "";
        try {
            convertTraditional ||= platform.OpenCC.Converter({ from: "cn", to: "tw" });
            return convertTraditional(value);
        } catch { return value; }
    }

    function bgmId(value) {
        return Number.isSafeInteger(value) && value > 0 && value < 1e12 ? String(value) : "";
    }

    function actorMatches(row, kind) {
        return kind === "voice" ? row.type === 1 && array(row.career).includes("seiyu") :
            row.type === 2 && array(row.career).includes("producer");
    }

    function bgmTitle(row) {
        return traditional(clean(row.name_cn, 200)) || clean(row.name, 200);
    }

    const WEBTOON_TAG = /^(?:韓國網漫|韩国网漫|韓漫|韩漫|韩国漫画|韓國漫畫|webtoon|korean webtoon)$/iu;
    const WEB_NOVEL_TAG = /^(?:日本網路小說|日本网络小说|web小説|web小说|網路小說|网络小说|web novel|なろう系)$/iu;
    const VISUAL_TAG = /^(?:galgame|gal game|gal|視覺小說|视觉小说|visual novel|adv|ビジュアルノベル)$/iu;

    function bgmResult(row, kind) {
        if (!object(row) || !bgmId(row.id) || row.nsfw === true) return null;
        const title = bgmTitle(row);
        if (!title) return null;
        if (isFollow(kind)) {
            if (!actorMatches(row, kind)) return null;
            return { source: { provider: "bangumi-person", id: bgmId(row.id), title }, detail: clean(traditional(row.summary), 200) };
        }
        const tags = [...array(row.tags), ...array(row.meta_tags)].map(tag => clean(typeof tag === "string" ? tag : tag?.name, 100));
        const hasTag = pattern => tags.some(tag => pattern.test(tag));
        if (kind === "game" && (row.type !== 4 || hasTag(VISUAL_TAG))) return null;
        if (kind === "visualNovel" && (row.type !== 4 || !hasTag(VISUAL_TAG))) return null;
        if (kind === "webtoon" && (row.type !== 1 || !hasTag(WEBTOON_TAG))) return null;
        if (kind === "webnovel" && (row.type !== 1 || !hasTag(WEB_NOVEL_TAG) || !hasTag(/^(?:日本|日本小說|日本小说|日本網路小說|日本网络小说)$/u))) return null;
        return {
            source: { provider: "bangumi-subject", id: bgmId(row.id), title },
            platform: traditional(clean(row.platform, 200)), detail: clean(traditional(row.summary), 200)
        };
    }

    async function bangumiSearch(kind, term, fetch, signal) {
        const people = isFollow(kind);
        const filter = people ? { career: [kind === "voice" ? "seiyu" : "producer"] } :
            { type: [kind === "game" || kind === "visualNovel" ? 4 : 1], nsfw: false };
        const data = await json(fetch, BGM + "/v0/search/" + (people ? "persons" : "subjects") + "?limit=12",
            signal, { keyword: term, filter });
        return rows(data.data).map(row => bgmResult(row, kind)).filter(Boolean);
    }

    async function search(kind, term, ctx = {}) {
        const keyword = clean(term, 160);
        if (!keyword || !own(KINDS, kind) || kind === "merchandise") return { results: [], unavailable: [] };
        const fetch = network(ctx);
        const providers = [];
        if (kind !== "place") providers.push(["Bangumi", bangumiSearch]);
        if (["webtoon", "webnovel", "visualNovel", "place"].includes(kind)) providers.push(["Wikidata", wikidataSearch]);
        if (!fetch) return { results: [], unavailable: providers.map(([name]) => name) };
        const settled = await Promise.allSettled(providers.map(([, lookup]) => lookup(kind, keyword, fetch, ctx.signal)));
        ctx.signal?.throwIfAborted();
        const map = new Map();
        const unavailable = [];
        for (const [index, result] of settled.entries()) {
            if (result.status === "fulfilled") {
                for (const row of result.value) map.set(sourceKey(row.source), row);
            } else unavailable.push(providers[index][0]);
        }
        return { results: [...map.values()].slice(0, 16), unavailable };
    }

    function creditsFor(follow, subjects, characters, seen) {
        const entries = new Map();
        for (const row of subjects) {
            if (!object(row) || ![2, 4].includes(row.type) || !bgmId(row.id)) continue;
            const title = bgmTitle(row);
            const role = traditional(clean(row.staff, 120));
            if (!title || !role) continue;
            entries.set(bgmId(row.id), { id: bgmId(row.id), title, role, seen });
        }
        if (follow.kind === "voice") {
            for (const row of characters) {
                if (!object(row) || ![2, 4].includes(row.subject_type) || !bgmId(row.subject_id)) continue;
                const title = bgmTitle({ name: row.subject_name, name_cn: row.subject_name_cn });
                if (!title) continue;
                const role = "配音" + (row.name ? " · " + clean(row.name, 110) : "");
                entries.set(bgmId(row.subject_id), { id: bgmId(row.subject_id), title, role, seen });
            }
        }
        return [...entries.values()];
    }

    async function checkFollow(follow, fetch, now, signal) {
        const base = BGM + "/v0/persons/" + follow.source.id;
        const person = await json(fetch, base, signal);
        if (bgmId(person.id) !== follow.source.id || !actorMatches(person, follow.kind)) throw new Error("來源身分已變更，請重新核對。");
        const requests = [json(fetch, base + "/subjects", signal).then(rows)];
        if (follow.kind === "voice") requests.push(json(fetch, base + "/characters", signal).then(rows));
        const [subjects, characters] = await Promise.allSettled(requests);
        signal?.throwIfAborted();
        if (subjects.status === "rejected" && characters?.status !== "fulfilled") throw subjects.reason;
        return {
            credits: creditsFor(follow, subjects.value || [], characters?.value || [], localDate(now)),
            partial: subjects.status === "rejected" || characters?.status === "rejected"
        };
    }

    async function doRefresh(ctx, options) {
        const now = options.now ?? Date.now();
        const fetch = options.manual ? network(ctx) : ctx.autoFetch || network(ctx);
        const interval = options.manual ? 2 * 60 * 1000 : CHECK_INTERVAL;
        const followed = normalize(ctx.state).entries.filter(row => isFollow(row.kind) && row.source && row.status === "active" &&
            (!options.id || row.id === options.id) && (!row.checkedAt || row.checkedAt <= now - interval))
            .sort((a, b) => a.checkedAt - b.checkedAt);
        const batch = followed.slice(0, options.manual ? 1 : 3);
        if (!fetch || !batch.length || platform.navigator?.onLine === false) return { checked: 0, failed: 0, added: 0 };
        if (!options.manual && lastAttempt && now - lastAttempt < 60000) return { checked: 0, failed: 0, added: 0 };
        if (!options.manual) lastAttempt = now;
        const checked = [];
        let failed = 0;
        let added = 0;
        for (const follow of batch) {
            try {
                const result = await checkFollow(follow, fetch, now, ctx.signal);
                if (result.partial) failed++;
                checked.push({ follow, credits: result.credits });
            }
            catch { ctx.signal?.throwIfAborted(); failed++; }
        }
        if (checked.length) await mutate(ctx, state => {
            let changed = false;
            for (const { follow, credits } of checked) {
                const live = state.entries.find(row => row.id === follow.id);
                if (!live || live.status !== "active" || live.kind !== follow.kind || live.source?.id !== follow.source.id ||
                    live.source?.provider !== follow.source.provider || live.checkedAt > follow.checkedAt) continue;
                const previous = new Map(live.credits.map(credit => [credit.id, credit]));
                for (const credit of credits) {
                    if (!previous.has(credit.id)) added++;
                    previous.set(credit.id, { ...credit, seen: previous.get(credit.id)?.seen || credit.seen });
                }
                live.credits = [...previous.values()];
                live.checkedAt = now;
                changed = true;
            }
            return changed;
        });
        return { checked: checked.length, failed, added };
    }

    async function refresh(ctx, options = {}) {
        if (pendingRefresh) {
            if (!options.manual) return pendingRefresh;
            try { await pendingRefresh; } catch {}
            return refresh(ctx, options);
        }
        pendingRefresh = doRefresh(ctx, options);
        try { return await pendingRefresh; }
        finally { pendingRefresh = null; }
    }

    function mapUrl(point) {
        const valid = coordinate(point);
        if (!valid) return "";
        const { lat, lon } = valid;
        const within = (value, max) => Math.max(-max, Math.min(max, value));
        const params = new URLSearchParams({
            bbox: [within(lon - 0.005, 180), within(lat - 0.005, 90), within(lon + 0.005, 180), within(lat + 0.005, 90)].join(","),
            layer: "mapnik", marker: lat + "," + lon
        });
        return "https://www.openstreetmap.org/export/embed.html?" + params;
    }

    function button(label, action, value = "", style = "") {
        return `<button type="button" class="lib-btn ${style}" data-explore-action="${action}" data-explore-value="${escape(value)}">${escape(label)}</button>`;
    }

    function link(label, url) {
        return url ? `<a class="lib-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>` : "";
    }

    function mapFrame(title, point) {
        return `<iframe title="${escape(title)}地圖" width="100%" height="260" referrerpolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin" src="${escape(mapUrl(point))}"></iframe>`;
    }

    function matchesText(query, ...values) {
        if (!query) return true;
        const folded = value => traditional(value || "").normalize("NFKC").toLocaleLowerCase("zh-TW");
        const searchable = values.map(folded).join(" ");
        return folded(query).split(/\s+/u).every(term => searchable.includes(term));
    }

    function creditPage(credits, query, requestedPage) {
        const pageSize = 20;
        const matching = credits.filter(credit => matchesText(query, credit.title, credit.role, credit.id))
            .sort((a, b) => b.seen.localeCompare(a.seen));
        const pages = Math.max(1, Math.ceil(matching.length / pageSize));
        const page = Math.max(1, Math.min(pages, requestedPage));
        return { total: matching.length, page, pages, credits: matching.slice((page - 1) * pageSize, page * pageSize) };
    }

    function creditPanel(row, view) {
        const { query, page: requestedPage } = view.creditSearch.get(row.id) || { query: "", page: 1 };
        const { total, page, pages, credits } = creditPage(row.credits, query, requestedPage);
        return `<details class="lib-details" data-explore-credits="${escape(row.id)}"${view.openCredits.has(row.id) ? " open" : ""}>
            <summary>來源作品${row.credits.length ? " · " + row.credits.length : ""}</summary>
            <div class="lib-stack">
                <p class="lib-meta">${row.checkedAt ? "核對於 " + localDate(row.checkedAt) + " · 涵蓋 Bangumi 所列作品" : "首次核對後，這裡會顯示 Bangumi 收錄的作品。"}</p>
                ${row.credits.length ? `<form class="lib-form" data-explore-form="credits" data-explore-value="${escape(row.id)}">
                    <label for="library-explore-credits-${escape(row.id)}">搜尋來源作品</label>
                    <div class="lib-search"><input id="library-explore-credits-${escape(row.id)}" name="query" type="search" maxlength="160" autocomplete="off"
                        value="${escape(query)}" placeholder="名稱、職務或 Bangumi 編號"><button type="submit">搜尋作品</button></div>
                </form>
                <p role="status" class="lib-meta">${total ? `${total} 筆作品 · 第 ${page}／${pages} 頁` : "找不到相符的作品。"}</p>` : ""}
                ${credits.map(credit => `<div class="lib-row"><div class="lib-grow">${link(credit.title, "https://bgm.tv/subject/" + credit.id)}
                    <p class="lib-meta">${escape(credit.role)} · ${credit.seen} 首次查見</p></div></div>`).join("")}
                ${pages > 1 ? `<div class="lib-actions" role="group" aria-label="來源作品分頁">
                    ${page > 1 ? button("上一頁", "credits-prev", row.id) : ""}
                    ${page < pages ? button("下一頁", "credits-next", row.id) : ""}
                </div>` : ""}
            </div>
        </details>`;
    }

    function suggestionCard(row, index, kind, saved, openMap) {
        const point = row.coordinate;
        const position = point ? `緯度 ${point.lat.toFixed(5)}，經度 ${point.lon.toFixed(5)}` : "";
        return `<article class="lib-card">
            <div class="lib-row"><div class="lib-grow"><h4>${escape(row.source.title)}</h4></div>
                ${saved ? '<span class="lib-tag">已收藏</span>' : ""}</div>
            <p class="lib-meta">來源 ${link(sourceName(row.source), sourceUrl(row.source))}</p>
            ${saved && saved.title !== row.source.title ? `<p class="lib-meta">收藏名稱 ${escape(saved.title)}</p>` : ""}
            ${row.detail ? `<p class="lib-meta">${escape(row.detail)}</p>` : ""}
            ${point ? `<p class="lib-meta">${position}</p>
                <p class="lib-meta">預覽地圖會把這個地標的座標傳給 OpenStreetMap。</p>` : ""}
            <div class="lib-actions">${point ? button(openMap ? "收起預覽" : "預覽地圖", "preview", index) : ""}
                ${button(saved ? "編輯已收藏" : isFollow(kind) ? "選擇追蹤" : "帶入資料", "result", index, "lib-primary")}</div>
            ${openMap && point ? mapFrame(row.source.title, point) : ""}
        </article>`;
    }

    function option(value, label, current) {
        return `<option value="${escape(value)}"${value === current ? " selected" : ""}>${escape(label)}</option>`;
    }

    function field(name, label, value, type = "text", attributes = "") {
        return `<label>${escape(label)}<input name="${name}" type="${type}" value="${escape(value)}" ${attributes}></label>`;
    }

    function id() {
        return platform.crypto?.randomUUID?.() || "explore-" + Date.now().toString(36) + Math.random().toString(36).slice(2);
    }

    function editForm(row, items, isNew) {
        const kind = KINDS[row.kind];
        const fieldValues = kind.fields.map(([name, label, type]) => field(name, label, row[name], type, type ? "" : 'maxlength="200"')).join("");
        const related = items.map(item => option(item.key, item.title + " · " + ({ anime: "動畫", manga: "漫畫", novel: "輕小說" })[item.kind], row.key));
        if (row.key && !items.some(item => item.key === row.key)) related.unshift(option(row.key, "原有關聯（作品已離架）", row.key));
        const money = row.kind === "merchandise" ? `<div class="lib-fields">
            <label>幣別<select name="currency" aria-label="幣別">${CURRENCIES.map(currency => option(currency, currency, row.currency)).join("")}</select></label>
            ${field("amount", "金額", row.amount, "text", 'inputmode="decimal" maxlength="12"')}
        </div>` : "";
        const point = row.kind === "place" ? `<div class="lib-fields">
            ${field("lat", "緯度", row.lat ?? row.coordinate?.lat, "number", 'step="any" min="-90" max="90"')}
            ${field("lon", "經度", row.lon ?? row.coordinate?.lon, "number", 'step="any" min="-180" max="180"')}
        </div>` : "";
        return `<form class="lib-form lib-card" data-explore-form="entry">
            <h4>${isNew ? "新增" : "編輯"}${kind.label}</h4>
            <div class="lib-fields">
                ${field("title", "名稱", row.title, "text", 'required maxlength="200"')}
                <label>狀態<select name="status" aria-label="狀態">${Object.entries(kind.statuses).map(([key, name]) => option(key, name, row.status)).join("")}</select></label>
            </div>
            ${row.source ? `<p class="lib-meta">公開來源 ${link(sourceName(row.source), sourceUrl(row.source))}
                ${row.source.title === row.title ? "" : escape(row.source.title)}</p>` : ""}
            ${fieldValues ? `<div class="lib-fields">${fieldValues}</div>` : ""}
            ${money}${point}
            ${field("url", ["webtoon", "webnovel"].includes(row.kind) ? "閱讀網址" : "參考網址", row.url, "url", 'maxlength="2000" placeholder="https://"')}
            <div class="lib-fields">
                <label>關聯書架作品<select name="key" aria-label="關聯書架作品">${option("", "未關聯", row.key)}${related.join("")}</select></label>
                ${field("reminderDate", "提醒日期", row.reminderDate, "date")}
            </div>
            <label>筆記<textarea name="notes" maxlength="3000">${escape(row.notes)}</textarea></label>
            <p role="status" class="lib-status" data-explore-feedback></p>
            <div class="lib-actions"><button type="submit" class="lib-btn lib-primary">儲存</button>${button("取消", "cancel", "", "lib-quiet")}</div>
        </form>`;
    }

    function copyDraft(form, row) {
        return { ...row, ...Object.fromEntries(new FormData(form)) };
    }

    function entryCard(row, shelves, view) {
        const kind = KINDS[row.kind];
        const attributes = kind.fields.filter(([field]) => row[field]).map(([field, label]) => label + " " + row[field]);
        if (row.amount) attributes.push(row.currency + " " + row.amount);
        if (row.coordinate) attributes.push(row.coordinate.lat + ", " + row.coordinate.lon);
        if (row.reminderDate) attributes.push("提醒 " + row.reminderDate);
        const related = row.key && shelves.get(row.key);
        const follows = isFollow(row.kind);
        const showMap = view.mapId === row.id;
        return `<article class="lib-card">
            <div class="lib-row"><div class="lib-grow"><h4>${escape(row.title)}</h4>
                ${attributes.length ? `<p class="lib-meta">${attributes.map(escape).join(" · ")}</p>` : ""}
                ${row.key ? `<p class="lib-meta">關聯作品 ${escape(related?.title || "原有作品已離架")}</p>` : ""}
            </div><span class="lib-tag">${escape(kind.statuses[row.status])}</span></div>
            ${row.notes ? `<p class="lib-meta">${escape(row.notes)}</p>` : ""}
            ${row.source || row.url ? `<div class="lib-actions">${link(["webtoon", "webnovel"].includes(row.kind) ? "開始閱讀" : "參考連結", safeUrl(row.url))}
                ${row.source ? link(sourceName(row.source), sourceUrl(row.source)) : ""}</div>` : ""}
            ${follows && row.source ? creditPanel(row, view) : ""}
            ${follows && !row.source ? '<p class="lib-meta">自訂追蹤。從公開搜尋選擇正式條目可啟用作品檢查。</p>' : ""}
            ${row.coordinate ? `<p class="lib-meta">顯示地圖會把這個地標的座標傳給 OpenStreetMap。</p>
                ${showMap ? mapFrame(row.title, row.coordinate) : ""}
            ` : ""}
            <div class="lib-actions">
                ${view.removing === row.id ? `<span class="lib-meta">確定移除這筆探索紀錄？</span>${button("確認移除", "confirm-remove", row.id, "lib-danger")}${button("保留", "keep", "", "lib-quiet")}` :
                    `${button("編輯", "edit", row.id)}${follows && row.source && row.status === "active" ? button("檢查作品", "refresh", row.id) : ""}
                    ${row.coordinate ? button(showMap ? "收起地圖" : "顯示地圖", "map", row.id) : ""}
                    ${button("移除", "remove", row.id, "lib-quiet")}`}
            </div>
        </article>`;
    }

    function mount(root, ctx) {
        const items = array(ctx.items);
        const shelves = new Map(items.map(item => [item.key, item]));
        let selected = "webtoon";
        let searchController = null;
        let query = "";
        let resultRows = [];
        let searched = false;
        let status = "";
        let searchBusy = false;
        let busy = false;
        let alive = true;
        let draft = keptDraft;
        let newDraft = Boolean(draft?.isNew);
        if (draft) { selected = draft.row.kind; draft = draft.row; }
        const view = { removing: null, mapId: null, preview: null, savedQuery: "", creditSearch: new Map(), openCredits: new Set() };

        function state() { return normalize(ctx.state); }

        function render() {
            if (!alive) return;
            view.openCredits = new Set(Array.from(root.querySelectorAll("[data-explore-credits][open]"), details => details.dataset.exploreCredits));
            let entries;
            try { entries = state().entries; }
            catch (error) { root.innerHTML = `<p role="alert" class="lib-alert">${escape(error.message)}</p>`; return; }
            const group = GROUPS.find(item => item.kinds.includes(selected));
            const kind = KINDS[selected];
            const displayed = entries.filter(row => row.kind === selected);
            const bySource = new Map(displayed.filter(row => row.source).map(row => [sourceKey(row.source), row]));
            const saved = displayed.filter(row => matchesText(view.savedQuery, row.title, row.source?.title, row.source?.id,
                row.source && sourceName(row.source)));
            const groups = GROUPS.map(item => `<button type="button" data-explore-action="kind" data-explore-value="${item.kinds[0]}" aria-pressed="${item === group}">${item.label}</button>`).join("");
            const chips = group.kinds.map(key => `<button type="button" class="lib-chip" data-explore-action="kind" data-explore-value="${key}" aria-pressed="${selected === key}">${KINDS[key].label}</button>`).join("");
            const results = resultRows.map((row, index) =>
                suggestionCard(row, index, selected, bySource.get(sourceKey(row.source)), view.preview === index)).join("");
            root.innerHTML = `<section class="lib-section lib-stack" aria-label="探索">
                <nav class="lib-switch" aria-label="探索分類">${groups}</nav>
                <div class="lib-chips" role="group" aria-label="${group.label}的項目">${chips}</div>
                <header class="lib-head"><div><h3>${kind.label}</h3></div>
                    ${draft ? "" : button(isFollow(selected) ? "手動追蹤" : "手動新增", "new", "", "lib-quiet")}</header>
                ${draft ? editForm(draft, items, newDraft) : `
                    ${selected !== "merchandise" ? `<form class="lib-form" data-explore-form="search" aria-busy="${searchBusy}">
                        <label for="library-explore-query">搜尋公開資料</label>
                        <div class="lib-search"><input id="library-explore-query" name="query" type="search" required maxlength="160" autocomplete="off"
                            value="${escape(query)}" placeholder="${kind.placeholder}"><button type="submit">${searchBusy ? "搜尋中" : "搜尋"}</button></div>
                        <p class="lib-meta">搜尋時會將關鍵字傳送給公開資料來源。</p>
                    </form>` : ""}
                    ${status ? `<p role="status" class="lib-status">${escape(status)}</p>` : ""}
                    ${searched && results ? `<div class="lib-grid" aria-label="搜尋結果">${results}</div>` : ""}
                `}
                ${displayed.length ? `<section class="lib-stack" aria-label="已保存的${kind.label}">
                    ${draft ? "" : `<form class="lib-form" data-explore-form="saved">
                        <label for="library-explore-saved">搜尋已收藏的${kind.label}</label>
                        <div class="lib-search"><input id="library-explore-saved" name="query" type="search" maxlength="160" autocomplete="off"
                            value="${escape(view.savedQuery)}" placeholder="收藏名稱或來源"><button type="submit">篩選收藏</button></div>
                    </form>`}
                    ${saved.length ? `<div class="lib-list">${saved.map(row => entryCard(row, shelves, view)).join("")}</div>` :
                        '<p role="status" class="lib-status">這個分類沒有相符的收藏。</p>'}
                </section>` : `<p class="lib-empty">尚未保存${kind.label}。</p>`}
            </section>`;
        }

        function resetSearch() {
            searchController?.abort();
            searchController = null;
            searchBusy = false;
            searched = false;
            query = "";
            resultRows = [];
            status = "";
            view.preview = null;
        }

        function clearDraft() {
            draft = null;
            keptDraft = null;
        }

        function openDraft(row, isNew) {
            draft = row;
            newDraft = isNew;
            keptDraft = { row, isNew };
            view.mapId = null;
            view.preview = null;
            view.removing = null;
            render();
            root.querySelector('[name="title"]')?.focus();
        }

        async function runSearch(term) {
            searchController?.abort();
            const controller = new AbortController();
            searchController = controller;
            query = term.trim();
            resultRows = [];
            view.preview = null;
            view.mapId = null;
            searched = false;
            searchBusy = true;
            status = "正在查詢公開資料…";
            render();
            try {
                const found = await search(selected, query, { signal: controller.signal, fetch: ctx.fetch });
                if (!alive || searchController !== controller) return;
                searched = true;
                resultRows = found.results;
                status = found.results.length ? "選擇符合的公開條目，即可帶入資料。" :
                    "找不到能辨識的條目，可以改用原文搜尋或手動新增。";
                if (found.unavailable.length) status = found.unavailable.join("、") + " 暫時無法查詢。" +
                    (found.results.length ? status : " 已保存的資料仍可編輯，也可以手動新增。");
            } catch (error) {
                if (controller.signal.aborted || !alive) return;
                status = error.message || "搜尋未完成。";
            } finally {
                if (alive && searchController === controller) { searchBusy = false; render(); }
            }
        }

        async function saveDraft(form) {
            const row = copyDraft(form, draft);
            const isNew = newDraft;
            draft = row;
            keptDraft = { row, isNew };
            const feedback = form.querySelector("[data-explore-feedback]");
            const controls = Array.from(form.elements);
            busy = true;
            controls.forEach(control => { control.disabled = true; });
            try {
                const location = row.kind !== "place" || (row.lat === "" && row.lon === "") ? null :
                    { lat: row.lat === "" ? NaN : Number(row.lat), lon: row.lon === "" ? NaN : Number(row.lon) };
                const entry = normalizeEntry({ ...row, coordinate: location });
                await mutate(ctx, value => {
                    const index = value.entries.findIndex(item => item.id === entry.id);
                    if (index < 0 && !isNew) invalid("這筆紀錄已移除，請返回清單。");
                    if (index >= 0) {
                        if (isFollow(entry.kind)) {
                            entry.credits = value.entries[index].credits;
                            entry.checkedAt = value.entries[index].checkedAt;
                        }
                        value.entries[index] = entry;
                    } else value.entries.push(entry);
                });
                if (keptDraft?.row === row) clearDraft();
                if (alive) { status = "已儲存。"; render(); }
            } catch (error) {
                if (alive) feedback.textContent = error.message || "無法儲存，請保留目前輸入後再試。";
            } finally {
                busy = false;
                controls.forEach(control => { control.disabled = false; });
            }
        }

        function submit(event) {
            const form = event.target.closest("[data-explore-form]");
            if (!form || !root.contains(form)) return;
            event.preventDefault();
            if (busy) return;
            const { exploreForm: type, exploreValue: value } = form.dataset;
            if (type === "entry") {
                if (draft) void saveDraft(form);
            } else if (type === "search") {
                const term = clean(new FormData(form).get("query"), 160);
                if (term) void runSearch(term);
            } else {
                const term = clean(new FormData(form).get("query"), 160);
                if (type === "credits") view.creditSearch.set(value, { query: term, page: 1 });
                if (type === "saved") view.savedQuery = term;
                render();
                const fieldId = type === "credits" ? "#library-explore-credits-" + value : "#library-explore-saved";
                root.querySelector(fieldId)?.focus();
            }
        }

        function input(event) {
            const form = event.target.closest('[data-explore-form="entry"]');
            if (form && draft && !busy) {
                draft = copyDraft(form, draft);
                keptDraft = { row: draft, isNew: newDraft };
            }
        }

        async function remove(entryId) {
            busy = true;
            try {
                await mutate(ctx, value => {
                    value.entries = value.entries.filter(item => item.id !== entryId);
                });
                if (draft?.id === entryId) clearDraft();
                view.mapId = null;
                view.removing = null;
                status = "已移除。";
            } catch (error) { status = error.message || "無法移除，請稍後再試。"; }
            finally { busy = false; render(); }
        }

        async function checkNow(entryId) {
            busy = true;
            status = "正在檢查已確認來源的作品…";
            render();
            try {
                const result = await refresh(ctx, { manual: true, id: entryId });
                status = result.failed ? (result.checked ? "部分 Bangumi 資料暫時無法查詢，已更新取得的作品。" :
                    "Bangumi 暫時無法查詢，先前的紀錄仍可查看。") :
                    result.checked ? (result.added ? "已更新 Bangumi 收錄作品。" : "此次沒有新的收錄作品。") :
                        "剛檢查過或目前離線，稍後可再檢查。";
            } catch (error) { status = error.message || "無法儲存查詢結果。"; }
            finally { busy = false; render(); }
        }

        function click(event) {
            const control = event.target.closest("[data-explore-action]");
            if (!control || !root.contains(control) || busy) return;
            const { exploreAction: action, exploreValue: value } = control.dataset;
            if (action === "kind") {
                if (!own(KINDS, value) || value === selected) return;
                if (draft) { ctx.toast?.("請先儲存或取消目前的編輯。"); return; }
                resetSearch();
                selected = value;
                view.mapId = null;
                view.savedQuery = "";
                view.removing = null;
                render();
                root.querySelector(`[data-explore-action="kind"][data-explore-value="${value}"]`)?.focus();
            } else if (action === "new") {
                resetSearch();
                openDraft({ id: id(), kind: selected, title: "", status: Object.keys(KINDS[selected].statuses)[0] }, true);
            } else if (action === "result") {
                const candidate = resultRows[Number(value)];
                if (!candidate) return;
                const { source } = candidate;
                const existing = state().entries.find(row => row.kind === selected && row.source && sourceKey(row.source) === sourceKey(source));
                openDraft(existing || normalizeEntry({
                    id: id(), kind: selected, title: source.title, source, url: candidate.url,
                    platform: candidate.platform, coordinate: candidate.coordinate
                }), !existing);
            } else if (action === "preview") {
                const index = Number(value);
                if (!resultRows[index]?.coordinate) return;
                view.preview = view.preview === index ? null : index;
                view.mapId = null;
                render();
                root.querySelector(`[data-explore-action="preview"][data-explore-value="${index}"]`)?.focus();
            } else if (action === "edit") {
                const row = state().entries.find(item => item.id === value);
                if (!row) return;
                if (draft) { ctx.toast?.("請先儲存或取消目前的編輯。"); return; }
                openDraft(row, false);
            } else if (action === "cancel") {
                clearDraft();
                render();
                root.querySelector('[data-explore-action="new"]')?.focus();
            } else if (action === "map") {
                if (draft) { ctx.toast?.("請先儲存或取消目前的編輯。"); return; }
                view.mapId = view.mapId === value ? null : value;
                view.preview = null;
                render();
                root.querySelector(`[data-explore-action="map"][data-explore-value="${value}"]`)?.focus();
            } else if (action === "credits-prev" || action === "credits-next") {
                const page = view.creditSearch.get(value) || { query: "", page: 1 };
                view.creditSearch.set(value, { query: page.query, page: page.page + (action === "credits-prev" ? -1 : 1) });
                render();
                const panel = root.querySelector(`[data-explore-credits="${value}"]`);
                (panel?.querySelector(`[data-explore-action="${action}"]`) || panel?.querySelector("summary"))?.focus();
            } else if (action === "remove" || action === "keep") {
                if (draft) { ctx.toast?.("請先儲存或取消目前的編輯。"); return; }
                view.removing = action === "remove" ? value : null;
                render();
            } else if (action === "confirm-remove") void remove(value);
            else if (action === "refresh") {
                if (draft) { ctx.toast?.("請先儲存或取消目前的編輯。"); return; }
                void checkNow(value);
            }
        }

        function cleanup() {
            alive = false;
            searchController?.abort();
            root.removeEventListener("click", click);
            root.removeEventListener("submit", submit);
            root.removeEventListener("input", input);
            ctx.signal?.removeEventListener("abort", cleanup);
        }

        if (ctx.signal?.aborted) return cleanup;
        ctx.signal?.addEventListener("abort", cleanup, { once: true });
        if (!draft && ctx.focusKey) {
            const focused = state().entries.find(row => row.id === ctx.focusKey || row.key === ctx.focusKey);
            if (focused) selected = focused.kind;
        }
        render();
        root.addEventListener("click", click);
        root.addEventListener("submit", submit);
        root.addEventListener("input", input);
        return cleanup;
    }

    return { mount, normalize, updates, refresh, search, mapUrl };
});
