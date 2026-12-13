/**
 * Paulmanac -- Jump to Date.
 *
 * An isolated sheet (like the top tile's): pick ANY date from 1800 to
 * 2200 and read its Paulmanac coordinates and story. The dashboard
 * stays on today. Past and future dates are computed with
 * astronomy-engine (engine/ephemeris.js), so a birthday in 1982 is as
 * complete as today.
 */

import {
    buildDateReading,
    cardinalTitle,
    ordinalTitle
} from "../engine/livePage.js";

import { MIN_YEAR, MAX_YEAR } from "../engine/ephemeris.js";
import { sheetOpened, sheetClosed } from "./sheetHistory.js";
import { moonEmoji } from "./components/SkyVault.js";

const MIN_ATTR = `${MIN_YEAR}-01-01`;
const MAX_ATTR = `${MAX_YEAR}-12-31`;

let modal = null;
let opener = null;
let getPlaceRef = () => null;
let timer = null;

function pad(n) { return String(n).padStart(2, "0"); }

export function toInputValue(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * "YYYY-MM-DD" -> a local Date at noon, or null if it is not a real
 * calendar day in the supported range. (Never `new Date("YYYY-MM-DD")`:
 * that is UTC midnight and lands on the evening before in the Americas.)
 */
export function parseInputValue(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (y < MIN_YEAR || y > MAX_YEAR) return null;
    const date = new Date(y, mo - 1, d, 12, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
    return date;
}

function esc(v) {
    return String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** The "coordinates" block, in the tile's own words. */
function coordinatesHtml(f) {

    if (f.year == null) return "";

    const festival = f.festDay;

    const dayValue = festival ? "Fest" : f.dayOfYear;
    const moonWord = f.engineMoon ? cardinalTitle(f.engineMoon.number) : "";
    const moonName = f.engineMoon ? `${f.engineMoon.name} Moon` : "";

    const weekday = festival ? "Festdays" : `${f.weekday},`;
    const quatrain = festival
        ? "Year Celebration"
        : `The ${ordinalTitle(f.dayOfQuatrain)} Day<br>of Quatrain ${cardinalTitle(f.quatrain)}`;

    const mp = f.moonPhase;
    const emoji = mp ? moonEmoji(mp.elongation) : "🌕";
    const phase = mp ? `${esc(mp.name)} \u00B7 ${mp.percent}% lit` : "";
    const night = f.moonNight ? `Night ${cardinalTitle(f.moonNight)}` : "";

    return `
        <div class="jumpCoords">
            <div class="jumpCoordsSolar">
                <div class="jumpLabel">YEAR</div>
                <div class="jumpValue">${esc(f.year)}</div>
                <div class="jumpLabel">DAY</div>
                <div class="jumpValue">${esc(dayValue)}</div>
                <div class="jumpLabel">MOON</div>
                <div class="jumpMoonWord">${esc(moonWord)}</div>
            </div>
            <div class="jumpCoordsDay">
                <div class="jumpWeekday">${esc(weekday)}</div>
                <div class="jumpQuatrain">${quatrain}</div>
            </div>
            <div class="jumpCoordsMoon">
                <div class="jumpMoonIcon" aria-hidden="true">${emoji}</div>
                <div class="jumpMoonName">${esc(moonName)}</div>
                <div class="jumpMoonNight">${esc(night)}</div>
                <div class="jumpMoonPhase">${phase}</div>
            </div>
        </div>
    `;
}

function build() {

    const root = document.createElement("div");
    root.className = "liveModal jumpModal";
    root.hidden = true;
    root.innerHTML = `
        <div class="liveModalBackdrop" data-jump-close></div>
        <div class="liveModalPanel jumpPanel"
             role="dialog"
             aria-modal="true"
             aria-label="Jump to Date">
            <button type="button"
                    class="liveModalClose"
                    aria-label="Close"
                    data-jump-close>&times;</button>

            <header class="jumpHead">
                <div class="jumpEmblem" aria-hidden="true">✦</div>
                <h1 class="jumpTitle">Jump to Date</h1>
                <p class="jumpSub">Any day from ${MIN_YEAR} to ${MAX_YEAR}, birthdays included.</p>
            </header>

            <div class="jumpPicker">
                <label class="jumpPickLabel" for="jumpDate">Date</label>
                <input id="jumpDate"
                       class="jumpDate"
                       type="date"
                       min="${MIN_ATTR}"
                       max="${MAX_ATTR}"
                       required>
                <button type="button" class="jumpToday" id="jumpToday">Today</button>
            </div>

            <div class="jumpOrnament liveOrnament" aria-hidden="true"><span></span><i>✦</i><span></span></div>

            <div class="jumpResult" id="jumpResult" aria-live="polite"></div>
        </div>
    `;

    root.addEventListener("click", e => {
        if (e.target.closest("[data-jump-close]")) closeJumpToDate();
    });

    root.addEventListener("keydown", e => {
        if (e.key !== "Tab") return;
        // keep Tab inside the sheet
        const items = [...root.querySelectorAll("button, input")].filter(el => !el.disabled && el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    const input = root.querySelector("#jumpDate");
    input.addEventListener("input", render);
    input.addEventListener("change", render);

    root.querySelector("#jumpToday").addEventListener("click", () => {
        input.value = toInputValue(new Date());
        render();
        input.focus({ preventScroll: true });
    });

    document.body.appendChild(root);
    return root;
}

function render() {

    const input = modal.querySelector("#jumpDate");
    const out = modal.querySelector("#jumpResult");
    const picked = parseInputValue(input.value);

    if (!picked) {
        out.innerHTML = `<p class="jumpNote">Choose a date between ${MIN_YEAR} and ${MAX_YEAR}.</p>`;
        return;
    }

    const now = new Date();
    const reading = buildDateReading(picked, now, getPlaceRef());
    const f = reading.facts;

    const heading = picked.toLocaleDateString("en-US", {
        weekday: "long", year: "numeric", month: "long", day: "numeric"
    });

    const story = reading.paragraphs.map(p => `<p>${p}</p>`).join("");

    const body = f.year == null
        ? `<p class="jumpNote">The almanac does not reach this date.</p>`
        : `${coordinatesHtml(f)}<div class="jumpOrnament liveOrnament" aria-hidden="true"><span></span><i>✦</i><span></span></div><div class="liveProse jumpStory">${story}</div>`;

    const html = `
        <h2 class="jumpDateHeading">${esc(heading)}${reading.tense === "present" ? ` <span class="jumpBadge">today</span>` : ""}</h2>
        ${body}
    `;

    if (out.dataset.html !== html) {
        out.innerHTML = html;
        out.dataset.html = html;
    }
}

function onKeydown(e) {
    if (e.key === "Escape") {
        e.preventDefault();
        closeJumpToDate();
    }
}

export function openJumpToDate(getPlace, openerEl = document.activeElement) {

    if (!modal) modal = build();
    if (!modal.hidden) return;

    getPlaceRef = getPlace || getPlaceRef;
    opener = openerEl;

    const input = modal.querySelector("#jumpDate");
    if (!input.value) input.value = toInputValue(new Date());

    delete modal.querySelector("#jumpResult").dataset.html;
    render();

    modal.hidden = false;
    sheetOpened("jump", closeJumpToDate);
    modal.querySelector(".liveModalPanel").scrollTop = 0;
    document.documentElement.classList.add("liveOpen");
    const app = document.getElementById("app");
    if (app) app.inert = true;
    document.addEventListener("keydown", onKeydown);

    // today's reading carries the live countdown: keep it moving
    timer = setInterval(() => {
        if (!document.hidden && parseInputValue(input.value) &&
            toInputValue(new Date()) === input.value) render();
    }, 15000);

    modal.querySelector(".liveModalClose").focus({ preventScroll: true });
}

export function closeJumpToDate() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    sheetClosed("jump");
    clearInterval(timer);
    timer = null;
    document.documentElement.classList.remove("liveOpen");
    const app = document.getElementById("app");
    if (app) app.inert = false;
    document.removeEventListener("keydown", onKeydown);
    if (opener && typeof opener.focus === "function") opener.focus({ preventScroll: true });
    opener = null;
}
