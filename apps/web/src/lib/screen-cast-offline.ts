import type { ScreenCastPublicConfigDto } from '@mali-one/shared';

const WORKER_SCOPE = '/screen-cast';
const WORKER_URL = '/screen-cast-sw.js';
const CONFIG_CACHE = 'screen-cast-config-v7';
const FALLBACK_READ_MS = 750;

function useOfflineFallback(): boolean {
  const path = window.location.pathname;
  return path === WORKER_SCOPE || path === WORKER_SCOPE + '/';
}

function configUrl(screenKey: string): string {
  return `/api/screen-cast/screens/${encodeURIComponent(screenKey)}/config`;
}

/** Only same-origin media can safely use anonymous CORS on every deployment. */
export function isCorsCacheableMediaUrl(url: string): boolean {
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isManagedScreenCastMediaUrl(url: string): boolean {
  try {
    const parsed = new URL(url, window.location.origin);
    const host = parsed.hostname.toLowerCase();
    const supportedHost =
      host.endsWith('.amazonaws.com') || host.endsWith('.cloudfront.net');
    return (
      supportedHost &&
      decodeURIComponent(parsed.pathname).includes('screen-cast/')
    );
  } catch {
    return false;
  }
}

/**
 * Stream managed media through the same-origin proxy, which can resolve old
 * signed URLs with current credentials and pass through video Range requests.
 */
export function screenCastOfflineMediaUrl(url: string): string {
  return isManagedScreenCastMediaUrl(url)
    ? `/api/screen-cast/media?src=${encodeURIComponent(url)}`
    : url;
}

/** Start or update the network-first worker independently of page rendering. */
export async function startScreenCastNetworkWorker() {
  try {
    const serviceWorker = navigator.serviceWorker;
    if (!serviceWorker) return;

    if (useOfflineFallback()) {
      await serviceWorker.register(WORKER_URL, {
        scope: WORKER_SCOPE,
        updateViaCache: 'none',
      });
      return;
    }

    // The recovery route can request an update for the kiosk scope without
    // installing a worker or falling within that scope.
    const origin = window.location.origin;
    const scope = new URL(WORKER_SCOPE, origin).href;
    const registration = await serviceWorker.getRegistration(scope);
    if (registration?.scope !== scope) return;

    const worker = registration.installing ?? registration.waiting ?? registration.active;
    if (!worker) return;

    const script = new URL(worker.scriptURL);
    if (script.origin === origin && script.pathname === WORKER_URL) {
      await registration.update();
    }
  } catch {
    // Playback does not depend on service worker support or updating.
  }
}

export async function readCachedScreenCastConfig(
  screenKey: string,
): Promise<ScreenCastPublicConfigDto | null> {
  if (!useOfflineFallback() || !('caches' in window)) return null;
  let timer: number | undefined;
  try {
    const read = async () => {
      const cache = await caches.open(CONFIG_CACHE);
      const hit = await cache.match(configUrl(screenKey));
      if (!hit?.ok) return null;
      const data = (await hit.json()) as ScreenCastPublicConfigDto;
      return data?.screenKey === screenKey && Array.isArray(data.items) ? data : null;
    };
    const deadline = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), FALLBACK_READ_MS);
    });
    return await Promise.race([read(), deadline]);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function clearCachedScreenCastConfig(screenKey: string): Promise<void> {
  if (!useOfflineFallback() || !('caches' in window)) return;
  try {
    const cache = await caches.open(CONFIG_CACHE);
    await cache.delete(configUrl(screenKey));
  } catch {
    // A definitive server response still takes effect in the current player.
  }
}

export async function cacheScreenCastConfig(
  screenKey: string,
  config: ScreenCastPublicConfigDto,
): Promise<void> {
  if (!useOfflineFallback() || !('caches' in window)) return;
  try {
    const cache = await caches.open(CONFIG_CACHE);
    await cache.put(
      configUrl(screenKey),
      new Response(JSON.stringify(config), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  } catch {
    // Retaining the last configuration is best effort.
  }
}
