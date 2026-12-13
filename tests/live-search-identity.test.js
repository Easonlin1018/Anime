"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {test} = require("node:test");

const search = import("../scripts/search-anime-events.mjs");
const dayAfter = days => new Date(Date.now() + days * 86400000).toISOString().slice(0,10);
const legacyId = url => `live-${crypto.createHash("sha256").update(url).digest("hex").slice(0,18)}`;
const xmlText = value => value.replaceAll("&","&amp;");

function rss(work, rows) {
    return `<rss><channel>${rows.map(row => `<item><title>《${work}》「${row.city}限定原畫特展」` +
        `在${row.city}市展出 活動日期：${row.start || dayAfter(12)} 至 ${dayAfter(24)}</title>` +
        `<link>${xmlText(row.link)}</link>${row.guid ? `<guid>${xmlText(row.guid)}</guid>` : ""}` +
        `<pubDate>${new Date().toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;
}

function ticketPage(url,work,cities) {
    return `<meta property="og:url" content="${url}"><meta property="og:title" content="《${work}》巡迴原畫展聯合售票">` +
        `<meta property="og:site_name" content="合成票務媒體">` +
        `<meta property="og:description" content="本頁涵蓋${cities.join("與")}巡迴展覽。">` +
        `<article><p>原畫展在${cities.join("與")}舉辦。</p><p>活動日期：${dayAfter(12)} 至 ${dayAfter(24)}</p></article>`;
}

async function fixture(work,cities,raw,finalUrl) {
    const {parseSearchRss,searchArticleFromResponse,evaluateSearchCandidate} = await search;
    const items = parseSearchRss(rss(work,raw),"Google News",work);
    const catalogPage = ticketPage(finalUrl,work,cities);
    const articles = items.map(item => searchArticleFromResponse(item,{text:catalogPage,finalUrl}));
    const evaluated = articles.map(item => evaluateSearchCandidate(item,[work]));
    assert.equal(evaluated.filter(Boolean).length,raw.length);
    return {items,evaluated};
}

test("RSS articles keep separate identities through a shared canonical ticket redirect and stable re-fetch", async () => {
    const {mergeLiveSearchCatalog} = await search;
    for (const [work,cities] of [["墨潮旅行",["台北","高雄"]],["卷頁星圖",["桃園","台南"]]]) {
        const finalUrl = `https://shared-box-office.example/events/${encodeURIComponent(work)}`;
        const raw = cities.map((city,index) => ({city,link:`https://upstream.example/${encodeURIComponent(work)}/${index}`}));
        const {items,evaluated} = await fixture(work,cities,raw,finalUrl);
        assert.equal(new Set(items.map(row => row.id)).size,2);
        assert.equal(new Set(evaluated.map(row => row.id)).size,2);
        assert.ok(evaluated.every(row => row.url === finalUrl));
        assert.deepEqual(evaluated.map(row => row.locations),cities.map(city => [city]));
        assert.ok(evaluated.every(row => row.dateEvidence.kind === "discovery"));
        const initial = mergeLiveSearchCatalog({events:[],archive:[]},evaluated);
        assert.equal(initial.events.length,2);
        assert.equal(initial.added,2);
        const {evaluated:updated} = await fixture(work,cities,raw.toReversed().map(row => ({
            ...row,start:dayAfter(13),link:`${row.link}?utm_medium=search#headline`
        })),finalUrl);
        assert.deepEqual(updated.map(row => row.id),evaluated.toReversed().map(row=>row.id));
        const refreshed = mergeLiveSearchCatalog(initial,updated);
        assert.equal(refreshed.events.length,2);
        assert.equal(refreshed.added,0);
        assert.ok(refreshed.events.every(row => row.eventStartDate === dayAfter(13)));
    }
});

test("a shared RSS link leaves distinct URL GUIDs available before the article fetch", async () => {
    const {mergeLiveSearchCatalog} = await search;
    const work = "海面藍圖", cities = ["台中","台南"];
    const url = "https://shared-box-office.example/event/guide";
    const raw = cities.map((city,index) => ({city,link:url,guid:`https://distinct-feed.example/guide/${index}`}));
    const {items,evaluated} = await fixture(work,cities,raw,url);
    assert.deepEqual(items.map(row => row.url),[url,url]);
    assert.equal(new Set(items.map(row => row.id)).size,2);
    assert.deepEqual(evaluated.map(row => row.id),items.map(row => row.id));
    assert.equal(mergeLiveSearchCatalog({events:[],archive:[]},evaluated).events.length,2);
});

test("a legacy publication hash is retained by one evidenced upstream article and never assigned by the shared URL alone", async () => {
    const {mergeLiveSearchCatalog} = await search;
    for (const [work,cities] of [["岩霧拾遺",["台北","台南"]],["綠線紙路",["台中","高雄"]]]) {
        const finalUrl = `https://shared-box-office.example/archive/${encodeURIComponent(work)}`;
        const raw = cities.map((city,index) => ({city,link:`https://independent-report.example/${encodeURIComponent(work)}/${index}`}));
        const {evaluated:[first,second]} = await fixture(work,cities,raw,finalUrl);
        const oldId = legacyId(finalUrl);
        const old = { ...first,id:oldId,upstreamArticleUrl:undefined };
        for (const found of [[first,second],[second,first]]) {
            const saved = mergeLiveSearchCatalog({events:[old],archive:[]},found);
            assert.equal(saved.added,1);
            assert.equal(saved.events.length,2);
            const retained = saved.events.find(row => row.id === oldId);
            const peer = saved.events.find(row => row.id === second.id);
            assert.deepEqual(retained.eventAliasIds.toSorted(),[oldId,first.id].toSorted());
            assert.deepEqual(retained.locations,[cities[0]]);
            assert.ok(peer && !peer.eventAliasIds?.includes(oldId));
            const later = mergeLiveSearchCatalog(saved,[second]);
            assert.equal(later.events.length,2);
            assert.deepEqual(later.events.find(row => row.id === oldId).locations,[cities[0]]);
        }

        const withoutEvidence = { ...old, discoveryUrl:undefined };
        const unresolved = mergeLiveSearchCatalog({events:[withoutEvidence],archive:[]},[first,second]);
        assert.equal(unresolved.events.length,3);
        assert.deepEqual(unresolved.confirmedResults.map(row=>row.id).toSorted(),[first.id,second.id].toSorted());
        assert.ok(unresolved.confirmedResults.every(row => !row.eventAliasIds?.includes(oldId)));

        const archive = { ...old,eventStartDate:dayAfter(-10),eventEndDate:dayAfter(-2),eventStatus:"expired",archivedAt:`${dayAfter(-1)}T00:00:00Z` };
        const restored = mergeLiveSearchCatalog({events:[],archive:[archive]},[second,first]);
        assert.equal(restored.added,1);
        assert.equal(restored.archive.length,0);
        assert.equal(restored.events.find(row=>row.id===oldId).eventStartDate,first.eventStartDate);
        assert.ok(!restored.events.find(row=>row.id===second.id).eventAliasIds?.includes(oldId));
    }
});
