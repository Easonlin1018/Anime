/* Local records and an independent sync checkpoint share one IDB transaction.
 * A previous shell can still edit the original record without dropping its binding. */
(function (root, factory) {
    "use strict";
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.LibraryStore = factory();
})(globalThis, function () {
    "use strict";
    const KEY = "library-studio-v1";
    const CLOUD = "sync:library-studio-v1";
    const syncKeys = [KEY,CLOUD];
    const CACHE = "library-public-v1";
    const SCHEMA = "anime-tracker-library/1";
    const sections = ["hub","books","explore","reader"];
    const copy = x => JSON.parse(JSON.stringify(x));
    const isRecord = x => Boolean(x && typeof x === "object" && !Array.isArray(x));
    const same = (x,y) => JSON.stringify(x) === JSON.stringify(y);
    const error = () => { throw Error("書房備份不是完整的支援版本。已保留原本的資料。"); };
    const conflict = () => { throw Error("書房已在其他操作中更新。請先保留輸入，再重開書房核對。"); };
    const checkSize = x => {
        if (new Blob([JSON.stringify(x)]).size > 8 * 1024 * 1024) throw Error("書房資料超過 8 MB，請精簡後再儲存。");
    };

    function withCheckpoint(stored,checkpoint) {
        // Early previews kept the checkpoint inline. Migrate on the next sync
        // transaction. Two different sources or a missing shelf must fail closed.
        if (checkpoint === undefined) return stored;
        if (!stored || Object.hasOwn(stored,"cloud")) conflict();
        return {...stored,cloud:checkpoint};
    }
    async function cloudOwner(vault) {
        const stored = withCheckpoint(...await vault.getMany(syncKeys));
        if (!stored || !Object.hasOwn(stored,"cloud")) return undefined;
        if (!stored.cloud?.owner?.origin || !stored.cloud.owner.userId) conflict();
        return stored.cloud.owner;
    }

    function sameBackupJSON(actual, expected) {
        if (actual === expected) return true;
        if (Array.isArray(actual) || Array.isArray(expected)) {
            return Array.isArray(actual) && Array.isArray(expected) && actual.length === expected.length
                && actual.every((value,index) => sameBackupJSON(value,expected[index]));
        }
        if (!isRecord(actual) || !isRecord(expected)) return false;
        const keys = Object.keys(actual);
        return keys.length === Object.keys(expected).length
            && keys.every(key => Object.hasOwn(expected,key) && sameBackupJSON(actual[key],expected[key]));
    }

    function create(vault,modules,{writable = () => true,onChange = () => {},onReplacement = () => {}} = {}) {
        let current = null, opening, queue = Promise.resolve();
        // Initial empty sections are constructed locally. Never supply missing keys for backups or stored rows.
        const fields = Object.fromEntries(sections.map(name=>[name,Object.keys(modules[name].normalize({}))]));
        const normalize = data => {
            if (!isRecord(data) || Object.keys(data).length !== sections.length) error();
            const clean = {};
            for (const name of sections) {
                if (!Object.hasOwn(data,name) || !isRecord(data[name])) error();
                const expected = fields[name];
                if (Object.keys(data[name]).length !== expected.length ||
                    expected.some(key=>!Object.hasOwn(data[name],key) || data[name][key] === undefined)) error();
                clean[name] = modules[name].normalize(data[name]);
            }
            checkSize(clean);
            return clean;
        };

        const withoutPublicCatalog = data => modules.books.withoutCatalog
            ? {...data,books:modules.books.withoutCatalog(data.books)} : data;

        function validateBackupData(data) {
            // Normalizers may supply defaults for old local data. An exported file must
            // still represent every field it would write after canonical JSON serialization.
            const canonical = copy(normalize(data));
            if (!sameBackupJSON(data,canonical)) error();
            return withoutPublicCatalog(canonical);
        }

        const empty = () => ({revision:0,replacedAt:0,data:Object.fromEntries(sections.map(k => [k,modules[k].normalize({})]))});
        function read(record) {
            if (record === undefined) return empty();
            if (record?.schema !== SCHEMA || !Number.isSafeInteger(record.revision) || record.revision < 1) error();
            // This marker belongs to the local vault only. Identical data can still be a full restore.
            const replacedAt = record.replacedAt === undefined ? 0 : record.replacedAt;
            if (!Number.isSafeInteger(replacedAt) || replacedAt < 0 || replacedAt > record.revision) error();
            const state = {schema:SCHEMA,revision:record.revision,replacedAt,data:normalize(record.data)};
            // Opaque to local reading and backups. Validate this checkpoint only when syncing.
            if (Object.hasOwn(record,"cloud")) state.cloud = record.cloud;
            if (record.previous !== undefined) {
                const {data,savedAt} = record.previous ?? {};
                if (typeof savedAt !== "string" || !Number.isFinite(Date.parse(savedAt))) error();
                state.previous = {savedAt,data:normalize(data)};
            }
            return state;
        }
        function adopt(next) {
            const previous = current;
            current = next;
            if (previous && next.replacedAt > (previous.replacedAt || 0)) onReplacement(next.replacedAt);
        }
        async function load() {
            if (!opening) opening = (async () => {
                const stored = await vault.get(KEY);
                // An orphaned checkpoint is evidence that this is not a new shelf.
                // Do not let a missing local record become a mass deletion.
                const next = read(stored === undefined ? withCheckpoint(...await vault.getMany(syncKeys)) : stored);
                if (!current || current.revision < next.revision) adopt(next);
                if (next.revision === current.revision && !same(next.data,current.data)) conflict();
                if (next.revision < current.revision) conflict();
            })().finally(()=> { opening = null; });
            await opening;
            return current.revision;
        }
        function state(section) {
            if (!current || !sections.includes(section)) error();
            return copy(current.data[section]);
        }
        function commit(job,source) {
            const action = async () => {
                if (!writable()) throw Error("本機資料仍待修復，書房暫停寫入。");
                const build = stored => {
                    if (!writable()) throw Error("資料保護中，暫停寫入。");
                    const live = read(stored);
                    if (!current || live.revision !== current.revision || live.replacedAt !== current.replacedAt || !same(live.data,current.data)) conflict();
                    const next = job(live);
                    // Only changes to user data invalidate backup previews and editors.
                    const metadataOnly = source === "cloud" && live.revision && same(next.data,live.data);
                    const revision = metadataOnly ? live.revision : live.revision + 1;
                    if (!Number.isSafeInteger(revision)) error();
                    return {...live,...next,schema:SCHEMA,revision};
                };
                let result;
                if (source === "cloud") {
                    [result] = await vault.updateMany(syncKeys,(stored,checkpoint) => {
                        const {cloud,...local} = build(withCheckpoint(stored,checkpoint));
                        // Checking for updates should not rewrite the entire library.
                        const unchanged = stored?.revision === local.revision && !Object.hasOwn(stored,"cloud");
                        return [unchanged ? stored : local,cloud];
                    });
                } else result = await vault.update(KEY,build);
                const changed = !same(current.data.books,result.data.books);
                adopt(result);
                try { onChange(current.revision,{source,changed}); } catch { /* The write is already committed. */ }
                return current.revision;
            };
            const done = queue.then(action);
            queue = done.catch(()=>{});
            return done;
        }
        async function save(section,value,signal,validateBinding) {
            const replacedAt = current?.replacedAt || 0;
            const prior = state(section);
            if (!isRecord(value) || Object.keys(value).length !== fields[section].length ||
                fields[section].some(key=>!Object.hasOwn(value,key) || value[key] === undefined)) error();
            const next = modules[section].normalize(copy(value));
            return commit(live => {
                signal?.throwIfAborted();
                if (replacedAt !== (live.replacedAt || 0) || !same(prior,live.data[section])) conflict();
                validateBinding?.();
                const data = {...live.data,[section]:next};
                checkSize(data);
                return {...live,data};
            });
        }
        function preview(raw) {
            let input;
            try { input = typeof raw === "string" ? JSON.parse(raw.replace(/^\uFEFF/u,"")) : copy(raw); }
            catch { error(); }
            if (!isRecord(input) || Object.keys(input).length !== 3 || input.schema !== SCHEMA || typeof input.exportedAt !== "string" ||
                !Number.isFinite(Date.parse(input.exportedAt))) error();
            return {revision:current?.revision,exportedAt:input.exportedAt,data:validateBackupData(input.data)};
        }
        function backup() {
            if (!current) error();
            return {schema:SCHEMA,exportedAt:new Date().toISOString(),data:withoutPublicCatalog(copy(current.data))};
        }
        function restore(proposed) {
            const revision = proposed?.revision;
            let input;
            try { input = copy(proposed?.data); }
            catch { error(); }
            const data = validateBackupData(input);
            return commit(live => {
                if (revision !== live.revision) conflict();
                return {data,replacedAt:live.revision+1,previous:{savedAt:new Date().toISOString(),data:live.data}};
            });
        }
        function undo() {
            const revision = current?.revision;
            return commit(live => {
                if (!live.previous || revision !== live.revision) conflict();
                return {data:live.previous.data,replacedAt:live.revision+1,previous:{savedAt:new Date().toISOString(),data:live.data}};
            });
        }
        async function cloudSnapshot() {
            await queue;
            const live = read(withCheckpoint(...await vault.getMany(syncKeys)));
            if (!current || live.revision !== current.revision || !same(live.data,current.data)) conflict();
            return {revision:live.revision,books:copy(live.data.books),checkpoint:live.cloud};
        }
        // Compare both versions in one IDB transaction. A cloud response cannot
        // overwrite an edit, restore, pause or different account made during a request.
        function saveCloud(snapshot,checkpoint,rows,guard) {
            return commit(live=>{
                if (live.revision !== snapshot.revision || !same(live.cloud,snapshot.checkpoint)) conflict();
                guard();
                let data = live.data;
                if (rows) {
                    const books = {...live.data.books};
                    for (const section of ["copies","bookmarks","ranges"]) {
                        const remaining = new Map(rows[section].map(row=>[row.id,row]));
                        const next = [];
                        for (const row of books[section]) {
                            if (!remaining.has(row.id)) continue;
                            next.push(remaining.get(row.id));
                            remaining.delete(row.id);
                        }
                        books[section] = next.concat([...remaining.values()]);
                    }
                    data = {...data,books:modules.books.normalize(books)};
                    checkSize(data);
                }
                return {data,cloud:copy(checkpoint)};
            },"cloud");
        }
        return {load,save,state,preview,backup,restore,undo,cloudSnapshot,saveCloud,
            get revision(){return current?.revision;},get previous(){return current?.previous?.savedAt;}};
    }
    return {create,KEY,CLOUD,CACHE,SCHEMA,cloudOwner};
});
