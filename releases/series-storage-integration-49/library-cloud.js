/* Book records only. The main collection, social features and public caches
 * never travel through this client. Each browser opts in under a verified account. */
(function (root, factory) {
    "use strict";
    if (typeof module === "object" && module.exports) module.exports = factory(require("./library-sync.js"));
    else root.LibraryCloud = factory(root.LibrarySync);
})(globalThis, function (S) {
    "use strict";
    const TABLE = "anime_tracker_library";
    const RPC = "anime_tracker_library_compare_and_save";
    const sections = ["copies","bookmarks","ranges"];
    const isRevision = n => Number.isSafeInteger(n) && n >= 0;
    const owns = (binding,owner) => binding?.origin === owner.origin && binding?.userId === owner.userId;
    const invalid = () => { throw Error("書房版本或內容無法核對，已停止同步。請保留兩邊的備份。"); };
    const mismatch = () => { throw Error("這台裝置已綁定其他帳號或專案，請用原帳號同步書房。"); };
    const validate = value => {
        try { return S.validate(value); } catch { return invalid(); }
    };
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b); // validated and sorted records
    const summary = payload => "藏書 " + payload.copies.length + " 筆、書籤 " + payload.bookmarks.length + " 筆、缺冊目標 " + payload.ranges.length + " 筆";
    function inspect(snapshot) {
        const {checkpoint:cp,books} = snapshot;
        if (cp === undefined) return {enabled:false,dirty:false,owner:null};
        if (cp?.version !== 1 || typeof cp.owner?.origin !== "string" || !cp.owner.origin ||
            typeof cp.owner.userId !== "string" || !cp.owner.userId || typeof cp.enabled !== "boolean" ||
            !isRevision(cp.revision) || (cp.checkedAt !== null && !Number.isFinite(Date.parse(cp.checkedAt)))) invalid();
        const base = validate(cp.base);
        if (!cp.revision && !same(base,S.empty())) invalid();
        if (cp.pending !== null) {
            const p = cp.pending;
            if (!p || !isRevision(p.expected) || p.expected < cp.revision || !p.mutation ||
                typeof p.mutation !== "string") invalid();
            validate(p.local);
            validate(p.payload);
        }
        return {owner:cp.owner,enabled:cp.enabled,checkedAt:cp.checkedAt,
            dirty:!!cp.pending || !same(base,S.project(books,base))};
    }

    function serviceError(error) {
        if (["42P01","PGRST202","PGRST205","42883"].includes(error?.code)) {
            throw Error("雲端尚未開通書房同步。可繼續在本機使用，請先下載書房備份。");
        }
        throw Error("未能核對書房雲端資料，請檢查連線或重新登入後重試。");
    }

    async function readRemote(client,owner,cp) {
        const {data:row,error} = await client.from(TABLE).select("user_id,revision,payload,last_mutation_id")
            .eq("user_id",owner.userId).abortSignal(AbortSignal.timeout(15000)).maybeSingle();
        if (error) serviceError(error);
        if (row !== null && (row?.user_id !== owner.userId || !isRevision(row.revision) || !row.revision)) invalid();
        const revision = row?.revision ?? 0;
        const payload = row ? validate(row.payload) : S.empty();
        if (cp && (revision < cp.revision || revision < (cp.pending?.expected ?? 0) ||
            (revision === cp.revision && !S.equal(payload,cp.base)))) invalid();
        return {revision,payload,mutation:row?.last_mutation_id};
    }
    async function send(client,owner,pending) {
        const {data,error} = await client.rpc(RPC,{expected_user_id:owner.userId,
            expected_revision:pending.expected,mutation_id:pending.mutation,incoming_payload:pending.payload})
            .abortSignal(AbortSignal.timeout(15000));
        if (error) serviceError(error);
        if (data?.status === "conflict") return false;
        if (data?.status !== "saved" || data.revision !== pending.expected + 1) invalid();
        return true;
    }

    async function pause(db,guard) {
        const snapshot = await db.cloudSnapshot();
        if (!inspect(snapshot).enabled) return;
        await db.saveCloud(snapshot,{...snapshot.checkpoint,enabled:false},null,guard);
    }

    async function synchronize({db,client,owner,binding,automatic,guard,verify,consent,choose}) {
        if (!owner?.userId || !owner.origin || (binding !== undefined && !owns(binding,owner))) mismatch();
        let approved = false;
        for (let retry = 0; retry < 3; retry++) {
            guard();
            const snapshot = await db.cloudSnapshot();
            const state = inspect(snapshot);
            if (state.owner && !owns(state.owner,owner)) mismatch();
            if (!state.enabled && automatic) return "disabled";
            const cp = snapshot.checkpoint;
            const remote = await readRemote(client,owner,cp);
            const prior = cp?.pending;
            let base = cp?.base ?? S.empty();
            // A failed response is not proof the server rejected our write. Do not
            // mistake a downloaded row that has not reached IDB for a local deletion.
            const local = S.project(snapshot.books,prior?.local ?? base);
            const acknowledged = prior && remote.mutation === prior.mutation;
            if (acknowledged) {
                if (remote.revision !== prior.expected + 1 || !S.equal(remote.payload,prior.payload)) invalid();
                base = prior.local;
            }
            if (!state.enabled && !approved) {
                await verify();
                approved = await consent(summary(local),summary(remote.payload));
                if (!approved) return "cancelled";
            }
            // A previously resolved conflict must not be presented a second time
            // just because the reply was lost before the local commit.
            let {payload,conflicts} = acknowledged && S.equal(prior.local,local)
                ? {payload:remote.payload,conflicts:[]} : S.merge(base,local,remote.payload);
            if (conflicts.length) {
                if (automatic) return "conflict";
                await verify();
                const choices = await choose(conflicts,local,remote.payload);
                if (!choices) return "cancelled";
                payload = S.merge(base,local,remote.payload,choices).payload;
                if (!payload) return "cancelled";
            }
            const upload = !same(payload,remote.payload);
            const apply = sections.some(section=>!same(local[section],payload[section]));
            await verify();
            guard(apply);
            if (upload) {
                S.checkUploadText(payload);
                const pending = prior && prior.expected === remote.revision && S.equal(prior.local,local) &&
                    S.equal(prior.payload,payload) ? prior :
                    {expected:remote.revision,local,payload,mutation:crypto.randomUUID()};
                const staged = {version:1,owner,enabled:true,revision:cp?.revision ?? 0,base:cp?.base ?? S.empty(),
                    checkedAt:cp?.checkedAt ?? null,pending};
                snapshot.revision = await db.saveCloud(snapshot,staged,null,guard);
                snapshot.checkpoint = staged;
                await verify();
                guard();
                if (!await send(client,owner,pending)) continue;
                await verify();
            }
            const accepted = {version:1,owner,enabled:true,revision:remote.revision + Number(upload),
                base:payload,checkedAt:new Date().toISOString(),pending:null};
            await db.saveCloud(snapshot,accepted,apply ? payload : null,()=>guard(apply));
            return upload ? (apply ? "merged" : "uploaded") : apply ? "downloaded" : "current";
        }
        return "retry";
    }
    function describe(value,field) {
        if (value === null) return field === "deleted" ? "刪除" : "未填";
        if (typeof value === "object") {
            const fields = {title:"書名",region:"地區",edition:"版別",volume:"冊數",format:"格式",isbn:"ISBN",
                cents:"實付",purchasedOn:"購買日",position:"類型",location:"位置",through:"追蹤至",note:"筆記",platform:"平台",url:"連結"};
            return Object.entries(fields).filter(([key])=>Object.hasOwn(value,key) && value[key] !== "" && value[key] !== null)
                .map(([key,label])=>label + " " + describe(value[key],key)).join(" · ");
        }
        if (field === "cents") return "NT$ " + (value/100).toFixed(2);
        if (field === "format") return value === "ebook" ? "電子書" : "實體書";
        if (field === "position") return value === "page" ? "頁碼" : "章節";
        return String(value) || "未填";
    }

    // Resolve on demand in an accessible dialog, never during background checks.
    async function choose(conflicts,local,remote) {
        const dialog = document.getElementById("book-sync-conflict");
        const choices = {};
        try {
            for (const [index,item] of conflicts.entries()) {
                const field = JSON.parse(item.id)[2];
                const row = local[item.section].find(r=>r.id === item.recordId) ||
                    remote[item.section].find(r=>r.id === item.recordId);
                dialog.querySelector("h2").textContent = "選擇要保留的內容 " + (index + 1) + " / " + conflicts.length;
                dialog.querySelector("p").textContent = (row?.title || "未命名") + (row?.volume ? " 第 " + row.volume + " 冊" : "") + " · " + item.label;
                for (const side of ["local","remote"]) {
                    dialog.querySelector('button[value="'+side+'"] span').textContent = describe(item[side],field);
                }
                dialog.returnValue = "";
                const closed = new Promise(resolve=>dialog.addEventListener("close",resolve,{once:true}));
                dialog.showModal();
                await closed;
                if (!["local","remote"].includes(dialog.returnValue)) return null;
                choices[item.id] = dialog.returnValue;
            }
            return choices;
        } finally {
            for (const field of dialog.querySelectorAll("p,span")) field.textContent = "";
        }
    }
    return {inspect,owns,pause,synchronize,choose};
});
