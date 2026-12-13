/**
 * ==========================================================
 * Paulmanac Engine
 * ephemeris.js
 *
 * On-the-fly spring equinoxes and full moons for ANY year,
 * computed with astronomy-engine. The static tables
 * (solarEvents.js / fullMoons.js, 2026-2050, from USNO) stay the
 * source of truth where they exist; this fills in everything
 * else -- birthdays in 1982, dates in 2090 -- using exactly the
 * same rule: the calendar date is the EASTERN (America/New_York)
 * date of the instant.
 *
 * Pure functions, no DOM.
 * ==========================================================
 */

import {
    Seasons,
    SearchMoonPhase,
    MoonPhase,
    Illumination,
    Body,
    MakeTime
} from "astronomy-engine";

import { parseDate } from "./dateUtils.js";
import { MOONS } from "./constants.js";

/** The range the date picker and the engine accept. */
export const MIN_YEAR = 1800;
export const MAX_YEAR = 2200;

const EASTERN = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
});

/** "YYYY-MM-DD" of an instant, on the Eastern calendar. */
export function easternDateString(instant) {
    const parts = EASTERN.formatToParts(instant);
    const get = t => parts.find(p => p.type === t).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Instant of the March equinox of `year`. */
export function springEquinoxInstant(year) {
    return Seasons(year).mar_equinox.date;
}

/** "YYYY-MM-DD" (Eastern) of the March equinox. */
export function springEquinoxDateString(year) {
    return easternDateString(springEquinoxInstant(year));
}

/**
 * Every full moon whose Eastern date falls in [fromStr, toStr)
 * (date strings compare correctly as text). Returns
 * [{ date: "YYYY-MM-DD", instant: Date }].
 */
export function fullMoonsBetween(fromStr, toStr) {

    const out = [];

    // start a day and a half before the range so no full moon is skipped
    const [y, m, d] = fromStr.split("-").map(Number);
    let t = MakeTime(new Date(Date.UTC(y, m - 1, d - 2, 0, 0, 0)));

    for (let guard = 0; guard < 40; guard++) {

        const found = SearchMoonPhase(180, t, 45);
        if (!found) break;

        const dateStr = easternDateString(found.date);

        if (dateStr >= toStr) break;
        if (dateStr >= fromStr) out.push({ date: dateStr, instant: found.date });

        t = found.AddDays(20);    // a lunation is ~29.5 days
    }

    return out;
}

/**
 * The Paulmanac year that begins at the spring equinox of `year`,
 * in the same shape as an entry of calendarDatabase's DATABASE.
 * Moons are numbered/named by CALENDAR_SPEC: the first full moon on
 * or after the equinox date is Renewal, then Flower, Dance ...
 */
export function computeYearRow(year) {

    const eqStr = springEquinoxDateString(year);
    const nextEqStr = springEquinoxDateString(year + 1);

    const moons = fullMoonsBetween(eqStr, nextEqStr).map((m, i) => ({
        number: i + 1,
        name: MOONS[i] ?? `Moon ${i + 1}`,
        date: parseDate(m.date)
    }));

    const seasons = Seasons(year);

    return {
        springEquinox: parseDate(eqStr),
        summerSolstice: parseDate(easternDateString(seasons.jun_solstice.date)),
        autumnEquinox: parseDate(easternDateString(seasons.sep_equinox.date)),
        winterSolstice: parseDate(easternDateString(seasons.dec_solstice.date)),
        fullMoons: moons,
        computed: true
    };
}

/**
 * The Moon on a given day (local noon, so the date is unambiguous):
 * elongation (0 new .. 180 full), illuminated fraction 0..1.
 */
export function moonOnDate(date) {

    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);

    const elongation = MoonPhase(noon);
    const illum = Illumination(Body.Moon, noon);

    return {
        elongation,
        illumination: illum.phase_fraction,
        waxing: elongation < 180
    };
}
