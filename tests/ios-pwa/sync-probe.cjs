// Serialized into loopback tests only. The product's own SDK handles the
// request. No real account is used and no write is accepted.
"use strict";

function installSyncProbe(nativePrompt = false, waitForBusyFrame = false) {
    if (location.hostname !== "127.0.0.1" || window.ANIME_SYNC_CONFIG || window.simSyncProbe) {
        throw Error("Not an isolated preview");
    }
    const project = "https://mobile-sync.example.invalid";
    const user = {id:"00000000-0000-4000-8000-000000000100",email:"local@example.invalid"};
    const probe = window.simSyncProbe = {reads:0,unexpected:0,confirmations:0,taps:0,trusted:0};
    const platform = window.fetch.bind(window);
    window.fetch = async (input,init) => {
        const url = new URL(input.url || input, location.href);
        if (url.origin === location.origin) return platform(input,init);
        if (url.origin === project && (init?.method || input.method || "GET") === "GET") {
            if (url.pathname === "/auth/v1/user") return Response.json(user);
            if (url.pathname === "/rest/v1/anime_tracker_payloads" && url.searchParams.get("user_id") === "eq." + user.id) {
                probe.reads++;
                if (!nativePrompt) await new Promise(resolve => probe.resolve = resolve);
                if (waitForBusyFrame) {
                    // A same-turn reply can open Safari's modal while XCTest
                    // is still delivering the touch. Let WebKit paint the
                    // product's actual busy state before returning this read.
                    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
                    const action = document.querySelector('[data-sync="sync"]');
                    const status = document.getElementById("v11-sync-status");
                    if (!action?.disabled || !action.innerText.includes("同步中") ||
                        !status?.innerText.includes("正在核對") || probe.confirmations) {
                        probe.unexpected++;
                        throw Error("Missing first sync busy state");
                    }
                }
                return Response.json([]);
            }
        }
        probe.unexpected++;
        throw Error("Unexpected sync request");
    };
    document.addEventListener("click",event => {
        if (event.target.closest?.('[data-sync="sync"]')) {
            probe.taps++;
            if (event.isTrusted) probe.trusted++;
        }
    },true);
    const originalConfirm = window.confirm.bind(window);
    window.confirm = message => {
        if (!message.includes("要開始同步嗎")) throw Error("Unexpected confirmation");
        probe.confirmations++;
        if (!nativePrompt) return false;
        const accepted = originalConfirm(message);
        if (!accepted) setTimeout(async () => {
            const bound = await window.animeStorageVault.get("sync:local-library-v1");
            if (bound || probe.taps !== 1 || probe.trusted !== 1 || probe.reads !== 1 ||
                probe.confirmations !== 1 || probe.unexpected) return;
            const marker = document.createElement("p");
            marker.textContent = "QA sync tap: trusted, 1 read, 0 writes, unbound";
            document.getElementById("v11-sync-controls").append(marker);
        },0);
        return accepted;
    };
    window.ANIME_SYNC_CONFIG = {supabaseUrl:project,anonKey:"fixture-only"};
    localStorage.setItem("sb-mobile-sync-auth-token",JSON.stringify({
        access_token:"fixture",refresh_token:"fixture",token_type:"bearer",
        expires_at:Math.floor(Date.now()/1000)+3600,user
    }));
}

module.exports = {installSyncProbe};
