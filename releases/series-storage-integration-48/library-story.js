(function (root, factory) {
    const api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.LibraryStory = api;
})(globalThis, function (host) {
    "use strict";

    const counts = new Intl.NumberFormat("zh-TW");
    const format = n => counts.format(n);
    const hourInTaipei = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Taipei",hour:"2-digit",hourCycle:"h23"});
    const localId = value => Number.isSafeInteger(value) || (typeof value === "string" && value.trim()) ? String(value) : "";
    const shortDate = day => Number(day.slice(5,7))+" 月 "+Number(day.slice(8,10))+" 日";
    const bands = [
        ["深夜","00:00 – 05:59","深夜漫遊者"],["早晨","06:00 – 11:59","晨光探險家"],
        ["午後","12:00 – 17:59","午後旅行家"],["夜晚","18:00 – 23:59","星夜收藏家"]
    ];

    // Events have already been deduplicated, filtered and assigned to a Taipei
    // year by LibraryReader. Never join on a title, provider ID or saved label.
    function highlights(events, items, eventTime) {
        const shelf = { anime:new Map(), manga:new Map() };
        for (const item of items) {
            if (!item || !Object.hasOwn(shelf,item.kind)) continue;
            const id = localId(item.raw?.id);
            if (!id) continue;
            const title = typeof item.title === "string" ? item.title.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,"").trim() : "";
            const map = shelf[item.kind];
            // A reused ID is not evidence for naming activity older than
            // this local entry. Undated legacy rows can still match by ID.
            const created = eventTime(item.raw.createdAt);
            const start = Math.max(...[Number.isFinite(created) ? created : eventTime(item.raw.addedAt),
                eventTime(item.raw.trackingLifecycleResetAt)].filter(Number.isFinite));
            map.set(id,map.has(id) || !title || item.raw.deletedAt || item.raw.category === "_deleted" ? null :
                {title, start, owner:localId(item.workId), amount:0, volumes:0, dates:new Set()});
        }
        const times = [0,0,0,0], bandDays = bands.map(()=>new Set());
        const dates = new Set(), months = Array(12).fill(0);
        let earliest = null, missing = false;
        for (const event of events) {
            const target = shelf[event.kind].get(localId(event.target));
            // A restored manga history may refer to a different work with the
            // same local media ID. Only display a title on an unambiguous match.
            const match = target && event.at >= target.start &&
                (event.kind === "anime" || (target.owner && target.owner === localId(event.owner)));
            if (match) {
                target.amount += event.amount;
                target.volumes += event.volumes;
                target.dates.add(event.day);
            } else missing = true;
            if (!earliest || event.at < earliest.at) {
                earliest = {at:event.at,day:event.day,title:match ? target.title : ""};
            }
            dates.add(event.day);
            const bucket = Math.floor(Number(hourInTaipei.format(event.at))/6);
            times[bucket]++;
            bandDays[bucket].add(event.day);
        }
        let start, last, run = 0, longest = 0, span = null;
        for (const day of [...dates].sort()) {
            months[Number(day.slice(5,7))-1]++;
            if (!last || Date.parse(day) - Date.parse(last) !== 86400000) {
                start = day;
                run = 0;
            }
            if (++run > longest) {
                span = {start, end:day};
                longest = run;
            }
            last = day;
        }
        function rank(kind) {
            const list = [];
            for (const row of shelf[kind].values()) {
                if (!row?.dates.size) continue;
                const days = row.dates.size;
                list.push({title:row.title,amount:row.amount,volumes:row.volumes,days,score:kind === "anime" ? row.amount : days});
            }
            list.sort((a,b) => b.score - a.score || a.title.localeCompare(b.title,"zh-TW"));
            for (let i=0; i<list.length; i++) {
                list[i].rank = i && list[i].score === list[i-1].score ? list[i-1].rank : i+1;
            }
            return list;
        }
        const peak = Math.max(...months);
        const peakMonths = peak ? months.flatMap((n,i) => n === peak ? [i+1] : []) : [];
        const high = Math.max(...times);
        const slot = times.indexOf(high);
        const rhythm = high >= 3 && times.lastIndexOf(high) === slot ?
            {label:bands[slot][0], range:bands[slot][1], count:high, total:events.length, slot,
                persona:bandDays[slot].size >= 3 ? bands[slot][2] : null} : null;
        return { first:earliest && {day:earliest.day,title:earliest.title}, missing, span, months, peak, peakMonths, rhythm,
            anime:rank("anime"), manga:rank("manga") };
    }

    function sequence({recap:r, highlights:h}) {
        if (!r.days) return [];
        const steps = ["opening"];
        if (r.episodes) steps.push("anime");
        if (r.chapters || r.volumes) steps.push("manga");
        if (r.days > 1) steps.push("months");
        if (r.streak > 1) steps.push("streak");
        if (h.rhythm) steps.push("rhythm");
        steps.push("poster");
        return steps;
    }

    function el(doc, tag, cls, text) {
        const node = doc.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    // All paths are locally authored geometry. No history strings, remote
    // images, fonts or user-entered content enter this markup.
    function art(doc, mode) {
        const node = el(doc,"div","at-year-art");
        node.setAttribute("aria-hidden","true");
        const spark = (x,y,s,color="var(--star)") =>
            '<path transform="translate('+x+' '+y+') scale('+s+')" fill="'+color+'" d="M0 -40Q4 -4 40 0Q4 4 0 40Q-4 4 -40 0Q-4 -4 0 -40"/>';
        const stripes = (n,draw) => Array.from({length:n},(_,i)=>draw(i)).join("");
        const ellipse = (rx,ry,w,c) => '<ellipse rx="'+rx+'" ry="'+ry+'" fill="none" stroke="'+c+'" stroke-width="'+w+'"/>';
        const sun = (x,y,s,n,c) => {
            const points = stripes(n*2,i => {
                const a=i*Math.PI/n, r=i%2?s*.62:s;
                return (Math.sin(a)*r).toFixed(2)+","+(Math.cos(a)*r).toFixed(2)+" ";
            });
            return '<polygon fill="'+c+'" transform="translate('+x+' '+y+')" points="'+points+'"/>';
        };
        const stars = mode === "cover" ? "" : spark(90,57,.49)+spark(422,202,.36)+spark(408,186,.16)+spark(55,201,.24,"var(--paper)");
        let drawing;
        if (mode === "opening" || mode === "cover") {
            drawing = '<g transform="translate(238 137) rotate(-19)">'+
                stripes(6,i=>ellipse(233-i*12,65-i*6,i===5?4:1.7,"var(--line)"))+'</g>'+
                '<g class="at-year-orbit">'+sun(242,133,112,16,"var(--flare)")+'</g>'+
                '<circle cx="242" cy="133" r="59" fill="var(--ink)"/>'+
                '<path d="M14 234Q225 208 376 91Q195 194 12 208Z" fill="var(--star)"/>'+
                spark(361,90,1.42)+spark(245,133,.75,"var(--paper)")+stars;
        } else if (mode === "anime") {
            drawing = '<g transform="translate(254 132) rotate(-14)">'+
                stripes(7,i=>'<path d="M-254 '+(i*22-66)+' H-34" stroke="var(--line)" stroke-width="'+(i===3?12:4)+'"/>')+
                sun(0,0,126,15,"var(--flare)")+'<circle r="79" fill="var(--ink)"/>'+
                '<path d="M-21 -42L48 0L-21 42Z" fill="var(--star)"/></g>'+stars;
        } else if (mode === "manga") {
            drawing = '<g transform="translate(235 224)">'+stripes(11,i=>
                '<path d="M0 0L-51 -166Q0 -191 51 -174L0 0Z" transform="rotate('+(i-5)*16+')" fill="'+
                (i===5?"var(--star)":i%2?"var(--ink)":"var(--paper)")+'" stroke="var(--ink)" stroke-width="3"/>')+
                '<circle r="14" fill="var(--star)"/></g>'+spark(241,109,.84,"var(--ink)")+stars;
        } else if (mode === "streak") {
            drawing = '<g transform="translate(239 130) rotate(-12)">'+
                stripes(11,i=>'<g transform="translate('+(i-5)*30+' 0) rotate('+(i-5)*12+')">'+
                    ellipse(54,98,12,i===5?"var(--star)":i%2?"var(--ink)":"var(--flare)")+'</g>')+'</g>'+stars;
        } else if (mode === "daylight") {
            drawing = '<g class="at-year-orbit">'+sun(240,133,125,24,"var(--star)")+
                '<circle cx="240" cy="133" r="91" fill="var(--flare)"/>'+
                sun(240,133,79,12,"var(--star)")+'</g>'+
                '<g transform="translate(240 133) rotate(-12)">'+
                stripes(3,i=>ellipse(233-i*7,35+i*12,2,"var(--paper)"))+'</g>'+stars;
        } else {
            drawing = sun(240,128,117,32,"var(--flare)")+
                '<circle cx="239" cy="128" r="95" fill="var(--star)"/>'+
                '<path d="M235 33A95 95 0 0 1 235 223A138 138 0 0 0 235 33" fill="var(--ink)"/>'+
                '<g transform="translate(239 128) rotate(-18)">'+ellipse(220,47,5,"var(--paper)")+'</g>'+stars;
        }
        node.innerHTML = '<svg viewBox="0 0 480 266" width="480" height="266" fill="none" focusable="false">'+drawing+'</svg>';
        return node;
    }

    function cover(doc) {
        return art(doc,"cover");
    }

    function renderPage(container, step, {recap:r,highlights:h}) {
        const doc = container.ownerDocument, make = (tag,cls,s) => el(doc,tag,cls,s);
        const heading = text => make("h2","at-year-heading",text);
        const detail = text => make("p","at-year-detail",text);
        const value = (n,unit) => {
            const text = format(n);
            const display = make("p","at-year-number");
            if (text.length > 3) display.style.setProperty("--digits",String(text.length));
            display.append(make("strong","",text),make("span","",unit));
            return display;
        };
        if (step === "opening") {
            const origin = make("div","at-year-origin");
            origin.append(detail(shortDate(h.first.day)+"，你留下了第一筆紀錄"+(h.first.title?"":"。")));
            if (h.first.title) origin.append(make("b","at-year-title",h.first.title));
            container.append(art(doc,step),heading("這一年，故事陪你走過"),value(r.days,"天"),origin);
        } else if (step === "anime" || step === "manga") {
            const anime = step === "anime", list = h[step], top = list.slice(0,3);
            const total = anime ? r.episodes : (r.chapters || r.volumes);
            const unit = anime ? "集動畫" : r.chapters ? "話" : "冊";
            const extra = anime && r.rewatchEpisodes ? "其中重看 "+format(r.rewatchEpisodes)+" 集"
                : !anime && r.chapters && r.volumes ? "另有 "+format(r.volumes)+" 冊閱讀紀錄" : "";
            const lead = make("div","at-year-lead");
            lead.append(heading(anime?"這一年，你看了":"翻開漫畫，讀了"),value(total,unit));
            if (extra) lead.append(detail(extra));
            container.append(art(doc,step),lead);
            if (top.length) {
                const group = make("div","at-year-top");
                group.append(make("p","at-year-kicker",anime?"動畫排行 · 依觀看集數":"漫畫排行 · 依閱讀天數"));
                const ranks = make("ol","at-year-ranks");
                for (const row of top) {
                    const li = make("li");
                    li.append(make("span","at-year-place",String(row.rank).padStart(2,"0")),
                        make("b","at-year-title",row.title),make("span","at-year-total",format(row.score)+(anime?" 集":" 天")));
                    ranks.append(li);
                }
                group.append(ranks);
                container.append(group);
            } else {
                container.append(detail("保留了當年的紀錄，目前收藏裡已找不到對應作品。"));
            }
        } else if (step === "months") {
            const ties = h.peakMonths.length;
            const graph = make("div","at-year-bars");
            const label = ties === 1 ? "紀錄最密集的月份" : "並列最活躍的月份";
            const combo = make("div","at-year-lead");
            combo.append(heading(label),ties === 1 ? value(h.peakMonths[0],"月") : value(ties,"個月"),
                detail((ties===1?"這個月有 ":"每個月各有 ")+format(h.peak)+" 天留下足跡。"));
            graph.setAttribute("role","img");
            graph.setAttribute("aria-label",h.months.map((n,i)=> (i+1)+" 月 "+n+" 天").join("、"));
            for (const [i,n] of h.months.entries()) {
                const column = make("div",n === h.peak ? "is-peak" : "");
                const bar = make("div","at-year-bar");
                bar.style.setProperty("--size",n ? (n/h.peak*100)+"%" : "0%");
                bar.style.setProperty("--delay",i*36+"ms");
                column.append(bar,make("span","",String(i+1)));
                graph.append(column);
            }
            container.append(combo,graph,detail("每月有觀看或閱讀紀錄的天數"));
        } else if (step === "streak") {
            const range = shortDate(h.span.start)+" — "+shortDate(h.span.end);
            container.append(art(doc,step),heading("最長連續紀錄"),value(r.streak,"天"),detail(range),
                detail("這段日子，你每天都回來記下進度。"));
        } else if (step === "rhythm") {
            const rhythm = h.rhythm;
            const daylight = rhythm.slot === 1 || rhythm.slot === 2;
            const word = make("strong","at-year-word",rhythm.persona || rhythm.label);
            if (rhythm.persona) word.classList.add("at-year-persona");
            container.append(art(doc,daylight ? "daylight" : step),
                heading(rhythm.persona ? "你的年度稱號" : "你留下最多紀錄的時段"),word);
            if (rhythm.persona) container.append(detail("你在"+rhythm.label+"留下最多紀錄。"));
            container.append(detail("台北時間 "+rhythm.range+"，共 "+format(rhythm.count)+" 筆。"));
        }
    }

    function icon(doc,name) {
        const paths = {
            pause:"M8 5v14m8-14v14", play:"M7 4l12 8-12 8z", close:"M6 6l12 12M18 6L6 18",
            next:"M5 12h14m-6-6 6 6-6 6", back:"M19 12H5m6-6-6 6 6 6",
            replay:"M4 10a8 8 0 1 1 1 7m-1-7V4m0 6h6",
            download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5", share:"M12 3v12M7 8l5-5 5 5M7 11H4v10h16V11h-3"
        };
        const wrap = el(doc,"span","at-year-icon");
        wrap.setAttribute("aria-hidden","true");
        wrap.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+
            (name==="pause"?3.8:2.2)+'"><path d="'+paths[name]+'"/></svg>';
        return wrap;
    }

    function open(trigger, year, {current,prepareDownload,clearUrls,posterOnly,onClose}) {
        const steps = sequence(year), doc = trigger.ownerDocument, view = doc.defaultView;
        if (!steps.length || !current()) return null;
        const make = (tag,cls,s) => el(doc,tag,cls,s);
        const dialog = make("dialog","at-year-player");
        dialog.setAttribute("aria-label",year.recap.year+" 年度回顧");
        dialog.setAttribute("autofocus","");
        const abort = new view.AbortController(), options = {signal:abort.signal};
        const motion = view.matchMedia("(prefers-reduced-motion: reduce)");
        const duration = 9000;
        let index = -1, elapsed = 0, frame = 0, last = null, paused = motion.matches;
        let press = null, closed = false, inHistory = false, generation = 0;
        const active = () => !closed && dialog.isConnected && current();
        function button(label, action, symbol, style = "at-year-round") {
            const btn = make("button",style);
            btn.type = "button";
            btn.setAttribute("aria-label",label);
            btn.title = label;
            if (symbol) btn.append(icon(doc,symbol));
            btn.addEventListener("click",() => { if (active()) action(); });
            return btn;
        }
        const track = make("div","at-year-track");
        track.setAttribute("aria-hidden","true");
        const fills = steps.map(() => {
            const segment = make("span"), fill = make("i");
            segment.append(fill);
            track.append(segment);
            return fill;
        });
        const header = make("header","at-year-head");
        const brand = make("span","at-year-brand","ANIME TRACKER");
        brand.append(make("span","",year.recap.year));
        const toggle = button("暫停播放",() => setPause(!paused),"pause");
        const close = button("關閉回顧",() => end(true),"close");
        header.append(brand,toggle,close);
        const screen = make("div","at-year-screen");
        screen.setAttribute("aria-live","polite");
        screen.setAttribute("aria-atomic","true");
        const footer = make("footer","at-year-foot");
        const previous = button("上一頁",() => go(index-1),"back");
        const number = make("span","at-year-counter");
        const next = button("下一頁",() => go(index === steps.length-1 ? 0 : index+1),null,"at-year-next");
        footer.append(previous,number,next);
        dialog.append(track,header,screen,footer);

        function end(back = false) {
            if (closed) return;
            closed = true;
            generation++;
            abort.abort();
            view.cancelAnimationFrame(frame);
            clearUrls();
            if (dialog.open) dialog.close();
            dialog.remove();
            if (trigger.isConnected && back) trigger.focus({preventScroll:true});
            if (back && inHistory && view.history.state?.animeYearStory) view.history.back();
            onClose();
        }

        function tick(now) {
            frame = 0;
            if (closed || paused || press || doc.hidden || toggle.hidden) return;
            if (last != null) elapsed += now-last;
            last = now;
            if (elapsed >= duration) return go(index+1);
            fills[index].style.transform = "scaleX("+(elapsed/duration)+")";
            frame = view.requestAnimationFrame(tick);
        }
        function schedule() {
            view.cancelAnimationFrame(frame);
            last = null;
            const stopped = paused || press || doc.hidden || toggle.hidden;
            dialog.classList.toggle("is-paused",Boolean(stopped));
            if (!stopped && !closed) frame = view.requestAnimationFrame(tick);
        }
        function setPause(value) {
            paused = value;
            const name = paused ? "繼續播放" : "暫停播放";
            toggle.replaceChildren(icon(doc,paused ? "play" : "pause"));
            toggle.setAttribute("aria-label",name);
            toggle.title = name;
            schedule();
        }

        function showPoster(page) {
            const ticket = ++generation;
            const valid = () => ticket === generation && page.isConnected && active();
            const intro = make("h2","at-year-heading","把這一年帶走");
            const image = make("div","at-year-preview");
            const notice = make("p","at-year-privacy","只含年度統計，不含暱稱和作品名稱。");
            const actions = make("div","at-year-actions");
            const status = make("p","at-year-status","正在製作海報…");
            status.setAttribute("role","status");
            page.append(intro,image,notice,actions,status);
            function failed() {
                if (!valid()) return;
                status.textContent = "未能製作海報。";
                actions.replaceChildren(button("重試",() => go(index),"replay"));
            }
            try {
                const canvas = doc.createElement("canvas");
                host.LibraryYearPoster.draw(canvas,year.recap);
                canvas.toBlob(blob => {
                    if (!valid()) return;
                    if (!blob) return failed();
                    const filename = "anime-tracker-"+year.recap.year+"-story.png";
                    const {link,url} = prepareDownload(blob,filename,"下載海報");
                    const preview = make("img");
                    preview.alt = year.recap.year+" 年度海報預覽，"+year.recap.days+" 天、動畫 "+year.recap.episodes+
                        " 集、漫畫 "+year.recap.chapters+" 話、"+year.recap.volumes+" 冊";
                    preview.addEventListener("error",failed,{once:true});
                    preview.addEventListener("load",() => {
                        if (!valid()) return;
                        status.textContent = "";
                        link.className = "at-year-save";
                        link.prepend(icon(doc,"download"));
                        actions.append(link);
                        const nav = view.navigator;
                        if (typeof nav.share !== "function" || !view.File) return;
                        const file = new view.File([blob],filename,{type:"image/png"});
                        const payload = {files:[file],title:year.recap.year+" 年度回顧"};
                        try { if (!nav.canShare?.(payload)) return; }
                        catch { return; }
                        const share = button("分享海報",async () => {
                            if (!valid() || share.disabled) return;
                            status.textContent = "";
                            share.disabled = true;
                            try { await nav.share(payload); }
                            catch (error) {
                                if (valid() && error?.name !== "AbortError") status.textContent = "無法開啟分享，仍可下載海報。";
                            } finally { if (valid()) share.disabled = false; }
                        },"share","at-year-send");
                        share.append(make("span","","分享"));
                        actions.append(share);
                    },{once:true});
                    for (const type of ["contextmenu","dragstart"]) {
                        preview.addEventListener(type,event => { if (!valid()) event.preventDefault(); });
                    }
                    preview.src = url;
                    image.append(preview);
                },"image/png");
            } catch { failed(); }
        }

        function go(to) {
            if (to < 0 || to >= steps.length || !active()) return;
            index = to;
            generation++;
            clearUrls();
            press = null;
            elapsed = 0;
            const step = steps[index], final = step === "poster";
            dialog.dataset.step = step;
            const page = make("section","at-year-page");
            const position = (index+1)+" / "+steps.length;
            page.setAttribute("aria-label","第 "+(index+1)+" 頁，共 "+steps.length+" 頁");
            number.textContent = position;
            previous.disabled = !index;
            if (final && doc.activeElement === toggle) next.focus({preventScroll:true});
            toggle.hidden = final;
            const label = final ? "再看一次" : index === steps.length-2 ? "看海報" : "下一頁";
            next.setAttribute("aria-label",label);
            next.title = label;
            next.replaceChildren(make("span","",label),icon(doc,final?"replay":"next"));
            fills.forEach((fill,i)=>{ fill.style.transform = (i<index || final) ? "scaleX(1)" : "scaleX(0)"; });
            screen.replaceChildren(page);
            screen.scrollTop = 0;
            if (final) showPoster(page);
            else renderPage(page,step,year);
            // Never advance a long page before the reader can scroll to its end.
            if (!final && !paused && screen.scrollHeight > screen.clientHeight+1) setPause(true);
            else schedule();
        }

        function release() {
            if (!press) return;
            press = null;
            schedule();
        }
        screen.addEventListener("pointerdown",event => {
            if (!event.isPrimary || event.button!==0 || toggle.hidden || event.target.closest("a,button")) return;
            press = {x:event.clientX,y:event.clientY,id:event.pointerId,at:event.timeStamp};
            schedule();
        });
        screen.addEventListener("pointercancel",release);
        screen.addEventListener("pointerleave",release);
        screen.addEventListener("pointerup",event => {
            if (!press || press.id !== event.pointerId) return;
            const dx = event.clientX - press.x, dy = event.clientY - press.y, held = event.timeStamp - press.at;
            release();
            if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)*1.3) go(index + (dx < 0 ? 1 : -1));
            else if (held < 380 && Math.abs(dx)+Math.abs(dy) < 14) {
                const bounds = screen.getBoundingClientRect();
                const position = (event.clientX - bounds.left) / bounds.width;
                if (position < 1/3) go(index-1);
                else if (position > 2/3) go(index+1);
            }
        });
        dialog.addEventListener("keydown",event => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") go(index+(event.key === "ArrowRight" ? 1 : -1));
            else if (event.key === " " && !toggle.hidden && !event.target.closest("a,button")) setPause(!paused);
            else return;
            event.preventDefault();
        });
        dialog.addEventListener("cancel",event=>{event.preventDefault();end(true);});
        dialog.addEventListener("close",()=>end(true));
        doc.addEventListener("visibilitychange",()=>{
            if (doc.hidden) { press = null; setPause(true); }
            else if (active()) schedule();
        },options);
        motion.addEventListener("change",()=>{if (motion.matches) setPause(true);},options);
        view.addEventListener("popstate",()=>end(),options);
        doc.body.append(dialog);
        try { dialog.showModal(); }
        catch { end(); return null; }
        try {
            if (!view.history.state?.animeYearStory) {
                view.history.pushState({...view.history.state,animeYearStory:true},"");
            }
            inHistory = true;
        } catch { /* The visible close button works when navigation is unavailable. */ }
        setPause(paused);
        go(posterOnly ? steps.length-1 : 0);
        return end;
    }

    return { highlights, sequence, cover, open };
});
