"use strict";
const appSourcePath = require("./release-path.cjs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const V = require(appSourcePath("v11-core.js"));

let passed = 0;
function test(name, fn) { try { fn(); passed++; console.log(`✓ ${name}`); } catch (error) { console.error(`✗ ${name}\n  ${error.stack}`); process.exitCode=1; } }
function storage(initial={}) { const data=new Map(Object.entries(initial)); return { getItem:key=>data.get(key)??null, setItem:(key,value)=>data.set(key,String(value)), removeItem:key=>data.delete(key), data }; }

const mangaOnly = V.createStandaloneWork("manga", { id:"manga-1", title:"只有漫畫的作品", aliases:["Manga Only"], author:"作者甲", publisher:"出版社甲", status:"releasing", totalChapters:null });

test("1. 只有漫畫的作品可建立", () => { assert.equal(mangaOnly.mediaEntries.length,1); assert.equal(mangaOnly.mediaEntries[0].mediaType,"manga"); });
test("2. 沒有動畫時不報錯", () => { assert.equal(mangaOnly.mediaEntries.some(entry=>entry.mediaType==="anime"),false); assert.doesNotThrow(()=>V.normalizeWork(mangaOnly)); });
test("3. 只有漫畫時介面預設開漫畫分頁", () => { const source=fs.readFileSync(appSourcePath("cross-media.js"),"utf8"); assert.match(source,/work\.mediaEntries\.length===1&&work\.mediaEntries\[0\]\.mediaType==="manga"\?work\.mediaEntries\[0\]/); assert.match(source,/此作品目前沒有動畫資料/); assert.match(source,/偵測是否宣布動畫化/); });
test("4. 舊 111 部動漫遷移不遺失且不重複", () => { const legacy=Array.from({length:111},(_,i)=>({id:i+1,title:`動畫 ${i+1}`,watched:i%12,currentEpisode:i%12,rating:8,note:"筆記",customPlatform:"動畫瘋",aliases:[`別名 ${i+1}`],relations:[{relationType:"SEQUEL"}],themeSongs:{openings:[],endings:[]}})); const first=V.migrateWorks(legacy,[]),second=V.migrateWorks(legacy,first); assert.equal(first.length,111);assert.equal(second.length,111);assert.equal(second.flatMap(w=>w.mediaEntries).length,111);const item=second[20].mediaEntries[0];for(const key of ["id","watched","currentEpisode","rating","note","customPlatform","relations","themeSongs"])assert.deepEqual(item[key],legacy[20][key]); });
test("5. 動畫 relations 可偵測原作漫畫", () => { const candidates=V.detectMangaCandidates({title:"動畫版",relations:[{relationType:"SOURCE",node:{id:99,type:"MANGA",format:"MANGA",title:{native:"原作漫畫"},status:"RELEASING",chapters:150,volumes:18}}]}); assert.equal(candidates.length,1);assert.equal(candidates[0].title,"原作漫畫");assert.equal(candidates[0].relationConfidence,100); });
test("6. 多個漫畫候選不會全部自動加入", () => { const work=V.createStandaloneWork("anime",{id:"a1",title:"動畫"});const relations=[{relationType:"SOURCE",node:{id:1,type:"MANGA",format:"MANGA",title:{native:"原作"}}},{relationType:"ALTERNATIVE",node:{id:2,type:"MANGA",format:"MANGA",title:{native:"外傳"}}}];const candidates=V.detectMangaCandidates({relations});assert.equal(candidates.length,2);assert.equal(work.mediaEntries.length,1); });
test("7. 漫畫 +1 話正確保存", () => { const store=storage(),result=V.commitMangaProgress(store,[mangaOnly],[],"manga-1",1,0,"2026-07-16T10:00:00Z");assert.equal(result.media.currentChapter,1);assert.equal(JSON.parse(store.getItem(V.WORKS_KEY))[0].mediaEntries[0].currentChapter,1); });
test("8. 未知總話數可繼續增加", () => { const result=V.updateMangaProgress([mangaOnly],"manga-1",100);assert.equal(result.media.currentChapter,100); });
test("9. 已知總話數不可超過", () => { const work=V.createStandaloneWork("manga",{id:"limited",title:"有限",currentChapter:9,totalChapters:10});const result=V.updateMangaProgress([work],"limited",5);assert.equal(result.media.currentChapter,10); });
test("10. 閱讀歷史正確記錄", () => { const result=V.updateMangaProgress([mangaOnly],"manga-1",5,1,"2026-07-16T10:00:00Z");assert.deepEqual([result.historyRecord.workId,result.historyRecord.mediaId,result.historyRecord.deltaChapters,result.historyRecord.deltaVolumes,result.historyRecord.timestamp],[mangaOnly.workId,"manga-1",5,1,"2026-07-16T10:00:00.000Z"]); });
test("11. 已過的精確排程不宣稱已出版或未閱讀", () => {
    const info = V.mangaUpdateInfo({...mangaOnly.mediaEntries[0],nextChapterAt:"2026-07-16T08:00:00Z",
        lastReadAt:"2026-07-15T08:00:00Z"},new Date("2026-07-16T12:00:00Z"));
    assert.deepEqual([info.state,info.known,info.today,info.thisWeek,info.unread],["expired",false,false,false,false]);
    assert.equal(info.label,"排定時間已過，更新待確認");
});
test("12. 無可靠時間時不亂推算", () => { const info=V.mangaUpdateInfo(mangaOnly.mediaEntries[0]);assert.equal(info.known,false);assert.equal(info.label,"下一話時間未確認");assert.equal(info.nextChapterAt,undefined); });
test("legacy manga chapter dates remain unknown when imported values are invalid", () => {
    const entry = mangaOnly.mediaEntries[0];
    const now = new Date("2026-12-12T13:00:00Z");
    for (const value of ["未公布", "not a timestamp", "2032-02-31T10:00:00Z", "2032-05-09", "2032-05-09T24:00:00Z", true, {}]) {
        assert.equal(V.mangaUpdateInfo({...entry,nextChapterAt:value},now).known,false);
        const migrated = V.normalizeMediaEntry({...entry,lastChapterAt:value,nextChapterAt:value},"manga");
        assert.equal(migrated.lastChapterAt,null);
        assert.equal(migrated.nextChapterAt,null);
    }
    const published = V.normalizeMediaEntry({...entry,nextChapterAt:"2027-04-27T21:00:00+08:00"},"manga");
    assert.equal(published.nextChapterAt,"2027-04-27T13:00:00.000Z");
});
test("下一話在裝置本地日期分組，日期限定的排程保留整天，動畫與活動保有日期語義", () => {
    const script = `const assert=require('node:assert/strict'); const V=require(process.argv[1]);
        const now=new Date(2026,2,7,23,55);
        const today=V.localCalendarDate(now);
        const tomorrow=V.localCalendarDate(new Date(2026,2,8,0,0));
        assert.equal(today,'2026-03-07');assert.equal(tomorrow,'2026-03-08');
        const info=(fields)=>V.mangaUpdateInfo({status:'releasing',...fields},now);
        const dateOnly=info({nextChapterDate:today});
        assert.deepEqual([dateOnly.state,dateOnly.known,dateOnly.today,dateOnly.thisWeek,dateOnly.unread],['today',true,true,true,false]);
        assert.equal(dateOnly.label,'今天排定');
        assert.equal(dateOnly.nextChapterAt,undefined);
        const nextAt=new Date(2026,2,8,0,1).toISOString();
        assert.equal(info({nextChapterAt:nextAt}).state,'tomorrow');
        assert.equal(info({nextChapterAt:nextAt}).label,'明天排定');
        assert.equal(info({nextChapterDate:'2026-03-14'}).thisWeek,true);
        assert.equal(info({nextChapterDate:'2026-03-15'}).thisWeek,false);
        assert.equal(info({nextChapterDate:'2026-03-06'}).state,'expired');
        assert.equal(info({nextChapterDate:'2026-03-06'}).label,'排定日期已過，更新待確認');
        assert.equal(info({status:'hiatus'}).state,'paused');
        assert.equal(info({status:'hiatus',nextChapterDate:tomorrow}).state,'tomorrow');
        for(const status of ['finished','cancelled']) {
            const ended=info({status,nextChapterAt:nextAt,reminderEnabled:true});
            assert.deepEqual([ended.state,ended.known,ended.thisWeek,ended.nextChapterAt],['ended',false,false,undefined]);
        }
        const rows=V.calendarItems([{title:'Synthetic',nextEpisodeAt:nextAt,releaseDate:today}],
            [{id:'event',title:'Event',eventStartDate:today}]);
        assert.equal(rows.find(row=>row.type==='episode').date,tomorrow);
        assert.equal(rows.find(row=>row.type==='movie').date,today);
        assert.equal(rows.find(row=>row.type==='event-start').date,today);`;
    for (const TZ of ["Asia/Taipei","America/Los_Angeles"]) {
        execFileSync(process.execPath,["-e",script,appSourcePath("v11-core.js")],{env:{...process.env,TZ}});
    }
});
test("排程的日期驗證、備份與原子寫入保留精確時間和既有閱讀資料", () => {
    const original = V.createStandaloneWork("manga",{workId:"schedule-work",id:"schedule-media",title:"定期排程測試",
        currentChapter:5,notes:"保留舊筆記",nextChapterAt:"2027-02-28T21:00:00+08:00",nextChapterDate:"2027-02-28",
        reminderEnabled:true},"2026-12-01T00:00:00Z");
    const [entry] = original.mediaEntries;
    assert.equal(entry.nextChapterAt,"2027-02-28T13:00:00.000Z");
    assert.equal(entry.nextChapterDate,null);
    assert.equal(V.normalizeMediaEntry({...entry,nextChapterAt:null,nextChapterDate:"2027-02-29"},"manga").nextChapterDate,null);
    const baseline = V.mangaScheduleSnapshot(entry);
    const selection = {workId:original.workId,mediaId:entry.id,baseline,nextChapterAt:null,nextChapterDate:"2028-02-29",reminderEnabled:true};
    const at = "2026-12-03T00:00:00.000Z";
    const read = {...original,mediaEntries:[{...entry,currentChapter:6,notes:"保留新筆記"}]};
    const accepted = V.updateMangaSchedule([read],selection,at);
    assert.equal(accepted.changed,true);
    const [saved] = accepted.works[0].mediaEntries;
    assert.deepEqual(saved,{...read.mediaEntries[0],nextChapterAt:null,nextChapterDate:"2028-02-29",mangaScheduleUpdatedAt:at});
    assert.equal(accepted.works[0].updatedAt,read.updatedAt);
    const backup = V.createBackup({animeList:[],works:accepted.works});
    assert.equal(backup.mangaReminders[0].nextChapterDate,"2028-02-29");
    assert.equal(backup.mangaReminders[0].nextChapterAt,null);
    assert.equal(V.importBackup({animeList:[],works:[]},backup,"replace").works[0].mediaEntries[0].mangaScheduleUpdatedAt,at);
    assert.equal(V.updateMangaSchedule(accepted.works,selection,at).reason,"stale");
    const fresh = {...selection,baseline:V.mangaScheduleSnapshot(saved)};
    assert.equal(V.updateMangaSchedule(accepted.works,fresh,at).changed,false);
    for (const invalid of [{nextChapterAt:"2028-02-29T08:00:00Z"},{nextChapterAt:undefined},
        {nextChapterAt:"2028-02-29T08:00",nextChapterDate:null},{nextChapterDate:"2027-02-29"},{reminderEnabled:"false"}]) {
        assert.equal(V.updateMangaSchedule(accepted.works,{...fresh,...invalid},at).reason,"invalid");
    }
    const erased = {...fresh,nextChapterDate:null,reminderEnabled:false};
    const cleared = V.updateMangaSchedule(accepted.works,erased,"2026-12-04T00:00:00Z").works[0].mediaEntries[0];
    assert.deepEqual([cleared.nextChapterAt,cleared.nextChapterDate,cleared.reminderEnabled,cleared.mangaScheduleUpdatedAt],
        [null,null,false,"2026-12-04T00:00:00.000Z"]);
    const duplicate = {...read,workId:"other-work"};
    assert.equal(V.updateMangaSchedule([read,duplicate],selection,at).reason,"stale");
    const restored = {...read,mediaEntries:[{...read.mediaEntries[0],mangaRestoredFromDeletedAt:"2026-12-02T00:00:00Z",
        mangaRestoredAt:at}]};
    assert.equal(V.updateMangaSchedule([restored],selection,at).reason,"stale");
    const deleted = {...read,mediaEntries:[{...read.mediaEntries[0],deletedAt:at}]};
    assert.equal(V.updateMangaSchedule([deleted],selection,at).reason,"stale");
});
test("合併獨立保留較新排程與清除，不抹掉較晚進度及不跨來源或還原紀元", () => {
    const original = V.createStandaloneWork("manga",{workId:"planned",id:"manga",title:"排程合併測試",currentChapter:2,
        nextChapterAt:"2027-01-10T12:00:00Z",reminderEnabled:true},"2026-12-01T00:00:00Z");
    const modify = (work, fields, at) => {
        const [entry] = work.mediaEntries;
        return V.updateMangaSchedule([work],{workId:work.workId,mediaId:entry.id,baseline:V.mangaScheduleSnapshot(entry),
            ...fields},at).works[0];
    };
    const dated = modify(original,{nextChapterDate:"2027-01-12",nextChapterAt:null,reminderEnabled:true},"2026-12-02T00:00:00Z");
    const exact = modify(dated,{nextChapterDate:null,nextChapterAt:"2027-01-15T08:00:00+08:00",reminderEnabled:true},"2026-12-03T00:00:00Z");
    const cleared = modify(exact,{nextChapterDate:null,nextChapterAt:null,reminderEnabled:false},"2026-12-04T00:00:00Z");
    const laterRead = "2026-12-10T00:00:00.000Z";
    const stale = {...original,mediaEntries:[{...original.mediaEntries[0],currentChapter:12,notes:"晚更新的筆記",updatedAt:laterRead}]};
    const schedule = entry => [entry.nextChapterAt,entry.nextChapterDate,entry.reminderEnabled,entry.mangaScheduleUpdatedAt];
    for (const [newer,older] of [[dated,stale],[exact,{...stale,mediaEntries:[{...dated.mediaEntries[0],
        currentChapter:12,notes:"晚更新的筆記",updatedAt:laterRead}]}],[cleared,stale]]) {
        for (const [local,remote] of [[newer,older],[older,newer]]) {
            const imported = V.importBackup({animeList:[],works:[local]},V.createBackup({animeList:[],works:[remote]}),"merge");
            const entry = imported.works[0].mediaEntries[0];
            assert.deepEqual(schedule(entry),schedule(newer.mediaEntries[0]));
            assert.equal(entry.currentChapter,12);
            assert.equal(entry.notes,"晚更新的筆記");
            assert.equal(entry.updatedAt,older.mediaEntries[0].updatedAt);
        }
    }
    const laterSchedule = modify(original,{nextChapterDate:"2027-01-17",nextChapterAt:null,reminderEnabled:true},
        "2026-12-11T00:00:00.000Z");
    const laterClearing = modify(laterSchedule,{nextChapterDate:null,nextChapterAt:null,reminderEnabled:false},
        "2026-12-12T00:00:00.000Z");
    for (const work of [laterSchedule,laterClearing]) {
        for (const [local,remote] of [[work,stale],[stale,work]]) {
            const imported = V.importBackup({animeList:[],works:[local]},V.createBackup({animeList:[],works:[remote]}),"merge");
            const entry = imported.works[0].mediaEntries[0];
            assert.deepEqual(schedule(entry),schedule(work.mediaEntries[0]));
            assert.equal(entry.currentChapter,12);
            assert.equal(entry.notes,"晚更新的筆記");
            assert.equal(entry.updatedAt,laterRead);
            assert.equal(work.updatedAt,original.updatedAt);
        }
    }
    const sourced = fields => ({...stale,mediaEntries:[{...stale.mediaEntries[0],...fields}]});
    const provider = {sourceProvider:"anilist",sourceId:"118586",sourceFormat:"MANGA",sourceUrl:"https://anilist.co/manga/118586"};
    const rebound = sourced(provider);
    const restored = sourced({mangaRestoredFromDeletedAt:"2026-12-08T00:00:00Z",mangaRestoredAt:"2026-12-09T00:00:00Z"});
    for (const different of [rebound,restored]) {
        const entry = V.mergeWorks([cleared],[different])[0].mediaEntries[0];
        assert.deepEqual(schedule(entry),schedule(different.mediaEntries[0]));
    }
    const providerOriginal = {...original,mediaEntries:[{...original.mediaEntries[0],...provider}]};
    const providerSchedule = modify(providerOriginal,{nextChapterDate:"2027-01-20",nextChapterAt:null,reminderEnabled:true},"2026-12-05T00:00:00Z");
    for (const [local,remote] of [[providerSchedule,rebound],[rebound,providerSchedule]]) {
        const entry = V.mergeWorks([local],[remote])[0].mediaEntries[0];
        assert.deepEqual(schedule(entry),schedule(providerSchedule.mediaEntries[0]));
        assert.equal(entry.currentChapter,12);
    }
});
test("13. 動畫改編進度未知時不估算", () => { const result=V.adaptationProgress({...mangaOnly.mediaEntries[0],currentChapter:150});assert.equal(result.confirmed,false);assert.equal(result.message,"改編進度尚未確認");assert.equal(result.remainingChapters,null); });
test("14. 漫畫活動仍使用嚴格完整名稱配對", () => { const manga={id:"m1",workId:"w1",mediaType:"manga",title:"藍色漫畫",aliases:["Blue Manga"]};const bad=V.matchEventToAnime({title:"作者簽名會",summary:"藍色漫畫新刊"},manga);const good=V.matchEventToAnime({title:"《藍色漫畫》作者簽名會",publisherSource:true},manga);assert.equal(bad.matched,false);assert.equal(good.matched,true);assert.ok(good.score>=80); });
test("15. 電子書網址只接受 http／https", () => { const links=V.normalizeEbookLinks([{platform:"Kobo",url:"https://example.com/book"},{platform:"Kindle",url:"javascript:alert(1)"},{platform:"其他",url:"file:///tmp/book"}]);assert.equal(links.length,1);assert.equal(links[0].platform,"Kobo"); });
test("16. 搜尋可找到只有漫畫的作品、作者與出版社", () => { assert.equal(V.searchWorks([mangaOnly],"只有漫畫").length,1);assert.equal(V.searchWorks([mangaOnly],"作者甲").length,1);assert.equal(V.searchWorks([mangaOnly],"出版社甲").length,1); });
test("17. 備份匯入保留漫畫、平台與閱讀歷史", () => { const work=V.normalizeWork({...mangaOnly,mediaEntries:[{...mangaOnly.mediaEntries[0],ebookLinks:[{platform:"Readmoo",url:"https://example.com/readmoo",manuallyAdded:true}]}]});const history=[{id:"r1",workId:work.workId,mediaId:"manga-1",deltaChapters:1,deltaVolumes:0,timestamp:"2026-07-16T10:00:00Z"}];const backup=V.createBackup({animeList:[],works:[work],mangaReadHistory:history});const result=V.importBackup({animeList:[],works:[],mangaReadHistory:[]},backup,"replace");assert.equal(result.works[0].mediaEntries[0].ebookLinks[0].platform,"Readmoo");assert.equal(result.mangaReadHistory.length,1); });
test("18. Supabase 依 workId／mediaId／updatedAt 保留較新漫畫資料", () => { const local=V.normalizeWork({...mangaOnly,workId:"w-sync",mediaEntries:[{...mangaOnly.mediaEntries[0],id:"m-sync",currentChapter:10,updatedAt:"2026-07-01"}]});const cloud=V.normalizeWork({...mangaOnly,workId:"w-sync",mediaEntries:[{...mangaOnly.mediaEntries[0],id:"m-sync",currentChapter:20,updatedAt:"2026-07-15"}]});const result=V.mergeCloudPayload({animeList:[],works:[local],mangaReadHistory:[]},{animeList:[],works:[cloud],mangaReadHistory:[]});assert.equal(result.works[0].mediaEntries[0].currentChapter,20); });
test("19. 動畫功能與活動頁入口仍使用既有資料", () => { const html=fs.readFileSync(appSourcePath("index.html"),"utf8");assert.match(html,/const STORAGE_KEY = "anime_list_v8_8"/);assert.match(html,/data-progress-action="increment"/);assert.match(html,/🎵 主題曲/);assert.match(html,/id="work-event-btn" onclick="searchEventsByWork\(\)"/); });
test("20. 跨媒體程式不寫入 events.json", () => { const source=fs.readFileSync(appSourcePath("cross-media.js"),"utf8");assert.doesNotMatch(source,/writeFile|events\.json\s*=|fetch\([^)]*events\.json[^)]*,\s*\{\s*method\s*:\s*["'](?:POST|PUT|DELETE)/i); });
test("21. 跨媒體程式不修改 GitHub Actions", () => { const source=fs.readFileSync(appSourcePath("cross-media.js"),"utf8");assert.doesNotMatch(source,/\.github\/workflows|workflow_dispatch|gh\s+/i); });
test("22. 閱讀統計只來自歷史而非 currentChapter", () => { const stats=V.mangaStats([], [V.createStandaloneWork("manga",{title:"舊進度",currentChapter:72})], new Date("2026-07-16T12:00:00Z"));assert.deepEqual([stats.today,stats.week,stats.month,stats.total],[0,0,0,0]); });
test("23. 動畫改編差距只使用人工確認資料", () => { const result=V.adaptationProgress({...mangaOnly.mediaEntries[0],currentChapter:150,animeAdaptedToChapter:65});assert.equal(result.confirmed,true);assert.equal(result.remainingChapters,85); });
test("24. 人工漫畫關聯不被較新自動資料覆蓋", () => { const local=V.normalizeWork({workId:"locked",title:"作品",mediaEntries:[{id:"m",mediaType:"manga",title:"人工選擇",sourceId:"1",relationLocked:true,updatedAt:"2026-01-01"}]});const remote=V.normalizeWork({workId:"locked",title:"作品",mediaEntries:[{id:"m",mediaType:"manga",title:"自動覆蓋",sourceId:"1",relationLocked:false,updatedAt:"2026-12-01"}]});assert.equal(V.mergeWorks([local],[remote])[0].mediaEntries[0].title,"人工選擇"); });
test("25. 人工 media／work 排除仍優先於活動標題", () => { const manga={id:"m1",workId:"w1",mediaType:"manga",title:"藍色漫畫"};assert.equal(V.matchEventToAnime({title:"藍色漫畫 原畫展"},manga,{excludeMediaIds:["m1"]}).matched,false);assert.equal(V.matchEventToAnime({title:"藍色漫畫 原畫展"},manga,{excludeWorkIds:["w1"]}).matched,false); });

if(!process.exitCode)console.log(`\nManga/cross-media tests passed: ${passed}/${passed}`);
