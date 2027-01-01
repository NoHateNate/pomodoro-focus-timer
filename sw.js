// Precaches the app shell so the timer opens offline after the first visit.
// Bump CACHE when the precache list or a cached shell file changes so activate drops the previous cache.
const CACHE = "pomodoro-v5";

const SHELL = [
  "./",
  "./index.html",
  "./theme.css",
  "./theme.js",
  "./styles.css",
  "./app.js",
  "./timer.js",
  "./favicon.svg",
  "./favicon-32.png",
  "./logo.svg",
  "./og.png",
  "./assets/glow-band.webp",
  "./fonts/inter-latin.woff2",
  "./fonts/OFL.txt",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  event.respondWith(fromNetworkThenCache(request));
});

async function fromNetworkThenCache(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.status === 200 && response.type === "basic") {
      try {
        await cache.put(request, response.clone());
      } catch {
        // A cache write must not turn a good response into a failed load.
      }
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = (await cache.match("./")) || (await cache.match("./index.html"));
      if (shell) return shell;
    }
    throw error;
  }
}
