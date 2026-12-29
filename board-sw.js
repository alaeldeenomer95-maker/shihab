// Lightweight offline Service Worker scoped strictly to Shihab Whiteboard assets
const CACHE = 'shihab-board-v1';
const ASSETS = [
  './board.html',
  './css/board.css',
  './js/board/app.js',
  './js/board/renderer.js',
  './js/board/math-parser.js',
  './js/board/smart-shapes.js',
  './js/board/instruments.js',
  './js/board/exams-loader.js',
  './js/board/storage.js',
  './js/board/realtime.js',
  './js/board/recorder.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shihab-board-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isBoardAsset = ASSETS.some((a) => url.pathname.endsWith(a.replace('./', '/')));
  if (!isBoardAsset) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
