const CACHE_NAME = 'opshub-laravel-v3.6.1';
const SHELL_ASSETS = [
  './',
  './manifest.json?v=3.6.1',
  './assets/styles.css?v=3.6.1',
  './assets/app.js?v=3.6.1',
  './assets/js/core.js?v=3.6.1',
  './assets/js/dashboard.js?v=3.6.1',
  './assets/js/daily.js?v=3.6.1',
  './assets/js/reports.js?v=3.6.1',
  './assets/js/cashflow.js?v=3.6.1',
  './assets/js/admin.js?v=3.6.1',
  './assets/js/ui-controls.js?v=3.6.1',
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
  './assets/brand/opshub-pwa-maskable-512.png',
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

  // Network-first for HTML navigations so fresh CSRF tokens & shell updates load online, with offline fallback.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./'))
    );
    return;
  }

  // Cache-first for versioned static assets in same-origin scope.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
  }
});
