const VERSION_URL = '/screen-cast-version.json';
const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const INITIAL_DELAY_MS = 60_000;
const VERSION_TIMEOUT_MS = 8_000;
const MAX_DEFER_MS = 3 * 60 * 1000;
const DEFER_POLL_MS = 1_000;
const UPDATE_PARAM = '__sc_build';

type UpdateOptions = {
  isVideoPlaying?: () => boolean;
};

/** Build running on the screen, also shown in the debug HUD. */
export function screenCastBuildId(): string {
  return typeof __SCREEN_CAST_BUILD_ID__ === 'string'
    ? __SCREEN_CAST_BUILD_ID__
    : 'dev';
}

async function fetchRemoteBuildId(): Promise<string | null> {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  let timer: number | undefined;
  try {
    const request = fetch(VERSION_URL, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller?.signal,
    }).then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { buildId?: string };
      return typeof data.buildId === 'string' ? data.buildId : null;
    });
    const deadline = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => {
        resolve(null);
        controller?.abort();
      }, VERSION_TIMEOUT_MS);
    });
    return await Promise.race([request, deadline]);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Poll the deployed version and reload only when the player is outdated. */
export function startScreenCastAutoUpdate(options: UpdateOptions = {}) {
  const current = screenCastBuildId();
  if (current === 'dev') return;

  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.get(UPDATE_PARAM) === current) {
    currentUrl.searchParams.delete(UPDATE_PARAM);
    window.history.replaceState(window.history.state, '', currentUrl.href);
  }

  let stopped = false;
  let checking = false;
  let reloadScheduled = false;
  let deferTimer: number | undefined;

  const checkVersion = async () => {
    if (stopped || checking || reloadScheduled) return;

    checking = true;
    const remote = await fetchRemoteBuildId();
    checking = false;
    if (stopped || !remote || remote === 'dev' || remote === current) return;

    // Keep the attempt in the URL until that build boots, even when storage
    // is disabled. An intermediary serving stale HTML cannot cause a loop.
    const target = new URL(window.location.href);
    if (target.searchParams.get(UPDATE_PARAM) === remote) return;
    target.searchParams.set(UPDATE_PARAM, remote);

    reloadScheduled = true;
    const deadline = Date.now() + MAX_DEFER_MS;
    const reload = () => {
      if (options.isVideoPlaying?.() && Date.now() < deadline) {
        deferTimer = window.setTimeout(reload, DEFER_POLL_MS);
        return;
      }
      window.location.replace(target.href);
    };
    reload();
  };

  const onVisible = () => {
    if (document.visibilityState === 'visible') void checkVersion();
  };

  navigator.serviceWorker?.addEventListener('controllerchange', checkVersion);
  window.addEventListener('online', checkVersion);
  document.addEventListener('visibilitychange', onVisible);
  const initial = window.setTimeout(checkVersion, INITIAL_DELAY_MS);
  const interval = window.setInterval(checkVersion, CHECK_INTERVAL_MS);

  return () => {
    stopped = true;
    window.clearTimeout(initial);
    window.clearInterval(interval);
    window.clearTimeout(deferTimer);
    navigator.serviceWorker?.removeEventListener('controllerchange', checkVersion);
    window.removeEventListener('online', checkVersion);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
