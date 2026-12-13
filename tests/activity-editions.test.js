"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");
const records = import("../scripts/event-records.mjs");
const updater = import("../scripts/update-events.mjs");
const dates = import("../scripts/event-dates.mjs");
const V = require("../releases/series-storage-integration-35/v11-core.js");

function edition(id, title, options = {}) {
    const url = `https://${id}.example/activity`;
    return { id,title,url,type:"展覽",locations:["台北"],venue:"華山1914文化創意產業園區",
        eventStartDate:"2027-01-15",eventEndDate:"2027-02-02",eventStatus:"upcoming",
        workTitles:["潮汐航海手帳"],publishedAt:"2026-12-20",discoveredAt:"2026-12-21T03:00:00Z",
        dateEvidence:{ kind:"verified",role:"event",url,text:"活動日期 2027/01/15–02/02" },
        publisherVerification:{ method:"publisher-page",role:"media",publisher:`媒體 ${id}`,url },
        ...options };
}

test("different publisher headlines about one edition retain canonical and prior source IDs in both orders and after refresh", async () => {
    const {mergeEventRecords} = await records;
    for (const [name,old,newer] of [["潮汐旅行聯展","local-original","new-9"],["森林製本巡展","old-997","media-renamed"]]) {
        const original = edition(old,`圖書館策展「${name}」在台北揭幕`,{ discoveredAt:"2026-12-20T00:00:00Z" });
        const later = edition(newer,`十二月藝訊：「${name}」2027/01/15～02/02 華山1914`,{ venue:"華山1914" });
        for (const input of [[original,later],[later,original]]) {
            const result = mergeEventRecords([],input);
            assert.equal(result.added,1);
            assert.equal(result.events.length,1);
            const [group] = result.events;
            assert.equal(group.id,old);
            assert.deepEqual(group.eventAliasIds.toSorted(),[old,newer].toSorted());
            assert.deepEqual(group.eventSources.map(source => source.url).toSorted(),[original.url,later.url].toSorted());
            assert.ok(group.eventSources.every(source => source.publisherVerification?.role === "media"));
            const again = mergeEventRecords([group],[{ ...later,lastSeenAt:"2026-12-22T13:00:00Z" }]);
            assert.equal(again.events[0].id,old);
            assert.equal(again.events[0].eventSources.length,2);
            assert.equal(again.added,0);
        }
        const existing = mergeEventRecords([later],[original]);
        assert.equal(existing.events[0].id,newer,"an existing ID has precedence over an older syndicated publication");
    }
});

test("differences in city, room, named edition, specific identity or time session prevent grouping", async () => {
    const {sameEventEdition,mergeEventRecords,eventSessionEvidence} = await records;
    const first = edition("local-11","2027 第 4 屆「潮汐旅行聯展」即將登場",{ venue:"華山1914 東 1 館 2 樓" });
    const altered = [
        { locations:["高雄"] }, { locations:["台北","高雄"] }, { address:"高雄市前鎮區合成路1號" },
        { venue:"華山1914 東 2 館 2 樓" }, { venue:"華山1914 東 1 館 3 樓" },
        { venue:"市府第三展館" }, { eventStartDate:"2027-01-16" }, { eventEndDate:"2027-02-04" },
        { title:"2027 第 5 屆「潮汐旅行聯展」正式登場" }, { title:"2027 第 4 屆「另一主題畫展」即將登場" },
        { sessionTimes:["15:00"] }, { dateEvidence:{kind:"unknown"} }
    ];
    for (const [index,change] of altered.entries()) {
        const other = { ...edition(`other-${index}`,first.title), venue:first.venue, ...change };
        assert.equal(sameEventEdition(first,other),false,JSON.stringify(change));
        assert.equal(mergeEventRecords([first],[other]).events.length,2);
    }
    const morning = edition("slot-morning","「潮汐作者見面會」",{ type:"見面會",sessionTimes:eventSessionEvidence("演出場次：10:00") });
    const evening = edition("slot-evening","「潮汐作者見面會」",{ type:"見面會",sessionTimes:eventSessionEvidence("演出場次：17:30") });
    const copy = edition("slot-copy","「潮汐作者見面會」活動預告",{ type:"見面會",sessionTimes:["10:00"] });
    const unknown = edition("slot-unknown","「潮汐作者見面會」報導",{ type:"見面會" });
    assert.deepEqual(eventSessionEvidence("預售場次：12:00，演出場次：17:30，經典動畫展每日 10:00–18:00"),["17:30"]);
    assert.equal(sameEventEdition(morning,copy),true);
    assert.equal(sameEventEdition(morning,evening),false);
    assert.equal(sameEventEdition(morning,unknown),false);
    assert.equal(mergeEventRecords([morning,evening],[unknown,copy]).events.length,3);
});

test("a source that supplies no room does not bridge distinct halls in the same building", async () => {
    const {mergeEventRecords} = await records;
    const first = edition("evidence-first","「潮汐旅行聯展」",{ venue:"華山1914 1 館" });
    const missing = edition("evidence-missing","「潮汐旅行聯展」活動資訊",{ venue:"華山1914" });
    const conflict = edition("evidence-conflict","「潮汐旅行聯展」入場指南",{ venue:"華山1914 2 館" });
    const saved = mergeEventRecords([first],[missing]).events;
    assert.equal(saved.length,1);
    const result = mergeEventRecords(saved,[conflict]);
    assert.equal(result.events.length,2);
    assert.deepEqual(result.events.find(item => item.id === first.id).eventAliasIds.toSorted(),[first.id,missing.id].toSorted());
});

test("an editorial lead-in retains a specific joint exhibition name after its quoted work", async () => {
    const {sameEventEdition} = await records;
    for (const [work,label] of [["墨潮季記","書頁漫遊"],["砂原航跡","時光收藏屋"]]) {
        const original = edition("renamed-81",`《${work}》${label}快閃店 1/15 進駐華山`);
        const long = edition("renamed-97",`讀者期待的書本天堂 《${work}》《${label}》快閃店 1/15–2/2 進駐華山`);
        assert.equal(sameEventEdition(original,long),true);
        assert.equal(sameEventEdition(original,{...long,title:long.title.replace(" ","!")}),true);
        assert.equal(sameEventEdition(original, { ...long,title:`獨家風格 《${work}》《展間遊戲祭》快閃店 1/15–2/2 進駐華山` }),false);
    }
});

test("the archived edition preserves a disappeared story and resolves its old ID on refresh", async () => {
    const {reconcileEventCatalog} = await updater;
    const {dateFromKey} = await dates;
    const first = edition("archival-original","「潮汐旅行聯展」開始售票");
    const later = edition("archival-later","「潮汐旅行聯展」開幕圖輯");
    const now = new Date("2027-02-03T03:00:00Z");
    const archived = reconcileEventCatalog({events:[first,later],archive:[]},[],dateFromKey("2027-02-03"),now);
    assert.deepEqual(archived.events,[]);
    assert.equal(archived.archive.length,1);
    assert.equal(archived.archive[0].eventStatus,"expired");
    const before = archived.archive[0];
    const refreshed = reconcileEventCatalog({events:[],archive:archived.archive},[first],dateFromKey("2027-02-04"),new Date("2027-02-04T03:00:00Z"));
    assert.equal(refreshed.archive.length,1);
    assert.equal(refreshed.archive[0].id,before.id);
    assert.deepEqual(refreshed.archive[0].eventAliasIds,before.eventAliasIds);
    assert.deepEqual(refreshed.archive[0].eventSources.map(item => item.id).toSorted(),[first.id,later.id].toSorted());
});

test("legacy preferences project onto a group without deleting originals and a newer explicit action wins per field", () => {
    const group = { id:"canonical", eventAliasIds:["alias-want","alias-going","alias-visited","alias-hidden","canonical"] };
    const preferences = {
        "alias-want":{ state:"want",dismissed:false }, "alias-going":{ state:"going" },
        "alias-visited":{ state:"visited" }, "alias-hidden":{ dismissed:true }
    };
    const original = structuredClone(preferences);
    assert.deepEqual(V.activityPreference(group,preferences),{ state:"visited",dismissed:true });
    assert.deepEqual(V.activityPreference(group,{ "alias-want":preferences["alias-want"],"alias-going":preferences["alias-going"] }),{ state:"going",dismissed:false });
    assert.deepEqual(V.activityPreference(group,{ "alias-want":preferences["alias-want"] }),{ state:"want",dismissed:false });
    assert.deepEqual(preferences,original);
    preferences.canonical = { state:"want", activityChangedAt:{ state:"2026-12-22T05:00:00Z" } };
    assert.deepEqual(V.activityPreference(group,preferences),{ state:"want",dismissed:true });
    preferences["alias-going"].activityChangedAt = { state:"2026-12-23T05:00:00Z" };
    assert.deepEqual(V.activityPreference(group,preferences),{ state:"going",dismissed:true });
    preferences.canonical.dismissed = false;
    preferences.canonical.activityChangedAt.dismissed = "2026-12-24T05:00:00Z";
    assert.deepEqual(V.activityPreference(group,preferences),{ state:"going",dismissed:false });
    const overrides = { "alias-visited":{ title:"以前手動修正",venue:"修正的場館" },canonical:{ title:"新手動修正",eventEndDate:null } };
    const stored = structuredClone(overrides);
    assert.deepEqual(V.activityDisplayOverride(group,overrides),{ title:"新手動修正",eventEndDate:null,venue:"修正的場館" });
    assert.deepEqual(overrides,stored);
});

test("runtime binds explicit catalog aliases but ignores similar ungrouped dates and competing source IDs", () => {
    const a = edition("browser-a","「潮汐旅行聯展」");
    const b = edition("browser-b","「潮汐旅行聯展」");
    assert.equal(V.mergeActivityRows([a,b]).length,2);
    const group = { ...b,eventAliasIds:[a.id,b.id],eventSources:[a,b] };
    for (const rows of [[a,b,group],[group,b,a]]) {
        const [merged] = V.mergeActivityRows(rows);
        assert.equal(V.mergeActivityRows(rows).length,1);
        assert.equal(merged.id,b.id);
        assert.deepEqual(V.activityRecordIds(merged),[b.id,a.id]);
        assert.deepEqual(V.activitySourceLinks(merged).map(source=>source.url).toSorted(),[a.url,b.url].toSorted());
    }
    const morning = { ...a, url:"https://venue.example/details?event=1&session=1" };
    const evening = { ...b, url:"https://venue.example/details?event=1&session=2" };
    assert.equal(V.mergeActivityRows([morning,evening]).length,2);
});

test("a shared ticket URL retains verified distinct occurrences and still permits a correction to the same source ID", async () => {
    const {mergeEventRecords} = await records;
    for (const groupName of ["遠海地圖展","研墨旅行紀事"]) {
        const url = "https://boxoffice.example/ticket/whole-tour";
        const title = `「${groupName}」活動資訊`;
        const verified = {kind:"verified",role:"event",text:"單場報名資料",url};
        const first = { ...edition("ticket-original",title),url,dateEvidence:verified,sessionTimes:["10:00"] };
        for (const variation of [
            { locations:["高雄"] }, { venue:"華山1914 東 2 館" , address:"台北市合成路2號" },
            { eventStartDate:"2027-01-16" }, { sessionTimes:["16:00"] },
            { title:`「${groupName}」下午 16:00 場次`,sessionTimes:[] }
        ]) {
            const different = { ...first,id:"ticket-other",...variation };
            if (variation.venue) first.address = "台北市合成路1號";
            assert.equal(mergeEventRecords([first],[different]).events.length,2,JSON.stringify(variation));
            assert.equal(V.mergeActivityRows([first,different]).length,2,JSON.stringify(variation));
        }
        const corrected = { ...first,eventStartDate:"2027-01-17",sessionTimes:["11:00"],lastSeenAt:"2026-12-21T08:00:00Z" };
        const [updated] = mergeEventRecords([first],[corrected]).events;
        const [onScreen] = V.mergeActivityRows([first,corrected]);
        assert.deepEqual([updated.id,updated.eventStartDate,onScreen.id,onScreen.eventStartDate],
            [first.id,"2027-01-17",first.id,"2027-01-17"]);
        const legacy = { ...first,id:"legacy-old-ticket",eventStartDate:"2027-01-08",sessionTimes:[],dateEvidence:undefined };
        assert.deepEqual(mergeEventRecords([legacy],[corrected]).events.map(row=>row.id),[legacy.id]);
        assert.deepEqual(V.mergeActivityRows([legacy,corrected]).map(row=>row.id),[legacy.id]);
    }
});

test("shared ticket links do not erase explicitly different names or discovered cities", async () => {
    const {mergeEventRecords,sameEventEdition} = await records;
    for (const [aId,bId,aName,bName] of [
        ["paper-193","gallery-193","天然紙路藝術節","無聲映像文化展"],
        ["echo-762","horizon-762","湖濱季風展演","海線走讀博覽會"]
    ]) {
        const a = { ...edition(aId,`「${aName}」活動公告`), eventName:aName };
        const named = { ...a,id:bId,eventName:bName };
        const quoted = { ...a,id:bId,title:`「${bName}」活動公告`,eventName:undefined };
        const discovery = { ...a,dateEvidence:{kind:"discovery",role:"event"} };
        const otherCity = { ...discovery,id:bId,locations:["高雄市"] };
        for (const [first,second] of [[a,named],[{...a,eventName:undefined},quoted],[discovery,otherCity]]) {
            assert.equal(sameEventEdition(first,second),false);
            for (const [left,right] of [[first,second],[second,first]]) {
                assert.equal(mergeEventRecords([left],[right]).events.length,2);
                assert.equal(V.mergeActivityRows([left,right]).length,2);
            }
        }
        const syndicated = { ...a,id:bId,title:`現場新聞：「${aName}」完整資訊`,locations:["臺北市"] };
        assert.equal(mergeEventRecords([a],[syndicated]).events.length,1);
        assert.equal(V.mergeActivityRows([a,syndicated]).length,1);
        const revision = { ...named,id:a.id,locations:["高雄"],lastSeenAt:"2026-12-24T10:00:00Z" };
        assert.deepEqual(mergeEventRecords([a],[revision]).events.map(row=>[row.id,row.eventName,row.locations]),[[a.id,bName,["高雄"]]]);
        assert.deepEqual(V.mergeActivityRows([a,revision]).map(row=>[row.id,row.eventName,row.locations]),[[a.id,bName,["高雄"]]]);
    }
});

test("a stored alias proves only the source URL recorded for that exact member", () => {
    const a = edition("alias-proof-a","「潮汐旅行聯展」");
    const b = edition("alias-proof-b","「潮汐旅行聯展」媒體現場");
    const group = {...a,eventAliasIds:[a.id,b.id],eventSources:[a,b],alternateSourceUrls:[b.url]};
    assert.equal(V.activitySourceIdentityProof(group,{...b,url:`${b.url}?utm_source=rss#heading`}),true);
    assert.equal(V.activitySourceIdentityProof(group,{...b,url:"https://redirect.example/article",alternateSourceUrls:[b.url]}),true);
    assert.equal(V.activitySourceIdentityProof(group,{...b,url:a.url}),false);
    assert.equal(V.activitySourceIdentityProof(group,{...b,url:"https://other.example/unrelated"}),false);
    assert.equal(V.activitySourceIdentityProof(group,{...b,id:"unknown-member"}),false);
});
