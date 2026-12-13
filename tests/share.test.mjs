// Run: node tests/share.test.mjs
import { shareApp, SHARE_DATA, SHARE_URL } from "../ui/share.js";

let failures = 0;
function eq(label, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}

eq("share URL", SHARE_URL, "https://paulberick.github.io/Paulmanac/");
eq("share payload", SHARE_DATA, {
    title: "Paulmanac",
    text: "Check out Paulmanac \u2014 an astronomical calendar in harmony with the Sun, Moon & Earth.",
    url: "https://paulberick.github.io/Paulmanac/"
});

{   // native share
    let got = null;
    const r = await shareApp({ navigator: { share: async d => { got = d; } }, document: null });
    eq("native share result", r, "shared");
    eq("native share payload", got, { ...SHARE_DATA });
}
{   // cancelled
    const r = await shareApp({ navigator: { share: async () => { const e = new Error("x"); e.name = "AbortError"; throw e; } }, document: null });
    eq("AbortError -> cancelled (no copy)", r, "cancelled");
}
{   // no Web Share -> clipboard
    let copied = null;
    const r = await shareApp({ navigator: { clipboard: { writeText: async t => { copied = t; } } }, document: null });
    eq("no share -> copied", [r, copied], ["copied", SHARE_URL]);
}
{   // share throws a real error -> copy
    let copied = null;
    const r = await shareApp({ navigator: { share: async () => { throw new Error("NotAllowedError"); }, clipboard: { writeText: async t => { copied = t; } } }, document: null });
    eq("share error -> falls back to copy", [r, copied], ["copied", SHARE_URL]);
}
{   // clipboard denied -> execCommand
    let cmd = null, appended = 0, removed = 0;
    const ta = { style: {}, setAttribute() {}, select() {}, remove() { removed++; } };
    const doc = { createElement: () => ta, body: { appendChild() { appended++; } }, execCommand: c => { cmd = c; return true; } };
    const r = await shareApp({ navigator: { clipboard: { writeText: async () => { throw new Error("denied"); } } }, document: doc });
    eq("clipboard denied -> legacy copy", [r, cmd, appended, removed, ta.value], ["copied", "copy", 1, 1, SHARE_URL]);
}
{   // nothing works
    const r = await shareApp({ navigator: {}, document: null });
    eq("nothing available -> failed", r, "failed");
}

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nall share tests passed");
