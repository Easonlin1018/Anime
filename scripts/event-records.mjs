function eventText(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/臺/g, "台").replace(/[^\p{L}\p{N}]/gu, "");
}

function articleKey(value) {
    if (!value) return "";
    try {
        const url = new URL(value);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
        for (const name of [...url.searchParams.keys()]) {
            if (/^(?:utm_.+|fbclid|gclid|dclid|msclkid)$/i.test(name)) url.searchParams.delete(name);
        }
        url.searchParams.sort();
        return url.host + url.pathname.replace(/\/$/, "") + url.search;
    } catch { return ""; }
}

function sameEvent(left, right) {
    if (left.id && left.id === right.id) return true;
    const url = articleKey(left.url);
    const otherUrl = articleKey(right.url);
    if (url && url === otherUrl) return true;
    if (url && otherUrl && url.split("?")[0] === otherUrl.split("?")[0]) return false;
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
    if (event.eventStartDate && event.eventEndDate) return 2;
    return event.eventStartDate ? 1 : 0;
}

function combineEvent(previous, current) {
    const currentTime = Date.parse(current.lastSeenAt || current.publishedAt) || 0;
    const previousTime = Date.parse(previous.lastSeenAt || previous.publishedAt) || 0;
    const newer = currentTime >= previousTime;
    const improved = dateQuality(current) - dateQuality(previous);
    const preferred = improved > 0 || (improved === 0 && newer) ? current : previous;
    const other = preferred === current ? previous : current;
    const result = {
        ...other, ...preferred,
        id:previous.id || current.id,
        discoveredAt:previous.discoveredAt || current.discoveredAt,
        lastSeenAt:[previous.lastSeenAt, current.lastSeenAt].filter(Boolean).sort().at(-1),
        venue:preferred.venue || other.venue
    };
    for (const field of ["workTitles", "matchedAliases"]) {
        if (previous[field] || current[field]) result[field] = [...new Set([...(previous[field] || []), ...(current[field] || [])])];
    }
    return result;
}

export function mergeEventRecords(existing, found, archive = []) {
    const events = existing.slice();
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
            continue;
        }
        const historicalMatches = matches.length ? [] : archive.filter(previous => sameEvent(previous, event));
        const previous = historicalMatches.find(row => row.id && row.id === event.id)
            ?? (historicalMatches.length === 1 ? historicalMatches[0] : undefined);
        if (previous) {
            const revived = combineEvent(previous, event);
            delete revived.archivedAt;
            events.push({ ...revived, eventStatus:event.eventStatus });
        } else {
            events.push(event);
            added++;
        }
    }
    return { events, added };
}
