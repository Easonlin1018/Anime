function initNotes(root, close) {
    const find = selector => root.querySelector(selector);
    const entries = [...root.querySelectorAll(".entry")];
    const search = find(".find input");
    const filter = find(".filter");
    const reset = find(".reset");
    const more = find(".more");
    const results = find(".results");
    const pageSize = 6;
    const local = location.protocol === "file:";
    const site = local ? "https://easonlin1018.github.io" : location.origin;
    const normalize = text => text.normalize("NFKC").toLowerCase().trim();
    // Index only published text. Button feedback and pasted links never become matches.
    const records = entries.map(entry=>{
        const title = entry.querySelector("summary").textContent;
        const fixes = entry.querySelector(".fixed");
        const body = [...entry.querySelectorAll(".group,.tip")].map(n=>n.textContent);
        return {entry, version:entry.querySelector("b").textContent.slice(1),
            all:normalize([title,...body].join(" ")),
            fixes:fixes && normalize(title+" "+fixes.textContent)};
    });
    let limit = pageSize;
    let fixed = false;
    let selected = "";
    let unavailable = false;
    const address = id => site + "/Anime/updates/#" + id;

    if (close) {
        find(".home").hidden = true;
        const button = find(".close");
        button.hidden = false;
        button.autofocus = true;
        button.addEventListener("click",close);
    } else {
        find(".home").href = site + "/Anime/";
    }

    for (const entry of entries) {
        const body = entry.querySelector(".body");
        body.append(find("#sharing").content.cloneNode(true));
        const copy = body.querySelector(".copy");
        const hint = body.querySelector(".outcome");
        const url = body.querySelector(".url");
        copy.addEventListener("click",async () => {
            const link = address(entry.id);
            hint.textContent = "";
            url.hidden = true;
            try {
                await navigator.clipboard.writeText(link);
                hint.textContent = "已複製這一版的連結";
            } catch {
                hint.textContent = "請選取下方連結，手動複製";
                url.value = link;
                url.hidden = false;
                if (entry.open && !entry.hidden && entry.isConnected) {
                    url.focus();
                    url.select();
                    url.closest(".sharing").scrollIntoView({block:"nearest",behavior:"instant"});
                }
            }
        });
    }

    function show(append = false) {
        const term = normalize(search.value);
        const words = term.split(/\s+/u).filter(Boolean);
        let count = 0;
        let firstNew;
        for (const {entry,version,all,fixes} of records) {
            const text = fixed ? fixes : all;
            const visible = (!selected || entry.id === selected) && text && words.every(word=>{
                const number = /^v?(\d{1,3})$/u.exec(word)?.[1];
                return number ? version === number : text.includes(word);
            });
            if (visible) count++;
            const hidden = !visible || count > limit;
            if (append && !hidden && entry.hidden && !firstNew) firstNew = entry.querySelector('summary');
            entry.hidden = hidden;
            if (!append) {
                entry.open = !hidden && (count === 1 || fixed || Boolean(term));
                entry.querySelector(".outcome").textContent = "";
                entry.querySelector(".url").hidden = true;
            }
        }
        const active = Boolean(term || fixed || selected || unavailable);
        results.hidden = !active;
        const status = find(".count");
        if (unavailable) status.textContent = "找不到指定版本，已顯示全部";
        else if (selected) {
            const item = entries.find(entry => entry.id === selected);
            const label = item.querySelector("b").textContent + (item.querySelector(".meta span") ? " 補充" : "");
            status.textContent = !count ? label+" 未列修復" : fixed ? label+" 的修復" : "正在查看 "+label;
        } else if (!count) {
            status.textContent = fixed ? "沒有符合的修復，試試關閉「只看修復」" : "沒有符合條件的更新";
        } else status.textContent = "共 "+count+" 則"+(fixed ? "含修復的" : "")+"更新";
        search.placeholder = selected ? "搜尋所有版本" : "搜尋功能或版本";
        filter.setAttribute("aria-pressed",String(fixed));
        find(".index").classList.toggle("fixes-only",fixed);
        more.parentNode.hidden = count <= limit;
        more.textContent = "更早的更新（還有 " + Math.max(0,count-limit) + " 則）";
        firstNew?.focus();
    }
    function clearSelection() {
        if (!close && location.hash) {
            try { history.replaceState(null,"",location.pathname); } catch { /* A local file may be read-only. */ }
        }
        selected = "";
        unavailable = false;
        limit = pageSize;
    }
    function followLink() {
        const id = location.hash.slice(1);
        selected = entries.some(entry => entry.id === id) ? id : "";
        unavailable = Boolean(id && !selected);
        fixed = false;
        limit = pageSize;
        search.value = "";
        show();
        // An exact version at the beginning of the list replaces native anchor scrolling.
        requestAnimationFrame(() => window.scrollTo(0,0));
    }
    find(".tools").hidden = false;
    search.addEventListener("input",()=>{ clearSelection(); show(); });
    filter.addEventListener("click",()=>{
        if (unavailable) clearSelection();
        limit = pageSize;
        fixed = !fixed;
        show();
    });
    reset.addEventListener("click",()=>{
        clearSelection();
        search.value = "";
        fixed = false;
        show();
        filter.focus({preventScroll:true});
    });
    more.addEventListener("click",()=>{ limit += pageSize; show(true); });
    if (close) show();
    else {
        window.addEventListener("hashchange",followLink);
        if (location.hash) followLink();
        else show();
    }
}
