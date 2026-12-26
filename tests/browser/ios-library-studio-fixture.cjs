"use strict";

const sequel = {
    anilistId:"1900000991", kitsuId:"1900000992", title:"星光來信 新航線",
    url:"https://kitsu.app/anime/1900000992"
};
const publication = {
    qid:"Q900005001", title:"銀燈旅記", revision:980000001, isbn:"9781234567897", volume:4,
    date:"2025-04-16", sourceId:"1900000996", originalTitle:"銀灯の旅"
};

function withAnimeSourceEvidence(backup, animeId) {
    return { ...backup, anime_list_v8_8:backup.anime_list_v8_8.map(row =>
        row.id === animeId ? { ...row, anilistTitles:{ native:row.title },
            relations:[...(row.relations || []),{relationType:"SOURCE",node:{id:Number(publication.sourceId),
                type:"MANGA",format:"NOVEL",title:{native:publication.originalTitle}}}] } : row) };
}

function studioResponses(anime) {
    const originId = "1900000990";
    const relationId = "1900000993";
    const source = String(anime.anilistId);
    const ref = (type,id) => ({type,id});
    const edge = (type,id) => ({data:ref(type,id)});
    const mapping = (id, externalId, kitsuId) => ({
        ...ref("mappings",id), attributes:{externalSite:"anilist/anime",externalId},
        relationships:{item:edge("anime",kitsuId)}
    });
    const parentMap = mapping("1900000994",source,originId);
    const parent = {
        ...ref("anime",originId),
        attributes:{nsfw:false,subtype:"TV",startDate:anime.year+"-01-05",titles:{ja_jp:anime.title}},
        relationships:{
            mappings:{data:[ref("mappings",parentMap.id)]},
            mediaRelationships:{data:[ref("mediaRelationships",relationId)]}
        }
    };
    const relation = {
        ...ref("mediaRelationships",relationId), attributes:{role:"sequel"},
        relationships:{destination:edge("anime",sequel.kitsuId)}
    };
    const destination = {
        ...ref("anime",sequel.kitsuId),
        attributes:{nsfw:false,subtype:"TV",titles:{zh_tw:sequel.title},startDate:"2027-02-01"}
    };
    const kitsu = "/api/edge";
    return {
        source,
        kitsu:{
            [kitsu+"/mappings"]:{data:[parentMap],included:[parent]},
            [kitsu+"/anime/"+originId]:{data:parent,included:[parentMap,relation,destination]},
            [kitsu+"/anime/"+sequel.kitsuId+"/mappings"]:{data:[mapping("1900000995",sequel.anilistId,sequel.kitsuId)]}
        },
        guide:{status:200,data:{series:[{
            id:1900000997,state:"active",source:{anilist:{id:Number(publication.sourceId)}},has_anime:true,
            native_title:publication.originalTitle,original_language:"ja",type:"novel",status:"releasing",final_volume:"7",
            anime:{start:"Vol. 1 (S1) / Vol. 4 (S2)",end:"Vol. 3 (S1) / Vol. 6 (S2)"}
        }]}},
        sitelinks:{zhwiki:{title:publication.title}},
        book:{parse:{
            revid:publication.revision,properties:{wikibase_item:publication.qid},
            text:`<h2>輕小說</h2><table class="wikitable">
                <tr><th rowspan="2">冊數</th><th colspan="2">台灣驗收出版社</th></tr>
                <tr><th>發售日期</th><th>ISBN</th></tr>
                <tr><td>${publication.volume}</td><td>2025年4月16日</td><td>實體書 ISBN ${publication.isbn}</td></tr>
            </table>`
        }}
    };
}

module.exports = { publication, sequel, studioResponses, withAnimeSourceEvidence };
