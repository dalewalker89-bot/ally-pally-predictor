/* Offline shell. Files come from the network first so updates show straight away; the cache covers no signal.
   Bump VERSION when you change the file list. */
const VERSION = 'predictor-v14';
const SHELL = ['./', 'index.html', 'config.js?v=14', 'css/app.css?v=14', 'js/app.js?v=14', 'manifest.webmanifest', 'icons/favicon.svg', 'icons/icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API calls and fonts go straight to the network
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {   // always check with GitHub, never a stale browser copy
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
