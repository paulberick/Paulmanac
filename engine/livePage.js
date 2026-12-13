/**
 * ==========================================================
 * Paulmanac Engine
 * livePage.js
 *
 * The facts and the words for the dynamic "Page One".
 *
 * Nothing here is astronomy of its own: the year, day,
 * weekday, quatrain and moon all come from getPaulDate()
 * (the same call that feeds the top tile), so this page can
 * never disagree with the calendar. Only the countdown to the
 * next rise / set is computed here, with astronomy-engine, for
 * the observer's own coordinates -- the same five events the
 * "Today's Sky" card lists.
 *
 * Pure functions, no DOM: the same output feeds the book's
 * first page and the stand-alone modal opened from the top tile.
 * ==========================================================
 */

import {
    Body,
    Observer,
    SearchRiseSet,
    SearchAltitude
} from "astronomy-engine";

import { getPaulCoordinates } from "./calendarEngine.js";
import { getYearData } from "./calendarDatabase.js";
import { moonOnDate } from "./ephemeris.js";
import { moonPhaseName } from "./skyGeometry.js";
import { DAYS_IN_YEAR } from "./constants.js";
import { compareDates, daysBetween } from "./dateUtils.js";

export const DEFAULT_PLACE = Object.freeze({
    latitude: 39.9612,
    longitude: -82.9988,
    label: "Columbus, OH",
    isDefault: true
});

//==========================================================
// WORDS
//==========================================================

const SMALL_ORDINALS = [
    "", "first", "second", "third", "fourth", "fifth", "sixth",
    "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth",
    "thirteenth"
];

const SMALL_NUMBERS = [
    "", "one", "two", "three", "four", "five", "six", "seven",
    "eight", "nine", "ten", "eleven", "twelve", "thirteen"
];

const CARDINAL_WORDS = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight",
    "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen",
    "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty", "Twenty-One",
    "Twenty-Two", "Twenty-Three", "Twenty-Four", "Twenty-Five",
    "Twenty-Six", "Twenty-Seven", "Twenty-Eight", "Twenty-Nine",
    "Thirty", "Thirty-One"
];

const ORDINAL_TITLES = [
    "", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh",
    "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth", "Thirteenth",
    "Fourteenth", "Fifteenth", "Sixteenth", "Seventeenth", "Eighteenth",
    "Nineteenth", "Twentieth", "Twenty-First", "Twenty-Second",
    "Twenty-Third", "Twenty-Fourth", "Twenty-Fifth", "Twenty-Sixth",
    "Twenty-Seventh", "Twenty-Eighth", "Twenty-Ninth", "Thirtieth",
    "Thirty-First"
];

/** "Nine", "Twenty-One" (1..31), numerals beyond. For the tile-style labels. */
export function cardinalTitle(n) { return CARDINAL_WORDS[n] || String(n); }

/** "Seventeenth", "Twenty-Eighth" (1..31), numeric ordinal beyond. */
export function ordinalTitle(n) { return ORDINAL_TITLES[n] || ordinal(n); }

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 112th, 2026th ... */
export function ordinal(n) {
    const v = Math.abs(Math.trunc(n));
    const last2 = v % 100;
    if (last2 >= 11 && last2 <= 13) return `${n}th`;
    switch (v % 10) {
        case 1: return `${n}st`;
        case 2: return `${n}nd`;
        case 3: return `${n}rd`;
        default: return `${n}th`;
    }
}

/** "ninth" for 1..13, "14th" beyond (a 14th moon is possible in data terms). */
export function ordinalWord(n) {
    return SMALL_ORDINALS[n] || ordinal(n);
}

/** "ten" for 1..13. */
export function numberWord(n) {
    return SMALL_NUMBERS[n] || String(n);
}

function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
}

/**
 * "3 hours and 43 minutes", "1 hour", "12 minutes", "less than a minute".
 * Longer than a day (polar latitudes) becomes "2 days and 3 hours".
 */
export function formatDuration(ms) {
    const totalMin = Math.round(Math.max(0, ms) / 60000);
    if (totalMin < 1) return "less than a minute";

    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const minutes = totalMin % 60;

    const parts = [];
    if (days) {
        parts.push(plural(days, "day", "days"));
        if (hours) parts.push(plural(hours, "hour", "hours"));
    } else {
        if (hours) parts.push(plural(hours, "hour", "hours"));
        if (minutes) parts.push(plural(minutes, "minute", "minutes"));
    }
    return parts.join(" and ");
}

/** "Today", "Yesterday", "19 days ago" -- plus the verb that goes with it. */
export function daysAgoPhrase(days) {
    if (days <= 0) return { lead: "Today", verb: "is" };
    if (days === 1) return { lead: "Yesterday", verb: "was" };
    return { lead: `${days} days ago`, verb: "was" };
}

export function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
}

function em(text) {
    return `<em class="lv">${escapeHtml(text)}</em>`;
}

//==========================================================
// NEXT SKY EVENT (for the observer's own coordinates)
//==========================================================

/**
 * The same five events as the "Today's Sky" card, searched
 * forward from `now` (rolling into tomorrow, and past it for
 * the Moon, which can skip a rise or set on a given date).
 */
export function findNextSkyEvent(now, latitude, longitude) {

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

    const observer = new Observer(latitude, longitude, 0);
    const start = new Date(now);

    const searches = [
        ["sunrise",     "Sunrise",     () => SearchRiseSet(Body.Sun,  observer, +1, start, 2)],
        ["moonrise",    "Moonrise",    () => SearchRiseSet(Body.Moon, observer, +1, start, 2)],
        ["goldenHour",  "Golden Hour", () => SearchAltitude(Body.Sun, observer, -1, start, 2, 6)],
        ["sunset",      "Sunset",      () => SearchRiseSet(Body.Sun,  observer, -1, start, 2)],
        ["moonset",     "Moonset",     () => SearchRiseSet(Body.Moon, observer, -1, start, 2)]
    ];

    let best = null;

    for (const [key, label, run] of searches) {
        let found = null;
        try { found = run(); } catch { found = null; }
        const when = found?.date ?? null;
        if (!when || when.getTime() <= start.getTime()) continue;
        if (!best || when < best.when) best = { key, label, when };
    }

    return best;
}

//==========================================================
// FACTS
//==========================================================

/**
 * The calendar half of the page for ANY date: year, day, weekday,
 * quatrain (or Festday) and the moon. Anything that cannot be worked
 * out (a date outside the supported range) is left null, so a page is
 * never NaN or blank.
 */
export function buildDateFacts(date) {

    const facts = {
        date: new Date(date),
        year: null,
        dayOfYear: null,
        weekday: null,
        quatrain: null,
        dayOfQuatrain: null,
        festDay: false,
        festNumber: 0,
        festDays: 0,
        moon: null,
        moonNight: null,
        moonPhase: null
    };

    let paul = null;

    try {
        paul = getPaulCoordinates(date);
    } catch {
        paul = null;     // outside the supported years
    }

    const solar = paul?.solar;

    if (solar && Number.isFinite(solar.solarYear)) {

        facts.year = solar.solarYear;

        if (solar.festDay) {
            facts.festDay = true;
            facts.festNumber = solar.festNumber;
            facts.festDays = solar.festDays;
            facts.dayOfYear = DAYS_IN_YEAR + solar.festNumber;
        }
        else if (Number.isFinite(solar.solarDay) && solar.solarDay >= 1) {
            facts.dayOfYear = solar.solarDay;
            facts.weekday = solar.weekday;
            facts.quatrain = Math.floor((solar.solarDay - 1) / 28) + 1;
            facts.dayOfQuatrain = ((solar.solarDay - 1) % 28) + 1;
        }
        else {
            facts.year = null;
        }
    }

    //------------------------------------------------------
    // Moon: the most recent full moon of THIS Paulmanac year
    //------------------------------------------------------

    if (facts.year != null) {

        const yearRow = getYearData(facts.year);
        const equinox = yearRow?.springEquinox;
        const moon = paul?.moon;

        const hasCurrent =
            moon && moon.number > 0 && moon.name && moon.startDate &&
            equinox && compareDates(moon.startDate, equinox) >= 0;

        if (hasCurrent) {
            facts.moon = {
                kind: "past",
                number: moon.number,
                name: moon.name,
                daysAgo: Math.max(0, daysBetween(date, moon.startDate))
            };
        }
        else {
            // Between the equinox and the year's first full moon
            // ("Renewal"): the previous year's last moon is not this year's.
            const upcoming = (yearRow?.fullMoons ?? [])
                .find(m => compareDates(m.date, date) >= 0);

            if (upcoming) {
                facts.moon = {
                    kind: "upcoming",
                    number: upcoming.number,
                    name: upcoming.name,
                    daysUntil: Math.max(0, daysBetween(upcoming.date, date))
                };
            }
        }

        // The tile's own "Night N" (counted from the most recent full moon)
        if (Number.isFinite(paul?.moon?.night)) facts.moonNight = paul.moon.night;
        // For the "Moon" coordinate: the engine's current moon, as the tile shows it
        if (paul?.moon?.number > 0) {
            facts.engineMoon = { number: paul.moon.number, name: paul.moon.name };
        }
    }

    //------------------------------------------------------
    // The Moon's actual face that day
    //------------------------------------------------------

    try {
        const m = moonOnDate(date);
        if (Number.isFinite(m.elongation) && Number.isFinite(m.illumination)) {
            facts.moonPhase = {
                elongation: m.elongation,
                illumination: m.illumination,
                percent: Math.round(m.illumination * 100),
                waxing: m.waxing,
                name: moonPhaseName(m.elongation)
            };
        }
    } catch {
        facts.moonPhase = null;
    }

    return facts;
}

function resolvePlace(place) {
    return place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
        ? place
        : DEFAULT_PLACE;
}

/**
 * Everything the LIVE page says: the calendar half for `now`, plus the
 * countdown to the next rise / set at the observer's coordinates.
 *
 * `place` = { latitude, longitude, label, isDefault } (all optional).
 */
export function buildLiveFacts(now = new Date(), place = null) {

    const facts = buildDateFacts(now);

    const p = resolvePlace(place);

    facts.place = {
        latitude: p.latitude,
        longitude: p.longitude,
        label: p.label ?? null,
        isDefault: !!p.isDefault
    };

    const next = findNextSkyEvent(now, p.latitude, p.longitude);

    facts.sky = next
        ? { ...next, ms: next.when.getTime() - now.getTime() }
        : { key: null, label: null, when: null, ms: null };

    return facts;
}

/**
 * Same facts, with only the sky countdown recomputed for a later
 * `now` -- cheap enough to run every few seconds while the page is
 * open (the calendar half only changes once a day).
 */
export function refreshSky(facts, now) {
    const p = facts.place;
    const next = p ? findNextSkyEvent(now, p.latitude, p.longitude) : null;
    return {
        ...facts,
        sky: next
            ? { ...next, ms: next.when.getTime() - now.getTime() }
            : { key: null, label: null, when: null, ms: null }
    };
}

//==========================================================
// COMPACT READOUT (Solar Year Helix)
//==========================================================

/** "Sun, Dec 13, 2026" -- the short Gregorian date. */
export function compactDate(date, locale) {
    return date.toLocaleDateString(locale, {
        weekday: "short", month: "short", day: "numeric", year: "numeric"
    });
}

/**
 * The Paulmanac half of the helix readout, as two single-line strings:
 *   pal:     "Terraday \u00B7 Quatrain 10, Day 17"   or  "Festday 1 of 2"
 *   dayMoon: "Year Day 269 \u00B7 Moon 9 \u00B7 Ice Moon"
 * Both are "" when the date is outside the almanac, never NaN.
 */
export function helixReadoutLines(facts) {

    if (!facts || facts.year == null || facts.dayOfYear == null) {
        return { pal: "", dayMoon: "" };
    }

    const pal = facts.festDay
        ? (facts.festDays > 1
            ? `Festday ${facts.festNumber} of ${facts.festDays}`
            : "Festday")
        : `${facts.weekday} \u00B7 Quatrain ${facts.quatrain}, Day ${facts.dayOfQuatrain}`;

    const parts = [`Year Day ${facts.dayOfYear}`];

    if (facts.engineMoon) {
        parts.push(`Moon ${facts.engineMoon.number}`);
        parts.push(moonDisplayName(facts.engineMoon.name));
    }

    return { pal, dayMoon: parts.join(" \u00B7 ") };
}

/** "present" for today, otherwise "past" or "future". */
export function tenseFor(date, now = new Date()) {
    const c = compareDates(date, now);
    return c === 0 ? "present" : c < 0 ? "past" : "future";
}

//==========================================================
// PROSE
//==========================================================

function moonDisplayName(name) {
    // Years with an unnamed extra moon ("Moon 14") must not read "Moon 14 Moon".
    return /^Moon\s+\d+$/i.test(name) ? name : `${name} Moon`;
}

/**
 * The page's paragraphs, as HTML strings. Live values are wrapped
 * in <em class="lv"> so the page can set them in italic gold.
 *
 * `tense` is "present" (today: Paul's own voice, with the live sky
 * countdown), or "past" / "future" for a date picked in the Jump to
 * Date sheet: the same story told of that day, without any countdown.
 */
export function buildParagraphs(facts, tense = "present") {

    const out = [];
    const present = tense === "present";
    const that = present ? "this" : "that";
    const was = present ? "is" : tense === "past" ? "was" : "will be";
    const THAT_DAY = present ? "today" : "that day";

    //------------------------------------------------------
    // 1. Year and day
    //------------------------------------------------------

    if (facts.year != null) {

        let p = `The ${em(ordinal(facts.year))} year since the modern personification of the sun.`;

        if (facts.dayOfYear != null) {
            p += ` The ${em(`${ordinal(facts.dayOfYear)} day`)} since life sprung forth in the northern hemisphere at the spring equinox, beginning ${that} year.`;
        }

        out.push(p);
    }

    //------------------------------------------------------
    // 2. Quatrain and weekday
    //------------------------------------------------------

    if (facts.year != null && facts.dayOfYear != null) {

        let p = `That new year\u2019s day began the first 28-day month (or \u201Cquatrain\u201D), in keeping with human rhythm. ` +
            `Conveniently, each quatrain contains four weeks of seven days, and every single year begins perfectly on a ${em("Solday")}`;

        const lead = present ? "today happens to be"
            : tense === "past" ? "that day happened to be"
            : "that day will be";

        if (facts.festDay) {

            const n = facts.festNumber;
            const total = facts.festDays;

            let which;
            if (total <= 1) {
                which = `the year\u2019s single ${em("Festday")}`;
            }
            else {
                which = `${em(ordinalWord(n))} of the year\u2019s ${em(numberWord(total))} ${em("Festdays")}`;
            }

            const Today = present ? "Today, though, lies" : "That day, though, " + (tense === "past" ? "lay" : "lies");
            const itIs = present ? "it is" : `it ${was}`;
            p += `. ${Today} just past the thirteenth quatrain: ${itIs} ${which}, ` +
                `a small celebration that carries the year home to the next spring equinox.`;
        }
        else if (facts.dayOfYear === 1) {
            p += `; and ${THAT_DAY} ${was} that very beginning: ${em(facts.weekday)} the ${em(`${ordinal(facts.dayOfQuatrain)} day`)} of ${em(`quatrain ${numberWord(facts.quatrain)}`)}.`;
        }
        else {
            p += `; ${lead} ${em(facts.weekday)} the ${em(`${ordinal(facts.dayOfQuatrain)} day`)} of ${em(`quatrain ${numberWord(facts.quatrain)}`)}.`;
        }

        out.push(p);
    }

    //------------------------------------------------------
    // 3. Moon
    //------------------------------------------------------

    const m = facts.moon;

    if (m) {

        const keeps = present ? "keeps" : tense === "past" ? "kept" : "keeps";
        let p = `The moon ${keeps} her own nocturnal rhythm. `;

        if (m.kind === "past") {

            if (present) {
                const { lead, verb } = daysAgoPhrase(m.daysAgo);
                const leadHtml = m.daysAgo <= 1 ? lead : em(lead);
                p += `${leadHtml} ${verb} the ${em(ordinalWord(m.number))} full moon of the year: the \u201C${em(moonDisplayName(m.name))}\u201D.`;
            }
            else if (m.daysAgo <= 0) {
                p += `That day ${was} itself the ${em(ordinalWord(m.number))} full moon of the year: the \u201C${em(moonDisplayName(m.name))}\u201D.`;
            }
            else {
                const after = m.daysAgo === 1 ? "the day after" : `${em(`${m.daysAgo} days`)} after`;
                const fell = tense === "past" ? "fell" : "will fall";
                p += `That day ${fell} ${after} the ${em(ordinalWord(m.number))} full moon of the year: the \u201C${em(moonDisplayName(m.name))}\u201D.`;
            }
        }
        else {
            const arrives = tense === "past" ? "arrived" : "arrives";
            const when = m.daysUntil <= 0 ? "that night"
                : m.daysUntil === 1 ? "the next night"
                : `${em(`${m.daysUntil} days`)} later`;
            if (present) {
                const whenNow = m.daysUntil <= 0 ? "tonight"
                    : m.daysUntil === 1 ? "tomorrow"
                    : `in ${em(`${m.daysUntil} days`)}`;
                p += `This year\u2019s first full moon, the \u201C${em(moonDisplayName(m.name))}\u201D, has not yet risen; she arrives ${whenNow}.`;
            }
            else {
                p += `That year\u2019s first full moon, the \u201C${em(moonDisplayName(m.name))}\u201D, had not yet risen; she ${tense === "past" ? "arrived" : "arrives"} ${when}.`;
            }
        }

        out.push(p);
    }

    //------------------------------------------------------
    // 4. Sky
    //------------------------------------------------------

    if (present) {

        const sky = facts.sky;

        if (sky && sky.key) {
            out.push(
                `If you look to the sky now, you are ${em(formatDuration(sky.ms))} away from ${em(sky.label.toLowerCase())}.`
            );
        }
        else {
            out.push(
                `If you look to the sky now, no sunrise, sunset, moonrise or moonset is due soon at this latitude \u2014 the heavens are holding their pose.`
            );
        }
    }
    else if (facts.moonPhase?.name) {

        const mp = facts.moonPhase;
        const stood = tense === "past" ? "stood" : "will stand";
        const lit = mp.percent <= 0 ? "dark"
            : mp.percent >= 100 ? "wholly lit"
            : `${mp.percent}% lit`;
        const label = {
            "New": "a new moon",
            "Waxing Crescent": "a waxing crescent",
            "First Quarter": "at first quarter",
            "Waxing Gibbous": "a waxing gibbous",
            "Full": "a full moon",
            "Waning Gibbous": "a waning gibbous",
            "Last Quarter": "at last quarter",
            "Waning Crescent": "a waning crescent"
        }[mp.name] ?? mp.name.toLowerCase();
        out.push(
            `Looking to the sky that night, the moon ${stood} ${em(lit)}, ${em(label)}.`
        );
    }

    return out;
}

/** Today's page: Paul's voice plus the live countdown. */
export function buildLiveParagraphs(facts) {
    return buildParagraphs(facts, "present");
}

/**
 * One call for the Jump to Date sheet: the facts and the paragraphs for
 * any date. Today gets the live page (with the countdown); every other
 * date is told in the past or future tense and ends on the moon.
 */
export function buildDateReading(date, now = new Date(), place = null) {

    const tense = tenseFor(date, now);

    const facts = tense === "present"
        ? buildLiveFacts(now, place)
        : buildDateFacts(date);

    return { tense, facts, paragraphs: buildParagraphs(facts, tense) };
}

/** The small line under the sky sentence. */
export function placeNote(facts) {
    const p = facts.place;
    if (!p) return "";
    if (p.isDefault) {
        return `Sky over ${p.label ?? "Columbus, OH"} \u00B7 allow location for your own horizon`;
    }
    return p.label ? `Sky over ${p.label}` : "Sky over your location";
}
