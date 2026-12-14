// Service worker de AndiApp: permite abrir la app sin conexión (por ejemplo, en el taller sin señal).
// - La página (index.html) se pide primero a la red; sin red se usa la copia guardada.
// - Los archivos de la app (CSS, JS, logos) se sirven desde la caché y se actualizan en segundo plano;
//   como llevan ?v=<versión>, cada versión nueva se descarga completa.
// - Firebase (SDK y fuentes de Google) se guardan una vez: sus URL cambian con cada versión.
// - Los datos NO pasan por aquí: Firestore usa su propia caché local (sync.js).
// Al publicar una versión nueva, cambia VERSION (igual que ERM_APP_VERSION en index.html).
const VERSION = '2.3.0';
const CACHE = `andiapp-${VERSION}`;
const IS_DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);

const CORE = [
  './',
  './index.html',
  './manifest.json',
  `./assets/css/styles.css?v=${VERSION}`,
  `./assets/js/ui-dialogs.js?v=${VERSION}`,
  `./assets/js/data.js?v=${VERSION}`,
  `./assets/js/storage.js?v=${VERSION}`,
  `./assets/js/calculations.js?v=${VERSION}`,
  `./assets/js/sync.js?v=${VERSION}`,
  `./assets/js/app.js?v=${VERSION}`,
  './assets/js/firebase-config.js',
  './assets/js/vendor/jszip.min.js',
  './assets/js/vendor/jspdf.umd.min.js',
  `./assets/logo/logoapp.svg?v=${VERSION}`,
  './assets/logo/logoapp.svg',
  `./assets/logo/andiworks-cara-negativa.svg?v=${VERSION}`,
  `./assets/logo/icons/logoapp-32.png?v=${VERSION}`,
  `./assets/logo/icons/logoapp-180.png?v=${VERSION}`,
  './assets/logo/icons/logoapp-192.png',
  './assets/logo/icons/logoapp-512.png'
];

// Recursos externos que sí se guardan (inmutables por versión).
const CACHEABLE_HOSTS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Uno por uno: si falta un archivo, el resto igual queda guardado.
    await Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('andiapp-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(fallbackUrl || request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(fallbackUrl || request);
    if (cached) return cached;
    if (fallbackUrl) {
      const home = await cache.match('./index.html');
      if (home) return home;
    }
    throw error;
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const update = fetch(request).then((response) => {
    // Las respuestas "opaque" (CDN sin CORS) tienen status 0: igual sirven para <script> y fuentes.
    if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    event.waitUntil(update.catch(() => {}));
    return cached;
  }
  return update;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, './index.html'));
    return;
  }

  if (url.origin === self.location.origin) {
    // En desarrollo siempre se pide a la red (para ver los cambios al recargar); sin red, la caché.
    event.respondWith(IS_DEV ? networkFirst(request) : staleWhileRevalidate(request, event));
    return;
  }

  if (CACHEABLE_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, event));
  }
  // Firestore, Auth y el resto van directo a la red.
});
