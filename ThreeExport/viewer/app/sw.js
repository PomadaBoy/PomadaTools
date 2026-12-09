// PB Viewer offline: after the first visit the app opens with no internet. Each build has its
// own cache (the version below changes with the page and this file). The page itself comes from
// the network whenever there is one, so a new build shows on the first visit after it; the cache
// is only for when there is none. Files the reader opens never pass through here: they stay on
// the device.
const CACHE = 'pb-viewer-__VERSION__';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (ev) => {
  // 'reload': from the server, never the browser's own copy of the last build
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pb-viewer-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // the page: the server's newest ('no-cache' asks it, a few bytes when unchanged), kept for offline
    ev.respondWith(fetch(req.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        ev.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  ev.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
