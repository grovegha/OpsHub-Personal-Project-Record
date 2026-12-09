const CACHE_NAME = 'opshub-laravel-v3.3.0-rc';
const SHELL_ASSETS = [
  './manifest.json?v=3.3.0-rc',
  './assets/styles.css?v=3.3.0-rc',
  './assets/app.js?v=3.3.0-rc',
  './favicon.ico',
  './assets/brand/opshub-favicon.svg',
  './assets/brand/opshub-icon-dark.svg',
  './assets/brand/opshub-icon-light.svg',
  './assets/brand/opshub-lockup-dark.svg',
  './assets/brand/opshub-lockup-light.svg',
  './assets/brand/opshub-mark-mono.svg',
  './assets/brand/opshub-apple-touch.png',
  './assets/brand/opshub-pwa-192.png',
  './assets/brand/opshub-pwa-512.png',
  './assets/brand/opshub-pwa-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.includes('/opshub-api/')) {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
