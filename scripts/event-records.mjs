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
    return [event.url, event.discoveryUrl, ...(Array.isArray(event.alternateSourceUrls) ? event.alternateSourceUrls : [])].filter(articleKey);
}

function articleComparison(left, right) {
    const first = sourceUrls(left).map(articleKey);
    const second = sourceUrls(right).map(articleKey);
    const conflict = first.some(a => second.some(b => a !== b && a.split("?")[0] === b.split("?")[0]));
    return { conflict, match:!conflict && first.some(key => second.includes(key)) };
}

function sameEvent(left, right) {
    if (left.id && left.id === right.id) return true;
    const article = articleComparison(left, right);
    if (article.conflict || article.match) return article.match;
    if (!left.type || left.type !== right.type || !left.eventStartDate || left.eventStartDate !== right.eventStartDate) return false;
    if (left.eventEndDate && right.eventEndDate && left.eventEndDate !== right.eventEndDate) return false;
    const leftVenue = eventText(left.venue), rightVenue = eventText(right.venue);
    if (leftVenue && rightVenue && leftVenue !== rightVenue) return false;
    const title = eventText(left.title);
    // Dates and exact titles avoid conflating editions that share a franchise.
    // Require a matching physical venue or at least one matching locality.
    return Boolean(title.length >= 6 && title === eventText(right.title) && (
        (leftVenue && leftVenue === rightVenue) ||
        (left.locations || []).some(location => (right.locations || []).some(other => eventText(location) === eventText(other)))
    ));
}

function dateQuality(event) {
    const dateCount = Number(Boolean(event.eventStartDate)) + Number(Boolean(event.eventEndDate));
    return dateCount && event.dateEvidence?.kind === "verified" ? 4 + dateCount : dateCount;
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
    const preferred = verifiedClosingCorrection || correctedDates || improved > 0 || (improved === 0 && newer) ? current : previous;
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
    const urls = new Map(sourceUrls(result).map(url => [articleKey(url), url]));
    for (const url of [...sourceUrls(previous), ...sourceUrls(current)]) {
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

export function mergeEventRecords(existing, found, archive = []) {
    const events = existing.slice();
    const resolvedIds = [];
    let added = 0;
    for (const event of found) {
        const matches = events.reduce((matches, previous, index) => {
            if (sameEvent(previous, event)) matches.push(index);
            return matches;
        }, []);
        // Do not attach a new article to an arbitrary stored row. An exact ID
        // match also lets the original source correct an existing date.
        const exactId = matches.find(index => events[index].id && events[index].id === event.id);
        const target = exactId ?? (matches.length === 1 ? matches[0] : undefined);
        if (target !== undefined) {
            events[target] = combineEvent(events[target], event);
            resolvedIds.push(events[target].id);
            continue;
        }
        const historicalMatches = matches.length ? [] : archive.filter(previous => sameEvent(previous, event)
            && !events.some(active => active.id === previous.id));
        const previous = historicalMatches.find(row => row.id && row.id === event.id)
            ?? (historicalMatches.length === 1 ? historicalMatches[0] : undefined);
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
