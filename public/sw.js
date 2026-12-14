// Caches the app shell so Eatwhere installs and opens offline. Only same-origin GETs are touched:
// Google/proxy calls (different origin) always go straight to the network, so results are never stale.
const CACHE = 'eatwhere-shell-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'manifest.webmanifest'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Pages: network first (new deploys show up at once), cached copy when offline.
  // Everything else (hashed assets, fonts, icons): cache first, fill on miss.
  const nav = req.mode === 'navigate';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!nav) { const hit = await cache.match(req); if (hit) return hit; }
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(nav ? './' : req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(nav ? './' : req);
      if (hit) return hit;
      throw err;
    }
  })());
});
