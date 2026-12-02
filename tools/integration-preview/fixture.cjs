"use strict";

const rows = [
    [103572,"五等分的新娘","TV",2019],
    [109261,"五等分的新娘 第二季","TV",2021],
    [163327,"五等分的新娘∽","SPECIAL",2023],
    [131520,"五等分的新娘（劇場版）","MOVIE",2022],
    [177191,"五等分的新娘＊","SPECIAL",2024],
    [211709,"五等分的新娘【春夏秋冬】","TV",null],
    [116267,"總之就是很可愛","TV",2020],
    [127371,"總之就是非常可愛 ～SNS～","OVA",2021],
    [141212,"總之就是非常可愛 ～制服～","SPECIAL",2022],
    [141208,"總之就是很可愛 第二季","TV",2023],
    [166104,"總之就是很可愛【High School Days】","ONA",2023],
    [101291,"青春豬頭少年不會夢見兔女郎學姊","TV",2018],
    [104157,"青春豬頭少年不會夢到懷夢美少女","MOVIE",2019],
    [154967,"青春豬頭少年不會夢到嬌憐外出妹","MOVIE",2023],
    [161474,"青春豬頭少年不會夢到紅書包女孩","MOVIE",2023],
    [171046,"青春豬頭少年不會夢到聖誕服女郎","TV",2025],
    [199340,"青春豬頭少年不會夢到摯愛女朋友","MOVIE",2026]
];
const at = "2025-01-01T00:00:00.000Z";
const categories = ["backlog","review","completed","waiting","watching"];
const categoryCases = new Map([
    [103572,{category:"completed",watched:12}],
    [109261,{category:"completed",watched:12}],
    [211709,{category:"waiting",watched:0}]
]);
const relationsById = new Map(rows.map(([id]) => [id,[]]));
const publicWork = new Map(rows.map(([id,title,format]) => [id,{ id,type:"ANIME",title:{ native:title },format }]));
for (const chain of [
    [103572,109261,163327,131520,177191],
    [116267,127371,141212,141208,166104],
    [101291,104157,154967,161474,171046,199340]
]) {
    for (let index = 1; index < chain.length; index++) {
        const previous = chain[index - 1], next = chain[index];
        relationsById.get(previous).push({ relationType:"SEQUEL",node:publicWork.get(next) });
        relationsById.get(next).push({ relationType:"PREQUEL",node:publicWork.get(previous) });
    }
}
// The fixture models an announced sequel that has no saved backlink yet.
relationsById.get(177191).push({ relationType:"SEQUEL",node:publicWork.get(211709) });
const animeList = rows.map(([id,title,format,year],index) => ({
    id:`synthetic-${id}`,title,format,year,source:"anilist",sourceId:id,anilistId:id,
    relations:relationsById.get(id),
    category:categories[index % categories.length],categorySource:"manual",
    watched:index % 4,episodes:12,notes:"合成紀錄，僅供整合測試",rating:8,createdAt:at,updatedAt:at,
    ...categoryCases.get(id)
}));
animeList.push({id:"synthetic-deleted",title:"合成刪除標記",category:"_deleted",deletedFromCategory:"completed",deletedAt:at,createdAt:at});
module.exports = {
    schemaVersion:11,
    anime_list_v8_8:animeList,
    watchHistory:[{id:"synthetic-history-1",animeId:animeList[0].id,episode:1,delta:1,at,type:"normal"}]
};
