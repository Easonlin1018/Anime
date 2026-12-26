"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require("../releases/series-storage-integration-46/v11-core.js");

const seedTime = "2026-12-01T00:00:00.000Z";
const firstEdit = "2026-12-01T00:01:00.000Z";
const secondEdit = "2026-12-01T00:02:00.000Z";
const thirdEdit = "2026-12-01T00:03:00.000Z";
const seed = V.migrateAnime({
    id:"anime-a", title:"Synthetic tracking", category:"watching", currentEpisode:7, totalEpisodes:12,
    notes:"Original", rating:7, updatedAt:seedTime
}, seedTime);
const snapshot = (anime, history = []) => ({
    animeList:[anime],
    works:[{ workId:"anime-work", mediaEntries:[{ ...anime, mediaType:"anime", relatedMedia:"preserve" }] }],
    watchHistory:history, mangaReadHistory:[]
});
const notes = (text, at = secondEdit) => ({ ...seed, notes:text, note:text, updatedAt:at });
const readingEvent = (id, episode, at = secondEdit) => ({ id, animeId:seed.id, at, episode });
const merge = V.mergeCloudPayloadThreeWay;

test("two devices rebase disjoint edits without undoing a genuine manual down-correction", () => {
    const baseline = snapshot(seed);
    const firstDeviceEdit = V.correctAnimeDetailProgress(seed,{ currentEpisode:5 },firstEdit);
    assert.equal(firstDeviceEdit.historyRecord,null);
    const firstDevice = snapshot(firstDeviceEdit.anime);
    const secondDevice = snapshot(notes("Offline note"));
    const originals = structuredClone([baseline,firstDevice,secondDevice]);

    const fakeCloud = { revision:0, payload:baseline };
    const compareAndSwap = (expectedRevision, payload) => {
        if (expectedRevision !== fakeCloud.revision) return false;
        fakeCloud.payload = payload;
        fakeCloud.revision++;
        return true;
    };
    const commonRevision = fakeCloud.revision;
    assert.equal(compareAndSwap(commonRevision,firstDevice),true);
    assert.equal(compareAndSwap(commonRevision,secondDevice),false);
    const { payload, conflicts } = merge(baseline,secondDevice,fakeCloud.payload);
    assert.deepEqual(conflicts,[]);
    const [result] = payload.animeList;
    assert.deepEqual([result.currentEpisode,result.watched,result.notes,result.updatedAt], [5,5,"Offline note",secondEdit]);
    assert.deepEqual(payload.watchHistory,[]);
    assert.equal(payload.works[0].mediaEntries[0].currentEpisode,5);
    assert.equal(payload.works[0].mediaEntries[0].notes,"Offline note");
    assert.equal(payload.works[0].mediaEntries[0].relatedMedia,"preserve");
    assert.deepEqual([baseline,firstDevice,secondDevice],originals);
    assert.deepEqual(merge(baseline,firstDevice,secondDevice).payload,payload);
    assert.equal(compareAndSwap(fakeCloud.revision,payload),true);
    assert.deepEqual(merge(fakeCloud.payload,payload,payload),{ payload, conflicts:[] });
});

test("same-field conflicts require a choice and an anime Work mirror follows the single decision", () => {
    const baseline = snapshot(seed);
    const local = snapshot({ ...notes("Device A",firstEdit), rating:9 });
    const remote = snapshot(notes("Device B"));
    const result = merge(baseline,local,remote);
    assert.equal(result.payload.animeList[0].rating,9);
    assert.deepEqual(result.conflicts, [{
        id:'["animeList","anime-a","@fields","notes"]',
        path:["animeList","anime-a","@fields","notes"], kind:"field",
        base:{ present:true, value:{ notes:"Original",note:"Original" } },
        local:{ present:true, value:{ notes:"Device A",note:"Device A" } },
        remote:{ present:true, value:{ notes:"Device B",note:"Device B" } }
    }]);
    const resolutions = { [result.conflicts[0].id]:"remote" };
    const settled = merge(baseline,local,remote,{ resolutions });
    assert.deepEqual(settled.conflicts,[]);
    assert.equal(settled.payload.animeList[0].notes,"Device B");
    assert.equal(settled.payload.works[0].mediaEntries[0].notes,"Device B");
    assert.equal(settled.payload.animeList[0].rating,9);
});

test("simultaneous different episode edits conflict without using the larger value", () => {
    const baseline = snapshot(seed);
    const local = snapshot(V.correctAnimeDetailProgress(seed,{ currentEpisode:5 },firstEdit).anime);
    const remote = snapshot(V.updateAnimeProgress([seed],seed.id,1,secondEdit).anime);
    const result = merge(baseline,local,remote);
    assert.equal(result.conflicts.length,1);
    const [conflicting] = result.conflicts;
    assert.deepEqual(conflicting.path,["animeList","anime-a","@fields","progress"]);
    assert.equal(conflicting.local.value.currentEpisode,5);
    assert.equal(conflicting.remote.value.currentEpisode,8);
    const selected = merge(baseline,local,remote,{ resolutions:{ [conflicting.id]:"local" } });
    assert.deepEqual(selected.conflicts,[]);
    assert.equal(selected.payload.animeList[0].currentEpisode,5);
    assert.equal(selected.payload.works[0].mediaEntries[0].watched,5);
});

test("later stale edits cannot resurrect a tombstone, and undo must identify the exact deletion epoch", () => {
    const tombstone = V.markAnimeDeletedById([seed],seed.id,firstEdit).anime;
    const deleted = snapshot(tombstone);
    const local = snapshot(notes("Stale device note"));
    for (const [left,right] of [[deleted,local],[local,deleted]]) {
        const { payload, conflicts } = merge(snapshot(seed),left,right);
        assert.deepEqual(conflicts,[]);
        assert.deepEqual([payload.animeList[0].category,payload.animeList[0].deletedAt], ["_deleted",firstEdit]);
        assert.equal(payload.animeList[0].notes,"Stale device note");
        assert.equal(payload.works[0].mediaEntries[0].deletedAt,firstEdit);
    }
    assert.equal(merge(deleted,{ animeList:[], works:[] },local).payload.animeList[0].deletedAt,firstEdit);
    const undo = snapshot({ ...seed, animeRestoredFromDeletedAt:firstEdit, animeRestoredAt:secondEdit, updatedAt:secondEdit });
    const invalid = snapshot({ ...undo.animeList[0], animeRestoredFromDeletedAt:seedTime });
    assert.equal(merge(deleted,invalid,deleted).payload.animeList[0].deletedAt,firstEdit);
    assert.equal(merge(deleted,undo,deleted).payload.animeList[0].deletedAt,null);
    const deletedAgain = snapshot(V.markAnimeDeletedById(undo.animeList,seed.id,thirdEdit).anime);
    assert.equal(merge(undo,deletedAgain,undo).payload.animeList[0].deletedAt,thirdEdit);
});

test("manga move carries independent metadata edits by stored media ID and later deletions follow identity", () => {
    const entry = { id:"manga-a", mediaType:"manga", currentChapter:3, updatedAt:seedTime };
    const works = (left,right) => [
        { workId:"old", mediaEntries:left },
        { workId:"new", mediaEntries:right }
    ];
    const baseline = { works:works([entry],[]) };
    const move = { works:works([],[entry]) };
    const tracked = { works:works([{ ...entry,currentChapter:4,updatedAt:secondEdit }],[]) };
    const moved = merge(baseline,move,tracked);
    assert.deepEqual(moved.conflicts,[]);
    assert.deepEqual(moved.payload.works[0].mediaEntries,[]);
    assert.equal(moved.payload.works[1].mediaEntries[0].currentChapter,4);

    const deleted = { works:works([{ ...entry,deletedAt:firstEdit }],[]) };
    const again = merge(baseline,move,deleted);
    assert.deepEqual(again.conflicts,[]);
    assert.equal(again.payload.works[0].mediaEntries[0].deletedAt,firstEdit);
    assert.deepEqual(again.payload.works[1].mediaEntries,[]);
    const restored = { works:works([{
        ...entry, deletedAt:null, mangaRestoredFromDeletedAt:firstEdit, mangaRestoredAt:secondEdit
    }],[]) };
    assert.equal(merge(deleted,restored,deleted).payload.works[0].mediaEntries[0].deletedAt,null);
});

test("history merges exact IDs once, retains independent IDs and legacy occurrence counts, and is idempotent", () => {
    const common = readingEvent("common",7);
    const leftEvent = readingEvent("left",8);
    const rightEvent = readingEvent("right",8);
    const legacy = { animeId:seed.id, at:seedTime, episode:2 };
    const reorderedLegacy = { episode:2, at:seedTime, animeId:seed.id };
    const old = { watchHistory:[common,legacy] };
    const left = { watchHistory:[common,common,leftEvent,legacy,legacy] };
    const right = { watchHistory:[common,rightEvent,reorderedLegacy] };
    const result = merge(old,left,right);
    assert.deepEqual(result.conflicts,[]);
    assert.deepEqual(result.payload.watchHistory.filter(event => event.id).map(event => event.id).sort(), ["common","left","right"]);
    assert.equal(result.payload.watchHistory.filter(event => !event.id).length,2);
    assert.deepEqual(merge(result.payload,result.payload,result.payload).payload.watchHistory,result.payload.watchHistory);
    // Replaying the same source against the original shared base adds no duplicate.
    assert.deepEqual(merge(old,result.payload,right).payload.watchHistory,result.payload.watchHistory);
    const manga = { id:"opened-chapter", workId:"w", mediaId:"m", timestamp:seedTime, deltaChapters:1 };
    assert.deepEqual(merge(null,{ mangaReadHistory:[manga] },{ mangaReadHistory:[manga,manga] }).payload.mangaReadHistory,[manga]);
});

test("history reset removes observed IDs while preserving unseen additions and legacy omissions", () => {
    const common = readingEvent("common",7), newEvent = readingEvent("new",8);
    assert.deepEqual(merge({ watchHistory:[common] },{ watchHistory:[] },{ watchHistory:[common,newEvent] }).payload.watchHistory,[newEvent]);
    assert.deepEqual(merge({ watchHistory:[common] },{}, { watchHistory:[common] }).payload.watchHistory,[common]);
    const alternative = { ...common,episode:10 };
    const result = merge(null,{ watchHistory:[common] },{ watchHistory:[alternative] });
    assert.equal(result.conflicts[0].kind,"history-id");
    assert.deepEqual(result.conflicts[0].local.value,[common]);
    assert.deepEqual(result.conflicts[0].remote.value,[alternative]);
});

test("first sync preserves independent records with shared provider claims and distinguishes missing from null", () => {
    const first = { ...seed, anilistId:129, source:"anilist" };
    const second = { ...first, id:"anime-b" };
    const result = merge(null,{ animeList:[first] },{ animeList:[second] });
    assert.deepEqual(result.conflicts,[]);
    assert.deepEqual(result.payload.animeList.map(item => item.id), ["anime-a","anime-b"]);
    assert.equal(merge(null,snapshot(notes("Left")),snapshot(notes("Right"))).conflicts.length,1);
    const base = { preferences:{ reminder:"tomorrow" } };
    const conflict = merge(base,{ preferences:{} },{ preferences:{ reminder:null } }).conflicts[0];
    assert.deepEqual(conflict.path,["preferences","reminder"]);
    assert.deepEqual(conflict.local,{ present:false });
    assert.deepEqual(conflict.remote,{ present:true,value:null });
    assert.deepEqual(merge(base,base,{}).payload.preferences,base.preferences);
    assert.throws(() => merge(null,{ animeList:[seed,seed] },{}),/重複紀錄/u);
});
test("different persisted baselines preserve concurrent remote settings and a real device down-correction", () => {
    const cloud = {...snapshot(seed),settings:{}};
    const hydrated = {...snapshot({...seed,seriesKey:"local-series:derived",seriesRootId:null,seriesKeySource:"local-record"}),
        settings:{notificationPermissionAsked:false}};
    const local = {...hydrated,animeList:[V.correctAnimeDetailProgress(hydrated.animeList[0],{currentEpisode:5},firstEdit).anime]};
    const remote = {...snapshot(notes("Remote note")),settings:{notificationPermissionAsked:true}};
    const sourceCopies = structuredClone([cloud,hydrated,local,remote]);
    const result = merge(cloud,local,remote,{localBaseline:hydrated});
    assert.deepEqual(result.conflicts,[]);
    assert.equal(result.payload.animeList[0].currentEpisode,5);
    assert.equal(result.payload.animeList[0].notes,"Remote note");
    assert.equal(result.payload.works[0].mediaEntries[0].notes,"Remote note");
    assert.equal(result.payload.settings.notificationPermissionAsked,true);
    assert.equal(result.payload.animeList[0].seriesKey,undefined);
    assert.deepEqual([cloud,hydrated,local,remote],sourceCopies);
});

test("different persisted baselines still prompt when both users change the same notes", () => {
    const cloud = snapshot({...seed,note:undefined});
    delete cloud.animeList[0].note;
    delete cloud.works[0].mediaEntries[0].note;
    const localBaseline = snapshot(seed);
    const local = snapshot(notes("Local correction",firstEdit));
    const remote = snapshot(notes("Remote correction",secondEdit));
    const proposed = merge(cloud,local,remote,{localBaseline});
    assert.deepEqual(proposed.conflicts.map(item=>item.id),['["animeList","anime-a","@fields","notes"]']);
    const resolutions = {[proposed.conflicts[0].id]:"remote"};
    const resolved = merge(cloud,local,remote,{localBaseline,resolutions});
    assert.deepEqual(resolved.conflicts,[]);
    assert.equal(resolved.payload.animeList[0].notes,"Remote correction");
    assert.equal(resolved.payload.works[0].mediaEntries[0].notes,"Remote correction");
});

test("local-only projected Work does not duplicate a remotely added authoritative Work", () => {
    const manga = {id:"derived-media",mediaType:"manga",currentChapter:1};
    const cloud = {...snapshot(seed),works:[]};
    const hydrated = {...snapshot(seed),works:[{workId:"generated-local",mediaEntries:[manga]}]};
    const local = {...hydrated,animeList:[notes("A real anime edit")]};
    const remote = {...snapshot(seed),works:[{workId:"cloud-current",mediaEntries:[manga]}]};
    const result = merge(cloud,local,remote,{localBaseline:hydrated});
    assert.deepEqual(result.conflicts,[]);
    assert.deepEqual(result.payload.works,[{workId:"cloud-current",mediaEntries:[manga]}]);
    assert.equal(result.payload.animeList[0].notes,"A real anime edit");
});

test("cloud comparison removes calculated series display fields but preserves explicit decisions", () => {
    const project = V.cloudSyncComparablePayload;
    const anime = {...seed,seriesMembership:{mode:"separate",updatedAt:firstEdit}};
    const payload = snapshot(anime);
    const decorated = { ...anime,seriesKey:"legacy-group:11",seriesRootId:11,seriesKeySource:"legacy-group" };
    assert.deepEqual(project(snapshot(decorated)),project(payload));
    assert.notDeepEqual(project(snapshot({...decorated,seriesMembership:{mode:"link",anchor:"other",updatedAt:secondEdit}})),project(payload));
    assert.deepEqual(decorated.seriesRootId,11);
});
test("successive downloads of a legacy cloud backup keep its already projected local Work ID", () => {
    const incoming = { ...snapshot(notes("New cloud note")), works:[] };
    const previousLocal = { ...snapshot(seed), works:V.migrateWorks([seed],[],seedTime) };
    const workId = previousLocal.works[0].workId;
    const restored = V.preserveCloudDownloadWorkIds(incoming,previousLocal);
    assert.equal(restored.animeList[0].workId,workId);
    assert.equal(incoming.animeList[0].workId,undefined);
    const regenerated = V.migrateWorks(restored.animeList,restored.works,secondEdit);
    assert.equal(regenerated[0].workId,workId);
    assert.equal(regenerated[0].mediaEntries[0].notes,"New cloud note");
});

test("cloud Work IDs and ambiguous local mappings take precedence over projected replacements", () => {
    const incoming = { ...snapshot(seed), works:[] };
    const local = snapshot(seed);
    const assigned = { ...incoming, works:[{...local.works[0],workId:"remote-owner"}] };
    assert.equal(V.preserveCloudDownloadWorkIds(assigned,local),assigned);
    const duplicated = { ...local, works:[...local.works,{...local.works[0],workId:"another-owner"}] };
    assert.equal(V.preserveCloudDownloadWorkIds(incoming,duplicated),incoming);
    const occupied = { ...incoming, works:[{workId:local.works[0].workId,mediaEntries:[{id:"unrelated",mediaType:"manga"}]}] };
    assert.equal(V.preserveCloudDownloadWorkIds(occupied,local),occupied);
});
test("automatic cloud sync rejects missing or duplicate anime, Work, and media IDs", () => {
    const check = V.requireCloudSyncIdentities;
    const anime = { id:"same", mediaType:"anime" };
    const manga = { id:"same", mediaType:"manga" };
    const work = { workId:"owner", mediaEntries:[anime,manga] };
    assert.doesNotThrow(()=>check({[V.STORAGE_KEY]:[anime],works:[work]}));
    assert.throws(()=>check({[V.STORAGE_KEY]:[anime,anime],works:[]}),/重複紀錄/u);
    assert.throws(()=>check({[V.STORAGE_KEY]:[{}],works:[]}),/缺少識別碼/u);
    assert.throws(()=>check({[V.STORAGE_KEY]:[anime],works:[work,work]}),/重複紀錄/u);
    assert.throws(()=>check({[V.STORAGE_KEY]:[anime],works:[work,{workId:"other",mediaEntries:[manga]}]}),/重複紀錄/u);
    assert.throws(()=>check({[V.STORAGE_KEY]:[{id:0}],works:[]}),/缺少識別碼/u);
    assert.doesNotThrow(()=>check({[V.STORAGE_KEY]:[{id:"0"},{id:8}],works:[]}));
    assert.throws(()=>check({[V.STORAGE_KEY]:[],works:[work,{workId:"other",mediaEntries:[{...anime,mediaType:"unknown"}]}]}),/缺少識別碼/u);
    const claim = {...anime,workId:"claimed"};
    assert.throws(()=>check({[V.STORAGE_KEY]:[claim,{...claim,id:"other"}],works:[]}),/作品歸屬/u);
    assert.throws(()=>check({[V.STORAGE_KEY]:[claim],works:[{workId:"claimed",mediaEntries:[manga]}]}),/作品歸屬/u);
    assert.doesNotThrow(()=>check({[V.STORAGE_KEY]:[claim],works:[{workId:"claimed",mediaEntries:[anime,manga]}]}));
});
