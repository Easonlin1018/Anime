const isRecord = value => value != null && typeof value === "object" && !Array.isArray(value);
const localId = id => Number.isSafeInteger(id) || typeof id === "string" ? String(id).trim() : "";
const isAnime = entry => String(entry?.mediaType || "anime").toLowerCase() === "anime";
const isDeleted = item => Boolean(item.deletedAt || item.category === "_deleted");
const durableTime = value => {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/u.test(value)) return NaN;
    return Date.parse(value);
};

export function guardMerge(V, normalized, current) {
    const keys = (item, verifiedOnly = false) => {
        const id = localId(item.id);
        const providers = verifiedOnly ? [V.getConfirmedAnimeAniListId(item)].filter(Boolean) : V.getAnimeAniListClaims(item);
        return [...(id ? ["local:" + id] : []), ...providers.map(provider => "anilist:" + provider)];
    };
    const tombstones = new Map();
    for (const item of current.animeList.filter(isDeleted)) {
        const dates = [durableTime(item.deletedAt), durableTime(item.updatedAt)].filter(Number.isFinite);
        const cutoff = dates.length ? Math.max(...dates) : Infinity;
        for (const key of keys(item, true)) tombstones.set(key, Math.max(tombstones.get(key) ?? 0, cutoff));
    }
    if (!tombstones.size) return { backup: normalized, retained: 0 };
    const matches = item => keys(item).filter(key => tombstones.has(key));
    const accepts = item => matches(item).every(key => durableTime(item.updatedAt) > tombstones.get(key));
    const anime = normalized[V.STORAGE_KEY].filter(accepts);
    const restoredKeys = new Set(anime.filter(item => !isDeleted(item)).flatMap(item => matches(item)));
    // A media entry in a work cannot reactivate a tombstone on its own.
    const filterMedia = entries => entries.filter(item => !isAnime(item)
        || (accepts(item) && matches(item).every(key => restoredKeys.has(key))));
    const works = normalized.works.flatMap(work => {
        const source = work.mediaEntries || [];
        const mediaEntries = filterMedia(source);
        return source.length && !mediaEntries.length ? [] : [{ ...work, mediaEntries }];
    });
    return {
        retained: normalized[V.STORAGE_KEY].length - anime.length,
        backup: { ...normalized, [V.STORAGE_KEY]: anime, works, mediaEntries: filterMedia(normalized.mediaEntries || []) }
    };
}

export function pruneGeneratedLegacyWorks(V, imported, current) {
    // The shared importer creates standalone works for anime-only backups.
    // Keep the existing work ownership and drop just new synthetic duplicates.
    const existingWorkIds = new Set(current.works.map(work => String(work.workId)));
    const represented = new Set(imported.works.filter(work => existingWorkIds.has(String(work.workId)))
        .flatMap(work => work.mediaEntries.filter(isAnime).map(entry => localId(entry.id))).filter(Boolean));
    const works = imported.works.filter(work => {
        if (existingWorkIds.has(String(work.workId)) || work.mediaEntries.length !== 1) return true;
        const [entry] = work.mediaEntries;
        return !isAnime(entry) || !represented.has(localId(entry.id));
    });
    return works.length === imported.works.length ? works : V.migrateWorks(imported.animeList, works);
}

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
