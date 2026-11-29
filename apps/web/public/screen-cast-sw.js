/* Keep serving this URL to replace older cache-first workers in the field. */
const SHELL_CACHE = 'screen-cast-shell-v8';
const IMAGE_CACHE = 'screen-cast-media-v7';
const SHELL_URL = '/screen-cast';
const SHELL_CANDIDATE = '/screen-cast?__candidate=1';
const FALLBACK_READ_MS = 750;

self.addEventListener('install', (event) => {
  // The replacement must take over even when the old cache cannot be opened.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  let kind;
  if (request.mode === 'navigate' &&
      (url.pathname === SHELL_URL || url.pathname === SHELL_URL + '/')) {
    kind = 'shell';
  } else if (isBootAsset(url.pathname)) {
    kind = url.pathname.endsWith('.css') ? 'css' : 'script';
  } else if (url.pathname === '/api/screen-cast/media' && request.destination === 'image') {
    kind = 'image';
  } else {
    return;
  }

  const result = fetchWithFallback(request, kind);
  event.respondWith(result.then(({ response }) => response));
  event.waitUntil(result.then(({ backup }) => {
    if (backup) return saveBackup(request, kind, backup);
  }).catch(() => undefined));
});

function isBootAsset(path) {
  return /^\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css)$/.test(path);
}

function validResponse(response, kind) {
  if (!response || response.status !== 200 || response.type === 'opaque') return false;
  const type = (response.headers.get('content-type') || '').toLowerCase();
  if (kind === 'shell') return type.startsWith('text/html');
  if (kind === 'css') return type.startsWith('text/css');
  if (kind === 'script') return /(?:java|ecma)script/.test(type);
  return type.startsWith('image/');
}

async function fetchWithFallback(request, kind) {
  let network;
  try {
    network = await fetch(request);
  } catch (error) {
    const response = await readFallback(request, kind);
    if (response) return { response };
    throw error;
  }

  if ([500, 502, 503, 504].includes(network.status)) {
    return { response: (await readFallback(request, kind)) ?? network };
  }

  // Preserve native online behavior. Validation only governs what we store,
  // and no storage operation runs before the response is delivered.
  return {
    response: network,
    backup: validResponse(network, kind) ? network.clone() : undefined,
  };
}

function cacheName(kind) {
  return kind === 'image' ? IMAGE_CACHE : SHELL_CACHE;
}

async function readFallback(request, kind) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), FALLBACK_READ_MS);
  });
  try {
    return await Promise.race([
      timeout,
      (async () => {
        const cache = await caches.open(cacheName(kind));
        const saved = await cache.match(kind === 'shell' ? SHELL_URL : request);
        if (!validResponse(saved, kind)) return null;
        if (kind === 'shell' && !(await hasBootAssets(cache, saved))) return null;
        return saved;
      })().catch(() => null),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function hasBootAssets(cache, shell) {
  const contents = await shell.clone().text();
  const assetPaths = new Set();
  for (const match of contents.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(match[1], self.location.origin);
    if (url.origin === self.location.origin && isBootAsset(url.pathname)) {
      assetPaths.add(url.pathname);
    }
  }
  if (!assetPaths.size) return false;
  const matches = await Promise.all([...assetPaths].map(async (path) => {
    const response = await cache.match(path);
    return validResponse(response, path.endsWith('.css') ? 'css' : 'script');
  }));
  return matches.every(Boolean);
}

async function saveBackup(request, kind, response) {
  const cache = await caches.open(cacheName(kind));
  await cache.put(kind === 'shell' ? SHELL_CANDIDATE : request, response);
  if (kind === 'image') return;

  // Use assets requested by the browser. Keep the previous bootable shell
  // until all assets for the new candidate have arrived and passed validation.
  const candidate = await cache.match(SHELL_CANDIDATE);
  if (validResponse(candidate, 'shell') && await hasBootAssets(cache, candidate)) {
    await cache.put(SHELL_URL, candidate);
  }
}
