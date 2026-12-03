import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  isScreenCastPortrait,
  type ScreenCastOrientation,
  type ScreenCastPlaybackErrorDto,
  type ScreenCastPublicConfigDto,
  type ScreenCastPublicItemDto,
} from '@mali-one/shared';
import { api, ApiRequestError } from '@/lib/api';
import {
  cacheScreenCastConfig,
  clearCachedScreenCastConfig,
  isCorsCacheableMediaUrl,
  readCachedScreenCastConfig,
  screenCastOfflineMediaUrl,
} from '@/lib/screen-cast-offline';
import {
  screenCastBuildId,
  startScreenCastAutoUpdate,
} from '@/lib/screen-cast-update';
import {
  KioskToastStack,
  type KioskToast,
  type KioskToastTone,
} from '@/components/screen-cast-kiosk-toasts';
import { KioskDebugHud } from '@/components/screen-cast-debug-hud';
import { BrandLoading } from '@/modules/petal-spinner';
import {
  initTizenHardware,
  type ScreenCastTelemetry,
} from '@/lib/screen-cast-tizen';
import {
  CLIENT_GO_FALLBACK_MS,
  DRIFT_INTERVAL_MS,
  VIDEO_END_GRACE_MS,
  VIDEO_PLAY_RETRY_MAX,
  VIDEO_PLAY_RETRY_MS,
  VIDEO_STALL_GIVEUP_MS,
  VIDEO_START_GRACE_MS,
  VIDEO_WATCHDOG_MS,
  bufferedAheadSeconds,
  clockSample,
  MAX_CLOCK_RTT_MS,
  positionAt,
  preloadVideoSrc,
  primeVideoSrc,
  reloadVideoSource,
  resolveDurations,
  nextVideoItem,
  videoSrcMatches,
  type PlayGoPayload,
  type PlaylistClock,
  type PlaylistSyncPayload,
} from '@/lib/screen-cast-sync';

const HEARTBEAT_MS = 30_000;
/** How often players report index/media time so the API can detect wall drift. */
const STATUS_INTERVAL_MS = 2_000;
const KIOSK_CLASS = 'screen-cast-kiosk';

/** Long enough to be read from across a room on a kiosk TV. */
const TOAST_TTL_MS = 9_000;
const DEBUG_HUD_INTERVAL_MS = 500;
/** Ceiling for a coordinated start; beyond this the shared clock is bogus. */
const MAX_PLAY_SCHEDULE_MS = 5_000;
/** Join ack must land before we claim the screen is connected in the UI. */
const JOIN_ACK_TIMEOUT_MS = 5_000;
const JOIN_RETRY_MAX = 2;
const JOIN_RETRY_DELAY_MS = 1_500;
const CONFIG_NETWORK_TIMEOUT_MS = 15_000;
const CONFIG_RETRY_MS = 3_000;
const CONFIG_REFRESH_MS = 15_000;

/** Soft image→image blend; stays inside the new slide's clock slot. */
const IMAGE_CROSSFADE_MS = 450;

const MEDIA_FILL_STYLE: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  maxHeight: 'none',
  objectFit: 'fill',
  display: 'block',
};

type StillSlide = {
  mediaUrl: string;
  slideKey: string;
  useCors: boolean;
  /** Ken Burns variant (0–3) while this slide was front. */
  kenVariant: number;
};

type MediaError = Omit<ScreenCastPlaybackErrorDto, 'since'> & { message: string };

function createMediaError(
  message: string,
  item: ScreenCastPublicItemDto,
  itemIndex: number,
): MediaError {
  let mediaName: string | null = null;
  try {
    // Use the source rather than the ranged playback URL, which embeds it.
    const url = new URL(item.mediaUrl, window.location.origin);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      const name = decodeURIComponent(url.pathname.split('/').pop() || '');
      mediaName = name.trim().slice(0, 160) || null;
    }
  } catch {
    // The item number still identifies a malformed URL.
  }

  return { message, itemIndex, mediaType: item.mediaType, mediaName };
}

/** Keep in sync with `@keyframes sc-kenburns-*` in index.css. */
function kenBurnsTransform(variant: number, progress: number): string {
  const t = Math.min(1, Math.max(0, progress));
  const paths = [
    { from: { s: 1, x: 0, y: 0 }, to: { s: 1.06, x: -1.2, y: -0.8 } },
    { from: { s: 1.06, x: -1, y: 0.6 }, to: { s: 1, x: 0, y: 0 } },
    { from: { s: 1, x: 0, y: 0 }, to: { s: 1.06, x: 1.2, y: -0.6 } },
    { from: { s: 1.06, x: 0.8, y: 1 }, to: { s: 1, x: 0, y: 0 } },
  ] as const;
  const path = paths[((variant % 4) + 4) % 4]!;
  const s = path.from.s + (path.to.s - path.from.s) * t;
  const x = path.from.x + (path.to.x - path.from.x) * t;
  const y = path.from.y + (path.to.y - path.from.y) * t;
  return `scale(${s}) translate(${x}%, ${y}%)`;
}

type KenBurnsAnim = {
  slideKey: string;
  variant: number;
  durationMs: number;
  delayMs: number;
};

function destroyVideo(video: HTMLVideoElement | null) {
  if (!video) return;
  try {
    video.pause();
    video.removeAttribute('src');
    video.removeAttribute('crossorigin');
    while (video.firstChild) {
      video.removeChild(video.firstChild);
    }
    video.load();
  } catch {
    // ignore cleanup errors on Tizen
  }
}

function pauseVideoQuiet(video: HTMLVideoElement | null) {
  if (!video) return;
  try {
    video.pause();
  } catch {
    // Tizen
  }
}

function mediaSource(item: ScreenCastPublicItemDto): string {
  return item.playbackUrl ?? screenCastOfflineMediaUrl(item.mediaUrl);
}

function isViewportPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

function KioskLoader({
  title,
  hint,
}: {
  title?: string;
  hint?: string;
}) {
  return <BrandLoading className="absolute inset-0 z-10" title={title} hint={hint} />;
}

function connectScreenCastSocket(screenKey: string): Socket {
  const isSecure = window.location.protocol === 'https:';
  return io(`${window.location.origin}/screen-cast`, {
    path: '/socket.io/',
    transports: ['websocket'],
    upgrade: false,
    withCredentials: true,
    secure: isSecure,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
    // Default is 5s, so a wall of screens retries in lockstep against the API.
    reconnectionDelayMax: 15000,
    randomizationFactor: 0.5,
    // Handshake budget. A link busy pulling a clip needs far more than the
    // 20s we used to allow: the manager gave up and opened the next attempt on
    // top of one that was still in flight.
    timeout: 45000,
    // Tizen fires beforeunload spuriously and would drop a healthy socket.
    closeOnBeforeunload: false,
    auth: { screenKey },
  });
}

function parseOrientation(
  raw: ScreenCastOrientation | string | undefined,
): ScreenCastOrientation {
  if (raw === 'PORTRAIT' || raw === 'PORTRAIT_FLIPPED' || raw === 'LANDSCAPE') {
    return raw;
  }
  return 'LANDSCAPE';
}

function stageStyle(
  orientation: ScreenCastOrientation,
  viewportPortrait: boolean,
  vw: number,
  vh: number,
): CSSProperties {
  const fill: CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  };

  const isPortrait = isScreenCastPortrait(orientation);
  const flipped = orientation === 'PORTRAIT_FLIPPED';

  if (!isPortrait) return fill;

  // Native portrait viewport: only the inverted mount needs a spin.
  if (viewportPortrait) {
    if (!flipped) return fill;
    return {
      ...fill,
      transform: 'rotate(180deg)',
      transformOrigin: 'center center',
    };
  }

  // Landscape viewport (typical TV): 90° for portrait, 270° if hung upside down.
  return {
    position: 'absolute',
    width: `${vh}px`,
    height: `${vw}px`,
    top: `${(vh - vw) / 2}px`,
    left: `${(vw - vh) / 2}px`,
    transform: flipped ? 'rotate(270deg)' : 'rotate(90deg)',
    transformOrigin: 'center center',
  };
}

type JoinAck = {
  ok?: boolean;
  error?: string;
  serverNow?: number;
  clock?: PlaylistClock | null;
  blackout?: boolean;
};

function configMatches(
  active: ScreenCastPublicConfigDto | null,
  next: ScreenCastPublicConfigDto,
): boolean {
  return !!active &&
    active.playlistId === next.playlistId &&
    active.empty === next.empty &&
    active.orientation === next.orientation &&
    active.crossfade === next.crossfade &&
    active.kenBurns === next.kenBurns &&
    active.items.length === next.items.length &&
    active.items.every((item, index) => {
      const other = next.items[index]!;
      return item.mediaUrl === other.mediaUrl &&
        item.playbackUrl === other.playbackUrl &&
        item.mediaType === other.mediaType &&
        item.durationMs === other.durationMs;
    });
}

export function ScreenCastPlayerPage() {
  const params = new URLSearchParams(window.location.search);
  const screenKey = (params.get('id') ?? '').trim().toLowerCase();
  const isPreview = params.get('preview') === '1';
  const isDebug = params.get('debug') === '1';
  const [config, setConfig] = useState<ScreenCastPublicConfigDto | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [playbackGen, setPlaybackGen] = useState(0);
  const [toasts, setToasts] = useState<KioskToast[]>([]);
  const [debugLines, setDebugLines] = useState<string[]>([]);
  const [videoCovered, setVideoCovered] = useState(true);
  const [videoHolding, setVideoHolding] = useState(false);
  const [mediaError, setMediaError] = useState<MediaError | null>(null);
  const [viewportPortrait, setViewportPortrait] = useState(() =>
    typeof window !== 'undefined' ? isViewportPortrait() : true,
  );
  const [viewportSize, setViewportSize] = useState(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 1080,
    vh: typeof window !== 'undefined' ? window.innerHeight : 1920,
  }));
  const [shownStill, setShownStill] = useState<StillSlide | null>(null);
  const [outgoingStill, setOutgoingStill] = useState<StillSlide | null>(null);
  const [imageRetry, setImageRetry] = useState(0);
  const imageRetryTimerRef = useRef<number | null>(null);
  const [kenBurnsAnim, setKenBurnsAnim] = useState<KenBurnsAnim | null>(null);
  const [blackout, setBlackout] = useState(false);
  const crossfadeClearRef = useRef<number | null>(null);
  const telemetryRef = useRef<ScreenCastTelemetry | null>(null);
  const blackoutRef = useRef(false);

  const timerRef = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const goFallbackRef = useRef<number | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const indexRef = useRef(0);
  const itemsRef = useRef<ScreenCastPublicItemDto[]>([]);
  const activeConfigRef = useRef<ScreenCastPublicConfigDto | null>(null);
  const configRequestRef = useRef<Promise<ScreenCastPublicConfigDto> | null>(null);
  const pendingConfigRef = useRef<ScreenCastPublicConfigDto | null>(null);
  const pendingGoRef = useRef<PlayGoPayload | null>(null);
  const expectedPlaylistRef = useRef<string | null>(null);
  const waitingGoRef = useRef(false);
  const readyForGoRef = useRef(false);
  const syncIdRef = useRef<string | null>(null);
  const epochMsRef = useRef<number | null>(null);
  const durationsRef = useRef<number[]>([]);
  const localDurationsRef = useRef<number[]>([]);
  const clockOffsetRef = useRef(0);
  const bestRttRef = useRef(Number.POSITIVE_INFINITY);
  const syncTokenRef = useRef(0);
  const lastGoSyncRef = useRef<string | null>(null);
  const playAtTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);
  const socketWasConnectedRef = useRef(false);
  /** True only while a clip is genuinely decoding — a held slot must not
   * freeze the shared timeline. */
  const videoPlaybackActiveRef = useRef(false);
  const videoHoldingRef = useRef(false);
  const mediaErrorRef = useRef<MediaError | null>(null);
  const hasShownMediaRef = useRef(false);
  const stallCountRef = useRef(0);
  /**
   * Local still/GIF progress for sibling desync checks. Video uses
   * `HTMLVideoElement.currentTime`; stills had `mediaTimeMs: null`, so the
   * gateway could only see index mismatches after a slide had already flipped.
   * Anchor = performance.now() when the slot was shown; progress =
   * entryOffset + elapsed.
   */
  const stillShownAtPerfRef = useRef<number | null>(null);
  const stillEntryOffsetMsRef = useRef(0);

  const nowServer = useCallback(() => Date.now() + clockOffsetRef.current, []);

  const setHold = useCallback((holding: boolean) => {
    videoHoldingRef.current = holding;
    setVideoHolding(holding);
  }, []);

  const reportMediaError = useCallback((failure: MediaError | null) => {
    if (failure === null) hasShownMediaRef.current = true;
    mediaErrorRef.current = failure;
    setMediaError(failure);
  }, []);

  const kioskToast = useCallback(
    (text: string, tone: KioskToastTone = 'info') => {
      if (isPreview) return;
      const id = ++toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, TOAST_TTL_MS);
    },
    [isPreview],
  );

  const applyClockOffset = useCallback((serverNow: number | undefined, sentAt: number) => {
    const sample = clockSample(serverNow, sentAt);
    if (!sample) return;
    // A kiosk link may never reach the ideal round trip, and dropping every
    // slow sample leaves the TV on its own clock — routinely minutes off, which
    // turns the shared epoch into a timer that never fires. Keep the best
    // reading so far instead of none at all.
    if (sample.rttMs > MAX_CLOCK_RTT_MS && sample.rttMs >= bestRttRef.current) {
      return;
    }
    bestRttRef.current = sample.rttMs;
    clockOffsetRef.current = sample.offsetMs;
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearGoFallback = useCallback(() => {
    if (goFallbackRef.current !== null) {
      window.clearTimeout(goFallbackRef.current);
      goFallbackRef.current = null;
    }
  }, []);

  const clearPlayAtTimer = useCallback(() => {
    if (playAtTimerRef.current != null) {
      window.clearTimeout(playAtTimerRef.current);
      playAtTimerRef.current = null;
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    clearTimer();
    clearPlayAtTimer();
    if (crossfadeClearRef.current != null) window.clearTimeout(crossfadeClearRef.current);
    destroyVideo(videoRef.current);
  }, [clearTimer, clearPlayAtTimer]);

  const advance = useCallback(() => {
    const len = itemsRef.current.length;
    if (len === 0) return;
    const next = (indexRef.current + 1) % len;
    indexRef.current = next;
    setIndex(next);
  }, []);

  const scheduleVideoPlay = useCallback(
    (url: string, epochMs: number | null) => {
      const video = videoRef.current;
      if (!video) return;
      // Reload instead of rewinding: assigning currentTime freezes Tizen.
      const needsRewind =
        videoSrcMatches(video, url) &&
        (video.ended || video.currentTime > 0.25);
      if (needsRewind) reloadVideoSource(video, url);
      else primeVideoSrc(video, url);
      clearPlayAtTimer();
      const start = () => {
        playAtTimerRef.current = null;
        void video.play().catch(() => undefined);
      };
      const delay = epochMs == null ? 0 : epochMs - nowServer();
      // A skewed TV clock can put the epoch minutes away; waiting that long is
      // a black screen. Past the lead window the clock is not trustworthy, so
      // start now and let the next item realign.
      if (delay > 16 && delay <= MAX_PLAY_SCHEDULE_MS) {
        playAtTimerRef.current = window.setTimeout(start, delay);
      } else {
        start();
      }
    },
    [clearPlayAtTimer, nowServer],
  );

  const applyConfig = useCallback(
    (data: ScreenCastPublicConfigDto, startIndex: number) => {
      activeConfigRef.current = data;
      itemsRef.current = data.items;
      indexRef.current = startIndex;
      setConfig(data);
      setIndex(startIndex);
      setError('');
      setLoading(false);
    },
    [],
  );

  const clearSync = useCallback(() => {
    waitingGoRef.current = false;
    readyForGoRef.current = false;
    expectedPlaylistRef.current = null;
    pendingConfigRef.current = null;
    pendingGoRef.current = null;
    clearGoFallback();
  }, [clearGoFallback]);

  const applyGo = useCallback(
    (payload: PlayGoPayload, data: ScreenCastPublicConfigDto) => {
      if (payload.playlistId != null && payload.playlistId !== data.playlistId) {
        return;
      }
      const previous = activeConfigRef.current;
      const sameSession =
        payload.syncId === lastGoSyncRef.current &&
        payload.epochMs === epochMsRef.current &&
        configMatches(previous, data);
      clearSync();
      syncIdRef.current = payload.syncId ?? null;
      lastGoSyncRef.current = syncIdRef.current;
      applyClockOffset(payload.serverNow, Date.now());
      localDurationsRef.current = resolveDurations(data.items, undefined, undefined);
      const durations = resolveDurations(
        data.items,
        payload.durationsMs,
        localDurationsRef.current,
      );
      durationsRef.current = durations;
      epochMsRef.current = payload.epochMs;
      if (sameSession) return;

      const position = positionAt(durations, payload.epochMs, nowServer());
      clearPlayAtTimer();
      applyConfig(data, position?.index ?? 0);
      setPlaybackGen((generation) => generation + 1);
    },
    [applyClockOffset, applyConfig, clearPlayAtTimer, clearSync, nowServer],
  );

  const fetchConfig = useCallback((force = false) => {
    if (!force && configRequestRef.current) return configRequestRef.current;

    const controller = typeof AbortController === 'undefined'
      ? null
      : new AbortController();
    let timeout = 0;
    const deadline = new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => {
        controller?.abort();
        reject(new Error('Tiempo de espera agotado'));
      }, CONFIG_NETWORK_TIMEOUT_MS);
    });
    const request = Promise.race([
      api.getScreenCastPublicConfig(screenKey, controller?.signal),
      deadline,
    ]).finally(() => {
      window.clearTimeout(timeout);
      if (configRequestRef.current === request) configRequestRef.current = null;
    });
    configRequestRef.current = request;
    return request;
  }, [screenKey]);

  const emitReady = useCallback(
    (syncId: string | null, playlistId: string | null, durationsMs: number[]) => {
      if (isPreview) return;
      const socket = socketRef.current;
      if (!socket?.connected || !screenKey) return;
      socket.emit('ready', { screenKey, syncId, playlistId, durationsMs });
    },
    [isPreview, screenKey],
  );

  const applyWithoutClock = useCallback((data: ScreenCastPublicConfigDto, ready = true) => {
    clearSync();
    epochMsRef.current = null;
    syncIdRef.current = null;
    lastGoSyncRef.current = null;
    const durations = resolveDurations(data.items, undefined, undefined);
    localDurationsRef.current = durations;
    durationsRef.current = durations;
    applyConfig(data, 0);
    if (ready && !data.empty) emitReady(null, data.playlistId, durations);
  }, [applyConfig, clearSync, emitReady]);

  const refreshConfig = useCallback(async (clock?: PlaylistClock | null) => {
    if (!screenKey) {
      setError('Falta el parámetro id en la URL');
      setLoading(false);
      return false;
    }
    const token = syncTokenRef.current;
    try {
      const data = await fetchConfig();
      if (token !== syncTokenRef.current || waitingGoRef.current) return true;

      const active = activeConfigRef.current;
      const unchanged = configMatches(active, data);
      if (!unchanged && !isPreview) void cacheScreenCastConfig(screenKey, data);
      // New servers identify the playlist that owns an epoch. Legacy join
      // clocks are usable on initial load or when content already matches.
      const matchingClock = clock && (
        clock.playlistId == null
          ? !active || unchanged
          : clock.playlistId === data.playlistId
      );
      if (!data.empty && matchingClock) {
        applyGo(clock, data);
      } else if (!unchanged) {
        applyWithoutClock(data);
      } else if (clock === null && !data.empty) {
        // The first HTTP load can finish before the socket joins. Let the
        // server establish a shared clock once the screen has registered.
        emitReady(null, data.playlistId, durationsRef.current);
      }
      return true;
    } catch (failure) {
      if (token !== syncTokenRef.current || waitingGoRef.current) return false;
      if (
        failure instanceof ApiRequestError &&
        failure.status >= 400 && failure.status < 500 &&
        failure.status !== 408 && failure.status !== 429
      ) {
        activeConfigRef.current = null;
        itemsRef.current = [];
        epochMsRef.current = null;
        setConfig(null);
        setError(failure.message);
        setLoading(false);
        if (!isPreview) void clearCachedScreenCastConfig(screenKey);
        return false;
      }
      if (!activeConfigRef.current && !isPreview) {
        const cached = await readCachedScreenCastConfig(screenKey);
        if (token !== syncTokenRef.current || waitingGoRef.current) return false;
        if (cached && !activeConfigRef.current) applyWithoutClock(cached, false);
      }
      if (!activeConfigRef.current) {
        setError(failure instanceof Error ? failure.message : 'Error al cargar contenido');
        setLoading(false);
      }
      return false;
    }
  }, [applyGo, applyWithoutClock, emitReady, fetchConfig, isPreview, screenKey]);

  const handleSync = useCallback(async (payload: PlaylistSyncPayload) => {
    if (!screenKey) return;

    // A newer server message invalidates any in-flight GET or ready callback.
    const token = ++syncTokenRef.current;
    clearSync();
    applyClockOffset(payload.serverNow, Date.now());
    waitingGoRef.current = true;
    syncIdRef.current = payload.syncId ?? null;
    expectedPlaylistRef.current = payload.playlistId ?? null;

    try {
      const data = await fetchConfig(true);
      if (token !== syncTokenRef.current) return;
      if (payload.playlistId !== undefined && data.playlistId !== payload.playlistId) {
        // A schedule boundary can supersede this event while GET is in flight.
        // Never acknowledge a different playlist with this event's sync ID.
        clearSync();
        void refreshConfig();
        return;
      }
      if (!configMatches(activeConfigRef.current, data) && !isPreview) {
        void cacheScreenCastConfig(screenKey, data);
      }

      if (data.empty || payload.empty) {
        applyWithoutClock(data);
        return;
      }
      if (payload.catchUp) {
        if (payload.epochMs != null) {
          applyGo({
            syncId: payload.syncId ?? undefined,
            playlistId: payload.playlistId ?? undefined,
            epochMs: payload.epochMs,
            durationsMs: payload.durationsMs,
          }, data);
        } else {
          applyWithoutClock(data);
        }
        return;
      }

      pendingConfigRef.current = data;
      const durations = resolveDurations(data.items, undefined, undefined);
      readyForGoRef.current = true;
      goFallbackRef.current = window.setTimeout(() => {
        if (token !== syncTokenRef.current || !waitingGoRef.current) return;
        // A failed barrier cannot indefinitely block a working media origin.
        applyWithoutClock(data);
      }, CLIENT_GO_FALLBACK_MS);
      emitReady(payload.syncId ?? null, data.playlistId, durations);

      const go = pendingGoRef.current;
      if (go) applyGo(go, data);
    } catch (failure) {
      if (token !== syncTokenRef.current) return;
      clearSync();
      if (!activeConfigRef.current) {
        setError(failure instanceof Error ? failure.message : 'Error al cargar contenido');
        setLoading(false);
      }
    }
  }, [
    applyClockOffset,
    applyGo,
    applyWithoutClock,
    clearSync,
    emitReady,
    fetchConfig,
    refreshConfig,
    isPreview,
    screenKey,
  ]);

  useLayoutEffect(() => {
    document.documentElement.classList.add(KIOSK_CLASS);
    const meta = document.querySelector('meta[name="viewport"]');
    const prevViewport = meta?.getAttribute('content') ?? '';
    meta?.setAttribute(
      'content',
      'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover',
    );
    window.scrollTo(0, 0);
    return () => {
      document.documentElement.classList.remove(KIOSK_CLASS);
      if (meta && prevViewport) meta.setAttribute('content', prevViewport);
    };
  }, []);

  useEffect(() => {
    const syncViewport = () => {
      setViewportPortrait(isViewportPortrait());
      setViewportSize({ vw: window.innerWidth, vh: window.innerHeight });
      window.scrollTo(0, 0);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!screenKey) {
      void refreshConfig();
      return;
    }
    let active = true;
    let timer: number;
    const check = async () => {
      const healthy = await refreshConfig();
      if (active) {
        timer = window.setTimeout(check, healthy ? CONFIG_REFRESH_MS : CONFIG_RETRY_MS);
      }
    };
    const recheck = () => {
      if (document.visibilityState === 'visible') void refreshConfig();
    };
    void check();
    window.addEventListener('online', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [refreshConfig, screenKey]);

  useEffect(() => {
    if (isPreview) return;
    return startScreenCastAutoUpdate({
      isVideoPlaying: () => {
        const video = videoRef.current;
        return !!video && !video.paused && !video.ended;
      },
    });
  }, [isPreview]);

  /**
   * The socket has to outlive every re-render of the player. Reading the
   * handlers through a ref keeps the connection effect's dependency list down
   * to the two values that actually identify a connection, so no amount of
   * churn in `config`, `index` or `playbackGen` can ever reach it — a
   * disconnect on every slot change is exactly the storm we are chasing.
   */
  const applyBlackout = useCallback((enabled: boolean) => {
    blackoutRef.current = enabled;
    setBlackout(enabled);
    const video = videoRef.current;
    if (video) {
      try {
        video.muted = true;
        if (enabled) video.pause();
        else if (!video.ended) void video.play().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
    const socket = socketRef.current;
    if (socket?.connected && screenKey) {
      socket.emit('player:blackout-ack', { screenKey, enabled });
    }
  }, [screenKey]);

  const socketHandlersRef = useRef({
    applyClockOffset,
    applyGo,
    applyBlackout,
    clearSync,
    handleSync,
    kioskToast,
    refreshConfig,
  });
  useEffect(() => {
    socketHandlersRef.current = {
      applyClockOffset,
      applyGo,
      applyBlackout,
      clearSync,
      handleSync,
      kioskToast,
      refreshConfig,
    };
  });

  useEffect(() => {
    if (!screenKey || isPreview) return;
    let cancelled = false;
    void initTizenHardware().then((telemetry) => {
      if (cancelled) return;
      telemetryRef.current = telemetry;
      const socket = socketRef.current;
      if (socket?.connected) {
        socket.emit('player:telemetry', { screenKey, ...telemetry });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [screenKey, isPreview]);

  useEffect(() => {
    if (!screenKey || isPreview) return;

    const socket = connectScreenCastSocket(screenKey);
    socketRef.current = socket;

    const joinTimers = new Set<number>();
    const trackTimer = (id: number) => {
      joinTimers.add(id);
      return id;
    };
    const clearJoinTimers = () => {
      for (const id of joinTimers) window.clearTimeout(id);
      joinTimers.clear();
    };

    const emitJoin = (attempt: number) => {
      if (!socket.connected) return;
      const sentAt = Date.now();
      let settled = false;
      const timer = trackTimer(
        window.setTimeout(() => {
          joinTimers.delete(timer);
          if (settled) return;
          settled = true;
          if (attempt < JOIN_RETRY_MAX) {
            socketHandlersRef.current.kioskToast(
              'Reintentando registro…',
              'warn',
            );
            trackTimer(
              window.setTimeout(
                () => emitJoin(attempt + 1),
                JOIN_RETRY_DELAY_MS,
              ),
            );
            return;
          }
          socketHandlersRef.current.kioskToast(
            'Sin registro en el servidor',
            'warn',
          );
        }, JOIN_ACK_TIMEOUT_MS),
      );

      socket.emit(
        'join',
        { screenKey },
        (ack: JoinAck) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          joinTimers.delete(timer);
          if (!ack?.ok) {
            if (attempt < JOIN_RETRY_MAX) {
              socketHandlersRef.current.kioskToast(
                'Reintentando registro…',
                'warn',
              );
              trackTimer(
                window.setTimeout(
                  () => emitJoin(attempt + 1),
                  JOIN_RETRY_DELAY_MS,
                ),
              );
              return;
            }
            socketHandlersRef.current.kioskToast(
              ack?.error?.trim() || 'Sin registro en el servidor',
              'warn',
            );
            return;
          }
          if (socketWasConnectedRef.current) {
            socketHandlersRef.current.kioskToast('Conexión restablecida', 'ok');
          } else {
            socketHandlersRef.current.kioskToast('Pantalla conectada', 'ok');
            socketWasConnectedRef.current = true;
          }
          socketHandlersRef.current.applyClockOffset(ack.serverNow, sentAt);
          void socketHandlersRef.current.refreshConfig(ack.clock ?? null);
          if (typeof ack.blackout === 'boolean') {
            socketHandlersRef.current.applyBlackout(ack.blackout);
          }
          if (telemetryRef.current) {
            socket.emit('player:telemetry', {
              screenKey,
              ...telemetryRef.current,
            });
          }
        },
      );
    };

    socket.on('connect', () => {
      emitJoin(0);
    });

    socket.on('disconnect', () => {
      clearJoinTimers();
      syncTokenRef.current += 1;
      socketHandlersRef.current.clearSync();
      socketHandlersRef.current.kioskToast('Sin sincronización con el servidor', 'warn');
    });

    socket.on('screen:blackout', (payload: { enabled?: boolean }) => {
      if (typeof payload?.enabled !== 'boolean') return;
      socketHandlersRef.current.applyBlackout(payload.enabled);
      socketHandlersRef.current.kioskToast(
        payload.enabled ? 'Modo noche' : 'Modo noche desactivado',
        'ok',
      );
    });

    socket.on('screen:reload', (payload: { hard?: boolean }) => {
      socketHandlersRef.current.kioskToast('Recargando…', 'warn');
      const hard = !!payload?.hard;
      window.setTimeout(() => {
        if (hard) {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('_reload', String(Date.now()));
            window.location.replace(url.toString());
            return;
          } catch {
            /* fall through */
          }
        }
        window.location.reload();
      }, 300);
    });

    socket.on('playlist:sync', (payload: PlaylistSyncPayload) => {
      void socketHandlersRef.current.handleSync(payload ?? {});
    });

    socket.on('playlist:updated', () => {
      void socketHandlersRef.current.refreshConfig();
    });

    socket.on('play:go', (payload: PlayGoPayload) => {
      if (!payload?.epochMs) return;
      if (payload.syncId && syncIdRef.current && payload.syncId !== syncIdRef.current) return;

      if (waitingGoRef.current) {
        if (
          payload.playlistId != null &&
          expectedPlaylistRef.current != null &&
          payload.playlistId !== expectedPlaylistRef.current
        ) return;
        pendingGoRef.current = payload;
        const pending = pendingConfigRef.current;
        if (pending && readyForGoRef.current) {
          socketHandlersRef.current.applyGo(payload, pending);
        }
        return;
      }

      const active = activeConfigRef.current;
      if (active && !active.empty) {
        socketHandlersRef.current.applyGo(payload, active);
      }
    });

    socket.on('play:tick', (payload: PlayGoPayload) => {
      const active = activeConfigRef.current;
      if (!active || !payload?.epochMs || waitingGoRef.current) return;
      if (payload.playlistId != null && payload.playlistId !== active.playlistId) return;
      if (payload.syncId && syncIdRef.current && payload.syncId !== syncIdRef.current) return;

      socketHandlersRef.current.applyClockOffset(payload.serverNow, Date.now());
      if (payload.durationsMs?.length) {
        durationsRef.current = resolveDurations(
          itemsRef.current,
          payload.durationsMs,
          localDurationsRef.current,
        );
      }
      epochMsRef.current = payload.epochMs;
    });

    const sendHeartbeat = () => {
      if (!socket.connected) return;
      const sentAt = Date.now();
      socket.emit(
        'heartbeat',
        {
          screenKey,
          ...(telemetryRef.current
            ? { telemetry: telemetryRef.current }
            : {}),
        },
        (ack: JoinAck) => {
          socketHandlersRef.current.applyClockOffset(ack?.serverNow, sentAt);
          if (typeof ack?.blackout === 'boolean' && ack.blackout !== blackoutRef.current) {
            socketHandlersRef.current.applyBlackout(ack.blackout);
          }
          if (!ack?.clock?.epochMs) return;
          const active = activeConfigRef.current;
          if (
            !active ||
            (ack.clock.playlistId != null && active.playlistId !== ack.clock.playlistId) ||
            (ack.clock.syncId !== syncIdRef.current && !waitingGoRef.current)
          ) {
            void socketHandlersRef.current.refreshConfig(ack.clock);
          }
        },
      );
    };

    sendHeartbeat();
    heartbeatRef.current = window.setInterval(sendHeartbeat, HEARTBEAT_MS);

    return () => {
      clearJoinTimers();
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      socketHandlersRef.current.clearSync();
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [screenKey, isPreview]);

  const emitStatus = useCallback(
    (payload: { index: number; total: number }) => {
      if (isPreview) return;
      const socket = socketRef.current;
      if (!socket?.connected || !screenKey) return;
      const failure = mediaErrorRef.current;
      const holding = videoHoldingRef.current || waitingGoRef.current || failure !== null;
      const video = videoRef.current;
      let mediaTimeMs: number | null = null;
      if (!holding) {
        if (
          videoPlaybackActiveRef.current &&
          video &&
          !video.paused &&
          !video.ended &&
          Number.isFinite(video.currentTime)
        ) {
          mediaTimeMs = Math.round(video.currentTime * 1000);
        } else {
          const item = itemsRef.current[indexRef.current];
          const shownAt = stillShownAtPerfRef.current;
          if (
            item &&
            (item.mediaType === 'image' || item.mediaType === 'gif') &&
            shownAt != null
          ) {
            mediaTimeMs = Math.max(
              0,
              Math.round(
                stillEntryOffsetMsRef.current + (performance.now() - shownAt),
              ),
            );
          }
        }
      }
      socket.emit('status', {
        screenKey,
        index: payload.index,
        total: payload.total,
        ...(failure ? {
          lastError: failure.message,
          lastErrorDetail: {
            itemIndex: failure.itemIndex,
            mediaType: failure.mediaType,
            mediaName: failure.mediaName,
          },
        } : hasShownMediaRef.current ? { lastError: null } : {}),
        mediaTimeMs,
        holding,
      });
    },
    [isPreview, screenKey],
  );

  useEffect(() => {
    if (isPreview || !screenKey) return;
    const id = window.setInterval(() => {
      const items = itemsRef.current;
      if (!items.length) return;
      emitStatus({
        index: indexRef.current,
        total: items.length,
      });
    }, STATUS_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isPreview, screenKey, emitStatus]);

  useEffect(() => {
    if (mediaError || hasShownMediaRef.current) {
      emitStatus({ index: indexRef.current, total: itemsRef.current.length });
    }
  }, [emitStatus, mediaError]);

  const jumpToClock = useCallback(() => {
    const epoch = epochMsRef.current;
    if (epoch == null || itemsRef.current.length === 0) return false;
    const pos = positionAt(durationsRef.current, epoch, nowServer());
    if (!pos) return false;
    if (pos.index !== indexRef.current) {
      indexRef.current = pos.index;
      setIndex(pos.index);
      return true;
    }
    return false;
  }, [nowServer]);

  useEffect(() => {
    clearTimer();
    clearPlayAtTimer();

    const items = itemsRef.current;
    const item = items[index];
    if (!item || !config || config.empty) {
      videoPlaybackActiveRef.current = false;
      setHold(false);
      setVideoCovered(true);
      destroyVideo(videoRef.current);
      emitStatus({ index: 0, total: 0 });
      return;
    }

    const epoch = epochMsRef.current;
    const pos =
      epoch == null ? null : positionAt(durationsRef.current, epoch, nowServer());
    if (pos && pos.index !== index) {
      indexRef.current = pos.index;
      setIndex(pos.index);
      return;
    }
    if (item.mediaType !== 'video') {
      videoPlaybackActiveRef.current = false;
      setHold(false);
      setVideoCovered(true);
      const video = videoRef.current;
      const upcomingVideo = nextVideoItem(items, index);
      if (video && upcomingVideo) {
        preloadVideoSrc(video, mediaSource(upcomingVideo));
      } else {
        pauseVideoQuiet(video);
      }
    }
    if (pos && pos.waitMs > 0 && item.mediaType !== 'video') {
      timerRef.current = window.setTimeout(() => {
        setPlaybackGen((generation) => generation + 1);
      }, pos.waitMs);
      return clearTimer;
    }

    const remainingMs = pos
      ? pos.waitMs + pos.remainingMs
      : Math.max(item.durationMs || 10_000, 1_000);
    const scheduleAdvance = () => {
      clearTimer();
      const epochNow = epochMsRef.current;
      const live = epochNow == null
        ? null
        : positionAt(durationsRef.current, epochNow, nowServer());
      const wait = live ? live.waitMs + live.remainingMs : remainingMs;
      timerRef.current = window.setTimeout(() => {
        if (epochMsRef.current == null) {
          advance();
          return;
        }
        if (jumpToClock()) return;
        timerRef.current = window.setTimeout(() => {
          if (!jumpToClock() && itemsRef.current.length > 1) advance();
        }, 150);
      }, Math.max(40, wait));
    };

    if (item.mediaType !== 'video') {
      stillEntryOffsetMsRef.current = pos?.offsetMs ?? 0;
      scheduleAdvance();
      return clearTimer;
    }

    stillShownAtPerfRef.current = null;
    stillEntryOffsetMsRef.current = 0;
    const video = videoRef.current;
    if (!video) return;

    const url = mediaSource(item);
    const solo = items.length === 1;
    let failed = false;
    let started = false;
    const startedAt = Date.now();
    let lastProgressAt = startedAt;
    let lastTime = 0;
    let retries = 0;
    let lastRetryAt = startedAt;

    const reportFirstFrame = () => {
      if (failed || !videoSrcMatches(video, url) || video.readyState < 2 || video.currentTime <= 0.01) {
        return;
      }
      if (!started) {
        started = true;
        videoPlaybackActiveRef.current = true;
        setVideoCovered(false);
        reportMediaError(null);
      }
    };

    const fail = () => {
      if (failed) return;
      failed = true;
      stallCountRef.current += 1;
      videoPlaybackActiveRef.current = false;
      setHold(true);
      setVideoCovered(true);
      reportMediaError(createMediaError('Video sin datos. Reintentando…', item, index));
      clearPlayAtTimer();
      destroyVideo(video);
      if (solo) {
        clearTimer();
        timerRef.current = window.setTimeout(() => {
          setPlaybackGen((generation) => generation + 1);
        }, CONFIG_RETRY_MS);
      } else if (epochMsRef.current == null) {
        clearTimer();
        timerRef.current = window.setTimeout(advance, 900);
      } else if (!jumpToClock()) {
        scheduleAdvance();
      }
    };

    const onEnded = () => {
      if (failed) return;
      videoPlaybackActiveRef.current = false;
      if (solo) scheduleVideoPlay(url, null);
      else if (epochMsRef.current == null) advance();
      else if (!jumpToClock()) scheduleAdvance();
    };

    video.addEventListener('ended', onEnded);
    video.addEventListener('error', fail);
    video.addEventListener('playing', reportFirstFrame);
    video.addEventListener('timeupdate', reportFirstFrame);
    video.loop = solo;
    setHold(false);
    if (videoSrcMatches(video, url) && !video.paused && !video.ended && video.currentTime > 0.01) {
      reportFirstFrame();
    } else {
      setVideoCovered(true);
      scheduleVideoPlay(url, epoch);
    }

    const watchdog = window.setInterval(() => {
      if (failed || video.ended || playAtTimerRef.current !== null) return;
      const now = Date.now();
      const time = video.currentTime;
      if (time > lastTime + 0.01 || (solo && time < lastTime)) {
        lastProgressAt = now;
        lastTime = time;
        reportFirstFrame();
      }
      if (video.paused && retries < VIDEO_PLAY_RETRY_MAX && now - lastRetryAt > VIDEO_PLAY_RETRY_MS) {
        retries += 1;
        lastRetryAt = now;
        void video.play().catch(() => undefined);
      }
      const limit = started ? VIDEO_STALL_GIVEUP_MS : VIDEO_START_GRACE_MS;
      if (now - lastProgressAt > limit && (!pos || now - startedAt > pos.waitMs + limit)) {
        fail();
        return;
      }
      const durationMs = Number.isFinite(video.duration) ? video.duration * 1_000 : 0;
      if (started && !solo && epoch != null && now - startedAt >
          Math.max(remainingMs, durationMs) + VIDEO_END_GRACE_MS) {
        videoPlaybackActiveRef.current = false;
        pauseVideoQuiet(video);
        if (!jumpToClock()) scheduleAdvance();
      }
    }, VIDEO_WATCHDOG_MS);

    return () => {
      window.clearInterval(watchdog);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', fail);
      video.removeEventListener('playing', reportFirstFrame);
      video.removeEventListener('timeupdate', reportFirstFrame);
      videoPlaybackActiveRef.current = false;
      clearTimer();
      clearPlayAtTimer();
    };
  }, [
    index, config, playbackGen, advance, clearPlayAtTimer, clearTimer,
    emitStatus, jumpToClock, nowServer, reportMediaError, scheduleVideoPlay, setHold,
  ]);

  useEffect(() => {
    if (isPreview) return;
    const id = window.setInterval(() => {
      const epoch = epochMsRef.current;
      if (epoch == null || itemsRef.current.length === 0) return;

      const currentItem = itemsRef.current[indexRef.current];
      if (currentItem?.mediaType === 'video' && videoPlaybackActiveRef.current) {
        const video = videoRef.current;
        // A clip that is genuinely decoding owns its slot and realigns when it
        // ends. A held or abandoned one must never freeze the wall.
        if (video && !video.ended && !video.paused) return;
      }

      const pos = positionAt(durationsRef.current, epoch, nowServer());
      if (!pos) return;
      if (pos.index !== indexRef.current) {
        indexRef.current = pos.index;
        setIndex(pos.index);
        return;
      }

      // Stills/GIFs may re-anchor mid-slot (unlike Tizen video). Keep the
      // advance timer on the shared clock so sisters don't drift between ticks.
      if (
        !currentItem ||
        currentItem.mediaType === 'video' ||
        waitingGoRef.current
      ) {
        return;
      }

      const shownAt = stillShownAtPerfRef.current;
      if (shownAt != null) {
        const localProgress =
          stillEntryOffsetMsRef.current + (performance.now() - shownAt);
        // Same threshold the gateway uses for sibling mediaTime spread.
        if (Math.abs(localProgress - pos.offsetMs) > 1_200) {
          stillEntryOffsetMsRef.current = pos.offsetMs;
          stillShownAtPerfRef.current = performance.now();
          setKenBurnsAnim((prev) => {
            if (!prev) return prev;
            const durationMs = Math.max(currentItem.durationMs || 10_000, 1_000);
            const delayMs = -Math.min(Math.max(0, pos.offsetMs), durationMs);
            if (prev.delayMs === delayMs) return prev;
            return { ...prev, delayMs };
          });
        }
      }

      const wait = Math.max(40, pos.waitMs + pos.remainingMs);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        if (jumpToClock()) return;
        timerRef.current = window.setTimeout(() => {
          if (!jumpToClock()) advance();
        }, 150);
      }, wait);
    }, DRIFT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isPreview, nowServer, config, jumpToClock, advance]);

  useEffect(() => {
    return () => {
      cleanupMedia();
      clearGoFallback();
    };
  }, [cleanupMedia, clearGoFallback]);

  useEffect(() => {
    if (!isDebug) return;
    const id = window.setInterval(() => {
      const video = videoRef.current;
      const items = itemsRef.current;
      const item = items[indexRef.current];
      const epoch = epochMsRef.current;
      const slot = epoch == null
        ? null
        : positionAt(durationsRef.current, epoch, nowServer());
      const source = videoHoldingRef.current ? 'EN ESPERA' : video?.currentSrc ? 'streaming' : '—';
      setDebugLines([
        `build ${screenCastBuildId()}`,
        `ws ${socketRef.current?.connected ? 'ok' : 'CAÍDA'} · sync ${syncIdRef.current?.slice(0, 6) ?? '—'}`,
        `reloj ${Math.round(clockOffsetRef.current)}ms · rtt ${Number.isFinite(bestRttRef.current) ? Math.round(bestRttRef.current) : '—'}ms`,
        `item ${indexRef.current + 1}/${items.length} ${item?.mediaType ?? '—'} · slot ${slot ? (slot.offsetMs / 1000).toFixed(1) + 's' : '—'}`,
        item?.mediaType === 'video'
          ? `video ${source} · ${video?.currentTime.toFixed(1) ?? '—'}s · buf ${video ? bufferedAheadSeconds(video).toFixed(1) : '—'}s · cortes ${stallCountRef.current}`
          : 'video —',
      ]);
    }, DEBUG_HUD_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isDebug, nowServer]);

  const current = config?.items[index];
  const image = current && current.mediaType !== 'video' ? current : null;
  const imageUrl = image ? mediaSource(image) : '';
  const imageKey = image ? `${index}:${imageUrl}:${imageRetry}` : '';
  const nextStill = image ? {
    slideKey: imageKey,
    mediaUrl: imageUrl,
    useCors: isCorsCacheableMediaUrl(imageUrl),
    kenVariant: index % 4,
  } : null;
  const videoVisible = current?.mediaType === 'video' && !videoHolding && !videoCovered;
  const canRenderStill = !!config && !config.empty && !error;
  const stills = [outgoingStill, shownStill, nextStill].filter(
    (item, index, layers): item is StillSlide =>
      item !== null && !layers.slice(index + 1).some((other) => other?.slideKey === item.slideKey),
  );

  useLayoutEffect(() => {
    if (!imageKey) return;
    stillShownAtPerfRef.current = null;
    return () => {
      if (imageRetryTimerRef.current != null) window.clearTimeout(imageRetryTimerRef.current);
      imageRetryTimerRef.current = null;
    };
  }, [imageKey]);

  function showStill(slide: StillSlide) {
    if (!image || slide.slideKey !== imageKey) return;
    const alreadyShown = shownStill?.slideKey === slide.slideKey;
    const previous = alreadyShown ? null : shownStill;
    stillShownAtPerfRef.current = performance.now();
    reportMediaError(null);
    if (alreadyShown) return;

    const durationMs = Math.max(image.durationMs || 10_000, 1_000);
    setKenBurnsAnim(config?.kenBurns ? {
      slideKey: slide.slideKey,
      variant: slide.kenVariant,
      durationMs,
      delayMs: -Math.min(Math.max(0, stillEntryOffsetMsRef.current), durationMs),
    } : null);

    if (crossfadeClearRef.current != null) window.clearTimeout(crossfadeClearRef.current);
    if (previous && config?.crossfade) {
      setOutgoingStill(previous);
      crossfadeClearRef.current = window.setTimeout(() => {
        setOutgoingStill(null);
        crossfadeClearRef.current = null;
      }, IMAGE_CROSSFADE_MS + 80);
    } else {
      setOutgoingStill(null);
    }
    setShownStill(slide);
  }

  function handleImageError(slide: StillSlide) {
    if (!image || slide.slideKey !== imageKey) return;
    reportMediaError(createMediaError('Imagen sin datos. Reintentando…', image, index));
    if (imageRetryTimerRef.current != null) return;
    imageRetryTimerRef.current = window.setTimeout(() => {
      imageRetryTimerRef.current = null;
      setImageRetry((attempt) => attempt + 1);
    }, CONFIG_RETRY_MS);
  }

  return (
    <div className="screen-cast-player fixed inset-0 z-100 overflow-hidden bg-black text-white">
      <div
        className="screen-cast-stage relative overflow-hidden"
        style={stageStyle(
          parseOrientation(config?.orientation), viewportPortrait,
          viewportSize.vw, viewportSize.vh,
        )}
      >
        <video
          ref={videoRef}
          className="pointer-events-none"
          style={{ ...MEDIA_FILL_STYLE, opacity: videoVisible ? 1 : 0 }}
          muted playsInline preload="auto"
        />
        {canRenderStill && stills.map((slide) => {
          const isCurrent = slide.slideKey === imageKey;
          const isShown = slide.slideKey === shownStill?.slideKey;
          const animation = isShown && kenBurnsAnim?.slideKey === slide.slideKey
            ? kenBurnsAnim
            : null;
          return (
            <img
              key={slide.slideKey}
              src={slide.mediaUrl}
              alt=""
              draggable={false}
              crossOrigin={slide.useCors ? 'anonymous' : undefined}
              className={animation
                ? `screen-cast-kenburns screen-cast-kenburns-${animation.variant}`
                : undefined}
              style={{
                ...MEDIA_FILL_STYLE,
                zIndex: isCurrent ? 2 : isShown ? 1 : 0,
                opacity: !videoVisible && (isShown || !isCurrent) ? 1 : 0,
                transition: isCurrent && config?.crossfade && stills.length > 1
                  ? `opacity ${IMAGE_CROSSFADE_MS}ms ease`
                  : undefined,
                ...(!isCurrent && config?.kenBurns && !animation
                  ? { transform: kenBurnsTransform(slide.kenVariant, 1) }
                  : null),
                ...(animation ? {
                  ['--sc-kb-duration' as string]: `${animation.durationMs}ms`,
                  ['--sc-kb-delay' as string]: `${animation.delayMs}ms`,
                } : null),
              }}
              onLoad={isCurrent ? (event) => {
                if (event.currentTarget.naturalWidth > 0) showStill(slide);
                else handleImageError(slide);
              } : undefined}
              onError={isCurrent ? () => handleImageError(slide) : undefined}
            />
          );
        })}
        {error ? (
          <KioskLoader
            title="No se pudo cargar la pantalla"
            hint={`${error}. Reintentando…`}
          />
        ) : config?.empty ? (
          <KioskLoader title="Sin contenido asignado" />
        ) : (loading || (!videoVisible && !shownStill)) ? (
          <KioskLoader hint={mediaError?.message} />
        ) : null}
        {blackout ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-40 bg-black"
          />
        ) : null}
        {isDebug && <KioskDebugHud lines={debugLines} />}
        <KioskToastStack toasts={toasts} />
      </div>
    </div>
  );
}
