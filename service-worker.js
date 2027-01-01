// Version: 构建时由 vite.config.ts 的 serviceWorkerPlugin 注入内容哈希
const CACHE_VERSION = /* __CACHE_VERSION__ */ "dev";
const CACHE_NAME = 'fakerhymes-cache-' + CACHE_VERSION;
const APP_ROOT = new URL('./', self.location.href);
// 生产构建会替换为本次构建产物清单；源码直跑（localhost 不注册 SW）时使用最小回退清单。
const BUILD_PRECACHE = /* __PRECACHE_ASSETS__ */ null;
const ASSET_PATHS = BUILD_PRECACHE || [
  './',
  './index.html',
  './custom.html',
  './manifest.json',
  './icon.svg',
];
const ASSETS = ASSET_PATHS.map((path) => new URL(path, APP_ROOT).toString());

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('fakerhymes-cache-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(APP_ROOT.pathname)) return;

  const isDictFile = /\/dict_part\d+\.bin$/.test(url.pathname);

  if (isDictFile) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) {
          event.waitUntil(
            fetch(request)
              .then((response) => {
                if (response && response.ok) cache.put(request, response.clone());
              })
              .catch(() => {})
          );
          return cached;
        }

        const response = await fetch(request);
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      })
    );
    return;
  }

  const isAppFile = url.pathname.endsWith('.html') ||
                    url.pathname.endsWith('.css') ||
                    url.pathname.endsWith('.js') ||
                    url.pathname.endsWith('.wasm') ||
                    url.pathname.endsWith('.woff2') ||
                    url.pathname.endsWith('/manifest.json') ||
                    url.pathname.endsWith('/icon.svg') ||
                    url.pathname === APP_ROOT.pathname;

  if (isAppFile) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response && response.ok) cache.put(request, response.clone());
          return response;
        } catch (e) {
          const cached = await cache.match(request, { ignoreSearch: true });
          return cached || new Response('Offline', { status: 503 });
        }
      })
    );
  }
});
