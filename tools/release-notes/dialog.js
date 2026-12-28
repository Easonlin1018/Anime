// The worker uses the verified reader for a shared link opened offline.
if (document.currentScript?.hasAttribute("data-offline-updates")) {
    document.body.innerHTML = template;
    initNotes(document);
    return;
}

// The app opens the same public reader locally, without navigating away
// from the active editor. Native modal focus and Escape stay in one document.
const marker = "animeReleaseNotes";
// A reload replaces the document and closes its dialog. Other navigation
// copies history.state, so retire this entry's UI flag before changing pages.
if (history.state?.[marker]) {
    const restored = {...history.state};
    delete restored[marker];
    try { history.replaceState(restored,""); } catch { /* History is restricted. */ }
}
let dialog;
function openReader(opener, forward) {
    if (dialog) return;
    const panel = document.createElement("dialog");
    panel.className = "updates-dialog";
    panel.setAttribute("aria-label","更新紀錄");
    const shadow = panel.appendChild(document.createElement("div")).attachShadow({mode:"open"});
    shadow.innerHTML = template;
    function dismiss() {
        if (dialog !== panel) return;
        panel.close();
        panel.remove();
        dialog = null;
        if (opener?.isConnected) opener.focus({preventScroll:true});
        if (history.state?.[marker]) history.back();
    }
    initNotes(shadow,dismiss);
    panel.addEventListener("cancel",event=>{ event.preventDefault(); dismiss(); });
    panel.addEventListener("close",dismiss);
    document.body.append(panel);
    try { panel.showModal(); }
    catch { panel.remove(); return; }
    dialog = panel;
    if (!forward && !history.state?.[marker]) {
        try { history.pushState({...history.state,[marker]:true},""); }
        catch { /* The close button still works when history is unavailable. */ }
    }
}
document.addEventListener("click",event=>{
    const opener = event.target.closest("[data-open-updates]");
    if (!opener || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) return;
    openReader(opener,false);
    if (dialog) event.preventDefault();
});
window.addEventListener("popstate",event=>{
    if (event.state?.[marker]) openReader(document.activeElement,true);
    else if (dialog) dialog.close();
});