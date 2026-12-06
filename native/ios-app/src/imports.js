const isRecord = value => value != null && typeof value === "object" && !Array.isArray(value);
const localId = id => Number.isSafeInteger(id) || typeof id === "string" ? String(id).trim() : "";
const durableTime = value => {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/u.test(value)) return NaN;
    return Date.parse(value);
};

export function legacyRestorePoints(V, value, encodePoint) {
    if (!Array.isArray(value) || !value.some(item => isRecord(item)
        && (Object.hasOwn(item, "animeCount") && Object.hasOwn(item, "reason")
            || Object.hasOwn(item, "data") && (Object.hasOwn(item, "reason") || Object.hasOwn(item, "animeCount"))))) {
        return null;
    }
    const seen = new Set();
    return value.map((point, index) => {
        const archiveId = localId(point?.id);
        const reason = typeof point?.reason === "string" ? point.reason.trim() : "";
        const createdAt = durableTime(point?.createdAt);
        if (!isRecord(point) || !archiveId || seen.has(archiveId) || !reason || !Number.isFinite(createdAt)
            || !Number.isSafeInteger(point.animeCount) || point.animeCount < 0 || !Object.hasOwn(point, "data")) {
            throw Error("第 " + (index + 1) + " 份還原點的資料不完整或重複。");
        }
        const checked = V.validateBackup(point.data);
        if (!checked.valid || checked.preview.animeCount !== point.animeCount) {
            throw Error("第 " + (index + 1) + " 份還原點的收藏資料無法驗證。");
        }
        const normalized = checked.normalized;
        const rows = normalized[V.STORAGE_KEY];
        const ids = new Set(rows.map(item => localId(item.id)).filter(Boolean));
        const date = new Date(createdAt).toISOString();
        const anime = rows.map((item, position) => {
            if (localId(item.id)) return item;
            const prefix = "restored:" + archiveId + ":" + position;
            let id = prefix;
            for (let suffix = 1; ids.has(id); suffix++) id = prefix + ":" + suffix;
            ids.add(id);
            return { ...item, id };
        });
        seen.add(archiveId);
        return {
            archiveId, createdAt: date, reason,
            data: encodePoint({ ...normalized, [V.STORAGE_KEY]: anime }, normalized.exportedAt || date)
        };
    });
}
