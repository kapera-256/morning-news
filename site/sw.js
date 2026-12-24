// 通信できるときは最新を取り、できないときは前回の内容を表示する
const CACHE = 'morning-news-v1';
const FILES = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'data/news.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // 電波が弱いときに待たされすぎないよう、6秒で切り上げる
      const response = await fetch(request.url, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
      if (response.ok) event.waitUntil(cache.put(request.url, response.clone()));
      return response;
    } catch (error) {
      const saved = await cache.match(request.url, { ignoreSearch: true });
      if (saved) return saved;
      throw error;
    }
  })());
});
