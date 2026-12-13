//==========================================================
// SOLAR YEAR HELIX
//
// A full-screen sheet with an SVG double helix: the bright
// gold strand is the Sun's path through the year (season colours
// for your hemisphere); the soft silver-blue strand is the Moon's
// path, with a Moon marker showing the phase at the selected date. Six months back, six months
// ahead, "You are here" in the middle. Tap or drag anywhere
// along it (pointer events, so mouse and touch) to scrub.
//
// Loaded lazily the first time the Path Visualizer button is
// tapped. All astronomy is offline (astronomy-engine).
//==========================================================

import { sheetOpened, sheetClosed } from "./sheetHistory.js";
import { buildDateFacts, compactDate, helixReadoutLines } from "../engine/livePage.js";

import {
    WINDOW_DAYS,
    turningPoints,
    dayPosition,
    dateFromOffset,
    pathFraction,
    offsetFromAxis,
    warmthPhase,
    surroundingTurningPoints,
    seasonOfKind,
    turningPointName,
    turningPointEmoji,
    SEASON_EMOJI,
    moonDots,
    moonInfo,
    moonPhaseShape,
    moonLitPath,
    HEMISPHERE_KEY,
    chooseHemisphere
} from "../engine/solarYear.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const SEASON_COLOR = {
    Spring: "#9be0b0",
    Summer: "#ffe38d",
    Autumn: "#f2a65a",
    Winter: "#8ab8ff"
};

const PAST_OPACITY = 0.38;
const MOON_R = 9;          // radius of the Moon marker on the Moon strand

const state = {
    today: new Date(),
    points: [],            // all turning points around today
    moons: [],
    hemisphere: "north",
    offset: 0,             // scrubbed day relative to today
    layout: null,          // geometry of the last render
    dragging: false
};

let els = null;
let lastFocus = null;
let renderQueued = false;

/*----------------------------------------------------------
  Small helpers
----------------------------------------------------------*/

function readStore(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

function writeStore(key, value) {
    try {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } catch { /* private mode */ }
}

const fmt = (n) => Math.round(n * 10) / 10;

function deviceTimeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; }
}

// Last latitude the sky map saw (it only stores one after a successful fix)
function cachedLatitude() {
    try {
        const lat = JSON.parse(readStore("paulCalendar.skyLocation") || "null")?.latitude;
        return typeof lat === "number" ? lat : null;
    } catch { return null; }
}

// Only asks the device if the user already granted permission
async function grantedLatitude() {
    try {
        if (!navigator.permissions?.query || !navigator.geolocation) return null;
        const status = await navigator.permissions.query({ name: "geolocation" });
        if (status.state !== "granted") return null;
        const pos = await new Promise((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: false, maximumAge: 86400000, timeout: 4000
            }));
        return pos.coords.latitude;
    } catch { return null; }
}

function decideHemisphere(latitude) {
    return chooseHemisphere({ latitude, timeZone: deviceTimeZone() });
}

// The manual Northern/Southern toggle is gone. Drop any saved choice so
// nobody stays stuck on a stale hemisphere; detection is always automatic.
function clearSavedHemisphere() {
    writeStore(HEMISPHERE_KEY, null);
}

// Paulmanac facts per calendar day (scrubbing revisits the same ~370 days)
const factsCache = new Map();

function factsFor(date) {
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    let f = factsCache.get(key);
    if (!f) {
        f = buildDateFacts(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12));
        factsCache.set(key, f);
    }
    return f;
}

function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/*----------------------------------------------------------
  DOM (built once)
----------------------------------------------------------*/

function buildOverlay() {
    const root = document.createElement("div");
    root.className = "helixOverlay";
    root.id = "helixOverlay";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "helixTitle");
    root.innerHTML = `
        <div class="helixSheet">
            <div class="helixHeader">
                <h2 id="helixTitle">Solar Year Helix</h2>
                <button type="button" class="helixClose" aria-label="Close">✕</button>
            </div>
            <div class="helixStage">
                <svg class="helixSvg" tabindex="0" role="slider"
                     aria-label="Scrub through the solar year"
                     aria-valuemin="${-WINDOW_DAYS}" aria-valuemax="${WINDOW_DAYS}" aria-valuenow="0"></svg>
            </div>
            <div class="helixReadout" aria-live="polite">
                <div class="helixReadoutMain">
                    <div class="helixDateRow">
                        <div class="helixDate"></div>
                        <div class="helixWhen"></div>
                    </div>
                    <div class="helixPal"></div>
                    <div class="helixDayMoon"></div>
                </div>
                <div class="helixReadoutSide">
                    <div class="helixSeason"></div>
                    <div class="helixNext"></div>
                    <div class="helixMoon"></div>
                </div>
            </div>
            <div class="helixFooter">
                <button type="button" class="helixToday">↺ Back to today</button>
                <div class="helixHint">Drag or tap the path to scrub · gold strand is the Sun, silver strand is the Moon · ● full ○ new moon</div>
            </div>
        </div>`;
    document.body.appendChild(root);

    const q = (sel) => root.querySelector(sel);
    els = {
        root,
        svg: q(".helixSvg"),
        stage: q(".helixStage"),
        close: q(".helixClose"),
        today: q(".helixToday"),
        date: q(".helixDate"),
        when: q(".helixWhen"),
        pal: q(".helixPal"),
        dayMoon: q(".helixDayMoon"),
        season: q(".helixSeason"),
        next: q(".helixNext"),
        moon: q(".helixMoon")
    };

    // Close: button, backdrop, Esc
    els.close.addEventListener("click", closeHelix);
    root.addEventListener("pointerdown", (e) => {
        if (e.target === root) closeHelix();
    });
    document.addEventListener("keydown", (e) => {
        if (!root.hidden && e.key === "Escape") {
            e.preventDefault();
            closeHelix();
        }
    });

    els.today.addEventListener("click", () => setOffset(0));

    wireScrubbing();

    // Only a real viewport change (rotation, window resize, URL bar
    // show/hide) may resize the drawing. Content inside the sheet never
    // does: a ResizeObserver here used to redraw the helix when the
    // readout's text wrapped, which moved the path under a held finger.
    const onViewportChange = () => {
        if (els.root.hidden) return;
        lockStageSize(true);
        queueRender();
    };
    window.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("resize", onViewportChange);
}

/*----------------------------------------------------------
  Stable stage size

  The drawing area is locked to the pixels it gets when the
  sheet opens, and is only re-measured on a real viewport
  change, so scrubbing can't make it grow or shrink.
----------------------------------------------------------*/

function lockStageSize(force = false) {
    const stage = els.stage;
    const sheet = stage.parentElement;
    const viewport = `${window.innerWidth}x${window.innerHeight}|${window.visualViewport ? Math.round(window.visualViewport.height) : ""}`;

    if (!force && state.lockedViewport === viewport && stage.style.height) return;

    // measure the natural (flex) size
    stage.style.flex = "";
    stage.style.width = "";
    stage.style.height = "";
    const w = Math.round(stage.clientWidth);
    let h = Math.round(stage.clientHeight);

    // cap at the viewport so the sheet never has to scroll
    // (use scrollHeight: overflow is clipped, not scrolled)
    const maxStage = Math.floor(
        window.innerHeight - (sheet.scrollHeight - stage.offsetHeight) - 1
    );
    if (maxStage > 80 && h > maxStage) h = maxStage;

    stage.style.flex = "0 0 auto";
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    state.lockedViewport = viewport;
}

/*----------------------------------------------------------
  Open / close
----------------------------------------------------------*/

export function openHelix() {
    if (!els) buildOverlay();

    state.today = new Date();
    state.points = turningPoints(state.today);
    state.moons = moonDots(state.today);
    state.offset = 0;
    clearSavedHemisphere();

    const first = decideHemisphere(cachedLatitude());
    state.hemisphere = first.hemisphere;

    lastFocus = document.activeElement;
    els.root.hidden = false;
    sheetOpened("helix", closeHelix);
    render();            // fill the readout first...
    lockStageSize(true); // ...so the locked size accounts for it
    document.documentElement.classList.add("helixOpen");
    const app = document.getElementById("app");
    if (app) app.inert = true;

    render();
    els.svg.focus({ preventScroll: true });

    // Refine from live location, only if permission is already granted
    resolveHemisphere();
}

export function closeHelix() {
    if (!els || els.root.hidden) return;
    els.root.hidden = true;
    sheetClosed("helix");
    document.documentElement.classList.remove("helixOpen");
    const app = document.getElementById("app");
    if (app) app.inert = false;
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus({ preventScroll: true });
}

async function resolveHemisphere() {
    const quick = decideHemisphere(cachedLatitude());
    state.hemisphere = quick.hemisphere;
    render();

    const lat = await grantedLatitude();
    if (lat == null || els.root.hidden) return;
    const live = decideHemisphere(lat);
    if (live.hemisphere !== state.hemisphere) {
        state.hemisphere = live.hemisphere;
        render();
    }
}

/*----------------------------------------------------------
  Rendering
----------------------------------------------------------*/

function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
        renderQueued = false;
        if (!els.root.hidden) render();
    });
}

function computeLayout() {
    const w = Math.max(120, els.stage.clientWidth || 320);
    const h = Math.max(120, els.stage.clientHeight || 320);
    const vertical = w < h * 1.05;

    // Space reserved on each side of the helix for labelled turning points
    const lane = vertical ? 108 : 69;
    const crossSize = vertical ? w : h;
    const alongSize = vertical ? h : w;
    const axisPad = vertical ? 34 : 40;

    const R = Math.max(22, Math.min(vertical ? 150 : 150, crossSize / 2 - lane - (vertical ? 6 : 24)));
    return {
        w, h, vertical, lane, R,
        c: crossSize / 2,
        a0: axisPad,
        a1: alongSize - axisPad,
        warmSign: vertical ? 1 : -1       // warm edge: right on phones, top on wide screens
    };
}

// Screen point for a position along the axis and a warmth value in [-1, 1]
function pointAt(L, pos, warmth) {
    const along = L.a0 + pathFraction(pos) * (L.a1 - L.a0);
    const cross = L.c + L.warmSign * L.R * warmth;
    return L.vertical ? { x: cross, y: along } : { x: along, y: cross };
}

function mainWarmth(pos) {
    return Math.cos(warmthPhase(pos, state.points, state.hemisphere));
}

function seasonAtPos(pos) {
    const { previous } = surroundingTurningPoints(pos, state.points);
    return seasonOfKind(previous.kind, state.hemisphere);
}

function render() {
    if (!els) return;
    const L = computeLayout();
    state.layout = L;
    const hemi = state.hemisphere;

    const svg = els.svg;
    svg.setAttribute("viewBox", `0 0 ${L.w} ${L.h}`);
    svg.setAttribute("width", L.w);
    svg.setAttribute("height", L.h);

    const parts = [];
    parts.push(`
        <defs>
            <filter id="helixGlowBlur" x="-200%" y="-200%" width="500%" height="500%">
                <feGaussianBlur stdDeviation="5"/>
            </filter>
        </defs>`);

    /* Season bands (very faint tint behind everything) */
    const pts = state.points;
    for (let i = 0; i < pts.length - 1; i++) {
        const a = Math.max(pts[i].pos, -WINDOW_DAYS);
        const b = Math.min(pts[i + 1].pos, WINDOW_DAYS);
        if (b <= a) continue;
        const season = seasonOfKind(pts[i].kind, hemi);
        const pa = pointAt(L, a, 0);
        const pb = pointAt(L, b, 0);
        // the first and last bands run out to the edge of the canvas
        const from = (L.vertical ? pa.y : pa.x) - (a <= -WINDOW_DAYS ? L.a0 : 0);
        const to = (L.vertical ? pb.y : pb.x) + (b >= WINDOW_DAYS ? L.a0 : 0);
        const rect = L.vertical
            ? `x="0" y="${fmt(from)}" width="${L.w}" height="${fmt(to - from)}"`
            : `x="${fmt(from)}" y="0" width="${fmt(to - from)}" height="${L.h}"`;
        parts.push(`<rect ${rect} fill="${SEASON_COLOR[season]}" opacity="${a < 0 && b <= 0 ? 0.035 : 0.065}"/>`);
    }

    /* Month ticks along the outer edge */
    const first = new Date(state.today.getFullYear(), state.today.getMonth() - 7, 1, 12);
    for (let m = 0; m < 16; m++) {
        const d = new Date(first.getFullYear(), first.getMonth() + m, 1, 12);
        const pos = Math.round(dayPosition(d, state.today));
        if (pos < -WINDOW_DAYS || pos > WINDOW_DAYS) continue;
        const p = pointAt(L, pos, 0);
        const mon = d.toLocaleDateString(undefined, { month: "short" });
        const yr = d.getMonth() === 0 ? `’${String(d.getFullYear()).slice(2)}` : "";
        const name = yr && !L.vertical ? `${mon} ${yr}` : mon;
        if (L.vertical) {
            parts.push(`<line x1="0" x2="4" y1="${fmt(p.y)}" y2="${fmt(p.y)}" class="helixTick"/>
                <text x="6" y="${fmt(p.y)}" class="helixMonth" dominant-baseline="central">${name}</text>` +
                (yr ? `<text x="6" y="${fmt(p.y + 10)}" class="helixMonth" dominant-baseline="central">${yr}</text>` : ""));
        } else {
            parts.push(`<line y1="${L.h}" y2="${L.h - 5}" x1="${fmt(p.x)}" x2="${fmt(p.x)}" class="helixTick"/>
                <text x="${fmt(p.x)}" y="${L.h - 9}" class="helixMonth" text-anchor="middle">${name}</text>`);
        }
    }

    /* Strands. Sampled daily, then grouped into runs of equal style. */
    const samples = [];
    for (let d = -WINDOW_DAYS; d <= WINDOW_DAYS; d++) {
        const w = mainWarmth(d);
        const phase = warmthPhase(d, pts, hemi);
        samples.push({
            d,
            a: pointAt(L, d, w),
            b: pointAt(L, d, -w),
            frontA: Math.sin(phase) >= 0,
            season: seasonAtPos(d)
        });
    }

    // Rungs (every 6 days): the faint "ladder" between the strands
    const rungs = [];
    for (let i = 0; i < samples.length; i += 6) {
        const s = samples[i];
        rungs.push(`<line x1="${fmt(s.a.x)}" y1="${fmt(s.a.y)}" x2="${fmt(s.b.x)}" y2="${fmt(s.b.y)}"
            stroke="#8ab8ff" stroke-opacity="${s.d < 0 ? 0.05 : 0.1}" stroke-width="1"/>`);
    }
    parts.push(rungs.join(""));

    const runs = [];
    const pushRuns = (strand) => {
        let cur = null;
        samples.forEach((s, i) => {
            const front = strand === "a" ? s.frontA : !s.frontA;
            const past = s.d < 0;
            const key = `${strand}|${front}|${past}|${strand === "a" ? s.season : ""}`;
            if (!cur || cur.key !== key) {
                cur = { key, strand, front, past, season: s.season, pts: [] };
                if (i > 0) cur.pts.push(samples[i - 1][strand]);
                runs.push(cur);
            }
            cur.pts.push(s[strand]);
        });
    };
    pushRuns("b");
    pushRuns("a");

    // Back segments first, front on top
    const style = (r) => {
        const f = r.past ? PAST_OPACITY : 1;
        if (r.strand === "b") {
            // the Moon's strand: soft silver-blue
            return { stroke: "#c3d3f2", width: r.front ? 2.2 : 1.4, opacity: (r.front ? 0.62 : 0.34) * (r.past ? 0.5 : 1) };
        }
        return { stroke: SEASON_COLOR[r.season], width: r.front ? 3.6 : 2.2, opacity: (r.front ? 1 : 0.55) * f };
    };
    for (const front of [false, true]) {
        for (const r of runs.filter(x => x.front === front)) {
            const s = style(r);
            const d = r.pts.map((p, i) => `${i ? "L" : "M"}${fmt(p.x)} ${fmt(p.y)}`).join("");
            parts.push(`<path d="${d}" fill="none" stroke="${s.stroke}" stroke-width="${s.width}"
                stroke-opacity="${s.opacity}" stroke-linecap="round" stroke-linejoin="round"/>`);
        }
    }

    /* New / full moons: tiny beads on the Moon's strand */
    const moonBeads = state.moons.map(m => {
        const p = pointAt(L, m.pos, -mainWarmth(m.pos));
        const o = m.pos < 0 ? 0.55 : 0.95;
        return m.type === "full"
            ? `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="2.6" fill="#eef3ff" opacity="${o}"><title>Full Moon</title></circle>`
            : `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="2.4" fill="#0b1220" stroke="#b8c7df" stroke-width="1" opacity="${o}"><title>New Moon</title></circle>`;
    });
    parts.push(moonBeads.join(""));

    /* Turning points */
    const eventBoxes = [];
    const labelParts = [];
    for (const e of pts) {
        if (e.pos < -WINDOW_DAYS || e.pos > WINDOW_DAYS) continue;
        const season = seasonOfKind(e.kind, hemi);
        const color = SEASON_COLOR[season];
        const w = mainWarmth(e.pos);
        const dot = pointAt(L, e.pos, w);

        // Solstices label on their own edge. Equinoxes go to the
        // edge the year is heading toward.
        const warmLane = Math.abs(w) > 0.5 ? w > 0 : (season === "Spring" || season === "Summer");
        const laneSign = warmLane ? 1 : -1;
        const emoji = pointAt(L, e.pos, laneSign * (L.R + (L.vertical ? 20 : 22)) / L.R);
        const name = turningPointName(e.kind, hemi);
        const dateText = e.date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
        const [n1, n2] = name.split(" ");

        let textSvg;
        let box;
        if (L.vertical) {
            const dir = laneSign * L.warmSign;                  // +1 = text to the right
            const tx = emoji.x + dir * 24;
            const anchor = dir > 0 ? "start" : "end";
            textSvg = `<text x="${fmt(tx)}" y="${fmt(emoji.y - 13)}" text-anchor="${anchor}" class="helixEvName">${n1}</text>
                <text x="${fmt(tx)}" y="${fmt(emoji.y)}" text-anchor="${anchor}" class="helixEvName">${n2}</text>
                <text x="${fmt(tx)}" y="${fmt(emoji.y + 13)}" text-anchor="${anchor}" class="helixEvDate">${dateText}</text>`;
            box = dir > 0
                ? { x0: emoji.x - 16, x1: tx + 52, y0: emoji.y - 22, y1: emoji.y + 20 }
                : { x0: tx - 52, x1: emoji.x + 16, y0: emoji.y - 22, y1: emoji.y + 20 };
        } else {
            const dir = laneSign * L.warmSign;                  // +1 = text below
            const tx = Math.min(L.w - 50, Math.max(50, emoji.x));
            const y1 = emoji.y + dir * 27;
            const y2 = emoji.y + dir * 40;
            textSvg = `<text x="${fmt(tx)}" y="${fmt(y1)}" text-anchor="middle" dominant-baseline="central" class="helixEvName">${name}</text>
                <text x="${fmt(tx)}" y="${fmt(y2)}" text-anchor="middle" dominant-baseline="central" class="helixEvDate">${dateText}</text>`;
            box = {
                x0: Math.min(emoji.x - 16, tx - 52), x1: Math.max(emoji.x + 16, tx + 52),
                y0: Math.min(emoji.y - 16, y2 - 8), y1: Math.max(emoji.y + 16, y2 + 8)
            };
        }
        eventBoxes.push(box);

        labelParts.push(`
            <g class="helixEvent${e.pos < 0 ? " isPast" : ""}">
                <line x1="${fmt(dot.x)}" y1="${fmt(dot.y)}" x2="${fmt(emoji.x)}" y2="${fmt(emoji.y)}" class="helixLeader" stroke="${color}"/>
                <circle cx="${fmt(dot.x)}" cy="${fmt(dot.y)}" r="4.2" fill="#0b1220" stroke="${color}" stroke-width="2"/>
                <circle cx="${fmt(emoji.x)}" cy="${fmt(emoji.y)}" r="15" fill="#0e1830" fill-opacity=".92" stroke="${color}" stroke-opacity=".55"/>
                <text x="${fmt(emoji.x)}" y="${fmt(emoji.y + 1)}" text-anchor="middle" dominant-baseline="central" class="helixEmoji">${turningPointEmoji(e.kind, hemi)}</text>
                ${textSvg}
            </g>`);
    }
    parts.push(labelParts.join(""));

    /* Scrub guide + handle (moved without a full re-render) */
    parts.push(`
        <defs>
            <filter id="helixMoonGlow" x="-150%" y="-150%" width="400%" height="400%">
                <feGaussianBlur stdDeviation="3.5"/>
            </filter>
            <clipPath id="helixMoonClip"><circle r="${MOON_R}"/></clipPath>
        </defs>
        <g class="helixMoonMarker" id="helixMoonMarker" aria-hidden="true">
            <circle r="${MOON_R + 5}" class="helixMoonHalo" filter="url(#helixMoonGlow)"/>
            <circle r="${MOON_R}" class="helixMoonDark"/>
            <path id="helixMoonLit" class="helixMoonLit" clip-path="url(#helixMoonClip)"/>
            <circle r="${MOON_R}" class="helixMoonRim"/>
        </g>
        <g class="helixScrub" id="helixScrub" opacity="0">
            <line class="helixGuide" id="helixGuide"/>
            <circle r="8" class="helixHandleRing" id="helixHandleRing"/>
            <circle r="5" class="helixHandle" id="helixHandle"/>
        </g>`);

    /* You are here */
    const me = pointAt(L, 0, mainWarmth(0));
    const pillW = 94, pillH = 24;
    const center = L.c;
    const meCross = L.vertical ? me.x : me.y;
    const outward = Math.sign(meCross - center) || L.warmSign;
    const candidates = [];
    const sides = [outward, -outward];
    for (const side of sides) {
        if (L.vertical) {
            const dx = side * (14 + pillW / 2);
            for (const dy of [0, -pillH - 8, pillH + 8]) candidates.push({ dx, dy });
        } else {
            const dy = side * (20 + pillH / 2);
            for (const dx of [0, -(pillW / 2 - 8), pillW / 2 - 8]) candidates.push({ dx, dy });
        }
    }
    const fits = (c) => {
        const b = { x0: me.x + c.dx - pillW / 2, x1: me.x + c.dx + pillW / 2, y0: me.y + c.dy - pillH / 2, y1: me.y + c.dy + pillH / 2 };
        if (b.x0 < 4 || b.x1 > L.w - 4 || b.y0 < 4 || b.y1 > L.h - 4) return false;
        return !eventBoxes.some(e => b.x0 < e.x1 && b.x1 > e.x0 && b.y0 < e.y1 && b.y1 > e.y0);
    };
    const pick = candidates.find(fits) || candidates[0];
    L.pillSide = L.vertical ? Math.sign(pick.dx) || 1 : Math.sign(pick.dy) || -1;
    const px = Math.min(L.w - 4 - pillW / 2, Math.max(4 + pillW / 2, me.x + pick.dx));
    const py = Math.min(L.h - 4 - pillH / 2, Math.max(4 + pillH / 2, me.y + pick.dy));
    parts.push(`
        <g class="helixYou" id="helixYou">
            <circle cx="${fmt(me.x)}" cy="${fmt(me.y)}" r="16" class="helixGlow" filter="url(#helixGlowBlur)"/>
            <circle cx="${fmt(me.x)}" cy="${fmt(me.y)}" r="11" class="helixPulse"/>
            <circle cx="${fmt(me.x)}" cy="${fmt(me.y)}" r="6.5" class="helixDot"/>
            <rect x="${fmt(px - pillW / 2)}" y="${fmt(py - pillH / 2)}" width="${pillW}" height="${pillH}" rx="12" class="helixPill"/>
            <text x="${fmt(px)}" y="${fmt(py + 0.5)}" text-anchor="middle" dominant-baseline="central" class="helixPillText">You are here</text>
            <text id="helixSunTag" class="helixSunTag" text-anchor="middle"></text>
        </g>`);

    svg.innerHTML = parts.join("");

    els.scrub = svg.querySelector("#helixScrub");
    els.guide = svg.querySelector("#helixGuide");
    els.handle = svg.querySelector("#helixHandle");
    els.handleRing = svg.querySelector("#helixHandleRing");

    updateScrub();
}

/*----------------------------------------------------------
  Scrubbing
----------------------------------------------------------*/

function setOffset(d) {
    state.offset = Math.max(-WINDOW_DAYS, Math.min(WINDOW_DAYS, Math.round(d)));
    updateScrub();
}

function updateScrub() {
    const L = state.layout;
    if (!L || !els.handle) return;
    const d = state.offset;
    const date = dateFromOffset(state.today, d);

    // Handle
    if (d === 0) {
        els.scrub.setAttribute("opacity", "0");   // always rendered: only opacity changes
    } else {
        const p = pointAt(L, d, mainWarmth(d));
        const season = seasonAtPos(d);
        els.scrub.setAttribute("opacity", "1");
        els.handle.setAttribute("cx", fmt(p.x));
        els.handle.setAttribute("cy", fmt(p.y));
        els.handle.setAttribute("fill", SEASON_COLOR[season]);
        els.handleRing.setAttribute("cx", fmt(p.x));
        els.handleRing.setAttribute("cy", fmt(p.y));
        const g = L.vertical
            ? { x1: 0, x2: L.w, y1: p.y, y2: p.y }
            : { x1: p.x, x2: p.x, y1: 0, y2: L.h };
        els.guide.setAttribute("x1", fmt(g.x1));
        els.guide.setAttribute("x2", fmt(g.x2));
        els.guide.setAttribute("y1", fmt(g.y1));
        els.guide.setAttribute("y2", fmt(g.y2));
    }

    // Sun tag: names the Sun marker at the selected date (the scrub
    // handle, or the glowing today dot). "You are here" stays on today.
    const sunTag = els.svg.querySelector("#helixSunTag");
    if (sunTag) {
        const sun = pointAt(L, d, mainWarmth(d));
        // put the word on the side of the Sun dot opposite the "You are here"
        // pill (at today) and away from the helix centre line
        const side = d === 0 ? -(L.pillSide || 1) : (Math.sign((L.vertical ? sun.x : sun.y) - L.c) || 1);
        if (L.vertical) {
            sunTag.setAttribute("x", fmt(sun.x + side * 15));
            sunTag.setAttribute("y", fmt(sun.y));
            sunTag.setAttribute("text-anchor", side > 0 ? "start" : "end");
            sunTag.setAttribute("dominant-baseline", "central");
        } else {
            sunTag.setAttribute("x", fmt(sun.x));
            sunTag.setAttribute("y", fmt(sun.y + side * 24));
            sunTag.setAttribute("text-anchor", "middle");
            sunTag.setAttribute("dominant-baseline", "central");
        }
        sunTag.textContent = "Sun";
    }

    // Moon marker on the Moon strand, at the same date
    const moonMarker = els.svg.querySelector("#helixMoonMarker");
    if (moonMarker) {
        const mp = pointAt(L, d, -mainWarmth(d));
        moonMarker.setAttribute("transform", `translate(${fmt(mp.x)} ${fmt(mp.y)})`);
        const shape = moonPhaseShape(date, state.hemisphere);
        els.svg.querySelector("#helixMoonLit").setAttribute("d", moonLitPath(MOON_R, shape.lit, shape.litSide));
    }

    // Readout
    const hemi = state.hemisphere;
    const { previous, next } = surroundingTurningPoints(d, state.points);
    const season = seasonOfKind(previous.kind, hemi);
    const nextDay = Math.floor(next.pos + 0.5);
    const daysToNext = nextDay - d;

    els.date.textContent = compactDate(date);
    const lines = helixReadoutLines(factsFor(date));
    els.pal.textContent = lines.pal;
    els.dayMoon.textContent = lines.dayMoon;
    els.when.textContent =
        d === 0 ? "Today"
        : d > 0 ? `In ${plural(d, "day")}`
        : `${plural(-d, "day")} ago`;
    els.season.innerHTML = `<span class="helixSeasonName" style="color:${SEASON_COLOR[season]}">${SEASON_EMOJI[season]} ${season}</span>
        <span class="helixMuted">${hemi === "south" ? "Southern" : "Northern"} Hemisphere</span>`;
    els.next.innerHTML = `Next: ${turningPointEmoji(next.kind, hemi)} ${turningPointName(next.kind, hemi)} ·
        ${daysToNext <= 0 ? "today" : `in ${plural(daysToNext, "day")}`}
        <span class="helixMuted">(<span class="helixNextDate">${next.date.toLocaleDateString(undefined, {
            month: "short", day: "numeric"
        })}</span><span class="helixNextTime">, ${next.date.toLocaleTimeString(undefined, {
            hour: "numeric", minute: "2-digit"
        })}</span>)</span>`;
    const moon = moonInfo(date);
    els.moon.textContent = `${moon.emoji} ${moon.name} · ${Math.round(moon.lit * 100)}% lit`;

    els.svg.setAttribute("aria-valuenow", String(d));
    els.svg.setAttribute("aria-valuetext",
        [els.date.textContent, els.when.textContent, lines.pal, lines.dayMoon].filter(Boolean).join(", "));
    els.today.classList.toggle("isInactive", d === 0);
    els.today.setAttribute("aria-disabled", String(d === 0));
}

function axisCoord(e) {
    const rect = state.pointerRect || els.svg.getBoundingClientRect();
    return state.layout.vertical ? e.clientY - rect.top : e.clientX - rect.left;
}

function scrubTo(e) {
    const L = state.layout;
    if (!L) return;
    setOffset(offsetFromAxis(axisCoord(e), L.a0, L.a1));
}

function wireScrubbing() {
    const svg = els.svg;

    svg.addEventListener("pointerdown", (e) => {
        if (e.button != null && e.button > 0) return;
        state.dragging = true;
        state.pointerRect = svg.getBoundingClientRect();   // fixed for the whole drag
        try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        svg.classList.add("isScrubbing");
        scrubTo(e);
    });
    svg.addEventListener("pointermove", (e) => {
        if (state.dragging) scrubTo(e);
    });
    const stop = (e) => {
        if (!state.dragging) return;
        state.dragging = false;
        state.pointerRect = null;
        svg.classList.remove("isScrubbing");
        try { svg.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    svg.addEventListener("pointerup", stop);
    svg.addEventListener("pointercancel", stop);
    svg.addEventListener("lostpointercapture", () => {
        state.dragging = false;
        state.pointerRect = null;
        svg.classList.remove("isScrubbing");
    });

    svg.addEventListener("keydown", (e) => {
        const step = {
            ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1,
            PageUp: 30, PageDown: -30
        }[e.key];
        if (step != null) {
            e.preventDefault();
            setOffset(state.offset + (e.shiftKey ? step * 7 : step));
        } else if (e.key === "Home") {
            e.preventDefault();
            setOffset(-WINDOW_DAYS);
        } else if (e.key === "End") {
            e.preventDefault();
            setOffset(WINDOW_DAYS);
        } else if (e.key === "t" || e.key === "T") {
            setOffset(0);
        }
    });
}
