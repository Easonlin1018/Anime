"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Books = require("../releases/series-storage-integration-44/library-books.js");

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
        text:"台灣繁中版・一般版・第 16 冊・發售提醒（出版社公告）"
    }]);
    for (const bad of ["https://kadokawa.com.tw.invalid/products/test","https://www.kadokawa.com.tw/","https://www.kadokawa.co.jp/product/322604000563/"]) {
        assert.throws(() => Books.normalize({watches:[{...official,url:bad}]}),/出版社/u);
    }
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
