const CACHE = "loan-tracker-v3";
// Supabase client library (pinned). Cached so the app shell can start offline; API calls are never cached.
const SUPABASE_LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

// Cache each asset on its own so one failure can never block installation.
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all([
      ...ASSETS.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})),
      c.add(new Request(SUPABASE_LIB, { mode: "cors", credentials: "omit" })).catch(() => {})
    ])).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  // Pinned Supabase library: cache-first.
  if (req.url === SUPABASE_LIB) {
    e.respondWith(
      caches.match(SUPABASE_LIB).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(SUPABASE_LIB, copy)); }
        return res;
      }))
    );
    return;
  }

  // Everything else cross-origin (Supabase API, realtime, auth) goes straight to the network.
  if (new URL(req.url).origin !== location.origin) return;

  // Pages: network-first so updates show up, cached shell when offline.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("./index.html", copy)); }
          return res;
        })
        .catch(() => caches.match("./index.html").then((hit) => hit || caches.match("./")))
    );
    return;
  }

  // Same-origin assets (manifest, icons, ...): stale-while-revalidate.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
