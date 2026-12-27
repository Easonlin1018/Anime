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
    const normalize = text => text.normalize("NFKC").toLowerCase().replace(/\s+/gu,"");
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
                }
            }
        });
    }

    function show(append = false) {
        const term = normalize(search.value);
        const version = /^v?(\d+)$/u.exec(term)?.[1];
        let count = 0;
        let firstNew;
        for (const entry of entries) {
            const summary = entry.querySelector("summary");
            const fixes = entry.querySelector(".fixed");
            const text = fixed ? summary.textContent + (fixes?.textContent || "") :
                summary.textContent + [...entry.querySelectorAll(".group,.tip")].map(n=>n.textContent).join("");
            const matches = version ? entry.querySelector("b").textContent === "v"+version : normalize(text).includes(term);
            const visible = (!selected || entry.id === selected) && (!fixed || fixes) && matches;
            if (visible) count++;
            const hidden = !visible || count > limit;
            if (append && !hidden && entry.hidden && !firstNew) firstNew = summary;
            entry.hidden = hidden;
            if (!append) {
                entry.open = !hidden && (count === 1 || fixed || Boolean(term));
                entry.querySelector(".outcome").textContent = "";
                entry.querySelector(".url").hidden = true;
            }
        }
        const active = Boolean(term || fixed || selected || unavailable);
        results.hidden = !active;
        find(".count").textContent = unavailable ? "找不到指定版本，已顯示全部" : selected ? "正在查看指定版本" :
            count ? `共 ${count} 則${fixed ? "含修復的" : ""}更新` : "沒有符合條件的更新";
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
    filter.addEventListener("click",()=>{ clearSelection(); fixed = !fixed; show(); });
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