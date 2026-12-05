// Keeps what never changes once published, so a second visit reads it from the device instead of the network:
// - the data files: every version is its own folder (data/<dataset>/<version>/), never modified (docs/DATA-FORMAT.md);
//   when a new version of a dataset is fetched, the cached files of its older versions are removed;
// - the built scripts and styles (_astro/, named by content hash).
// Everything else (pages, textures, the version registry) goes to the network as usual.
const CACHE = 'cv-immutable-1';
const DATA = /\/data\/([^/]+)\/(\d{4}-\d{2}-\d{2}-[0-9a-f]+)\//;
const cleaned = new Set();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('cv-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function dropOlder(cache, id, version) {
  const key = `${id}/${version}`;
  if (cleaned.has(key)) return;
  cleaned.add(key);
  for (const req of await cache.keys()) {
    const m = DATA.exec(new URL(req.url).pathname);
    if (m && m[1] === id && m[2] !== version) await cache.delete(req);
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const data = DATA.exec(url.pathname);
  if (!data && !url.pathname.includes('/_astro/')) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.status === 200) {
        e.waitUntil(cache.put(req, res.clone()).then(() => data && dropOlder(cache, data[1], data[2])));
      }
      return res;
    }),
  );
});
