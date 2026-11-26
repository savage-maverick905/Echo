// Hie Echo service worker: precaches the app shell (HTML + JS/CSS/fonts it references) so the app opens offline.
const V = 'hie-echo-v1';
const SHELL = ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg'];
const find = (t, re) => [...new Set(t.match(re) || [])];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    const res = await fetch('/', { cache: 'reload' });
    await c.put('/', res.clone());
    const assets = find(await res.text(), /static\/(?:chunks|css|media)\/[^"'\\\s)<>]+/g).map((p) => '/_next/' + p);
    await Promise.all(SHELL.concat(assets).map((u) => c.add(u).catch(() => {})));
    for (const u of assets.filter((a) => a.endsWith('.css'))) {
      const r = await c.match(u);
      if (r) for (const f of find(await r.text(), /\/_next\/static\/media\/[^"')\s]+/g)) await c.add(f).catch(() => {});
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function nav(req) {
  const c = await caches.open(V);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(no, 4000))]);
    if (res.ok) c.put('/', res.clone());
    return res;
  } catch {
    return (await c.match('/')) || Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (r.mode === 'navigate') return e.respondWith(nav(r));
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => {
    if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); }
    return res;
  })));
});
