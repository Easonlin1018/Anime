import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { addDays, dateFromKey, extractActivityDates, extractEventDates, makeUtcDate, safeDate, taiwanToday } from "./event-dates.mjs";
import { articleKey, collapseEventEditions, eventDateFields, eventPublisherUrl, eventRecordIds, eventSessionEvidence, eventSourceFields, mergeEventRecords, publicEventUrl } from "./event-records.mjs";

const SCHEMA_VERSION = 7;

const RSS_URL =
    process.env.BAHAMUT_RSS_URL ||
    "https://gnn.gamer.com.tw/rss.xml";

const OUTPUT_FILE =
    process.env.OUTPUT_FILE ||
    "events.json";

const MAX_ARTICLE_FETCHES =
    Number(process.env.MAX_ARTICLE_FETCHES || 45);

const RECENT_UNDATED_DAYS =
    Number(process.env.RECENT_UNDATED_DAYS || 45);

const ARTICLE_DELAY_MS = Number(process.env.ARTICLE_DELAY_MS || 1400);
const ARCHIVE_DAYS = Number(process.env.ARCHIVE_DAYS || 365);
const PUBLISHER_ACTIVITY_INDEX = {
    name:"萌朧動漫情報網－快閃店",
    url:`https://www.moelong.com/moelongnews/archives/tag/${encodeURIComponent("快閃店")}`,
    articlePath:/^\/moelongnews\/archives\/\d+\/?$/u
};
const MAX_PUBLISHER_ARTICLES = 12;
const EXTERNAL_FEEDS = [
    { name: "Google News－台灣動漫活動", url: "https://news.google.com/rss/search?q=" + encodeURIComponent("台灣 動漫 活動 OR 快閃店 OR 動畫展") + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant", fetchArticle: false },
    { name: "Google News－官方主辦單位", url: "https://news.google.com/rss/search?q=" + encodeURIComponent("木棉花 OR 曼迪 OR 三創 OR 華山 OR 松菸 動漫") + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant", fetchArticle: false },

    // 大型展會專用來源：避免漫博、動漫節與展內作品名單漏抓。
    { name: "Google News－漫畫博覽會", url: "https://news.google.com/rss/search?q=" + encodeURIComponent("\"漫畫博覽會\" OR \"漫博\" 台北 世貿") + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant", fetchArticle: true },
    { name: "Google News－台中國際動漫節", url: "https://news.google.com/rss/search?q=" + encodeURIComponent("\"台中國際動漫節\" OR \"台中動漫節\" 臺中國際展覽館") + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant", fetchArticle: true },
    { name: "Google News－展會作品名單", url: "https://news.google.com/rss/search?q=" + encodeURIComponent("(漫博 OR 動漫節) (作品 OR 攤位 OR 商品 OR 活動 OR 舞台 OR 簽名)") + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant", fetchArticle: true }
];

const TAG_PAGES = [
    { tag: "快閃店", pages: 2 },
    { tag: "展覽", pages: 2 },
    { tag: "餐廳", pages: 2 },
    { tag: "主題咖啡廳", pages: 1 },
    { tag: "見面會", pages: 2 },
    { tag: "簽名會", pages: 2 },
    { tag: "漫畫博覽會", pages: 1 },
    { tag: "動漫節", pages: 1 }
];

const activityRules = [
    {
        type: "快閃店",
        keywords: [
            "快閃店", "快閃商店", "期間限定店",
            "期間限定商店", "限定商店",
            "pop up", "pop-up", "popup store"
        ]
    },
    {
        type: "主題餐廳／咖啡廳",
        keywords: [
            "主題咖啡", "聯名咖啡", "合作咖啡",
            "主題餐廳", "聯名餐廳", "合作餐廳",
            "期間限定咖啡", "主題 café", "主題 cafe"
        ]
    },
    {
        type: "展覽",
        keywords: [
            "特展", "動畫展", "漫畫展", "原畫展",
            "紀念展", "主題展", "互動體驗展",
            "迷宮探索展", "世界巡迴展"
        ]
    },
    {
        type: "見面會",
        keywords: [
            "見面會", "粉絲見面", "聲優活動",
            "聲優來台", "聲優來臺", "握手會"
        ]
    },
    {
        type: "簽名會",
        keywords: ["簽名會", "簽書會"]
    },
    {
        type: "舞台／演出",
        keywords: [
            "演唱會", "音樂會", "舞台劇",
            "音樂劇", "現場演出", "live 活動"
        ]
    },
    {
        type: "大型展會",
        keywords: [
            "漫畫博覽會", "漫畫博覽", "漫博",
            "國際動漫節", "動漫節", "動漫展",
            "同人展", "同人誌販售會", "動漫市集", "遊戲展"
        ]
    }
];

const locationRules = [
    ["台北", [
        "台北", "臺北", "華山", "松菸", "三創", "信義",
        "南港", "西門", "誠品 r79", "台北地下街",
        "臺北地下街", "中山地下街", "花博爭艷館", "花博爭豔館",
        "科教館", "新光南西", "新光三越 a11", "台北世貿"
    ]],
    ["新北", [
        "新北", "板橋", "新莊", "淡水", "中和", "永和",
        "三重", "林口", "新店", "裕隆城"
    ]],
    ["桃園", ["桃園", "中壢", "華泰名品城"]],
    ["新竹", ["新竹", "竹北", "巨城"]],
    ["苗栗", ["苗栗"]],
    ["台中", [
        "台中", "臺中", "草悟道", "勤美", "中友百貨",
        "lalaport 台中", "台中漢神", "漢神洲際"
    ]],
    ["彰化", ["彰化"]],
    ["南投", ["南投"]],
    ["雲林", ["雲林"]],
    ["嘉義", ["嘉義"]],
    ["台南", ["台南", "臺南"]],
    ["高雄", [
        "高雄", "駁二", "夢時代", "高雄流行音樂中心",
        "漢神巨蛋"
    ]],
    ["屏東", ["屏東"]],
    ["宜蘭", ["宜蘭"]],
    ["花蓮", ["花蓮"]],
    ["台東", ["台東", "臺東"]],
    ["全台", ["全台", "全臺", "北中南"]]
];

const taiwanWords = [
    "台灣", "臺灣", "來台", "來臺",
    "全台", "全臺", "台灣限定", "臺灣限定"
];

const foreignLocationWords = [
    "日本", "東京", "大阪", "京都", "名古屋", "橫濱",
    "神戶", "福岡", "北海道", "沖繩", "池袋", "澀谷",
    "韓國", "首爾", "釜山", "香港", "澳門",
    "中國大陸", "上海", "北京", "廣州", "深圳",
    "新加坡", "馬來西亞", "泰國", "曼谷",
    "japan", "tokyo", "osaka", "kyoto",
    "seoul", "hong kong", "singapore"
];
const foreignVenue = new RegExp(
    "(?:[在於]|(?:地點|會場|場地|場館)\\s*(?:[:：]|在|為|位於)\\s*)(?:" + foreignLocationWords.join("|") + ")",
    "iu"
);
const audiencePlace = /(?:[台臺](?:灣|北|中|南|東)|新北|桃園|新竹|苗栗|彰化|南投|雲林|嘉義|高雄|屏東|宜蘭|花蓮|全[台臺])(?=\s*(?:的\s*)?(?:粉絲|觀眾|讀者|居民|玩家|旅客|民眾))/gu;

const onlineOnlyWords = [
    "線上活動", "遊戲內活動", "登入活動", "登入獎勵",
    "儲值活動", "轉蛋活動", "限時副本", "伺服器活動",
    "事前登錄", "事前預約", "虛寶", "序號", "卡池",
    "版本更新", "改版活動", "限定召喚", "活動關卡",
    "活動副本", "活動任務"
];

const physicalWords = [
    "快閃店", "快閃商店", "限定店", "限定商店",
    "咖啡", "café", "cafe", "餐廳", "特展", "動畫展",
    "漫畫展", "原畫展", "紀念展", "主題展", "見面會",
    "簽名會", "演唱會", "音樂會", "舞台劇", "市集",
    "販售會", "會場", "百貨", "購物中心", "三創", "華山",
    "松菸", "駁二", "入場", "門票", "售票", "開幕", "開展"
];

const organizerPages = [
    { hostname:"www.goodsmile.com", path:/^\/zh\/event\/\d+\/?$/, publisher:"Good Smile Company" },
    { hostname:"geight.io", path:/^\/geight-official\/[^/]+\/?$/, publisher:"G-EIGHT" },
    { hostname:"tokyo-revengers-anime.com", path:/^\/news\/archives\/\d+\/?$/, publisher:"東京卍復仇者動畫官方網站" }
];

function organizerPageFor(url) {
    const direct = eventPublisherUrl(url);
    if (!direct) return null;
    const page = new URL(direct);
    return page.protocol === "https:" && !page.port
        ? organizerPages.find(rule => rule.hostname === page.hostname && rule.path.test(page.pathname)) : null;
}

const fetchHeaders = {
    "User-Agent":
        "Mozilla/5.0 (X11; Linux x86_64) " +
        "AppleWebKit/537.36 Chrome/126 Safari/537.36 " +
        "TaiwanAnimeEventRadar/3.1",
    "Accept":
        "text/html,application/xhtml+xml,application/rss+xml," +
        "application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.5",
    "Referer": "https://gnn.gamer.com.tw/"
};

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeText(value = "") {
    return String(value)
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function includesAny(text, words) {
    const normalized = normalizeText(text);
    return words.some(word =>
        normalized.includes(normalizeText(word))
    );
}

function decodeEntities(value = "") {
    return String(value)
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
        .replace(/&nbsp;/gi, " ")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&mdash;/gi, "—")
        .replace(/&ndash;/gi, "–")
        .replace(/&amp;/gi, "&")
        .replace(/&#(\d+);/g, (_, n) =>
            String.fromCodePoint(Number(n))
        )
        .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
            String.fromCodePoint(parseInt(n, 16))
        );
}

function stripHtml(value = "") {
    return decodeEntities(value)
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function cleanSummary(value, title = "") {
    let text = stripHtml(value)
        .replace(/【以下內容為廠商提供資料原文】/g, "")
        .replace(/\d+\s*人推！/g, "")
        .replace(/^\s*(?:其他|動漫|PC|手機|TV)\s*/i, "")
        .trim();

    if (title && text.includes(title)) {
        text = text.slice(text.lastIndexOf(title) + title.length).trim();
    }

    if (text.includes("繼續閱讀")) {
        const parts = text
            .split("繼續閱讀")
            .map(part => part.trim())
            .filter(Boolean);

        text = parts.at(-1) || "";

        if (title && text.includes(title)) {
            text = text.slice(text.lastIndexOf(title) + title.length).trim();
        }
    }

    return text
        .replace(/^\s*[>\"'，、：:。-]+/, "")
        .replace(/\s+/g, " ")
        .trim();
}

function getTag(block, tagName) {
    const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
        `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
        "i"
    );
    const match = block.match(pattern);
    return match ? decodeEntities(match[1]).trim() : "";
}

function getMeta(html, property) {
    const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
        new RegExp(
            `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,
            "i"
        ),
        new RegExp(
            `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
            "i"
        )
    ];

    for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match) return decodeEntities(match[1]).trim();
    }

    return "";
}

function truncate(value, maxLength = 280) {
    const text = String(value || "").trim();
    return text.length <= maxLength
        ? text
        : `${text.slice(0, maxLength - 1)}…`;
}

function normalizeGnnUrl(rawUrl) {
    if (!rawUrl) return "";

    try {
        const url = new URL(
            decodeEntities(rawUrl),
            "https://gnn.gamer.com.tw/"
        );

        if (url.hostname !== "gnn.gamer.com.tw") return "";

        if (
            !url.pathname.includes("detail.php") ||
            !url.searchParams.get("sn")
        ) {
            return "";
        }

        url.hash = "";
        return url.toString();
    } catch {
        return "";
    }
}

function makeId(url) {
    try {
        const sn = new URL(url).searchParams.get("sn");
        if (sn) return `gnn-${sn}`;
    } catch {}

    return `gnn-${crypto
        .createHash("sha256")
        .update(url)
        .digest("hex")
        .slice(0, 16)}`;
}

function articleNumber(item) {
    const match = String(item.id || "").match(/gnn-(\d+)/);
    return match ? Number(match[1]) : 0;
}

function classifyActivity(title, summary = "") {
    const titleText = normalizeText(title);
    const summaryText = normalizeText(summary);

    for (const rule of activityRules) {
        if (
            rule.keywords.some(keyword =>
                titleText.includes(normalizeText(keyword))
            )
        ) {
            return rule.type;
        }
    }

    for (const rule of activityRules) {
        if (
            rule.keywords.some(keyword =>
                summaryText.includes(normalizeText(keyword))
            )
        ) {
            return rule.type;
        }
    }

    return "";
}

function detectLocations(text) {
    const normalized = normalizeText(text);
    const locations = [];

    for (const [label, keywords] of locationRules) {
        if (
            keywords.some(keyword =>
                normalized.includes(normalizeText(keyword))
            )
        ) {
            locations.push(label);
        }
    }

    if (!locations.includes("台北") && /(?<![東北])京站/u.test(normalized)) locations.push("台北");
    return [...new Set(locations)];
}

export function eventLocationEvidence(primary, body = "") {
    const titleAndSummary = primary.replace(audiencePlace, " ");
    const article = body.slice(0, 1800).replace(audiencePlace, " ");
    const primaryLocations = detectLocations(titleAndSummary);
    const locations = primaryLocations.length ? primaryLocations : detectLocations(article);
    const corpus = `${titleAndSummary} ${article}`;
    const domesticVenue = /(?:來[台臺]|[在於赴到抵][台臺]灣|[台臺]灣(?:站|場|首站|巡迴|會場)|[台臺]灣.{0,8}(?:登場|開展|舉辦|舉行)|全[台臺]|北中南)/u.test(corpus);
    const foreignOnly = (includesAny(primary, foreignLocationWords) || foreignVenue.test(corpus))
        && !locations.length && !domesticVenue;
    return { locations, foreignOnly, hasTaiwan:!foreignOnly && (locations.length > 0 || includesAny(corpus, taiwanWords)) };
}

export function verifiedEventStreetAddress(body) {
    const addresses = new Set();
    const label = /(?:^|[\n。；;])\s*(?:活動地點|活動地址|會場地址|地址|地點|會場)\s*[:：|｜]\s*([^\n。；;]+)/gu;
    const street = /^(?:\d{3,5}\s*)?[\p{Script=Han}]{2,4}[縣市][\p{Script=Han}]{1,4}[區鄉鎮市][\p{Script=Han}\d\s]{1,26}(?:大道|路|街)[\p{Script=Han}\d\s]{0,20}?\d+(?:\s*之\s*\d+|-\d+)?\s*號(?:\s*\d+\s*(?:樓|F))?/u;
    for (const match of (body || "").normalize("NFKC").matchAll(label)) {
        const address = match[1].trim().match(street)?.[0];
        if (address) addresses.add(address.replace(/\s+/gu,""));
    }
    return addresses.size === 1 ? [...addresses][0] : undefined;
}

const venueNames = [
    "華山 1914 文化創意產業園區", "華山1914文化創意產業園區", "華山 1914", "華山1914",
    "松山文創園區", "松菸", "三創生活園區", "台北世貿一館", "臺北世貿一館",
    "南港展覽館", "花博爭艷館", "花博爭豔館", "台北地下街", "臺北地下街",
    "中山地下街", "誠品生活南西", "新光三越台北南西店", "新光三越台南新天地",
    "新光三越信義新天地", "DREAM PLAZA", "夢時代購物中心", "高雄夢時代",
    "駁二藝術特區", "高雄流行音樂中心", "漢神巨蛋", "華泰名品城",
    "LaLaport 台中", "台中中友百貨", "中友百貨", "巨城購物中心", "Big City 遠東巨城"
];

function extractVenue(text) {
    const source = String(text || "");
    const normalized = normalizeText(source);
    for (const venue of venueNames) {
        if (normalized.includes(normalizeText(venue))) return venue;
    }
    const genericPatterns = [
        /(?:台北|臺北|新北|桃園|新竹|台中|臺中|台南|臺南|高雄)?[^，。；\n]{0,18}(?:新光三越|遠東百貨|誠品生活|SOGO|LaLaport|夢時代|大遠百)[^，。；\n]{0,14}/i,
        /(?:華山|松菸|三創|駁二|世貿|展覽館|文化中心|流行音樂中心)[^，。；\n]{0,18}/i
    ];
    for (const pattern of genericPatterns) {
        const match = source.match(pattern)?.[0]?.replace(/^[\s，、。；：:]+|[\s，、。；：:]+$/g, "").trim();
        if (match && match.length >= 2 && match.length <= 45) return match;
    }
    return "";
}

function extractAdmission(text) {
    const source = String(text || "");
    let admissionType = "待確認";
    if (/(?:免費入場|免費參觀|免門票|自由入場|入場免費|免費活動)/i.test(source)) admissionType = "免費入場";
    else if (/(?:抽選|抽籤|中選|得獎者|名額抽出)/i.test(source)) admissionType = "抽選制";
    else if (/(?:整理券|號碼牌|入場券發放|排隊券)/i.test(source)) admissionType = "整理券";
    else if (/(?:事前預約|線上預約|預約制|需預約|預約入場)/i.test(source)) admissionType = "需預約";
    else if (/(?:低消|消費滿|憑消費|購買指定商品|消費入場)/i.test(source)) admissionType = "消費入場";
    else if (/(?:門票|售票|票價|購票|預售票|全票|套票)/i.test(source)) admissionType = "購票入場";

    const feeMatch = source.match(/(?:NT\$|NTD\s*|新台幣\s*)?\d{2,5}\s*元(?:\s*(?:起|以上))?/i)?.[0] || "";
    return { admissionType, feeText: feeMatch.replace(/\s+/g, " ").trim() };
}

function normalizeWorkCandidate(value) {
    const cleaned = decodeEntities(stripHtml(String(value || "")))
        .replace(/^[\s•●◆◇■□▪▫・\-–—,，、:：;；|｜]+/, "")
        .replace(/[\s•●◆◇■□▪▫・\-–—,，、:：;；|｜]+$/, "")
        .replace(/^(?:參展作品|作品陣容|作品列表|主題作品|動畫作品|漫畫作品|作品|IP)\s*[:：]?\s*/i, "")
        .replace(/\s*(?:快閃店|限定店|簽名會|舞台活動|周邊商品|週邊商品|商品|攤位)\s*$/i, "")
        .replace(/\s+/g, " ")
        .trim();

    if (cleaned.length < 2 || cleaned.length > 120) return "";
    if (/^(?:活動|展覽|動漫|動畫|漫畫|小說|電影|舞台|商品|周邊|攤位|會場|台北|臺北|台中|臺中|高雄|台南|臺南|桃園)$/i.test(cleaned)) return "";
    if (/^(?:https?:\/\/|www\.)/i.test(cleaned)) return "";
    if (/^\d{1,4}(?:[\/.\-年月日～~至]\d{1,4})+$/.test(cleaned)) return "";
    return cleaned;
}

function extractWorkTitles(text) {
    const source = decodeEntities(stripHtml(String(text || "")));
    const found = new Set();

    const quotedPatterns = [
        /《([^》]{1,120})》/g,
        /「([^」]{2,120})」/g,
        /『([^』]{2,120})』/g,
        /【([^】]{2,120})】/g,
        /“([^”]{2,120})”/g,
        /"([^"\n]{2,120})"/g
    ];

    for (const pattern of quotedPatterns) {
        for (const match of source.matchAll(pattern)) {
            const value = normalizeWorkCandidate(match[1]);
            if (value) found.add(value);
        }
    }

    // 支援「參展作品：A、B、C」及展會內的長作品清單，不限定任何特定動漫。
    const listPatterns = [
        /(?:參展作品|作品陣容|作品列表|主題作品|動畫作品|漫畫作品|收錄作品|登場作品|合作作品|IP\s*陣容)\s*[:：]\s*([^\n。]{2,1000})/gi,
        /(?:包含|集結|網羅|帶來|推出)\s+([^\n。]{2,700})\s+(?:等)?(?:作品|IP|動畫|漫畫)/gi
    ];

    for (const pattern of listPatterns) {
        for (const match of source.matchAll(pattern)) {
            const parts = String(match[1] || "").split(
                /\s*(?:、|，|,|\/|／|\||｜|•|●|◆|◇|■|□|▪|▫|；|;|\n)\s*/
            );
            for (const part of parts) {
                const value = normalizeWorkCandidate(part);
                if (value) found.add(value);
            }
        }
    }

    return [...found].slice(0, 100);
}

function parseJsonLd(html) {
    const blocks = [
        ...String(html).matchAll(
            /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
        )
    ];

    const objects = [];

    function flatten(value) {
        if (Array.isArray(value)) {
            value.forEach(flatten);
            return;
        }

        if (!value || typeof value !== "object") return;

        objects.push(value);

        if (Array.isArray(value["@graph"])) {
            value["@graph"].forEach(flatten);
        }
    }

    for (const block of blocks) {
        try {
            flatten(JSON.parse(decodeEntities(block[1]).trim()));
        } catch {}
    }

    return objects;
}

function extractPublicationDate(html, jsonObjects, fallbackDate) {
    const candidates = [
        getMeta(html, "article:published_time"),
        getMeta(html, "datePublished"),
        ...jsonObjects.map(item => item.datePublished),
        ...jsonObjects.map(item => item.dateCreated)
    ];

    for (const value of candidates) {
        const date = safeDate(value);
        if (date) return date;
    }

    const timeMatch = html.match(
        /<time[^>]+datetime=["']([^"']+)["']/i
    );
    if (timeMatch) {
        const date = safeDate(timeMatch[1]);
        if (date) return date;
    }

    const visibleMatch = stripHtml(html.slice(0, 80000)).match(
        /(?:發表|發布|刊登|更新|新聞日期|日期)[^0-9]{0,24}(20\d{2})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})日?/
    );

    if (visibleMatch) {
        return makeUtcDate(
            Number(visibleMatch[1]),
            Number(visibleMatch[2]),
            Number(visibleMatch[3])
        );
    }

    return safeDate(fallbackDate);
}

function articleBodyHtml(html, organizerPage) {
    const doc = String(html).replace(/<(script|style|nav|aside|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    const content = /<div\b[^>]*\bclass=["'][^"']*\bGN-lbox3B\b[^"']*["'][^>]*>/i.exec(doc)
        || (organizerPage && /<div\b[^>]*\bclass=["'][^"']*\bsingle__content\b[^"']*["'][^>]*>/i.exec(doc));
    if (!content) return /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(doc)?.[1]
        || (organizerPage && /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(doc)?.[1]) || "";
    const start = content.index + content[0].length;
    const divTags = /<\/?div\b[^>]*>/gi;
    divTags.lastIndex = start;
    let depth = 1;
    for (const tag of doc.matchAll(divTags)) {
        depth += tag[0].startsWith("</") ? -1 : 1;
        if (depth === 0) return doc.slice(start, tag.index);
    }
    return "";
}

function articleBodyText(value) {
    return String(value || "")
        .replace(/<\/(?:div|p|li|tr|h[1-6])\s*>|<br\b[^>]*>/gi, "\n")
        .split(/\r?\n/).map(stripHtml).filter(Boolean).join("\n");
}

export function extractEventArticle(html, fallback, finalUrl = fallback.url) {
    const jsonObjects = parseJsonLd(html);
    const articleObject = jsonObjects.find(item => {
        const type = item?.["@type"];
        const types = Array.isArray(type) ? type : [type];
        return types.some(value =>
            ["NewsArticle", "Article", "ReportageNewsArticle"].includes(value)
        );
    }) || {};

    const originalTitle = stripHtml(
        articleObject.headline ||
        getMeta(html, "og:title") ||
        getMeta(html, "twitter:title")
    )
        .replace(/\s*[-|｜]\s*巴哈姆特.*$/i, "")
        .trim();

    const title = originalTitle || fallback.title;
    const rawSummary =
        articleObject.description ||
        getMeta(html, "og:description") ||
        getMeta(html, "description");

    const direct = eventPublisherUrl(finalUrl);
    const page = direct && new URL(direct);
    const organizer = organizerPageFor(direct);
    const articleBody = articleBodyText(articleObject.articleBody || articleBodyHtml(html, organizer));
    const articleSummary = cleanSummary(rawSummary, title);
    const summary = articleSummary || cleanSummary(fallback.summary || fallback.description, title);
    const publishedDate = extractPublicationDate(
        html,
        jsonObjects,
        fallback.publishedAt
    );

    const declared = eventPublisherUrl(getMeta(html, "og:url") || articleObject.url);
    const canonicalArticle = direct && declared && articleKey(direct) === articleKey(declared);
    const isGnn = page?.hostname === "gnn.gamer.com.tw" && Boolean(normalizeGnnUrl(direct));
    const reportedProvider = eventSourceFields(fallback).articleProvider;
    const publishedName = articleObject.publisher?.name || getMeta(html, "og:site_name");
    const feedName = reportedProvider?.url && page?.hostname === new URL(reportedProvider.url).hostname ? reportedProvider.name : "";
    const publisher = organizer?.publisher || (isGnn ? "巴哈姆特 GNN" : stripHtml(publishedName || feedName));
    const organizerDates = organizer && extractActivityDates({ body:articleBody, publishedAt:publishedDate });
    const official = organizerDates?.dateConfidence === "high" && organizerDates.role === "event";
    const sameListedArticle = !fallback.publisherIndexArticle || (direct && articleKey(direct) === articleKey(fallback.url));
    const verified = canonicalArticle && sameListedArticle && originalTitle && articleBody && publisher && (!organizer || official)
        ? { method:official ? "organizer-page" : "publisher-page", role:official ? "organizer" : "media", publisher, url:direct } : null;

    return {
        ...fallback,
        title,
        summary: truncate(summary || articleBody, 420),
        articleSummary,
        articleBody: truncate(articleBody, 18000),
        publishedAt: publishedDate?.toISOString() || null,
        articleFetched: true,
        url:verified?.url || fallback.url,
        discoveryUrl:fallback.discoveryUrl || (direct !== fallback.url ? publicEventUrl(fallback.url) : ""),
        articleProvider:verified ? { name:publisher, url:page.origin } : reportedProvider,
        publisherVerification:verified
    };
}

function determineEventStatus(dateInfo, publishedAt, today) {
    const start = dateFromKey(dateInfo.startDate);
    const end = dateFromKey(dateInfo.endDate);
    const published = safeDate(publishedAt);

    if (start && start > addDays(today, 450)) {
        return { keep:false, status:"too-far", reason:"tooFar" };
    }

    if (end && end < today) {
        return { keep: false, status: "expired", reason: "expired" };
    }

    if (start && end) {
        return {
            keep: true,
            status: start > today ? "upcoming" : "ongoing",
            reason: ""
        };
    }

    if (end) return { keep:true, status:"ongoing-unconfirmed", reason:"" };
    if (start && start > today) return { keep:true, status:"upcoming", reason:"" };

    if (!published) {
        return { keep: false, status: "unknown", reason: "missingDate" };
    }

    const age = Math.floor((today.getTime() - taiwanToday(published).getTime()) / 86400000);

    if (age > RECENT_UNDATED_DAYS) {
        return { keep: false, status: "unknown", reason: "undatedOld" };
    }

    return {
        keep: true,
        status: start ? "ongoing-unconfirmed" : "date-unknown",
        reason: ""
    };
}

function isExpoNoise(title, type) {
    if (type !== "大型展會") return false;

    if (!/【(?:TiCA|漫博)\d+】/i.test(title)) return false;

    return !/(?:簽名會|見面會|演出|活動資訊|開幕|登場|舉辦|展期|門票|總整理|日期|時間)/.test(title);
}

export function evaluateArticle(item, today, counters = {}) {
    const title = item.title || "";
    const summary = item.summary || "";
    const body = item.articleBody || "";
    const type = classifyActivity(title, summary);

    if (!type) {
        counters.notActivity++;
        return null;
    }

    if (isExpoNoise(title, type)) {
        counters.expoNoise++;
        return null;
    }

    const primaryText = `${title} ${summary}`;

    if (
        includesAny(primaryText, onlineOnlyWords) &&
        !includesAny(primaryText, physicalWords)
    ) {
        counters.onlineRemoved++;
        return null;
    }

    const { locations:finalLocations, hasTaiwan, foreignOnly } = eventLocationEvidence(primaryText, body);
    if (foreignOnly) {
        counters.foreignRemoved++;
        return null;
    }

    if (!hasTaiwan) {
        counters.noTaiwanRemoved++;
        return null;
    }

    const source = eventSourceFields(item);
    if (item.publisherIndexArticle && !source.publisherVerification) return null;
    const dateInfo = extractActivityDates({ title, summary:source.publisherVerification ? item.articleSummary : summary,
        body:source.publisherVerification ? body : "", publishedAt:item.publishedAt });

    const status = determineEventStatus(
        dateInfo,
        item.publishedAt,
        today
    );
    const venue = extractVenue(`${title} ${summary} ${body.slice(0, 2600)}`);
    const address = source.publisherVerification ? verifiedEventStreetAddress(body) : undefined;
    const admission = extractAdmission(`${title} ${summary} ${body.slice(0, 2600)}`);
    const workTitles = extractWorkTitles(`${title} ${summary} ${body}`);
    const sessionTimes = eventSessionEvidence(title, summary, source.publisherVerification ? body : "");
    const savedSummary = truncate(summary, 320);

    if (!status.keep || dateInfo.retrospective) {
        counters[`${status.reason}Removed`] =
            (counters[`${status.reason}Removed`] || 0) + 1;
        if (dateInfo.retrospective) counters.recapRemoved = (counters.recapRemoved || 0) + 1;
        // Carry dated coverage into reconciliation so a previously active occurrence can be corrected.
        if (!dateInfo.endDate || (!dateInfo.retrospective && status.status !== "expired")) return null;
    }

    return {
        id: item.id,
        title,
        summary: savedSummary,
        url: item.url,
        ...source,
        discoveryUrl:item.discoveryUrl || undefined,
        discoverySource: item.discoverySource,
        sourceTag: item.sourceTag || "",
        type:dateInfo.retrospective ? "活動回顧" : type,
        locations: finalLocations.length > 0
            ? finalLocations
            : ["台灣"],
        confidence: finalLocations.length > 0 ? "high" : "candidate",
        publishedAt: item.publishedAt || null,
        ...eventDateFields(dateInfo, source),
        eventStatus: dateInfo.retrospective ? "expired" : status.status,
        retrospective: dateInfo.retrospective || undefined,
        venue,
        ...(address ? { address } : {}),
        admissionType: admission.admissionType,
        feeText: admission.feeText,
        workTitles,
        ...(sessionTimes.length ? { sessionTimes } : {}),
        searchCorpus: truncate([title, savedSummary, ...workTitles, dateInfo.evidenceText].filter(Boolean).join("\n"), 1400),
        verification:verifiedDateText(dateInfo, status.status)
    };
}

function sortEvents(events, today) {
    const statusRank = {
        ongoing: 0,
        "ongoing-unconfirmed": 1,
        upcoming: 2,
        "date-unknown": 3
    };

    return [...events].sort((a, b) => {
        const rankA = statusRank[a.eventStatus] ?? 9;
        const rankB = statusRank[b.eventStatus] ?? 9;

        if (rankA !== rankB) return rankA - rankB;

        const dateA =
            dateFromKey(a.eventStartDate)?.getTime() ||
            safeDate(a.publishedAt)?.getTime() ||
            today.getTime();

        const dateB =
            dateFromKey(b.eventStartDate)?.getTime() ||
            safeDate(b.publishedAt)?.getTime() ||
            today.getTime();

        return rankA <= 1 ? dateB - dateA : dateA - dateB;
    });
}

async function fetchTextWithRetries(url, attempts = 4, timeout = 25000, includeFinalUrl = false) {
    let lastError = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(url, { redirect:"follow", signal:controller.signal, headers:fetchHeaders });
            if (response.status === 429) {
                const retryAfter = Number(response.headers.get("retry-after") || 0);
                const waitMs = Math.max(retryAfter * 1000, 12000 * attempt) + Math.floor(Math.random() * 2500);
                const error = new Error(`HTTP 429 Too Many Requests; wait ${waitMs}ms`);
                error.rateLimited = true;
                if (attempt < attempts) { await delay(waitMs); continue; }
                throw error;
            }
            if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
            const text = await response.text();
            return includeFinalUrl ? { text, finalUrl:response.url } : text;
        } catch (error) {
            lastError = error;
            if (attempt < attempts && !error.rateLimited) await delay(1800 * attempt + Math.floor(Math.random() * 900));
        } finally { clearTimeout(timer); }
    }
    throw lastError || new Error("讀取失敗");
}

function makeExternalId(url, title) {
    return `ext-${crypto.createHash("sha256").update(`${url}|${title}`).digest("hex").slice(0,16)}`;
}

export function rssArticleProvider(block) {
    const node = /<source\b([^>]*)>([\s\S]*?)<\/source>/i.exec(block);
    const name = node && stripHtml(node[2]);
    if (!name) return null;
    const raw = /\burl\s*=\s*["']([^"']+)["']/i.exec(node[1])?.[1];
    const url = raw && eventPublisherUrl(decodeEntities(raw));
    return { name, ...(url ? { url } : {}) };
}

export function parseGenericRss(xml, sourceName, fetchArticle = false) {
    const blocks = String(xml).match(/<item\b[\s\S]*?<\/item>/gi) || [];
    return blocks.map(block => {
        const title = stripHtml(getTag(block,"title")).replace(/\s+-\s+[^-]+$/, "").trim();
        const url = stripHtml(getTag(block,"link")) || stripHtml(getTag(block,"guid"));
        const rawDescription = getTag(block,"description");
        const articleProvider = rssArticleProvider(block);
        const cleanedDescription = cleanSummary(rawDescription, title);
        const summary = cleanedDescription === articleProvider?.name ? "" : truncate(cleanedDescription, 1200);
        return {
            id: makeExternalId(url,title),
            title,
            url,
            summary,
            publishedAt: safeDate(stripHtml(getTag(block,"pubDate")))?.toISOString() || null,
            discoverySource: sourceName,
            discoveryUrl: publicEventUrl(url),
            sourceTag: "外部來源",
            articleProvider,
            isRss: true,
            skipFetch: !fetchArticle && !organizerPageFor(url),
            articleFetched: false,
            externalArticle: fetchArticle
        };
    }).filter(item => item.url && item.title);
}

export function parsePublisherActivityIndex(html) {
    const { name,url:indexUrl,articlePath } = PUBLISHER_ACTIVITY_INDEX;
    const origin = new URL(indexUrl).origin;
    const attribute = (tag,key) => new RegExp(`(?:^|\\s)${key}\\s*=\\s*(["'])(.*?)\\1`,"i").exec(tag)?.[2];
    const hrefs = new Map();
    for (const [,tag,content] of String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/giu)) {
        if (!attribute(tag,"rel")?.toLowerCase().split(/\s+/).includes("bookmark")) continue;
        const href = attribute(tag,"href");
        if (!href) continue;
        let article;
        try { article = new URL(decodeEntities(href),indexUrl); } catch { continue; }
        if (article.origin !== origin || article.username || article.password || !articlePath.test(article.pathname)) continue;
        const url = origin + article.pathname.replace(/\/$/u,"");
        const title = stripHtml(content);
        if (title && !hrefs.has(url)) hrefs.set(url,{
            id:makeExternalId(url,""), title, url, discoveryUrl:url, discoverySource:name,
            sourceTag:"外部來源", publisherIndexArticle:true
        });
        if (hrefs.size >= MAX_PUBLISHER_ARTICLES) break;
    }
    return [...hrefs.values()];
}

export async function fetchPublisherActivityIndex() {
    const {text,finalUrl} = await fetchTextWithRetries(PUBLISHER_ACTIVITY_INDEX.url,2,12000,true);
    if (articleKey(finalUrl) !== articleKey(PUBLISHER_ACTIVITY_INDEX.url)) throw new Error("活動索引導向非預期頁面");
    const articles = parsePublisherActivityIndex(text);
    if (!articles.length) throw new Error("活動索引無可解析的原文連結");
    return articles;
}

function parseRss(xml) {
    const blocks =
        String(xml).match(/<item\b[\s\S]*?<\/item>/gi) || [];

    return blocks.map(block => {
        const title = stripHtml(getTag(block, "title"));
        return {
            id: makeId(
                normalizeGnnUrl(
                    stripHtml(getTag(block, "link")) ||
                    stripHtml(getTag(block, "guid"))
                )
            ),
            title,
            url: normalizeGnnUrl(
                stripHtml(getTag(block, "link")) ||
                stripHtml(getTag(block, "guid"))
            ),
            summary: cleanSummary(
                getTag(block, "description") ||
                getTag(block, "content:encoded"),
                title
            ),
            publishedAt:
                safeDate(stripHtml(getTag(block, "pubDate")))
                    ?.toISOString() || null,
            discoverySource: "RSS",
            sourceTag: "",
            source: "巴哈姆特 GNN",
            isRss: true,
            articleFetched: false
        };
    }).filter(item => item.url && item.title);
}

function parseTagPage(html, sourceTag) {
    const anchorPattern =
        /<a\b[^>]*href=["']([^"']*detail\.php\?[^"']*sn=\d+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;

    const byUrl = new Map();
    let match;

    while ((match = anchorPattern.exec(html)) !== null) {
        const url = normalizeGnnUrl(match[1]);
        const title = stripHtml(match[2]);

        if (!url || !title) continue;
        if (/^(?:繼續閱讀|更多|read more)$/i.test(title)) continue;

        const id = makeId(url);
        const previous = byUrl.get(id);

        if (!previous || title.length > previous.title.length) {
            byUrl.set(id, {
                id,
                title,
                url,
                summary: "",
                publishedAt: null,
                discoverySource: `標籤：${sourceTag}`,
                sourceTag,
                source: "巴哈姆特 GNN",
                isRss: false,
                articleFetched: false
            });
        }
    }

    return [...byUrl.values()];
}

function mergeRawItems(items) {
    const byId = new Map();

    for (const item of items) {
        if (!item.id || !item.url) continue;

        const previous = byId.get(item.id);

        if (!previous) {
            byId.set(item.id, item);
            continue;
        }

        byId.set(item.id, {
            ...previous,
            ...item,
            title:
                item.title.length > previous.title.length
                    ? item.title
                    : previous.title,
            summary: item.summary || previous.summary,
            publishedAt: item.publishedAt || previous.publishedAt,
            isRss: item.isRss || previous.isRss,
            sourceTag: item.sourceTag || previous.sourceTag,
            discoverySource: [
                previous.discoverySource,
                item.discoverySource
            ]
                .filter(Boolean)
                .filter((value, index, array) => array.indexOf(value) === index)
                .join("、")
        });
    }

    return [...byId.values()];
}

async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let nextIndex = 0;

    async function run() {
        while (true) {
            const index = nextIndex++;
            if (index >= items.length) return;
            results[index] = await worker(items[index], index);
        }
    }

    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, run)
    );

    return results;
}

async function collectSources(sourceErrors, counters) {
    const rssItems = [], tagItems = [], externalItems = [];
    try { rssItems.push(...parseRss(await fetchTextWithRetries(RSS_URL))); }
    catch (error) { if (error.rateLimited) counters.rateLimited++; sourceErrors.push({source:"GNN RSS",error:String(error.message||error)}); }
    for (const config of TAG_PAGES) {
        for (let page=1; page<=config.pages; page++) {
            const url="https://gnn.gamer.com.tw/search_tag.php"+`?q=${encodeURIComponent(config.tag)}`+(page>1?`&page=${page}`:"");
            try { tagItems.push(...parseTagPage(await fetchTextWithRetries(url,2),config.tag)); }
            catch (error) { if (error.rateLimited) counters.rateLimited++; sourceErrors.push({source:`標籤 ${config.tag} 第 ${page} 頁`,error:String(error.message||error)}); }
            await delay(900);
        }
    }
    for (const feed of EXTERNAL_FEEDS) {
        try { externalItems.push(...parseGenericRss(await fetchTextWithRetries(feed.url,3), feed.name, Boolean(feed.fetchArticle))); }
        catch (error) { sourceErrors.push({source:feed.name,error:String(error.message||error)}); }
    }
    try { externalItems.push(...await fetchPublisherActivityIndex()); }
    catch (error) { sourceErrors.push({source:PUBLISHER_ACTIVITY_INDEX.name,error:String(error.message||error)}); }
    return { rssItems, tagItems, externalItems };
}

function selectArticleCandidates(rawItems, existingEvents = []) {
    const publisherItems = rawItems.filter(item => item.publisherIndexArticle);
    const normalItems = rawItems.filter(item => !item.publisherIndexArticle);
    const rss = normalItems
        .filter(item => item.isRss)
        .sort((a, b) => articleNumber(b) - articleNumber(a));

    const rssIds = new Set(rss.map(item => item.id));

    const tagOnly = normalItems
        .filter(item => !rssIds.has(item.id))
        .sort((a, b) => articleNumber(b) - articleNumber(a));

    const existingIds = new Set(existingEvents.map(event => event.id));
    const external = normalItems.filter(item => item.skipFetch);
    const newItems = [...rss, ...tagOnly].filter(item => !existingIds.has(item.id));
    const refreshItems = [...rss, ...tagOnly].filter(item => existingIds.has(item.id)).slice(0, 8);
    return [...publisherItems, ...external, ...newItems.slice(0, MAX_ARTICLE_FETCHES), ...refreshItems];
}

async function enrichArticles(items, sourceErrors, counters) {
    const results = [];
    for (const item of items) {
        if (item.skipFetch) { results.push(item); continue; }
        try {
            const { text, finalUrl } = await fetchTextWithRetries(item.url, 3, 22000, true);
            counters.articleFetchSuccess++;
            const original = extractEventArticle(text,item,finalUrl);
            if (original.publisherVerification) results.push(original);
            else if (item.publisherIndexArticle) sourceErrors.push({source:`文章 ${item.id}`,error:"無法核對活動索引所列原文"});
            else results.push(item);
        } catch (error) {
            counters.articleFetchFailure++;
            if (error.rateLimited) counters.rateLimited++;
            sourceErrors.push({source:`文章 ${item.id}`,error:String(error.message||error)});
            if (item.isRss && item.summary && item.publishedAt) results.push(item);
        }
        await delay(ARTICLE_DELAY_MS + Math.floor(Math.random()*500));
    }
    return results;
}

export async function readExistingData(file = OUTPUT_FILE) {
    try {
        const parsed = JSON.parse(
            await fs.readFile(file, "utf8")
        );

        return {
            meta:
                parsed?.meta && typeof parsed.meta === "object"
                    ? parsed.meta
                    : {},
            events:
                Array.isArray(parsed?.events)
                    ? parsed.events
                    : [],
            archive:Array.isArray(parsed?.archive) ? parsed.archive : []
        };
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return { meta: {}, events: [], archive: [] };
    }
}

async function writeJson(data) {
    const directory = path.dirname(OUTPUT_FILE);

    if (directory && directory !== ".") {
        await fs.mkdir(directory, { recursive: true });
    }

    await fs.writeFile(
        OUTPUT_FILE,
        `${JSON.stringify(data, null, 2)}\n`,
        "utf8"
    );
}

function verifiedDateText(dates, status) {
    if (status === "date-unknown") return "文章近期發布，但程式無法確認完整活動日期，請先查看原文。";
    if (!dates.startDate && dates.endDate) return "只擷取到結束日期，開始日期請查看原文確認。";
    return dates.endDate ? "已自動擷取活動期間，仍請以原文與主辦方公告為準。" : "只擷取到開始日期，結束日期請查看原文確認。";
}

export function reparseStoredEvent(event) {
    const source = eventSourceFields(event);
    const carried = { ...event, ...source };
    if (event.dateEvidence?.kind === "verified" && source.publisherVerification &&
        articleKey(event.dateEvidence.url) === articleKey(source.publisherVerification.url)) return carried;
    const parsed = extractActivityDates({ ...event, body:String(event.searchCorpus || "").slice(0, 12000) });
    // A stored date alone cannot prove that the activity is running or has ended.
    const repaired = { ...carried, ...eventDateFields(parsed, {}), retrospective:parsed.retrospective || undefined };
    if (parsed.retrospective) repaired.type = "活動回顧";
    if (parsed.retrospective || event.eventStartDate !== parsed.startDate || event.eventEndDate !== parsed.endDate) {
        repaired.verification = verifiedDateText(parsed, parsed.startDate || parsed.endDate ? "" : "date-unknown");
    }
    return repaired;
}

export function reconcileEventCatalog(existing, freshEvents, today, now) {
    const storedArchive = collapseEventEditions(existing.archive.map(reparseStoredEvent));
    const merged = mergeEventRecords(existing.events.map(reparseStoredEvent), freshEvents, storedArchive);
    const active = [], expired = [];
    for (const row of merged.events) {
        const status = determineEventStatus({
            startDate:row.eventStartDate, endDate:row.eventEndDate
        }, row.publishedAt, today);
        if (status.keep && !row.retrospective) active.push({ ...row, eventStatus:status.status });
        else expired.push({ ...row, eventStatus:row.retrospective || status.status === "expired" ? "expired" : "date-unknown", archivedAt:now.toISOString() });
    }
    const activeIds = new Set(active.flatMap(eventRecordIds));
    const archiveCutoff = addDays(today, -ARCHIVE_DAYS);
    const retainedArchive = [...storedArchive, ...expired].filter(event => {
        const ended = dateFromKey(event.eventEndDate) || safeDate(event.archivedAt) || safeDate(event.publishedAt);
        return event.id && !eventRecordIds(event).some(id => activeIds.has(id)) && ended && ended >= archiveCutoff;
    });
    const archive = collapseEventEditions(retainedArchive).sort((a, b) =>
        String(b.eventEndDate || b.publishedAt || "").localeCompare(String(a.eventEndDate || a.publishedAt || "")));
    const previousIds = new Set([...existing.events, ...existing.archive].flatMap(eventRecordIds));
    const events = sortEvents(active, today);
    const newEvents = events.filter(event => !eventRecordIds(event).some(id => previousIds.has(id)));
    return { events, archive, newEvents, carriedCount:events.filter(event => event.lastSeenAt !== now.toISOString()).length };
}

export function eventFailureSnapshot(existing, now, sourceErrors) {
    return {
        meta: {
            ...existing.meta,
            schemaVersion:SCHEMA_VERSION,
            sourceName:"巴哈姆特 GNN＋Google News 多來源",
            sourceUrl:RSS_URL,
            updatedAt:now.toISOString(),
            lastAttemptAt:now.toISOString(),
            fetchStatus:"error",
            lastError:"RSS 與標籤頁都沒有取得任何資料",
            sourceErrors,
            storedEventCount:existing.events.length,
            archiveCount:existing.archive.length,
            note:"本次讀取失敗，已保留上一次成功資料。"
        },
        events:existing.events,
        archive:existing.archive
    };
}

async function notifyNewEvents(events) {
    if (!events.length) return;
    const lines = events.slice(0,8).map(event => `• ${event.title}${event.eventStartDate ? `（${event.eventStartDate}）` : ""}`).join("\n");
    const text = `發現 ${events.length} 個新動漫活動\n${lines}`;
    const tasks = [];
    if (process.env.DISCORD_WEBHOOK_URL) tasks.push(fetch(process.env.DISCORD_WEBHOOK_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({content:text.slice(0,1900)})}));
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) tasks.push(fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:process.env.TELEGRAM_CHAT_ID,text})}));
    if (process.env.RESEND_API_KEY && process.env.EMAIL_TO) tasks.push(fetch("https://api.resend.com/emails",{method:"POST",headers:{"content-type":"application/json",authorization:`Bearer ${process.env.RESEND_API_KEY}`},body:JSON.stringify({from:process.env.EMAIL_FROM||"Anime Radar <onboarding@resend.dev>",to:[process.env.EMAIL_TO],subject:`發現 ${events.length} 個新動漫活動`,text})}));
    await Promise.allSettled(tasks);
}

async function main() {
    const now = new Date();
    const today = taiwanToday(now);
    const existing = await readExistingData();
    const sourceErrors = [];

    const counters = {
        articleFetchSuccess: 0,
        articleFetchFailure: 0,
        notActivity: 0,
        expoNoise: 0,
        recapRemoved: 0,
        onlineRemoved: 0,
        foreignRemoved: 0,
        noTaiwanRemoved: 0,
        expiredRemoved: 0,
        undatedOldRemoved: 0,
        missingDateRemoved: 0,
        tooFarRemoved: 0,
        rateLimited: 0
    };

    const { rssItems, tagItems, externalItems } = await collectSources(sourceErrors, counters);
    const rawItems = mergeRawItems([...rssItems, ...tagItems, ...externalItems]);

    if (rawItems.length === 0) {
        await writeJson(eventFailureSnapshot(existing, now, sourceErrors));
        return;
    }

    const candidates = selectArticleCandidates(rawItems, existing.events);
    const enriched = (
        await enrichArticles(candidates, sourceErrors, counters)
    ).filter(Boolean);

    const freshEvents = [];
    for (const item of enriched) {
        const event = evaluateArticle(item, today, counters);
        if (event) freshEvents.push({ ...event, discoveredAt: now.toISOString(), lastSeenAt: now.toISOString() });
    }
    const { events:finalEvents, archive, newEvents, carriedCount } = reconcileEventCatalog(existing, freshEvents, today, now);
    await notifyNewEvents(newEvents);

    const fetchStatus =
        sourceErrors.length > 0 ? "partial" : "success";

    const output = {
        meta: {
            schemaVersion: SCHEMA_VERSION,
            sourceName: "巴哈姆特 GNN＋Google News＋媒體活動索引",
            sourceUrl: RSS_URL,
            updatedAt: now.toISOString(),
            lastSuccessfulUpdateAt: now.toISOString(),
            fetchStatus,
            fetchedRssCount: rssItems.length,
            fetchedTagItemCount: tagItems.length,
            fetchedExternalItemCount: externalItems.length,
            uniqueNewsCount: rawItems.length,
            articleCandidateCount: candidates.length,
            articleFetchSuccessCount: counters.articleFetchSuccess,
            articleFetchFailureCount: counters.articleFetchFailure,
            matchedEventCount: freshEvents.length,
            newEventCount: newEvents.length,
            cachedEventCount: carriedCount,
            rateLimitedCount: counters.rateLimited,
            archiveCount: archive.length,
            storedEventCount: finalEvents.length,
            expiredRemovedCount: counters.expiredRemoved,
            recapRemovedCount: counters.recapRemoved,
            undatedOldRemovedCount: counters.undatedOldRemoved,
            missingDateRemovedCount: counters.missingDateRemoved,
            foreignRemovedCount: counters.foreignRemoved,
            nonActivityRemovedCount:
                counters.notActivity + counters.expoNoise,
            sourceErrors: sourceErrors.slice(0, 30),
            note:
                "只保留正在進行、即將開始，或近期發布但日期待確認的台灣實體動漫活動。舊活動、已落幕文章與被相鄰文章污染的摘要會被排除。"
        },
        events: finalEvents,
        archive
    };

    await writeJson(output);

    console.log(
        `完成：RSS ${rssItems.length} 則，` +
        `標籤頁 ${tagItems.length} 筆，` +
        `外部來源 ${externalItems.length} 則，` +
        `文章成功 ${counters.articleFetchSuccess} 篇，` +
        `保留 ${finalEvents.length} 則活動，` +
        `排除過期 ${counters.expiredRemoved} 則。`
    );
}

function runSelfTests() {
    const today = makeUtcDate(2026, 7, 10);
    const tests = [
        {
            name: "已過期範圍",
            text: "自 2026 年 5 月 15 日起至 5 月 21 日在台北舉辦快閃店",
            publishedAt: "2026-05-15T00:00:00Z",
            type: "快閃店",
            keep: false
        },
        {
            name: "未來展覽",
            text: "2026 年 7 月 15 日至 8 月 30 日在台北三創舉行展覽",
            publishedAt: "2026-06-20T00:00:00Z",
            type: "展覽",
            keep: true,
            start: "2026-07-15",
            end: "2026-08-30"
        },
        {
            name: "限時五日",
            text: "快閃店 4/23 起限時五日於新店裕隆城登場",
            publishedAt: "2026-04-20T00:00:00Z",
            type: "快閃店",
            keep: false,
            start: "2026-04-23",
            end: "2026-04-27"
        },
        {
            name: "預售日期不能蓋過活動日期",
            text: "動畫展 7 月 20 日台中登場，預售票 6/24 正式啟售",
            publishedAt: "2026-06-20T00:00:00Z",
            type: "展覽",
            keep: true,
            start: "2026-07-20"
        }
    ];

    for (const test of tests) {
        const dates = extractEventDates(
            test.text,
            test.publishedAt
        );
        const status = determineEventStatus(
            dates,
            test.publishedAt,
            today
        );

        if (status.keep !== test.keep) {
            throw new Error(`${test.name} keep 判斷失敗`);
        }

        if (test.start && dates.startDate !== test.start) {
            throw new Error(
                `${test.name} start 錯誤：${dates.startDate}`
            );
        }

        if (test.end && dates.endDate !== test.end) {
            throw new Error(
                `${test.name} end 錯誤：${dates.endDate}`
            );
        }
    }

    console.log("日期與過期活動過濾測試通過。");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.env.SELF_TEST === "1") runSelfTests();
    else await main();
}
