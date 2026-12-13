"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const dateModule = import("../scripts/event-dates.mjs");
const recordsModule = import("../scripts/event-records.mjs");
const updaterModule = import("../scripts/update-events.mjs");
const searchModule = import("../scripts/search-anime-events.mjs");

function articleHtml(url, title, summary, body) {
    return `<meta property="og:url" content="${url}"><meta property="og:title" content="${title}">`
        + `<meta property="og:description" content="${summary}"><meta property="og:site_name" content="活動新聞">${body}`;
}

test("activity dates distinguish the exhibition from preorder and registration windows", async () => {
    const { extractEventDates } = await dateModule;
    const title = "週末動畫展10/29中午預售 12/25華山開展規劃限定特典";
    assert.equal(extractEventDates(title, "2026-10-29T01:30:00Z").startDate, "2026-12-25");
    const fromAnnouncement = extractEventDates(
        "展覽日期｜2026/12/25（五）10:00 ~ 2027.04.06，預售期間 2026.10.29～2026.12.24",
        "2026-11-10"
    );
    assert.deepEqual([fromAnnouncement.startDate, fromAnnouncement.endDate], ["2026-12-25", "2027-04-06"]);
    const concert = extractEventDates("預售票 12 月 10 日至 12 月 25 日，音樂會 2027 年 2 月 6 日在台北演出", "2026-12-01");
    assert.deepEqual([concert.startDate, concert.endDate], ["2027-02-06", null]);
    const ticketOnly = extractEventDates("簽名會：12/20 至 12/24 開放報名。", "2026-12-08");
    assert.deepEqual([ticketOnly.startDate, ticketOnly.endDate, ticketOnly.dateConfidence], [null, null, "unknown"]);
});

test("activity dates honor Taiwan midnight, consecutive dates and the new year", async () => {
    const { extractEventDates } = await dateModule;
    for (const [text, published, start, end] of [
        ["即日起至 12/23", "2026-11-05T18:00:00Z", "2026-11-06", "2026-12-23"],
        ["2026年12月30日至1月5日台北展出", "2026-12-20", "2026-12-30", "2027-01-05"],
        ["12 月 26、27 日一連兩天登場", "2026-12-01", "2026-12-26", "2026-12-27"],
        ["1/9、1/10 登上大巨蛋", "2026-12-14", "2027-01-09", "2027-01-10"],
        ["展覽將持續至 8 月 20 日為止", "2026-08-06", null, "2026-08-20"],
        ["展覽 2026-02-30 至 2026-03-01", "2026-02-01", null, null],
        ["今天起展出", null, null, null]
    ]) {
        const actual = extractEventDates(text, published);
        assert.deepEqual([actual.startDate, actual.endDate], [start, end], text);
    }
});

test("activity end, ticket phases, retrospective reporting and publication are separate dates", async () => {
    const { extractActivityDates } = await dateModule;
    const publishedAt = "2026-11-27T04:57:57Z";
    for (const [title, summary, body, expected] of [
        ["台北巡展開幕", "活動將會持續至 12 月 6 日(日)", "", [null,"2026-12-06","closing",false]],
        ["台北巡展開幕", "活動將會持續至 12 月 6 日", "活動日期：2026 年 11 月 28 日（六）～12 月 6 日（日）", ["2026-11-28","2026-12-06","event",false]],
        ["台北巡展新消息", "抽籤登記活動將持續至 12/25。活動日期未定。", "", [null,null,undefined,false]],
        ["台北巡展資訊今日發布", "原作於 2019/10/23 完成，活動時間會另行公布。", "", [null,null,undefined,false]],
        ["大型展會入場再破紀錄，明年計畫推出快閃店", "本屆展覽於 12/06 在台北會場圓滿落幕，線上特賣持續至 12/15。", "", [null,"2026-12-06","closing",true]],
        ["大型展會將於年底舉行", "上屆曾於 11/02 在台北圓滿落幕。", "活動日期：12/24–12/28", ["2026-12-24","2026-12-28","event",false]],
        ["百貨展覽 12/14～1/4 北區商場信義分店二館限時開張", "", "", ["2026-12-14","2027-01-04","event",false]],
        ["動漫快閃展覽 12/18 進駐台北園區", "", "", ["2026-12-18",null,"event",false]],
        ["紙月快閃展登場", "活動期間為2026年12月4日至12月20日，每日開館。",
            "12月4日至12月8日將展出序章，12月9日至12月17日將輪替展出剪影。", ["2026-12-04","2026-12-20","event",false]],
        ["北區紙橋巡展", "", "展期是2026年12月6日至12月24日，首次展出。\n12月6日至12月10日將展出限時主題。",
            ["2026-12-06","2026-12-24","event",false]],
        ["紙月快閃展公布新資訊", "12/04至12/08將展出序章，12/09至12/17將輪替展出剪影。總活動期間未公布。",
            "", [null,null,undefined,false]],
        ["紙橋週末展", "制服立牌展示活動期間為 2027/01/04–01/08。總活動期間未公布。",
            "", [null,null,undefined,false]],
        ["流光劇場特展", "特典展示活動期間為 2027/01/06–01/10。完整展期尚未公告。",
            "", [null,null,undefined,false]],
        ["紙橋週末展", "整體活動期間為 2027/01/04–01/20。",
            "制服立牌展示活動期間為 2027/01/04–01/08。", ["2027-01-04","2027-01-20","event",false]],
        ["流光劇場特展", "活動期間為 2027/01/03–01/27。",
            "特典展示活動期間為 2027/01/06–01/10。", ["2027-01-03","2027-01-27","event",false]],
        ["紙月快閃展票務公告", "預售活動期間為 2026/12/08–12/10。展覽日期另行公布。",
            "", [null,null,undefined,false]],
        ["紙月快閃展公布入場統計", "已於12/04在台北花博落幕。票券登記活動期間為 12/07至12/10。",
            "", [null,"2026-12-04","closing",true]],
        ["預售票 12/16～12/19 北區商場信義分店展覽前先行登記", "活動日待公告。", "", [null,null,undefined,false]],
        ["巡迴展覽公告", "", "台北站\n活動日期：12/12–12/13\n海外站\n活動日期：12/22–12/23", [null,null,undefined,false]]
    ]) {
        const dates = extractActivityDates({ title, summary, body, publishedAt });
        assert.deepEqual([dates.startDate,dates.endDate,dates.role,Boolean(dates.retrospective)],expected,title);
    }
});

test("a venue announcement is undated and a dated closure remains a retrospective after renaming", async () => {
    const { extractActivityDates } = await dateModule;
    const { reparseStoredEvent, reconcileEventCatalog } = await updaterModule;
    const { taiwanToday } = await dateModule;
    const now = new Date("2026-12-17T10:00:00Z");
    for (const fixture of [
        { id:"new-8110", title:"沙丘航海動畫展", announcement:"12/10", open:"12/29", closed:"12月4日", expectedEnd:"2026-12-04" },
        { id:"new-9930", title:"彩雲鐵道動漫展", announcement:"12/12", open:"12/27", closed:"12月7日", expectedEnd:"2026-12-07" }
    ]) {
        const { id, title, announcement, open, closed, expectedEnd } = fixture;
        const baseline = { id,title,type:"展覽",publishedAt:"2026-12-16T04:00:00Z",eventStartDate:"2026-12-10" };
        const discovery = { ...baseline, summary:`將在台北花博舉辦，${announcement} 公開展出地點，確切活動日期另行公布。` };
        assert.equal(extractActivityDates(discovery).startDate, null, id);
        assert.equal(reparseStoredEvent(discovery).dateEvidence.kind, "unknown", id);
        const explicit = { ...baseline, summary:`宣布 ${open} 於台北花博開展，${announcement} 公開展出地點。` };
        assert.equal(extractActivityDates(explicit).startDate,`2026-${open.replace("/","-")}`,id);

        const report = { ...baseline, summary:`展覽公布入場統計，已於${closed}在台北花博落幕，預計明年再開新活動。` };
        const result = reconcileEventCatalog({ events:[report],archive:[] },[],taiwanToday(now),now);
        assert.equal(result.events.length,0,id);
        const [archived] = result.archive;
        assert.deepEqual([archived.id,archived.type,archived.eventStatus,archived.eventStartDate,archived.eventEndDate],
            [id,"活動回顧","expired",null,expectedEnd]);

        const prior = extractActivityDates({ ...baseline, summary:`上屆展覽在台北花博，已於${closed}落幕。`, body:`活動日期：${open} 至 1/7` });
        const future = extractActivityDates({ ...baseline, summary:`本屆展覽在台北花博，預計 ${open} 落幕。` });
        assert.equal(prior.retrospective,undefined,id);
        assert.equal(future.retrospective,undefined,id);
        assert.equal(future.endDate,`2026-${open.replace("/","-")}`,id);
    }
});

test("scheduled ingestion reads canonical article body and preserves the same ID when archiving a corrected occurrence", async () => {
    const { extractEventArticle, evaluateArticle, reconcileEventCatalog } = await updaterModule;
    const { taiwanToday } = await dateModule;
    const url = "https://gnn.gamer.com.tw/detail.php?sn=123456";
    const title = "合成作品紀念展於高雄開展 活動將持續至 8 月 20 日為止";
    const summary = "紀念展自即日起於高雄夢時代舉行至 8 月 20 日為止。";
    const html = articleHtml(url,title,summary,
        '<div class="GN-lbox3B"><div><p>展覽已經開展。</p></div><div>日期：2026 年 8 月 5 日（水）～8 月 20 日（木）</div></div>'
        + '<div>日期：2026/12/05–2026/12/26</div>');
    const stored = { id:"fixture", title, summary, url, type:"展覽", publishedAt:"2026-08-07T03:05:00Z",
        source:"巴哈姆特 GNN", eventStartDate:"2026-08-20", eventStatus:"ongoing-unconfirmed" };
    const now = new Date("2026-12-13T10:00:00Z");
    const article = extractEventArticle(html, stored);
    const verified = evaluateArticle(article, taiwanToday(now));
    assert.equal(verified.publisherVerification.role,"media");
    assert.deepEqual([verified.eventStartDate,verified.eventEndDate,verified.eventStatus], ["2026-08-05","2026-08-20","expired"]);
    assert.equal(verified.dateEvidence.kind,"verified");
    assert.equal(verified.dateEvidence.url,url);
    assert.match(verified.dateEvidence.text,/日期/);
    const merged = reconcileEventCatalog({ events:[stored], archive:[] },[verified],taiwanToday(now),now);
    assert.equal(merged.events.length,0);
    assert.equal(merged.archive[0].id,"fixture");
    assert.equal(merged.archive[0].eventStartDate,"2026-08-05");

    const recapTitle = "大型展會入場再破紀錄，明年計畫推出快閃店";
    const recapSummary = "本屆展覽於 12/06 在台北會場圓滿落幕，線上特賣持續至 12/15。";
    const recap = extractEventArticle(articleHtml(url,recapTitle,recapSummary,`<article><p>${recapSummary}</p></article>`),
        { ...stored, publishedAt:"2026-12-09" });
    const historical = evaluateArticle(recap,taiwanToday(now));
    assert.deepEqual([historical.type,historical.eventStatus,historical.eventStartDate,historical.eventEndDate],
        ["活動回顧","expired",null,"2026-12-06"]);
});

test("scheduled and live RSS identify discovery separately from media and verified organizers", async () => {
    const { extractEventArticle, parseGenericRss } = await updaterModule;
    const { parseSearchRss, evaluateSearchCandidate } = await searchModule;
    const { eventSourceFields } = await recordsModule;
    const wrapper = "https://news.google.com/rss/articles/fixture";
    const unknown = `<rss><item><title>台北華山合成作品展覽</title><link>${wrapper}</link>`
        + "<description>近日即將登場，活動日期另行公告。</description></item></rss>";
    const tag = '<source url="https://press.example.tw/">活動快訊</source>';
    const declared = unknown.replace("</item>",`${tag}</item>`);
    const first = parseGenericRss(unknown,"Google News－官方主辦單位")[0];
    assert.deepEqual(eventSourceFields(first),{ source:"", articleProvider:null, publisherVerification:null });
    const document = parseSearchRss(declared,"Google News","合成作品")[0];
    document.publishedAt = new Date().toISOString();
    const candidate = evaluateSearchCandidate(document,["合成作品"]);
    assert.equal(candidate.discoverySource,"即時搜尋：Google News");
    assert.equal(candidate.source,"活動快訊");
    assert.deepEqual(candidate.articleProvider,{ name:"活動快訊",url:"https://press.example.tw/" });
    assert.equal(candidate.publisherVerification,null);
    assert.deepEqual(candidate.dateEvidence,{ kind:"unknown" });

    const trusted = "https://www.goodsmile.com/zh/event/999999";
    const body = "<main><h3>活動資訊</h3><h5>日期</h5><p>2026/12/23～2027/01/03</p></main>";
    const html = articleHtml(trusted,document.title,"活動日期請見下方",body);
    const official = extractEventArticle(html,document,trusted);
    assert.deepEqual(official.publisherVerification,{ method:"organizer-page",role:"organizer",publisher:"Good Smile Company",url:trusted });
    for (const url of [wrapper,"https://www.goodsmile.com.evil.example/zh/event/999999","https://www.goodsmile.com/zh/event"]) {
        assert.equal(extractEventArticle(html,document,url).publisherVerification,null,url);
    }
    assert.equal(extractEventArticle(html.replace("日期</h5>","取貨日期</h5>"),document,trusted).publisherVerification,null);
    const media = "https://press.example.tw/entries/123";
    const report = articleHtml(media,document.title,"活動日期請見下方","<article><p>活動日期：2026/12/23～2027/01/03</p></article>");
    assert.equal(extractEventArticle(report,document,media).publisherVerification.role,"media");
});

test("publisher index retrieves distinct articles and requires the listed original before confirming a popup", async () => {
    const { extractEventArticle, evaluateArticle, parsePublisherActivityIndex, reconcileEventCatalog, verifiedEventStreetAddress } = await updaterModule;
    const { evaluateSearchCandidate } = await searchModule;
    const url = "https://www.moelong.com/moelongnews/archives/560123";
    const second = "https://www.moelong.com/moelongnews/archives/560321";
    const title = "《紙月旅人》新竹快閃店";
    const html = `<a href="${url}" rel="bookmark"><strong>${title}</strong></a>`
        + `<a href="${url}/?utm_source=browse" rel="bookmark">同一原文</a>`
        + `<a href="/moelongnews/archives/560321" rel="bookmark">《紙舟手帳》新竹快閃店</a>`
        + `<a href="${second}0">非文章卡</a>`
        + '<a href="https://example.test/moelongnews/archives/560456" rel="bookmark">外部廣告</a>'
        + '<a href="/moelongnews/archives/category/event-info" rel="bookmark">文章分類</a>';
    const listed = parsePublisherActivityIndex(html);
    assert.deepEqual(listed.map(item => [item.title,item.url,item.discoveryUrl]),[
        [title,url,url],["《紙舟手帳》新竹快閃店",second,second]
    ]);
    assert.equal(parsePublisherActivityIndex(html.replace(title,"新名稱"))[0].id,listed[0].id);

    const now = new Date();
    const year = now.getUTCFullYear() + 1;
    const makeArticle = (index, htmlUrl = index.url) => {
        const summary = "主辦展出輪替場景，資訊見本文。";
        const body = `<article><p>活動期間為 ${year} 年 1 月 4 日至 1 月 20 日。</p>`
            + '<p>1 月 4 日至 1 月 8 日將展出序章圖像。</p>'
            + '<p>活動地點：新竹市東區中正路 18 號 2 樓</p></article>';
        return extractEventArticle(articleHtml(htmlUrl,index.title,summary,body),
            {...index,publishedAt:now.toISOString()},htmlUrl);
    };
    const firstArticle = makeArticle(listed[0]);
    const nextArticle = makeArticle(listed[1]);
    const first = evaluateArticle(firstArticle,now);
    assert.equal(first.publisherVerification.role,"media");
    assert.equal(first.dateEvidence.kind,"verified");
    assert.deepEqual([first.eventStartDate,first.eventEndDate,first.address],
        [`${year}-01-04`,`${year}-01-20`,"新竹市東區中正路18號2樓"]);
    assert.equal(evaluateSearchCandidate(firstArticle,["紙月旅人"]).address,first.address);
    assert.equal(evaluateSearchCandidate(firstArticle,["紙舟手帳"]),null);
    assert.equal(evaluateSearchCandidate(listed[0],["紙月旅人"]),null);
    const redirected = makeArticle(listed[0], second);
    assert.equal(redirected.publisherVerification,null);
    assert.equal(evaluateArticle(redirected,now),null);
    assert.equal(verifiedEventStreetAddress("地址：新竹市東區中正路18號\n地址：台北市大安區信義路19號"),undefined);
    const carried = reconcileEventCatalog({events:[first],archive:[]},[
        evaluateArticle(nextArticle,now),{...first,title:"《紙月旅人》新竹快閃店新消息"}
    ],now,now);
    assert.deepEqual(new Set(carried.events.map(event=>event.id)),new Set(listed.map(item=>item.id)));
});

test("newer discovery-only articles cannot overwrite or inherit verified dates across syndicated links", async () => {
    const { mergeEventRecords } = await recordsModule;
    const original = "https://organizer.example.tw/announcement/123";
    const dates = { kind:"verified",url:original,text:"活動日期：2026/12/23～2027/01/03",role:"event" };
    const first = { id:"same",title:"台北華山合成作品展覽",url:original,eventStartDate:"2026-12-23",eventEndDate:"2027-01-03",
        dateEvidence:dates,lastSeenAt:"2026-11-10T00:00:00.000Z" };
    const mirror = { id:"syndicated",title:first.title,url:"https://press.example.tw/entries/123",alternateSourceUrls:[original],
        eventStartDate:"2026-11-03",eventEndDate:"2026-11-04",lastSeenAt:"2026-11-12T00:00:00.000Z",
        dateEvidence:{ kind:"discovery", text:"活動日期：11/3 至 11/4", role:"event" } };
    for (const [existing, found] of [[first,mirror],[mirror,first]]) {
        const [result] = mergeEventRecords([existing],[found]).events;
        assert.deepEqual([result.url,result.eventStartDate,result.eventEndDate,result.dateEvidence],[original,"2026-12-23","2027-01-03",dates]);
    }
});

test("keep different physical occurrences and preserve the existing event ID when matching a syndicated report", async () => {
    const { mergeEventRecords } = await recordsModule;
    const first = {
        id:"gnn-1", title:"《新合成作品》動畫特展", url:"https://gnn.gamer.com.tw/detail.php?sn=1",
        type:"展覽", locations:["台北"], venue:"台北場館甲", eventStartDate:"2027-01-15",
        publishedAt:"2026-12-01", workTitles:["新合成作品"]
    };
    const second = { ...first, id:"gnn-2", url:"https://gnn.gamer.com.tw/detail.php?sn=2", eventStartDate:"2027-03-15" };
    const third = { ...first, id:"gnn-3", url:"https://gnn.gamer.com.tw/detail.php?sn=3", venue:"台北場館乙" };
    const mirror = { ...first, id:"other-site", url:"https://news.example.org/event/42", eventEndDate:"2027-02-02", publishedAt:"2026-12-08" };
    const { events, added } = mergeEventRecords([first, second], [third, mirror]);
    assert.equal(added, 1);
    assert.deepEqual(events.map(row => row.id), ["gnn-1","gnn-2","gnn-3"]);
    assert.equal(events[0].eventEndDate, "2027-02-02");
    const tracked = { ...second, id:"tracking-copy", url:second.url + "&utm_source=news#article" };
    assert.deepEqual(mergeEventRecords([second], [tracked]).events.map(row => row.id), ["gnn-2"]);
    const separateArticle = { ...first, id:"gnn-4", url:"https://gnn.gamer.com.tw/detail.php?sn=4" };
    assert.deepEqual(mergeEventRecords([first], [separateArticle]).events.map(row => row.id), ["gnn-1","gnn-4"]);
    for (const [existing, found] of [[[first], [mirror,separateArticle]], [[mirror], [first,separateArticle]]]) {
        const merged = mergeEventRecords(existing, found);
        assert.equal(merged.events.length, 2);
        assert.equal(merged.events[0].alternateSourceUrls.length, 1);
        assert.equal(merged.events[1].id, "gnn-4");
    }
    const revived = mergeEventRecords([], [mirror], [{ ...first, eventStatus:"expired", archivedAt:"2026-12-08" }]);
    assert.deepEqual(revived.events.map(row => row.id), ["gnn-1"]);
    assert.equal(revived.events[0].archivedAt, undefined);
    assert.equal(revived.added, 0);
});

test("a Taiwan audience does not turn a foreign venue into a Taiwan activity", async () => {
    const { eventLocationEvidence } = await updaterModule;
    assert.deepEqual(eventLocationEvidence("特展東京站開幕，台灣粉絲可赴日參觀"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台灣粉絲期待星海主題展", "這次實體場唯一地點為日本東京新宿，台灣沒有開設場次。"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台北的粉絲期待星海主題展", "這次實體場唯一地點為日本東京新宿，台灣沒有開設場次。"), { locations:[], foreignOnly:true, hasTaiwan:false });
    assert.deepEqual(eventLocationEvidence("台北京站限定快閃店"), { locations:["台北"], foreignOnly:false, hasTaiwan:true });
    assert.deepEqual(eventLocationEvidence("日本動畫台灣站特展"), { locations:[], foreignOnly:false, hasTaiwan:true });
    assert.deepEqual(eventLocationEvidence("日本動畫台北粉絲期待", "巡迴此前在日本東京舉辦，本次在台北華山展出。"), { locations:["台北"], foreignOnly:false, hasTaiwan:true });
});

test("revive a corrected archived activity under its original ID with the real event day", async () => {
    const { mergeEventRecords } = await recordsModule;
    const { reconcileEventCatalog } = await updaterModule;
    const { dateFromKey } = await dateModule;
    const archived = { id:"original", title:"星海旅程演唱會", type:"舞台／演出",
        eventStartDate:"2026-12-10", eventEndDate:"2026-12-25", eventStatus:"expired",
        archivedAt:"2026-12-26", url:"https://venue.example/concert" };
    const corrected = { ...archived, id:"another-source-id", eventStartDate:"2027-02-06", eventEndDate:null,
        eventStatus:"upcoming", archivedAt:undefined, lastSeenAt:"2027-01-10T06:00:00Z" };
    const today = dateFromKey("2027-01-10");
    const scheduled = reconcileEventCatalog({ events:[], archive:[archived] }, [corrected], today, new Date("2027-01-10T06:00:00Z"));
    assert.deepEqual(scheduled.events.map(row => [row.id,row.eventStartDate,row.eventEndDate,row.eventStatus]), [["original","2027-02-06",null,"upcoming"]]);
    assert.deepEqual(scheduled.archive, []);
    assert.deepEqual(scheduled.newEvents, []);
    const immediate = mergeEventRecords([], [corrected], [archived]);
    assert.equal(immediate.events[0].id, "original");
    assert.equal(immediate.events[0].eventStartDate, "2027-02-06");
    assert.equal(immediate.added, 0);
    assert.deepEqual(immediate.resolvedIds, ["original"]);
});

test("reconcile carried rows on the Taiwan calendar and retain IDs, history and the previous snapshot on feed failure", async () => {
    const { reconcileEventCatalog, readExistingData, eventFailureSnapshot } = await updaterModule;
    const { dateFromKey } = await dateModule;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "anime-events-test-"));
    const file = path.join(dir, "events.json");
    try {
        const old = {
            meta:{ lastSuccessfulUpdateAt:"2026-12-07T10:00:00Z" },
            events:[
                { id:"carried", title:"合成展覽", summary:"展期：2026/12/01～2026/12/21", type:"展覽", publishedAt:"2026-11-20", eventStartDate:"2026-12-01", eventEndDate:"2026-12-21", eventStatus:"upcoming" },
                { id:"expired", title:"一日簽名會", summary:"活動日期：2026/11/28～2026/11/28", type:"簽名會", publishedAt:"2026-11-24", eventStartDate:"2026-11-28", eventEndDate:"2026-11-28" },
                { id:"unproven", title:"尚未公布展期的活動", publishedAt:"2026-11-28", eventStartDate:"2026-12-06", eventEndDate:"2026-12-14", eventStatus:"ongoing" },
                { id:"ticket", title:"活動展覽10/29中午預售 12/25華山開展", type:"展覽", publishedAt:"2026-10-29", eventStartDate:"2026-10-29", dateSource:"10/29" }
            ],
            archive:[{ id:"already-archived", archivedAt:"2026-10-12", eventEndDate:"2026-10-12", eventStatus:"expired" }]
        };
        await fs.writeFile(file, JSON.stringify(old));
        const loaded = await readExistingData(file);
        const now = new Date("2026-12-09T08:00:00Z");
        const failed = eventFailureSnapshot(loaded, now, [{ source:"fixture", error:"unavailable" }]);
        assert.deepEqual(failed.archive, old.archive);
        assert.deepEqual(failed.events, old.events);
        assert.equal(failed.meta.lastSuccessfulUpdateAt, old.meta.lastSuccessfulUpdateAt);
        const result = reconcileEventCatalog(loaded, [], dateFromKey("2026-12-09"), now);
        assert.deepEqual(result.events.map(row => [row.id,row.eventStatus,row.eventStartDate]), [
            ["carried","ongoing","2026-12-01"], ["ticket","upcoming","2026-12-25"], ["unproven","date-unknown",null]
        ]);
        assert.deepEqual(result.archive.map(row => row.id), ["expired","already-archived"]);
        assert.equal(result.newEvents.length, 0);
    } finally {
        await fs.unlink(file);
        await fs.rmdir(dir);
    }
});
