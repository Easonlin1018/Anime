function eventText(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/臺/g, "台").replace(/[^\p{L}\p{N}]/gu, "");
}

export function publicEventUrl(value) {
    if (!value) return "";
    try {
        const url = new URL(value);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
        url.hash = "";
        return url.href;
    } catch { return ""; }
}

export function eventPublisherUrl(value) {
    const url = publicEventUrl(value);
    if (!url) return "";
    const { hostname, pathname } = new URL(url);
    if (hostname === "news.google.com" || (/(^|\.)bing\.com$/i.test(hostname) && /^\/news(?:\/|$)/.test(pathname))) return "";
    return url;
}

export function articleKey(value) {
    const parsed = publicEventUrl(value);
    if (parsed) {
        const url = new URL(parsed);
        for (const name of [...url.searchParams.keys()]) {
            if (/^(?:utm_.+|fbclid|gclid|dclid|msclkid)$/i.test(name)) url.searchParams.delete(name);
        }
        url.searchParams.sort();
        return url.host + url.pathname.replace(/\/$/, "") + url.search;
    }
    return "";
}

export function eventSourceFields(item) {
    const url = eventPublisherUrl(item.articleProvider?.url);
    const providerName = String(item.articleProvider?.name || "").trim();
    const source = String(item.source || "").trim();
    const discovery = /^(?:即時搜尋[:：]\s*)?(?:Google News|Bing News)(?:\b|[－—])/i;
    const articleProvider = providerName && !discovery.test(providerName) ? { name:providerName, ...(url ? { url } : {}) }
        : source && !discovery.test(source) ? { name:source } : null;
    const verification = item.publisherVerification;
    const verifiedUrl = eventPublisherUrl(verification?.url);
    const verifiedName = String(verification?.publisher || "").trim();
    const qualified = (verification?.method === "publisher-page" && verification?.role === "media")
        || (verification?.method === "organizer-page" && verification?.role === "organizer");
    const publisherVerification = qualified && verifiedUrl && verifiedName
        ? { method:verification.method, role:verification.role, publisher:verifiedName, url:verifiedUrl } : null;
    return { source:articleProvider?.name || "", articleProvider, publisherVerification };
}

export function eventDateFields(dates, item) {
    const hasDate = dates.startDate || dates.endDate;
    const url = item.publisherVerification?.url;
    return {
        eventStartDate:dates.startDate,
        eventEndDate:dates.endDate,
        dateConfidence:dates.dateConfidence,
        dateSource:dates.dateSource,
        dateEvidence:hasDate ? {
            kind:url ? "verified" : "discovery",
            ...(url ? { url } : {}),
            text:dates.evidenceText || dates.dateSource,
            role:dates.role || "event"
        } : { kind:"unknown" }
    };
}

function sourceUrls(event) {
    return [event.url, event.discoveryUrl, ...items(event.alternateSourceUrls)].filter(articleKey);
}

const items = value => Array.isArray(value) ? value : [];
const cityNames = new Set(["台北","新北","基隆","桃園","新竹","苗栗","台中","彰化","南投","雲林","嘉義","台南","高雄","屏東","宜蘭","花蓮","台東","澎湖","金門","連江"]);
const venueAliases = [
    ["華山1914", /華山\s*1914(?:文化創意產業園區|文創園區)?|華山(?:文化創意產業園區|文創園區)?/u],
    ["松山文創園區", /松山文創園區|松菸/u],
    ["高雄夢時代", /(?:高雄)?夢時代(?:購物中心)?/u],
    ["三創生活園區", /三創(?:生活園區)?/u]
];
const namedActivity = /[「『]([^」』]{4,80})[」』]/gu;
const titledWork = /《([^》]{2,80})》/gu;
const headingLimit = /\b20\d{2}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}\s*(?:[./-]\s*\d{1,2}|月\s*\d{1,2})|即日起|限時開張|盛大登場|正式登場|即將登場|免費入場|限定特典|限定周邊|(?:在|於)(?:台北|新北|台中|台南|高雄)/u;
const activitySuffix = /(?:期間限定|限時|限定)?(?:品牌快閃(?:店|活動)?|快閃店|快閃活動|快閃商店|主題餐廳|主題咖啡廳|動畫特展|動漫特展|動畫展覽|動漫展覽|特展|展覽|快閃)$/u;
const broadName = /^(?:台灣|台北|新北|桃園|新竹|台中|台南|高雄)?(?:動漫|動畫|遊戲|漫畫)?(?:活動|主題|快閃|展覽|特展|嘉年華|快閃店|活動資訊|快閃活動|精彩回顧)$/u;
const roomMarker = /(?:[東西南北]?[0-9一二三四五六七八九十]+[A-Z]?\s*(?:館|樓|展廳|展間)|[A-Z]\d{2,4}(?=\b))/giu;
const sessionMarker = /(?:上午|下午|午場|晚場|早場|夜場|日場|晨場|白天場|夜間場|假日場|平日場|首場|加場|追加場|第\s*[一二三四五六七八九十\d]+\s*場|\b(?:[01]?\d|2[0-3])[:：][0-5]\d\b)/gu;
const editionMarker = /(?:第\s*[一二三四五六七八九十\d]+\s*(?:屆|回|彈|期)|(?<!\d)20\d{2}(?![\d./-])|[春夏秋冬](?:季|版)|(?:[台臺]北|新北|桃園|台中|台南|高雄)站)/gu;
const unique = values => [...new Set(values.filter(Boolean))];
const clockTime = /\b(?:[01]?\d|2[0-3])[:：][0-5]\d\b/gu;
const sessionText = value => {
    const clock = /^(\d{1,2})[:：](\d{2})$/.exec(String(value ?? "").trim());
    return clock ? clock[1].padStart(2,"0") + clock[2] : eventText(value);
};

function scopedCity(event) {
    const cities = unique(items(event.locations).map(value => eventText(value).replace(/[市縣]$/u, "")).filter(value => cityNames.has(value)));
    if (cities.length > 1) return "";
    const address = eventText(event.address);
    const addressCity = [...cityNames].find(city => address.startsWith(`${city}市`) || address.startsWith(`${city}縣`)) || "";
    if (cities.length && addressCity && cities[0] !== addressCity) return "";
    return cities[0] || addressCity;
}

export function eventSessionEvidence(...sections) {
    const slots = [];
    for (const clause of sections.filter(Boolean).join("\n").normalize("NFKC").split(/[\n，,。；;]/u)) {
        const scope = /(?:活動場次|入場場次|演出時間|演出場次|開演時間|簽名時間|見面會時間|場次)\s*[:：]?\s*(.+)/u.exec(clause)?.[1];
        if (!scope || /售票|發售|預購|預售|抽籤|報名|新聞發布/u.test(clause)) continue;
        slots.push(...[...scope.matchAll(clockTime)].map(match => match[0]));
    }
    return unique(slots);
}

function eventIdentity(event) {
    const title = String(event.title || "").normalize("NFKC").replace(/臺/g, "台");
    const [firstHeading, ...otherHeadings] = title.split(headingLimit)[0].split(/[！!｜|，,。；;]/);
    const hasNamedHeading = /[「『《]|快閃|特展|展覽|見面|演出|簽名/u.test(firstHeading);
    const namedAfterLead = hasNamedHeading ? "" : otherHeadings.find(part => /^\s*[「『《]/u.test(part) && /快閃|特展|展覽|見面|演出|簽名/u.test(part));
    const identityHeading = namedAfterLead || firstHeading;
    const heading = identityHeading.split(/[：:]/)[0];
    const venue = String(event.venue || event.venueName || "").normalize("NFKC").replace(/臺/g, "台");
    const matchedVenue = venueAliases.find(([,pattern]) => pattern.test(venue));
    const venueName = matchedVenue?.[0] || venue.split(/[！!｜|，,。；;：:]/)[0];
    const venueKey = eventText(venueName);
    const scope = [event.venue, event.venueName, event.address].filter(Boolean).join(" ").normalize("NFKC");
    const names = unique([event.eventName, ...[...identityHeading.matchAll(namedActivity)].map(match => match[1])]
        .map(eventText).filter(name => name.length >= 4 && !broadName.test(name)));
    const works = unique([...identityHeading.matchAll(titledWork)].map(match => eventText(match[1])));
    const listedWorks = unique(items(event.workTitles).map(eventText));
    const cleanHeading = value => {
        const withoutVenue = matchedVenue ? value.replace(matchedVenue[1],"") : value.replace(venueName,"");
        return eventText(withoutVenue.replace(/(?:正式)?登場$/u,"").trim().replace(activitySuffix,""));
    };
    const headingName = cleanHeading(heading);
    const workStart = identityHeading.indexOf("《");
    const fromWork = workStart >= 0 ? cleanHeading(identityHeading.slice(workStart)) : "";
    const publisher = eventText(event.publisherVerification?.publisher || event.articleProvider?.name || event.source);
    const roomClaims = [...scope.matchAll(roomMarker)].map(match => eventText(match[0]));
    const editionClaims = [...heading.matchAll(editionMarker)].map(match => eventText(match[0]));
    const session = unique([event.sessionId,event.session,event.eventStartTime,event.startTime,event.sessionStartTime,
        event.eventStartAt,...items(event.sessionTimes),...[...title.matchAll(sessionMarker)].map(match => match[0])].map(sessionText));
    return {
        city:scopedCity(event), venue:venueKey.length >= 3 && !/^(?:展覽館|會展中心|會場|會議室|活動場地|場館|百貨公司)$/u.test(venueKey) ? venueKey : "",
        address:eventText(event.address),
        rooms:[roomClaims.filter(room => room.endsWith("樓")),roomClaims.filter(room => !room.endsWith("樓"))],
        session,
        editions:[unique([event.edition,event.editionId].map(eventText)),editionClaims.filter(value => /^20\d{2}$/u.test(value)),
            editionClaims.filter(value => value.startsWith("第")), editionClaims.filter(value => /^[春夏秋冬]/u.test(value)),
            editionClaims.filter(value => value.endsWith("站"))],
        timed:/簽名|見面|演唱會|音樂會|舞台|演出|開幕式|場次/u.test(`${event.type || ""} ${heading}`),
        eventName:typeof event.eventName === "string" ? eventText(event.eventName) : "", names, works, listedWorks,
        heading:headingName.length >= 4 && !broadName.test(headingName) ? headingName : "",
        namedWorkHeading:fromWork.length >= 6 && !works.includes(fromWork) ? fromWork : "",
        publisher:/^(?:googlenews|bingnews)/.test(publisher) ? "" : publisher
    };
}

const intersects = (left, right) => left.some(value => right.includes(value));
const conflicts = (left, right) => left.length > 0 && right.length > 0 && !intersects(left, right);
const different = (left, right) => Boolean(left && right && left !== right);

export function sameEventEdition(left, right) {
    if (!left.type || left.type !== right.type || left.retrospective || right.retrospective
        || !/^20\d{2}-\d{2}-\d{2}$/u.test(left.eventStartDate || "") || left.eventStartDate !== right.eventStartDate
        || left.dateEvidence?.kind === "unknown" || right.dateEvidence?.kind === "unknown"
        || (left.eventEndDate && right.eventEndDate && left.eventEndDate !== right.eventEndDate)) return false;
    const a = eventIdentity(left), b = eventIdentity(right);
    if (!a.city || a.city !== b.city || a.rooms.some((values,index) => conflicts(values,b.rooms[index]))
        || a.editions.some((values,index) => conflicts(values,b.editions[index]))) return false;
    if (a.address && b.address && a.address !== b.address) return false;
    if (!(a.venue && a.venue === b.venue) && !(a.address && a.address === b.address)) return false;
    if ((a.timed || b.timed || a.session.length || b.session.length)
        && (!a.session.length || !b.session.length || a.session.slice().sort().join("|") !== b.session.slice().sort().join("|"))) return false;
    if (different(a.eventName,b.eventName) || conflicts(a.works,b.works) || conflicts(a.names,b.names)) return false;
    const aTitle = eventText(left.title), bTitle = eventText(right.title);
    const sharedName = intersects(a.names,b.names) || Boolean(a.heading && a.heading === b.heading);
    const sharedWork = intersects([...a.works, ...a.listedWorks], [...b.works, ...b.listedWorks]);
    const sharedQuotedName = intersects(a.names,b.works) || intersects(b.names,a.works);
    const sharedWorkHeading = a.namedWorkHeading && a.namedWorkHeading === b.namedWorkHeading;
    const sharedPublisher = Boolean(a.publisher && a.publisher === b.publisher);
    const [shortHeading,longHeading] = [a.heading,b.heading].sort((first,second) => first.length-second.length);
    const compatibleHeadings = shortHeading.length >= 6 && longHeading.includes(shortHeading)
        && ![...a.works,...b.works].includes(shortHeading);
    return Boolean(sharedName || (aTitle.length >= 6 && aTitle === bTitle && a.heading)
        || (sharedWork && (sharedQuotedName || sharedWorkHeading || (sharedPublisher && compatibleHeadings))));
}

export function eventRecordIds(event) {
    return unique([event.id, ...items(event.eventAliasIds)].map(value => String(value ?? "").trim()));
}

function eventSourceEntry(event) {
    const fields = ["id","title","url","discoveryUrl","alternateSourceUrls","source","discoverySource","articleProvider",
        "publisherVerification","dateEvidence","eventStartDate","eventEndDate","type","locations","venue","venueName","address",
        "eventName","workTitles","sessionId","session","sessionTimes","eventStartTime","startTime","sessionStartTime","eventStartAt",
        "edition","editionId","retrospective","publishedAt"];
    const source = Object.fromEntries(fields.filter(field => Object.hasOwn(event,field)).map(field => [field,event[field]]));
    const sessions = unique([...items(event.sessionTimes), ...eventSessionEvidence(event.title,event.summary)]);
    if (sessions.length) source.sessionTimes = sessions;
    return source;
}

function eventSourceRows(event) {
    return items(event.eventSources).length ? event.eventSources : [eventSourceEntry(event)];
}

function sharedArticleScopeConflict(left, right) {
    const a = eventIdentity(left), b = eventIdentity(right);
    const clocks = session => session.filter(value => /^\d{4,}$/u.test(value));
    const labels = session => session.filter(value => !/^\d{4,}$/u.test(value));
    // A shared ticket page can list separate editions even before their dates have been verified.
    if (different(a.eventName,b.eventName) || conflicts(a.names,b.names) || different(a.city,b.city)
        || conflicts(clocks(a.session),clocks(b.session)) || conflicts(labels(a.session),labels(b.session))
        || a.editions.some((values,index) => conflicts(values,b.editions[index]))) return true;
    if (left.dateEvidence?.kind !== "verified" || right.dateEvidence?.kind !== "verified") return false;
    if (different(a.address,b.address) || a.rooms.some((values,index) => conflicts(values,b.rooms[index]))) return true;
    if (a.venue && b.venue && a.venue !== b.venue && !(a.address && a.address === b.address)) return true;
    if (left.dateEvidence.role === "closing" || right.dateEvidence.role === "closing") return false;
    return ["eventStartDate","eventEndDate"].some(field => left[field] && right[field] && left[field] !== right[field]);
}

function articleComparison(left, right) {
    const first = sourceUrls(left).map(articleKey);
    const second = sourceUrls(right).map(articleKey);
    const conflict = first.some(a => second.some(b => a !== b && a.split("?")[0] === b.split("?")[0]));
    return { conflict, match:!conflict && first.some(key => second.includes(key)) };
}

function sameEvent(left, right) {
    if (intersects(eventRecordIds(left), eventRecordIds(right))) return true;
    const article = articleComparison(left, right);
    if (article.conflict) return false;
    if (article.match) return !eventSourceRows(left).some(first => eventSourceRows(right).some(second => sharedArticleScopeConflict(first,second)));
    return eventSourceRows(left).every(first => eventSourceRows(right).every(second => sameEventEdition(first,second)));
}

function dateQuality(event) {
    const dateCount = Number(Boolean(event.eventStartDate)) + Number(Boolean(event.eventEndDate));
    return dateCount && event.dateEvidence?.kind === "verified" ? 4 + dateCount : dateCount;
}

function publisherQuality(event) {
    return event.publisherVerification?.role === "organizer" ? 2 : event.publisherVerification?.role === "media" ? 1 : 0;
}

function combinedSources(previous, current) {
    const sources = new Map();
    for (const source of [...eventSourceRows(previous), ...eventSourceRows(current)]) {
        const key = `${String(source.id || "")}|${articleKey(source.url || source.discoveryUrl)}`;
        const stored = sources.get(key);
        if (!stored || dateQuality(source) > dateQuality(stored) || (dateQuality(source) === dateQuality(stored)
            && publisherQuality(source) >= publisherQuality(stored))) sources.set(key, source);
    }
    return [...sources.values()];
}

function combineEvent(previous, current) {
    const currentTime = Date.parse(current.lastSeenAt || current.publishedAt) || 0;
    const previousTime = Date.parse(previous.lastSeenAt || previous.publishedAt) || 0;
    const newer = currentTime >= previousTime;
    const improved = dateQuality(current) - dateQuality(previous);
    const hasVerifiedDates = dateQuality(previous) >= 4;
    const correctedDates = current.eventStartDate && current.eventStartDate !== previous.eventStartDate
        && (newer || previous.archivedAt) && (!hasVerifiedDates || dateQuality(current) >= 4);
    const verifiedClosingCorrection = newer && Boolean(current.eventEndDate) && current.dateEvidence?.kind === "verified"
        && current.dateEvidence?.role === "closing" && articleKey(current.dateEvidence.url)
        && articleKey(current.dateEvidence.url) === articleKey(previous.dateEvidence?.url || previous.url);
    const publisherImprovement = publisherQuality(current) - publisherQuality(previous);
    const preferred = verifiedClosingCorrection || correctedDates || improved > 0
        || (improved === 0 && (publisherImprovement > 0 || (publisherImprovement === 0 && newer))) ? current : previous;
    const other = preferred === current ? previous : current;
    const result = {
        ...other, ...preferred,
        id:previous.id || current.id,
        discoveredAt:previous.discoveredAt || current.discoveredAt,
        lastSeenAt:[previous.lastSeenAt, current.lastSeenAt].filter(Boolean).sort().at(-1),
        venue:preferred.venue || other.venue
    };
    for (const field of ["dateEvidence", "dateConfidence", "dateSource", "eventStartDate", "eventEndDate", "eventStatus",
        "publisherVerification", "articleProvider", "source", "url", "discoveryUrl", "verification", "retrospective"]) {
        if (Object.hasOwn(preferred, field)) result[field] = preferred[field];
        else delete result[field];
    }
    const eventAliasIds = unique([...eventRecordIds(previous), ...eventRecordIds(current)]).sort();
    const eventSources = combinedSources(previous,current);
    if (eventAliasIds.length > 1 || eventSources.length > 1 || previous.eventAliasIds || current.eventAliasIds) {
        result.eventAliasIds = eventAliasIds;
        result.eventSources = eventSources;
    }
    const urls = new Map(sourceUrls(result).map(url => [articleKey(url), url]));
    for (const url of [...sourceUrls(previous), ...sourceUrls(current), ...eventSources.flatMap(sourceUrls)]) {
        const key = articleKey(url);
        if (!urls.has(key)) urls.set(key, url);
    }
    urls.delete(articleKey(preferred.url));
    if (urls.size) result.alternateSourceUrls = [...urls.values()];
    else delete result.alternateSourceUrls;
    for (const field of ["workTitles", "matchedAliases"]) {
        if (previous[field] || current[field]) result[field] = [...new Set([...(previous[field] || []), ...(current[field] || [])])];
    }
    return result;
}

function stableSourceOrder(a, b) {
    const recorded = Number(items(b.eventAliasIds).length > 1) - Number(items(a.eventAliasIds).length > 1);
    const firstSeen = (event) => event.discoveredAt || event.publishedAt || "9999-12-31";
    return recorded || firstSeen(a).localeCompare(firstSeen(b)) || String(a.id || a.url || "").localeCompare(String(b.id || b.url || ""));
}

function eventIndexes(events, event) {
    return events.flatMap((previous,index) => sameEvent(previous,event) ? [index] : []);
}

function selectEventIndex(events, matches, event) {
    const ids = eventRecordIds(event);
    const exact = matches.filter(index => intersects(eventRecordIds(events[index]),ids));
    if (exact.length === 1) return exact[0];
    return matches.length === 1 ? matches[0] : undefined;
}

export function collapseEventEditions(rows) {
    const events = [];
    for (const row of rows.slice().sort(stableSourceOrder)) {
        const matches = eventIndexes(events,row);
        const target = selectEventIndex(events,matches,row);
        if (target !== undefined) events[target] = combineEvent(events[target],row);
        else events.push(row);
    }
    return events;
}

export function mergeEventRecords(existing, found, archive = []) {
    const events = collapseEventEditions(existing);
    const historical = collapseEventEditions(archive);
    const resolvedIds = [];
    let added = 0;
    for (const event of found.slice().sort((a,b) => dateQuality(b) - dateQuality(a) || stableSourceOrder(a,b))) {
        const matches = eventIndexes(events,event);
        const target = selectEventIndex(events,matches,event);
        if (target !== undefined) {
            events[target] = combineEvent(events[target], event);
            resolvedIds.push(events[target].id);
            continue;
        }
        const historicalMatches = matches.length ? [] : eventIndexes(historical,event).filter(index => {
            const ids = eventRecordIds(historical[index]);
            return !events.some(active => intersects(eventRecordIds(active),ids));
        });
        const previous = historical[selectEventIndex(historical,historicalMatches,event)];
        if (previous) {
            const revived = combineEvent(previous, event);
            delete revived.archivedAt;
            events.push({ ...revived, eventStatus:event.eventStatus });
            resolvedIds.push(revived.id);
        } else {
            events.push(event);
            added++;
            resolvedIds.push(event.id);
        }
    }
    return { events, added, resolvedIds };
}
