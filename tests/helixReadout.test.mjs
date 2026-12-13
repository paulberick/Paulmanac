// Run: node tests/helixReadout.test.mjs
import { buildDateFacts, helixReadoutLines, compactDate } from "../engine/livePage.js";
import { getYearData } from "../engine/calendarDatabase.js";

let failures = 0;
function eq(label, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}
function truthy(l, v, x = "") { eq(l + x, !!v, true); }
const L = d => helixReadoutLines(buildDateFacts(d));

eq("compact date", compactDate(new Date(2026, 11, 13), "en-US"), "Sun, Dec 13, 2026");
eq("compact date, 1-digit day", compactDate(new Date(2027, 0, 5), "en-US"), "Tue, Jan 5, 2027");
eq("Dec 13 2026", L(new Date(2026, 11, 13, 12)), { pal: "Terraday \u00B7 Quatrain 10, Day 17", dayMoon: "Year Day 269 \u00B7 Moon 9 \u00B7 Ice Moon" });

{   // Day 1 / 9 / 99 / 269 / 364
    const eq0 = getYearData(2026).springEquinox;
    const at = n => new Date(eq0.getFullYear(), eq0.getMonth(), eq0.getDate() + n - 1, 12);
    eq("Day 1", L(at(1)).pal, "Solday \u00B7 Quatrain 1, Day 1");
    truthy("Day 1 says Year Day 1", L(at(1)).dayMoon.startsWith("Year Day 1 \u00B7 "));
    eq("Day 9", L(at(9)).pal, "Lunaday \u00B7 Quatrain 1, Day 9");
    eq("Day 99", L(at(99)).pal, "Solday \u00B7 Quatrain 4, Day 15");
    truthy("Day 99 year-day", L(at(99)).dayMoon.startsWith("Year Day 99 \u00B7 Moon "));
    eq("Day 364", L(at(364)).pal, "Paxday \u00B7 Quatrain 13, Day 28");
    eq("Day 365 is a Festday", L(at(365)).pal, "Festday");
    eq("Festday year-day", L(at(365)).dayMoon.startsWith("Year Day 365 \u00B7 Moon "), true);
}
{   // Festday 1 of 2 / 2 of 2 (find a 366-day year)
    let y2 = null;
    for (let y = 2026; y < 2060 && !y2; y++) {
        const a = getYearData(y).springEquinox, b = getYearData(y + 1).springEquinox;
        const len = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
        if (len === 366) y2 = y;
    }
    truthy("found a two-Festday year", y2);
    const a = getYearData(y2).springEquinox;
    const at = n => new Date(a.getFullYear(), a.getMonth(), a.getDate() + n - 1, 12);
    eq("Festday 1 of 2", L(at(365)).pal, "Festday 1 of 2");
    eq("Festday 2 of 2", L(at(366)).pal, "Festday 2 of 2");
    eq("Year Day 366", L(at(366)).dayMoon.startsWith("Year Day 366"), true);
}

{   // every day of 6 years: single-line, bounded width, all pieces present, no bad strings
    let n = 0, bad = 0, maxPal = 0, maxDM = 0, widest = "";
    for (const y of [1982, 2026, 2027, 2028, 2035, 2100]) {
        for (let i = 0; i < 367; i++) {
            const d = new Date(y, 0, 1 + i, 12);
            if (d.getFullYear() !== y) break;
            const l = L(d);
            n++;
            const s = `${l.pal} | ${l.dayMoon}`;
            if (/NaN|undefined|null|\n/.test(s) || !l.pal || !/^Year Day \d{1,3} \u00B7 Moon \d{1,2} \u00B7 \w+ Moon$/.test(l.dayMoon)) bad++;
            if (!/^(Festday( \d of \d)?|(Solday|Lunaday|Terraday|Waterday|Dreamday|Fireday|Paxday) \u00B7 Quatrain \d{1,2}, Day \d{1,2})$/.test(l.pal)) bad++;
            maxPal = Math.max(maxPal, l.pal.length);
            if (l.dayMoon.length > maxDM) { maxDM = l.dayMoon.length; widest = l.dayMoon; }
        }
    }
    eq(`${n} days: every readout complete and single-line`, bad, 0);
    console.log(`     longest pal ${maxPal} chars; longest day/moon ${maxDM} chars ("${widest}")`);
    truthy("lines stay short enough for 360px", maxPal <= 34 && maxDM <= 40);
}
eq("outside the almanac -> empty, not NaN", L(new Date(2300, 1, 1, 12)), { pal: "", dayMoon: "" });

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nall helix readout tests passed");
