/**
 * Paulmanac -- the Share button.
 *
 * Uses the native share sheet where there is one (phones, the Android
 * TWA, Safari); otherwise copies the link and says so for a moment.
 * Cancelling the native sheet is not an error.
 */

export const SHARE_URL = "https://paulberick.github.io/Paulmanac/";

export const SHARE_DATA = Object.freeze({
    title: "Paulmanac",
    text: "Check out Paulmanac \u2014 an astronomical calendar in harmony with the Sun, Moon & Earth.",
    url: SHARE_URL
});

async function copyText(text, env) {

    const clip = env.navigator?.clipboard;

    if (clip && typeof clip.writeText === "function") {
        try {
            await clip.writeText(text);
            return true;
        } catch { /* fall through to the legacy path */ }
    }

    const doc = env.document;
    if (!doc || typeof doc.execCommand !== "function") return false;

    const ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none;";
    doc.body.appendChild(ta);
    ta.select();
    try {
        return !!doc.execCommand("copy");
    } catch {
        return false;
    } finally {
        ta.remove();
    }
}

/**
 * Returns "shared" | "cancelled" | "copied" | "failed".
 * `env` exists so tests can stand in for navigator / document.
 */
export async function shareApp(env = { navigator: globalThis.navigator, document: globalThis.document }) {

    const nav = env.navigator;

    if (nav && typeof nav.share === "function") {
        try {
            await nav.share({ ...SHARE_DATA });
            return "shared";
        } catch (err) {
            if (err && err.name === "AbortError") return "cancelled";
            // The share sheet itself failed (blocked, unsupported data): copy instead.
        }
    }

    return (await copyText(SHARE_URL, env)) ? "copied" : "failed";
}

/**
 * Wires a button to shareApp() and shows brief inline feedback.
 * `label` is the element whose text becomes "Link copied!" for ~2 s.
 */
export function wireShareButton(button, label, status) {

    const idle = label.textContent;
    let timer = null;

    function say(text, isNote) {
        label.textContent = text;
        button.classList.toggle("isDone", !!isNote);
        if (status) status.textContent = isNote ? text : "";
        clearTimeout(timer);
        if (isNote) {
            timer = setTimeout(() => {
                label.textContent = idle;
                button.classList.remove("isDone");
                if (status) status.textContent = "";
            }, 2000);
        }
    }

    button.addEventListener("click", async () => {
        const result = await shareApp();
        if (result === "copied") say("Link copied!", true);
        else if (result === "failed") say("Copy failed", true);
        // "shared" / "cancelled": the native sheet already spoke for itself
    });
}
