import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { extractActivityDates } from "./event-dates.mjs";
import { articleKey, collapseEventEditions, eventDateFields, eventRecordIds, eventSessionEvidence, eventSourceFields, mergeEventRecords, publicEventUrl } from "./event-records.mjs";
import { eventLocationEvidence, extractEventArticle, fetchPublisherActivityIndex, reparseStoredEvent, rssArticleProvider, verifiedEventStreetAddress } from "./update-events.mjs";

const ROOT = process.cwd();
const EVENTS_FILE = path.join(ROOT, "events.json");
const RESULTS_DIR = path.join(ROOT, "search-results");
const QUERY = String(process.env.QUERY || "").trim().slice(0, 160);
const REQUEST_ID = String(process.env.REQUEST_ID || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 80);
const MAX_RSS_QUERIES = Number(process.env.MAX_RSS_QUERIES || 18);
const MAX_ARTICLE_FETCHES = Number(process.env.MAX_ARTICLE_FETCHES || 28);
const ARTICLE_DELAY_MS = Number(process.env.ARTICLE_DELAY_MS || 650);
const UNDATED_MAX_AGE_DAYS = Number(process.env.UNDATED_MAX_AGE_DAYS || 180);
const SINGLE_DATE_GRACE_DAYS = Number(process.env.SINGLE_DATE_GRACE_DAYS || 21);
const SEARCH_HISTORY_DAYS = Number(process.env.SEARCH_HISTORY_DAYS || 420);

const EVENT_TERMS = [
    "漫畫博覽會", "漫博", "動漫節", "動畫節", "快閃店", "快閃", "展覽",
    "特展", "原畫展", "簽名會", "見面會", "舞台活動", "攤位", "主題店",
    "期間限定店", "聯名活動", "合作活動", "主題咖啡", "咖啡廳", "應援活動",
    "pop-up", "popup", "exhibition", "festival", "event"
];

const VENUES = [
    "台北世貿一館", "臺北世貿一館", "台北世貿", "臺北世貿", "南港展覽館",
    "臺中國際展覽館", "台中國際展覽館", "華山1914文化創意產業園區", "華山1914",
    "松山文創園區", "松菸", "三創生活園區", "三創", "新光三越", "夢時代",
    "統一時代百貨", "誠品生活", "台北地下街", "臺北地下街"
];

const USER_AGENT = "AnimeEventRadar/10.5 (+https://github.com/Easonlin1018/Anime)";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function normalize(value) {
    return String(value || "")
        .normalize("NFKC")
        .toLowerCase()
        .replace(/\((?:動畫|anime|tv)\)|（(?:動畫|anime|tv)）/gi, " ")
        .replace(/(?:電視動畫|動畫版|劇場版|電影版|第\s*\d+\s*[季期])/gi, " ")
        .replace(/[\s\u3000・·!！?？:：,，.。\-–—_~～()（）\[\]【】《》「」『』\/\\]/g, "");
}

function decodeEntities(value) {
    return String(value || "")
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function stripHtml(value) {
    return decodeEntities(String(value || ""))
        .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function getTag(block, tag) {
    const match = String(block).match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
    return match?.[1] || "";
}

function truncate(value, max = 500) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function hash(value) {
    return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 18);
}

function liveArticleId(url) {
    const key = articleKey(url);
    return key ? `live-${hash(`article\n${key}`)}` : "";
}

function originalArticleUrl(item) {
    return publicEventUrl(item.upstreamArticleUrl) || publicEventUrl(item.discoveryUrl) || publicEventUrl(item.url);
}

function safeDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function taiwanToday() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Taipei",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

function dateKeyToUtc(value) {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return Number.isNaN(date.getTime()) ? null : date;
}

function daysBetweenDateKeys(a, b) {
    const left = dateKeyToUtc(a);
    const right = dateKeyToUtc(b);
    if (!left || !right) return null;
    return Math.round((left.getTime() - right.getTime()) / 86400000);
}

function daysSince(value) {
    const date = safeDate(value);
    if (!date) return null;
    return Math.floor((Date.now() - date.getTime()) / 86400000);
}

function currentTaiwanYear() {
    return Number(taiwanToday().slice(0, 4));
}

function googleAfterDate() {
    const date = new Date(Date.now() - SEARCH_HISTORY_DAYS * 86400000);
    return date.toISOString().slice(0, 10);
}

async function fetchText(url, { attempts = 3, timeout = 22000 } = {}) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(url, {
                redirect: "follow",
                signal: controller.signal,
                headers: {
                    "user-agent": USER_AGENT,
                    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "accept-language": "zh-TW,zh;q=0.9,en;q=0.6,ja;q=0.5"
                }
            });
            if (response.status === 429) {
                const wait = Math.max(Number(response.headers.get("retry-after") || 0) * 1000, 3000 * attempt);
                if (attempt < attempts) {
                    await delay(wait + Math.floor(Math.random() * 500));
                    continue;
                }
            }
            if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
            return {
                text: await response.text(),
                finalUrl: response.url,
                contentType: response.headers.get("content-type") || ""
            };
        } catch (error) {
            lastError = error;
            if (attempt < attempts) await delay(800 * attempt);
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastError || new Error("讀取失敗");
}

async function searchWikipediaAliases(query) {
    const cleaned = String(query || "")
        .replace(/\((?:動畫|anime|tv)\)|（(?:動畫|anime|tv)）/gi, " ")
        .replace(/(?:電視動畫|動畫版)/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (!cleaned) return [];

    const searchUrl = new URL("https://zh.wikipedia.org/w/api.php");
    searchUrl.search = new URLSearchParams({
        action:"query", list:"search", srsearch:cleaned, srlimit:"5",
        srnamespace:"0", format:"json", origin:"*"
    }).toString();
    const searchResponse = await fetch(searchUrl, { headers:{ "user-agent":USER_AGENT } });
    if (!searchResponse.ok) throw new Error(`Wikipedia search HTTP ${searchResponse.status}`);
    const searchJson = await searchResponse.json();
    const results = searchJson?.query?.search || [];
    const best = results.find(item => /動畫|輕小說|漫畫|電視/.test(stripHtml(item.snippet || ""))) || results[0];
    if (!best?.title) return [];

    const pageUrl = new URL("https://zh.wikipedia.org/w/api.php");
    pageUrl.search = new URLSearchParams({
        action:"query", prop:"langlinks|redirects", titles:best.title,
        lllimit:"max", redirects:"1", format:"json", origin:"*"
    }).toString();
    const pageResponse = await fetch(pageUrl, { headers:{ "user-agent":USER_AGENT } });
    if (!pageResponse.ok) return [best.title];
    const pageJson = await pageResponse.json();
    const page = Object.values(pageJson?.query?.pages || {})[0] || {};
    const langlinks = Array.isArray(page.langlinks) ? page.langlinks : [];
    const preferred = langlinks
        .filter(link => ["ja", "en", "zh-yue", "zh-min-nan"].includes(link.lang))
        .map(link => link["*"])
        .filter(Boolean);
    return [page.title || best.title, ...preferred];
}

async function queryAniList(search) {
    const graphql = `
        query ($search: String) {
            Media(search: $search, type: ANIME) {
                id
                title { romaji english native userPreferred }
                synonyms
                format
                seasonYear
            }
        }
    `;
    const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "application/json" },
        body: JSON.stringify({ query: graphql, variables: { search } })
    });
    if (!response.ok) throw new Error(`AniList HTTP ${response.status}`);
    const json = await response.json();
    return json?.data?.Media || null;
}

async function resolveAniListAliases(query) {
    const cleaned = String(query || "")
        .replace(/\((?:動畫|anime|tv)\)|（(?:動畫|anime|tv)）/gi, " ")
        .replace(/(?:電視動畫|動畫版)/gi, " ")
        .replace(/\s+/g, " ")
        .trim();

    const wikiAliases = await searchWikipediaAliases(cleaned).catch(() => []);
    const candidates = [cleaned, ...wikiAliases].filter(Boolean);
    let media = null;
    for (const candidate of candidates.slice(0, 6)) {
        try {
            media = await queryAniList(candidate);
            if (media) break;
        } catch {}
    }

    const values = [
        query,
        cleaned,
        ...wikiAliases,
        media?.title?.userPreferred,
        media?.title?.romaji,
        media?.title?.english,
        media?.title?.native,
        ...(Array.isArray(media?.synonyms) ? media.synonyms : [])
    ].filter(Boolean);

    const seen = new Set();
    const aliases = [];
    for (const value of values) {
        const clean = String(value).trim();
        const key = normalize(clean);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        aliases.push(clean);
    }
    return { media, aliases: aliases.slice(0, 40) };
}

function usableAlias(alias) {
    const compact = normalize(alias);
    if (compact.length >= 4) return true;
    return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(alias) && compact.length >= 2;
}

function buildSearchQueries(aliases) {
    const useful = aliases.filter(usableAlias).slice(0, 9);
    const queries = [];
    const add = (engine, label, query, url) => queries.push({ engine, label, query, url });
    const year = currentTaiwanYear();
    const nextYear = year + 1;
    const after = googleAfterDate();

    for (const alias of useful) {
        const quoted = `"${alias.replace(/"/g, "")}"`;
        const eventWords = `(漫博 OR 動漫節 OR 快閃店 OR 展覽 OR 簽名會 OR 主題店 OR 攤位 OR 舞台活動)`;
        const q1 = `${quoted} 台灣 ${eventWords} (${year} OR ${nextYear}) after:${after}`;
        const q2 = `${quoted} (漫畫博覽會 OR 台北國際動漫節 OR 台中國際動漫節 OR 攤位 OR 舞台活動) (${year} OR ${nextYear})`;
        add("Google News", alias, q1, `https://news.google.com/rss/search?q=${encodeURIComponent(q1)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`);
        add("Bing News", alias, q2, `https://www.bing.com/news/search?q=${encodeURIComponent(q2)}&format=rss&setlang=zh-hant&cc=tw`);
        if (queries.length >= MAX_RSS_QUERIES) break;
    }
    return queries.slice(0, MAX_RSS_QUERIES);
}

export function parseSearchRss(xml, source, searchAlias) {
    const blocks = String(xml).match(/<item\b[\s\S]*?<\/item>/gi) || [];
    return blocks.map(block => {
        const title = stripHtml(getTag(block, "title")).replace(/\s+-\s+[^-]+$/, "").trim();
        const link = publicEventUrl(stripHtml(getTag(block,"link")));
        const guid = publicEventUrl(stripHtml(getTag(block,"guid")));
        const url = link || guid;
        const upstreamArticleUrl = guid || url;
        const articleProvider = rssArticleProvider(block);
        const description = stripHtml(getTag(block, "description"));
        const publishedRaw = stripHtml(getTag(block, "pubDate"));
        return {
            id:liveArticleId(upstreamArticleUrl),
            title,
            url,
            description:description === articleProvider?.name ? "" : description,
            publishedAt: safeDate(publishedRaw)?.toISOString() || null,
            discoverySource: source,
            discoveryUrl:url,
            upstreamArticleUrl,
            articleProvider,
            searchAlias
        };
    }).filter(item => item.title && item.id && item.url);
}

function matchedAliases(corpus, aliases) {
    const raw = String(corpus || "").normalize("NFKC").toLowerCase();
    const compact = normalize(raw);
    return aliases.filter(alias => {
        const clean = String(alias).normalize("NFKC").toLowerCase().trim();
        const normalized = normalize(alias);
        if (!usableAlias(alias)) return false;
        if (clean.length >= 3 && raw.includes(clean)) return true;
        return normalized.length >= 3 && compact.includes(normalized);
    });
}

function containsAny(text, terms) {
    const lower = String(text || "").toLowerCase();
    return terms.some(term => lower.includes(String(term).toLowerCase()));
}

function datesFromArticle(item) {
    const original = Boolean(item.publisherVerification);
    const dates = extractActivityDates({ title:item.title,
        summary:original ? item.articleSummary : item.description,
        body:original ? item.articleBody : "", publishedAt:item.publishedAt });
    return { ...dates, start:dates.startDate, end:dates.endDate };
}

function extractVenue(text) {
    const found = VENUES.find(venue => String(text).includes(venue));
    if (found) return found.replace(/^臺/, "台");
    const match = String(text).match(/(?:於|在|地點[:：]?|會場[:：]?)\s*([^，。；;\n]{3,35}(?:館|園區|中心|百貨|廣場|展場|會館|空間|店))/);
    return truncate(match?.[1] || "", 60);
}

function detectType(text) {
    const source = String(text);
    if (/漫畫博覽會|漫博|動漫節|動畫節/.test(source)) return "大型展會";
    if (/快閃|期間限定店|主題店|pop-?up/i.test(source)) return "快閃店";
    if (/簽名會|見面會/.test(source)) return "簽名會／見面會";
    if (/原畫展|特展|展覽|exhibition/i.test(source)) return "展覽";
    if (/主題咖啡|咖啡廳/.test(source)) return "主題餐飲";
    return "動漫活動";
}

function detectAdmission(text) {
    const source = String(text);
    if (/免費入場|免費參觀|免門票|自由入場/.test(source)) return "免費入場";
    if (/預約|事前登記/.test(source)) return "需預約";
    if (/抽選|抽籤/.test(source)) return "抽選制";
    if (/整理券/.test(source)) return "整理券";
    if (/購票|售票|票價|門票/.test(source)) return "購票入場";
    if (/低消|消費滿|消費即可/.test(source)) return "消費入場";
    return "待確認";
}

function eventStatus(start, end, publishedAt, corpus = "") {
    const today = taiwanToday();
    if (end && end < today) return "expired";
    if (start && start > today) return "upcoming";

    if (start && !end) {
        const daysAfterStart = daysBetweenDateKeys(today, start);
        if (daysAfterStart !== null && daysAfterStart > SINGLE_DATE_GRACE_DAYS) {
            const openEnded = /即日起|起至|開始販售|開幕|長期|常設|持續舉辦|展期未定/.test(String(corpus));
            const recentPublication = (daysSince(publishedAt) ?? 9999) <= UNDATED_MAX_AGE_DAYS;
            if (!openEnded || !recentPublication) return "date-unknown";
            return "ongoing-unconfirmed";
        }
        return "ongoing-unconfirmed";
    }

    if (start && end) return "ongoing";
    if (end) return "ongoing-unconfirmed";
    return "date-unknown";
}

function explicitYears(text) {
    return [...String(text || "").matchAll(/(?:^|\D)(20\d{2})(?:\D|$)/g)]
        .map(match => Number(match[1]))
        .filter(year => year >= 2000 && year <= currentTaiwanYear() + 3);
}

function candidateRecency(item, dates, corpus) {
    const today = taiwanToday();
    const year = currentTaiwanYear();
    const publicationAge = daysSince(item.publishedAt);
    const years = explicitYears(corpus);
    const newestExplicitYear = years.length ? Math.max(...years) : null;

    if (dates.end && dates.end < today) {
        return { keep:false, reason:"活動結束日期已過" };
    }

    if (dates.start && !dates.end) {
        const daysAfterStart = daysBetweenDateKeys(today, dates.start);
        if (daysAfterStart !== null && daysAfterStart > SINGLE_DATE_GRACE_DAYS) {
            const openEnded = /即日起|起至|長期|常設|持續舉辦|展期未定/.test(String(corpus));
            if (!openEnded || (publicationAge ?? 9999) > UNDATED_MAX_AGE_DAYS) {
                return { keep:false, reason:"只有舊的開始日期，未提供仍在進行的證據" };
            }
        }
    }

    if (!dates.start && !dates.end) {
        if (publicationAge === null || publicationAge > UNDATED_MAX_AGE_DAYS) {
            return { keep:false, reason:`無活動日期且新聞超過 ${UNDATED_MAX_AGE_DAYS} 天` };
        }
        if (newestExplicitYear !== null && newestExplicitYear < year) {
            return { keep:false, reason:`文章只出現過去年份 ${newestExplicitYear}` };
        }
    }

    if (dates.start && dates.start.slice(0, 4) < String(year) && !dates.end) {
        const daysAfterStart = daysBetweenDateKeys(today, dates.start);
        if (daysAfterStart !== null && daysAfterStart > SINGLE_DATE_GRACE_DAYS) {
            return { keep:false, reason:"活動開始日期屬於過去年度" };
        }
    }

    return { keep:true, reason:"目前或未來活動" };
}

function isStoredLiveSearchEvent(event) {
    return event?.sourceTag === "即時搜尋" || String(event?.discoverySource || "").startsWith("即時搜尋：");
}

function staleStoredLiveSearchEvent(event) {
    if (!isStoredLiveSearchEvent(event)) return false;
    if (event.retrospective) return true;
    const corpus = [event.title, event.summary, event.searchCorpus].filter(Boolean).join(" ");
    const dates = {
        start: event.eventStartDate || null,
        end: event.eventEndDate || null
    };
    const recency = candidateRecency({ publishedAt:event.publishedAt }, dates, corpus);
    return !recency.keep || eventStatus(dates.start, dates.end, event.publishedAt, corpus) === "expired";
}

export function searchArticleFromResponse(item, { text, finalUrl }) {
    const article = extractEventArticle(text,item,finalUrl);
    if (!article.publisherVerification) return item;
    if (articleKey(article.url) !== articleKey(originalArticleUrl(item))) {
        const discovery = eventLocationEvidence([item.title,item.description].filter(Boolean).join(" "));
        const published = eventLocationEvidence([article.title,article.articleSummary].filter(Boolean).join(" "),article.articleBody);
        // A redirected ticket page can cover more than one stop. Its dates cannot verify a separately named RSS stop.
        if (discovery.locations.length === 1 && published.locations.length
            && (published.locations.length > 1 || published.locations[0] !== discovery.locations[0])) return { ...item,url:article.url };
    }
    return article;
}

export function evaluateSearchCandidate(item, aliases) {
    const upstreamArticleUrl = originalArticleUrl(item);
    const id = liveArticleId(upstreamArticleUrl);
    if (!id) return null;
    const source = eventSourceFields(item);
    if (item.publisherIndexArticle && !source.publisherVerification) return null;
    const body = source.publisherVerification ? item.articleBody : "";
    const summary = source.publisherVerification ? item.articleSummary : item.description;
    const corpus = [item.title, summary, body].filter(Boolean).join(" ");
    const matches = matchedAliases(corpus, aliases);
    if (!matches.length) return null;
    if (!containsAny(corpus, EVENT_TERMS)) return null;

    const { hasTaiwan, locations } = eventLocationEvidence([item.title, summary].filter(Boolean).join(" "), body);
    if (!hasTaiwan) return null;

    const dates = datesFromArticle(item);
    if (dates.retrospective) return null;
    const recency = candidateRecency(item, dates, corpus);
    if (!recency.keep) return null;
    const venue = extractVenue(corpus);
    const address = verifiedEventStreetAddress(body);
    const fullArticle = Boolean(source.publisherVerification && body);
    const sessionTimes = eventSessionEvidence(item.title,summary,body);
    let score = 45;
    score += Math.min(matches.length * 6, 24);
    if (fullArticle) score += 10;
    if (dates.start || dates.end) score += 10;
    if (locations.length || venue) score += 8;
    if (matches.some(alias => normalize(item.title).includes(normalize(alias)))) score += 8;
    score = Math.min(score, 99);
    const savedSummary = truncate(summary || body || "", 520);

    return {
        id,
        title: item.title.replace(/\s+-\s+[^-]+$/, "").trim(),
        summary: savedSummary,
        url: item.url,
        discoveryUrl:publicEventUrl(item.discoveryUrl) || upstreamArticleUrl,
        upstreamArticleUrl,
        ...source,
        discoverySource: `即時搜尋：${item.discoverySource}`,
        sourceTag: "即時搜尋",
        type: detectType(corpus),
        locations,
        venue,
        ...(address ? { address } : {}),
        admissionType: detectAdmission(corpus),
        confidence: score >= 82 ? "high" : score >= 65 ? "medium" : "low",
        confidenceScore: score,
        matchedAliases: [...new Set(matches)].slice(0, 20),
        workTitles: [...new Set(matches)].slice(0, 20),
        ...(sessionTimes.length ? { sessionTimes } : {}),
        publishedAt: item.publishedAt,
        ...eventDateFields(dates, source),
        eventStatus: eventStatus(dates.start, dates.end, item.publishedAt, corpus),
        verification: fullArticle
            ? "已核對刊登媒體原文，日期與地點仍請以主辦方公告為準。"
            : "新聞索引提供候選線索，刊登媒體原文與活動資訊待確認。",
        searchCorpus: truncate([item.title, savedSummary, ...matches, dates.evidenceText].filter(Boolean).join("\n"), 1500),
        liveSearchQuery: QUERY,
        liveSearchRequestId: REQUEST_ID,
        recencyReason: recency.reason,
        discoveredAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString()
    };
}

async function readEvents() {
    try {
        const raw = JSON.parse(await fs.readFile(EVENTS_FILE, "utf8"));
        return {
            meta: raw?.meta || {},
            events: Array.isArray(raw?.events) ? raw.events : [],
            archive: Array.isArray(raw?.archive) ? raw.archive : []
        };
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return { meta: {}, events: [], archive: [] };
    }
}

async function writeJson(file, data) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function publishedArticleKeys(event) {
    const sources = Array.isArray(event.eventSources) ? event.eventSources : [];
    return new Set([event.url, ...sources.map(source => source?.url)].map(articleKey).filter(Boolean));
}

function upstreamArticleKeys(event) {
    const sources = Array.isArray(event.eventSources) ? event.eventSources : [];
    return new Set([event.discoveryUrl,event.upstreamArticleUrl, ...sources.map(source => source?.discoveryUrl)].map(articleKey).filter(Boolean));
}

function legacyPublicationId(event) {
    return event.url && `live-${hash(event.url)}`;
}

function reconnectLegacyPublications(active, archive, candidates) {
    const records = [...active.map(row => ({row, archived:false})), ...archive.map(row => ({row, archived:true}))];
    const legacy = records.filter(({row}) => row.id && row.id === legacyPublicationId(row));
    const scopes = candidates.map(row => ({published:publishedArticleKeys(row), upstream:upstreamArticleKeys(row)}));
    const protectedRows = new Set();
    const claims = new Map();
    for (const previous of legacy) {
        const {row} = previous;
        const published = articleKey(row.url);
        const related = scopes.flatMap((scope,index) => scope.published.has(published) ? [index] : []);
        if (!related.length) continue;
        protectedRows.add(row);
        const evidence = articleKey(row.discoveryUrl);
        if (!evidence || (evidence === published && related.length > 1)) continue;
        const matches = related.filter(index => scopes[index].upstream.has(evidence));
        if (matches.length !== 1 || legacy.filter(other => other.row.id === row.id).length !== 1) continue;
        const target = matches[0];
        claims.set(target,[...(claims.get(target) || []),previous]);
    }

    const joined = new Set();
    const refreshed = candidates.map((event,index) => {
        const claim = claims.get(index);
        if (claim?.length !== 1) return event;
        const [{row, archived}] = claim;
        const candidate = {...event,eventAliasIds:[...new Set([...eventRecordIds(event),row.id])]};
        const {events} = archived ? mergeEventRecords([], [candidate], [row]) : mergeEventRecords([row], [candidate]);
        joined.add(row);
        return events[0];
    });
    return {
        refreshed,
        active:active.filter(row => !protectedRows.has(row)),
        archive:archive.filter(row => !protectedRows.has(row)),
        retainedActive:active.filter(row => protectedRows.has(row) && !joined.has(row)),
        retainedArchive:archive.filter(row => protectedRows.has(row) && !joined.has(row))
    };
}

export function mergeLiveSearchCatalog(existing, found) {
    const uniqueFound = mergeEventRecords([],found).events.sort((a,b) => (b.confidenceScore || 0) - (a.confidenceScore || 0));
    const carried = existing.events.map(event => isStoredLiveSearchEvent(event) ? reparseStoredEvent(event) : event);
    const staleLiveEvents = carried.filter(staleStoredLiveSearchEvent);
    const active = carried.filter(event => !staleStoredLiveSearchEvent(event));
    const separated = reconnectLegacyPublications(active,[...existing.archive,...staleLiveEvents],uniqueFound);
    const merged = mergeEventRecords(separated.active,separated.refreshed,separated.archive);
    const mergedById = new Map(merged.events.map(event => [event.id,event]));
    const confirmedResults = [...new Set(merged.resolvedIds)].map(id => mergedById.get(id));
    const activeIds = new Set(merged.events.flatMap(eventRecordIds));
    const isolated = new Set(separated.retainedArchive);
    const stale = new Set(staleLiveEvents);
    const archive = [], retainedArchive = [];
    for (const event of [...existing.archive,...staleLiveEvents]) {
        if (eventRecordIds(event).some(id => activeIds.has(id))) continue;
        const ended = event.retrospective || (event.eventEndDate && event.eventEndDate < taiwanToday());
        const row = stale.has(event) ? { ...event,eventStatus:ended ? "expired" : "date-unknown",archivedAt:new Date().toISOString() } : event;
        (isolated.has(event) ? retainedArchive : archive).push(row);
    }
    const previousIds = new Set([...existing.events,...existing.archive].flatMap(eventRecordIds));
    const added = confirmedResults.filter(event => !eventRecordIds(event).some(id => previousIds.has(id))).length;
    return {events:[...merged.events,...separated.retainedActive],archive:[...collapseEventEditions(archive),...retainedArchive],
        confirmedResults,added,staleRemoved:staleLiveEvents.length};
}

async function main() {
    const startedAt = new Date().toISOString();
    const errors = [];
    const { media, aliases } = await resolveAniListAliases(QUERY).catch(error => {
        errors.push(`AniList：${error.message}`);
        return { media: null, aliases: [QUERY] };
    });

    const searchQueries = buildSearchQueries(aliases);
    const publisherItems = await fetchPublisherActivityIndex().catch(error => {
        errors.push(`媒體活動索引：${error.message}`);
        return [];
    });
    const items = [];
    for (const search of searchQueries) {
        try {
            const response = await fetchText(search.url, { attempts: 2, timeout: 18000 });
            items.push(...parseSearchRss(response.text, search.engine, search.label));
        } catch (error) {
            errors.push(`${search.engine} ${search.label}：${error.message}`);
        }
        await delay(220);
    }

    const deduped = [...new Map(items.map(item => [item.id,item])).values()]
        .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")));

    const prelim = deduped.filter(item => {
        const corpus = `${item.title} ${item.description}`;
        if (matchedAliases(corpus, aliases).length === 0 || !containsAny(corpus, EVENT_TERMS)) return false;
        const dates = datesFromArticle(item);
        return !dates.retrospective && candidateRecency(item, dates, corpus).keep;
    });

    const publisherMatches = publisherItems.filter(item => matchedAliases(item.title,aliases).length && containsAny(item.title,EVENT_TERMS));
    const publisherUrls = new Set(publisherMatches.map(item => item.url));
    const candidates = [...publisherMatches,...prelim.filter(item => !publisherUrls.has(item.url))].slice(0,MAX_ARTICLE_FETCHES);
    const found = [];
    for (const item of candidates) {
        let article = item;
        try {
            const response = await fetchText(item.url, { attempts: 2, timeout: 18000 });
            article = searchArticleFromResponse(item,response);
            if (item.publisherIndexArticle && !article.publisherVerification) errors.push(`文章 ${item.title.slice(0,40)}：無法核對活動索引所列原文`);
        } catch (error) {
            errors.push(`文章 ${item.title.slice(0, 40)}：${error.message}`);
        }
        const event = evaluateSearchCandidate(article, aliases);
        if (event && event.eventStatus !== "expired") found.push(event);
        await delay(ARTICLE_DELAY_MS + Math.floor(Math.random() * 220));
    }

    const existing = await readEvents();
    const {events,archive,confirmedResults,added,staleRemoved} = mergeLiveSearchCatalog(existing,found);
    const completedAt = new Date().toISOString();

    await writeJson(EVENTS_FILE, {
        meta: {
            ...existing.meta,
            liveSearchUpdatedAt: completedAt,
            liveSearchQuery: QUERY,
            liveSearchResultCount: confirmedResults.length,
            liveSearchAddedCount: added,
            liveSearchStaleRemovedCount: staleRemoved
        },
        events,
        archive
    });

    await writeJson(path.join(RESULTS_DIR, `${REQUEST_ID}.json`), {
        schemaVersion: 2,
        status: "complete",
        requestId: REQUEST_ID,
        query: QUERY,
        media: media ? {
            id: media.id,
            title: media.title,
            synonyms: media.synonyms || []
        } : null,
        aliases,
        sourcesChecked: searchQueries.length,
        rssItemsFound: deduped.length,
        candidateArticles: prelim.length,
        articleFetchesAttempted: Math.min(prelim.length, MAX_ARTICLE_FETCHES),
        events: confirmedResults,
        addedToEventsJson: added,
        staleLiveEventsRemoved: staleRemoved,
        errors: errors.slice(0, 20),
        startedAt,
        completedAt,
        message: confirmedResults.length
            ? `已即時找到 ${confirmedResults.length} 個明確提及作品的活動。`
            : `已即時搜尋 ${aliases.length} 個作品名稱與 ${searchQueries.length} 個活動來源，但沒有找到明確提及作品的活動。`
    });

    console.log(JSON.stringify({ query: QUERY, aliases: aliases.length, sources: searchQueries.length, events: confirmedResults.length, added, staleRemoved }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (!QUERY) throw new Error("缺少 QUERY");
    if (!REQUEST_ID) throw new Error("缺少 REQUEST_ID");
    await main().catch(async error => {
        const resultFile = path.join(RESULTS_DIR, `${REQUEST_ID}.json`);
        await writeJson(resultFile, {
            schemaVersion: 2,
            status: "error",
            requestId: REQUEST_ID,
            query: QUERY,
            events: [],
            message: `即時搜尋失敗：${error.message}`,
            completedAt: new Date().toISOString()
        });
        console.error(error);
    });
}
