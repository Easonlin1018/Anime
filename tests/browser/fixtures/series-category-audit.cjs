"use strict";

const createdAt = "2020-01-01T00:00:00.000Z";
const episodes = 12;
const now = "2025-05-02T12:00:00.000Z";

// All works and external IDs are invented. Edges deliberately include
// different release orders, categories and formats.
const series = [
    ["玻璃森林", [
        ["a-1", "玻璃森林 初章", 2021, "TV", "completed", 12],
        ["a-2", "玻璃森林 第二季", 2027, "TV", "waiting", 0]
    ]],
    ["星光來信", [
        ["b-1", "星光來信 前篇", 2016, "TV", "completed", 12],
        ["b-2", "星光來信 春令", 2019, "TV", "watching", 4, "currently-watching"],
        ["b-3", "星光來信 冬令", 2028, "TV", "waiting", 3]
    ]],
    ["風的手帳", [
        ["c-1", "風的手帳", 1999, "TV", "completed", 12],
        ["c-2", "風的手帳 雲門", 2003, "OVA", "review", 12],
        ["c-3", "風的手帳 無聲港", 2011, "MOVIE", "backlog", 0]
    ]],
    ["日光鐘塔", [
        ["d-1", "日光鐘塔 起點", 2013, "TV", "waiting", 0],
        ["d-2", "日光鐘塔 終點", 2017, "TV", "completed", 12]
    ]],
    ["月色島嶼", [
        ["e-1", "月色島嶼 駛入", 2010, "TV", "completed", 12],
        ["e-2", "月色島嶼 灘頭", 2011, "OVA", "waiting", 0],
        ["e-3", "月色島嶼 荒原", 2012, "MOVIE", "backlog", 0],
        ["e-4", "月色島嶼 靜夜", 2013, "TV", "review", 12],
        ["e-5", "月色島嶼 誓言", 2014, "TV", "watching", 0],
        ["e-6", "月色島嶼 港口", 2015, "TV", "completed", 12],
        ["e-7", "月色島嶼 夏至", 2029, "TV", "waiting", 0],
        ["e-8", "月色島嶼 立冬", 2030, "MOVIE", "backlog", 0],
        ["e-9", "月色島嶼 春潮", 2031, "TV", "review", 12],
        ["e-10", "月色島嶼 長明", 2032, "TV", "watching", 0]
    ]],
    [null, [["f-1", "空白港灣", 2014, "MOVIE", "completed", 12]]],
    [null, [["f-2", "空白港灣", 2029, "TV", "waiting", 0]]]
];

let nextMediaId = 1900000000;
const groups = series.map(([groupTitle, entries]) => {
    const members = entries.map(([id, title, year, format, category, watched, expected = category]) => ({
        anilistId:++nextMediaId,
        id:"category-audit-" + id,
        title, year, format, category, watched, expected
    }));
    return members.map((member, index) => {
        const makeRelation = (relationType, entry) => ({
            relationType, node:{ id:entry.anilistId, title:{ native:entry.title }, format:entry.format, type:"ANIME" }
        });
        const relations = [];
        if (index > 0) relations.push(makeRelation("PREQUEL", members[index - 1]));
        if (index + 1 < members.length) relations.push(makeRelation("SEQUEL", members[index + 1]));
        return {
            ...member,
            groupTitle, relations,
            source:"anilist", sourceId:member.anilistId, categorySource:"manual", categoryManuallyEdited:true,
            startDate:{ year:member.year, month:1, day:5 }, episodes, currentEpisode:member.watched,
            reviewWatched:member.category === "review" ? 3 : 0,
            rating:7, note:"此為分類驗收測試筆記", favorite:true, createdAt, updatedAt:now
        };
    });
});

const expected = groups.flat();
const deleted = { id:"category-audit-tombstone", title:"已刪除合成作品", category:"_deleted", deletedAt:now, createdAt };
const backup = {
    schemaVersion:11,
    // Interleave earliest/latest and reverse input to allow no special-casing
    // by import order, first members or known real AniList IDs.
    anime_list_v8_8:[...expected.map(({ expected, ...anime }) => anime).reverse(), deleted],
    watchHistory:[{id:"category-audit-history", animeId:groups[1][1].id, episode:4, delta:1, at:now, type:"normal"}]
};

module.exports = { groups, expected, deleted, backup };
