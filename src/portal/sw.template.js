// Build __VERSION__
const CACHE = 'slipway';
const SHELL = __SHELL__;
const ALL = new Set(__ALL__);
const FIXED = ['/', '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...FIXED, ...SHELL])));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // Keep downloaded games that are still current; drop files from older builds.
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) {
        const { pathname } = new URL(req.url);
        if (pathname.startsWith('/assets/') && !ALL.has(pathname)) await cache.delete(req);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (e) => {
  if (e.data?.type !== 'cache') return;
  const paths = e.data.urls.map((u) => new URL(u).pathname).filter((p) => ALL.has(p));
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(paths.map(async (p) => { if (!(await c.match(p))) await c.add(p).catch(() => {}); })),
    ),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Films are fetched in byte ranges, which the cache cannot hold. Offline, the cover shows instead.
  if (url.pathname.endsWith('.mp4')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/')));
  } else if (ALL.has(url.pathname)) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(url.pathname);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) await c.put(url.pathname, res.clone());
        return res;
      }),
    );
  } else {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(url.pathname)) ?? Response.error()));
  }
});
