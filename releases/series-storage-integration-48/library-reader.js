(function (root, factory) {
    const api = factory(root, typeof module === "object" && module.exports ? require("./v11-core.js") : root.AnimeTrackerV11,
        typeof module === "object" && module.exports ? require("./library-story.js") : root.LibraryStory);
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.LibraryReader = api;
})(globalThis, function (host, V, Story) {
    "use strict";

    const packetFormat = "anime-tracker-friend-v1";
    // Retain only the year while rebuilding a stale view in this document.
    const interruptedYear = new WeakMap();
    const maxPacketBytes = 512 * 1024;
    const maxWorks = 400;
    const maxFriends = 80;
    const kinds = { anime:"動畫", manga:"漫畫", novel:"輕小說" };
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
    const dayFormatter = new Intl.DateTimeFormat("en-CA", {
        timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit"
    });
    const countFormatter = new Intl.NumberFormat("zh-TW");
    const rows = value => Array.isArray(value) ? value : [];
    const isRecord = value => value != null && typeof value === "object" && !Array.isArray(value)
        && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
    const deleted = value => Boolean(value?.deletedAt || value?.category === "_deleted");
    const score = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10;

    function check(value, required, optional = []) {
        if (!isRecord(value) || required.some(key => !Object.hasOwn(value,key))
            || Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))) {
            throw Error("欄位格式不符，請選擇有效的好友書單。");
        }
    }

    function displayText(value, limit) {
        const trimmed = typeof value === "string" ? value.trim() : "";
        if (!trimmed || trimmed.length > limit * 2 || [...trimmed].length > limit
            || /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u.test(trimmed)) {
            throw Error("名稱含無法顯示的字元、未填寫或超出長度限制。");
        }
        return trimmed;
    }

    function profileId(value) {
        if (typeof value !== "string" || !uuidPattern.test(value)) throw Error("好友識別碼無效。");
        return value.toLowerCase();
    }

    function revision(value, minimum) {
        if (!Number.isSafeInteger(value) || value < minimum) throw Error("好友書單版本無效。");
        return value;
    }

    function workKey(work) {
        return [work.kind,work.provider,work.id].join(":");
    }

    function validateWork(work) {
        check(work,["kind","provider","id","title"],["rating"]);
        const { kind, provider, id } = work;
        const validProvider = provider === "anilist" ? (kind === "anime" || kind === "manga")
            && typeof id === "string" && V.normalizeAniListMediaId(id) === id
            : provider === "wikidata" && (kind === "manga" || kind === "novel")
                && typeof id === "string" && /^Q[1-9]\d{0,14}$/u.test(id);
        if (!validProvider) throw Error("書單包含無效的作品來源。");
        const selected = { kind, provider, id, title:displayText(work.title,160) };
        if (Object.hasOwn(work,"rating")) {
            if (!score(work.rating)) throw Error("好友書單的評分超出 0 到 10。");
            selected.rating = work.rating;
        }
        return selected;
    }

    function validatePacket(packet) {
        check(packet,["format","id","name","revision","works"]);
        if (packet.format !== packetFormat || !Array.isArray(packet.works) || !packet.works.length || packet.works.length > maxWorks) {
            throw Error("好友書單版本或作品數量無效。");
        }
        const works = packet.works.map(validateWork);
        if (new Set(works.map(workKey)).size !== works.length) throw Error("好友書單含有重複作品。");
        works.sort((a,b) => workKey(a).localeCompare(workKey(b),"en"));
        return { format:packetFormat, id:profileId(packet.id), name:displayText(packet.name,32),
            revision:revision(packet.revision,1), works };
    }

    function parseExchange(text) {
        if (typeof text !== "string" || text.length > maxPacketBytes || new TextEncoder().encode(text).length > maxPacketBytes) {
            throw Error("好友書單不可超過 512 KiB。");
        }
        let value;
        try { value = JSON.parse(text.replace(/^\uFEFF/u,"")); }
        catch { throw Error("無法讀取好友書單。請貼上完整文字或選擇 JSON 檔案。"); }
        return validatePacket(value);
    }

    function normalize(value) {
        check(value,[],["profile","friends"]);
        let profile = null;
        if (value.profile != null) {
            check(value.profile,["id","name","revision"]);
            profile = { id:profileId(value.profile.id), name:displayText(value.profile.name,32),
                revision:revision(value.profile.revision,0) };
        }
        const source = Object.hasOwn(value,"friends") ? value.friends : [];
        if (!Array.isArray(source) || source.length > maxFriends) throw Error("好友資料超出上限或已損壞。");
        const friends = source.map(validatePacket);
        if (new Set(friends.map(friend => friend.id)).size !== friends.length || friends.some(friend => friend.id === profile?.id)) {
            throw Error("好友資料含重複名片。");
        }
        return { profile, friends };
    }

    function portableWork(item) {
        const raw = item?.raw;
        if (!isRecord(raw) || deleted(raw)) return null;
        if (Object.hasOwn(item,"id") && !item.id && !item.wiki) return null;
        if (item.kind === "anime") {
            const id = V.getConfirmedAnimeAniListId(raw);
            return id ? { provider:"anilist", id } : null;
        }
        if (item.kind === "manga") {
            // Chapter lookup has the app's verified provider checks. Reading status
            // is irrelevant when we only need the stored identity.
            const target = V.mangaChapterLookupTarget({ ...raw,status:"unknown" });
            if (target?.anilistId) return { provider:"anilist",id:String(target.anilistId) };
            return target?.wikidataId ? { provider:"wikidata",id:target.wikidataId } : null;
        }
        const target = item.kind === "novel" ? V.verifiedNovelSource(raw) : null;
        return target ? { provider:"wikidata",id:target.id } : null;
    }

    function eligibleItems(items) {
        const choices = new Map();
        const counts = new Map();
        for (const item of rows(items)) {
            const identity = portableWork(item);
            if (!identity || typeof item.key !== "string" || !item.key) continue;
            let work;
            try { work = validateWork({ ...identity,kind:item.kind,title:item.title }); }
            catch { continue; }
            const key = workKey(work);
            choices.set(item.key,{ key:item.key,work,rating:score(item.rating) ? item.rating : null });
            counts.set(key,(counts.get(key) || 0) + 1);
        }
        return [...choices.values()].filter(choice => counts.get(workKey(choice.work)) === 1);
    }

    function selectWorks(choices, selected, ratings) {
        return choices.filter(choice => selected.has(choice.key)).map(choice =>
            ratings.has(choice.key) && choice.rating !== null ? { ...choice.work,rating:choice.rating } : choice.work);
    }

    function createExchange(profile, choices, selected, ratings) {
        return validatePacket({
            format:packetFormat,id:profile.id,name:profile.name,revision:profile.revision,
            works:selectWorks(choices,selected,ratings)
        });
    }

    function acceptExchange(state, packet) {
        const saved = normalize(state);
        const incoming = validatePacket(packet);
        if (incoming.id === saved.profile?.id) throw Error("這是你自己的書單。");
        const friend = saved.friends.find(entry => entry.id === incoming.id);
        if (friend && incoming.revision < friend.revision) throw Error("此書單較舊，已保留好友的現有版本。");
        if (friend && incoming.revision === friend.revision) {
            if (JSON.stringify(incoming) !== JSON.stringify(friend)) throw Error("相同版本的書單內容不同，請向好友索取新版。");
            return { state:saved, status:"same" };
        }
        const friends = friend ? saved.friends.map(entry => entry.id === incoming.id ? incoming : entry)
            : [...saved.friends,incoming];
        return { state:normalize({ ...saved,friends }), status:friend ? "updated" : "added" };
    }

    function compareWorks(local, friend) {
        const theirs = new Map(friend.works.map(work => [workKey(work),work]));
        const shared = local.flatMap(work => {
            const other = theirs.get(workKey(work));
            if (!other) return [];
            return [{ title:work.title,kind:work.kind,localRating:work.rating ?? null,friendRating:other.rating ?? null }];
        });
        const rated = shared.filter(work => work.localRating !== null && work.friendRating !== null);
        const match = rated.length ? Math.round(100 - 10 * rated.reduce((sum,work) =>
            sum + Math.abs(work.localRating - work.friendRating),0) / rated.length) : null;
        return { shared, ratedCount:rated.length, match };
    }

    function dayKey(value) {
        const date = value instanceof Date ? value : new Date(value);
        if (!Number.isFinite(date.getTime())) return "";
        const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(part => [part.type,part.value]));
        return parts.year.padStart(4,"0") + "-" + parts.month + "-" + parts.day;
    }

    function eventTime(value) {
        if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : NaN;
        if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/u.test(value)) return NaN;
        const originalDay = value.slice(0,10), midnight = Date.parse(originalDay);
        if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10) !== originalDay) return NaN;
        return Date.parse(value);
    }

    function progress(value) {
        const count = typeof value === "string" && /^\d+$/u.test(value.trim()) ? Number(value) : value;
        return Number.isSafeInteger(count) && count > 0 ? count : 0;
    }

    function trackedActivity({watchHistory, mangaHistory}, now) {
        const events = [];
        const seen = new Set();
        const add = (source,kind) => {
            const anime = kind === "anime";
            const at = eventTime(anime ? source?.at : source?.timestamp);
            if (!Number.isFinite(at) || at > now) return;
            const amount = progress(anime ? source.delta : source.deltaChapters);
            const volumes = anime ? 0 : progress(source.deltaVolumes);
            if ((!amount && !volumes) || source.correction === true) return;
            const review = anime && (source.review === true || source.type === "review");
            const target = anime ? source.animeId : source.mediaId;
            const id = typeof source.id === "string" || Number.isSafeInteger(source.id) ? String(source.id) : "";
            // Legacy logs without event IDs may contain different episodes
            // recorded at the same instant. Ignore changes in display text.
            const key = id ? JSON.stringify([kind,id]) : JSON.stringify([kind,at,target,amount,volumes,review,
                anime ? (review && progress(source.reviewEpisode)) || progress(source.episode) : null]);
            if (seen.has(key)) return;
            seen.add(key);
            const day = dayKey(at);
            if (!/^\d{4}-/u.test(day) || Number(day.slice(0,4)) < 1900) return;
            events.push({ kind, day, at, amount, volumes, review, owner:anime ? null : source.workId,
                target:typeof target === "string" || Number.isSafeInteger(target) ? String(target) : "" });
        };
        rows(watchHistory).forEach(event => add(event,"anime"));
        rows(mangaHistory).forEach(event => add(event,"manga"));
        return events;
    }

    function longestStreak(days) {
        let streak = 0, longest = 0, previous = null;
        for (const day of [...days].sort()) {
            const current = Date.parse(day);
            streak = current - previous === 86400000 ? streak + 1 : 1;
            longest = Math.max(longest,streak);
            previous = current;
        }
        return longest;
    }

    function buildRecap(data, year, asOf) {
        return summarize(data,year,asOf,false);
    }

    function buildYear(data, year, asOf) {
        return summarize(data,year,asOf,true);
    }

    function summarize(data, year, asOf = new Date(), withStory) {
        const now = asOf instanceof Date ? asOf.getTime() : new Date(asOf).getTime();
        if (!Number.isFinite(now) || !Number.isSafeInteger(year) || year < 1900 || year > 9999) throw Error("回顧年份無效。");
        const all = trackedActivity(data,now);
        const availableYears = [...new Set([Number(dayKey(now).slice(0,4)),...all.map(event => Number(event.day.slice(0,4)))])]
            .sort((a,b) => b - a);
        const months = Array.from({ length:12 },() => ({ episodes:0, chapters:0, volumes:0 }));
        const days = new Set(), selectedEvents = [];
        const titles = { anime:new Set(), manga:new Set() };
        let rewatchEpisodes = 0;
        for (const event of all) {
            if (Number(event.day.slice(0,4)) !== year) continue;
            const month = months[Number(event.day.slice(5,7)) - 1];
            days.add(event.day);
            if (withStory) selectedEvents.push(event);
            if (event.target) titles[event.kind].add(event.target);
            if (event.kind === "anime") {
                month.episodes += event.amount;
                if (event.review) rewatchEpisodes += event.amount;
            } else {
                month.chapters += event.amount;
                month.volumes += event.volumes;
            }
        }
        const { episodes,chapters,volumes } = months.reduce((sum,month) => ({
            episodes:sum.episodes + month.episodes,
            chapters:sum.chapters + month.chapters,
            volumes:sum.volumes + month.volumes
        }),{ episodes:0,chapters:0,volumes:0 });
        const shelf = { anime:0,manga:0,novel:0,novelVolumes:0,completedAnime:0 };
        const progressItems = new Set();
        for (const item of rows(data.items)) {
            if (!Object.hasOwn(kinds,item?.kind) || deleted(item.raw) || progressItems.has(item.key)) continue;
            progressItems.add(item.key);
            shelf[item.kind]++;
            if (item.kind === "novel") shelf.novelVolumes += progress(item.progress);
            if (item.kind === "anime" && item.raw?.category === "completed") shelf.completedAnime++;
        }
        const streak = longestStreak(days);
        const badges = [
            ["開卷", "本年首次留下觀看或閱讀紀錄", days.size > 0],
            ["三日連續", "同一年連續記錄三天", streak >= 3],
            ["追番一百", "本年記錄至少 100 集", episodes >= 100],
            ["翻頁不停", "本年記錄至少 50 話或 10 冊漫畫", chapters >= 50 || volumes >= 10],
            ["重溫時刻", "本年重看至少 10 集", rewatchEpisodes >= 10],
            ["跨界讀者", "本年同時留下動畫與漫畫紀錄", episodes > 0 && (chapters > 0 || volumes > 0)],
            ["書架開張", "目前輕小說書架至少有 3 冊閱讀進度", shelf.novelVolumes >= 3]
        ].map(([title,description,earned]) => ({ title,description,earned }));
        // Keep local title and time details out of every export and the friend packet.
        const recap = { year, availableYears, episodes, rewatchEpisodes, chapters, volumes, days:days.size, streak,
            watchedTitles:titles.anime.size, readTitles:titles.manga.size, shelf, months, badges };
        return withStory ? {recap, highlights:Story.highlights(selectedEvents,rows(data.items),eventTime)} : recap;
    }

    function canvasText(ctx, value, x, y, width, size, color, weight = 500) {
        ctx.font = `${weight} ${size}px "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", system-ui, sans-serif`;
        ctx.fillStyle = color;
        let text = String(value);
        if (ctx.measureText(text).width > width) {
            const glyphs = [...text];
            while (glyphs.length && ctx.measureText(glyphs.join("") + "…").width > width) glyphs.pop();
            text = glyphs.join("") + "…";
        }
        ctx.fillText(text,x,y);
    }

    function drawShareImage(canvas, type, name, recap) {
        if (type !== "card" && type !== "recap") throw Error("找不到此圖片樣式。");
        const displayName = displayText(name,32);
        canvas.width = 1080;
        canvas.height = 1440;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw Error("這個瀏覽器無法建立圖片。");
        const background = ctx.createLinearGradient(70,0,1050,1440);
        background.addColorStop(0,"#14233c");
        background.addColorStop(.6,"#0b2330");
        background.addColorStop(1,"#10453e");
        ctx.fillStyle = background;
        ctx.fillRect(0,0,1080,1440);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#477367";
        ctx.strokeRect(54,54,972,1332);
        for (const radius of [112,145,178,211]) {
            ctx.beginPath();
            ctx.arc(915,185,radius,0,Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = "#ffc976";
        ctx.fillRect(100,104,46,6);
        const put = (value,x,y,size,color = "#f4faf7",weight = 500,width = 880) =>
            canvasText(ctx,value,x,y,width,size,color,weight);
        put("ANIME TRACKER",100,168,31,"#b1ded4",750,700);
        put(type === "card" ? "個人動漫名片" : `${recap.year} 年度回顧`,100,305,76,"#f4faf7",760);
        put(displayName,100,401,52,"#ffce83",700);

        const metrics = type === "card" ? [
            ["收藏動畫",recap.shelf.anime],["收藏漫畫",recap.shelf.manga],
            ["收藏輕小說",recap.shelf.novel],["已看完動畫",recap.shelf.completedAnime]
        ] : [
            ["觀看集數",recap.episodes],["閱讀漫畫話數",recap.chapters],
            ["閱讀漫畫冊數",recap.volumes],["觀看或閱讀日",recap.days]
        ];
        metrics.forEach(([label,value],index) => {
            const x = 100 + (index % 2) * 454, y = 480 + Math.floor(index / 2) * 186;
            ctx.fillStyle = "#163d49";
            ctx.fillRect(x,y,426,154);
            ctx.fillStyle = index % 2 ? "#ffce83" : "#92e7d4";
            ctx.fillRect(x,y,5,154);
            put(label,x + 30,y + 52,30,"#c1e5dd",600,360);
            put(countFormatter.format(value),x + 30,y + 120,54,"#f4faf7",760,360);
        });
        if (type === "recap") {
            put("每月觀看與閱讀",100,903,38,"#f4faf7",720);
            put("集數",100,962,27,"#92e7d4",650);
            put("漫畫話數",222,962,27,"#ffce83",650);
            put("漫畫冊數",386,962,27,"#d2c5fc",650);
            const maximum = Math.max(1,...recap.months.flatMap(month => [month.episodes,month.chapters,month.volumes]));
            for (const [index,month] of recap.months.entries()) {
                const x = 103 + index * 74;
                for (const [offset,value,color] of [[0,month.episodes,"#92e7d4"],[19,month.chapters,"#ffce83"],[38,month.volumes,"#d2c5fc"]]) {
                    const height = Math.round(value / maximum * 145);
                    ctx.fillStyle = color;
                    if (height) ctx.fillRect(x + offset,1148 - height,16,height);
                }
                put(String(index + 1),x,1189,24,"#bed9d3",600,52);
            }
            put(`本年連續紀錄最多 ${recap.streak} 天`,100,1295,30,"#c1e5dd",600);
        } else {
            put("我的書房",100,974,49,"#e7f5ef",720);
            put(`輕小說書架已讀 ${countFormatter.format(recap.shelf.novelVolumes)} 冊`,100,1054,35,"#c1e5dd",600);
            put(`在 ${recap.year} 年留下 ${countFormatter.format(recap.days)} 天足跡`,100,1120,35,"#c1e5dd",600);
            put("動畫 · 漫畫 · 輕小說",100,1295,32,"#ffce83",650);
        }
        return canvas;
    }

    function mount(root, ctx) {
        const doc = root.ownerDocument;
        const view = doc.defaultView || host;
        const today = Number(dayKey(new Date()).slice(0,4));
        const data = { items:ctx.items,watchHistory:ctx.watchHistory,mangaHistory:ctx.mangaHistory };
        const choices = eligibleItems(ctx.items);
        const selected = new Set(), ratings = new Set();
        const objectUrls = new Set();
        let state = normalize(ctx.state || {});
        let draftName = state.profile?.name || "";
        let year = today, chooseLatest = true, playing = null;
        let tab = "recap", friendId = null;
        let inputText = "", outputText = "", consentVersion = 0;
        let pending = false, disposed = false, stale = false;
        let invalidateView = () => {};
        const live = () => !disposed && !ctx.signal?.aborted;
        const clearUrls = () => {
            for (const url of objectUrls) view.URL.revokeObjectURL(url);
            objectUrls.clear();
        };
        const cleanup = () => {
            disposed = true;
            playing?.();
            clearUrls();
            ctx.signal?.removeEventListener("abort",cleanup);
            root.removeEventListener("library-shelf-changed",shelfChanged);
        };
        ctx.signal?.addEventListener("abort",cleanup,{ once:true });

        function el(tag, className = "", text = "") {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (text) node.textContent = text;
            return node;
        }
        function button(text, action, style = "") {
            const node = el("button",["lib-btn",style].filter(Boolean).join(" "),text);
            node.type = "button";
            node.addEventListener("click",() => { if (live()) action(); });
            return node;
        }
        function section(title, description = "") {
            const block = el("section","lib-section");
            const head = el("header","lib-head"), text = el("div");
            text.append(el("h3","",title));
            if (description) text.append(el("p","lib-meta",description));
            head.append(text);
            block.append(head);
            return block;
        }
        function statusLine(container) {
            const line = el("p","lib-status");
            line.setAttribute("role","status");
            container.append(line);
            return (text,error = false) => {
                if (!live()) return;
                line.textContent = text;
                line.classList.toggle("lib-alert",error);
            };
        }
        function valueCards(entries) {
            const metrics = el("div","lib-metrics");
            for (const [label,value] of entries) {
                const tile = el("div");
                tile.append(el("strong","",countFormatter.format(value)),el("span","",label));
                metrics.append(tile);
            }
            return metrics;
        }
        function prepareDownload(blob, filename, title) {
            const url = view.URL.createObjectURL(blob);
            objectUrls.add(url);
            const link = el("a","lib-btn",title);
            // Keep the blob URL out of the link that can be opened or saved
            // from a context menu. Only a checked activation starts a download.
            link.href = "#";
            link.addEventListener("click",event => {
                event.preventDefault();
                if (!link.isConnected || !checkCurrent() || !objectUrls.has(url)) return;
                const target = el("a");
                target.href = url;
                target.download = filename;
                doc.body.append(target);
                target.click();
                target.remove();
                checkCurrent();
            });
            return { link,url };
        }
        function guardPreview(node, events) {
            for (const name of events) {
                node.addEventListener(name,event => {
                    if (!node.isConnected || !checkCurrent()) event.preventDefault();
                });
            }
        }
        async function save(next) {
            await ctx.save(normalize(next));
            state = normalize(next);
        }
        async function run(trigger, announce, action, sharesLibrary = false) {
            if (pending || !live() || (sharesLibrary && !checkCurrent())) return;
            pending = true;
            trigger.disabled = true;
            try { await action(); }
            catch (error) {
                if (!sharesLibrary || checkCurrent()) announce(error?.message || "這次操作未完成。",true);
            }
            finally {
                pending = false;
                if (live()) trigger.disabled = sharesLibrary && stale;
            }
        }
        function profile(name, nextRevision = false) {
            const previous = state.profile;
            const display = displayText(name,32);
            const id = previous?.id || view.crypto.randomUUID();
            return { id, name:display, revision:revision((previous?.revision || 0) + Number(nextRevision),0) };
        }
        let checkNickname;
        function nameField(onChange) {
            const field = el("div","lib-form");
            const label = el("label","","分享暱稱");
            const input = el("input");
            input.value = draftName;
            input.maxLength = 64;
            input.required = true;
            input.placeholder = "必填，最多 32 個字";
            const issue = el("span","lib-alert");
            issue.id = "lib-share-name-error";
            issue.hidden = true;
            // Keep the accessible name stable. Focusing the field announces the error as its description.
            checkNickname = () => {
                try { displayText(input.value,32); return true; }
                catch {
                    issue.textContent = !input.value.trim() ? "請先填寫分享暱稱。" :
                        [...input.value.trim()].length > 32 ? "分享暱稱最多 32 個字。" : "請移除暱稱中的特殊控制字元。";
                    issue.hidden = false;
                    input.setAttribute("aria-invalid","true");
                    input.setAttribute("aria-describedby",issue.id);
                    input.focus({preventScroll:true});
                    field.scrollIntoView({block:"center",behavior:"instant"});
                    return false;
                }
            };
            input.addEventListener("input",() => {
                issue.hidden = true;
                input.removeAttribute("aria-invalid");
                input.removeAttribute("aria-describedby");
                draftName = input.value;
                outputText = "";
                consentVersion++;
                onChange?.();
            });
            label.append(input);
            field.append(label,issue);
            return field;
        }
        function yearField(recap) {
            const label = el("label","","年份（台北時間）"), select = el("select");
            for (const candidate of recap.availableYears) {
                const option = el("option","",String(candidate));
                option.value = String(candidate);
                option.selected = candidate === year;
                select.append(option);
            }
            select.addEventListener("change",() => {
                year = Number(select.value);
                render();
                body.querySelector("select")?.focus({preventScroll:true});
            });
            label.append(select);
            return label;
        }

        const nav = el("nav","lib-switch");
        nav.setAttribute("aria-label","足跡");
        const staleNotice = el("p","lib-status lib-alert");
        staleNotice.setAttribute("role","status");
        staleNotice.hidden = true;
        const body = el("div","lib-stack");
        const tabs = new Map([["recap","年度回顧"],["image","分享圖片"],["friends","好友書單"]].map(([key,title]) =>
            [key,button(title,() => { if (!pending) { tab = key; render(); } })]));
        nav.append(...tabs.values());
        root.replaceChildren(nav,staleNotice,body);
        root.addEventListener("library-shelf-changed",shelfChanged);

        function invalidateLibrary() {
            if (stale) return;
            stale = true;
            if (tab !== "friends") interruptedYear.set(doc,year);
            playing?.(true);
            consentVersion++;
            selected.clear();
            ratings.clear();
            outputText = "";
            clearUrls();
            staleNotice.hidden = false;
            staleNotice.textContent = "收藏或歷史紀錄已更新，分享內容已清除。請重新開啟足跡，核對後再分享。";
            invalidateView();
        }
        function checkCurrent() {
            if (!live() || stale) return false;
            if (typeof ctx.isCurrent !== "function") return true;
            try { if (ctx.isCurrent() === true) return true; }
            catch { /* Treat an unreadable snapshot as stale. */ }
            invalidateLibrary();
            return false;
        }
        function shelfChanged() {
            if (!live()) return;
            if (typeof ctx.isCurrent === "function") checkCurrent();
            else invalidateLibrary();
        }

        function yearWorks({anime,manga,missing}) {
            const group = el("details","lib-section at-year-list");
            group.append(el("summary","","當年看過與讀過的作品"));
            const list = el("div","lib-stack");
            group.append(list);
            const note = missing ? "部分紀錄已找不到對應作品，仍計入總量。" : "";
            list.append(el("p","lib-meta","依目前收藏的名稱顯示。"+note));
            for (const [kind,works] of [["動畫",anime],["漫畫",manga]]) {
                if (!works.length) continue;
                const box = el("section","at-year-ranking");
                box.append(el("h4","",kind+(kind==="動畫"?" · 依觀看集數":" · 依閱讀天數")));
                const rows = el("ol");
                let shown = 0;
                const more = button("再看 10 部"+kind,append);
                function append() {
                    const start = shown;
                    const last = Math.min(works.length,shown+10);
                    while (shown < last) {
                        const item = works[shown++];
                        const row = el("li");
                        const name = el("strong","",item.title);
                        const info = kind==="動畫" ? countFormatter.format(item.amount)+" 集" :
                            [item.days+" 天",item.amount && countFormatter.format(item.amount)+" 話",
                                item.volumes && countFormatter.format(item.volumes)+" 冊"].filter(Boolean).join(" · ");
                        row.append(el("span","",String(item.rank).padStart(2,"0")),name,el("span","lib-meta",info));
                        rows.append(row);
                    }
                    more.hidden = shown === works.length;
                    if (start) {
                        const first = rows.children[start];
                        first.tabIndex = -1;
                        first.focus({preventScroll:true});
                        first.scrollIntoView({block:"center"});
                    }
                }
                append();
                box.append(rows,more);
                list.append(box);
            }
            return group;
        }

        function play(trigger,annual,posterOnly,notice) {
            if (pending || playing || !checkCurrent()) return;
            playing = Story.open(trigger,annual,{
                current:checkCurrent,prepareDownload,clearUrls,posterOnly,onClose:()=>{ playing=null; }
            });
            if (!playing && !stale) notice("無法開啟播放器，仍可在年度回顧展開作品與統計。",true);
        }

        function showRecap() {
            if (stale) return;
            let annual = buildYear(data,year);
            const resume = interruptedYear.get(doc);
            interruptedYear.delete(doc);
            if (chooseLatest && annual.recap.availableYears.includes(resume)) {
                year = resume;
                annual = buildYear(data,year);
            } else if (chooseLatest && !annual.recap.days && annual.recap.availableYears.length>1) {
                year = annual.recap.availableYears[1];
                annual = buildYear(data,year);
            }
            chooseLatest = false;
            const {recap,highlights} = annual;
            const dates = el("div","at-year-picker");
            dates.append(yearField(recap));
            body.append(dates);
            if (recap.days) {
                const launch = button("",()=>play(launch,annual,false,notice),"at-year-cover");
                launch.setAttribute("aria-label","播放 "+year+" 年度回顧");
                const copy = el("span","at-year-cover-copy");
                copy.append(el("span","at-year-cover-label",recap.days+" 天的動漫足跡"),
                    el("strong","",String(year)),el("span","at-year-cover-cta","播放年度回顧"));
                launch.append(Story.cover(doc),copy);
                const shortcuts = el("div","at-year-shortcuts");
                const poster = button("直接看海報",()=>play(poster,annual,true,notice),"lib-quiet");
                const notice = statusLine(shortcuts);
                notice("點兩側翻頁，可暫停");
                shortcuts.append(poster);
                body.append(launch,shortcuts);
                body.append(yearWorks(highlights));
            } else {
                const blank = section("這一年還沒有足跡","記下第一集動畫或第一話漫畫，就能播放年度回顧。直接修改進度不會新增歷史。");
                blank.classList.add("at-year-blank");
                const other = recap.availableYears.find(n=>n!==today);
                const actions = el("div","lib-actions");
                if (other) {
                    actions.append(button("看 "+other+" 年回顧",()=>{year=other;render();},"lib-primary"));
                } else {
                    const anime = el("button","lib-btn lib-primary",recap.shelf.anime ? "去記動畫進度" : "找第一部動畫");
                    anime.type = "button";
                    anime.dataset.hub = recap.shelf.anime ? "visit" : "add-anime";
                    anime.dataset.hubKey = "anime";
                    const manga = el("button","lib-btn","前往漫畫");
                    manga.type = "button";
                    manga.dataset.hub = "visit";
                    manga.dataset.hubKey = "manga";
                    actions.append(anime,manga);
                }
                blank.append(actions);
                body.append(blank);
            }
            const overview = el("details","lib-section at-year-list");
            overview.append(el("summary","","統計與成就徽章"),valueCards([
                ["觀看集數",recap.episodes],["其中重看集數",recap.rewatchEpisodes],
                ["漫畫閱讀話數",recap.chapters],["漫畫閱讀冊數",recap.volumes],
                ["留下足跡的天數",recap.days],["最長連續天數",recap.streak],
                ["有觀看紀錄的動畫",recap.watchedTitles],["有閱讀紀錄的漫畫",recap.readTitles]
            ]));
            const collection = section("目前收藏進度","輕小說只有書架累積冊數，不列入年度紀錄。");
            collection.append(valueCards([["已看完動畫",recap.shelf.completedAnime],["輕小說已讀冊數",recap.shelf.novelVolumes]]));
            const badges = section("成就徽章");
            const grid = el("div","lib-grid");
            for (const badge of recap.badges) {
                const card = el("article","lib-card");
                card.append(el("span",badge.earned ? "lib-tag is-good" : "lib-tag",badge.earned ? "已獲得" : "未獲得"),
                    el("h4","",badge.title),el("p","lib-meta",badge.description));
                grid.append(card);
            }
            badges.append(grid);
            overview.append(collection,badges);
            body.append(overview);
            invalidateView = () => body.replaceChildren();
        }

        function showImage() {
            const block = section("具名圖片","名片和年卡會印上暱稱，可先預覽再下載。");
            const form = el("div","lib-form"), fields = el("div","lib-fields");
            const actions = el("div","lib-actions");
            const result = el("div","lib-stack lib-share-result");
            const tools = el("div","lib-actions"), image = el("div","lib-share-image");
            const announce = statusLine(result);
            result.append(tools);
            function clearPreview() {
                clearUrls();
                tools.replaceChildren();
                image.replaceChildren();
                announce("");
            }
            const stats = buildRecap(data,year);
            const dates = el("div","at-year-picker");
            const poster = button("年度海報（不含暱稱）",()=>{
                if (pending || stale) return;
                clearPreview();
                play(poster,buildYear(data,year),true,announce);
            },"lib-primary");
            dates.append(yearField(stats));
            body.append(dates);
            if (stats.days) body.append(poster);
            else body.append(el("p","lib-meta","這一年尚無紀錄，年卡的統計會是 0。"));
            fields.append(nameField(clearPreview));
            form.append(fields,actions);
            block.append(form,result,image);
            const storedName = button("儲存暱稱",() => run(storedName,announce,async () => {
                if (!checkNickname()) return;
                await save({ ...state,profile:profile(draftName) });
                announce("暱稱已儲存。");
            }));
            const generate = type => {
                const canvas = doc.createElement("canvas");
                return new Promise((resolve,reject) => {
                    try {
                        drawShareImage(canvas,type,draftName,buildRecap(data,year));
                        canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("無法建立 PNG 圖片。")),"image/png");
                    } catch (error) { reject(error); }
                });
            };
            function previewButton(title,type) {
                const trigger = button(title,() => run(trigger,announce,async () => {
                    if (!checkNickname()) return;
                    const requestedName = draftName, requestedYear = year;
                    clearPreview();
                    const blob = await generate(type);
                    if (!checkCurrent() || draftName !== requestedName || year !== requestedYear) return;
                    const filename = type === "card" ? "anime-tracker-card.png" : `anime-tracker-${year}-recap.png`;
                    const { link,url } = prepareDownload(blob,filename,"下載 PNG");
                    const preview = el("img","lib-image");
                    // Reserve the 3:4 frame before Blob decoding. Otherwise the
                    // first layout in Chromium/Gecko measures a zero-height image.
                    preview.width = 1080;
                    preview.height = 1440;
                    preview.src = url;
                    preview.alt = title.replace("製作","") + "預覽";
                    guardPreview(preview,["contextmenu","dragstart"]);
                    tools.append(link);
                    const file = new view.File([blob],filename,{ type:"image/png" });
                    const metadata = { files:[file],title:preview.alt };
                    if (typeof view.navigator.share === "function" && view.navigator.canShare?.(metadata)) {
                        tools.append(button("系統分享",async () => {
                            if (!preview.isConnected || !checkCurrent()) return;
                            try {
                                await view.navigator.share(metadata);
                                checkCurrent();
                            } catch (error) {
                                if (checkCurrent() && error?.name !== "AbortError") announce("分享面板無法開啟，仍可下載 PNG。",true);
                            }
                        },"lib-primary"));
                    }
                    image.replaceChildren(preview);
                    announce("圖片已建立。");
                    // Position the review controls and the entire image together on small phones.
                    const bounds = result.getBoundingClientRect();
                    const hero = root.closest(".library-studio")?.querySelector(".lib-hero");
                    const sticky = hero && view.getComputedStyle(hero).position === "sticky";
                    const top = sticky ? hero.offsetHeight + (parseFloat(view.getComputedStyle(hero).top) || 0) + 8 : 8;
                    if (bounds.top < top || image.getBoundingClientRect().bottom > view.innerHeight) {
                        // The main navigation's scroll-padding does not apply in the book room.
                        view.scrollBy({top:bounds.top-top,behavior:"instant"});
                    }
                    link.focus({ preventScroll:true });
                },true),"lib-primary");
                return trigger;
            }
            const card = previewButton("製作個人名片","card");
            const recap = previewButton("製作具名年卡","recap");
            actions.append(card,recap,storedName);
            invalidateView = () => {
                clearPreview();
                card.disabled = recap.disabled = poster.disabled = true;
            };
            if (stale) invalidateView();
            body.append(block);
        }

        function showFriends() {
            const exportBlock = section("選擇分享作品","好友書單會包含你勾選的作品名稱、來源識別碼，以及另行勾選的評分。");
            const exportForm = el("div","lib-form"), chooser = el("div","lib-list"), controls = el("div","lib-actions");
            const output = el("div","lib-stack");
            function clearExchange() {
                outputText = "";
                clearUrls();
                output.replaceChildren();
            }
            function selectionChanged() {
                consentVersion++;
                clearExchange();
                renderFriendsList();
                selectedWorkCount();
            }
            const search = el("input");
            search.type = "search";
            const labeledSearch = el("label","","搜尋可配對的作品");
            labeledSearch.append(search);
            const chosenCount = el("p","lib-meta");
            const selectedWorkCount = () => { chosenCount.textContent = `已選 ${selected.size} 部作品，${ratings.size} 筆評分`; };
            let shown = 20;
            function renderChoices() {
                if (stale) {
                    chooser.replaceChildren();
                    return;
                }
                const query = search.value.toLocaleLowerCase("zh-TW").trim();
                const matches = choices.filter(choice => choice.work.title.toLocaleLowerCase("zh-TW").includes(query));
                const lines = matches.slice(0,shown).map(choice => {
                    const box = el("article","lib-card"), pick = el("label","lib-check"), rated = el("label","lib-check");
                    const workBox = el("input"), ratingBox = el("input");
                    workBox.type = ratingBox.type = "checkbox";
                    workBox.checked = selected.has(choice.key);
                    ratingBox.checked = ratings.has(choice.key);
                    ratingBox.disabled = !workBox.checked || choice.rating === null;
                    workBox.addEventListener("change",() => {
                        if (workBox.checked) selected.add(choice.key);
                        else { selected.delete(choice.key); ratings.delete(choice.key); ratingBox.checked = false; }
                        ratingBox.disabled = !workBox.checked || choice.rating === null;
                        selectionChanged();
                    });
                    ratingBox.addEventListener("change",() => {
                        if (ratingBox.checked) ratings.add(choice.key);
                        else ratings.delete(choice.key);
                        selectionChanged();
                    });
                    pick.append(workBox,el("span","",`${choice.work.title}（${kinds[choice.work.kind]}）`));
                    rated.append(ratingBox,el("span","",choice.rating === null ? "尚未評分" : `分享 ${choice.rating} 分`));
                    ratingBox.setAttribute("aria-label",`分享 ${choice.work.title} 的評分`);
                    box.append(pick,rated);
                    return box;
                });
                if (!lines.length) lines.push(el("p","lib-empty","沒有相符的作品。好友比較只使用可核對的作品來源。"));
                if (matches.length > shown) lines.push(button("顯示更多作品",() => { shown += 20; renderChoices(); }));
                chooser.replaceChildren(...lines);
            }
            search.addEventListener("input",() => { shown = 20; renderChoices(); });
            if (choices.some(choice => choice.key === ctx.focusKey)) {
                search.value = choices.find(choice => choice.key === ctx.focusKey).work.title;
            }
            selectedWorkCount();
            renderChoices();
            exportForm.append(nameField(clearExchange),labeledSearch,chosenCount,chooser,controls,output);
            exportBlock.append(exportForm);
            const announce = statusLine(exportBlock);
            function showExchange() {
                if (!outputText || stale) return;
                clearUrls();
                const label = el("label","","書單交換文字"), text = el("textarea");
                text.value = outputText;
                text.readOnly = true;
                text.rows = 4;
                guardPreview(text,["copy","contextmenu","dragstart"]);
                label.append(text);
                const actions = el("div","lib-actions");
                const { link } = prepareDownload(new view.Blob([text.value],{type:"application/json"}),"anime-tracker-friends.json","下載好友書單");
                actions.append(link,
                    button("複製書單文字",async () => {
                        if (!text.isConnected || !checkCurrent()) return;
                        try {
                            await view.navigator.clipboard.writeText(text.value);
                            if (checkCurrent() && text.isConnected) announce("已複製書單。");
                        } catch {
                            if (!checkCurrent() || !text.isConnected) return;
                            text.focus();
                            text.select();
                            announce("書單文字已選取，可使用裝置的複製功能。");
                        }
                    }));
                output.replaceChildren(label,actions);
            }
            const create = button("建立好友書單",() => run(create,announce,async () => {
                if (!selected.size) throw Error("請先勾選想分享的作品。");
                if (!checkNickname()) return;
                const nextProfile = profile(draftName,true);
                const packet = createExchange(nextProfile,choices,selected,ratings);
                const version = consentVersion;
                await save({ ...state,profile:nextProfile });
                if (!checkCurrent()) return;
                if (version !== consentVersion) {
                    announce("分享選擇已更新，請重新建立書單。");
                    return;
                }
                outputText = JSON.stringify(packet);
                showExchange();
                announce(`已建立第 ${packet.revision} 版書單，可下載或複製給好友。`);
            },true),"lib-primary");
            controls.append(create);
            showExchange();

            const imports = section("接收好友書單","選擇 JSON 檔或貼上好友提供的交換文字，確認後才會加入這台裝置。");
            const importForm = el("div","lib-form"), fileLabel = el("label","","好友書單檔案"), textLabel = el("label","","好友書單文字");
            const file = el("input"), textarea = el("textarea"), importActions = el("div","lib-actions");
            file.type = "file";
            file.accept = ".json,application/json";
            textarea.rows = 4;
            textarea.maxLength = maxPacketBytes;
            textarea.value = inputText;
            textarea.addEventListener("input",() => { inputText = textarea.value; });
            exportBlock.querySelector(".lib-head").append(button("接收書單",() => {
                textarea.scrollIntoView({ block:"center" });
                textarea.focus({ preventScroll:true });
            },"lib-quiet"));
            fileLabel.append(file);
            textLabel.append(textarea);
            importForm.append(fileLabel,textLabel,importActions);
            imports.append(importForm);
            const received = statusLine(imports);
            file.addEventListener("change",async () => {
                const item = file.files?.[0];
                if (!item) return;
                try {
                    if (item.size > maxPacketBytes) throw Error("好友書單不可超過 512 KiB。");
                    const editing = inputText;
                    const text = new TextDecoder("utf-8",{ fatal:true }).decode(await item.arrayBuffer());
                    if (live() && item === file.files?.[0] && editing === inputText) {
                        textarea.value = inputText = text;
                        received("已載入文字，請確認後加入或更新。");
                    }
                } catch (error) { received(error?.message || "無法讀取這份檔案。",true); }
            });
            const accept = button("加入或更新好友",() => run(accept,received,async () => {
                const packet = parseExchange(inputText);
                const next = acceptExchange(state,packet);
                if (next.status !== "same") await save(next.state);
                friendId = packet.id;
                renderFriendsList();
                received(next.status === "same" ? "這份書單已在好友清單中。" : "已儲存好友書單。");
            }),"lib-primary");
            importActions.append(accept);

            const friendsBlock = section("我的好友");
            const friendList = el("div","lib-list");
            friendsBlock.append(friendList);
            const friendStatus = statusLine(friendsBlock);
            function renderFriendsList() {
                if (!live()) return;
                const cards = state.friends.map(friend => {
                    const card = el("article","lib-card"), heading = el("div","lib-row"), info = el("div","lib-grow");
                    info.append(el("h4","",friend.name),el("p","lib-meta",`已分享 ${friend.works.length} 部作品 · 第 ${friend.revision} 版`));
                    const toggle = button(friendId === friend.id ? "收起書單" : "查看書單",() => {
                        friendId = friendId === friend.id ? null : friend.id;
                        renderFriendsList();
                    });
                    toggle.setAttribute("aria-expanded",String(friendId === friend.id));
                    heading.append(info,toggle);
                    card.append(heading);
                    if (friendId !== friend.id) return card;
                    const detail = el("ul","lib-list");
                    for (const work of friend.works) {
                        detail.append(el("li","",`${work.title}（${kinds[work.kind]}）${work.rating === undefined ? "" : ` · ${work.rating} 分`}`));
                    }
                    const result = el("div","lib-stack"), actions = el("div","lib-actions");
                    const remove = button("移除好友",() => run(remove,friendStatus,async () => {
                        if (!view.confirm(`移除「${friend.name}」及這台裝置上的好友書單？`)) return;
                        await save({ ...state,friends:state.friends.filter(entry => entry.id !== friend.id) });
                        friendId = null;
                        renderFriendsList();
                        friendStatus("已移除好友。");
                    }),"lib-danger");
                    const compare = button("比較我勾選的作品",() => {
                        if (!checkCurrent()) return;
                        const comparison = compareWorks(selectWorks(choices,selected,ratings),friend);
                        const heading = el("p","lib-meta",`共同作品 ${comparison.shared.length} 部 · 共同評分 ${comparison.ratedCount} 部`);
                        const scoreLabel = el("p","lib-note",comparison.match === null
                            ? "有共同評分後可計算契合度。請先在上方勾選想比較的作品及評分。"
                            : `評分契合度 ${comparison.match}%（共同作品每差 1 分扣 10 個百分點的平均）`);
                        const titles = el("ul","lib-list");
                        for (const work of comparison.shared) {
                            titles.append(el("li","",work.title + (work.localRating !== null && work.friendRating !== null
                                ? ` · 我 ${work.localRating} 分 · 好友 ${work.friendRating} 分` : "")));
                        }
                        result.replaceChildren(heading,scoreLabel,titles);
                    });
                    compare.disabled = stale;
                    actions.append(compare,remove);
                    card.append(detail,actions,result);
                    return card;
                });
                friendList.replaceChildren(...(cards.length ? cards : [el("p","lib-empty","還沒有好友書單。")]));
            }
            invalidateView = () => {
                clearExchange();
                renderChoices();
                selectedWorkCount();
                renderFriendsList();
                create.disabled = search.disabled = true;
                announce("");
            };
            if (stale) invalidateView();
            else renderFriendsList();
            body.append(exportBlock,imports,friendsBlock);
        }

        function render() {
            clearUrls();
            invalidateView = () => {};
            for (const [key,node] of tabs) node.setAttribute("aria-pressed",String(key === tab));
            body.replaceChildren();
            if (tab === "recap") showRecap();
            else if (tab === "image") showImage();
            else showFriends();
        }
        checkCurrent();
        render();
        return cleanup;
    }

    return { normalize, mount, buildRecap, buildYear, eligibleItems, createExchange, parseExchange, acceptExchange, compareWorks, drawShareImage, packetFormat };
});
