import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../wwwroot/', import.meta.url);
const assets = readdirSync(root).filter(name => /\.(js|css|html)$/.test(name) && name !== 'sw.js');
const version = createHash('sha256').update(assets.map(name => readFileSync(new URL(name, root))).join('')).digest('hex').slice(0, 16);
writeFileSync(new URL('sw.js', root), `
const CACHE = 'hudro-shell-${version}';
const ASSETS = ${JSON.stringify(assets.map(name => '/' + name))};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('hudro-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/index.html')));
  } else if (ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
  }
});
`);
