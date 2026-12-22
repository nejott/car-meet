// Service worker: lets NGEBUT be installed as an app, and opens the last-seen pages offline.
// Always tries the internet first, so updates show straight away; the saved copy is only
// used when there's no connection. Only this site's own files are saved (not Firebase,
// maps or fonts). Change VERSION to throw away the old saved copies.
const VERSION = "ngebut-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name !== VERSION).map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

    event.respondWith((async () => {
        try {
            const response = await fetch(request);
            if (response.ok && response.type === "basic") {
                const copy = response.clone();
                caches.open(VERSION).then(cache => cache.put(request, copy)).catch(() => {});
            }
            return response;
        } catch (error) {
            const saved = await caches.match(request, { ignoreSearch: request.mode === "navigate" });
            if (saved) return saved;
            if (request.mode === "navigate") {
                const home = await caches.match("index.html", { ignoreSearch: true });
                if (home) return home;
            }
            throw error;
        }
    })());
});
