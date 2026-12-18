/* Sáº¯c Lab service worker â€” offline support.
   Bump VERSION whenever shipped files change so clients pick up the new build. */
const VERSION = 'saclab-v23';

const CORE = [
  './',
  './index.html',
  './css/app.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/engine.js',
  './js/looks.js',
  './js/overlay.js',
  './js/crop.js',
  './js/raw.js',
  './js/raw-worker.js',
  './js/exif.js',
  './js/retouch.js',
  './js/light.js',
  './js/reshape.js',
  './js/face.js',
  './js/collage.js',
  './js/collage-ui.js',
  './js/decor.js',
  './js/segment.js',
  './js/makeup.js',
  './js/library.js',
  './js/fuji-lut.js',
  './js/exif-write.js',
  './js/templates.js',
  './js/templates-ui.js',
  './css/templates.css',
  './vendor/libraw/libraw.js',
  './vendor/libraw/libraw.wasm',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Tolerant precache: each file on its own, a missing one must not fail the install.
    await Promise.all(CORE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (_) { /* ignore */ }
    }));
    await self.skipWaiting();
  })());
});

// Mô hình AI (~19 MB): tải một lần khi dùng, giữ qua các bản cập nhật
const AI_CACHE = 'saclab-ai-mediapipe-1.4.0';

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION && k !== AI_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function cacheable(res) {
  // Only full, successful, same-origin responses (no 206 partials, no opaque).
  return res && res.status === 200 && res.type === 'basic';
}

async function refresh(cache, request, key) {
  const res = await fetch(request);
  if (cacheable(res)) {
    try { await cache.put(key || request, res.clone()); } catch (_) { /* quota etc. */ }
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.headers.has('range')) return; // let the browser handle partial requests

  if (url.pathname.includes('/vendor/mediapipe/')) {
    event.respondWith((async () => {
      const cache = await caches.open(AI_CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) await cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  const isNav = req.mode === 'navigate';

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    let cached = await cache.match(req, { ignoreSearch: isNav });
    if (!cached && isNav) {
      cached = (await cache.match('./index.html')) || (await cache.match('./'));
    }

    // Stale-while-revalidate: answer from cache, update in the background.
    const network = refresh(cache, req).catch(() => null);

    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const res = await network;
    if (res) return res;
    return new Response('Offline', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
