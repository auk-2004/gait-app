// Offline support: keeps the app, the model and the pose files on the phone after the first visit.
// After changing any file of the app, raise VERSION so phones download the new files.
const VERSION = "gaitcheck-v1.0";
const CORE = ["./", "index.html", "css/app.css", "js/app.js", "js/gait.js", "js/store.js", "js/charts.js", "js/npy.js", "js/pose.js",
  "models/model.json", "models/reference_default.json", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/tasks-vision/vision_bundle.mjs", "vendor/tasks-vision/wasm/vision_wasm_internal.js", "vendor/tasks-vision/wasm/vision_wasm_internal.wasm"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    // also keep the pose model (downloaded from Google on first use) and anything else fetched later
    if (res.ok && (new URL(req.url).origin === location.origin || req.url.includes("mediapipe-models"))) {
      const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy));
    }
    return res;
  })));
});
