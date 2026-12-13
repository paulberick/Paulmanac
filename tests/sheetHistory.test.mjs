// Run: node tests/sheetHistory.test.mjs
import { createSheetHistory } from "../ui/sheetHistory.js";

let failures = 0;
function eq(label, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}
const tick = () => new Promise(r => setTimeout(r, 5));

// A browser-like session history: back() is asynchronous and fires popstate.
function fakeBrowser(initialState = null) {
    const entries = [{ state: initialState }];   // entry 0 = the page itself
    let idx = 0;
    const listeners = [];
    const env = {
        exited: false,
        history: {
            get state() { return entries[idx].state; },
            pushState(state) { entries.splice(idx + 1); entries.push({ state }); idx++; },
            replaceState(state) { entries[idx] = { state }; },
            back() {
                setTimeout(() => {
                    if (idx === 0) { env.exited = true; return; }   // Back from the app's first entry leaves the app
                    idx--;
                    listeners.forEach(fn => fn({ state: entries[idx].state }));
                }, 1);
            }
        },
        addEventListener(type, fn) { if (type === "popstate") listeners.push(fn); }
    };
    env.index = () => idx;
    env.userBack = () => env.history.back();
    return env;
}

function sheet(sh, id) {
    const s = { id, open: false };
    s.open_ = () => { s.open = true; sh.opened(id, s.close_); };
    s.close_ = () => { if (!s.open) return; s.open = false; sh.closed(id); };
    return s;
}

{   // open -> Back closes it -> Back again exits
    const env = fakeBrowser(); const sh = createSheetHistory(env); const book = sheet(sh, "book");
    book.open_(); eq("open pushes one entry", env.index(), 1);
    env.userBack(); await tick();
    eq("Back closes the sheet", [book.open, env.index(), sh.depth, env.exited], [false, 0, 0, false]);
    env.userBack(); await tick();
    eq("second Back exits the app", env.exited, true);
}
{   // open -> X closes it -> Back exits (no phantom press)
    const env = fakeBrowser(); const sh = createSheetHistory(env); const book = sheet(sh, "book");
    book.open_(); book.close_(); await tick();
    eq("UI close pops its own entry", [env.index(), sh.depth, sh.pending], [0, 0, 0]);
    env.userBack(); await tick();
    eq("Back after UI close exits immediately", env.exited, true);
}
{   // open Book -> close -> immediately open Helix -> Back closes Helix cleanly
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    const book = sheet(sh, "book"), helix = sheet(sh, "helix");
    book.open_(); book.close_(); helix.open_();           // no wait: the pop is still in flight
    await tick();
    eq("helix open after quick book close: one entry", [env.index(), helix.open, book.open, sh.depth], [1, true, false, 1]);
    env.userBack(); await tick();
    eq("Back closes Helix", [helix.open, env.index(), sh.depth], [false, 0, 0]);
    env.userBack(); await tick();
    eq("then Back exits", env.exited, true);
}
{   // same, but waiting for the pop to land first
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    const book = sheet(sh, "book"), helix = sheet(sh, "helix");
    book.open_(); book.close_(); await tick(); helix.open_();
    eq("helix opens normally after the pop landed", env.index(), 1);
    env.userBack(); await tick();
    eq("Back closes helix", [helix.open, env.index()], [false, 0]);
}
{   // open + close before the queued push ever ran leaves no stray entry
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    const a = sheet(sh, "a"), b = sheet(sh, "b");
    a.open_(); a.close_(); b.open_(); b.close_(); await tick(); await tick();
    eq("open/close/open/close in one burst nets to zero", [env.index(), sh.depth, sh.pending, env.exited], [0, 0, 0, false]);
}
{   // many cycles never drift
    const env = fakeBrowser(); const sh = createSheetHistory(env); const s = sheet(sh, "story");
    for (let i = 0; i < 25; i++) { s.open_(); if (i % 2) { s.close_(); } else { env.userBack(); } await tick(); await tick(); }
    eq("25 open/close cycles (alternating X and Back) end at the base entry", [env.index(), sh.depth, sh.pending, s.open], [0, 0, 0, false]);
}
{   // Back with nothing open is not ours to handle
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    // simulate the browser moving between two ordinary entries: pop with empty stack
    eq("depth 0 at rest", sh.depth, 0);
}
{   // the closing side effect of Back must not call history.back() again
    const env = fakeBrowser(); let backs = 0; const real = env.history.back; env.history.back = () => { backs++; real(); };
    const sh = createSheetHistory(env); const s = sheet(sh, "jump");
    s.open_(); env.userBack(); await tick();
    eq("Back-closing triggers no extra history.back()", backs, 1);   // only the user's own
    const s2 = sheet(sh, "jump2"); s2.open_(); s2.close_(); await tick();
    eq("UI close triggers exactly one history.back()", backs, 2);
}
{   // reopen the same id without closing: no duplicate entries
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    sh.opened("x", () => {}); sh.opened("x", () => {});
    eq("same id twice keeps depth 1", sh.depth, 1);
}
{   // stacked sheets close top-first
    const env = fakeBrowser(); const sh = createSheetHistory(env);
    const a = sheet(sh, "a"), b = sheet(sh, "b");
    a.open_(); b.open_(); eq("two entries", env.index(), 2);
    env.userBack(); await tick();
    eq("Back closes the top sheet only", [a.open, b.open, env.index()], [true, false, 1]);
    env.userBack(); await tick();
    eq("Back closes the next", [a.open, b.open, env.index()], [false, false, 0]);
}
{   // reload landing on a sheet's entry: marker dropped
    const env = fakeBrowser({ paulmanacSheet: "book" }); createSheetHistory(env);
    eq("stale sheet marker cleared on load", env.history.state, null);
}

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nall sheet history tests passed");
