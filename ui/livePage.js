/**
 * Paulmanac -- the dynamic "Page One".
 *
 * ONE renderer, two homes:
 *   - the first page of the Book (renderLivePage into the book's page)
 *   - the stand-alone sheet opened from the top tile (openLivePageModal)
 *
 * Both call renderLivePage(), so the words are identical by construction.
 * `getPlace()` supplies the observer: { latitude, longitude, label, isDefault }.
 * The calendar half is computed once per local day; only the sky
 * countdown is refreshed while the page is open.
 */

import {
    buildLiveFacts,
    buildLiveParagraphs,
    refreshSky,
    placeNote
} from "../engine/livePage.js";

import { sheetOpened, sheetClosed } from "./sheetHistory.js";

const TICK_MS = 15000;

function dayKey(d) {
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/**
 * Fill `container` with the live page. Returns { update, destroy }.
 * The countdown re-checks every 15 s while the page is on screen,
 * and straight away when the app comes back to the foreground.
 */
export function renderLivePage(container, getPlace = () => null) {

    container.innerHTML = `
        <article class="livePage">
            <div class="liveArt" aria-hidden="true">🌍 ☀️ 🌕</div>
            <h1 class="liveTitle">Paulmanac</h1>
            <p class="liveTagline">An Astronomical Calendar in Harmony with the Sun, Moon &amp; Earth</p>
            <div class="liveOrnament" aria-hidden="true"><span></span><i>✦</i><span></span></div>
            <div class="liveProse" aria-live="off"></div>
            <p class="livePlace"></p>
            <p class="liveFoot">Inspired by the Journey of Persephone</p>
        </article>
    `;

    const prose = container.querySelector(".liveProse");
    const placeEl = container.querySelector(".livePlace");

    let facts = null;
    let factsDay = "";
    let factsPlaceKey = "";
    let lastHtml = "";
    let timer = null;
    let alive = true;

    function placeKey(p) {
        return p ? `${p.latitude}|${p.longitude}|${p.label ?? ""}|${p.isDefault ? 1 : 0}` : "none";
    }

    function update() {
        if (!alive) return;

        const now = new Date();
        const place = getPlace();
        const key = placeKey(place);

        if (!facts || factsDay !== dayKey(now) || factsPlaceKey !== key) {
            facts = buildLiveFacts(now, place);
            factsDay = dayKey(now);
            factsPlaceKey = key;
        }
        else {
            facts = refreshSky(facts, now);
        }

        const html = buildLiveParagraphs(facts)
            .map(p => `<p>${p}</p>`)
            .join("");

        if (html !== lastHtml) {
            prose.innerHTML = html;
            lastHtml = html;
        }

        const note = placeNote(facts);
        if (placeEl.textContent !== note) placeEl.textContent = note;
    }

    function onVisible() {
        if (!document.hidden) update();
    }

    update();
    timer = setInterval(() => { if (!document.hidden) update(); }, TICK_MS);
    document.addEventListener("visibilitychange", onVisible);

    return {
        update,
        destroy() {
            alive = false;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        }
    };
}

/*==================================================
STAND-ALONE SHEET (opened from the top tile)
==================================================*/

let modal = null;
let controller = null;
let opener = null;
let getPlaceRef = () => null;

function build() {
    const root = document.createElement("div");
    root.className = "liveModal";
    root.hidden = true;
    root.innerHTML = `
        <div class="liveModalBackdrop" data-live-close></div>
        <div class="liveModalPanel"
             role="dialog"
             aria-modal="true"
             aria-label="Today in the Paulmanac">
            <button type="button"
                    class="liveModalClose"
                    aria-label="Close"
                    data-live-close>&times;</button>
            <div class="liveModalBody"></div>
        </div>
    `;

    root.addEventListener("click", e => {
        if (e.target.closest("[data-live-close]")) closeLivePageModal();
    });

    // Keep Tab inside the sheet (the close button is its only control)
    root.addEventListener("keydown", e => {
        if (e.key === "Tab") {
            e.preventDefault();
            root.querySelector(".liveModalClose").focus();
        }
    });

    document.body.appendChild(root);
    return root;
}

function onKeydown(e) {
    if (e.key === "Escape") {
        e.preventDefault();
        closeLivePageModal();
    }
}

export function openLivePageModal(getPlace, openerEl = document.activeElement) {
    if (!modal) modal = build();
    if (!modal.hidden) return;

    getPlaceRef = getPlace || getPlaceRef;
    opener = openerEl;

    controller?.destroy();
    const body = modal.querySelector(".liveModalBody");
    controller = renderLivePage(body, () => getPlaceRef());

    modal.hidden = false;
    sheetOpened("story", closeLivePageModal);
    modal.querySelector(".liveModalPanel").scrollTop = 0;
    document.documentElement.classList.add("liveOpen");
    const app = document.getElementById("app");
    if (app) app.inert = true;
    document.addEventListener("keydown", onKeydown);
    modal.querySelector(".liveModalClose").focus({ preventScroll: true });
}

export function closeLivePageModal() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    sheetClosed("story");
    controller?.destroy();
    controller = null;
    document.documentElement.classList.remove("liveOpen");
    const app = document.getElementById("app");
    if (app) app.inert = false;
    document.removeEventListener("keydown", onKeydown);
    if (opener && typeof opener.focus === "function") opener.focus({ preventScroll: true });
    opener = null;
}
