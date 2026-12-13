// Run: node tests/ephemeris.test.mjs
// On-the-fly equinoxes / full moons (astronomy-engine) vs the 2026-2050
// USNO tables, and complete readings for historical and future dates.
import {
    computeYearRow, springEquinoxDateString, fullMoonsBetween,
    easternDateString, moonOnDate, MIN_YEAR, MAX_YEAR
} from "../engine/ephemeris.js";
import { DATABASE, getYearData } from "../engine/calendarDatabase.js";
import { SOLAR_EVENTS } from "../engine/solarEvents.js";
import { FULL_MOONS } from "../engine/fullMoons.js";
import { getPaulDate, getPaulCoordinates } from "../engine/calendarEngine.js";
import { buildDateFacts, buildDateReading, buildParagraphs, tenseFor } from "../engine/livePage.js";
import { MOONS } from "../engine/constants.js";

let failures = 0;
function eq(label, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}
function truthy(label, v, extra = "") { eq(label + extra, !!v, true); }
const ds = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const text = html => html.replace(/<[^>]+>/g, "");
const BAD = /NaN|undefined|null|\[object|quatrain fourteen|Infinity/;

// ---------------------------------------------------------
// 1. computed == tabulated, for every tabulated year
// ---------------------------------------------------------
{
    let eqMismatch = 0, seasonMismatch = 0, moonMismatch = 0, rawMismatch = 0, moons = 0, raw = 0;
    for (let y = 2026; y <= 2049; y++) {
        const c = computeYearRow(y), s = DATABASE[y];
        if (ds(c.springEquinox) !== ds(s.springEquinox)) eqMismatch++;
        if (c.fullMoons.length !== s.fullMoons.length) moonMismatch++;
        c.fullMoons.forEach((m, i) => {
            moons++;
            const o = s.fullMoons[i];
            if (!o || ds(m.date) !== ds(o.date) || m.name !== o.name || m.number !== o.number) moonMismatch++;
        });
    }
    for (let y = 2026; y <= 2050; y++) {
        const c = computeYearRow(y);
        const t = Object.fromEntries(SOLAR_EVENTS[y].map(e => [e.type, e.date]));
        if (ds(c.springEquinox) !== t["Spring Equinox"]) seasonMismatch++;
        if (ds(c.summerSolstice) !== t["Summer Solstice"]) seasonMismatch++;
        if (ds(c.autumnEquinox) !== t["Autumn Equinox"]) seasonMismatch++;
        if (ds(c.winterSolstice) !== t["Winter Solstice"]) seasonMismatch++;
        const mine = fullMoonsBetween(`${y}-01-01`, `${y + 1}-01-01`).map(m => m.date);
        const theirs = FULL_MOONS[y].map(m => m.date);
        raw += theirs.length;
        if (JSON.stringify(mine) !== JSON.stringify(theirs)) rawMismatch++;
    }
    eq(`spring equinox date matches table, 2026-2049`, eqMismatch, 0);
    eq(`all four seasons match table, 2026-2050`, seasonMismatch, 0);
    eq(`all ${moons} Paulmanac moons (date, number, name) match table`, moonMismatch, 0);
    eq(`all ${raw} raw full-moon dates match table`, rawMismatch, 0);
}

// ---------------------------------------------------------
// 2. getYearData: table where complete, computed elsewhere
// ---------------------------------------------------------
{
    truthy("2026 uses the table", getYearData(2026) === DATABASE[2026]);
    truthy("2050 (table has no moons) is computed", getYearData(2050).fullMoons.length >= 12);
    truthy("1982 computed", getYearData(1982).computed === true && getYearData(1982).fullMoons.length >= 12);
    eq("Paulmanac moon names follow the rule", getYearData(1982).fullMoons.map(m => m.name).slice(0, 4), MOONS.slice(0, 4));
    eq("1982 moon numbering 1..n", getYearData(1982).fullMoons.map(m => m.number), getYearData(1982).fullMoons.map((_, i) => i + 1));
    truthy("12 or 13 moons every year 1900-2150", (() => {
        for (let y = 1900; y <= 2150; y++) { const n = getYearData(y).fullMoons.length; if (n < 12 || n > 13) return false; }
        return true;
    })());
    eq("out of range -> null", [getYearData(1500), getYearData(1797), getYearData(2203)], [null, null, null]);
    truthy("one year of margin each side", getYearData(1799) && getYearData(2201));
    eq("range constants", [MIN_YEAR, MAX_YEAR], [1800, 2200]);
    // known astronomy: 1982 spring equinox was March 20 (22:56 UTC -> 17:56 EST)
    eq("1982 spring equinox Eastern date", springEquinoxDateString(1982), "1982-03-20");
    // 1975 equinox: 05:57 UTC Mar 21 = 00:57 EST Mar 21 -- just after Eastern midnight
    eq("1975 spring equinox Eastern date", springEquinoxDateString(1975), "1975-03-21");
    // 1982: 22:55 UTC Mar 20 = 17:55 EST Mar 20; 2000: 07:35 UTC Mar 20
    // 2000: Mar 20 07:35 UTC
    eq("2000 spring equinox Eastern date", springEquinoxDateString(2000), "2000-03-20");
    // famous full moon: 1999-12-22 (22 Dec 1999 17:31 UTC)
    truthy("full moon 1999-12-22 found", fullMoonsBetween("1999-12-01", "2000-01-01").some(m => m.date === "1999-12-22"));
    // a total lunar eclipse full moon: 2000-01-21 (04:40 UTC -> Jan 20 EST 23:40)
    truthy("2000-01 full moon on Eastern date Jan 20", fullMoonsBetween("2000-01-01", "2000-02-01").some(m => m.date === "2000-01-20"));
    eq("Eastern conversion crosses midnight", easternDateString(new Date("2000-01-21T04:40:00Z")), "2000-01-20");
}

// ---------------------------------------------------------
// 3. the engine works for any date, and the dashboard path is unchanged
// ---------------------------------------------------------
{
    const now = new Date(2026, 11, 13, 12, 0);
    const p = getPaulDate(now);
    eq("today's tile values unchanged", [p.solar.solarYear, p.solar.solarDay, p.solar.weekday, p.moon.number, p.moon.name], [2026, 269, "Terraday", 9, "Ice"]);
    truthy("dashboard still has upcoming events", p.paulmanac.length > 0 && p.nextEvent.solar);
    const old = getPaulDate(new Date(1982, 6, 15, 12, 0));
    eq("1982 getPaulDate has no stray future events", old.paulmanac, []);
    eq("coordinates for 2026-03-19 (day before equinox) fall in 2025", getPaulCoordinates(new Date(2026, 2, 19, 12)).solar.solarYear, 2025);
    eq("coordinates for 2026-03-20 start 2026", getPaulCoordinates(new Date(2026, 2, 20, 12)).solar.solarDay, 1);
    // 2050 -> 2051 boundary (tables end here)
    const late = getPaulCoordinates(new Date(2051, 0, 15, 12));
    eq("Jan 2051 is still Paulmanac year 2050", late.solar.solarYear, 2050);
    truthy("Jan 2051 has a moon", late.moon.number > 0);
}

// ---------------------------------------------------------
// 4. complete readings for birthdates, boundaries and the future
// ---------------------------------------------------------
const NOW = new Date(2026, 11, 13, 12, 0);
const DATES = [
    ["1982-07-15", new Date(1982, 6, 15, 12)],
    ["1975-03-21 (equinox day)", new Date(1975, 2, 21, 12)],
    ["1975-03-20 (day before)", new Date(1975, 2, 20, 12)],
    ["1970-01-01", new Date(1970, 0, 1, 12)],
    ["1984-02-29 (leap day)", new Date(1984, 1, 29, 12)],
    ["1990-12-31", new Date(1990, 11, 31, 12)],
    ["1999-12-31", new Date(1999, 11, 31, 12)],
    ["2000-02-29 (leap day)", new Date(2000, 1, 29, 12)],
    ["1900-01-01", new Date(1900, 0, 1, 12)],
    ["1800-06-01 (range min)", new Date(1800, 5, 1, 12)],
    ["2035-08-08 (future)", new Date(2035, 7, 8, 12)],
    ["2100-03-01", new Date(2100, 2, 1, 12)],
    ["2150-10-10", new Date(2150, 9, 10, 12)],
    ["2199-12-31 (range max)", new Date(2199, 11, 31, 12)]
];

for (const [label, d] of DATES) {
    const r = buildDateReading(d, NOW, null);
    const html = r.paragraphs.join(" ");
    const f = r.facts;
    truthy(`${label}: complete facts`, f.year != null && f.dayOfYear >= 1 && (f.festDay || (f.weekday && f.quatrain >= 1 && f.quatrain <= 13 && f.dayOfQuatrain >= 1 && f.dayOfQuatrain <= 28)));
    truthy(`${label}: 3-4 paragraphs, no NaN/undefined`, r.paragraphs.length >= 3 && !BAD.test(text(html)), ` -> ${text(html).slice(0, 0)}`);
    truthy(`${label}: no live countdown for another day`, !/If you look to the sky now|away from/.test(html));
    truthy(`${label}: a moon sentence`, /moon/.test(text(html)));
    truthy(`${label}: moon phase present`, f.moonPhase && f.moonPhase.percent >= 0 && f.moonPhase.percent <= 100 && f.moonPhase.name);
    truthy(`${label}: tense`, r.tense === (d < NOW ? "past" : "future"));
}

{   // concrete values, cross-checked by hand
    const f = buildDateFacts(new Date(1982, 6, 15, 12));
    // 1982 equinox Mar 20 -> Jul 15 is day 118
    eq("1982-07-15 is day 118 of year 1982", [f.year, f.dayOfYear], [1982, 118]);
    eq("1982-07-15 weekday/quatrain", [f.weekday, f.quatrain, f.dayOfQuatrain], ["Fireday", 5, 6]);
    const f75 = buildDateFacts(new Date(1975, 2, 21, 12));
    eq("1975-03-21 is day 1 / Solday", [f75.year, f75.dayOfYear, f75.weekday], [1975, 1, "Solday"]);
    const f75b = buildDateFacts(new Date(1975, 2, 20, 12));
    truthy("1975-03-20 still belongs to year 1974 (a Festday)", f75b.year === 1974 && f75b.dayOfYear >= 365 && f75b.festDay);
    const txt = text(buildParagraphs(f, "past").join(" "));
    truthy("past voice: 'beginning that year', 'that day happened to be'", txt.includes("beginning that year") && txt.includes("that day happened to be Fireday the 6th day of quatrain five"));
    truthy("past voice: moon sentence", /The moon kept her own nocturnal rhythm\. That day fell (the day after|\d+ days after) the \w+ full moon of the year: the \u201C\w+ Moon\u201D\./.test(txt) || /That day was itself the/.test(txt));
    truthy("past voice ends on the moon's face", /Looking to the sky that night, the moon stood \d+% lit, (a|at) [a-z ]+\.$/.test(txt) || /the moon stood (dark|wholly lit)/.test(txt), ` [${txt.slice(-80)}]`);
}

{   // every day of 1900, 1982 and 2035 (leap + festday years): never a bad string
    let n = 0, bad = 0, fest = 0;
    for (const y of [1900, 1982, 1984, 2000, 2035, 2151]) {
        for (let i = 0; i < 366; i++) {
            const d = new Date(y, 0, 1 + i, 12);
            if (d.getFullYear() !== y) break;
            const r = buildDateReading(d, NOW, null);
            n++;
            if (BAD.test(text(r.paragraphs.join(" "))) || r.paragraphs.length < 3) bad++;
            if (r.facts.festDay) fest++;
            const c = getPaulCoordinates(d);
            if (c.solar.festDay ? r.facts.dayOfYear <= 364 : (r.facts.dayOfYear !== c.solar.solarDay)) bad++;
        }
    }
    eq(`scanned ${n} days across 6 years, bad = 0`, bad, 0);
    truthy(`saw festdays (${fest})`, fest >= 6);
}

{   // Paulmanac year length = 364 + 1 or 2 festdays for any year
    let ok = true;
    for (let y = 1800; y <= 2199; y++) {
        const a = getYearData(y).springEquinox, b = getYearData(y + 1).springEquinox;
        const len = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
        if (len !== 365 && len !== 366) ok = false;
    }
    truthy("every year 1800-2199 has 1 or 2 Festdays", ok);
}

{   // festday wording in the past and future
    const pf = d => text(buildParagraphs(buildDateFacts(d), tenseFor(d, NOW)).join(" "));
    // find a festday in 1982
    let found = null;
    for (let i = 0; i < 366 && !found; i++) { const d = new Date(1982, 2, 20 + 360 + i - 360 + 363, 12); const f = buildDateFacts(d); if (f.festDay) found = d; }
    truthy("found a 1982-83 festday", found);
    const t = pf(found);
    truthy("festday past wording", /That day, though, lay just past the thirteenth quatrain: it was (the year\u2019s single Festday|(first|second) of the year\u2019s \w+ Festdays)/.test(t) && !BAD.test(t), ` [${t.slice(300, 520)}]`);
    let ffound = null;
    for (let i = 0; i < 400 && !ffound; i++) { const d = new Date(2035, 2, 1 + i, 12); if (buildDateFacts(d).festDay) ffound = d; }
    const tf = pf(ffound);
    truthy("festday future wording", /That day, though, lies just past the thirteenth quatrain: it will be/.test(tf) && !BAD.test(tf));
}

{   // moon strictly before the year's first full moon, past + future
    let seen = 0;
    for (const y of [1982, 2035]) {
        const eqd = getYearData(y).springEquinox;
        const first = getYearData(y).fullMoons[0].date;
        const gap = Math.round((first - eqd) / 86400000);
        for (let off = 0; off < gap; off++) {
            const d = new Date(eqd.getFullYear(), eqd.getMonth(), eqd.getDate() + off, 12);
            const r = buildDateReading(d, NOW, null);
            const t = text(r.paragraphs.join(" "));
            if (r.facts.moon.kind === "upcoming") {
                seen++;
                truthy(`${ds(d)} upcoming Renewal wording`, /That year\u2019s first full moon, the \u201CRenewal Moon\u201D, had not yet risen; she (arrived|arrives) (that night|the next night|\d+ days later)\./.test(t), ` [${t.slice(-160)}]`);
            }
        }
    }
    console.log(`     (saw ${seen} pre-first-moon days)`);
}

{   // today's reading through the same entry point = the live page
    const r = buildDateReading(NOW, NOW, null);
    eq("today is present tense", r.tense, "present");
    truthy("today keeps the live countdown", /If you look to the sky now, you are .+ away from/.test(text(r.paragraphs.join(" "))));
    truthy("today's moon sentence is Paul's voice", text(r.paragraphs.join(" ")).includes("19 days ago was the ninth full moon of the year: the \u201CIce Moon\u201D."));
    eq("a different day later today still 'present'", tenseFor(new Date(2026, 11, 13, 23, 59), NOW), "present");
}

{   // moonOnDate sanity
    const full = moonOnDate(new Date(2026, 10, 24, 12));     // around Nov 24 2026 full moon
    truthy("full moon near 100%", full.illumination > 0.95);
    const nw = moonOnDate(new Date(2026, 10, 9, 12));        // new moon Nov 9 2026
    truthy("new moon near 0%", nw.illumination < 0.05);
}

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nall ephemeris tests passed");
