// Saves the whole app on the first visit so it works without internet.
// Online, the newest files are still fetched; the saved copy is the fallback.
const CACHE = 'dartcam-v2';
const FILES = [
  './', 'index.html', 'watch.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'css/styles.css',
  'js/app.js', 'js/board.js', 'js/camera.js', 'js/detector.js', 'js/games.js', 'js/homography.js', 'js/render.js',
  'js/share.js', 'js/stats.js', 'js/store.js', 'js/vision.js', 'js/watch.js',
  'vendor/peerjs.min.js', 'vendor/qrcode.js',
  'fonts/barlow-condensed-latin-400-normal.woff2', 'fonts/barlow-condensed-latin-700-normal.woff2',
  'fonts/barlow-condensed-latin-ext-400-normal.woff2', 'fonts/barlow-condensed-latin-ext-700-normal.woff2',
];
const PATIENCE = 3000; // Wi-Fi without internet can hang instead of failing

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('dartcam-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request, { ignoreSearch: true });
    const fresh = fetch(request).then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    });
    if (!saved) return fresh;
    const late = new Promise((resolve) => setTimeout(resolve, PATIENCE, saved));
    return Promise.race([fresh.then((r) => (r.ok ? r : saved), () => saved), late]);
  })());
});
