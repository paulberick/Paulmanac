// Paulmanac service worker
//
// Goal: the HTML shell and the hashed files it points at (/assets/*)
// must always match. A page that gets index.html without its CSS and
// JavaScript shows up as raw, unstyled HTML ("Loading..."), so:
//
//  * Navigations (index.html) are ALWAYS revalidated with the server
//    (cache: "no-cache"). GitHub Pages sends max-age=600, so a plain
//    fetch can hand back a ten-minute-old index.html whose hashed
//    files a newer deploy has already deleted.
//  * Hashed /assets/* files never change, so they are served from the
//    cache first, then the network; only good (200) responses are
//    cached. A 404 never reaches the page if we hold a copy.
//  * install pre-caches the shell + the assets it references, so a
//    cached index.html always has its own CSS/JS next to it (offline
//    included). The cache write is awaited (waitUntil) so Android can't
//    kill the worker half-way and leave a shell without its files.
//  * Everything else: network first, cache as the offline fallback.
//
// Bump CACHE whenever the caching strategy or a release needs old
// caches dropped; old caches are deleted on activate.

const CACHE = "paulmanac-v12";

const SCOPE = new URL(self.registration.scope);
const SHELL = new URL("index.html", SCOPE).href;

async function precache() {
    const cache = await caches.open(CACHE);

    const shellRes = await fetch(SHELL, { cache: "reload" });
    if (!shellRes.ok) return;

    const html = await shellRes.clone().text();
    await cache.put(SHELL, shellRes);

    // every hashed file the page loads...
    const urls = new Set();
    for (const m of html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g)) {
        urls.add(new URL(m[1], SHELL).href);
    }

    // ...and the lazy chunks the main script imports (./helixView-xxxx.js)
    for (const url of [...urls]) {
        if (!url.endsWith(".js")) continue;
        try {
            const res = await fetch(url, { cache: "reload" });
            if (!res.ok) continue;
            const text = await res.clone().text();
            await cache.put(url, res);
            for (const m of text.matchAll(/[`"']\.\/([\w.-]+\.(?:js|css))[`"']/g)) {
                urls.add(new URL(m[1], url).href);
            }
        } catch { /* best effort */ }
    }

    await Promise.all([...urls].map(async url => {
        try {
            if (await cache.match(url)) return;
            const res = await fetch(url, { cache: "reload" });
            if (res.ok) await cache.put(url, res);
        } catch { /* best effort */ }
    }));
}

self.addEventListener("install", event => {
    // Never block (or fail) the update on the pre-cache.
    event.waitUntil(precache().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(k => k !== CACHE).map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

async function put(req, res) {
    const cache = await caches.open(CACHE);
    await cache.put(req, res);
}

// index.html: always revalidate; cached copy only when the network fails.
async function handleNavigation(event) {
    const req = event.request;
    try {
        const res = await fetch(new Request(req, { cache: "no-cache" }));
        if (res.ok) {
            event.waitUntil(put(SHELL, res.clone()).catch(() => {}));
            return res;
        }
        const hit = await caches.match(SHELL);
        return hit || res;
    } catch {
        return (await caches.match(SHELL)) || (await caches.match(req)) || Response.error();
    }
}

// /assets/*: immutable, content-hashed.
async function handleAsset(event) {
    const req = event.request;
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
        const res = await fetch(req);
        if (res.ok) event.waitUntil(put(req, res.clone()).catch(() => {}));
        return res;
    } catch {
        return Response.error();
    }
}

// everything else on our origin: network first.
async function handleOther(event) {
    const req = event.request;
    try {
        const res = await fetch(req);
        if (res.ok) {
            event.waitUntil(put(req, res.clone()).catch(() => {}));
            return res;
        }
        return (await caches.match(req)) || res;
    } catch {
        return (await caches.match(req)) || Response.error();
    }
}

self.addEventListener("fetch", event => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);
    // Only handle our own files (not geocoding / fonts / other APIs)
    if (url.origin !== self.location.origin) return;

    if (req.mode === "navigate") {
        event.respondWith(handleNavigation(event));
    }
    else if (/\/assets\/[^/]+$/.test(url.pathname)) {
        event.respondWith(handleAsset(event));
    }
    else {
        event.respondWith(handleOther(event));
    }
});
