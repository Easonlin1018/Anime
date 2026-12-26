"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const V = require(require("./release-path.cjs")("v11-core.js"));

const time = "2023-02-08T14:30:00.000Z";
const oldAnime = { id:10081, title:"測試港灣", category:"review", watched:7, episodes:24,
    reviewWatched:3, note:"舊筆記", rating:8.5, addedAt:time, favorite:true };
const oldEvent = { id:"event-legacy", animeId:10081, delta:1, at:time, extra:{ source:"manual", flags:[1,2] } };

test("backup verification counts IDs, tombstones, history and works without changing the raw backup", () => {
    const raw = {
        schemaVersion:11, exportedAt:time,
        [V.STORAGE_KEY]:[oldAnime, { ...oldAnime,id:"10081",deletedAt:time }, { title:"暫無 ID" }],
        works:[{ workId:"w1", mediaEntries:[{ id:10081, mediaType:"anime" }] }],
        watchHistory:[oldEvent]
    };
    const saved = structuredClone(raw);
    const result = V.verifyAnimeBackup(raw);
    assert.equal(result.valid, true);
    assert.deepEqual(result.preview, {
        format:"部分備份", schemaVersion:11, exportedAt:time, animeCount:3,
        distinctIdCount:1, missingIdCount:1, duplicateIdCount:1, tombstoneCount:1,
        hasWorks:true, hasWatchHistory:true, workCount:1, mangaCount:0, mangaHistoryCount:0,
        overrideCount:0, historyCount:1, requiresEmptyConfirmation:false
    });
    assert.deepEqual(raw, saved);
    assert.equal(Object.hasOwn(result,"normalized"),false);
});

test("backup verification distinguishes omitted history and works from empty arrays", () => {
    const legacy = V.verifyAnimeBackup("\uFEFF" + JSON.stringify([oldAnime]));
    assert.equal(legacy.valid, true);
    assert.equal(legacy.preview.animeCount, 1);
    assert.equal(legacy.preview.hasWorks, false);
    assert.equal(legacy.preview.hasWatchHistory, false);
    const wrapped = V.verifyAnimeBackup({ [V.STORAGE_KEY]:JSON.stringify([oldAnime]), works:[], watchHistory:[] });
    assert.equal(wrapped.valid, true);
    assert.equal(wrapped.preview.hasWorks, true);
    assert.equal(wrapped.preview.hasWatchHistory, true);
    assert.equal(wrapped.preview.historyCount, 0);
    const oldHistoryKey = { [V.STORAGE_KEY]:[oldAnime], [V.HISTORY_KEY]:[oldEvent] };
    assert.equal(V.verifyAnimeBackup(oldHistoryKey).preview.historyCount, 1);
    assert.deepEqual(V.importBackup({ animeList:[] }, oldHistoryKey, "replace").watchHistory,[oldEvent]);
});

test("broken history, anime or nested works cannot preview or import as valid empty data", () => {
    const malformed = [
        "[", [null], { [V.STORAGE_KEY]:[oldAnime], watchHistory:{} },
        { [V.STORAGE_KEY]:[oldAnime], works:[{ mediaEntries:[null] }] },
        { [V.STORAGE_KEY]:[oldAnime], [V.MANGA_HISTORY_KEY]:["incomplete"] }
    ];
    for (const input of malformed) {
        assert.equal(V.verifyAnimeBackup(input).valid,false);
        assert.equal(V.validateBackup(input).valid,false);
        assert.throws(() => V.importBackup({ animeList:[oldAnime] },input,"replace"));
    }
});

test("repeated backup import does not double matching event IDs but preserves ambiguities and existing multiplicity", () => {
    const localManga = { id:"reading-1", workId:"manga-work", deltaChapters:3, timestamp:time };
    const legacyWithoutId = { animeId:10081, delta:1, at:time };
    const differentlyOrdered = { extra:{ flags:[1,2],source:"manual" }, at:time, delta:1, animeId:10081, id:oldEvent.id };
    const conflicting = { ...oldEvent,delta:2 };
    const current = { animeList:[oldAnime], watchHistory:[oldEvent,oldEvent,legacyWithoutId], mangaReadHistory:[localManga] };
    const incoming = { [V.STORAGE_KEY]:[oldAnime], watchHistory:[differentlyOrdered,conflicting,legacyWithoutId],
        [V.MANGA_HISTORY_KEY]:[localManga] };
    const merged = V.importBackup(current,incoming,"merge");
    assert.deepEqual(merged.watchHistory,[oldEvent,oldEvent,legacyWithoutId,conflicting,legacyWithoutId]);
    assert.deepEqual(merged.mangaReadHistory,[localManga]);

    const backup = V.createBackup({ animeList:[oldAnime], watchHistory:[oldEvent], mangaReadHistory:[localManga] });
    const first = V.importBackup({ animeList:[] },backup,"merge");
    const repeat = V.importBackup(first,backup,"merge");
    assert.deepEqual(repeat.watchHistory,[oldEvent]);
    assert.deepEqual(repeat.mangaReadHistory,[localManga]);
    assert.deepEqual(V.importBackup(current,incoming,"replace").watchHistory,incoming.watchHistory);
});

test("repeated legacy import creates one Work for a stable local anime record", () => {
    const raw = [{ id:"legacy-repeat", title:"合成舊作品", watched:3, note:"保留筆記" }];
    const first = V.importBackup({ animeList:[], works:[] },raw,"merge");
    const second = V.importBackup(first,raw,"merge");
    assert.equal(first.works.length,1);
    assert.deepEqual(second.works.map(work => work.workId),first.works.map(work => work.workId));
    assert.deepEqual(second.works[0].mediaEntries.map(entry => entry.id),["legacy-repeat"]);
    assert.equal(second.animeList[0].watched,3);
    assert.equal(second.animeList[0].notes,"保留筆記");
});

test("merging a legacy anime associates it once with its authored Work and preserves locked manga", () => {
    const work = {
        workId:"authored-work", title:"人工建立的關聯", titleManuallyEdited:true,
        aliases:["收藏原別名"], note:"作品主體筆記", updatedAt:time,
        mediaEntries:[
            { ...oldAnime, mediaType:"anime" },
            { id:"linked-manga", title:"已連結的漫畫", mediaType:"manga", relationLocked:true,
                relationType:"ADAPTATION", currentChapters:4 }
        ]
    };
    const current = { animeList:[oldAnime], works:[work], watchHistory:[oldEvent] };
    const raw = [{ ...oldAnime, watched:9, note:"新版動畫筆記", updatedAt:"2024-01-01T00:00:00.000Z" }];
    const saved = structuredClone(current);
    const result = V.importBackup(current,raw,"merge");
    assert.equal(result.works.length,1);
    const [authored] = result.works;
    assert.equal(authored.workId,work.workId);
    assert.equal(authored.title,work.title);
    assert.equal(authored.note,work.note);
    assert.ok(authored.aliases.includes("收藏原別名"));
    assert.equal(authored.mediaEntries.length,2);
    assert.equal(authored.mediaEntries.find(entry => entry.mediaType === "anime").currentEpisode,9);
    assert.equal(authored.mediaEntries.find(entry => entry.mediaType === "manga").relationLocked,true);
    assert.deepEqual(result.watchHistory,[oldEvent]);
    assert.deepEqual(current,saved);
});

test("merging explicitly distinct authored Works keeps their separate metadata and associations", () => {
    const authored = (workId, mangaId, title) => ({
        workId, title, titleManuallyEdited:true, mediaEntries:[
            { ...oldAnime, mediaType:"anime" },
            { id:mangaId, title:"人工連結的漫畫", mediaType:"manga", relationLocked:true }
        ]
    });
    const local = authored("first-authored","manga-a","本機作品 A");
    const remote = authored("second-authored","manga-b","備份作品 B");
    const imported = V.importBackup({ animeList:[oldAnime],works:[local] },{
        [V.STORAGE_KEY]:[oldAnime], works:[remote]
    },"merge");
    assert.deepEqual(imported.works.map(work => [work.workId,work.title,work.mediaEntries.map(entry => entry.id)]),[
        ["first-authored","本機作品 A",[oldAnime.id,"manga-a"]],
        ["second-authored","備份作品 B",[oldAnime.id,"manga-b"]]
    ]);
});

test("a timestamp-less or stale import keeps the tombstone, its original fields and watch history", () => {
    const deletedAt = "2026-01-04T00:00:00.000Z";
    const assigned = { ...oldAnime, source:"anilist", sourceId:"927162", anilistId:927162 };
    const [deleted] = V.markAnimeDeletedById([assigned],assigned.id,deletedAt).list;
    const current = { animeList:[deleted], works:V.migrateWorks([deleted]), watchHistory:[oldEvent] };
    const raw = { id:String(deleted.id), title:"過期檔案中的記錄", category:"watching", watched:99 };
    const aliasMedia = { ...raw, id:"foreign-local-id", mediaType:"anime", anilistId:927162,
        updatedAt:"2024-07-07T12:00:00.000Z" };
    const workOnlyMedia = { ...raw, mediaType:"anime", updatedAt:"2026-02-01T00:00:00.000Z" };
    const historical = { ...oldEvent, id:"also-preserved", delta:3 };
    const inbound = { [V.STORAGE_KEY]:[raw], works:[{
        workId:"incoming-album", title:"合成的跨媒體作品",
        mediaEntries:[aliasMedia,workOnlyMedia,{ id:"unaffected-manga", title:"分開的漫畫", mediaType:"manga" }]
    }], mediaEntries:[aliasMedia,workOnlyMedia], watchHistory:[oldEvent,historical] };
    const saved = structuredClone(current);
    for (const updatedAt of [undefined, "irrecoverably broken", "2025-12-01T00:00:00.000Z", deletedAt]) {
        const result = V.importBackup(current,{ ...inbound, [V.STORAGE_KEY]:[{ ...raw,updatedAt }] },"merge");
        assert.equal(result.skippedTombstoneImportCount,1);
        assert.equal(result.animeList.length,1);
        assert.equal(result.animeList[0].category,"_deleted");
        assert.equal(result.animeList[0].deletedAt,deletedAt);
        assert.equal(result.animeList[0].note,oldAnime.note);
        assert.equal(result.animeList[0].watched,oldAnime.watched);
        assert.equal(V.getConfirmedAnimeAniListId(result.animeList[0]),"927162");
        assert.deepEqual(result.watchHistory,[oldEvent,historical]);
        assert.deepEqual(result.works.find(work => work.workId === "incoming-album").mediaEntries.map(item => item.id),
            ["unaffected-manga"]);
    }
    assert.deepEqual(current,saved);
});

test("a deliberately newer saved record can reintroduce a deleted anime through merge", () => {
    const old = { ...oldAnime, category:"_deleted", deletedAt:"2026-01-04T00:00:00.000Z", updatedAt:"2026-01-04T00:00:00.000Z" };
    const current = { animeList:[old], works:V.migrateWorks([old]), watchHistory:[oldEvent] };
    const newer = { ...oldAnime, id:String(old.id), category:"watching", deletedAt:null, watched:8,
        note:"重新加入後的筆記", updatedAt:"2026-01-05T00:00:00.000Z" };
    const result = V.importBackup(current,[newer],"merge");
    assert.equal(result.animeList.length,1);
    assert.equal(result.animeList[0].deletedAt,null);
    assert.equal(result.animeList[0].category,"watching");
    assert.equal(result.animeList[0].note,newer.note);
    assert.equal(result.animeList[0].watched,8);
    assert.equal(result.works.length,1);
    assert.equal(result.works[0].mediaEntries[0].currentEpisode,8);
    assert.deepEqual(result.watchHistory,[oldEvent]);
});

test("a newer anime row preserves its untimestamped authored Work association", () => {
    const deletedAt = "2026-01-04T00:00:00.000Z";
    const [deleted] = V.markAnimeDeletedById([oldAnime],oldAnime.id,deletedAt).list;
    const current = { animeList:[deleted], works:[], watchHistory:[oldEvent] };
    const restored = { ...oldAnime, deletedAt:null, watched:8, updatedAt:"2026-01-05T00:00:00.000Z" };
    const animeMedia = { id:String(oldAnime.id), mediaType:"anime", relationLocked:true };
    const manga = { id:"authored-manga", title:"保留人工關聯", mediaType:"manga" };
    const authored = {
        workId:"authored-cross-media", title:"已儲存的跨媒體作品", titleManuallyEdited:true,
        mediaEntries:[animeMedia,manga]
    };
    const conflicting = {
        workId:"conflicting-metadata", title:"未確認的資料",
        mediaEntries:[{ ...animeMedia, anilistId:763992 }, { ...manga, id:"unaffected-manga" }]
    };
    const backup = { [V.STORAGE_KEY]:[restored], works:[authored,conflicting] };
    const result = V.importBackup(current,backup,"merge");
    assert.equal(result.skippedTombstoneImportCount,0);
    const [importedAnime, importedManga] = result.works.find(work => work.workId === authored.workId).mediaEntries;
    assert.equal(importedAnime.id,restored.id);
    assert.equal(importedAnime.currentEpisode,8);
    assert.equal(importedAnime.relationLocked,true);
    assert.equal(importedManga.id,manga.id);
    assert.deepEqual(result.works.find(work => work.workId === conflicting.workId).mediaEntries.map(entry => entry.id),
        ["unaffected-manga"]);
    assert.equal(result.works.length,2);
});

test("restore-point archives are rejected as collection inputs without narrowing legacy anime arrays", () => {
    const point = { id:"old-restore", createdAt:time, reason:"匯入前自動還原點", animeCount:1, data:[oldAnime] };
    const current = { animeList:[oldAnime] };
    const original = structuredClone(current);
    for (const archive of [[point],JSON.stringify([point]),[oldAnime,point],
        [{ id:point.id, reason:point.reason, animeCount:point.animeCount }],{ [V.STORAGE_KEY]:[point] }]) {
        assert.throws(() => V.normalizeImportedBackup(archive),/還原點/u);
        assert.equal(V.validateBackup(archive).valid,false);
        assert.throws(() => V.importBackup(current,archive,"replace"),/還原點/u);
    }
    const legacy = [{ ...oldAnime, reason:"合法的附帶欄位", data:{ arbitraryLegacyField:true } }, { title:"沒有 ID 的合法作品" }];
    assert.equal(V.validateBackup(legacy).valid,true);
    assert.deepEqual(V.normalizeImportedBackup(legacy)[V.STORAGE_KEY],legacy);
    assert.deepEqual(current,original);
});

test("series projection leaves four insufficient provider claims unconfirmed without changing backup data", () => {
    const pending = [
        { id:"future-title", anilistId:211709, title:"五等分的新娘【春夏秋冬】", format:"TV" },
        { id:"series-label", anilistId:101291, title:"青春豬頭少年系列", year:2018, format:"TV" },
        { id:"first-film-title", anilistId:104157, title:"青春豬頭少年不會夢到兔女郎學姐（劇場版）（2019）",year:2019,format:"MOVIE" },
        { id:"second-film-title", anilistId:154967,title:"青春豬頭少年不會夢到懷夢美少女（劇場版）（2023）",year:2023,format:"MOVIE" }
    ].map((row,index)=>({ ...oldAnime, ...row, identitySource:"legacy-title-year-format",
        category:index % 2 ? "backlog" : "review" }));
    const linked = (id,category) => ({ id:"verified-" + id, anilistId:id, sourceId:id, source:"anilist",
        title:"合成已核對作品 " + id, category, watched:2, rating:8, note:"合成備考", addedAt:time });
    const active = [linked(103572,"completed"),linked(109261,"watching"),
        linked(161474,"waiting"),linked(171046,"review"),linked(199340,"backlog")];
    const history = pending.map((row,index)=>({ ...oldEvent,id:"series-test-history-" + index,animeId:row.id }));
    const backup = { [V.STORAGE_KEY]:[...pending,...active], watchHistory:history };
    const original = structuredClone(backup);
    assert.equal(V.verifyAnimeBackup(backup).valid,true);
    const loaded = V.importBackup({ animeList:[] },backup,"merge");
    const preProjection = structuredClone(loaded);
    const report = V.describeAnimeSeriesProjection(loaded.animeList);
    const indexById = new Map(loaded.animeList.map((row,index)=>[row.id,index]));
    const byId = id => loaded.animeList[indexById.get(id)];
    for (const row of pending) {
        assert.equal(report.membershipEvidence[indexById.get(row.id)],null);
        assert.equal(V.getConfirmedAnimeAniListId(byId(row.id)),"");
        assert.equal(byId(row.id).category,row.category);
        assert.equal(byId(row.id).watched,row.watched);
        assert.equal(byId(row.id).rating,row.rating);
        assert.equal(byId(row.id).notes,row.note);
    }
    assert.deepEqual(loaded.watchHistory,history);
    assert.deepEqual(loaded,preProjection);
    assert.deepEqual(backup,original);
});

test("a missing export section is never interpreted as an explicit reset, including after preview", () => {
    const read = {id:"reading-keep",workId:"w1",deltaChapters:3,timestamp:time};
    const current = {animeList:[oldAnime],watchHistory:[oldEvent],mangaReadHistory:[read],
        eventOverrides:{first:{venue:"場館"}},eventAnimeOverrides:{second:["a"]},
        preferences:{showDetails:true},settings:{filters:{year:"2026"}},reminders:{one:true}};
    const archive = V.createBackup({animeList:[oldAnime]});
    const replacements = {watchHistory:"watchHistory",[V.MANGA_HISTORY_KEY]:"mangaReadHistory",
        eventOverrides:"eventOverrides",eventAnimeOverrides:"eventAnimeOverrides",preferences:"preferences",
        settings:"settings",reminders:"reminders"};
    const snapshot = structuredClone(current);
    for (const [key,target] of Object.entries(replacements)) {
        const damaged = structuredClone(archive);
        delete damaged[key];
        const inspected = V.validateBackup(JSON.stringify(damaged));
        assert.equal(inspected.valid,true,key);
        for (const file of [damaged,inspected.normalized,JSON.stringify(inspected.normalized)]) {
            const replaced = V.importBackup(current,file,"replace");
            assert.deepEqual(replaced[target],current[target],key);
        }
        assert.equal(inspected.preview.format,"部分備份",key);
        assert.ok(inspected.missing.length > 0);
        assert.deepEqual(V.verifyAnimeBackup(damaged).missing,inspected.missing);
        assert.deepEqual(V.importBackup(current,damaged,"merge")[target],current[target],key);
        const reset = V.importBackup(current,archive,"replace");
        assert.deepEqual(reset[target],archive[key],key);
    }
    assert.deepEqual(V.validateBackup(archive).missing,[]);
    assert.equal(V.validateBackup(archive).preview.format,"完整備份");
    assert.deepEqual(current,snapshot);
});

test("legacy anime-only replacement retains the book library and never revives a removed anime", () => {
    const linked = {...oldAnime,mediaType:"anime"};
    const authored = {workId:"kept",title:"自己的書名",titleManuallyEdited:true,
        mediaEntries:[linked,{id:"volume",title:"漫畫",mediaType:"manga",notes:"手寫",relationLocked:true},
            {id:"novel",title:"小說",mediaType:"novel",currentVolume:2}]};
    const current = {animeList:[oldAnime],works:[authored],watchHistory:[oldEvent]};
    const fresh = {...oldAnime,id:10082,title:"另一部"};
    for (const file of [[fresh],{[V.STORAGE_KEY]:JSON.stringify([fresh])}]) {
        const result = V.importBackup(current,V.validateBackup(file).normalized,"replace");
        const book = result.works.find(item=>item.workId === "kept");
        assert.deepEqual(result.animeList.map(item=>item.id),[fresh.id]);
        assert.equal(book.title,"自己的書名");
        assert.deepEqual(book.mediaEntries.map(entry=>entry.id),["volume","novel"]);
        assert.equal(book.mediaEntries[0].relationLocked,true);
        assert.equal(book.mediaEntries[0].notes,"手寫");
        assert.equal(book.mediaEntries[1].currentVolume,2);
        assert.deepEqual(result.watchHistory,[oldEvent]);
    }
});

test("wrong types in protected object sections cannot be downgraded into an empty reset", () => {
    const file = V.createBackup({animeList:[oldAnime]});
    for (const field of ["eventOverrides","eventAnimeOverrides","settings","preferences","reminders"]) {
        for (const bad of [null,false,"wrong",[]]) {
            const damaged = {...file,[field]:bad};
            assert.equal(V.validateBackup(damaged).valid,false,field);
            assert.throws(()=>V.importBackup({animeList:[]},damaged,"replace"));
        }
    }
});

test("a partial replacement cannot inherit another work's book links or viewing history by reusing a local ID", () => {
    for (const seed of [9800003,9800331]) {
        const anime = (origin,extra={}) => V.migrateAnime({id:"same-"+seed,title:"同名",source:"anilist",
            sourceId:String(origin),anilistId:origin,updatedAt:time,createdAt:time,...extra},time);
        const original = anime(seed);
        const manga = {id:"owned-"+seed,title:"手動連結",mediaType:"manga",notes:"保留",relationLocked:true};
        const work = V.normalizeWork({workId:"manual-"+seed,mediaEntries:[{...original,mediaType:"anime"},manga]},time);
        const current = {animeList:[original],works:[work],watchHistory:[{...oldEvent,animeId:original.id}]};
        const before = structuredClone(current);
        for (const file of [[anime(seed+1)], [anime(seed+1,{workId:work.workId})],
            [anime(seed+1,{anilistId:seed})], [anime(seed),anime(seed+1)],
            [anime(seed+1,{id:"unrelated-"+seed,workId:work.workId})]]) {
            assert.throws(()=>V.importBackup(current,file,"replace"),/身分|衝突/u);
        }
        const same = V.importBackup(current,[anime(seed,{title:"自訂名"})],"replace");
        assert.equal(same.works[0].workId,work.workId);
        assert.deepEqual(same.works[0].mediaEntries.map(item=>item.id),[original.id,manga.id]);
        assert.equal(same.works[0].mediaEntries[1].notes,"保留");
        assert.deepEqual(same.watchHistory,current.watchHistory);
        const full = V.createBackup({animeList:[anime(seed+1)]});
        assert.deepEqual(V.importBackup(current,full,"replace").watchHistory,[]);
        assert.deepEqual(current,before);
    }
});

test("a damaged work tree or contradicting mirrors cannot be validated as a complete archive", () => {
    const manga = {id:"m-b",mediaType:"manga",title:"子項目",note:"原文",updatedAt:time,createdAt:time};
    const work = {workId:"group-b",title:"自訂作品名",titleManuallyEdited:true,mediaEntries:[manga],updatedAt:time,createdAt:time};
    const current = {animeList:[oldAnime],works:[work],watchHistory:[oldEvent]};
    const full = V.createBackup(current,{preserveStoredRecords:true});
    for (const damage of [
        file=>{delete file.works[0].mediaEntries;},file=>{file.works=[];},
        file=>{file.works[0].mediaEntries=[];},file=>{file.mediaEntries[0].workId="other";},
        file=>{file.mediaEntries[0].note="conflict";},file=>{file[V.HISTORY_KEY]=[];}
    ]) {
        const file = structuredClone(full);
        damage(file);
        assert.equal(V.verifyAnimeBackup(file).valid,false,damage.toString());
        assert.equal(V.validateBackup(file).valid,false,damage.toString());
        for (const mode of ["replace","merge"]) assert.throws(()=>V.importBackup(current,file,mode),undefined,damage.toString());
    }
    const reordered = obj=>Object.fromEntries(Object.entries(obj).reverse());
    const equivalent = {...full,[V.HISTORY_KEY]:[reordered(oldEvent)],mediaEntries:full.mediaEntries.map(reordered)};
    assert.equal(V.validateBackup(equivalent).valid,true);
    const flat = structuredClone(full);
    delete flat.works;
    for (const mode of ["replace","merge"]) {
        const restored = V.importBackup(current,flat,mode);
        const owner = restored.works.find(item=>item.workId===work.workId);
        assert.equal(owner.title,work.title);
        assert.equal(owner.titleManuallyEdited,true);
        assert.equal(owner.mediaEntries[0].id,manga.id);
        const newDevice = V.importBackup({animeList:[]},flat,mode);
        assert.equal(newDevice.works.find(item=>item.workId===work.workId).mediaEntries[0].id,manga.id);
    }
});

test("typed book IDs cannot transfer retained history, reading progress or notes to a conflicting source", () => {
    for (const seed of [8800137,8808394]) for (const mediaType of ["manga","novel"]) {
        const workId = "container-"+seed, id = "local-"+seed;
        const source = mediaType==="manga" ? "anilist" : "wikidata";
        const book = (key,notes) => ({id,mediaType,source,sourceId:(mediaType==="manga"?"":"Q")+key,
            currentChapter:12,currentVolume:3,notes,title:"同名",createdAt:time,updatedAt:time});
        const data = entry => ({animeList:[],works:[{workId,title:"自訂群組",titleManuallyEdited:true,createdAt:time,
            updatedAt:time,mediaEntries:[entry]}]});
        const history = mediaType==="manga" ? [{id:"read",workId,mediaId:id,deltaChapters:1,timestamp:time}] : [];
        const current = {...data(book(seed,"A 的筆記")),mangaReadHistory:history};
        const before = structuredClone(current);
        const file = key => V.createBackup(data(book(key,"B 的筆記")),{preserveStoredRecords:true});
        const full = file(seed+1);
        assert.deepEqual(V.importBackup(current,full,"replace").mangaReadHistory,[]);
        for (const flat of [false,true]) for (const mode of ["merge","replace"]) {
            const partial = key => {
                const archive = file(key);
                delete archive[V.MANGA_HISTORY_KEY];
                if (flat) delete archive.works;
                return V.validateBackup(JSON.stringify(archive)).normalized;
            };
            assert.throws(()=>V.importBackup(current,partial(seed+1),mode),/身分|衝突/u);
            const result = V.importBackup(current,partial(seed),mode);
            assert.deepEqual(result.mangaReadHistory,history);
            assert.equal(result.works[0].mediaEntries[0].sourceId,before.works[0].mediaEntries[0].sourceId);
        }
        assert.deepEqual(current,before);
    }
});
