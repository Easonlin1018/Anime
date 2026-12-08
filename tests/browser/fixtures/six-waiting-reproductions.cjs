"use strict";

// The user reported only the AniList IDs, waiting category and zero watched
// episodes. Every title, local ID, relation, date, field variant and user
// value below is invented to reproduce the observed shape, not a copy of a
// real export or a claim about these works' published metadata.
const reportedAniListIds = [209827, 185515, 181641, 209762, 217434, 209939];
const syntheticSeries = ["方格電台", "海風紙鳶", "遠山郵筒", "七色月曆", "松林舞台", "薄霧火車"];
const timestamp = "2025-01-02T12:00:00.000Z";
const mediaEdge = (relationType, id, title, format) => ({
    relationType, node:{ id, title:{ native:title }, format, type:"ANIME" }
});
const knownStorageFields = {
    watched:0, episodes:12, category:"waiting", categorySource:"manual",
    categoryManuallyEdited:true, note:"合成資料保留測試", favorite:true, rating:6,
    updatedAt:timestamp, addedAt:timestamp
};

const pairs = reportedAniListIds.map((anilistId, index) => {
    const label = syntheticSeries[index];
    const priorId = 1840000000 + index;
    const priorTitle = label + " 第一季";
    const waitingTitle = label + (index === 0 ? " 第四季" : " 第二季");
    const endedCategory = ["completed","review","backlog"][index % 3];
    const prequelFormat = index === 4 ? "MOVIE" : index === 5 ? "OVA" : "TV";
    const prior = {
        id:`reproduction-earlier-${index}`, source:"anilist", sourceId:priorId, anilistId:priorId,
        title:priorTitle, groupTitle:label, format:prequelFormat,
        category:endedCategory, watched:endedCategory === "backlog" ? 0 : 12, episodes:12,
        year:2019 + index, startDate:{ year:2019 + index, month:2, day:15 },
        relations:[mediaEdge("SEQUEL",anilistId,waitingTitle,"TV")],
        note:"合成前作筆記", updatedAt:timestamp
    };
    const row = {
        ...knownStorageFields,
        id:`reproduction-waiting-${index}`, anilistId, title:waitingTitle, format:"TV",
        year:2028 + index, startDate:{ year:2028 + index, month:8, day:5 },
        seriesGroupTitle:label, source:"anilist", sourceId:anilistId
    };
    const edge = mediaEdge("PREQUEL", priorId, priorTitle, prequelFormat);
    switch (index) {
    case 0:
        row.relations = [edge];
        row.currentEpisode = 0;
        break;
    case 1:
        row.relations = { edges:[edge] };
        row.sourceId = String(anilistId);
        break;
    case 2:
        row.relations = [edge];
        delete row.source;
        row.dataSource = "AniList";
        break;
    case 3:
        row.relations = { edges:[edge] };
        delete row.sourceId;
        break;
    case 4:
        row.relations = [];
        break;
    case 5:
        row.relations = [];
        delete row.source;
        delete row.sourceId;
        delete row.year;
        delete row.startDate;
        break;
    }
    // The last row has only an incoming relation and a generated display title.
    return { prior, row, linkedByProviderEvidence:index !== 5 };
});

const standaloneWaiting = {
    ...knownStorageFields, id:"reproduction-standalone", title:"春雨收音機", format:"TV"
};
const deleted = {
    ...knownStorageFields, id:"reproduction-deleted", title:"銀杏燈火", deletedAt:timestamp,
    category:"_deleted", deletedFromCategory:"waiting"
};
const rowsKey = "anime_list_v8_8";
const backup = {
    schemaVersion:11,
    // Put waiting first in array order. The historical route still moves it
    // under the older series member's category by date.
    [rowsKey]:[...pairs.map(({row}) => row), standaloneWaiting, ...pairs.map(({prior}) => prior), deleted],
    watchHistory:[{ id:"reproduction-history", animeId:pairs[0].prior.id, episode:12, delta:1, at:timestamp, type:"normal" }]
};

module.exports = { backup, deleted, pairs, rowsKey, standaloneWaiting };
