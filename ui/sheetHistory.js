/**
 * Paulmanac -- Back button support for every sheet.
 *
 * On Android (and in the TWA) the system Back button walks browser
 * history; with no history entry for an open sheet it leaves the app.
 * Every sheet (Book, Path Visualizer, top-tile story, Jump to Date)
 * calls:
 *
 *   sheetOpened(id, close)   right after it opens
 *   sheetClosed(id)          at the end of its close function
 *
 * Opening pushes one history entry. Back (popstate) closes the top sheet
 * directly. Closing from the UI (X, backdrop, Esc, "Return to Calendar")
 * closes the sheet and pops its entry, so the next Back leaves the app as
 * usual -- no phantom press. History moves are asynchronous, so any
 * push that arrives while a pop is still in flight is queued behind it.
 *
 * `createSheetHistory(env)` takes the window-ish environment so the logic
 * can be tested without a browser.
 */

export function createSheetHistory(env) {

    const stack = [];        // [{ id, close }]  open sheets, last = top
    let pendingPops = 0;     // history.back() calls we made that have not landed yet
    const queue = [];        // pushes waiting for pending pops

    function flush() {
        while (pendingPops === 0 && queue.length) queue.shift()();
    }

    function push(entry) {
        env.history.pushState({ paulmanacSheet: entry.id }, "");
        entry.pushed = true;
    }

    function opened(id, close) {

        // reopened without being closed first: replace, don't duplicate
        const dup = stack.findIndex(e => e.id === id);
        if (dup !== -1) stack.splice(dup, 1);

        const entry = { id, close, pushed: false };
        stack.push(entry);

        if (pendingPops > 0) queue.push(() => { if (stack.includes(entry)) push(entry); });
        else push(entry);
    }

    function closed(id) {

        const i = stack.findIndex(e => e.id === id);
        if (i === -1) return;                 // already gone (closed by Back)

        const [entry] = stack.splice(i, 1);

        if (entry.pushed) {
            pendingPops++;
            env.history.back();
        }
        // not pushed yet (still queued): nothing to pop; the queue skips it
    }

    function onPopState() {

        if (pendingPops > 0) {                // our own history.back() landed
            pendingPops--;
            flush();
            return;
        }

        const top = stack.pop();              // the user pressed Back
        if (top) top.close();                 // its closed(id) call finds nothing left to pop
    }

    env.addEventListener("popstate", onPopState);

    // A reload on a sheet's history entry would leave a phantom: drop the marker.
    try {
        if (env.history.state && env.history.state.paulmanacSheet) {
            env.history.replaceState(null, "");
        }
    } catch { /* ignore */ }

    return {
        opened,
        closed,
        get depth() { return stack.length; },
        get pending() { return pendingPops; }
    };
}

const shared = typeof window !== "undefined" ? createSheetHistory(window) : null;

export const sheetOpened = (id, close) => shared?.opened(id, close);
export const sheetClosed = id => shared?.closed(id);
