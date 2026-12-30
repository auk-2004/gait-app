// Offline support: keeps the app, the model and the pose files on the phone after the first visit.
// When online, the app's own files are always fetched fresh (so updates arrive at once); the cached copies
// are used only when there is no internet. The large MediaPipe files are served from the cache.
// After changing any file of the app, raise VERSION.
const VERSION = "gaitcheck-v1.5";
// all files sit next to index.html (flat layout)
const CORE = ["./", "index.html", "app.css", "app.js", "gait.js", "store.js", "charts.js", "npy.js", "pose.js", "db.js",
  "model.json", "reference_default.json", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "vision_bundle.mjs", "vision_wasm_internal.js", "vision_wasm_internal.wasm"];
const BIG = /vision_wasm_internal|vision_bundle|\.task$|mediapipe-models/;

self.addEventListener("install", (e) => {
  // cache: "reload" skips the browser's HTTP cache, so the newest files are stored
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function store(req, res) {
  if (res.ok && (new URL(req.url).origin === location.origin || req.url.includes("mediapipe-models"))) {
    const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy));
  }
  return res;
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (BIG.test(req.url)) {                                   // large, rarely changing: cache first
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => store(req, res))));
    return;
  }
  // the app's own files: network first (no HTTP cache), cached copy when offline
  e.respondWith(fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => store(req, res))
    .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});
