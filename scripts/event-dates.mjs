const taiwanDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit"
});

export function safeDate(value) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
}

export function makeUtcDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day ? date : null;
}

export function dateFromKey(value) {
    const match = /^(20\d{2})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    return match ? makeUtcDate(...match.slice(1).map(Number)) : null;
}

function dateKey(date) {
    return date?.toISOString().slice(0, 10) ?? null;
}

export function addDays(date, days) {
    return new Date(date.getTime() + days * 86400000);
}

export function taiwanToday(now = new Date()) {
    const parts = Object.fromEntries(taiwanDate.formatToParts(now).map(part => [part.type, part.value]));
    return makeUtcDate(Number(parts.year), Number(parts.month), Number(parts.day));
}

const datePattern = /(?<![\d./])(?<!\d{4}-)(?:(?:(20\d{2})\s*年\s*|(明年|今年)\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*(?:日|號)?|(?:(20\d{2})\s*[/.-]\s*)?(\d{1,2})\s*[/.-]\s*(\d{1,2}))(?!\d)/g;
const rangeSeparator = /^(?:\s*[（(](?:[一二三四五六日天月火水木金土週星期]+|Mon|Tue|Wed|Thu|Fri|Sat|Sun)[）)])?(?:\s*\d{1,2}[:：]\d{2})?\s*(?:起|開始|開展|登場|展出|舉辦|舉行)?\s*(?:至|到|迄|~|-)\s*$/i;
const compactRange = /^\s*(至|到|迄|~|-|、)\s*(\d{1,2})\s*[日號](?!\d)/;
const consecutiveSeparator = /^\s*[、,，]\s*$/;
const endOnlyLabel = /(?:展覽|活動|展期|展出|開放|持續|延長|營業|舉辦|舉行|展)[^，,。；;！？!?\n]{0,18}(?:至|到|迄)\s*$/;
const explicitEventLabel = /(?:展覽日期|展覽期間|活動日期|活動時間|活動期間|演出日期|演出時間|展出日期|展出期間|展期|開催期間|Event Dates?|(?:^|[。；;\n])\s*日期\s*[:：\n])\s*(?:為|是)?\s*\/?\s*[:：|｜]?\s*$/i;
const fullPeriodUnannounced = /(?:總|整體|完整|確切)\s*(?:活動(?:日期|期間)|展覽(?:日期|期間)|展期)\s*(?:(?:目前|仍|尚|會|將)\s*)*(?:未(?:定|公布|公告)|待(?:定|公布|公告)|另行(?:公布|公告))/u;
const fullPeriodLabel = /(?:總(?:體)?|整體|完整|確切|全部)\s*$/u;
const displayPhaseLabel = /(?:分(?:階段|檔|批)|輪(?:流|替)|(?:第[一二兩三四五六七八九十\d]+|前半|後半)(?:期|階段|檔|批)|(?:立牌|角色造型|服裝|特典|贈品|限定周邊)[\p{Script=Han}\s]{0,10}(?:展示|展出|輪替|更換|供應|發放|發售))(?:的)?\s*$/u;
const fullPeriodScore = 100;
const clauseBoundary = /[，,。；;！？!?\n|｜]/;
const ticketWord = /預購|預售|早鳥|售票|開賣|啟售|報名|登記|抽選|抽籤|發售|截止|新聞發布|特賣|優惠|折扣|線上販售|取貨|領取/g;
const announcementWord = /公布|公佈|公開|發表|發布|發佈|宣布|宣佈|揭曉|釋出|披露|刊登/g;
const eventWord = /展覽日期|展覽期間|活動日期|活動時間|活動期間|演出日期|展出日期|展出期間|展期|開展|開幕|登場|展出|正式展開|正式營運|開張|進駐|舉辦|舉行|開演|演出|開唱/g;
const relativeStart = /(?:自)?(?:即日|今日|今天|明日|明天)(?:起|於)|(?:自)?[今明]起|[今明][（(]\d{1,2}[）)]日/g;
const retiredActivity = /(?:圓滿|完美|順利|正式|已經?|現已|宣告)?(?:落幕|閉幕)|(?:展期|展覽|活動)(?:已經?)?結束/;
const recapLabel = /活動回顧|會後報導|活動紀實|精彩回顧|入場(?:人數|人次)再?破紀錄/;
const futureMarker = /即將|將(?:會|於|在)?|預計|預定|預告|預定於|即將於/;
const earlierOccurrence = /去年|前年|上屆|上一屆|上次|前一屆|前一站|先前|曾於/;

function retrospectiveClosing(text) {
    let previous = "";
    for (const clause of String(text || "").normalize("NFKC").slice(0, 145).split(clauseBoundary)) {
        const closing = clause.match(retiredActivity);
        if (closing) {
            const before = clause.slice(0, closing.index);
            const shiftedToCurrent = /本屆|本次|此次|這次|這一屆|今年/.test(before);
            const historicalComparison = earlierOccurrence.test(before) || (!shiftedToCurrent && earlierOccurrence.test(previous));
            if (!historicalComparison && !futureMarker.test(before.slice(-34))) return { clause, closing };
        }
        previous = clause;
    }
    return null;
}

function retrospectiveEvidence(title, summary, body = "") {
    const headline = String(title || "").normalize("NFKC");
    const ending = retrospectiveClosing(summary) || retrospectiveClosing(body) || retrospectiveClosing(headline);
    if (ending) return ending;
    return recapLabel.test(headline) && !/(?:將|預告|預計|預定|即將).{0,14}(?:活動|展出|登場|舉行)/.test(headline)
        ? { clause:"", closing:null } : null;
}

export function isRetrospectiveActivity(title, lead = "") {
    return Boolean(retrospectiveEvidence(title, lead));
}

function yearOf(month, base) {
    const baseMonth = base.getUTCMonth() + 1;
    if (month < baseMonth - 6) return base.getUTCFullYear() + 1;
    if (month > baseMonth + 6) return base.getUTCFullYear() - 1;
    return base.getUTCFullYear();
}

function calendarDate(token, base, start = null) {
    let year = token.year;
    if (token.relativeYear && base) year = base.getUTCFullYear() + (token.relativeYear === "明年" ? 1 : 0);
    if (!year && start) year = start.getUTCFullYear() + (token.month < start.getUTCMonth() + 1 ? 1 : 0);
    if (!year && base) year = yearOf(token.month, base);
    return year ? makeUtcDate(year, token.month, token.day) : null;
}

function nearbyMarkers(left, right, pattern) {
    const beforeClause = left.split(clauseBoundary).at(-1).slice(-22);
    const afterClause = right.split(clauseBoundary)[0].slice(0, 26);
    const before = [...beforeClause.matchAll(pattern)].at(-1);
    const after = [...afterClause.matchAll(pattern)][0];
    return {
        before: before ? beforeClause.length - before.index - before[0].length : Infinity,
        after: after ? after.index : Infinity
    };
}

function scoreCandidate(text, candidate, previous, next, strict) {
    const left = text.slice(previous?.to ?? 0, candidate.from);
    const right = text.slice(candidate.to, next?.from ?? text.length);
    const ticket = nearbyMarkers(left, right, ticketWord);
    const announcement = nearbyMarkers(left, right, announcementWord);
    const event = nearbyMarkers(left, right, eventWord);
    const lead = left.split(clauseBoundary).at(-1).slice(-34);
    const tail = right.split(clauseBoundary)[0].slice(0, 36);
    const closing = tail.match(retiredActivity);
    const periodLabel = explicitEventLabel.exec(left);
    if (periodLabel) {
        const scope = left.slice(0,periodLabel.index).split(clauseBoundary).at(-1);
        if (nearbyMarkers(scope,"",ticketWord).before < 5) return -1;
        if (displayPhaseLabel.test(scope.replace(fullPeriodLabel,""))) return -2;
        // A labeled event period outranks a display or program phase described nearby.
        if (candidate.endDate && fullPeriodLabel.test(scope)) return fullPeriodScore;
        return candidate.endDate ? 80 : 32;
    }
    if (announcement.after <= event.after && announcement.after < 14) return -2;
    if (candidate.closing && !candidate.startDate) {
        if (ticket.before < 26 || ticket.after < 12) return -1;
        return 34;
    }
    if (closing && !futureMarker.test(`${lead}${tail.slice(0, closing.index)}`)) return -2;
    // A verb following the date describes that date. A leading ticket label
    // is still useful when the date has no own event verb.
    if (ticket.after <= event.after && ticket.after < 12) return -1;
    const eventWindow = candidate.endDate && ticket.before >= 12 ? 25 : 16;
    if (event.after < eventWindow && event.after < ticket.after) return (candidate.endDate ? 30 : 14) + (eventWindow - event.after);
    if (ticket.before <= event.before && ticket.before < 12) return -1;
    if (announcement.before <= event.before && announcement.before < 14) return -2;
    if (strict && !candidate.endDate && event.before >= 16) return -2;
    if (strict && event.before >= 16 && event.after >= 16) return -2;
    return (candidate.endDate ? 24 : 8) + (event.before < 16 ? 16 - event.before : 0);
}

const numberValues = { 〇:0, 零:0, 一:1, 二:2, 兩:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9 };

function nearbyDuration(text, candidate) {
    const section = text.slice(candidate.to).split(clauseBoundary)[0].slice(0, 28);
    const match = section.match(/(?:為期|限時|共計|一連|連續|期間僅)\s*(\d+|[一二兩三四五六七八九十]+)\s*(天|日|週|星期)/);
    if (!match) return 0;
    const value = match[1];
    const parts = value.split("十");
    const amount = /^\d+$/.test(value) ? Number(value)
        : parts.length === 2 ? (numberValues[parts[0]] || 1) * 10 + (numberValues[parts[1]] || 0)
            : numberValues[value];
    return amount > 0 && amount <= 60 ? amount * (/週|星期/.test(match[2]) ? 7 : 1) : 0;
}

export function extractEventDates(text, publishedAt, { includeTicketDates = false, strict = false } = {}) {
    const source = String(text || "").normalize("NFKC").replace(/[–—−]/g, "-").replace(/[～〜]/g, "~");
    const publication = safeDate(publishedAt);
    const base = publication ? taiwanToday(publication) : null;
    const tokens = [...source.matchAll(datePattern)].map(match => ({
        from:match.index, to:match.index + match[0].length,
        year:Number(match[1] || match[5]) || 0, relativeYear:match[2],
        month:Number(match[3] || match[6]), day:Number(match[4] || match[7])
    }));
    for (const match of source.matchAll(relativeStart)) {
        const relativeDay = /明/.test(match[0]) ? 1 : 0;
        const printedDay = match[0].match(/\((\d{1,2})\)/)?.[1];
        if (printedDay && (!base || addDays(base, relativeDay).getUTCDate() !== Number(printedDay))) continue;
        tokens.push({ from:match.index, to:match.index + match[0].length, relativeDay });
    }
    tokens.sort((a, b) => a.from - b.from);

    const candidates = [], ticketDates = new Set();
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const previous = tokens[index - 1];
        const next = tokens[index + 1];
        let startDate = token.relativeDay === undefined ? calendarDate(token, base) : base && addDays(base, token.relativeDay);
        let endDate = null, to = token.to;
        const between = next ? source.slice(token.to, next.from) : "";
        if (next && next.relativeDay === undefined && (rangeSeparator.test(between) || consecutiveSeparator.test(between))) {
            const last = calendarDate(next, base, startDate);
            if (rangeSeparator.test(between) || (startDate && last?.getTime() === addDays(startDate, 1).getTime())) {
                endDate = last;
                to = next.to;
                index++;
            }
        } else if (token.month) {
            const compact = source.slice(token.to).match(compactRange);
            if (compact) {
                const last = calendarDate({ ...token, day:Number(compact[2]) }, base, startDate);
                if (compact[1] !== "、" || (startDate && last?.getTime() === addDays(startDate, 1).getTime())) {
                    endDate = last;
                    to += compact[0].length;
                }
            }
        }
        if (!startDate || (to > token.to && (!endDate || endDate < startDate))) continue;
        const left = source.slice(previous?.to ?? 0, token.from);
        const right = source.slice(token.to, next?.from ?? source.length).split(clauseBoundary)[0];
        const closing = !endDate && (endOnlyLabel.test(left) || /^\s*(?:\([^)]{1,5}\)\s*)?(?:截止營業|結束營業|閉幕|落幕)/.test(right));
        if (closing) {
            endDate = startDate;
            startDate = null;
        }
        const candidate = { from:token.from, to, startDate, endDate, closing };
        candidate.score = scoreCandidate(source, candidate, previous, tokens[index + 1], strict);
        if (token.relativeDay !== undefined && !endDate && candidate.score >= 0) candidate.score -= 6;
        if (candidate.score >= 0) candidates.push(candidate);
        else if (candidate.score === -1 && token.relativeDay === undefined) {
            if (startDate) ticketDates.add(dateKey(startDate));
            if (endDate) ticketDates.add(dateKey(endDate));
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    const assessment = includeTicketDates ? { ticketDates:[...ticketDates] } : {};
    const best = candidates[0];
    const ambiguous = strict && best?.score >= 48 && candidates.some(candidate => candidate.score === best.score && (
        dateKey(candidate.startDate) !== dateKey(best.startDate) || dateKey(candidate.endDate) !== dateKey(best.endDate)
    ));
    if (!best || ambiguous || (strict && best.score < fullPeriodScore && fullPeriodUnannounced.test(source))) {
        return { startDate:null, endDate:null, dateConfidence:"unknown", dateSource:"", ...assessment };
    }
    const duration = best.endDate ? 0 : nearbyDuration(source, best);
    const end = best.endDate || (duration ? addDays(best.startDate, duration - 1) : null);
    const dates = {
        startDate:dateKey(best.startDate), endDate:dateKey(end),
        dateConfidence:best.startDate && end ? "high" : "medium", dateSource:source.slice(best.from, best.to), ...assessment
    };
    if (strict) {
        dates.role = best.closing ? "closing" : "event";
        const before = source.slice(0, best.from).trimEnd().split(clauseBoundary).at(-1).slice(-26);
        const after = source.slice(best.to).split(clauseBoundary)[0].slice(0, 20);
        dates.evidenceText = [before,`${source.slice(best.from, best.to)}${after}`].filter(Boolean).join(" ").trim();
    }
    return dates;
}

export function extractActivityDates({ title = "", summary = "", body = "", publishedAt }) {
    const retrospective = retrospectiveEvidence(title, summary, body);
    if (retrospective) {
        const { clause, closing } = retrospective;
        const before = closing && clause.slice(Math.max(0, closing.index - 44), closing.index);
        const parsed = before ? extractEventDates(before, publishedAt) : null;
        const endDate = parsed?.endDate || parsed?.startDate || null;
        return { startDate:null, endDate, dateConfidence:endDate ? "medium" : "unknown", dateSource:parsed?.dateSource || "",
            evidenceText:closing ? `${before}${closing[0]}`.trim() : "",
            role:"closing", retrospective:true };
    }
    return extractEventDates([title, summary, body].filter(Boolean).join("\n"), publishedAt, { includeTicketDates:true, strict:true });
}
