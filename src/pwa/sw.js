/*
 * Service worker source. The build (build/pwaPlugin.ts) replaces the two placeholders and writes dist/sw.js.
 * It keeps the app shell on the phone, so the register opens without a connection. It never touches
 * Supabase (another origin) and never stores a response it did not precache.
 */
const VERSION = '__VERSION__';
const PRECACHE = '__PRECACHE__';
const PREFIX = 'tameio4all-shell-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, so a precached index.html is never older than its assets.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // No skipWaiting here: an open page may still need the old build's lazy chunks. The page asks (below).
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate-update') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * The stored page, always: it matches the stored files. A newer page from the network would need files this worker does
 * not have, and on weak Wi-Fi that is a blank screen. A new build arrives as a new worker instead (UpdateNotice, or by
 * itself once every tab was closed).
 */
async function openPage(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match('/', { ignoreVary: true })) ?? fetch(request);
}

async function openFile(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // Only the app itself: a plain file opened in a tab (the notices) goes to the network as usual.
    if (url.pathname === '/' || url.pathname === '/index.html') event.respondWith(openPage(request));
    return;
  }
  if (PRECACHE.includes(url.pathname)) event.respondWith(openFile(request));
});
