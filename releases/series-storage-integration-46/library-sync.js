(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./library-books.js"));
    else root.LibrarySync = factory(root.LibraryBooks);
})(globalThis, function (books) {
    "use strict";

    const SCHEMA = "anime-tracker-books/1";
    const MAX_BYTES = 8 * 1024 * 1024;
    const sections = ["copies","bookmarks","ranges"];
    const sectionLabels = {copies:"藏書",bookmarks:"閱讀書籤",ranges:"缺冊目標"};
    const fieldLabels = {
        key:"書架作品", title:"書名", region:"版本地區", edition:"版別", volume:"冊數",
        format:"收藏格式", isbn:"ISBN", cents:"實付金額", purchasedOn:"購書日期",
        platform:"電子平台", url:"連結", position:"書籤類型", location:"位置", note:"書籤筆記",
        through:"追蹤至第幾冊", purchase:"購書日期與金額", bookmarkLocation:"書籤類型與位置",
        deleted:"保留紀錄或刪除"
    };
    const coupledFields = {copies:{id:"purchase",keys:["cents","purchasedOn"]},
        bookmarks:{id:"bookmarkLocation",keys:["position","location"]}};
    const tombstone = Symbol("deleted");
    const badPayload = () => { throw Error("藏書同步資料格式不完整或有重複識別碼。"); };

    function record(value) {
        if (!value || typeof value !== "object") return false;
        const prototype = Object.getPrototypeOf(value);
        return prototype === Object.prototype || prototype === null;
    }

    const exactKeys = (value,keys) => record(value) && Object.keys(value).length === keys.length
        && keys.every(key => Object.hasOwn(value,key));
    const sameRow = (actual,expected) => exactKeys(actual,Object.keys(expected))
        && Object.keys(expected).every(key => actual[key] === expected[key]);
    const sortRows = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const validId = value => typeof value === "string" && value.length <= 160 && value.trim() === value && value.length > 0;

    function checkSize(value) {
        if (new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_BYTES) {
            throw Error("藏書同步資料不可超過 8 MiB。");
        }
    }

    function empty() {
        return {schema:SCHEMA,copies:[],bookmarks:[],ranges:[],deleted:{copies:[],bookmarks:[],ranges:[]}};
    }

    function normalizeSections(input) {
        if (!record(input) || sections.some(section => !Array.isArray(input[section]))) badPayload();
        const lists = Object.fromEntries(sections.map(section => [section,Array.from(input[section])]));
        return books.normalize({version:input.version,...lists});
    }

    function validate(input) {
        if (!exactKeys(input,["schema",...sections,"deleted"]) || input.schema !== SCHEMA ||
            !exactKeys(input.deleted,sections)) badPayload();
        checkSize(input);
        const normalized = normalizeSections(input);
        const result = empty();
        for (const section of sections) {
            const list = normalized[section];
            if (list.some((row,index) => !sameRow(input[section][index],row))) badPayload();
            if (!Array.isArray(input.deleted[section])) badPayload();
            const deleted = Array.from(input.deleted[section]);
            const deletedIds = new Set(deleted);
            if (deleted.some(id => !validId(id)) || deletedIds.size !== deleted.length ||
                list.some(row => deletedIds.has(row.id))) badPayload();
            result[section] = list.sort(sortRows);
            result.deleted[section] = deleted.sort();
        }
        return result;
    }

    function project(state,baseline = null) {
        const current = normalizeSections(state);
        const before = baseline == null ? empty() : validate(baseline);
        const result = empty();
        for (const section of sections) {
            const active = new Set(current[section].map(row => row.id));
            const absent = before[section].map(row => row.id).filter(id => !active.has(id));
            result[section] = current[section].sort(sortRows);
            // If the user restored an old ID locally, retain that active row in the projection.
            // The separate baseline lets merge require an explicit decision before restoring it.
            result.deleted[section] = [...new Set([...before.deleted[section],...absent])]
                .filter(id => !active.has(id)).sort();
        }
        checkSize(result);
        return result;
    }

    // JSON backups are lossless, but PostgreSQL jsonb cannot represent NUL or
    // an unpaired UTF-16 surrogate. Keep the original editable and exportable.
    function checkUploadText(payload) {
        const unsupported = /[\u0000\uD800-\uDFFF]/u;
        for (const section of sections) {
            for (const row of payload[section]) {
                for (const [key,value] of Object.entries(row)) {
                    if (typeof value !== "string" || !unsupported.test(value)) continue;
                    const label = fieldLabels[key] ?? "識別碼";
                    const name = unsupported.test(row.title) ? sectionLabels[section] : "「" + Array.from(row.title).slice(0,24).join("") + "」";
                    throw Error("藏書同步資料不可含空字元或不完整的文字。請檢查" + name + "的" + label + "，本機原文已保留。");
                }
            }
            if (payload.deleted[section].some(id => unsupported.test(id))) {
                throw Error("藏書同步資料不可含無效的刪除識別碼。請先備份書房，本機紀錄已保留。");
            }
        }
    }

    function equal(a,b) {
        const left = validate(a), right = validate(b);
        return JSON.stringify(left) === JSON.stringify(right);
    }

    function sectionRows(payload,section) {
        return new Map([...payload[section].map(row => [row.id,row]),...payload.deleted[section].map(id => [id,tombstone])]);
    }

    const liveRow = row => row === tombstone || row === undefined ? null : row;

    function mergeRemoval(base,local,remote,choose) {
        const left = liveRow(local), right = liveRow(remote);
        const before = liveRow(base);
        const changed = row => row && (!before || !sameRow(row,before));
        if (!changed(left) && !changed(right)) return tombstone;
        return choose("deleted",left,right) || tombstone;
    }

    function fieldOptions(field,base,local,remote) {
        const left = local[field], right = remote[field];
        if (left === right || (base && right === base[field])) return [left];
        if (base && left === base[field]) return [right];
        return [left,right];
    }

    function mustChoosePair(section,keys,options,row) {
        const [first,second] = keys;
        for (const a of options[first]) for (const b of options[second]) {
            try { books.normalize({[section]:[{...row,[first]:a,[second]:b}]}); }
            catch { return true; }
        }
        return false;
    }

    function mergeLive(section,base,local,remote,choose) {
        if (!local || !remote) return local || remote || base;
        if (sameRow(local,remote)) return local;
        const fields = Object.keys(local);
        const options = Object.fromEntries(fields.map(field => [field,fieldOptions(field,base,local,remote)]));
        const pair = coupledFields[section];
        const row = {};
        if (pair && mustChoosePair(section,pair.keys,options,local)) {
            const take = side => Object.fromEntries(pair.keys.map(field => [field,side[field]]));
            Object.assign(row,choose(pair.id,take(local),take(remote)));
        }
        for (const field of fields) if (!Object.hasOwn(row,field)) {
            const candidates = options[field];
            row[field] = candidates.length === 1 ? candidates[0] : choose(field,...candidates);
        }
        return row;
    }

    function merge(baseline,local,remote,choices = {}) {
        if (!record(choices)) throw Error("請使用有效的藏書同步選擇。");
        const before = baseline == null ? empty() : validate(baseline);
        const left = validate(local), right = validate(remote);
        const payload = empty(), conflicts = [];
        for (const section of sections) {
            const [oldRows,localRows,remoteRows] = [before,left,right].map(value => sectionRows(value,section));
            const ids = [...new Set([...oldRows.keys(),...localRows.keys(),...remoteRows.keys()])].sort();
            for (const recordId of ids) {
                const choose = (field,localValue,remoteValue) => {
                    const id = JSON.stringify([section,recordId,field]);
                    const choice = Object.hasOwn(choices,id) ? choices[id] : undefined;
                    if (choice === "local") return localValue;
                    if (choice === "remote") return remoteValue;
                    const label = field === "deleted" && localValue && remoteValue ? "還原已刪除的紀錄" : fieldLabels[field];
                    conflicts.push({id,section,recordId,label:sectionLabels[section] + " · " + label,
                        local:localValue,remote:remoteValue});
                    return localValue;
                };
                const baseRow = oldRows.get(recordId), localRow = localRows.get(recordId), remoteRow = remoteRows.get(recordId);
                // Absence by itself is not deletion. A tombstone survives stale or omitted rows.
                const row = [baseRow,localRow,remoteRow].includes(tombstone)
                    ? mergeRemoval(baseRow,localRow,remoteRow,choose)
                    : mergeLive(section,baseRow,localRow,remoteRow,choose);
                if (row === tombstone) payload.deleted[section].push(recordId);
                else payload[section].push(row);
            }
        }
        return {payload:conflicts.length ? null : validate(payload),conflicts};
    }

    return {empty,validate,project,checkUploadText,merge,equal};
});
