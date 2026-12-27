// Offline support: keeps the app, the model and the pose files on the phone after the first visit.
// After changing any file of the app, raise VERSION so phones download the new files.
const VERSION = "gaitcheck-v1.3";
// all files sit next to index.html (flat layout)
const CORE = ["./", "index.html", "app.css", "app.js", "gait.js", "store.js", "charts.js", "npy.js", "pose.js", "db.js",
  "model.json", "reference_default.json", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "vision_bundle.mjs", "vision_wasm_internal.js", "vision_wasm_internal.wasm"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {                         // the page itself: newest version when online, cached copy offline
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    // also keep the pose model (downloaded from Google on first use) and anything else fetched later
    if (res.ok && (new URL(req.url).origin === location.origin || req.url.includes("mediapipe-models"))) {
      const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy));
    }
    return res;
  })));
});
