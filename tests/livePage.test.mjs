// Run: node tests/livePage.test.mjs
import {
    ordinal, ordinalWord, numberWord, formatDuration, daysAgoPhrase,
    findNextSkyEvent, refreshSky, buildLiveFacts, buildLiveParagraphs, placeNote
} from "../engine/livePage.js";
import { getPaulDate } from "../engine/calendarEngine.js";
import { DATABASE } from "../engine/calendarDatabase.js";

let failures = 0;
function eq(label, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}
function truthy(label, v) { eq(label, !!v, true); }
const text = html => html.replace(/<[^>]+>/g, "");

// --- words ------------------------------------------------
eq("ordinals", [1,2,3,4,11,12,13,21,22,23,101,111,112,269,364,365,366,2026,2027].map(ordinal),
   ["1st","2nd","3rd","4th","11th","12th","13th","21st","22nd","23rd","101st","111th","112th","269th","364th","365th","366th","2026th","2027th"]);
eq("ordinal words", [1,9,13,14].map(ordinalWord), ["first","ninth","thirteenth","14th"]);
eq("number words", [1,10,13].map(numberWord), ["one","ten","thirteen"]);
eq("duration 3h43", formatDuration((3*60+43)*60000), "3 hours and 43 minutes");
eq("duration 1h", formatDuration(3600000), "1 hour");
eq("duration 1h1", formatDuration(3660000), "1 hour and 1 minute");
eq("duration 2h", formatDuration(7200000), "2 hours");
eq("duration 12m", formatDuration(12*60000), "12 minutes");
eq("duration 1m", formatDuration(60000), "1 minute");
eq("duration <1m", formatDuration(20000), "less than a minute");
eq("duration 0", formatDuration(0), "less than a minute");
eq("duration negative", formatDuration(-5000), "less than a minute");
eq("duration 59m59s rolls to 1 hour", formatDuration(59*60000+40000), "1 hour");
eq("duration >1 day", formatDuration((26*60)*60000), "1 day and 2 hours");
eq("ago today", daysAgoPhrase(0), { lead: "Today", verb: "is" });
eq("ago yesterday", daysAgoPhrase(1), { lead: "Yesterday", verb: "was" });
eq("ago 19", daysAgoPhrase(19), { lead: "19 days ago", verb: "was" });

// --- the live facts agree with the top tile (getPaulDate) -
const COLUMBUS = { latitude: 39.9612, longitude: -82.9988, label: "Columbus, OH", isDefault: false };

function check(d, label) {
    const now = new Date(...d);
    const f = buildLiveFacts(now, COLUMBUS);
    const paul = getPaulDate(now);
    return { now, f, paul, label };
}

{   // Dec 13 2026 noon: Paul's own example
    const { f, paul } = check([2026, 11, 13, 12, 0], "dec13");
    eq("Dec 13 year", f.year, 2026);
    eq("Dec 13 = day 269", f.dayOfYear, 269);
    eq("Dec 13 weekday matches engine", f.weekday, paul.solar.weekday);
    eq("Dec 13 weekday is Terraday", f.weekday, "Terraday");
    eq("Dec 13 quatrain ten / day 17", [f.quatrain, f.dayOfQuatrain], [10, 17]);
    eq("Dec 13 moon is the 9th, Ice", [f.moon.kind, f.moon.number, f.moon.name], ["past", 9, "Ice"]);
    eq("Dec 13 moon matches engine", f.moon.number, paul.moon.number);
    eq("Dec 13 full moon 19 days ago (Nov 24)", f.moon.daysAgo, 19);
    const ps = buildLiveParagraphs(f).map(text);
    truthy("p1 year", ps[0].startsWith("The 2026th year since the modern personification of the sun."));
    truthy("p1 day", ps[0].includes("The 269th day since life sprung forth in the northern hemisphere at the spring equinox, beginning this year."));
    truthy("p2", ps[1].includes("today happens to be Terraday the 17th day of quatrain ten."));
    truthy("p2 starts with new year's day", ps[1].startsWith("That new year\u2019s day began the first 28-day month"));
    truthy("p3", ps[2].includes("19 days ago was the ninth full moon of the year: the \u201CIce Moon\u201D."));
    truthy("p4", /^If you look to the sky now, you are .+ away from (sunrise|moonrise|golden hour|sunset|moonset)\.$/.test(ps[3]));
    truthy("no NaN / undefined / null", !ps.join(" ").match(/NaN|undefined|null/));
}

{   // Day 1: equinox 2026 date
    const eqDate = DATABASE[2026].springEquinox;
    const now = new Date(eqDate.getFullYear(), eqDate.getMonth(), eqDate.getDate(), 9, 0);
    const f = buildLiveFacts(now, COLUMBUS);
    eq("day 1", [f.dayOfYear, f.weekday, f.quatrain, f.dayOfQuatrain], [1, "Solday", 1, 1]);
    const ps = buildLiveParagraphs(f).map(text);
    truthy("day 1 p1", ps[0].includes("The 1st day since life sprung forth"));
    truthy("day 1 p2", ps[1].includes("today is that very beginning: Solday the 1st day of quatrain one."));
    // Equinox-date full moon (if any) is Renewal; either way no NaN
    truthy("day 1 no NaN", !ps.join(" ").match(/NaN|undefined|null/));
    // before first full moon of the year -> upcoming
    if (f.moon) {
        if (f.moon.kind === "upcoming") {
            const p3 = ps.find(s => s.startsWith("The moon keeps"));
            truthy("day 1 upcoming moon sentence", /first full moon, the \u201CRenewal Moon\u201D, has not yet risen; she arrives/.test(p3));
        }
        else eq("day 1 full moon today is Renewal", f.moon.name, "Renewal");
    }
}

{   // Day 28 / 29 boundaries and last quatrain
    const eqDate = DATABASE[2026].springEquinox;
    const at = off => new Date(eqDate.getFullYear(), eqDate.getMonth(), eqDate.getDate() + off, 12, 0);
    const f28 = buildLiveFacts(at(27), COLUMBUS);
    const f29 = buildLiveFacts(at(28), COLUMBUS);
    const f364 = buildLiveFacts(at(363), COLUMBUS);
    eq("day 28", [f28.quatrain, f28.dayOfQuatrain, f28.weekday], [1, 28, "Paxday"]);
    eq("day 29", [f29.quatrain, f29.dayOfQuatrain, f29.weekday], [2, 1, "Solday"]);
    eq("day 364", [f364.quatrain, f364.dayOfQuatrain, f364.festDay], [13, 28, false]);
    for (const [name, f] of [["28", f28], ["29", f29], ["364", f364]])
        truthy(`day ${name} no NaN`, !buildLiveParagraphs(f).join(" ").match(/NaN|undefined|null/));
}

{   // Festdays: every year-end in the tables
    let seen = 0;
    for (const y of [2026, 2027, 2028, 2029, 2030]) {
        const eq0 = DATABASE[y].springEquinox;
        const nextEq = DATABASE[y + 1].springEquinox;
        const total = Math.round((new Date(nextEq.getFullYear(), nextEq.getMonth(), nextEq.getDate()) -
            new Date(eq0.getFullYear(), eq0.getMonth(), eq0.getDate())) / 86400000);
        for (let day = 365; day <= total; day++) {
            const now = new Date(eq0.getFullYear(), eq0.getMonth(), eq0.getDate() + day - 1, 12, 0);
            const f = buildLiveFacts(now, COLUMBUS);
            seen++;
            truthy(`festday ${y} #${day - 364}`, f.festDay && f.dayOfYear === day && f.quatrain === null);
            const ps = buildLiveParagraphs(f).map(text);
            const joined = ps.join(" ");
            truthy(`festday ${y} #${day - 364} sane prose`,
                !joined.match(/NaN|undefined|null|quatrain fourteen/) && /Festday/.test(ps[1]) && ps[0].includes(`The ${ordinal(day)} day`));
        }
    }
    truthy("saw festdays", seen >= 5);
    // wording for 1-festday and 2-festday years
    const one = buildLiveParagraphs({ year: 2026, dayOfYear: 365, festDay: true, festNumber: 1, festDays: 1 }).map(text)[1];
    const two1 = buildLiveParagraphs({ year: 2026, dayOfYear: 365, festDay: true, festNumber: 1, festDays: 2 }).map(text)[1];
    const two2 = buildLiveParagraphs({ year: 2026, dayOfYear: 366, festDay: true, festNumber: 2, festDays: 2 }).map(text)[1];
    truthy("1 festday wording", one.includes("the year\u2019s single Festday"));
    truthy("festday 1 of 2", two1.includes("first of the year\u2019s two Festdays"));
    truthy("festday 2 of 2", two2.includes("second of the year\u2019s two Festdays"));
}

{   // Full moon TODAY and YESTERDAY; moon strictly matches the tile at every full moon
    let checked = 0;
    for (const m of DATABASE[2026].fullMoons) {
        const d = m.date;
        const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 0);
        const f = buildLiveFacts(today, COLUMBUS);
        const p3 = buildLiveParagraphs(f).map(text).find(s => s.startsWith("The moon keeps"));
        truthy(`full moon today ${m.number} ${m.name}`, p3.includes(`Today is the ${ordinalWord(m.number)} full moon of the year: the \u201C${m.name} Moon\u201D.`));
        const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
        const f2 = buildLiveFacts(tomorrow, COLUMBUS);
        const p3b = buildLiveParagraphs(f2).map(text).find(s => s.startsWith("The moon keeps"));
        truthy(`yesterday was ${m.number}`, p3b.includes(`Yesterday was the ${ordinalWord(m.number)} full moon of the year`));
        checked++;
    }
    truthy("checked all 2026 full moons", checked >= 12);
}

{   // Between equinox and first full moon: never claims the previous year's moon
    const eqDate = DATABASE[2027].springEquinox;
    const first = DATABASE[2027].fullMoons[0];
    const gap = Math.round((first.date - eqDate) / 86400000);
    console.log(`     (2027 equinox ${eqDate.toDateString()} -> first moon ${first.date.toDateString()}, gap ~${gap}d)`);
    let upcomingSeen = 0;
    for (let off = 0; off < 32; off++) {
        const now = new Date(eqDate.getFullYear(), eqDate.getMonth(), eqDate.getDate() + off, 12, 0);
        const f = buildLiveFacts(now, COLUMBUS);
        const p3 = buildLiveParagraphs(f).map(text).find(s => s.startsWith("The moon keeps")) ?? "";
        if (f.moon?.kind === "upcoming") {
            upcomingSeen++;
            eq(`2027 +${off} upcoming is Renewal, moon 1`, [f.moon.name, f.moon.number], ["Renewal", 1]);
            truthy(`2027 +${off} wording`, /has not yet risen; she arrives (tonight|tomorrow|in \d+ days)\./.test(p3));
        } else if (f.moon) {
            truthy(`2027 +${off} past moon belongs to this year`, f.moon.number >= 1 && f.moon.daysAgo >= 0);
        }
    }
    truthy(`saw days before the first full moon (${upcomingSeen})`, upcomingSeen >= 1);
}

{   // Every day of two whole years: no NaN, ever, and matches engine
    let n = 0, bad = 0;
    const start = new Date(2026, 3, 1, 12, 0);
    for (let i = 0; i < 740; i++) {
        const now = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12, 0);
        const f = buildLiveFacts(now, COLUMBUS);
        const paul = getPaulDate(now);
        const html = buildLiveParagraphs(f).join(" ");
        n++;
        if (/NaN|undefined|null|quatrain fourteen/.test(text(html))) bad++;
        if (!paul.solar.festDay && paul.solar.solarDay !== f.dayOfYear) bad++;
        if (!paul.solar.festDay && paul.solar.weekday !== f.weekday) bad++;
        if (paul.solar.solarYear !== f.year) bad++;
    }
    eq(`740 days scanned (${n}) with no bad output`, bad, 0);
}

{   // Beyond the supported years (1800-2200): still a graceful page
    const f = buildLiveFacts(new Date(2300, 5, 1, 12, 0), COLUMBUS);
    eq("beyond tables: year null", f.year, null);
    const ps = buildLiveParagraphs(f).map(text);
    eq("beyond tables: just the sky sentence", ps.length, 1);
    truthy("beyond tables sentence", ps[0].startsWith("If you look to the sky now"));
}

// --- sky -------------------------------------------------
{
    const now = new Date(2026, 11, 13, 4, 0);   // 4:00 AM local
    const ev = findNextSkyEvent(now, COLUMBUS.latitude, COLUMBUS.longitude);
    truthy("next event exists", ev && ev.when > now);
    console.log(`     next event from 4:00 AM Dec 13 at Columbus: ${ev.label} at ${ev.when.toString()}`);
    const evTokyo = findNextSkyEvent(now, 35.68, 139.69);
    truthy("differs by place", evTokyo && (evTokyo.when.getTime() !== ev.when.getTime() || evTokyo.key !== ev.key));
    eq("bad coords -> null", findNextSkyEvent(now, NaN, 0), null);
    // polar night / midnight sun: no crash
    const polar = findNextSkyEvent(now, 89.9, 0);
    truthy("polar does not throw", polar === null || polar.when > now);
    const f = buildLiveFacts(now, { latitude: 89.9, longitude: 0, label: "Pole" });
    truthy("polar prose has no NaN", !buildLiveParagraphs(f).join(" ").match(/NaN|undefined|null/));
    // 'ms' is what the sentence prints
    const f2 = buildLiveFacts(now, COLUMBUS);
    const sky = text(buildLiveParagraphs(f2).at(-1));
    truthy(`sentence uses formatDuration (${sky})`, sky.includes(formatDuration(f2.sky.ms)));
}

{   // refreshSky keeps the calendar half and recomputes only the countdown
    const t0 = new Date(2026, 11, 13, 4, 0);
    const f = buildLiveFacts(t0, COLUMBUS);
    const f2 = refreshSky(f, new Date(2026, 11, 13, 4, 10));
    eq("refreshSky keeps year/day", [f2.year, f2.dayOfYear], [f.year, f.dayOfYear]);
    eq("refreshSky counts down 10 minutes", Math.round((f.sky.ms - f2.sky.ms) / 60000), 10);
    eq("refreshSky same event", f2.sky.key, f.sky.key);
}

// --- location fallback -------------------------------------
{
    const f = buildLiveFacts(new Date(2026, 11, 13, 4, 0), null);
    eq("no location -> default place", [f.place.label, f.place.isDefault], ["Columbus, OH", true]);
    truthy("default note mentions allowing location", /allow location/.test(placeNote(f)));
    eq("known place note", placeNote({ place: { label: "Paris, FR", isDefault: false } }), "Sky over Paris, FR");
    eq("unlabeled place note", placeNote({ place: { label: null, isDefault: false } }), "Sky over your location");
    const f2 = buildLiveFacts(new Date(2026, 11, 13, 4, 0), { latitude: "x", longitude: undefined });
    eq("garbage location -> default", f2.place.isDefault, true);
}

// --- escaping ----------------------------------------------
{
    const html = buildLiveParagraphs({ year: null, dayOfYear: null, moon: { kind: "past", number: 2, name: "<b>Evil</b>", daysAgo: 3 }, sky: { key: null } }).join("");
    truthy("moon name is escaped", !html.includes("<b>Evil"));
}

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nall livePage tests passed");
