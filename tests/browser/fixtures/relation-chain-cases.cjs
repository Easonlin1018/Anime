"use strict";

// The AniList IDs, formats, premiere years and continuation directions were
// checked against the public GraphQL API. Local IDs, title variants, category
// distribution, metadata gaps and user fields below are invented test data.
const at = "2026-11-14T12:00:00.000Z";
const rowsKey = "anime_list_v8_8";
const familySpecs = [
    [
        [6586, "夢色蛋糕師", "夢色蛋糕師", "Yumeiro Pâtissière", 2009, "TV", "backlog", "source"],
        [9441, "夢幻糕點師 專業篇", "夢幻糕點師", "Yumeiro Pâtissière SP Professional", 2010, "TV", "backlog", "dataSource"]
    ],
    [
        [101921, "輝夜姬想讓人告白", "輝夜姬想讓人告白", "Kaguya-sama wa Kokurasetai: Tensaitachi no Renai Zunousen", 2019, "TV", "backlog", "confirmed"],
        [112641, "輝夜大小姐想讓我告白 第二季", "輝夜大小姐", "Kaguya-sama wa Kokurasetai?: Tensaitachi no Renai Zunousen", 2020, "TV", "backlog", "dataSource"],
        [125367, "學生會戀愛頭腦戰 超浪漫", "戀愛頭腦戰", "Kaguya-sama wa Kokurasetai: Ultra Romantic", 2022, "TV", "backlog", "reciprocal"],
        [151384, "永不結束的初吻", "初吻不會結束", "Kaguya-sama wa Kokurasetai: First Kiss wa Owaranai", 2023, "TV", "completed", "confirmed"],
        [194884, "通往大人的階梯", "學生會特別篇", "Kaguya-sama wa Kokurasetai: Otona e no Kaidan", 2025, "SPECIAL", "backlog", "source"],
        [205081, "想讓人告白 完結篇", "輝夜大小姐完結", "Kaguya-sama wa Kokurasetai: Kanketsu-hen", null, "MOVIE", "waiting", "reciprocal"]
    ]
];

function makeEdge(relationType, tuple) {
    const [id,,,romaji,year,format] = tuple;
    return { relationType, node:{ id, type:"ANIME", format, title:{romaji}, startDate:{year} } };
}

function userFields(id, title, category) {
    return {
        id, title, canonicalTitle:title, category,
        categorySource:"manual", categoryManuallyEdited:true,
        watched:category === "completed" ? 12 : 0, totalEpisodes:12, episodes:12,
        notes:`合成筆記 ${id}`, rating:7, favorite:true, createdAt:at, updatedAt:at,
        seriesKey:`local-series:${JSON.stringify(id)}`, seriesKeySource:"local-record"
    };
}

const families = familySpecs.map(specs => specs.map((tuple,index) => {
    const [aniListId,title,groupTitle,,year,format,category,provenance] = tuple;
    const relations = [];
    if (index > 0) relations.push(makeEdge("PREQUEL",specs[index - 1]));
    if (index + 1 < specs.length) relations.push(makeEdge("SEQUEL",specs[index + 1]));
    if (aniListId === 101921) {
        relations.push({relationType:"OTHER",node:{id:150672,type:"ANIME",format:"TV"}});
        relations.push({relationType:"ADAPTATION",node:{id:86635,type:"MANGA",format:"MANGA"}});
    }
    const row = {
        ...userFields(`relation-test-${aniListId}`,title,category),
        anilistId:aniListId, groupTitle, seriesGroupTitle:groupTitle,
        aliases:[`${title} 台灣版`],
        year, format, ...(year ? {startDate:{year}} : {}),
        relations:index % 2 ? relations : {edges:relations}
    };
    if (provenance === "confirmed") {
        row.source = "anilist";
        row.sourceId = String(aniListId);
        // Retain the older raw edges when a later, partial verified request omitted them.
        row.seriesMetadata = {
            id:String(aniListId),source:"anilist", title, groupTitle, aliases:[title], format,
            startDate:{year}, relations:[]
        };
    } else if (provenance === "source") row.source = "anilist";
    else if (provenance === "dataSource") row.dataSource = "AniList";
    return row;
}));

function syntheticWork(externalId,title,category,extra = {}) {
    return {
        ...userFields(`relation-control-${externalId}`,title,category),
        source:"anilist", sourceId:String(externalId), anilistId:externalId, format:"TV",
        ...extra
    };
}

const unrelated = [
    syntheticWork(150672,"另一部原作者作品","backlog"),
    syntheticWork(1950000001,"群島紀行","backlog",{
        relations:[{relationType:"ADAPTATION",node:{id:1950000000,type:"MANGA",format:"MANGA"}}]
    }),
    syntheticWork(1950000002,"群島紀行","backlog",{
        relations:[{relationType:"ADAPTATION",node:{id:1950000000,type:"MANGA",format:"MANGA"}}]
    }),
    syntheticWork(1950000003,"群島紀行 衝突書目","watching",{
        sourceId:"1950000004",
        relations:[{relationType:"SEQUEL",node:{id:1950000002,type:"ANIME",format:"TV"}}]
    })
];
const deleted = syntheticWork(1950000005,"藏書標記","_deleted",{deletedAt:at,deletedFromCategory:"review"});
const suggestion = [
    syntheticWork(1950000006,"冰雪去信","review",{
        relations:[{relationType:"SEQUEL",node:{id:1950000007,type:"ANIME",format:"TV",title:{native:"氷の便り 続"}}}]
    }),
    { ...userFields("relation-control-1950000007","給雪國的回信","waiting"), anilistId:1950000007, format:"TV" }
];
const backup = {
    schemaVersion:11,
    [rowsKey]:[...families.flat().reverse(), ...unrelated, ...suggestion, deleted],
    watchHistory:[{id:"relation-test-history",animeId:families[1][3].id,episode:12,delta:1,at,type:"normal"}]
};

module.exports = { backup, rowsKey, families, unrelated, deleted, suggestion };
