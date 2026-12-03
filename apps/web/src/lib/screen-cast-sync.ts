import type { ScreenCastPublicItemDto } from '@mali-one/shared';
import { isCorsCacheableMediaUrl } from '@/lib/screen-cast-offline';

export const CLIENT_GO_FALLBACK_MS = 18_000;
export const DRIFT_INTERVAL_MS = 400;
/** Ignore clock samples with huge RTT — they shift the wall by 1–2s. */
export const MAX_CLOCK_RTT_MS = 400;
/** How often playback is inspected for stalls and overruns. */
export const VIDEO_WATCHDOG_MS = 300;
/** Allow short buffering pauses on a live stream before retrying. */
export const VIDEO_STALL_GIVEUP_MS = 5_000;
/**
 * Opening a decoder is not stalling. Until the first frame lands, playback gets
 * this much slack — dropping a healthy clip that was merely slow to start is
 * far worse than a few seconds of patience.
 */
export const VIDEO_START_GRACE_MS = 15_000;
/** play() can be rejected silently on Tizen; nudge it again after this. */
export const VIDEO_PLAY_RETRY_MS = 700;
export const VIDEO_PLAY_RETRY_MAX = 4;
/** Slack over the timeline slot before playback is considered overrun. */
export const VIDEO_END_GRACE_MS = 2_000;
export type PlaylistClock = {
  playlistId?: string | null;
  syncId: string;
  epochMs: number;
  durationsMs: number[];
};

export type PlaylistSyncPayload = {
  syncId?: string | null;
  playlistId?: string | null;
  empty?: boolean;
  catchUp?: boolean;
  epochMs?: number;
  durationsMs?: number[];
  serverNow?: number;
};

export type PlayGoPayload = {
  syncId?: string;
  playlistId?: string | null;
  epochMs: number;
  durationsMs?: number[];
  serverNow?: number;
};

/** Offset so Date.now() + offset ≈ server time. Uses mid-RTT. */
export function clockOffsetFromAck(
  serverNow: number,
  sentAt: number,
  receivedAt: number,
): number {
  const localMid = (sentAt + receivedAt) / 2;
  return serverNow - localMid;
}

export type ClockSample = { offsetMs: number; rttMs: number };

/**
 * Offset plus the round trip it came from, so the caller can keep the best
 * reading instead of discarding every slow one.
 */
export function clockSample(
  serverNow: number | undefined,
  sentAt: number,
  receivedAt: number = Date.now(),
): ClockSample | null {
  if (!serverNow) return null;
  const rttMs = receivedAt - sentAt;
  if (rttMs < 0) return null;
  return { offsetMs: clockOffsetFromAck(serverNow, sentAt, receivedAt), rttMs };
}

export function resolveDurations(
  items: ScreenCastPublicItemDto[],
  canonical: number[] | undefined,
  fallback: number[] | undefined,
): number[] {
  return items.map((item, i) => {
    const candidates = [
      canonical?.[i],
      fallback?.[i],
      item.durationMs,
    ].filter(
      (value): value is number =>
        Number.isFinite(value) && (value as number) > 0,
    );
    if (candidates.length === 0) return 10_000;
    return Math.max(...candidates);
  });
}

export type TimelinePos = {
  index: number;
  offsetMs: number;
  remainingMs: number;
  waitMs: number;
};

export function positionAt(
  durationsMs: number[],
  epochMs: number,
  nowMs: number,
): TimelinePos | null {
  if (durationsMs.length === 0) return null;
  if (nowMs < epochMs) {
    const first = durationsMs[0] || 10_000;
    return {
      index: 0,
      offsetMs: 0,
      remainingMs: first,
      waitMs: epochMs - nowMs,
    };
  }
  const cycle = durationsMs.reduce((sum, d) => sum + Math.max(0, d), 0);
  if (cycle <= 0) {
    return { index: 0, offsetMs: 0, remainingMs: 10_000, waitMs: 0 };
  }
  let t = (nowMs - epochMs) % cycle;
  for (let i = 0; i < durationsMs.length; i++) {
    const d = Math.max(1, durationsMs[i] || 10_000);
    if (t < d) {
      return {
        index: i,
        offsetMs: t,
        remainingMs: d - t,
        waitMs: 0,
      };
    }
    t -= d;
  }
  return { index: 0, offsetMs: 0, remainingMs: durationsMs[0] || 10_000, waitMs: 0 };
}

export function videoSrcMatches(
  video: HTMLVideoElement,
  url: string,
): boolean {
  const attr = video.getAttribute('src') || '';
  const src = video.currentSrc || video.src || '';
  return attr === url || src === url;
}

export function prepareKioskVideo(video: HTMLVideoElement) {
  video.muted = true;
  video.defaultMuted = true;
  video.autoplay = false;
  video.controls = false;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.disablePictureInPicture = true;
}

/** Seconds of contiguous data decoded ahead of the playhead. */
export function bufferedAheadSeconds(video: HTMLVideoElement): number {
  try {
    const t = video.currentTime || 0;
    const ranges = video.buffered;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= t + 0.15 && ranges.end(i) > t) {
        return ranges.end(i) - t;
      }
    }
  } catch {
    // Tizen throws on buffered before metadata lands
  }
  return 0;
}

export function primeVideoSrc(video: HTMLVideoElement, url: string) {
  prepareKioskVideo(video);
  // blob: URLs are already local — crossOrigin would only break the load.
  if (!url.startsWith('blob:') && isCorsCacheableMediaUrl(url)) {
    video.crossOrigin = 'anonymous';
  } else {
    video.removeAttribute('crossorigin');
  }
  if (!videoSrcMatches(video, url)) {
    video.src = url;
  }
}

/**
 * Reload src to return to t=0. Never assign currentTime — Tizen/WebKit freeze.
 */
export function reloadVideoSource(video: HTMLVideoElement, url: string) {
  try {
    video.pause();
  } catch {
    // Tizen
  }
  video.removeAttribute('src');
  try {
    video.load();
  } catch {
    // Tizen
  }
  video.src = url;
}

/**
 * Load the next clip while a still is visible. Rewind by reloading because
 * assigning currentTime freezes the Tizen/WebKit player used by the kiosks.
 */
export function preloadVideoSrc(video: HTMLVideoElement, url: string) {
  const needsRewind =
    videoSrcMatches(video, url) &&
    (video.ended || video.currentTime > 0.25);
  if (needsRewind) {
    prepareKioskVideo(video);
    reloadVideoSource(video, url);
  } else {
    primeVideoSrc(video, url);
  }
  try {
    video.pause();
  } catch {
    // Tizen
  }
}

/** First video after the current slot, wrapping around the cyclic playlist. */
export function nextVideoItem(
  items: ScreenCastPublicItemDto[],
  currentIndex: number,
): ScreenCastPublicItemDto | null {
  for (let offset = 1; offset <= items.length; offset += 1) {
    const item = items[(currentIndex + offset) % items.length];
    if (item?.mediaType === 'video') return item;
  }
  return null;
}
