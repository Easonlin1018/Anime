(async function () {
    "use strict";
    await window.animeUiReady;
    const section = document.getElementById("library-studio");
    if (!section) return;
    const V = window.AnimeTrackerV11, C = window.LibraryCore, S = window.LibrarySources;
    const modules = {hub:C,reader:window.LibraryReader,books:window.LibraryBooks,explore:window.LibraryExplore};
    const svg = path => `<svg aria-hidden="true" class="lib-icon" width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
    const tabs = [
        ["feed","新動態","M6 9a6 6 0 1 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8M10 21h4"],
        ["works","作品","M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z"],
        ["books","藏書","M3 3h4v18H3zM10 3v18m4-16 4-1 4 16-4 1z"],
        ["explore","探索","M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0m12-3-2 5-5 2 2-5z"],
        ["reader","足跡","M3 20h18M5 16v-5m7 5V4m7 12V8"]
    ];
    const labels = {anime:"動畫",manga:"漫畫",novel:"輕小說",related:"續作",schedule:"排程",books:"出版",explore:"關注",event:"活動"};
    const formats = {TV:"電視動畫",TV_SHORT:"短篇",MOVIE:"劇場版",ONA:"網路動畫",OVA:"OVA",SPECIAL:"特別篇"};
    const esc = v => String(v ?? "").replace(/[&<>"']/gu,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[s]);
    const toast = (message, options) => window.showToast(esc(message), undefined, options);
    const link = (url,text) => C.safeUrl(url) ? `<a class="lib-link" href="${esc(C.safeUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(text)} ↗</a>` : "";
    const button = (action,label,key="",style="") => `<button type="button" class="lib-btn ${style}" data-hub="${action}" data-hub-key="${esc(key)}">${esc(label)}</button>`;
    const head = (label,side="") => `<header class="lib-head"><h3>${esc(label)}</h3>${side}</header>`;
    const empty = (message,action="") => `<div class="lib-empty"><p>${esc(message)}</p>${action}</div>`;
    const tag = (text,style="") => `<span class="lib-tag ${style}">${esc(text)}</span>`;
    const classes = row => row.kind === "anime" ? formats[row.raw.format] || labels.anime : labels[row.kind];
    const controls = (action,tabs,current,label,cls="lib-switch") => `<div class="${cls}" role="group" aria-label="${esc(label)}">${tabs.map(([id,name])=>
        `<button type="button" class="${cls === "lib-chips" ? "lib-chip" : ""}" data-hub="${action}" data-hub-key="${esc(id)}" aria-pressed="${current === id}">${esc(name)}</button>`).join("")}</div>`;
    const options = rows => rows.map(item=>`<option value="${esc(item.key)}">${esc(labels[item.kind])} · ${esc(item.title)}</option>`).join("");
    const escapeLabel = label => label?.length > 110 ? label.slice(0,109)+"…" : label;
    const recovery = () => Boolean(window.__ANIME_STARTUP_STORAGE__?.recoveryPending);
    const vault = window.animeStorageVault;
    const client = S.createClient();
    const listPositions = new Map();
    let clearedAt = 0;
    function clearReplacedDrafts(revision) {
        if (!Number.isSafeInteger(revision) || revision <= clearedAt) return;
        clearedAt = revision;
        listPositions.clear();
        modules.books.clearDrafts();
    }
    const db = window.LibraryStore.create(vault,modules,{writable:()=>!recovery(),
        onChange(revision,{source,changed}) {
            if (source === "cloud") {
                if (changed && active && mode.tab === "books") draw();
                if (changed) publicationChanged();
                broadcast?.postMessage({cloud:revision,changed});
            } else {
                if (changed) window.dispatchEvent(new Event("anime:books-changed"));
                broadcast?.postMessage(revision);
            }
        },onReplacement:clearReplacedDrafts});
    let broadcast;
    try { broadcast = new BroadcastChannel(window.LibraryStore.KEY); } catch { /* IDB still guards writes across tabs. */ }
    const mode = {tab:"home",filter:"new",works:"library",selection:"",focusKey:"",search:"",kind:"all",budget:0,pick:"",count:10};
    const available = () => !recovery() && !document.hidden && navigator.onLine !== false;
    let pane, cleanup, currentPanel, refreshTask, lastRefresh=0, backgroundSignal = new AbortController();
    let batchTimer, startupIdle=false, referencesUnavailable=false;
    let ready = false, active = false, drawToken = 0, timer, message = "", suggestions = [], importPreview = null;
    let items = [], raw, feed = [], details = new Map(), stale = false;
    const cacheName = window.LibraryStore.CACHE;
    let cache = new Map(), guideCache = new Map(), sourceMap = new Map();
    const data = () => db.state("hub");
    const stateName = () => mode.tab === "home" ? "書房首頁" : tabs.find(row=>row[0]===mode.tab)?.[1] || "書房備份";
    const visiblePanel = p => p && p === currentPanel && !p.signal.aborted && active;
    const itemByKey = key => items.find(row=>row.key === key);

    const shelfKeys = [V.STORAGE_KEY,V.WORKS_KEY,V.HISTORY_KEY,V.MANGA_HISTORY_KEY];
    const snapshots = new WeakMap();
    const readStored = key => window.getAnimeStartupStoredItem ? window.getAnimeStartupStoredItem(key) : localStorage.getItem(key);
    function stillCurrent(view) {
        try {
            return Boolean(!recovery() && !stale && snapshots.get(view)?.every((json,index)=>json===readStored(shelfKeys[index])));
        } catch { return false; }
    }
    function stored(json) {
        const rows = json === null ? [] : JSON.parse(json);
        if (!Array.isArray(rows) || rows.some(x=>!x || typeof x !== "object" || Array.isArray(x))) throw Error("收藏資料無法完整讀取。");
        return rows;
    }
    function snapshot() {
        if (recovery()) throw Error("原本的收藏尚待修復，請先前往資料管理。");
        const inputs = shelfKeys.map(readStored);
        const [anime,works,watchHistory,mangaHistory] = inputs.map(stored);
        const result = {anime,works,watchHistory,mangaHistory};
        snapshots.set(result,inputs);
        result.items = C.buildItems({...result,sources:sourceMap,verifiedFinish:window.hasStoredAiringCompletion,publications:window.CrossMediaTracker?.libraryPublications?.() || []});
        return result;
    }
    function updateSnapshot() {
        raw = snapshot();
        items = raw.items;
        details = detailsFor(items);
        section.querySelector("[data-shelf-count]").textContent = ["anime","manga","novel"]
            .map(kind=>labels[kind]+" "+items.filter(x=>x.kind === kind).length).join("  ·  ");
    }
    function detailsFor(rows) {
        const fresh = new Map();
        for (const item of rows) {
            const entry = item.kind === "anime" && item.id && cache.get(item.id);
            if (entry?.row?.stamp === S.stamp(item) && entry.row.id === item.id) fresh.set(item.key,entry.row);
        }
        return fresh;
    }
    // A tab can miss a broadcast. Recheck durable settings and this shelf before
    // every hop, including a relationship or page discovered by the last reply.
    function automaticFetch(view,controller) {
        return async (url,options) => {
            controller.signal.throwIfAborted();
            let permitted=false;
            try {
                const latest=await vault.get(window.LibraryStore.KEY);
                const enabled=latest===undefined ? db.revision===0 :
                    latest?.schema===window.LibraryStore.SCHEMA && latest.revision===db.revision && latest.data?.hub?.enabled===true;
                permitted=enabled && available() && data().enabled && stillCurrent(view);
            } catch { /* Skip the lookup until the saved preference can be read. */ }
            controller.signal.throwIfAborted();
            if (!permitted) {
                if (controller===backgroundSignal) {
                    controller.abort();
                    backgroundSignal=new AbortController();
                    message="收藏或查詢狀態已變更，已停止這次核對。";
                }
                throw new DOMException("來源核對已停止","AbortError");
            }
            return window.fetch(url,options);
        };
    }
    function ctx(name,view,controller,focusKey = "") {
        const {items,anime,works,watchHistory,mangaHistory} = structuredClone(view);
        return {items,anime,works,watchHistory,mangaHistory,toast,escape:esc,focusKey,signal:controller.signal,
            autoFetch:automaticFetch(view,controller),
            isCurrent:()=>!controller.signal.aborted && stillCurrent(view),
            currentBookItem:key=>name==="books" && !controller.signal.aborted ? snapshot().items.find(row=>row.key===key) : undefined,
            get state() { return db.state(name); },
            get autoEnabled() { return data().enabled; },
            async save(next,validateBinding) {
                if (stale) throw Error("其他分頁已更新資料，請重開書房再試。");
                try {
                    const write = () => db.save(name,next,controller.signal,validateBinding);
                    // A main-shelf restore must not rebind a key while a linked form is committing.
                    return await (validateBinding ? window.withAnimeDurableStorageWrite(write) : write());
                }
                catch (error) {
                    if (V.isStorageQuotaError(error)) throw Error("本機空間不足，這次未儲存。請保留內容並清出空間。");
                    throw error;
                }
            }
        };
    }

    let pendingView = null;
    function navigateState(next,historyAction = "replaceState",returnKey = "") {
        const previous=history.state?.libraryView, count=mode.count;
        Object.assign(mode,next);
        // Keep subpage state alongside the app's own Back stack; no title, note or query enters the URL.
        const {tab,works,selection,filter} = mode;
        const route = {tab,works,selection,filter};
        const changed = !previous || Object.keys(route).some(k=>route[k]!==previous[k]);
        const push = changed && historyAction==="pushState";
        try {
            if (push && previous) {
                const y = Math.max(0,window.scrollY);
                // Save the expanded list before switchPanel resets it to one page.
                history.replaceState({...history.state,libraryView:{...previous,y,count,returnKey}},"");
            }
            route.count=mode.count;
            route.fromFeed=Boolean(selection && (push ? previous?.tab==="feed" : previous?.fromFeed));
            route.fromList = Boolean(selection && (push ? previous?.tab==="works" && !previous.selection : previous?.fromList));
            history[push ? "pushState" : "replaceState"]({...history.state,libraryView:route},"");
        } catch { /* Restoring scroll still works in restricted browser sessions. */ }
    }
    function updateListSize(count) {
        // Returning from a modal reads this same history entry. Keep its
        // pagination current, without putting the search text into history.
        if (mode.count !== count) navigateState({count});
    }
    function readRoute() {
        if (history.state?.animeTrackerNavigation?.page !== "library") return;
        const route = history.state?.libraryView || {tab:"home"};
        if (tabs.some(([key])=>key === route.tab) || route.tab === "backup" || route.tab === "home") {
            mode.tab=route.tab;
            mode.count=Number.isSafeInteger(route.count) && route.count>=10 ? route.count : 10;
            mode.works=["library","discover","later"].includes(route.works) ? route.works : "library";
            mode.selection=typeof route.selection === "string" ? route.selection : "";
            mode.filter=["new","related","schedule","all","read"].includes(route.filter) ? route.filter : "new";
        }
    }
    function closePanel() {
        if (currentPanel && document.getElementById("toast-box")?.dataset?.pageOnly !== undefined) window.closeToast();
        currentPanel?.abort();
        currentPanel = null;
        if (typeof cleanup === "function") cleanup();
        cleanup = null;
        importPreview = null;
    }
    function showError(error) {
        section.querySelector("[data-library-loading]").hidden = true;
        section.querySelector("[data-library-body]").setAttribute("aria-busy","false");
        const node = section.querySelector("[data-library-status]");
        node.className = "lib-alert";
        node.hidden = false;
        node.textContent = error?.name === "QuotaExceededError" ? "儲存空間不足。原本的資料仍保留。" :
            (error?.message || "書房暫時無法使用，請稍後重試。");
    }
    const homeDescriptions = {
        feed:"查看新集數、續作與出版消息",
        works:"看進度、查原作接續和觀看順序",
        books:"查缺冊、記支出、存閱讀書籤",
        explore:"記錄網漫、遊戲、周邊與巡禮地點",
        reader:"看年度回顧、分享書單"
    };
    const arrow = '<svg aria-hidden="true" class="lib-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';
    function caption(title,description) {
        return `<span class="lib-caption"><strong>${esc(title)}</strong><span>${esc(description)}</span></span>`;
    }
    function destinations(home) {
        return tabs.map(([id,label,path])=>{
            const badge = id==="feed" ? '<span class="lib-unread-badge" aria-hidden="true" hidden></span>' : "";
            const name = home ? caption(label,homeDescriptions[id]) : `<span>${label}</span>`;
            return `<button type="button" data-tab="${id}"${home?' class="lib-destination"':""}>${svg(path)}${name}${badge}${home?arrow:""}</button>`;
        }).join("");
    }
    function setNavigation() {
        const home = mode.tab === "home";
        const bar = section.querySelector(".lib-tabs");
        const title = section.querySelector("#library-studio-title");
        if (home) {
            bar.hidden=true;
            bar.replaceChildren();
            title.textContent="我的書房";
        } else if (!bar.childElementCount) {
            bar.innerHTML=destinations(false);
            bar.hidden=false;
            if (mode.tab!=="feed") showBadge(notices());
            title.innerHTML=`<button type="button" class="lib-home-link" data-hub="tab" data-hub-key="home">${svg("m15 6-6 6 6 6")}書房首頁</button>`;
        }
        section.dataset.view=mode.tab;
        section.querySelectorAll("[data-tab]").forEach(el=>{
            if (el.dataset.tab === mode.tab) el.setAttribute("aria-current","page");
            else el.removeAttribute("aria-current");
        });
    }
    function updateLaunch() {
        const launch = pane.querySelector(".lib-launch");
        if (!launch) return;
        const hasAnime = items.some(item=>item.kind==="anime");
        const count = C.watchChoices(items,{manual:data().minutes,details}).length;
        const pick = count > 0;
        const books = !hasAnime && items.length > 0;
        const title = pick ? "幫我挑動畫" : books ? "查新書" : hasAnime ? "找下一部動畫" : "找第一部動畫";
        const description = pick ? `選個時間，從 ${count} 部待看動畫抽一部` :
            books ? "查看收藏的漫畫與輕小說出版消息" :
            hasAnime ? "暫無待看集數，搜尋新作品" : "搜尋並收藏，書房就會顯示新動態";
        const path = pick ? "M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6zM19 3v4m-2-2h4M5 17v4m-2-2h4" :
            books ? "M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14" : "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5";
        launch.dataset.launch=pick?"discover":books?"books":"search";
        launch.dataset.hub=pick?"subpage":books?"books":"add-anime";
        launch.dataset.hubKey=pick?"discover":books?items[0].key:"";
        launch.innerHTML=svg(path)+caption(title,description)+arrow;
    }
    function renderHome() {
        pane.innerHTML=`<button type="button" class="lib-launch"></button>
            <nav class="lib-directory" aria-label="書房功能">${destinations(true)}</nav>`;
        updateLaunch();
        showBadge(notices());
    }

    function draw({scroll=false,refocus=false}={}) {
        if (!ready || !active) return;
        const token = ++drawToken;
        try {
            updateSnapshot();
            closePanel();
            if (token !== drawToken) return;
            const panel = currentPanel = new AbortController();
            const box = section.querySelector("[data-library-body]");
            pane = document.createElement("div");
            pane.className = "lib-pane";
            pane.dataset.panel = mode.tab;
            pane.setAttribute("aria-label",stateName());
            pane.setAttribute("role","region");
            box.replaceChildren(pane);
            section.querySelector("[data-library-status]").hidden = true;
            setNavigation();
            if (mode.tab === "home") renderHome();
            else if (mode.tab === "feed") renderFeed();
            else if (mode.tab === "works") renderWorks();
            else if (mode.tab === "backup") renderBackup();
            else cleanup = modules[mode.tab].mount(pane,ctx(mode.tab,raw,panel,mode.focusKey));
            mode.focusKey = "";
            watchListHeader(panel);
            if (scroll) {
                const offset = section.getBoundingClientRect().top - (document.querySelector(".v11-nav")?.offsetHeight || 0) - 8;
                if (offset < 0) window.scrollBy(0,offset);
            }
            if (refocus) { pane.tabIndex=-1; pane.focus({preventScroll:true}); }
        } catch (error) { showError(error); }
    }
    function switchPanel(tab,changes={},returnKey="") {
        if (!tabs.some(([id])=>id === tab) && tab !== "backup" && tab !== "home") return;
        navigateState({tab,selection:"",focusKey:"",count:10,...changes},"pushState",returnKey);
        draw({scroll:true,refocus:true});
    }

    // Keep at most one anchor per long list for this visit. No personal
    // details, searches or new settings are written to storage or the URL.
    const listControls = () => pane.querySelectorAll(mode.tab==="feed"
        ? '[data-feed-list] [data-hub="notice"]' : '[data-library-cards] [data-hub="center"]');
    // The picker, saved suggestions and details also use the works tab.
    // Only a mounted list can replace its own return position.
    const hasList = () => !!pane.querySelector("[data-feed-list],[data-library-cards]");
    function rememberList() {
        if (!hasList()) return;
        listPositions.delete(mode.tab);
        if (pane.getBoundingClientRect().top >= 0) return;
        const header = Math.max(0,section.querySelector(".lib-hero").getBoundingClientRect().bottom);
        const middle = (header+innerHeight)/2;
        let anchor;
        for (const control of listControls()) {
            const rect = control.getBoundingClientRect();
            if (rect.top >= innerHeight) break;
            if (rect.top < header || rect.bottom > innerHeight) continue;
            if (!anchor || Math.abs(rect.top-middle)<Math.abs(anchor.y-middle)) {
                anchor = {key:control.dataset.hubKey,y:rect.top,count:mode.count,filter:mode.filter};
            }
        }
        if (anchor) listPositions.set(mode.tab,anchor);
    }
    function openDestination(tab) {
        const home = mode.tab==="home";
        const position = home && listPositions.get(tab);
        listPositions.delete(tab);
        const changes = {works:"library",count:position?.count || 10};
        if (home && tab==="feed") changes.filter=position?.filter || "new";
        switchPanel(tab,changes,home?tab:"");
        if (!position || pane.dataset.panel!==tab) return;
        const control = [...listControls()].find(el=>el.dataset.hubKey===position.key);
        if (!control) return; // A changed collection can remove the old anchor.
        const top = Math.min(position.y,Math.max(64,innerHeight-control.offsetHeight-16));
        window.scrollBy({top:control.getBoundingClientRect().top-top,behavior:"instant"});
        control.focus({preventScroll:true});
    }
    function watchListHeader(panel) {
        if (!window.IntersectionObserver || !hasList()) return;
        const observer = new IntersectionObserver(([entry])=>{
            if (visiblePanel(panel)) section.toggleAttribute("data-deep-list",entry.boundingClientRect.bottom<=0);
        });
        observer.observe(section.querySelector(".lib-tabs"));
        panel.signal.addEventListener("abort",()=>{
            observer.disconnect();
            section.removeAttribute("data-deep-list");
        },{once:true});
    }

    function activityRows(currentItems=items) {
        if (typeof visibleEventCatalog !== "function" || typeof matchingAnime !== "function") return [];
        const rows = [], today = C.localDay(Date.now());
        const alive = new Map(currentItems.filter(x=>x.kind === "anime").map(x=>[String(x.raw.id),x]));
        if (!alive.size) return rows;
        for (const event of visibleEventCatalog()) {
            if (event.retrospective || isExpiredEvent(event) || !event.id || !C.monthDay(event.eventStartDate)) continue;
            const date = event.eventStartDate;
            if (date < today && (!C.monthDay(event.eventEndDate) || event.eventEndDate < today)) continue;
            const item = matchingAnime(event).map(x=>alive.get(String(x.id))).find(Boolean);
            if (item) rows.push({type:"event",key:item.key,id:"event-"+event.id+"-"+date,title:event.title,date,
                text:(date < today ? "進行中" : "活動開始")+" · "+item.title,url:event.url || event.sourceUrl});
        }
        return rows;
    }
    function notices(view=raw,publicInfo=details) {
        const extra=activityRows(view.items);
        for (const module of ["books","explore"]) {
            for (const row of modules[module].updates(db.state(module),view.items,Date.now(),view.works)) {
                extra.push({...row,id:module+":"+row.id,type:module,target:module});
            }
        }
        return C.updates(view.items,{anime:view.anime,details:publicInfo,extra});
    }
    function refreshNote() {
        const status = section.querySelector("[data-refresh-state]");
        if (!status) return;
        const paused=!data().enabled;
        const note=section.querySelector("[data-autocheck-state]");
        if (note) note.textContent=paused ? "已暫停自動查詢。打勾後會繼續核對。" : "";
        const button=section.querySelector('[data-hub="refresh"]');
        if (button) button.hidden=paused || referencesUnavailable;
        status.textContent = !navigator.onLine ? "目前離線，顯示這台裝置的最後紀錄。" :
            paused ? "已暫停自動查詢。可在下方「更新來源與設定」開啟。" : message;
    }
    function renderFeed() {
        feed = notices();
        showBadge(feed);
        const {enabled} = data();
        pane.innerHTML = `<section class="lib-section">
            ${head("更新中心",button("refresh","重新檢查","","lib-small"))}
            <p role="status" class="lib-meta" data-refresh-state></p>
            ${controls("filter",[["new","未讀"],["related","續作"],["schedule","近期"],["all","全部"],["read","已讀"]],mode.filter,"更新篩選","lib-chips")}
            <div class="lib-list" data-feed-list></div>
            <details class="lib-details"><summary>更新來源與設定</summary><div class="lib-stack">
                <label class="lib-check"><input type="checkbox" data-hub-autocheck ${enabled?"checked":""}><span>連網時自動查詢書房的新消息</span></label>
                <span class="lib-meta" role="status" data-autocheck-state></span>
                <p class="lib-meta">書房直接沿用這台裝置的收藏與歷史，不必匯入。開站連網時，會分批用公開編號向 Kitsu、維基資料等來源查詢續作、片長、出版與關注消息。進度、評分和筆記不會傳給查詢服務。關站後不會推播。</p>
                <p class="lib-meta">書房沿用書架上的出版及播出資訊。排程與已播數可能有時間差，已讀不會更改進度。${link("https://mangabaka.org/about/data-license","MangaBaka 資料授權")}</p>
            </div></details>
        </section>`;
        refreshNote();
        feedList();
    }
    function feedList() {
        const seen = new Set(data().read);
        const matching = feed.filter(row => {
            if (mode.filter === "new") return !seen.has(row.id);
            if (mode.filter === "read") return seen.has(row.id);
            if (mode.filter === "schedule") return Boolean(row.date && row.date >= C.localDay(Date.now()));
            return mode.filter === "all" || row.type === mode.filter;
        });
        const box = pane.querySelector("[data-feed-list]");
        const focused = box.contains(document.activeElement) && document.activeElement.dataset.hub==="notice"
            ? document.activeElement.dataset.hubKey : null;
        const blurb = mode.filter === "read" ? "還沒有已讀動態。" : mode.filter === "related" ? "目前沒有核對到未收藏的續作。" :
            mode.filter === "schedule" ? "還沒有可核對的近期日期。" : "目前沒有新的動態。";
        const content = matching.slice(0,mode.count).map(row=>{
            const seenIt = seen.has(row.id);
            const where = row.target || (row.key ? "works" : "");
            const open = where ? button("notice",row.target === "books" ? "看藏書" : row.target === "explore" ? "看關注" : "作品中心",row.id,"lib-small") : "";
            const tagOnly = !row.date && !row.url;
            const kind = tag(labels[row.type],!seenIt?"is-new":"");
            return `<article class="lib-card" data-notice="${esc(row.id)}">
                ${tagOnly ? `<div class="lib-row">${kind}<h4>${esc(row.title)}</h4></div>` :
                    `<div class="lib-row">${kind}<span class="lib-meta">${esc(row.date)}</span>
                        <div class="lib-grow"></div>${link(row.url,"來源")}</div><h4>${esc(row.title)}</h4>`}
                <p>${esc(row.text)}</p>
                <div class="lib-actions">${open}${row.related ? saveLaterButton(row.related) : ""}
                ${button("read",seenIt?"還原未讀":"標為已讀",row.id,"lib-small lib-quiet")}</div></article>`;
        }).join("");
        const markup = content ?
            content+(matching.length > mode.count ? button("more-feed","再顯示 10 則") : "") :
            !items.length && !feed.length ? empty("收藏作品後，可以在這裡看待看集數、出版消息和續作。",button("add-anime","找第一部動畫","","lib-primary")) :
            empty(blurb,button("works","查看作品"));
        // A publication can change between pointerdown and pointerup on a
        // different card. Keep identical rows in place, including their buttons.
        const template = document.createElement("template");
        template.innerHTML = markup;
        const previous = [...box.children];
        const next = [...template.content.children];
        for (let i=0; i<Math.max(previous.length,next.length); i++) {
            if (!next[i]) previous[i].remove();
            else if (!previous[i]) box.append(next[i]);
            else if (!previous[i].isEqualNode(next[i])) previous[i].replaceWith(next[i]);
        }
        if (focused && !box.contains(document.activeElement)) focusListItem(focused,false);
    }

    function focusListItem(key,ensureVisible=true) {
        if (mode.tab==="home") {
            const target=key==="launch" ? pane.querySelector(".lib-launch") : [...pane.querySelectorAll("[data-tab]")].find(el=>el.dataset.tab===key);
            target?.focus({preventScroll:true});
            return;
        }
        const selector = mode.tab==="feed" ? '[data-hub="notice"]' : '[data-library-cards] [data-hub="center"]';
        const target = [...pane.querySelectorAll(selector)].find(el=>el.dataset.hubKey===key);
        if (!target) return;
        target.focus({preventScroll:true});
        if (!ensureVisible) return;
        const rect=target.getBoundingClientRect();
        const header=section.querySelector(".lib-hero");
        const top=getComputedStyle(header).position==="sticky" ? header.getBoundingClientRect().bottom : 0;
        if (rect.top<top || rect.bottom>innerHeight) target.scrollIntoView({block:"center",behavior:"instant"});
    }

    function progress(row) {
        const current = row.progress ? "第 "+row.progress+" "+row.unit : row.kind === "anime" ? "尚未觀看" : "尚未閱讀";
        const published = row.published && row.published >= row.progress ? " · "+
            (row.kind === "anime" ? "已播" : row.kind === "novel" ? "日版已出" : "已出")+" "+row.published+" "+row.unit : "";
        return (row.completed ? "已完成" : current)+published+(row.evidence?.stale ? "（上次紀錄）" : "");
    }
    function thumb(row) {
        const url = row.kind === "anime" ? V.getAnimePosterCandidates(row.raw)?.[0] :
            V.trustedCommonsCover(row.raw.coverUrl || row.raw.cover);
        const image = C.safeUrl(url);
        const initial=esc(Array.from(row.title)[0]);
        return image ? `<img class="lib-cover" data-spine="${initial}" src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` :
            `<span class="lib-spine" aria-hidden="true">${initial}</span>`;
    }
    // A saved remote cover may be unavailable offline. Use the same book spine as an
    // untitled image slot, without removing the stored URL or retrying in a loop.
    section.addEventListener("error",event=>{
        const image=event.target;
        if (!(image instanceof HTMLImageElement) || !image.matches(".lib-cover[data-spine]")) return;
        const spine=document.createElement("span");
        spine.className="lib-spine";
        spine.setAttribute("aria-hidden","true");
        spine.textContent=image.dataset.spine;
        image.replaceWith(spine);
    },true);
    function summary(row,secondary=progress(row),action="center",actionName="查看",number="") {
        return `<div class="lib-row">${thumb(row)}
            <div class="lib-grow"><p class="lib-meta">${esc(number+classes(row))}${row.raw.year ? " · "+esc(row.raw.year) : ""}</p>
            <h4>${esc(row.title)}</h4><p class="lib-meta">${esc(secondary)}</p></div>
            ${button(action,actionName,row.key,"lib-small")}</div>`;
    }
    function saveLaterButton(row) {
        if (!row.kitsu) return button("search-anime","搜尋動畫",row.title,"lib-small");
        const saved = data().saved.some(s=>s.id === row.id);
        return button("save-later",saved ? "移出想看" : "加入想看",row.id,"lib-small "+(saved ? "lib-quiet" : "lib-primary"));
    }
    function renderWorks() {
        const open = itemByKey(mode.selection);
        if (open) return renderCenter(open);
        const saved = data().saved;
        const nav = controls("subpage",[["library","我的收藏"],["discover","幫我挑"],["later","想看 "+saved.length]],mode.works,"作品清單");
        pane.innerHTML = `<section class="lib-section">${nav}<div data-works-content class="lib-stack"></div></section>`;
        const body = pane.querySelector("[data-works-content]");
        if (mode.works === "discover") return renderDiscover(body);
        if (mode.works === "later") {
            const claims = new Set(raw.anime.flatMap(V.getAnimeAniListClaims));
            body.innerHTML = head("想看清單")+
                (saved.length ? `<p class="lib-meta">這裡只記下想看的作品，不會改動收藏。搜尋後可從原本的新增頁加入。</p>
                <div class="lib-grid">${saved.map(row=>`<article class="lib-card"><h4>${esc(row.title)}</h4>
                    <div class="lib-row">${link("https://kitsu.app/anime/"+row.kitsu,"Kitsu")}<span class="lib-meta">${esc(row.added)} 加入</span></div>
                    <div class="lib-actions">${claims.has(row.id) ? tag("收藏或刪除紀錄中已有此作") : button("search-anime","前往搜尋",row.title,"lib-primary")}
                    ${saveLaterButton(row)}</div></article>`).join("")}</div>` :
                    empty("在續作或推薦中點「加入想看」，就能存到這裡。",button("subpage","幫我挑","discover")));
            return;
        }
        body.innerHTML = head("作品中心")+
            `<div class="lib-search"><input type="search" data-library-search aria-label="搜尋收藏中的動畫、漫畫、輕小說" placeholder="輸入書名、片名或別名" value="${esc(mode.search)}">${button("clear","清除")}</div>
            ${controls("media",[["all","全部"],["anime","動畫"],["manga","漫畫"],["novel","輕小說"]],mode.kind,"作品類型","lib-chips")}
            <div data-library-cards class="lib-list"></div>`;
        showItems();
    }
    function showItems() {
        const box = pane.querySelector("[data-library-cards]");
        const search = V.normalizeText(mode.search.trim());
        const found = items.filter(row=>(mode.kind === "all" || row.kind === mode.kind) &&
            (!search || [row.title,row.raw.title,...(Array.isArray(row.raw.aliases) ? row.raw.aliases : [])]
                .some(value=>V.normalizeText(value || "").includes(search))));
        const recent = row => Date.parse(row.raw.lastWatchedAt || row.raw.lastReadAt || row.raw.updatedAt || row.raw.createdAt) || 0;
        found.sort((a,b)=>recent(b)-recent(a));
        box.innerHTML = found.length ? `<p class="lib-meta" role="status">${found.length} 部 · 依最近紀錄排列</p>
            <div class="lib-grid">${found.slice(0,mode.count).map(item=>`<article class="lib-card">${summary(item)}</article>`).join("")}</div>
            ${found.length > mode.count ? button("more-items","再顯示 10 部") : ""}` :
            items.length ? empty("沒有符合條件的作品。",button("clear","清除搜尋與篩選")) :
                empty("從動畫、漫畫或輕小說加入收藏，這裡就會出現你的作品。",
                    button("add-anime","搜尋動畫","","lib-primary")+button("visit","漫畫","manga")+button("visit","輕小說","novels"));
    }

    function showBadge(rows) {
        const seen=new Set(data().read);
        const total=rows.filter(x=>!seen.has(x.id)).length;
        for (const badge of document.querySelectorAll(".lib-unread-badge")) {
            badge.hidden=!total;
            badge.textContent=total>99?"99+":total?String(total):"";
            const title = badge.closest("[data-tab]") ? "新動態" : "我的書房";
            badge.parentElement.title=total ? title+" · "+total+" 則未讀動態" : title;
            if (badge.closest(".lib-directory")) {
                const text = badge.parentElement.querySelector(".lib-caption");
                badge.parentElement.setAttribute("aria-label",[...text.children].map(el=>el.textContent)
                    .concat(total ? [total+" 則未讀動態"] : []).join("，"));
            }
        }
    }
    function privateSummary(row) {
        const score=row.rating ? "評分 "+row.rating+" / 10" : "";
        const note=[row.raw.notes,row.raw.note].find(s=>typeof s==="string" && s.trim());
        const schedule=C.updates([row],{anime:raw.anime}).find(n=>n.type==="schedule");
        return (schedule ? `<p class="lib-meta">${esc(schedule.date)} · ${esc(schedule.text)} ${link(schedule.url,"來源")}</p>` : "")+
            (note ? `<details class="lib-details"><summary>${esc(score ? score+" · 我的筆記" : "我的筆記")}</summary>
                <p class="lib-personal-note">${esc(note)}</p></details>` : score ? `<p class="lib-meta">${esc(score)}</p>` : "");
    }

    function groupContent(row,group) {
        const series = new Map();
        for (const entry of group.filter(x=>x.kind==="anime")) {
            if (!series.has(entry.series)) series.set(entry.series,[]);
            series.get(entry.series).push(entry);
        }
        const sections=[];
        if (series.size>1) sections.push('<p class="lib-meta">同一本書有多個動畫系列，以下分開列出。</p>');
        for (const animations of series.values()) {
            if (animations.length===1 && animations[0].key===row.key) continue;
            const ordered=C.orderOf(animations),count=animations.length;
            const name=series.size>1 ? animations[0].seriesLabel || animations[0].title : count>1 ? "觀看順序" : "動畫";
            const explanation=ordered.conflict ? "關聯順序有衝突，先按已知上映日期列出。" :
                ordered.edgeCount ? "先依已知前後作排列，其他篇章按上映日期穿插。劇情時間線可能不同。" :
                "前後作資料不足，先依已知上映日期列出。";
            sections.push(`<section class="lib-section">${head(name,tag(count+" 部"))}
                ${count>1 ? `<p class="lib-meta">${esc(explanation)}</p>` : ""}
                <div class="lib-list">${ordered.sequence.map((entry,index)=> {
                    const current=entry.key===row.key;
                    const focus=current ? tag("本頁") : button("center","看這一部",entry.key,"lib-quiet lib-small");
                    const prefix=count>1?String(index+1).padStart(2,"0")+" · ":"";
                    return `<article class="lib-card">${summary(entry,progress(entry),"detail","詳情",prefix)}${focus}</article>`;
                }).join("")}</div></section>`);
        }
        const books=group.filter(x=>x.kind!=="anime");
        if (books.length) {
            const editions=modules.books.publicationSummaries?.(items,raw.works) || [];
            const cards=books.map(entry=>{
                const available=editions.filter(x=>x.key===entry.key);
                const lines=available.map(edition=>`<div class="lib-edition-row">
                    <div class="lib-edition-info"><strong>${esc(edition.region==="TW"?"台版":"日版")} · ${esc(edition.edition)} 第 ${esc(edition.volume)} 冊</strong>
                    <span>${esc(edition.date)}${edition.stale?"（上次紀錄）":""}</span></div>
                    ${link(edition.url,"書目")}</div>`).join("");
                const reference = entry.wiki && entry.originalId && !entry.id ? link("https://www.wikidata.org/wiki/"+entry.wiki,"版別對照") : "";
                if (entry.key===row.key && !lines && !reference) return "";
                return `<article class="lib-card">${entry.key===row.key ? "" : summary(entry,progress(entry),"detail","詳情")}
                    ${lines}
                    <div class="lib-actions">${button("books","查出版與藏書",entry.key,"lib-small")}${reference}</div></article>`;
            }).join("");
            if (cards) sections.push(`<section class="lib-section">${head("漫畫與輕小說")}<div class="lib-grid">${cards}</div></section>`);
        }
        return sections.join("");
    }

    const renderedGroups=new WeakMap();
    // A late guide must not revive an association for a deleted or replaced book.
    // Keep text in open forms available for copying, without committing a stale edit.
    function currentCenter() {
        const center=pane?.querySelector(".lib-center");
        if (!center || !active || !ready || mode.tab!=="works" || !mode.selection || center.hasAttribute("data-obsolete")) return false;
        if (stillCurrent(raw)) return true;
        center.setAttribute("data-obsolete","");
        const guide=center.querySelector("[data-guides]");
        pendingGuides.delete(guide);
        guide.textContent="收藏已變動，已停止顯示舊版建議。請先複製未儲存的文字，再回作品清單開啟。";
        center.querySelector("[data-center-group]").replaceChildren();
        for (const el of center.querySelectorAll(":scope > .lib-feature, :scope > .lib-list, :scope > .lib-head, .lib-guides > .lib-card, .lib-guides > .lib-meta")) el.hidden=true;
        for (const el of center.querySelectorAll('button:not([data-hub="back-list"])')) el.disabled=true;
        return false;
    }
    // Update the read-only portion without discarding in-progress guide or duration forms.
    function repaintCenter() {
        const box=pane?.querySelector("[data-center-group]");
        if (!box || !currentCenter()) return;
        const subset=C.buildItems({...raw,sources:sourceMap,verifiedFinish:window.hasStoredAiringCompletion,
            publications:window.CrossMediaTracker?.libraryPublications?.()||[]});
        const row=subset.find(x=>x.key===mode.selection);
        if (!row) return;
        items=raw.items=subset;
        const group=C.mediaGroup(subset,row.key,data().links);
        const content=groupContent(row,group);
        if (renderedGroups.get(box)!==content) {
            box.innerHTML=content;
            renderedGroups.set(box,content);
        }
        refreshGuides(row,group);
    }

    function renderCenter(row) {
        const state = data();
        const group = C.mediaGroup(items,row.key,state.links);
        const related = C.seriesReleases(raw.anime,items,details).filter(x=>group.some(m=>m.key===x.key));
        const activities = activityRows().filter(x=>group.some(m=>m.key===x.key));
        const pairs = state.links.filter(pair=>pair.includes(row.key));
        const connected = new Set(pairs.flat());
        const others = items.filter(x=>x.kind!==row.kind && !connected.has(x.key));
        const minutes = state.minutes.find(x=>x.key===row.key)?.value;
        const film = row.kind === "anime";
        const groupHtml=groupContent(row,group);
        const duration = C.minutesFor(row,state.minutes,details);
        pane.innerHTML = `<section class="lib-section lib-center">
            <div class="lib-actions">${button("back-list",history.state?.libraryView?.fromFeed ? "‹ 回新動態" : "‹ 回作品清單","","lib-quiet")}</div>
            <article class="lib-card lib-feature">
                <div class="lib-focus-row">${thumb(row)}<div class="lib-grow">
                    <p class="lib-meta">${esc(classes(row))} · 作品中心</p><h3>${esc(row.title)}</h3>
                    <p>${esc(progress(row))}${duration ? " · 每集約 "+duration+" 分" : ""}</p>
                </div></div>
                ${privateSummary(row)}
                <div class="lib-actions">${button("detail","開啟詳情",row.key,"lib-primary")}
                    ${film?button("themes","主題曲",row.key,"lib-small"):button("books","管理藏書",row.key,"lib-small")}
                    ${button("explore","相關收藏",row.key,"lib-small")}</div>
            </article>
            <div class="lib-center-content">
                <div class="lib-stack" data-center-group>${groupHtml}</div>
                <section class="lib-section lib-guides">${head("原作接續指南")}
                    <div data-guides class="lib-list" role="status"></div>
                    ${manualGuide(row,state)}
                </section>
            </div>
            ${related.length ? head("還沒收藏的續作")+`<div class="lib-list">${related.map(next=>`<article class="lib-card"><h4>${esc(next.title)}</h4>
                <div class="lib-actions">${link(next.url,next.source)}${saveLaterButton(next)}</div></article>`).join("")}</div>` : ""}
            ${activities.length ? head("相關活動")+`<div class="lib-list">${activities.slice(0,4).map(event=>`<div class="lib-card"><p>${esc(event.title)}</p>
                <p class="lib-meta">${esc(event.date)} ${link(event.url,"查看來源")}</p></div>`).join("")}</div>` : ""}
            <details class="lib-details"><summary>連結其他媒體${pairs.length?" · "+pairs.length:""}</summary><div class="lib-stack">
            <p class="lib-meta">這裡只連結不同媒體，方便對照進度。原有的系列分組與紀錄會保留。</p>
            ${pairs.map(pair=>{const other=pair.find(k=>k!==row.key);return `<div class="lib-row"><span class="lib-grow">${esc(itemByKey(other)?.title||"作品已不在收藏")}</span>${button("unlink","解除",other,"lib-small")}</div>`;}).join("")}
            ${others.length ? `<form class="lib-form" data-form="link"><label>選擇作品<select name="other" required><option value="">請選擇</option>${options(others)}</select></label>
                <button class="lib-btn" type="submit">加入連結</button></form>` : `<p class="lib-meta">目前沒有其他媒體可以連結。</p>`}</div></details>
            ${film ? `<details class="lib-details"><summary>設定片長</summary><form class="lib-form" data-form="duration">
                <label>一集約幾分鐘<input type="number" inputmode="numeric" min="1" max="1440" step="1" name="minutes" value="${minutes||""}"></label>
                <p class="lib-meta">「幫我挑」會優先採用這個時間。留白則使用已知片長。</p><button class="lib-btn" type="submit">儲存片長</button></form></details>` : ""}
            </section>`;
        renderedGroups.set(pane.querySelector("[data-center-group]"),groupHtml);
        refreshGuides(row,group);
    }

    function manualGuide(row,state) {
        const record = state.guides.find(x=>x.key===row.key);
        const prior = row.raw.animeAdaptedToChapter || row.raw.animeAdaptedToVolume;
        return `${prior ? `<p class="lib-meta">原有手動改編進度 · ${esc(prior)} ${row.raw.animeAdaptedToChapter ? "話" : "冊"}。未指定季別。</p>` : ""}
            ${record ? `<article class="lib-card">${tag("個人紀錄")}<p>${esc(record.edition)} · 到第 ${record.end} ${record.unit==="chapter"?"話":"卷"}</p>
                <p class="lib-meta">${esc(record.day)} ${link(record.url,"自存來源")}</p><p>${esc(record.notes)}</p></article>` : ""}
            <details class="lib-details"><summary>${record?"編輯":"記錄"}這一部的改編範圍</summary>
            <form class="lib-form" data-form="guide">
              <label>季別或版本<input required name="edition" maxlength="60" value="${esc(record?.edition)}" placeholder="例如 第二季 · 日版文庫"></label>
              <div class="lib-fields"><label>改編到第<input type="number" name="end" inputmode="numeric" min="1" max="99999" required value="${record?.end||""}"></label>
              <label>單位<select name="unit"><option value="chapter">話</option><option value="volume" ${record?.unit==="volume"?"selected":""}>卷</option></select></label></div>
              <label>參考連結（選填）<input type="url" name="url" maxlength="2048" placeholder="https://" value="${esc(record?.url)}"></label>
              <label>跳章或版本差異（選填）<textarea name="notes" rows="2" maxlength="400">${esc(record?.notes)}</textarea></label>
              <div class="lib-actions"><button class="lib-btn lib-primary" type="submit">儲存個人紀錄</button>
              ${record?button("remove-guide","刪除紀錄",row.key,"lib-danger"):""}</div>
            </form></details>`;
    }

    function guideKey(entry) { return JSON.stringify([entry.format,entry.id,entry.title]); }
    const pendingGuides=new WeakMap();
    function refreshGuides(row,group) {
        const box=pane.querySelector("[data-guides]");
        if (!box) return;
        const editions=C.guideEditions(row,group);
        const key=JSON.stringify([row.key,editions]);
        // A book can resolve while the panel is open. Keep drafts and in-flight requests,
        // but retire any response that no longer belongs to the current source.
        if (pendingGuides.get(box)?.key===key) return syncOriginalSearch(box,editions);
        const request={key};
        pendingGuides.set(box,request);
        void loadGuides(row,editions,currentPanel,box,request).catch(()=>{
            if (box.isConnected && pendingGuides.get(box)===request) box.textContent="無法核對接續資料，請稍後再試。";
        });
    }
    function syncOriginalSearch(box,editions) {
        for (const action of box.querySelectorAll('[data-hub="find-original"]')) {
            const entry=editions.find(x=>x.id===action.dataset.hubKey);
            action.hidden=!entry || items.some(x=>x.originalId===entry.id && x.kind.toUpperCase()===entry.format);
        }
    }
    async function loadGuides(row,editions,panel,box,request) {
        const current=()=>visiblePanel(panel) && pendingGuides.get(box)===request && box.isConnected && currentCenter();
        const manual = data().guides.find(x=>x.key===row.key);
        if (!editions.length) {
            box.innerHTML = `<p class="lib-meta">沒有可核對的原作資料。你可以在下方記下自己的進度。</p>`;
            return;
        }
        box.textContent = "正在核對改編範圍…";
        const output = [];
        for (const entry of editions.slice(0,4)) {
            const key = guideKey(entry);
            const previous = guideCache.get(key), at=Date.now();
            let guide = previous?.row, failed = false;
            if (available() && data().enabled && (!previous || C.localDay(previous.at)!==C.localDay(at))) {
                try {
                    const found = await client.guide(entry,panel.signal);
                    if (!current()) return;
                    await storeCache({guides:[[key,{at,row:found}]]});
                    // The atomic cache update may also have observed a withdrawal in another tab.
                    if (row.kind!=="anime" && current()) repaintCenter();
                    guide = guideCache.get(key)?.row;
                } catch { failed = true; }
            }
            if (!current()) return;
            const search = row.kind==="anime" ?
                button("find-original",entry.format==="NOVEL"?"搜尋輕小說":"搜尋漫畫",entry.id,"lib-quiet lib-small") : "";
            const header = `<div class="lib-row"><div class="lib-grow"><h4>${esc(entry.title)}</h4><p class="lib-meta">${entry.format === "NOVEL" ? "小說" : "漫畫"} · 日文原版</p></div>${search}</div>`;
            if (!guide) {
                const status = failed ? "來源暫時無法連線，稍後可再試。" : !navigator.onLine ? "離線，尚未儲存接續資料。" :
                    !data().enabled ? "已關閉網路查詢。" : "來源尚無可核對的改編範圍。";
                output.push(`<article class="lib-card">${header}<p>${status}</p></article>`);
                continue;
            }
            const film = row.kind==="anime" && ["OVA","ONA","SPECIAL","MOVIE"].includes(row.raw.format);
            const conflict = manual && guide.ranges.some(r=>r.unit===manual.unit) && !guide.ranges.some(r=>r.unit===manual.unit && r.end===manual.end);
            const original = `<p class="lib-meta">${esc([guide.start,guide.end].filter(Boolean).join(" → "))}</p>`;
            const source = `<div class="lib-meta lib-guide-source"><span>${esc(guide.checked)} 查詢${failed||!navigator.onLine?" · 上次紀錄":""}</span>
                ${link(guide.url,"MangaBaka")} ${link("https://mangabaka.org/about/data-license","來源授權")}</div>`;
            const ranges = guide.ranges.map(r=>{
                const unit = r.unit === "chapter" ? "話" : "卷";
                const next = r.next ? "可從第 "+r.next+" "+unit+"接續" : r.final ? "原作已到末尾" : "後續篇章尚未確認";
                return `<div class="lib-range"><p>${r.season?"第 "+r.season+" 季":"來源未分季"} · 第 ${r.start}–${r.end} ${unit}</p>
                    ${film || conflict ? "" : `<strong>${next}</strong>`}</div>`;
            }).join("");
            const warning = film ? "這部是電影或特別篇，不能直接套用電視版進度。" :
                conflict ? "個人紀錄和來源範圍不同，請先核對版本。" :
                !ranges ? "資料有缺漏或包含特殊改編，請依來源核對。" : "以原作順序估算，可能有省略或重排。";
            output.push(`<article class="lib-card">${header}<div class="lib-ranges">${ranges || original}</div><p class="lib-meta">${warning}</p>${source}</article>`);
        }
        if (current()) {
            box.innerHTML = output.join("");
            syncOriginalSearch(box,editions);
        }
    }

    function renderDiscover(body) {
        const state = data();
        const options = {manual:state.minutes,details};
        const choices = C.watchChoices(items,options);
        const watchable = mode.budget ? C.watchChoices(items,{...options,budget:mode.budget}) : choices;
        const none = items.some(row=>row.kind==="anime") ? "目前沒有待看集數。" : "先收藏動畫，就能依時間挑一部。";
        const choice = watchable.find(x=> x.item.key === mode.pick);
        const {result,interests} = C.recommend(items,details);
        const external = suggestions.filter(x=>!raw.anime.some(a=>V.getAnimeAniListClaims(a).includes(x.id)));
        const online = !navigator.onLine ? "目前離線，仍可挑選清單內的作品。" :
            !interests.length ? "先為幾部喜歡的動畫評分，或補上作品標籤，就能找到相近的作品。" : "";
        body.innerHTML = `<article class="lib-card lib-feature">${head("今天看什麼")}
            ${choices.length ? `<p class="lib-meta">${mode.budget ? "只列出片長已知且符合時間的作品。" : "從還有集數可看的動畫中選一部。"}</p>
            ${controls("budget",[["0","不限時間"],["15","15 分"],["30","30 分"],["60","60 分"],["120","2 小時"]],String(mode.budget),"可用時間","lib-chips")}
            ${choice?summary(choice.item,choice.minutes?"每集約 "+choice.minutes+" 分鐘":progress(choice.item),"detail","詳情"):""}
            ${watchable.length ? button("roll",choice?"再抽一次":"幫我抽一部 · "+watchable.length+" 部可選","","lib-primary") :
                '<p class="lib-note">沒有符合時間的動畫。可選「不限時間」，或到作品中心設定片長。</p>'}` :
                `<p class="lib-note">${none}</p>${button("add-anime","找新作品","","lib-primary")}`}</article>
            ${choices.length ? `
            ${head("從收藏推薦")}
            <p class="lib-meta">依你的評分、已看完作品的類型與收藏標籤排序。評分只在本機計算。</p>
            <div class="lib-list">${result.slice(0,5).map(x=>`<article class="lib-card">${summary(x.item,x.reason)}</article>`).join("")}</div>` : ""}
            ${head("發現新作")}
            <div data-suggestions class="lib-list">${external.map(x=>`<article class="lib-card">
                <p class="lib-meta">${esc(x.reason)} · ${esc(x.date || "日期待定")}</p><h4>${esc(x.title)}</h4>
                <div class="lib-actions">${link(x.url,"Kitsu")}${saveLaterButton(x)}</div></article>`).join("")}</div>
            <p class="lib-meta" role="status" data-discover-status>${esc(online)}</p>
            ${navigator.onLine ? button("recommend",external.length?"換一批推薦":"依我的偏好尋找新作","","lib-primary"):""}`;
    }

    let recommendationPage = 0;
    async function findNew(panel,trigger) {
        const label = pane.querySelector("[data-discover-status]");
        trigger.disabled = true;
        label.textContent = "正在對照收藏類型…";
        try {
            const excluded = new Set([...raw.anime.flatMap(V.getAnimeAniListClaims),...data().saved.map(x=>x.id)]);
            const local = C.recommend(items,details).interests.filter(s=>/^[a-z][a-z\d-]{0,55}$/u.test(s));
            const availableTags = new Set([...details.values()].flatMap(r=>r.tags));
            const categories = local.filter(t=>availableTags.has(t));
            if (!categories.length) {
                label.textContent = "目前還沒有可核對的偏好。請先確認已在更新中心查過作品，並至少評一部喜歡的動畫。";
                return;
            }
            const topic = categories[recommendationPage % categories.length];
            const similar = items.filter(x=>details.get(x.key)?.tags?.includes(topic) && (x.rating>6 || x.completed)).sort((a,b)=>b.rating-a.rating)[0];
            const reply = await client.more(topic,excluded,panel.signal);
            if (!visiblePanel(panel)) return;
            const reason = similar ? "因為你看過《"+escapeLabel(similar.title)+"》" : "偏好類型 · "+topic;
            const offset = Math.floor(recommendationPage/categories.length)*4 % (reply.length || 1);
            suggestions = [...reply.slice(offset),...reply.slice(0,offset)].slice(0,4).map(x=>({...x,reason}));
            recommendationPage++;
            renderDiscover(pane.querySelector("[data-works-content]"));
            if (!reply.length) pane.querySelector("[data-discover-status]").textContent = "目前這個類型沒有新的推薦。";
        } catch {
            if (visiblePanel(panel)) label.textContent = "推薦來源暫時無法連線。原有收藏仍可使用。";
        } finally { trigger.disabled = false; }
    }

    function renderBackup() {
        const previous = db.previous;
        pane.innerHTML = `<section class="lib-section">
            ${head("書房備份")}
            <p>書房備份包含整個書房。藏書、購書支出、缺冊目標及書籤可另行開啟雲端同步。想看清單、作品連結、提醒、探索和好友只保存在這台裝置。</p>
            <p class="lib-meta">換裝置前請分別匯出書房及主收藏。先在資料管理還原主收藏，再回來匯入書房。備份可能包含私人資料，請妥善保存。</p>
            <div class="lib-actions">${button("download","下載書房備份","","lib-primary")}<button type="button" class="lib-btn" data-library-settings>書房同步</button></div>
            <article class="lib-card"><label>匯入書房備份<input type="file" accept=".json,application/json" data-library-file></label>
            <p class="lib-meta">選擇檔案後會先預覽。還原只替換書房資料，會保留前一次書房內容。</p>
            <div data-library-preview class="lib-stack" role="status" tabindex="-1"></div></article>
            ${previous ? button("undo","切換到上次還原前的書房 · "+new Date(previous).toLocaleDateString("zh-TW")) : ""}
            <p class="lib-meta">新增好友請到「足跡」匯入好友書單。兩種檔案的用途不同。</p>
        </section>`;
    }

    async function previewFile(input,panel) {
        const file = input.files?.[0];
        if (!file) return;
        if (document.getElementById("toast-box")?.dataset?.pageOnly !== undefined) window.closeToast();
        const target = pane.querySelector("[data-library-preview]");
        const previousFocus = document.activeElement;
        target.textContent = "正在讀取書房備份…";
        input.disabled = true;
        importPreview = null;
        try {
            if (file.size > 9*1024*1024) throw Error("書房備份檔太大。");
            const raw = await file.text();
            if (!visiblePanel(panel)) return;
            importPreview = db.preview(raw);
            const {data:next,exportedAt} = importPreview;
            const label = new Date(exportedAt).toLocaleString("zh-TW");
            target.innerHTML = `<strong>已讀取書房備份，請核對內容</strong>
                <p>備份時間　${esc(label)}</p>
                <p>想看 ${next.hub.saved.length} 部 · 藏書 ${next.books.copies.length} 筆 · 好友 ${next.reader.friends.length} 位</p>
                <p class="lib-note">還原後會替換整個書房，包含探索收藏與手動連結。</p>
                ${button("restore","還原此書房備份","","lib-primary")}`;
        } catch (error) {
            input.value = ""; // Allow retrying the same file after a failed read.
            target.textContent = (error.message || "無法讀取這份備份。") + " 若是主收藏備份，請到「資料管理」匯入。";
        } finally { input.disabled = false; }

        // A native picker may return to a field at the very bottom of the screen.
        // Keep the preview in view without moving focus onto the restore action.
        if (!visiblePanel(panel) || !target.isConnected || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return;
        target.focus({preventScroll:true});
        const rect = target.getBoundingClientRect();
        const top = (document.querySelector(".v11-nav")?.getBoundingClientRect().bottom || 0) + 12;
        if (rect.top < top || rect.bottom > innerHeight - 12) {
            const spare = Math.max(0, innerHeight - top - rect.height - 12);
            window.scrollBy({top:rect.top - top - spare / 2, behavior:"instant"});
        }
    }

    async function downloadBackup() {
        await db.load();
        const backup = db.backup();
        const blob = new Blob([JSON.stringify(backup)],{type:"application/json"});
        const anchor = document.createElement("a");
        anchor.href = URL.createObjectURL(blob);
        anchor.download = "anime-tracker-library-"+C.localDay(Date.now())+".json";
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(()=>URL.revokeObjectURL(anchor.href),60000);
    }
    async function saveHub(changes) {
        if (stale) throw Error("這個書房已經有更新，請重開後再試。");
        await db.save("hub",{...data(),...changes},currentPanel.signal);
    }
    async function submit(form) {
        if (!currentCenter()) return;
        const row = itemByKey(mode.selection);
        if (!row) return;
        const fields = Object.fromEntries(new FormData(form)), current = data(),key = row.key;
        if (!snapshot().items.some(x=>x.key===key)) throw Error("這部作品已不在收藏，請回清單重新核對。");
        if (form.dataset.form === "duration") {
            const minutes = current.minutes.filter(x=>x.key!==key);
            if (fields.minutes) minutes.push({key,value:Number(fields.minutes)});
            await saveHub({minutes});
        } else if (form.dataset.form === "link") {
            const other = itemByKey(fields.other);
            if (!other || other.kind === row.kind || !snapshot().items.some(x=>x.key===other.key)) throw Error("找不到要連結的作品。");
            if (current.links.some(pair=>pair.includes(key) && pair.includes(other.key))) throw Error("這兩部已經連結。");
            await saveHub({links:[...current.links,[key,other.key]]});
        } else if (form.dataset.form === "guide") {
            if (!fields.edition.trim()) throw Error("請輸入版本或季別。");
            if (fields.url && !C.safeUrl(fields.url.trim())) throw Error("來源必須是 HTTPS 網址。");
            const guides = current.guides.filter(x=>x.key!==key);
            guides.push({key,edition:fields.edition.trim(),unit:fields.unit,end:Number(fields.end),
                url:fields.url.trim(),notes:fields.notes.trim(),day:C.localDay(Date.now())});
            await saveHub({guides});
        } else return;
        toast("已儲存到書房。", { pageOnly:true });
        draw();
    }
    async function act(trigger) {
        const action = trigger.dataset.hub, key = trigger.dataset.hubKey, panel = currentPanel;
        const item = itemByKey(key);
        if (action!=="back-list" && trigger.closest(".lib-center") && !currentCenter()) return;
        if (action === "tab") {
            if (key==="home") rememberList();
            return switchPanel(key);
        }
        if (action === "list-top") {
            listPositions.delete(mode.tab);
            window.scrollTo({top:0,behavior:"instant"});
            section.querySelector("[aria-current=page]")?.focus({preventScroll:true});
            return;
        }
        if (action === "works") return switchPanel("works",{works:"library"});
        if (action === "visit") return window.navigateLibraryPage(key);
        if (action === "center") return switchPanel("works",{selection:key},key);
        if (action === "back-list") {
            if (history.state?.libraryView?.fromList || history.state?.libraryView?.fromFeed) return history.back();
            navigateState({tab:"works",selection:"",focusKey:"",count:10});
            return draw({scroll:true,refocus:true});
        }
        if (action === "books" || action === "explore") return switchPanel(action,{focusKey:key},trigger.dataset.launch ? "launch" : "");
        if (action === "subpage") return switchPanel("works",trigger.dataset.launch ? {works:key,budget:0,pick:""} : {works:key},trigger.dataset.launch ? "launch" : "");
        if (action === "clear") {mode.kind="all";mode.search="";updateListSize(10);draw();pane.querySelector("[data-library-search]")?.focus();return;}
        if (action === "media") { mode.kind=key;updateListSize(10);return draw(); }
        if (action === "filter") { navigateState({filter:key,count:10});return draw(); }
        if (action === "more-feed" || action === "more-items") {
            updateListSize(mode.count+10);
            return action === "more-feed" ? feedList() : showItems();
        }
        if (action === "budget") { mode.budget=Number(key);mode.pick="";return renderWorks(); }
        if (action === "roll") {
            const available = C.watchChoices(items,{budget:mode.budget,manual:data().minutes,details});
            const pool = available.length>1 ? available.filter(x=>x.item.key!==mode.pick) : available;
            mode.pick = pool[Math.floor(Math.random()*pool.length)]?.item.key || "";
            return renderWorks();
        }
        if (action === "recommend") return findNew(panel,trigger);
        if (action === "download") return downloadBackup();
        if (action === "refresh") return refresh(true);
        if (action === "detail" || action === "themes") {
            if (!item || !snapshot().items.some(x=>x.key===item.key)) return toast("已找不到這部作品。");
            if (item.kind === "anime") return window.openAnimeDetail(item.raw.id,action==="themes");
            return window.CrossMediaTracker?.openWorkDetail(item.workId,item.raw.id,false,item.kind);
        }
        if (action === "notice") {
            const notice = feed.find(x=>x.id===key);
            if (!notice) return;
            if (notice.target) return switchPanel(notice.target,{focusKey:notice.key},key);
            return switchPanel("works",{selection:notice.key},key);
        }
        if (action === "find-original") {
            if (!stillCurrent(raw)) return toast("收藏已變動，請重新核對。");
            const edition=C.adaptations(itemByKey(mode.selection)).find(x=>x.id===key);
            if (!edition) return;
            const novel=edition.format==="NOVEL";
            const form=document.getElementById(novel?"novel-catalog-form":"manga-catalog-form");
            if (!form) return toast("搜尋頁還在載入，請稍後再試。");
            window.navigateLibraryPage(novel?"novels":"manga");
            if (!novel) document.getElementById("manga-catalog").open=true;
            const title=form.querySelector('input[name="title"]');
            title.value=edition.title.slice(0,100);
            title.dispatchEvent(new Event("input",{bubbles:true}));
            form.requestSubmit();
            requestAnimationFrame(()=>form.scrollIntoView({block:"center"}));
            return;
        }
        if (action === "add-anime" || action === "search-anime") {
            window.navigateLibraryPage("anime");
            const add = document.getElementById("add-section"), input = document.getElementById("search-input");
            add.open=true;
            if (key && !input.value.trim()) input.value=key;
            input.focus();
            requestAnimationFrame(()=>add.scrollIntoView({block:"center"}));
            return;
        }
        if (action === "read") {
            const read = new Set(data().read);
            if (read.has(key)) read.delete(key); else read.add(key);
            await saveHub({read:[...read].slice(-2000)});
        } else if (action === "unlink") {
            await saveHub({links:data().links.filter(pair=>!(pair.includes(key) && pair.includes(mode.selection)))});
        } else if (action === "remove-guide") {
            if (!confirm("要刪除這一部的個人改編紀錄嗎？")) return;
            await saveHub({guides:data().guides.filter(x=>x.key!==key)});
        } else if (action === "save-later") {
            const prior = data().saved;
            const saved = prior.filter(x=>x.id!==key);
            if (prior.length === saved.length) {
                const row = [...suggestions,...C.seriesReleases(raw.anime,items,details)].find(x=>x.id === key);
                if (!row || !row.kitsu || !stillCurrent(raw)) return toast("收藏或來源有變動，請重查。");
                saved.unshift({id:row.id,kitsu:row.kitsu,title:row.title,added:C.localDay(Date.now())});
            }
            await saveHub({saved});
            toast(saved.length > prior.length ? "已加入想看清單。" : "已從想看清單移除。", { pageOnly:true });
        } else if (action === "restore" && importPreview || action === "undo") {
            if (stale || recovery()) throw Error("資料已變動，請重新開啟書房後再操作。");
            if (!confirm("確定替換目前的書房資料嗎？未儲存的藏書草稿會清除，主收藏與進度不受影響。若已開啟書房同步，藏書和書籤的變更與刪除也會同步。")) return;
            backgroundSignal.abort();
            backgroundSignal = new AbortController();
            if (action === "restore") await db.restore(importPreview);
            else await db.undo();
            // The persistent marker covers missed notices. Ignore delayed, already handled notices.
            try { broadcast?.postMessage({replacedAt:db.revision}); } catch { /* Already committed. */ }
            toast("書房已還原。", { pageOnly:true });
        } else return;
        if (visiblePanel(panel)) draw();
    }

    let cacheTicket=0,appliedCache=0;
    function presentCache(content,ticket) {
        if (ticket<appliedCache) return;
        appliedCache=ticket;
        cache=new Map(content.entries);
        guideCache=new Map(content.guides);
        sourceMap=new Map(content.sources);
    }
    async function storeCache(changes) {
        const ticket=++cacheTicket;
        try {
            const content=await vault.update(cacheName,prior=>S.mergePublicCache(prior,changes));
            presentCache(content,ticket);
        } catch {
            // A quota failure may limit offline lookup. It must never block progress or other writes.
            const memory={entries:[...cache],guides:[...guideCache],sources:[...sourceMap]};
            presentCache(S.mergePublicCache(memory,changes),ticket);
        }
    }
    async function loadCache() {
        const ticket=++cacheTicket;
        try { presentCache(S.mergePublicCache(await vault.get(cacheName)),ticket); }
        catch { /* Corrupt or missing optional information must not break startup. */ }
    }

    async function observeBookSource(entity, at=Date.now()) {
        if (typeof entity?.id!=="string" || !/^Q[1-9]\d*$/u.test(entity.id)) return;
        // A missing item or a complete response with no usable link is a withdrawal. A
        // truncated response without the requested claims is not a reason to discard proof.
        const missing=entity.missing===true || entity.missing==="";
        if (!missing && (entity.type!=="item" || !entity.claims ||
            typeof entity.claims!=="object" || Array.isArray(entity.claims))) return;
        const row=missing ? null : S.bookReference(entity);
        // A different tab may have inserted the positive result since this tab loaded.
        await storeCache({sources:[[entity.id,{at,row}]]});
        repaintCenter();
        // No titles, identifiers or personal state are published on this channel.
        broadcast?.postMessage("public-book-check");
    }

    async function checkSources(force,signal) {
        const view = snapshot();
        if (!view.items.length && !db.revision && !active) return;
        const now=Date.now();
        lastRefresh=now;
        message="正在核對近期消息…";
        refreshNote();
        const eligible = view.items.filter(x=>x.kind==="anime" && x.id && x.raw.anilistTitles && !x.raw.deletedAt);
        const rank = item => cache.get(item.id)?.stamp !== S.stamp(item) ? 0 : cache.get(item.id).at;
        const pending = eligible.filter(x=>{
            const last = cache.get(x.id);
            if (!last || last.stamp !== S.stamp(x)) return true;
            return now-last.at >= (force ? 60_000 : last.failed ? 3600000 : 86400000);
        }).sort((a,b)=>rank(a)-rank(b) || Number(b.completed)-Number(a.completed));
        const due = pending.slice(0,4);
        const send = automaticFetch(view,backgroundSignal);
        const secondary = [];
        // Books refreshes its own current view to preserve unsaved forms.
        if (!visibleBooks()) secondary.push(modules.books.refresh(ctx("books",view,backgroundSignal)));
        if (!(active && mode.tab==="explore")) secondary.push(modules.explore.refresh(ctx("explore",view,backgroundSignal)));
        const extra = Promise.allSettled(secondary);
        let checked = 0, failed = 0, unknown = 0;
        const changes = [];
        const mark = (item,row,failed) => {
            changes.push([item.id,{stamp:S.stamp(item),at:now,failed,row}]);
        };
        if (due.length) {
            let mapped;
            try { mapped = await client.mappings(due,signal,send); }
            catch { if (signal.aborted) return; }
            for (const item of due) {
                if (signal.aborted || document.hidden || !navigator.onLine) break;
                if (!mapped) { failed++;mark(item,null,true);continue; }
                const kitsuId = mapped.get(item.id);
                if (!kitsuId) { unknown++;mark(item,null,false);continue; }
                try {
                    const row = await client.lookup(item,kitsuId,signal,send);
                    if (signal.aborted) return;
                    if (row) checked++; else unknown++;
                    mark(item,row,false);
                } catch {
                    if (signal.aborted) return;
                    failed++;mark(item,null,true);
                }
            }
            if (changes.length) {
                await storeCache({entries:changes});
                broadcast?.postMessage("public-library-check");
            }
        }
        const results = await extra;
        if (signal.aborted) return;
        if (stillCurrent(view)) showBadge(notices(view,detailsFor(view.items)));
        if (results.some(x=>x.status==="rejected" || x.value?.failed)) failed++;
        const verified = eligible.filter(x=>cache.get(x.id)?.row?.stamp===S.stamp(x)).length;
        const text = [];
        if (eligible.length) text.push("已核對續作來源 "+verified+"／"+eligible.length+" 部");
        if (checked) text.push("本次查詢 "+checked+" 部");
        if (pending.length > due.length) text.push("另有 "+(pending.length-due.length)+" 部待分批檢查");
        if (unknown) text.push(unknown+" 部來源待確認");
        if (failed) text.push("部分來源未回應，保留上次紀錄");
        if (force && !due.length && !failed && eligible.length) text.push("近期查過的作品稍後再查");
        if (force && !text.length) text.push("沒有可供核對的動畫來源");
        message = text.join(" · ");
        // The main shelf can stay in front throughout an upgrade. Stop on errors,
        // pause, offline or hidden tabs; visibility/online events resume work.
        const more = pending.length>due.length || results.some(r=>r.value?.checked>=3);
        if (more && !failed && !signal.aborted && data().enabled) {
            clearTimeout(batchTimer);
            batchTimer=setTimeout(()=>void refresh(),61000);
        }
    }
    function visibleBooks() {return active && mode.tab==="books";}
    function refresh(force=false) {
        if (!ready || stale || !available()) {
            if (force) toast("目前無法連線查詢，請稍後再試。");
            return;
        }
        if (refreshTask) return refreshTask;
        if (!data().enabled) {
            message = "已暫停自動查詢。可在下方「更新來源與設定」開啟。";
            refreshNote();
            return;
        }
        if (!force && Date.now()-lastRefresh < 60000) return;
        const signal=backgroundSignal.signal;
        const check = async () => {
            // The first cross-media commit can change the work references. Keep
            // the local shelf interactive, but take the lookup snapshot only after it settles.
            const referencesReady = await window.CrossMediaTracker?.initialReferencesReady;
            if (signal.aborted || stale || !available()) return;
            if (referencesReady === false) {
                referencesUnavailable=true;
                message="已暫停查詢新消息，重開網站後會再試。";
                return;
            }
            if (!active) {
                // An idle tab may have missed a pause or restore from another tab.
                await Promise.all([db.load(),loadCache()]);
            }
            if (signal.aborted || stale || !available() || !data().enabled) return;
            await checkSources(force,signal);
        };
        // Never block editing on a lookup. Concurrent launches share the public
        // cache instead of each scanning the same first batch.
        refreshTask = (!active && navigator.locks?.request
            ? navigator.locks.request("anime-library-source-check",{ifAvailable:true},lock => lock ? check() : undefined)
            : check()).catch(()=>{
            if (signal.aborted) return;
            message="這次沒有完成來源核對，請稍後重試。";
        }).finally(()=>{
            refreshTask=null;
            if (ready && active) {
                details=detailsFor(items);
                if (mode.tab==="works") repaintCenter();
                if (mode.tab==="feed") publicationChanged();
                refreshNote();
            }
        });
        return refreshTask;
    }
    function publicationChanged() {
        if (!ready || stale || recovery()) return;
        clearTimeout(timer);
        timer=setTimeout(()=>{
            if (stale || recovery()) return;
            if (active && mode.tab==="home") {
                try {
                    updateSnapshot();
                    updateLaunch();
                    showBadge(notices());
                    if (startupIdle && !lastRefresh && items.length) void refresh();
                } catch (error) { showError(error); }
                return;
            }
            if (!active || mode.tab!=="feed") {
                try {
                    const current=snapshot();
                    showBadge(notices(current,detailsFor(current.items)));
                    // A restore or sync may deliver the first shelf after the initial idle check.
                    if (startupIdle && !lastRefresh && current.items.length) void refresh();
                    if (active && mode.tab==="works") repaintCenter();
                } catch { /* A background indicator never blocks the main collection. */ }
                return;
            }
            try {
                updateSnapshot();
                feed=notices();
                showBadge(feed);
                if (pane.querySelector("[data-feed-list]")) feedList();
            } catch(error) {showError(error);}
        },180);
    }

    function offlineStatus(visible=active) {
        // Keep the status in the library header so that it never covers an action or credit.
        section.querySelector("[data-lib-offline]").hidden=!visible || navigator.onLine;
        document.getElementById("v11-offline")?.toggleAttribute("data-lib-inline",visible);
    }
    const appearanceButton = document.querySelector(".app-brand .appearance-launch");
    const appearanceHome = appearanceButton?.parentElement;

    function placeAppearanceButton(visible) {
        const target = visible ? section.querySelector("[data-library-appearance]") : appearanceHome;
        if (target && appearanceButton && appearanceButton.parentElement !== target) target.append(appearanceButton);
    }

    // Do not present a tappable tab until its first panel is ready. An early
    // click after an offline reload used to disappear behind the restored view.
    function navigationReady(enabled) {
        section.querySelector("[data-library-loading]").hidden = enabled;
        if (!enabled) {
            section.querySelector(".lib-tabs").replaceChildren();
            section.querySelector("#library-studio-title").textContent="我的書房";
            delete section.dataset.view;
        }
        section.querySelector(".lib-tabs").hidden = !enabled || mode.tab === "home";
        for (const part of section.querySelectorAll(".lib-shelf-backup,[data-shelf-count]")) part.hidden = !enabled;
        for (const button of section.querySelectorAll("[data-tab],.lib-shelf-backup")) button.disabled = !enabled;
        section.querySelector("[data-library-body]").setAttribute("aria-busy",String(!enabled));
    }
    let visit = 0;
    async function visibility(visible) {
        offlineStatus(visible);
        placeAppearanceButton(visible);
        if (visible === active && ready) return;
        const ticket = ++visit;
        active=visible;
        navigationReady(false);
        if (!visible) {
            listPositions.clear();
            closePanel();
            section.querySelector("[data-library-body]")?.replaceChildren();
            return;
        }
        try {
            readRoute();
            navigateState(pendingView ?? {});
            pendingView=null;
            // The last open panel can be a work center. Hydrate both source caches even when offline.
            await Promise.all([db.load(),loadCache(),modules.books.readTrustedPublicCatalog()]);
            if (!active || ticket !== visit) return;
            stale=false;
            ready=true;
            window.dispatchEvent(new Event("anime:library-ready"));
            draw();
            navigationReady(true);
            void refresh();
        } catch(error) { if (active && ticket === visit) showError(error); }
    }

    section.setAttribute("aria-labelledby", "library-studio-title");
    section.innerHTML = `<header class="lib-shell">
        <div class="lib-context">
            <button type="button" class="lib-btn lib-return" data-v11-go-to="anime"><span aria-hidden="true">←</span> 回主站</button>
            <div class="lib-context-actions">
                <button type="button" class="lib-btn lib-quiet" data-v11-go-to="data">資料管理</button>
                <a class="updates-launch" data-open-updates href="updates/" aria-haspopup="dialog">更新紀錄</a>
                <span data-library-appearance></span>
            </div>
        </div>
        <div class="lib-hero">
            <svg class="lib-books-mark" aria-hidden="true" width="44" height="44" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
                <g stroke-width="1.8">
                    <path d="M6 44h44M11 48h34"/>
                    <rect x="9" y="17" width="8" height="25" rx="2" fill="currentColor" fill-opacity=".23"/>
                    <rect x="19" y="11" width="10" height="31" rx="2" fill="currentColor" fill-opacity=".55"/>
                    <path d="M12 21h2m-2 16h2M22 16h4m-4 3h4m-4 18h4"/>
                    <g stroke="var(--manga-text)" transform="rotate(-17 40 40)">
                        <rect x="37" y="18" width="8" height="24" rx="2" fill="var(--manga-text)" fill-opacity=".2"/>
                        <path d="M40 22h2m-2 14h2m-2 2.5h2"/>
                    </g>
                </g>
                <path d="m42 5 1.6 4.5L48 11l-4.4 1.5L42 17l-1.6-4.5L36 11l4.4-1.5z" stroke="none" fill="currentColor"/>
            </svg>
            <div>
            <h1 id="library-studio-title" tabindex="-1">我的書房</h1>
            <p data-library-loading role="status" hidden>正在載入書房…</p>
            <p data-shelf-count></p>
            <span data-lib-offline role="status" hidden>目前離線</span>
            <button type="button" data-library-settings data-library-sync hidden></button>
        </div>${button("tab","備份","backup","lib-quiet lib-shelf-backup")}
            ${button("list-top","↑ 回頂端","","lib-quiet lib-list-top")}
        </div>
        <nav class="lib-tabs" aria-label="書房" hidden></nav>
        </header>
        <p class="lib-status" data-library-status hidden role="alert"></p><div data-library-body></div>`;
    navigationReady(false);
    section.addEventListener("click",async event=>{
        const trigger = event.target.closest("button[data-tab],button[data-hub]");
        if (!trigger || !section.contains(trigger) || trigger.disabled || !ready) return;
        trigger.disabled=true;
        try {
            if (trigger.dataset.tab) openDestination(trigger.dataset.tab);
            else await act(trigger);
        } catch(error) { if (error.name!=="AbortError") showError(error); }
        finally { trigger.disabled=false; }
    });
    section.addEventListener("submit",async event=>{
        const form = event.target;
        if (!form.matches("[data-form]") || !["link","duration","guide"].includes(form.dataset.form)) return;
        event.preventDefault();
        const btn = form.querySelector('button[type="submit"]');
        if (btn.disabled) return;
        btn.disabled = true;
        try { await submit(form); }
        catch(error) { if (error.name!=="AbortError") { showError(error);toast(error.message); } }
        finally { btn.disabled=false; }
    });
    section.addEventListener("input",event=>{
        if (!event.target.matches("[data-library-search]")) return;
        mode.search=event.target.value;
        updateListSize(10);
        showItems();
    });
    section.addEventListener("change",async event=>{
        const target=event.target;
        if (target.matches("[data-library-file]")) return previewFile(target,currentPanel);
        if (!target.matches("[data-hub-autocheck]")) return;
        const enabled=target.checked;
        target.disabled=true;
        try { await saveHub({enabled}); }
        catch(error) { target.checked=!enabled;showError(error);return; }
        finally { target.disabled=false; }
        if (!enabled) {
            clearTimeout(batchTimer);
            backgroundSignal.abort();
            backgroundSignal=new AbortController();
            message="已暫停自動查詢。";
            refreshNote();
            return;
        }
        message="";
        refreshNote();
        // A cancelled pass can still be waiting for the initial write. Only an
        // explicit re-enable may queue another pass, and a later pause wins.
        const resumed=backgroundSignal.signal;
        if (refreshTask) await refreshTask;
        if (!resumed.aborted && !stale && data().enabled && available()) void refresh(true);
    });
    function notifyReader() {
        if (active && mode.tab==="works" && mode.selection) currentCenter();
        if (active && mode.tab==="reader" && !stillCurrent(raw)) {
            pane?.dispatchEvent(new Event("library-shelf-changed"));
        }
    }
    if (broadcast) broadcast.onmessage=async event=>{
        if (Number.isSafeInteger(event.data?.cloud)) {
            // Metadata-only checks never invalidate a local editor or a backup preview.
            if (!event.data.changed && !db.revision && event.data.cloud === 1) {
                await db.load().catch(()=>{});
            }
            window.dispatchEvent(new Event("anime:books-checkpoint"));
            if (!event.data.changed || event.data.cloud <= db.revision) return;
            if (!active || mode.tab !== "books" || !modules.books.editingBooks(pane)) {
                try {
                    await db.load();
                    if (active && mode.tab === "books") draw();
                    publicationChanged();
                    window.dispatchEvent(new Event("anime:books-checkpoint"));
                    return;
                } catch { /* Retain the existing view and surface the stale write guard. */ }
            }
            stale=true;
            showError(Error("另一分頁已同步書房。請先記下未儲存的變更，再切頁回來。"));
            return;
        }
        if (Number.isSafeInteger(event.data?.replacedAt)) {
            clearReplacedDrafts(event.data.replacedAt);
            return;
        }
        if (event.data==="public-book-check" || event.data==="public-library-check") {
            if (ready) void loadCache().then(()=>{
                if (active && mode.tab==="works") repaintCenter();
                publicationChanged();
            }).catch(()=>{});
            return;
        }
        if (!ready || !Number.isSafeInteger(event.data) || event.data<=db.revision) return;
        stale=true;
        clearTimeout(batchTimer);
        backgroundSignal.abort();
        backgroundSignal=new AbortController();
        notifyReader();
        if (active) showError(Error("另一分頁已更新書房。為保留正在編輯的內容，請先記下變更，再切頁回來。"));
        else void db.load().then(()=>{stale=false;publicationChanged();}).catch(()=>{});
    };
    window.addEventListener("popstate",()=>{
        if (!active || !ready || history.state?.animeTrackerNavigation?.page!=="library" ||
            history.state?.animeTrackerNavigation?.detail) return;
        const old=JSON.stringify(mode);
        readRoute();
        if (old!==JSON.stringify(mode)) {
            const {y,returnKey}=history.state?.libraryView || {};
            draw({scroll:!Number.isFinite(y)});
            const token=drawToken;
            if (Number.isFinite(y)) requestAnimationFrame(()=>{
                // An immediate search or tap takes priority over restoring the old card's focus.
                if (!active || drawToken!==token || history.state?.libraryView?.y!==y || pane.contains(document.activeElement)) return;
                window.scrollTo({top:y,behavior:"instant"});
                if (returnKey) focusListItem(returnKey);
            });
        }
    });
    window.addEventListener("online",()=>{offlineStatus();refreshNote();void refresh();});
    window.addEventListener("offline",()=>{offlineStatus();refreshNote();});
    window.addEventListener("anime:event-day-changed",publicationChanged);
    window.addEventListener("storage",event=>{
        if (event.key===null || shelfKeys.includes(event.key)) {
            notifyReader();
            publicationChanged();
        }
    });
    document.addEventListener("visibilitychange",()=>{if (!document.hidden) {notifyReader();publicationChanged();void refresh();}});
    window.addEventListener("pageshow",notifyReader);
    const modal=document.getElementById("v11-detail-modal");
    if (modal) new MutationObserver(()=>{
        if (modal.hidden && active && ["works","feed"].includes(mode.tab)) {
            if (mode.tab==="feed") publicationChanged();
            else if (!pane.querySelector("details[open]")) draw();
        }
    }).observe(modal,{attributes:true,attributeFilter:["hidden"]});
    document.querySelector("[data-library-year]")?.addEventListener("click",()=>{
        pendingView={tab:"reader",selection:""};
        window.navigateLibraryPage("library");
    });
    document.querySelector("[data-library-backup]")?.addEventListener("click",()=>{
        pendingView={tab:"backup",selection:""};
        window.navigateLibraryPage("library");
    });
    window.LibraryStudio = {visibility,publicationChanged,observeBookSource,get ready(){return ready;},
        cloud: {
            cloudSnapshot:db.cloudSnapshot,
            saveCloud:db.saveCloud,
            canApply:()=>ready && !stale && !importPreview && !modules.books.editingBooks(active && mode.tab === "books" ? pane : null)
        }
    };
    try {
        await Promise.all([loadCache(),db.load(),modules.books.readTrustedPublicCatalog()]);
        ready=true;
        window.dispatchEvent(new Event("anime:library-ready"));
        if (!section.hidden) {
            // A concurrent visit already owns the route and pending form state.
            if (!active) await visibility(true);
        }
        // Build the local projection even before a first visit, offline or paused.
        // Reuse the main keys, never seed an empty library or rewrite the shelf.
        else publicationChanged();
        const start=()=>{startupIdle=true;void refresh();};
        if (typeof requestIdleCallback==="function") requestIdleCallback(start,{timeout:6500});
        else setTimeout(start,3500);
    } catch(error) { showError(error); }
})();
