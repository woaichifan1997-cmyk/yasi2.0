const CACHE_VERSION = 'ielts-pwa-v1.1.2';
const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './db.js',
  './data.js',
  './app.js',
  './manifest.json',
  './games.html',
  './games.css',
  './games-data.js',
  './games.js'
];
const OPTIONAL_ASSETS = ['./icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(CORE_ASSETS);
    await Promise.allSettled(OPTIONAL_ASSETS.map(async (u) => {
      try { const r = await fetch(u); if (r && r.ok) await cache.put(u, r); } catch (err) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k !== CACHE_VERSION ? caches.delete(k) : false)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'GET_VERSION') {
    if (e.ports && e.ports[0]) e.ports[0].postMessage({ version: CACHE_VERSION });
    else if (e.source && e.source.postMessage) e.source.postMessage({ type: 'VERSION', version: CACHE_VERSION });
  } else if (d.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function fetchWithTimeout(req, ms) {
  if (typeof AbortController === 'undefined') return fetch(req);
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  const isGamesNav = req.mode === 'navigate' && /\/games\.html$/i.test(url.pathname);
  const isCodeAsset = req.mode === 'navigate' || /\.(html|css|js|json)$/i.test(url.pathname);

  e.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    if (isCodeAsset) {
      try {
        const netResp = await fetchWithTimeout(req, 3000);
        if (netResp && netResp.ok && netResp.type === 'basic') {
          await cache.put(isGamesNav ? './games.html' : req, netResp.clone());
          return netResp;
        }
      } catch (err) {}
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const fb = await cache.match(isGamesNav ? './games.html' : './index.html');
        if (fb) return fb;
      }
      return new Response('离线状态下未缓存该资源', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const resp = await fetch(req);
      if (resp && resp.ok && resp.type === 'basic') await cache.put(req, resp.clone());
      return resp;
    } catch (err) {
      return new Response('离线状态下未缓存该资源', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
