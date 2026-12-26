"use strict";

// Runs only on a dedicated loopback origin. Do not use a real account or
// borrow data from an installed app. Preserve the actual Safari fixture.
function nativeSyncFlow(installProbe) {
    if (location.origin !== "http://127.0.0.1:43279" || location.pathname !== "/Anime/" ||
        navigator.standalone || window.ANIME_SYNC_CONFIG || window.simSyncProbe) throw Error("Not the isolated Safari run");
    const core = window.AnimeTrackerV11, vault = window.animeStorageVault;
    const original = window.fetch.bind(window);
    const headers = {"X-Anime-QA":"safari-sync","Content-Type":"application/json"};
    const watch = ms => new Promise(resolve => setTimeout(resolve,ms));
    const requireState = (value,reason) => { if (!value) throw Error(reason); };
    const send = body => original("/__qa/result",{method:"POST",headers,body:JSON.stringify(body)});
    const fail = error => send({error:String(error).slice(0,180)}).catch(()=>{});
    const waitFor = async (description,ready) => {
        const start = Date.now();
        while (!ready()) {
            requireState(Date.now() - start < 20000,description);
            await watch(60);
        }
    };
    const nav='nav [data-v11-page="data"]', to='[data-v11-go-to="sync"]', button='[data-sync="sync"]';
    const status=()=>document.querySelector("#v11-sync-status");
    const target=selector=>document.querySelector(selector);
    const steps = [nav,to,nav,to,button];
    const keys = [core.STORAGE_KEY,core.HISTORY_KEY,core.WORKS_KEY,core.MANGA_HISTORY_KEY];
    const load = () => keys.map(k=>localStorage.getItem(k));
    const restore = async () => {
        const names=(await vault.keys()).filter(k=>k.startsWith("point:")).sort();
        return Promise.all(names.map(async k=>[k,await vault.get(k)]));
    };
    let seed;
    window.animeStorageReady = window.animeStorageReady.then(async() => {
        requireState(load().every(v=>v==null || v==="[]") && !(await restore()).length &&
            !await vault.get("sync:local-library-v1"),"Not fresh");
        seed=await original("/__qa/seed",{headers}).then(r=>r.json());
        requireState(seed.points.length===3 && seed.points.every(([k,r])=>k.startsWith("point:") && r?.id && r.data),
            "Missing restore point data");
        const writes=keys.map((key,i)=>({key,value:seed.data[i]})).filter(w=>w.value!=null);
        await window.withAnimeDurableStorageWrite(commit=>commit(writes,[]));
        for(const [k,r] of seed.points) await vault.put(k,r);
    });
    window.animeStorageReady.catch(fail);
    const marker = text => {
        const node=document.createElement("p");
        node.textContent=text;
        document.querySelector("#v11-sync-controls").append(node);
    };
    document.addEventListener("DOMContentLoaded",async()=>{
        try {
            await window.animeStorageReady;
            await window.animeUiReady;
            await window.CrossMediaTracker?.initialReferencesReady;
            const info=await window.AnimeLiveCategoryAudit.version();
            requireState(info.verified && info.shell===seed.release && info.ui===seed.release &&
                info.revision===seed.revision && info.registration.active==="activated" &&
                info.assets.length>0 && info.assets.every(asset=>asset.status==="verified"),"Version mismatch");
            const before=load();
            const active=JSON.parse(before[0]).filter(r=>r.category!=="_deleted" && !r.deletedAt).length;
            const history=JSON.parse(before[1]).length;
            requireState(active===400 && history===4000,"Capacity mismatch");
            requireState(JSON.stringify(before)===JSON.stringify(seed.data),"Safari collection changed on replay");
            const points=JSON.stringify(await restore());
            requireState(points===JSON.stringify(seed.points),"Restore points differ on replay");
            let unconfigured=false, inFlight=false, next=0;
            const interactions=[];
            let events=[];
            const record=async e=>{
                const selector=steps[next];
                const control=e.target.closest?.([nav,to,button].join(","));
                if (!control) return;
                requireState(selector && control.matches(selector) && e.isTrusted,"Unexpected control or untrusted event");
                if (selector===to) requireState(target(nav).getAttribute("aria-current")==="page" &&
                    control.getClientRects().length>0,"Data Management is not active");
                events.push({type:e.type,trusted:e.isTrusted,hit:true});
                if(e.type!=="click")return;
                requireState(["touchstart","touchend","click"].every(t=>events.filter(q=>q.type===t).length===1),
                    "Expected one trusted tap");
                interactions.push({selector,method:"XCTest tap",activation:"trusted",events});
                events=[];
                const step=next++;
                if (step===1) {
                    await waitFor("Unconfigured sync not visible",()=>status()?.innerText.includes("尚未設定雲端同步") &&
                        target("#v11-sync-controls").getClientRects().length>0);
                    unconfigured=true;
                    marker("QA unconfigured");
                }
                if (step===2) {
                    requireState(unconfigured,"Configuration checked too late");
                    // Wait for the real unconfigured visit. Loading this probe also
                    // installs a real confirm dialog and rejects all cloud writes.
                    installProbe(true);
                    const request=window.fetch;
                    window.fetch=async(input,init)=>{
                        const result=await request(input,init);
                        if (new URL(input.url||input,location.href).pathname==="/rest/v1/anime_tracker_payloads") {
                            await waitFor("Missing disabled busy button and status",()=>{
                                const b=target(button),notice=status();
                                return b.disabled && b.innerText.includes("同步中") &&
                                    notice.innerText.includes("正在核對") &&
                                    notice.getBoundingClientRect().top>=target(".v11-nav").getBoundingClientRect().bottom-1;
                            });
                            inFlight=true;
                            await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
                        }
                        return result;
                    };
                }
                if (step===4) {
                    const b=target(button),r=b.getBoundingClientRect();
                    requireState(r.height>=44 && r.bottom<=innerHeight && b.contains(document.elementFromPoint(
                        r.left+r.width/2,r.top+r.height/2)) && !b.disabled && b.textContent==="立即同步","Sync button not reachable");
                    await waitFor("Did not cancel first sync",()=>status().innerText.includes("已取消首次同步") &&
                        !target(button).disabled && target("#v11-sync-controls").textContent.includes("QA sync tap: trusted"));
                    requireState(JSON.stringify(before)===JSON.stringify(load()) && JSON.stringify(await restore())===points,
                        "Data changed on cancel");
                    requireState(!await vault.get("sync:local-library-v1"),"Bound on cancel");
                    const {reads,unexpected,confirmations,taps,trusted}=window.simSyncProbe;
                    requireState(unconfigured && inFlight && interactions.length===5 && reads===1 && !unexpected &&
                        confirmations===1 && taps===1 && trusted===1,"Unexpected requests, prompts or taps");
                    const result=await send({interactions,release:info.shell,revision:info.revision,verifiedFiles:info.assets.length,details:{reads,unexpected,confirmations,taps,trusted,
                        account:"isolated SDK replay",unconfiguredVisible:true,inFlightVisible:true,unchanged:true,
                        active,history,restorePointsVerified:3,unbound:true,nativeCancellation:true}});
                    requireState(result.ok,"Missing result acknowledgement");
                    marker("QA native sync complete");
                }
            };
            for(const type of ["touchstart","touchend","click"])document.addEventListener(type,e=>record(e).catch(fail),
                {capture:true,passive:true});
            const ready=document.createElement("span");
            ready.textContent="QA Safari ready";
            document.querySelector("#integration-preview-banner").append(document.createElement("br"),ready);
        } catch (error) { await fail(error); }
    },{once:true});
}
module.exports={nativeSyncFlow};
