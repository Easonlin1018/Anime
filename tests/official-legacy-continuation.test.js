"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const appSourcePath = require("./release-path.cjs");
const core = require(appSourcePath("v11-core.js"));

const source = "https://graphql.anilist.co";
const edge = (relationType,id,type = "ANIME") => ({relationType,node:{id,type}});
const row = (id,title,relations,overrides = {}) => ({
    id:String(id), anilistId:id, identitySource:"legacy-work-sourceId",
    anilistTitles:{romaji:title}, title:"原有收藏標題", category:"backlog", format:"TV",
    year:2022, startDate:{year:2022,month:10,day:1},
    seriesKey:`local-series:"${id}"`, seriesKeySource:"local-record", relations,
    watched:2, notes:"保留的合成筆記", rating:8, watchHistory:[1,2], ...overrides
});
const media = (id,title,relations,overrides = {}) => ({
    id, type:"ANIME", format:"TV", startDate:{year:2022,month:10,day:1},
    title:{romaji:title}, relations:{edges:relations}, ...overrides
});
const read = rows => core.describeAnimeSeriesProjection(rows);
const normalizedKeys = result => result.projected.map(core.getAnimeSeriesKey);
const identify = (report,id) => report.relationAudit.identities.find(item => item.mediaId === String(id));

function withOfficial(entries, action) {
    try {
        assert.equal(core.configureAnimeContinuationEvidence({source,entries}),entries.length);
        return action();
    } finally {
        core.configureAnimeContinuationEvidence(null);
    }
}

test("legacy-work-sourceId rows need independent reciprocal evidence and only gain display grouping", () => {
    const rows = [
        row(95101,"Spring", [edge("SEQUEL",95102)]),
        row(95102,"Summer", [edge("PREQUEL",95101),edge("SEQUEL",95103)],{category:"completed"}),
        row(95103,"Autumn", [edge("PREQUEL",95102)],{
            category:"waiting", format:"",year:null,startDate:{},watched:0
        })
    ];
    const original = structuredClone(rows);
    const persistenceBefore = core.assignAnimeSeriesIdentity(rows).list;
    const baseline = read(rows);
    assert.equal(new Set(normalizedKeys(baseline)).size,3);
    assert.equal(identify(baseline,95101).reason,"independent-provider-record-unavailable");

    const official = [
        media(95101,"Official Spring",[edge("SEQUEL",95102)],{synonyms:["Spring"]}),
        media(95102,"Summer",[edge("PREQUEL",95101),edge("SEQUEL",95103)]),
        media(95103,"Autumn",[edge("PREQUEL",95102)],{format:null,startDate:{}})
    ];
    withOfficial(official, () => {
        const after = read(rows);
        assert.equal(new Set(normalizedKeys(after)).size,1);
        assert.deepEqual(after.relationAudit.components[0].mediaIds,["95101","95102","95103"]);
        const accepted = after.relationAudit.edges.filter(item =>
            item.reason === "independently-verified-provider-continuation");
        assert.deepEqual(new Set(accepted.map(item => `${item.sourceIndex}:${item.targetIndex}`)),
            new Set(["0:1","1:0","1:2","2:1"]));
        assert.ok(rows.every(item => identify(after,item.anilistId).reason === "independently-verified-legacy-provider-identity"));
        assert.ok(after.projected.every(item => !core.getConfirmedAnimeAniListId(item)));
        assert.deepEqual(after.projected.map(item => item.category),rows.map(item => item.category));
        assert.deepEqual(core.assignAnimeSeriesIdentity(rows).list,persistenceBefore);
        assert.deepEqual(rows,original);
    });
});

test("reciprocal typed legacy records can corroborate arbitrary works offline without creating AniList ownership", () => {
    const link = (relationType,id,title,format = "TV") => ({
        relationType,node:{id,type:"ANIME",title:{romaji:title},format,startDate:{year:2022,month:10,day:1}}
    });
    const rows = [
        row(95701,"Waterway",[link("SEQUEL",95702,"The Last Sail")],{category:"completed"}),
        row(95702,"The Last Sail",[link("PREQUEL",95701,"Waterway"),link("SEQUEL",95703,"Mountain Days","ONA")]),
        row(95703,"Mountain Days",[link("PREQUEL",95702,"The Last Sail")],{
            category:"waiting",format:"ONA",watched:0
        }),
        row(95704,"Waterway",[],{category:"review"}),
        row(95705,"The Last Sail",[],{category:"_deleted",deletedAt:"2026-01-01"})
    ];
    const original = structuredClone(rows);
    const result = read(rows);
    assert.equal(new Set(normalizedKeys(result).slice(0,3)).size,1);
    assert.equal(new Set(normalizedKeys(result)).size,3);
    assert.ok(rows.slice(0,3).every(item => identify(result,item.anilistId).reason === "reciprocal-stored-legacy-provider-identity"));
    assert.equal(identify(result,95705).reason,"deleted-record");
    assert.ok(result.projected.every(item => !core.getConfirmedAnimeAniListId(item)));
    assert.deepEqual(result.projected.map(item => item.category),rows.map(item => item.category));
    assert.deepEqual(rows,original);

    for (const claimant of [
        { ...rows[2],anilistId:undefined,sourceId:95703 },
        { ...rows[2],anilistTitles:{romaji:"Another Work"} },
        { ...rows[2],format:"OVA" },
        { ...rows[2],startDate:{year:2022,month:10,day:2} },
        { ...rows[2],dataSource:"mal" },
        { ...rows[2],seriesMembership:{mode:"separate"} }
    ]) {
        const changed = normalizedKeys(read([rows[0],rows[1],claimant]));
        assert.equal(changed[0],changed[1]);
        assert.notEqual(changed[1],changed[2]);
    }
});

test("provider identity requires the original named claim and agreement of provider title, dates and format", () => {
    const first = row(95201,"First",[edge("SEQUEL",95202)]);
    const second = row(95202,"Second",[edge("PREQUEL",95201)]);
    const cases = [
        [{anilistId:undefined,sourceId:95202},"explicit-provider-id-required"],
        [{anilistTitles:{romaji:"Other"}},"provider-record-title-mismatch"],
        [{year:2023},"provider-record-date-conflict"],
        [{format:"ONA"},"provider-record-format-conflict"],
        [{dataSource:"mal"},"conflicting-provider-identity"],
        [{sourceId:95203},"conflicting-provider-identity"]
    ];
    const official = [media(95201,"First",[edge("SEQUEL",95202)]),media(95202,"Second",[edge("PREQUEL",95201)])];
    withOfficial(official, () => {
        for (const [overrides,reason] of cases) {
            const result = read([first,{...second,...overrides}]);
            assert.notEqual(...normalizedKeys(result),reason);
            assert.equal(result.relationAudit.identities[1].reason,reason);
        }
        const duplicates = read([first,second,{...second,id:"duplicate",category:"review"}]);
        assert.equal(new Set(normalizedKeys(duplicates)).size,3);
        assert.equal(identify(duplicates,95202).reason,"duplicate-provider-identity");
        const deleted = read([first,{...second,deletedAt:"2026-01-01",category:"_deleted"}]);
        assert.equal(deleted.relationAudit.components.length,0);
        assert.equal(identify(deleted,95202).reason,"deleted-record");
    });
});

test("matching facts cannot turn a one-way, foreign, untyped or overridden connection into automatic membership", () => {
    const first = row(95301,"First",[edge("SEQUEL",95302)]);
    const second = row(95302,"Second",[edge("PREQUEL",95301)]);
    const entries = [media(95301,"First",[edge("SEQUEL",95302)]),media(95302,"Second",[edge("PREQUEL",95301)])];
    for (const alternate of [[],[edge("PREQUEL",95301,"MANGA")],[edge("PARENT",95301)]]) {
        withOfficial([entries[0],{...entries[1],relations:alternate}],() => {
            const result = read([first,second]);
            assert.notEqual(...normalizedKeys(result));
            assert.equal(identify(result,95301).reason,"independent-reciprocal-evidence-required");
        });
    }
    withOfficial(entries,() => {
        for (const alternate of [[],[edge("PREQUEL",95301,"MANGA")],[edge("PARENT",95301)]]) {
            assert.notEqual(...normalizedKeys(read([first,{...second,relations:alternate}])));
        }
        const separate = {...second,seriesMembership:{mode:"separate"}};
        const result = read([first,separate]);
        assert.equal(result.relationAudit.components.length,1);
        assert.notEqual(...normalizedKeys(result));
        assert.deepEqual(result.projected[1].seriesMembership,separate.seriesMembership);
    });
});

test("confirmed records reject a stored relation that contradicts the target format or premiere", () => {
    const confirmed = (id,title,year,relations) => row(id,title,relations,{
        identitySource:"user-confirmed-anilist", source:"anilist", sourceId:id, title, year, startDate:{year}
    });
    const fromId = 95431, toId = 95432;
    const target = confirmed(toId,"Mountain Gate",2023,[]);
    const matches = {id:toId,type:"ANIME",format:"TV",title:{romaji:target.title},startDate:{year:2023}};
    const sourceRecord = node => confirmed(fromId,"Marsh Path",2019,[{relationType:"SEQUEL",node}]);
    const first = sourceRecord(matches);
    const facts = [first,target].map(item => media(item.anilistId,item.title,[],{startDate:item.startDate}));
    assert.equal(...normalizedKeys(read([first,target])));

    withOfficial(facts, () => {
        for (const mismatch of [{ format:"OVA" }, { startDate:{year:2026} }]) {
            const source = sourceRecord({...matches,...mismatch});
            const oldRoot = { ...target, seriesMetadata:{
                source:"anilist", id:String(toId), title:target.title, relations:[], prequelRootId:String(fromId)
            } };
            for (const candidate of [target,oldRoot]) {
                const result = read([source,candidate]);
                assert.notEqual(...normalizedKeys(result));
                assert.equal(result.relationAudit.edges[0].accepted,false);
                assert.equal(result.relationAudit.edges[0].reason,"stored-target-metadata-conflict");
                assert.deepEqual(result.projected.map(item => item.category),[source.category,candidate.category]);
                const entries = core.buildAnimeSeriesIdentity([source,candidate]).entries;
                assert.notEqual(...entries.map(item => item.seriesKey));
            }
        }
    });

    const reciprocalFacts = facts.map((entry,index) => ({
        ...entry, relations:{ edges:[edge(index === 0 ? "SEQUEL" : "PREQUEL",index === 0 ? toId : fromId)] }
    }));
    withOfficial(reciprocalFacts, () => {
        const result = read([sourceRecord({...matches,format:"OVA"}),target]);
        assert.equal(...normalizedKeys(result));
        assert.ok(result.relationAudit.edges.some(item => !item.accepted && item.reason === "stored-target-metadata-conflict"));
        assert.ok(result.relationAudit.edges.some(item => item.accepted && item.evidence === "independent-provider"));
    });
    const badFacts = [
        { ...reciprocalFacts[0], relations:{ edges:[{ relationType:"SEQUEL", node:{...matches,format:"OVA"} }] } },
        reciprocalFacts[1]
    ];
    withOfficial(badFacts, () => {
        assert.notEqual(...normalizedKeys(read([sourceRecord({...matches,format:"OVA"}),target])));
    });
});

test("only an explicit reciprocal public relation supersedes a stored continuation for the same pair", () => {
    const firstId = 95881, secondId = 95882;
    const confirmed = (id,title,relations) => row(id,title,relations,{
        identitySource:"user-confirmed-anilist", source:"anilist", sourceId:id, title
    });
    const raw = edge("SEQUEL",secondId);
    const first = confirmed(firstId,"Glacier Journal",[raw]);
    first.seriesMetadata = { source:"anilist", id:String(firstId), title:first.title, relations:[raw] };
    const second = confirmed(secondId,"Woodland Entry",[]);
    second.seriesMetadata = {
        source:"anilist", id:String(secondId), title:second.title, relations:[], prequelRootId:String(firstId)
    };
    const records = [first,second];
    const facts = (left,right) => [media(firstId,first.title,left),media(secondId,second.title,right)];
    withOfficial(facts([edge("PARENT",secondId)],[edge("SIDE_STORY",95883)]), () => {
        assert.equal(...normalizedKeys(read(records)));
    });
    withOfficial(facts([edge("PARENT",secondId)],[edge("SIDE_STORY",firstId)]), () => {
        const result = read(records);
        assert.equal(result.relationAudit.components.length,0);
        const edges = result.relationAudit.edges.filter(item => item.targetId === String(secondId));
        assert.deepEqual(edges.map(item => item.evidence),["stored-relation","provider-snapshot"]);
        assert.ok(edges.every(item => !item.accepted && item.reason === "independent-relation-conflict"));
        assert.notEqual(...core.buildAnimeSeriesIdentity(records).entries.map(item => item.seriesKey));
        assert.equal(...normalizedKeys(result));
        assert.match(normalizedKeys(result)[0],/^anilist-editions:/u);
    });
    withOfficial(facts([edge("PREQUEL",secondId)],[edge("SEQUEL",firstId)]), () => {
        const result = read(records);
        assert.equal(...normalizedKeys(result));
        assert.ok(result.relationAudit.edges.some(item => item.accepted && item.evidence === "independent-provider"));
        assert.ok(result.relationAudit.edges.some(item => !item.accepted && item.reason === "independent-relation-conflict"));
    });
});
