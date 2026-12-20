"use strict";

// Serialized only into a loopback test page. No pre-installed session, real
// provider, mailbox, or external calls. Let the bundled SDK create the session.
function installEmailProbe() {
    if (location.hostname !== "127.0.0.1" || window.ANIME_SYNC_CONFIG || window.emailProbe) {
        throw Error("Expected an isolated login test");
    }
    const project = "https://email-check.example.invalid";
    const user = {id:"00000000-0000-4000-8000-000000000220",email:"home@example.invalid"};
    const probe = window.emailProbe = {userId:user.id,sends:0,verifies:0,identities:0,reads:0,writes:0,unexpected:0,taps:[]};
    const platform = window.fetch.bind(window);
    document.addEventListener("click",event => {
        const action = event.target.closest?.("[data-sync]")?.dataset.sync;
        if (action && event.isTrusted) probe.taps.push(action);
    },true);
    window.fetch = async (input,init) => {
        const url = new URL(input.url || input,location.href);
        if (url.origin === location.origin) return platform(input,init);
        const method = init?.method || input.method || "GET";
        const path = url.pathname;
        if (url.origin === project) {
            if (method === "POST" && path === "/auth/v1/otp") {
                const data = JSON.parse(init.body);
                // Safari starts at /Anime/. The installed app uses the manifest's
                // /Anime/index.html. Require the exact current entry without a
                // query, fragment or a second redirect in both cases.
                const redirects = url.searchParams.getAll("redirect_to");
                const entry = location.pathname;
                if (data.email === user.email && (entry === "/Anime/" || entry === "/Anime/index.html") &&
                    redirects.length === 1 && redirects[0] === location.origin + entry) {
                    probe.sends++;
                    return Response.json({});
                }
            }
            if (method === "POST" && path === "/auth/v1/verify") {
                const data = JSON.parse(init.body);
                if (data.type === "email" && data.email === user.email) {
                    probe.verifies++;
                    if (data.token !== "01234567" || probe.used) {
                        return Response.json({code:403,error_code:"otp_expired",msg:"Do not echo " + data.token},{status:403});
                    }
                    if (probe.stall) {
                        probe.signal = init.signal;
                        await new Promise(resolve => probe.resume = resolve);
                    }
                    probe.used = true;
                    return Response.json({access_token:"local-access",refresh_token:"local-refresh",token_type:"bearer",
                        expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:probe.replyOwner || user});
                }
            }
            const authenticated = new Headers(init?.headers || input.headers).get("authorization") === "Bearer local-access";
            if (path === "/auth/v1/user" && new Headers(init?.headers || input.headers).get("authorization") === "Bearer second-account") {
                return Response.json({msg:"different account"},{status:403});
            }
            if (authenticated && method === "GET" && path === "/auth/v1/user") {
                probe.identities++;
                if (probe.rejectIdentity) return Response.json({msg:"check required"},{status:403});
                if (probe.holdIdentity) await new Promise(resolve => probe.allowIdentity = resolve);
                return Response.json(probe.verifiedOwner || user);
            }
            if (authenticated && method === "GET" && path === "/rest/v1/anime_tracker_payloads" && url.searchParams.get("user_id") === "eq." + user.id) {
                probe.reads++;
                return Response.json(probe.remote ? [probe.remote] : []);
            }
            if (authenticated && method === "POST" && path === "/rest/v1/rpc/anime_tracker_compare_and_save") {
                const data = JSON.parse(init.body);
                if (probe.consentAccepted !== false && data.expected_user_id === user.id &&
                    data.expected_revision === 0 && !probe.remote && data.mutation_id) {
                    probe.writes++;
                    probe.remote = {revision:1,payload:data.incoming_payload,last_mutation_id:data.mutation_id};
                    return Response.json({status:"saved",revision:1});
                }
            }
        }
        probe.unexpected++;
        throw Error("Non-fixture request refused");
    };
    window.ANIME_SYNC_CONFIG = {supabaseUrl:project,anonKey:"test-only"};
}

module.exports = { installEmailProbe };
