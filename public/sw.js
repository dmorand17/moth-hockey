// M.O.T.H Hockey service worker.
//
// Deliberately minimal: it exists so Chrome on Android offers "Install app"
// (its install prompt needs a service worker with a real fetch handler). It
// caches nothing the app shows — scores, standings and stats always come from
// the network, so nobody ever sees a stale score. The one thing it keeps is a
// small offline page, shown when a page load fails with no connection.

const CACHE = "moth-offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, "/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Page loads only. Everything else (assets, data, server actions, auth) goes
  // straight to the network untouched.
  if (request.mode !== "navigate") return;
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL);
      return cached ?? Response.error();
    }),
  );
});
