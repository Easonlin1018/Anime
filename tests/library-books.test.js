"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Books = require("../releases/series-storage-integration-46/library-books.js");

const tw = "9786264453592";
const jp = "9784074618767";
const apothecary = { id:"test-apothecary-16", key:"novel:Q48751907", title:"藥師少女的獨語", region:"TW", edition:"一般版", volume:16 };

test("ISBN-13, ISBN-10 and full-width keyboard input resolve to a single Bookland identifier", () => {
    assert.equal(Books.isbn13("９７８－６２６－４４５－３５９－２"),tw);
    assert.equal(Books.isbn13("4-07-461876-1"),jp);
    assert.equal(Books.isbn13("080442957X"),"9780804429573");
    assert.equal(Books.isbn13("9784074618768"),"");
    assert.equal(Books.isbn13("4711289629771"),""); // Publisher's Taiwan special-edition EAN is not ISBN.
    assert.equal(Books.isbn13("9790000000001"),""); // ISMN, not ISBN.
    assert.equal(Books.isbn13("titles 9786264453592"),"");
});

function fixtureTable() {
    const cell = (text,attrs = {}) => ({text,hints:[],rowSpan:1,colSpan:1,...attrs});
    return { edition:"一般版",rows:[
        [cell("冊數",{rowSpan:2}),cell("主婦之友社",{colSpan:2,hints:["日本"]}),cell("台灣角川",{colSpan:2,hints:["臺灣地區"]}),cell("岭南美術出版社",{colSpan:2,hints:["中國大陸"]})],
        [cell("發售日期"),cell("ISBN"),cell("發售日期"),cell("ISBN / EAN"),cell("發售日期"),cell("ISBN")],
        [cell("16",{rowSpan:2}),cell("2025年5月30日",{rowSpan:2}),cell("ISBN 978-4-07-461876-7",{rowSpan:2}),
            cell("2026年4月7日"),cell("實體書:ISBN 978-626-445-359-2\n實體特裝:ISBN 471-128-962-977-1"),cell(""),cell("")],
        [cell(""),cell("EPUB:ISBN 978-626-378-615-8"),cell(""),cell("")]
    ] };
}

test("an exact historical publisher-table snapshot separates Taiwan print from Japan and other formats", () => {
    const property = {html:"table",qid:"Q48751907",revision:96107315};
    const payload = {parse:{text:property.html,properties:{wikibase_item:property.qid},revid:property.revision}};
    const catalog = Books.parsePublicationResponse(payload,{qid:property.qid,kind:"novel"},{readTables:() => [fixtureTable()],now:1});
    assert.deepEqual(catalog.rows.map(row => [row.region,row.volume,row.date,row.isbn,row.format]),[
        ["JP",16,"2025-05-30",jp,"unknown"],["TW",16,"2026-04-07",tw,"paper"]
    ]);
    assert.equal(catalog.revision,96107315);
    assert.equal(Books.parsePublicationResponse(payload,{qid:"Q385228",kind:"novel"},{readTables:() => [fixtureTable()]}),null);
    assert.equal(Books.preciseBookDate("2026年4月上旬"),"");
    assert.equal(Books.preciseBookDate("2026年2月29日"),"");
    assert.equal(Books.preciseBookDate("2026年4月7日（預定）"),"");
    const verify = Books.normalize({catalog:[catalog]});
    assert.deepEqual(verify.catalog,[catalog]);
});

test("ISBN lookup returns the exact saved Taiwan paperback without conflating the same Japanese volume", async () => {
    const state = {catalog:[{id:"Q48751907",qid:"Q48751907",kind:"novel",revision:96107315,checkedAt:1,
        rows:Books.publicationTable(fixtureTable())}]};
    const [book] = await Books.lookupISBN(tw,state);
    assert.equal(book.region,"TW");
    assert.equal(book.format,"paper");
    assert.equal(book.publisher,"台灣角川");
    assert.equal(book.url,"https://zh.wikipedia.org/w/index.php?oldid=96107315");
    assert.equal(book.source,"cached");
    assert.deepEqual(await Books.lookupISBN("9780000000002",state),[]);
});

test("a saved copy and chapter or page bookmark round-trip without touching the shelf", () => {
    const original = {copies:[{...apothecary,format:"paper",isbn:tw,cents:25000,purchasedOn:"2026-04-07"}],
        bookmarks:[{...apothecary,id:"page-1",position:"page",location:"39",note:"從這裡繼續"},
            {...apothecary,id:"chapter-1",position:"chapter",location:"終章",platform:"Readmoo 讀墨",url:"https://readmoo.com/"}],
        ranges:[{...apothecary,id:"range-16",through:16}]};
    const normalized = Books.normalize(original);
    assert.deepEqual(Books.normalize(JSON.parse(JSON.stringify(normalized))),normalized);
    assert.equal(normalized.bookmarks[1].location,"終章");
    assert.equal(normalized.copies[0].purchasedOn,"2026-04-07");
    assert.deepEqual(Books.monthlySpending(normalized.copies,"2026-04"),{count:1,cents:25000});
    assert.deepEqual(Books.monthlySpending(normalized.copies,"2026-05"),{count:0,cents:0});
    assert.equal(normalized.copies[0].isbn,tw);
    assert.equal(original.copies[0].platform,undefined);
    assert.throws(() => Books.normalize({copies:[{...original.copies[0],url:"javascript:alert(1)"}]}),/HTTPS/u);
    assert.throws(() => Books.normalize({copies:[{...original.copies[0],purchasedOn:"2026-02-30"}]}),/日期/u);
    assert.throws(() => Books.normalize({copies:[original.copies[0],original.copies[0]]}),/重複/u);
    assert.throws(() => Books.normalize({bookmarks:[{...original.bookmarks[0],location:"-1"}]}),/頁碼/u);
});

test("paper gaps do not count another language, a deluxe edition, or an ebook as the same copy", () => {
    const desired = {...apothecary,through:5};
    const copies = [
        {...apothecary,format:"paper",volume:1}, {...apothecary,format:"ebook",volume:2},
        {...apothecary,region:"JP",format:"paper",volume:3}, {...apothecary,edition:"愛藏版",format:"paper",volume:4}
    ];
    assert.deepEqual(Books.missingVolumes(desired,copies),[2,3,4,5]);
    assert.deepEqual(Books.missingVolumes(desired,copies,[1,4]),[4]);
});

test("publication watches distinguish official URL, relative release date, and personal reminder", () => {
    const source = "https://www.kadokawa.com.tw/products/4711289629771";
    const official = {...apothecary,source:"publisher",event:"release",date:"2026-04-03",url:source};
    const personal = {...apothecary,id:"own",source:"personal",event:"preorder",date:"2026-04-01"};
    const target = [{key:apothecary.key,title:apothecary.title}], now = Date.parse("2026-03-31T19:00:00+08:00");
    assert.deepEqual(Books.updates({watches:[official,personal]},target,now),[{
        id:"books:test-apothecary-16",key:apothecary.key,title:apothecary.title,date:"2026-04-03",url:source,
        text:"台灣繁中版・一般版・第 16 冊・發售提醒（手動核對出版社）"
    }]);
    assert.deepEqual(Books.updates({watches:[official]},target,Date.parse("2026-04-12T19:00:00+08:00")),[]);
    assert.deepEqual(Books.updates({watches:[]},target,now),[]); // An explicitly removed reminder does not return.
    assert.deepEqual(Books.updates({watches:[official]},[{...target[0],raw:{deletedAt:"2026-04-01"}}],now),[]);
    const productPages = ["https://www.ching-win.com.tw/product-detail/40125412","https://www.spp.com.tw/SalePage/Index/11193639"];
    for (const url of productPages) {
        const watch = {...official,url,event:"preorder"};
        assert.match(Books.updates({watches:[watch]},target,now)[0].text,/預購開始提醒/u);
        assert.throws(() => Books.normalize({watches:[{...watch,region:"JP"}]}),/出版社/u);
    }
    for (const bad of ["https://kadokawa.com.tw.invalid/products/test","https://www.kadokawa.com.tw/","https://www.kadokawa.co.jp/product/322604000563/",
        "https://www.ching-win.com.tw/aohuminews/","https://www.spp.com.tw/v2/Official/NewestSalePage/41817","https://www.tongli.com.tw/Search1.aspx?Page=1"]) {
        assert.throws(() => Books.normalize({watches:[{...official,url:bad}]}),/出版社/u);
    }
});

test("new activity uses only freshly verified Taiwan sources and excludes canceled, stale and ambiguous records even offline", async t => {
    const qid = "Q48751907";
    const key = "novel:" + "x".repeat(1044);
    const timestamp = Date.parse("2026-04-10T13:00:00+08:00");
    const source = {
        id:qid,mediaType:"novel",sourceProvider:"wikidata",sourceId:qid,sourceUrl:"https://www.wikidata.org/wiki/"+qid,
        sourceFormat:"LIGHT_NOVEL",novelEvidence:{id:qid,classes:["Q104213567"],countries:["Q17"],languages:["Q5287"]}
    };
    const item = {key,kind:"novel",title:apothecary.title,raw:source};
    const works = [{workId:"w",mediaEntries:[source]}];
    const rows = [
        {region:"TW",edition:"一般版",format:"paper",volume:16,isbn:tw,date:"2026-04-07"},
        // This issue/date combination exercises an upcoming feed fixture, not a claimed publisher schedule.
        {region:"TW",edition:"文庫版",format:"ebook",volume:16,isbn:"9786264454353",date:"2026-04-14"},
        {region:"JP",edition:"文庫版",format:"paper",volume:16,isbn:jp,date:"2026-04-09"},
        {region:"TW",edition:"舊版",format:"paper",volume:1,isbn:"9789575647391",date:"2019-02-26"}
    ];
    const cache = {id:qid,qid,kind:"novel",revision:96107315,checkedAt:timestamp,rows};
    let vaultData, fetches = 0;
    const stubs = {
        animeStorageVault:{get:async () => vaultData},
        AnimeTrackerV11:require("../releases/series-storage-integration-46/v11-core.js"),
        navigator:{onLine:false},
        fetch:async () => { fetches++; throw Error("test network unavailable"); }
    };
    for (const [name,value] of Object.entries(stubs)) {
        const previous = Object.getOwnPropertyDescriptor(globalThis,name);
        Object.defineProperty(globalThis,name,{configurable:true,value});
        t.after(() => previous ? Object.defineProperty(globalThis,name,previous) : delete globalThis[name]);
    }
    const imported = Books.normalize({catalog:[cache],copies:[{...apothecary,key,format:"paper",isbn:tw}]});
    assert.equal(imported.copies[0].key.length,1050);
    assert.equal(Books.withoutCatalog(imported).catalog.length,0);
    assert.equal(Books.withoutCatalog({...imported,catalog:[{madeUp:true}]}).copies[0].isbn,tw);
    assert.deepEqual(Books.updates(imported,[item],timestamp,works),[]);
    assert.deepEqual(Books.publicationSummaries([item],works,timestamp),[]);
    const context = {items:[item],works,state:imported,autoEnabled:false,save:async () => assert.fail("Catalog hydration is independent of personal records")};
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:0});
    vaultData = {version:1,records:[cache]};
    assert.deepEqual(await Books.refresh(context),{changed:true,failed:false,checked:0});
    assert.equal(fetches,0);
    const reports = Books.updates(imported,[item],timestamp,works);
    assert.equal(reports.length,2);
    assert.ok(reports.some(row => row.id.endsWith(tw) && /書目記載發售/u.test(row.text)));
    assert.ok(reports.some(row => /書目預定出版/u.test(row.text) && !row.text.includes("預購")));
    assert.ok(reports.every(row => row.url.endsWith("96107315") && row.key === key && !row.text.includes("日本版")));
    assert.equal((await Books.lookupISBN(tw,{}))[0].source,"wikipedia");
    const url = "https://zh.wikipedia.org/w/index.php?oldid=96107315";
    const summaries = Books.publicationSummaries([item],works,timestamp);
    assert.deepEqual(summaries,[
        {key,region:"TW",edition:"一般版",volume:16,date:"2026-04-07",url,stale:false},
        {key,region:"TW",edition:"舊版",volume:1,date:"2019-02-26",url,stale:false},
        {key,region:"JP",edition:"文庫版",volume:16,date:"2026-04-09",url,stale:false}
    ]);
    assert.deepEqual(Books.publicationSummaries([item],works,timestamp - 1),[]);
    assert.ok(Books.publicationSummaries([item],works,timestamp + 8 * 86400000).every(row => row.stale));
    assert.deepEqual(Books.updates(imported,[],timestamp,works),[]);
    assert.deepEqual(Books.updates(imported,[item],timestamp,[...works,{workId:"deleted",deletedAt:"2026-04-10",mediaEntries:[source]}]),[]);
    assert.deepEqual(Books.updates(imported,[item,{...item,key:"duplicate"}],timestamp,works),[]);
    assert.deepEqual(Books.publicationSummaries([item,{...item,key:"duplicate"}],works,timestamp),[]);
    assert.deepEqual(Books.publicationSummaries([{...item,raw:{...source,deletedAt:"2026-04-10"}}],works,timestamp),[]);
    const otherId = "Q385228";
    const sameLocalId = {...source,sourceId:otherId,sourceUrl:"https://www.wikidata.org/wiki/"+otherId,novelEvidence:{...source.novelEvidence,id:otherId}};
    assert.deepEqual(Books.updates(imported,[item],timestamp,[...works,{workId:"duplicate-local",mediaEntries:[sameLocalId]}]),[]);
    assert.deepEqual(Books.updates(imported,[item],timestamp + 8 * 86400000,works),[]);
    navigator.onLine = true;
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:0});
    assert.equal(fetches,0);
    assert.deepEqual(await Books.refresh(context,item.key,true),{changed:false,failed:true,checked:0});
    assert.equal(fetches,1);

    navigator.onLine = false;
    vaultData = {version:1,records:[{...cache,revision:96107316,checkedAt:timestamp+1,rows:rows.filter(row => row.format !== "ebook")}]};
    assert.deepEqual(await Books.refresh(context),{changed:true,failed:false,checked:0});
    assert.ok(Books.updates(imported,[item],timestamp+1,works).every(row => !row.text.includes("書目預定出版")));
    vaultData = {version:1,records:[{...cache,checkedAt:timestamp+2}]}; // A delayed earlier response must not restore the withdrawn volume.
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:0});
    assert.ok(Books.updates(imported,[item],timestamp+2,works).every(row => row.url.endsWith("96107316")));
    vaultData = {version:1,records:[{...cache,revision:96107317,checkedAt:timestamp+3,rows:[...rows,{...rows[0],volume:17}]}]};
    assert.equal((await Books.refresh(context)).changed,true);
    assert.ok(Books.publicationSummaries([item],works,timestamp+3).every(row => row.edition !== "一般版"));
});

function mockEnvironment(t,stubs) {
    for (const [name,value] of Object.entries(stubs)) {
        const previous = Object.getOwnPropertyDescriptor(globalThis,name);
        Object.defineProperty(globalThis,name,{configurable:true,value});
        t.after(() => previous ? Object.defineProperty(globalThis,name,previous) : delete globalThis[name]);
    }
}

test("a finished source manga keeps its verified Taiwan print activity without relaxing identity checks", async t => {
    const checkedAt = Date.parse("2026-04-10T13:00:00+08:00");
    const examples = [["Q863110911",tw],["Q863110863","9789575647391"]];
    const snapshots = examples.map(([qid,isbn],revision) => ({qid,id:qid,kind:"manga",checkedAt,revision:1200+revision,
        rows:[{region:"TW",edition:"一般版",format:"paper",volume:2,isbn,date:"2026-04-07"}]}));
    mockEnvironment(t,{
        AnimeTrackerV11:require("../releases/series-storage-integration-46/v11-core.js"),
        animeStorageVault:{get:async()=>({version:1,records:snapshots})}, navigator:{onLine:false},
        fetch:async()=>assert.fail("Finished-manga restore must work offline")
    });
    assert.equal((await Books.refresh({items:[],works:[],state:{}})).changed,true);
    for (const [qid,isbn] of examples) {
        const raw = {id:"local-"+qid,mediaType:"manga",sourceProvider:"wikidata",sourceId:qid,sourceUrl:"https://www.wikidata.org/wiki/"+qid};
        const get = (changes,members = null) => {
            const entry = {...raw,...changes};
            const item = {key:"manga:"+qid,title:"測試漫畫",kind:"manga",raw:entry};
            return Books.updates({},[item],checkedAt,[{workId:"w-"+qid,mediaEntries:members || [entry]}]);
        };
        const releasing = get({status:"releasing"}), finished = get({status:"finished"});
        assert.deepEqual(finished,releasing);
        assert.equal(finished.length,1);
        assert.ok(finished[0].id.endsWith(isbn));
        assert.deepEqual(get({status:"finished",deletedAt:"2026-04-10"}),[]);
        assert.deepEqual(get({status:"finished",sourceUrl:"https://www.wikidata.org/wiki/"+examples.find(row => row[0] !== qid)[0]}),[]);
        assert.deepEqual(get({status:"finished"},[{...raw,status:"finished"},{...raw,id:"other",deletedAt:"2026-04-10"}]),[]);
    }
});

test("publication refresh distinguishes full or partial provider outages from empty and canceled checks", async t => {
    const first = "Q863111421", second = "Q863111427";
    const manga = qid => ({id:"local-"+qid,mediaType:"manga",title:"實驗漫畫",status:"finished",
        sourceProvider:"wikidata",sourceId:qid,sourceUrl:"https://www.wikidata.org/wiki/"+qid});
    const original = [manga(first),manga(second)];
    const items = original.map(raw => ({key:"manga:"+raw.id,kind:"manga",title:raw.title,raw}));
    const context = {items,works:[{workId:"w",mediaEntries:original}],state:{}};
    let mode = "full-outage", wikiCalls = 0;
    const observed = [];
    mockEnvironment(t,{
        AnimeTrackerV11:require("../releases/series-storage-integration-46/v11-core.js"),
        animeStorageVault:{get:async()=>undefined},navigator:{onLine:true},
        LibraryStudio:{observeBookSource(entity) { observed.push(entity.id); throw Error("Observer isolation"); }},
        fetch:async value => {
            const url = new URL(value);
            if (url.hostname === "www.wikidata.org") {
                assert.equal(url.searchParams.get("props"),"sitelinks|claims");
                if (mode === "full-outage") return new Response(null,{status:503});
                if (mode === "unavailable-json") return Response.json({error:{code:"maxlag"}});
                return Response.json({entities:{
                    [first]:{id:first,type:"item",claims:{},sitelinks:{zhwiki:{title:"實驗漫畫"}}},
                    [second]:mode === "missing" ? {id:second,missing:true} : {id:first,type:"item",claims:{},sitelinks:{}}
                }});
            }
            wikiCalls++;
            return mode === "partial-outage" ? new Response(null,{status:503}) : Response.json({error:{code:"missingtitle"}});
        }
    });
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
    assert.deepEqual(await Books.refresh({...context,items:[]}),{changed:false,failed:false,checked:0});
    mode = "unavailable-json";
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
    mode = "partial-outage";
    // A mismatched entity ID is neither a verified empty result nor a successful check.
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
    assert.equal(wikiCalls,1);
    mode = "missing";
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:2,missing:2});
    assert.equal(wikiCalls,2); // A failed result must not have started the success throttle.
    assert.deepEqual(observed,[first,first,second]);
    const abort = new AbortController(); abort.abort();
    assert.deepEqual(await Books.refresh({...context,signal:abort.signal}),{changed:false,failed:false,checked:0});
});

test("truncated same-ID claims and malformed bibliography never advance a successful check or replace sound cached dates", async t => {
    const qid = "Q863112004";
    const raw = {id:"local-"+qid,mediaType:"manga",sourceProvider:"wikidata",sourceId:qid,sourceUrl:"https://www.wikidata.org/wiki/"+qid};
    const item = {key:"manga:"+raw.id,kind:"manga",title:"待核對漫畫",raw};
    const context = {items:[item],works:[{workId:"published",mediaEntries:[raw]}],state:{}};
    const timestamp = Date.now() - 2 * 24 * 60 * 60 * 1000;
    const stable = {id:qid,qid,kind:"manga",checkedAt:timestamp,revision:10001,
        rows:[{region:"TW",edition:"一般版",format:"paper",volume:16,isbn:tw,date:"2026-04-07"}]};
    let mode = "missing-claims", wikiCalls = 0, started;
    const observed = [];
    mockEnvironment(t,{
        AnimeTrackerV11:require("../releases/series-storage-integration-46/v11-core.js"),
        animeStorageVault:{get:async()=>({version:1,records:[stable]})},navigator:{onLine:true},
        LibraryStudio:{observeBookSource(entity,at) { observed.push({entity,at,started}); }},
        fetch:async value => {
            if (new URL(value).hostname === "www.wikidata.org") {
                started = Date.now();
                const full = {id:qid,type:"item",claims:{},sitelinks:{zhwiki:{title:item.title}}};
                if (mode === "wrong-type" || mode === "missing-type") {
                    const type = mode === "wrong-type" ? "property" : undefined;
                    return Response.json({entities:{[qid]:{...full,type}}});
                }
                const entity = mode === "missing-claims" ? {id:qid,type:"item",sitelinks:full.sitelinks}
                    : mode === "missing-sitelinks" ? {id:qid,type:"item",claims:{}}
                        : mode === "confirmed-missing" ? {id:qid,missing:""} : full;
                return Response.json({entities:{[qid]:entity}});
            }
            wikiCalls++;
            return Response.json({parse:{revid:10002,text:"<table></table>",properties:{wikibase_item:"Q1"}}});
        }
    });
    assert.deepEqual(await Books.refresh(context),{changed:true,failed:true,checked:0});
    assert.equal(observed.length,0);
    assert.equal(wikiCalls,0);
    for (mode of ["wrong-type","missing-type"]) {
        assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
        assert.equal(observed.length,0);
        assert.equal(wikiCalls,0);
    }
    mode = "missing-sitelinks";
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
    assert.equal(wikiCalls,0);
    mode = "bad-page";
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:true,checked:0});
    assert.equal(wikiCalls,1);
    mode = "confirmed-missing";
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:1,missing:1});
    assert.equal(observed.at(-1).entity.missing,"");
    assert.ok(observed.every(row => row.at <= row.started));
    assert.deepEqual(await Books.refresh(context),{changed:false,failed:false,checked:0});
    assert.deepEqual(Books.publicationSummaries([item],context.works).map(({date,url})=>({date,url})),[
        {date:"2026-04-07",url:"https://zh.wikipedia.org/w/index.php?oldid=10001"}
    ]);
});

const digitPatterns = {
    L:["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"],
    G:["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"],
    R:["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"]
};

function fixtureBarcode(isbn) {
    const lead9 = "LGGLGL";
    const data = "0000000000" + "101" + [...isbn.slice(1,7)].map((digit,index) => digitPatterns[lead9[index]][Number(digit)]).join("")
        + "01010" + [...isbn.slice(7)].map(digit => digitPatterns.R[Number(digit)]).join("") + "101" + "0000000000";
    return [...data].flatMap((digit,index) => Array.from({length:index % 2 ? 4 : 5},() => digit === "1" ? 22 : 234));
}

test("local grayscale decoder reads a real Taiwan EAN-13 number forward, reversed, and from a portrait image", () => {
    const profile = fixtureBarcode(tw);
    assert.equal(Books.decodeScanline(profile),tw);
    assert.equal(Books.decodeScanline([...profile].reverse()),tw);
    assert.equal(Books.decodeScanline(fixtureBarcode("9786264453593")),"");
    const width = 102, height = profile.length;
    const data = new Uint8Array(width * height * 4).fill(255);
    for (let y = 0; y < height; y++) for (let x = 23; x < 79; x++) {
        const offset = 4 * (y * width + x);
        data[offset] = data[offset + 1] = data[offset + 2] = profile[y];
    }
    assert.equal(Books.decodeBookPhoto({data,width,height}),tw);
});
