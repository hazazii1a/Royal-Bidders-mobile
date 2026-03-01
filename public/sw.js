// Royal Bidders - Service Worker
const CACHE_NAME = 'royal-bidders-v2';
const STATIC_ASSETS = [
  '/',
  '/lobby',
  '/manifest.json',
  '/res/icon-192x192.png',
  '/res/icon-512x512.png',
];

// Install: cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

// Activate: remove old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch strategy:
// - Static assets (images, fonts, sounds) → Cache First
// - Navigation & API → Network First (keeps Firebase realtime working)
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Always go network-first for Firebase, auth, and dynamic pages
  const isFirebase = url.hostname.includes('firebase') || url.hostname.includes('firestore') || url.hostname.includes('googleapis');
  const isNavigation = request.mode === 'navigate';

  if (isFirebase || isNavigation) {
    event.respondWith(
      fetch(request).catch(() => caches.match(request))
    );
    return;
  }

  // Cache first for static assets
  const isStatic = /\.(png|jpg|jpeg|svg|gif|webp|mp3|ogg|wav|woff2?|ttf)$/i.test(url.pathname);
  if (isStatic) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return response;
        });
      })
    );
    return;
  }

  // Default: network first
  event.respondWith(fetch(request).catch(() => caches.match(request)));
});

