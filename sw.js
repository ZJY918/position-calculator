'use strict';

const scope = self.registration.scope;
const prefix = 'poscalc:' + scope + ':v';
const cacheName = prefix + '9';
const page = new URL('index.html', scope).href;
const assets = [
  'style.css', 'calculator.js', 'app.js', 'manifest.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // 任一文件未下载成功，保留正在使用的完整版本。
    await cache.addAll([page, ...assets].map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name === cacheName) continue;
      // v8 及更早的缓存名没有路径，先确认归属，避免影响同源其他应用。
      if (/^poscalc-v[1-8]$/.test(name)) {
        const previous = await caches.open(name);
        if (await previous.match(page)) await caches.delete(name);
      } else if (name.startsWith(prefix)) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

async function getPage(request) {
  const cache = await caches.open(cacheName);
  let response;
  try {
    response = await fetch(request);
  } catch {
    return (await cache.match(page)) || Response.error();
  }
  if (response.status !== 200 || response.redirected ||
      !response.headers.get('content-type')?.includes('text/html')) {
    return (await cache.match(page)) || response;
  }
  try {
    await cache.put(page, response.clone());
  } catch { /* 缓存空间不足时仍能正常浏览。 */ }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  if (request.mode === 'navigate' && (url.href === scope || url.href === page)) {
    event.respondWith(getPage(request));
  } else if (assets.includes(request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(request)) || fetch(request)
    ));
  }
});
