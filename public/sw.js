const CACHE_VERSION = 'prime-flick-shell-v1';
const SCOPE_URL = self.registration.scope;

function scopeUrl(relativePath) {
  return new URL(relativePath, SCOPE_URL).toString();
}

const PRECACHE_URLS = [
  scopeUrl('./'),
  scopeUrl('./index.html'),
  scopeUrl('./offline.html'),
  scopeUrl('./manifest.json'),
  scopeUrl('./logos/prime-flick-square.svg'),
  scopeUrl('./logos/prime-flick-emblem.svg'),
  scopeUrl('./icons/icon-192x192.png'),
  scopeUrl('./icons/icon-512x512.png'),
  scopeUrl('./icons/icon-maskable-192x192.png'),
  scopeUrl('./icons/icon-maskable-512x512.png'),
  scopeUrl('./icons/apple-touch-icon.png'),
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only handle requests within our own origin; never intercept Firebase, Google Auth, Groq/EthioDeploy APIs, or CDNs
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache or intercept backend API endpoints
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Navigation requests: Network-first, fallback to cached app shell or offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(scopeUrl('./index.html'), copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedShell =
            (await caches.match(request)) ||
            (await caches.match(scopeUrl('./index.html'))) ||
            (await caches.match(scopeUrl('./')));
          if (cachedShell) {
            return cachedShell;
          }
          const offlineFallback = await caches.match(scopeUrl('./offline.html'));
          return (
            offlineFallback ||
            new Response('Offline - PRIME FLICK', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        })
    );
    return;
  }

  // Same-origin static assets inside our scope: Stale-while-revalidate
  if (request.url.startsWith(SCOPE_URL)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
