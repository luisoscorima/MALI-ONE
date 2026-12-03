import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger, OnModuleDestroy } from '@nestjs/common';
import type { ScreenCastPlaybackErrorDto } from '@mali-one/shared';
import { randomUUID } from 'crypto';
import { Namespace, Server, Socket } from 'socket.io';
import { Public } from '../../core/guards/public.decorator';
import { ScreenCastService } from './screen-cast.service';

/**
 * Upper bound for a slow screen to report ready. Videos download in the
 * background now, so this only covers buffering the first item.
 */
const BARRIER_MS = 12_000;
/** Lead after every screen is buffered so both can schedule play() before epoch. */
const EPOCH_LEAD_MS = 1_000;
const TICK_MS = 5_000;
/**
 * A burst of admin writes (reorder, then patch, then patch) must produce a
 * single restart, not one per request.
 */
const RESTART_COALESCE_MS = 2_500;
/**
 * A kiosk that drops and comes back within this window never left as far as
 * the wall is concerned: it must not collapse the barrier for the screens that
 * are still playing. Kept above BARRIER_MS so a live session always waits for
 * the barrier instead of finishing the moment one screen blinks.
 */
const OFFLINE_GRACE_MS = 15_000;
/**
 * The Tizen 6.1 browser blocks its JS thread for many seconds while decoding
 * and while pulling a video over a slow link, so a tight pong deadline reads a
 * busy screen as a dead one. play:tick already puts a frame on the wire every
 * 5s, so idle proxies are not a concern; only genuine outages are.
 */
const PING_INTERVAL_MS = 20_000;
const PING_TIMEOUT_MS = 45_000;
/**
 * Admin "online" grace when the WS map is briefly empty (reconnect race) but
 * the screen still heartbeated recently. Three player heartbeats (30s each).
 */
const ONLINE_SEEN_MS = 90_000;
/** Status older than this is ignored by the relative-desync watchdog. */
const PLAYBACK_FRESH_MS = 15_000;
/** Give the player two regular status intervals to recover before alerting. */
const PLAYBACK_ERROR_CONFIRM_MS = 4_000;
/** Sibling mediaTime delta that counts as a desync sample. */
const DESYNC_MEDIA_MS = 1_200;
/** Consecutive tick evaluations required before auto catch-up. */
const DESYNC_STREAK_NEEDED = 3;
/** Minimum gap between auto catch-ups for the same playlist. */
const DESYNC_COOLDOWN_MS = 4 * 60_000;

type PlaybackStatus = {
  index: number;
  total: number;
  failure: {
    message: string;
    item: Omit<ScreenCastPlaybackErrorDto, 'since'>;
    since: number;
    reportedAt: number;
  } | null;
  mediaTimeMs: number | null;
  holding: boolean;
  updatedAt: number;
};

function errorItem(detail: unknown): Omit<ScreenCastPlaybackErrorDto, 'since'> {
  const item = detail && typeof detail === 'object'
    ? detail as Record<string, unknown>
    : {};
  const name = typeof item.mediaName === 'string' ? item.mediaName : '';
  const mediaName = name.split(/[?#]/, 1)[0]?.split(/[/\\]/).pop()
    ?.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 160) || null;
  return {
    itemIndex: typeof item.itemIndex === 'number' && Number.isSafeInteger(item.itemIndex) &&
      item.itemIndex >= 0 ? item.itemIndex : null,
    mediaType: item.mediaType === 'image' || item.mediaType === 'gif' ||
      item.mediaType === 'video' ? item.mediaType : null,
    mediaName,
  };
}

type PlaylistClock = {
  syncId: string;
  epochMs: number;
  durationsMs: number[];
  /** Content fingerprint this clock was started for. */
  signature: string | null;
};

type SyncSession = {
  playlistId: string;
  syncId: string;
  signature: string | null;
  /** Every screen assigned to the playlist, connected or not. */
  members: Set<string>;
  pending: Set<string>;
  ready: Set<string>;
  durations: number[] | null;
  done: boolean;
  timer: ReturnType<typeof setTimeout> | null;
};

function isAllowedSocketOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
    if (hostname === 'mali.pe' || hostname.endsWith('.mali.pe')) return true;
    const appUrl = process.env.APP_URL?.replace(/\/$/, '');
    if (appUrl && origin.replace(/\/$/, '') === appUrl) return true;
    const extra = process.env.CORS_ORIGINS?.split(',') ?? [];
    for (const raw of extra) {
      const allowed = raw.trim().replace(/\/$/, '');
      if (allowed && origin.replace(/\/$/, '') === allowed) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function mergeDurations(a: number[] | null, b: number[]): number[] {
  if (!a || a.length === 0) return b;
  const len = Math.max(a.length, b.length);
  const out: number[] = [];
  for (let i = 0; i < len; i++) {
    out.push(Math.max(a[i] ?? 0, b[i] ?? 0));
  }
  return out;
}

/**
 * Spread between sibling media clocks. When the slot duration is known, treat
 * the timeline as circular so a loop wrap (59s vs 0.2s) is not a false desync.
 */
function mediaTimeSpreadMs(times: number[], slotMs: number): number {
  if (times.length < 2) return 0;
  const min = Math.min(...times);
  const max = Math.max(...times);
  const linear = max - min;
  if (!(slotMs > 0) || linear <= slotMs / 2) return linear;
  // Points hug both ends of the loop: measure the complementary gap.
  return slotMs - linear;
}

const MAX_LOCAL_URLS = 64;
const MAX_LOCAL_URL_LEN = 2048;

function sanitizeLocalUrls(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const url = value.trim();
    if (!url || url.length > MAX_LOCAL_URL_LEN || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= MAX_LOCAL_URLS) break;
  }
  return out;
}

function sameUrlSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((url) => set.has(url));
}

@Public()
@WebSocketGateway({
  namespace: '/screen-cast',
  path: '/socket.io',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      callback(null, isAllowedSocketOrigin(origin));
    },
    credentials: true,
  },
  transports: ['websocket'],
  // The kiosk connects with upgrade:false, so there is nothing to negotiate.
  allowUpgrades: false,
  allowEIO3: true,
  pingInterval: PING_INTERVAL_MS,
  pingTimeout: PING_TIMEOUT_MS,
  // Compression buys nothing on these tiny JSON frames and costs CPU per screen.
  perMessageDeflate: false,
})
export class ScreenCastGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(ScreenCastGateway.name);
  /** Live player sockets per screenKey (excludes preview tabs). */
  private readonly connections = new Map<string, Set<string>>();
  /** Last playback status reported by each screen. */
  private readonly playback = new Map<string, PlaybackStatus>();
  private readonly playlistByScreen = new Map<string, string>();
  private readonly assignments = new Map<string, Promise<string | null>>();
  private readonly clocks = new Map<string, PlaylistClock>();
  private readonly sessions = new Map<string, SyncSession>();
  /** Screens whose disconnect is still inside the reconnect grace window. */
  private readonly offlineTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  /** Pending coalesced restarts, keyed by playlist. */
  private readonly restartTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  /** Original media URLs each screen has fully downloaded. */
  private readonly localUrlsByScreen = new Map<string, Set<string>>();
  /** Intersection of connected screens' local sets, per playlist. */
  private readonly playableByPlaylist = new Map<string, string[]>();
  /** Sustained desync sample count per playlist. */
  private readonly desyncStreak = new Map<string, number>();
  /** Earliest time an auto catch-up may fire again for a playlist. */
  private readonly desyncCooldownUntil = new Map<string, number>();
  /** Playlists currently running an auto catch-up. */
  private readonly desyncInFlight = new Set<string>();
  /** Live bridge sockets per bridgeId. */
  private readonly bridgeConnections = new Map<string, Set<string>>();
  private readonly tickTimer: ReturnType<typeof setInterval>;

  /**
   * With `namespace: '/screen-cast'`, Nest injects the Namespace (not the root
   * Server). `namespace.sockets` is already the Map<id, Socket>.
   */
  @WebSocketServer()
  server!: Namespace;

  constructor(private readonly service: ScreenCastService) {
    this.tickTimer = setInterval(() => {
      this.broadcastTicks();
      void this.checkPlaylistDesync();
    }, TICK_MS);
  }

  onModuleDestroy() {
    clearInterval(this.tickTimer);
    for (const session of this.sessions.values()) {
      if (session.timer) clearTimeout(session.timer);
    }
    for (const timer of this.offlineTimers.values()) clearTimeout(timer);
    for (const timer of this.restartTimers.values()) clearTimeout(timer);
    this.sessions.clear();
    this.offlineTimers.clear();
    this.restartTimers.clear();
    this.desyncStreak.clear();
    this.desyncCooldownUntil.clear();
    this.desyncInFlight.clear();
  }

  handleConnection(client: Socket) {
    const transport = client.conn?.transport?.name ?? 'unknown';
    this.logger.debug(`WS connected: ${client.id} transport=${transport}`);
    // Players send auth.screenKey on connect. Register presence immediately so
    // the admin badge does not wait for the join round-trip (or a failed join).
    const authKey = this.screenKeyFromAuth(client);
    if (authKey) {
      client.data.screenKey = authKey;
      this.addConnection(authKey, client.id);
    }
    // Bridges authenticate with bridgeId + bridgeSecret (never screenKey).
    void this.tryRegisterBridge(client);
    // engine.io reports why the socket really went away ("ping timeout",
    // "transport close", "transport error"...). Without it every drop looks
    // the same in the logs and a proxy problem is indistinguishable from a
    // screen that stopped answering pings.
    client.conn?.on('close', (reason: string, description?: unknown) => {
      const key = (client.data.screenKey as string | undefined) ?? '-';
      const bridgeId = (client.data.bridgeId as string | undefined) ?? '-';
      const detail =
        description instanceof Error ? ` detail=${description.message}` : '';
      this.logger.debug(
        `WS closed: ${client.id} screen=${key} bridge=${bridgeId} reason=${reason}${detail}`,
      );
    });
  }

  handleDisconnect(client: Socket) {
    const key = client.data.screenKey as string | undefined;
    if (key) {
      this.removeConnection(key, client.id);
      this.scheduleOffline(key);
    }
    const bridgeId = client.data.bridgeId as string | undefined;
    if (bridgeId) {
      this.removeBridgeConnection(bridgeId, client.id);
    }
  }

  @SubscribeMessage('join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { screenKey?: string; localUrls?: string[] } | string,
  ) {
    const screenKey =
      typeof body === 'string' ? body : body?.screenKey?.trim() ?? '';
    if (!screenKey) {
      return { ok: false, error: 'screenKey requerido' };
    }
    const key = screenKey.toLowerCase();
    const previous = client.data.screenKey as string | undefined;
    if (previous && previous !== key) {
      this.removeConnection(previous, client.id);
      await client.leave(this.room(previous));
    }
    client.data.screenKey = key;
    this.addConnection(key, client.id);
    await client.join(this.room(key));

    await this.refreshScreenAssignment(key, client);
    await this.service.recordHeartbeat(key);
    const playlistId = (client.data.playlistId as string | null | undefined) ?? null;
    if (typeof body !== 'string') {
      this.recordLocalUrls(key, body?.localUrls, playlistId);
    }

    // A screen that comes back while its group is still buffering has to
    // rejoin that barrier, otherwise it is left out of the count and gets a
    // play:go it never prepared for.
    const liveSession = playlistId ? this.sessions.get(playlistId) : undefined;
    const midBarrier =
      !!liveSession &&
      !liveSession.done;
    this.rejoinLiveSession(client, key, playlistId);

    // Wall already has a clock and no open barrier: catch this screen up onto
    // the shared epoch without restarting siblings.
    if (playlistId && this.clocks.has(playlistId) && !midBarrier) {
      this.emitCatchUp(key, playlistId);
    }

    const blackout = await this.service.getBlackoutDesired(key);
    // Re-apply soft night mode after reconnect without waiting for admin.
    client.emit('screen:blackout', { enabled: blackout });

    return {
      ok: true,
      screenKey: key,
      playlistId,
      serverNow: Date.now(),
      // Mid-barrier the finished clock is stale relative to the open session;
      // rejoinLiveSession already sent playlist:sync for that syncId.
      clock: midBarrier ? null : this.publicClock(playlistId),
      playableUrls: this.playableUrls(playlistId),
      blackout,
    };
  }

  @SubscribeMessage('heartbeat')
  async handleHeartbeat(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body:
      | {
          screenKey?: string;
          localUrls?: string[];
          telemetry?: {
            model?: string | null;
            firmware?: string | null;
            ip?: string | null;
            mac?: string | null;
            isTizenShell?: boolean;
          };
        }
      | string,
  ) {
    const screenKey =
      typeof body === 'string' ? body : body?.screenKey?.trim() ?? '';
    if (!screenKey) {
      return { ok: false, serverNow: Date.now() };
    }
    const key = screenKey.toLowerCase();
    if (client.data.screenKey && client.data.screenKey !== key) {
      return { ok: false, serverNow: Date.now() };
    }
    client.data.screenKey = key;
    this.addConnection(key, client.id);
    if (!client.rooms.has(this.room(key))) {
      await client.join(this.room(key));
    }
    const result = await this.service.recordHeartbeat(key);
    const previous = (client.data.playlistId as string | null | undefined) ?? null;
    const playlistId = await this.refreshScreenAssignment(key, client);
    if (playlistId !== previous && !this.rejoinLiveSession(client, key, playlistId)) {
      this.emitCatchUp(key, playlistId);
    }
    if (typeof body !== 'string') {
      this.recordLocalUrls(key, body?.localUrls, playlistId);
      if (body?.telemetry) {
        await this.service.recordTelemetry(key, body.telemetry);
      }
    }
    return {
      ...result,
      playlistId,
      serverNow: Date.now(),
      clock: playlistId && this.sessions.has(playlistId) ? null : this.publicClock(playlistId),
      playableUrls: this.playableUrls(playlistId),
      blackout: await this.service.getBlackoutDesired(key),
    };
  }

  @SubscribeMessage('player:telemetry')
  async handlePlayerTelemetry(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      screenKey?: string;
      model?: string | null;
      firmware?: string | null;
      ip?: string | null;
      mac?: string | null;
      isTizenShell?: boolean;
    },
  ) {
    const key =
      body?.screenKey?.trim().toLowerCase() ||
      (client.data.screenKey as string | undefined);
    if (!key) return { ok: false };
    await this.service.recordTelemetry(key, body);
    return { ok: true };
  }

  @SubscribeMessage('player:blackout-ack')
  async handleBlackoutAck(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { screenKey?: string; enabled?: boolean },
  ) {
    const key =
      body?.screenKey?.trim().toLowerCase() ||
      (client.data.screenKey as string | undefined);
    if (!key || typeof body?.enabled !== 'boolean') return { ok: false };
    await this.service.ackBlackout(key, body.enabled);
    return { ok: true };
  }

  @SubscribeMessage('bridge:heartbeat')
  async handleBridgeHeartbeat(@ConnectedSocket() client: Socket) {
    const bridgeId = client.data.bridgeId as string | undefined;
    if (!bridgeId) return { ok: false };
    await this.service.touchBridge(bridgeId);
    return { ok: true, serverNow: Date.now() };
  }

  @SubscribeMessage('bridge:power-ack')
  async handleBridgePowerAck(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      monitorId?: string;
      action?: 'ON' | 'OFF';
      result?: 'SENT' | 'FAILED' | 'TOKEN_REQUIRED';
      detail?: string;
    },
  ) {
    if (!client.data.bridgeId) return { ok: false };
    if (!body?.monitorId || !body.action || !body.result) {
      return { ok: false };
    }
    const applied = await this.service.applyPowerAck({
      monitorId: body.monitorId,
      action: body.action,
      result: body.result,
      detail: body.detail,
    });
    return { ok: true, ...applied };
  }

  @SubscribeMessage('bridge:pair-ack')
  async handleBridgePairAck(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      monitorId?: string;
      status?: 'PAIRED' | 'TIMEOUT' | 'FAILED';
      token?: string;
    },
  ) {
    if (!client.data.bridgeId) return { ok: false };
    if (!body?.monitorId || !body.status) return { ok: false };
    return this.service.applyPairAck({
      monitorId: body.monitorId,
      status: body.status,
      token: body.token,
    });
  }

  async emitBlackout(screenKey: string, enabled: boolean) {
    const key = screenKey.trim().toLowerCase();
    this.server.to(this.room(key)).emit('screen:blackout', { enabled });
  }

  async emitReload(screenKey: string, hard?: boolean) {
    const key = screenKey.trim().toLowerCase();
    this.server.to(this.room(key)).emit('screen:reload', { hard: !!hard });
  }

  isBridgeOnline(bridgeId: string): boolean {
    const set = this.bridgeConnections.get(bridgeId);
    return !!set && set.size > 0;
  }

  emitPowerToBridge(
    bridgeId: string,
    payload: {
      monitorId: string;
      action: 'ON' | 'OFF';
      mac: string | null;
      ip: string | null;
      protocol: string;
      token?: string;
    },
  ): boolean {
    if (!this.isBridgeOnline(bridgeId)) return false;
    this.server.to(this.bridgeRoom(bridgeId)).emit('screen:power', payload);
    return true;
  }

  emitPairTv(
    bridgeId: string,
    payload: {
      monitorId: string;
      ip: string;
      mac: string | null;
      timeoutMs: number;
    },
  ): boolean {
    if (!this.isBridgeOnline(bridgeId)) return false;
    this.server.to(this.bridgeRoom(bridgeId)).emit('bridge:pair-tv', payload);
    return true;
  }

  private async tryRegisterBridge(client: Socket) {
    const auth = client.handshake?.auth as
      | { bridgeId?: unknown; bridgeSecret?: unknown }
      | undefined;
    const bridgeId =
      typeof auth?.bridgeId === 'string' ? auth.bridgeId.trim() : '';
    const bridgeSecret =
      typeof auth?.bridgeSecret === 'string' ? auth.bridgeSecret : '';
    if (!bridgeId || !bridgeSecret) return;
    const bridge = await this.service.authenticateBridge(bridgeId, bridgeSecret);
    if (!bridge) {
      this.logger.warn(`Bridge auth failed: ${bridgeId}`);
      client.disconnect(true);
      return;
    }
    client.data.bridgeId = bridge.id;
    this.addBridgeConnection(bridge.id, client.id);
    await client.join(this.bridgeRoom(bridge.id));
    this.logger.log(`Bridge online: ${bridge.id} (${bridge.name})`);
  }

  private addBridgeConnection(bridgeId: string, socketId: string) {
    let set = this.bridgeConnections.get(bridgeId);
    if (!set) {
      set = new Set();
      this.bridgeConnections.set(bridgeId, set);
    }
    set.add(socketId);
  }

  private removeBridgeConnection(bridgeId: string, socketId: string) {
    const set = this.bridgeConnections.get(bridgeId);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) this.bridgeConnections.delete(bridgeId);
  }

  private bridgeRoom(bridgeId: string) {
    return `bridge:${bridgeId}`;
  }

  @SubscribeMessage('status')
  handleStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      screenKey?: string;
      index?: number;
      total?: number;
      lastError?: string | null;
      lastErrorDetail?: unknown;
      mediaTimeMs?: number | null;
      holding?: boolean;
    },
  ) {
    const key = client.data.screenKey as string | undefined;
    const reportedKey = typeof body?.screenKey === 'string'
      ? body.screenKey.trim().toLowerCase()
      : '';
    if (!key || (reportedKey && reportedKey !== key)) return { ok: false };
    const index = Number(body?.index);
    const total = Number(body?.total);
    const mediaRaw = body?.mediaTimeMs;
    const mediaTimeMs =
      mediaRaw == null || mediaRaw === undefined
        ? null
        : Number.isFinite(Number(mediaRaw))
          ? Math.max(0, Math.round(Number(mediaRaw)))
          : null;
    const previous = this.playback.get(key);
    const now = Date.now();
    const holding = body?.holding === true;
    const madeProgress = Number.isSafeInteger(index) && Number.isSafeInteger(total) &&
      index >= 0 && index < total && !holding && mediaTimeMs !== null && mediaTimeMs > 0 &&
      (previous?.index !== index || mediaTimeMs > (previous.mediaTimeMs ?? 0));
    let failure = previous?.index === index ? previous.failure : null;
    if (body?.lastError === null || (body?.lastError === undefined && madeProgress)) {
      failure = null;
    } else if (typeof body?.lastError === 'string' && client.data.playlistId) {
      const message = body.lastError.trim().slice(0, 256);
      const item = errorItem(body.lastErrorDetail);
      // A player can still report the previous item's failure while loading the next.
      if (item.itemIndex !== null && item.itemIndex !== index) {
        failure = null;
      } else if (message) {
        const since = failure?.message === message &&
          now - failure.reportedAt <= PLAYBACK_FRESH_MS &&
          failure.item.itemIndex === item.itemIndex &&
          failure.item.mediaType === item.mediaType &&
          failure.item.mediaName === item.mediaName ? failure.since : now;
        failure = { message, item, since, reportedAt: now };
      }
    }
    this.playback.set(key, {
      index: Number.isFinite(index) ? index : 0,
      total: Number.isFinite(total) ? total : 0,
      failure,
      mediaTimeMs,
      holding,
      updatedAt: now,
    });
    return { ok: true };
  }

  @SubscribeMessage('ready')
  async handleReady(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      screenKey?: string;
      syncId?: string | null;
      playlistId?: string | null;
      durationsMs?: number[];
      localUrls?: string[];
    },
  ) {
    const key = client.data.screenKey as string | undefined;
    const playlistId = client.data.playlistId as string | null | undefined;
    if (
      !key ||
      !playlistId ||
      this.playlistByScreen.get(key) !== playlistId ||
      (body?.screenKey && body.screenKey.trim().toLowerCase() !== key) ||
      (body?.playlistId && body.playlistId.trim() !== playlistId)
    ) {
      return { ok: false };
    }

    // A ready message belongs to the server's current assignment and clock.
    // Late acknowledgements must have no side effects, including local URLs.
    const session = this.sessions.get(playlistId);
    const clock = this.clocks.get(playlistId);
    if (session && !session.done) {
      if (!session.members.has(key) || body?.syncId !== session.syncId) {
        return { ok: false };
      }
    } else if (body?.syncId && body.syncId !== clock?.syncId) {
      return { ok: false };
    }

    this.recordLocalUrls(key, body?.localUrls, playlistId);
    const durations = Array.isArray(body?.durationsMs)
      ? body.durationsMs.map((n) =>
          Number.isFinite(n) && n > 0 ? n : 0,
        )
      : [];

    if (session && !session.done) {
      session.ready.add(key);
      if (durations.length) {
        session.durations = mergeDurations(session.durations, durations);
      }
      if (this.allPendingReady(session)) this.finishSession(session, 'ready');
      return { ok: true };
    }

    let liveClock = clock;
    if (!liveClock || liveClock.signature === null) {
      const signature = await this.service.getPlaylistSignature(playlistId);
      // The assignment may have changed while the fingerprint query was in
      // flight. Never install a clock for a playlist the socket already left.
      if (this.playlistByScreen.get(key) !== playlistId) return { ok: false };
      liveClock = this.clocks.get(playlistId);
      if (!liveClock) {
        liveClock = {
          syncId: randomUUID(),
          epochMs: Date.now(),
          durationsMs: durations,
          signature,
        };
        this.clocks.set(playlistId, liveClock);
      } else if (liveClock.signature === null && signature !== null) {
        liveClock.signature = signature;
      }
    }
    if (durations.length && liveClock.durationsMs.length === 0) {
      liveClock.durationsMs = durations;
    }
    // Do not emit play:go here — that restarts every screen that reports
    // ready (reconnect, heartbeat race) and causes mid-video seeks.
    return { ok: true };
  }

  @SubscribeMessage('local')
  handleLocal(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { screenKey?: string; localUrls?: string[] },
  ) {
    const key = (
      body?.screenKey?.trim() ||
      (client.data.screenKey as string | undefined) ||
      ''
    ).toLowerCase();
    if (!key) return { ok: false };
    const playlistId =
      (client.data.playlistId as string | undefined) ||
      this.playlistByScreen.get(key) ||
      null;
    this.recordLocalUrls(key, body?.localUrls, playlistId);
    return { ok: true, playableUrls: this.playableUrls(playlistId) };
  }

  isScreenConnected(screenKey: string): boolean {
    const set = this.connections.get(screenKey.trim().toLowerCase());
    return !!set && set.size > 0;
  }

  /**
   * Admin presence: live socket, or a recent heartbeat while the WS map is
   * briefly empty during reconnect.
   */
  isScreenOnline(
    screenKey: string,
    lastSeenAt?: string | Date | null,
  ): boolean {
    if (this.isScreenConnected(screenKey)) return true;
    if (lastSeenAt == null) return false;
    const seenMs =
      typeof lastSeenAt === 'string'
        ? Date.parse(lastSeenAt)
        : lastSeenAt.getTime();
    if (!Number.isFinite(seenMs)) return false;
    return Date.now() - seenMs < ONLINE_SEEN_MS;
  }

  private screenKeyFromAuth(client: Socket): string | null {
    const raw = (client.handshake?.auth as { screenKey?: unknown } | undefined)
      ?.screenKey;
    if (typeof raw !== 'string') return null;
    const key = raw.trim().toLowerCase();
    return key || null;
  }

  getPlaybackStatus(screenKey: string): {
    index: number | null;
    total: number | null;
    lastError: string | null;
    lastErrorDetail: ScreenCastPlaybackErrorDto | null;
  } | null {
    const row = this.playback.get(screenKey.trim().toLowerCase());
    if (!row) return null;
    const now = Date.now();
    if (now - row.updatedAt > 120_000) return null;
    const { failure } = row;
    const activeFailure = failure && now - failure.reportedAt <= PLAYBACK_FRESH_MS &&
      failure.reportedAt - failure.since >= PLAYBACK_ERROR_CONFIRM_MS ? failure : null;
    return {
      index: row.index,
      total: row.total,
      lastError: activeFailure?.message ?? null,
      lastErrorDetail: activeFailure ? {
        ...activeFailure.item,
        since: new Date(activeFailure.since).toISOString(),
      } : null,
    };
  }

  forgetPlaybackStatus(screenKey: string) {
    this.playback.delete(screenKey);
  }

  /**
   * Re-sync each playlist group that intersects these screens.
   *
   * Restarting the wall is destructive: every screen drops what it is playing,
   * re-fetches and re-buffers. So it only happens when the playlist content
   * actually changed, or when an operator explicitly forces it. Repeated calls
   * that change nothing are a no-op — the screens already share the clock, and
   * play:tick keeps them on it.
   */
  async restartSync(
    screenKeys: string[],
    options: {
      force?: boolean;
      /** Re-anchor screens to the running clock instead of doing nothing. */
      catchUpWhenUnchanged?: boolean;
      reason?: string;
    } = {},
  ) {
    const unique = [
      ...new Set(
        screenKeys.map((k) => k.trim().toLowerCase()).filter(Boolean),
      ),
    ];
    if (unique.length === 0) return;

    const map = await this.service.getScreenPlaylistMap(unique);
    const playlistIds = new Set<string>();
    for (const key of unique) {
      const playlistId = map.get(key) ?? null;
      if (!playlistId || (
        this.isScreenConnected(key) &&
        playlistId !== this.playlistByScreen.get(key)
      )) {
        await this.catchUpScreen(key);
      }
      if (playlistId) playlistIds.add(playlistId);
    }

    const reason = options.reason ?? 'unknown';
    for (const playlistId of playlistIds) {
      const signature = await this.service.getPlaylistSignature(playlistId);
      const clock = this.clocks.get(playlistId);
      // An unknown fingerprint (no clock yet, or a clock improvised from a
      // `ready` before any session ran) always counts as changed.
      const unchanged =
        !options.force &&
        !!clock &&
        clock.signature !== null &&
        signature !== null &&
        clock.signature === signature;
      if (unchanged) {
        this.logger.log(
          `sync sin cambios playlist=${playlistId} reason=${reason} — se mantiene el reloj`,
        );
        this.server.to(this.playlistRoom(playlistId)).emit('playlist:updated');
        if (options.catchUpWhenUnchanged && clock) {
          this.server.to(this.playlistRoom(playlistId)).emit('playlist:sync', {
            syncId: clock.syncId,
            playlistId,
            catchUp: true,
            epochMs: clock.epochMs,
            durationsMs: clock.durationsMs,
            playableUrls: this.playableUrls(playlistId),
            serverNow: Date.now(),
          });
        }
        continue;
      }
      const keys = await this.service.getScreenKeysForPlaylist(playlistId);
      this.scheduleSession(playlistId, keys, signature, reason);
    }
  }

  /** Reload one screen onto the group's clock, without restarting the wall. */
  async catchUpScreen(screenKey: string) {
    const key = screenKey.trim().toLowerCase();
    const playlistId = await this.refreshScreenAssignment(key);
    if (!this.rejoinScreenSession(key, playlistId)) {
      this.emitCatchUp(key, playlistId);
    }
  }

  private emitCatchUp(key: string, playlistId: string | null) {
    if (!playlistId) {
      this.server.to(this.room(key)).emit('playlist:sync', {
        empty: true,
        serverNow: Date.now(),
      });
      this.server.to(this.room(key)).emit('playlist:updated');
      return;
    }
    const clock = this.clocks.get(playlistId);
    this.server.to(this.room(key)).emit('playlist:sync', {
      syncId: clock?.syncId ?? randomUUID(),
      playlistId,
      catchUp: true,
      epochMs: clock?.epochMs,
      durationsMs: clock?.durationsMs ?? [],
      playableUrls: this.playableUrls(playlistId),
      serverNow: Date.now(),
    });
  }

  /**
   * Schedule boundary / active override change for one screen.
   * Must reload content like the admin "Sincronizar" button (fetchConfig).
   * Prefer catch-up onto a live clock; never force-restart sibling walls.
   */
  async applyScheduleTransition(screenKey: string) {
    const key = screenKey.trim().toLowerCase();
    const playlistId = await this.refreshScreenAssignment(key);
    if (this.rejoinScreenSession(key, playlistId)) return playlistId;

    // No destination playlist, or a live group clock exists → same path as
    // POST monitors/:id/sync (catchUp → client fetchConfig).
    if (!playlistId || this.clocks.has(playlistId)) {
      this.emitCatchUp(key, playlistId);
    } else {
      // First screen on this playlist: start a sync session (catchUp: false).
      await this.restartSync([key], { reason: 'schedule:boundary' });
    }
    return playlistId;
  }

  private rejoinScreenSession(key: string, playlistId: string | null): boolean {
    let joined = false;
    for (const socketId of this.connections.get(key) ?? []) {
      const client = this.socketById(socketId);
      if (client && this.rejoinLiveSession(client, key, playlistId)) joined = true;
    }
    return joined;
  }

  /** Resolve a live socket under the `/screen-cast` namespace. */
  private socketById(socketId: string): Socket | undefined {
    const ns = this.server;
    if (!ns) return undefined;
    // Namespace (Nest injects this for namespaced gateways): sockets is the Map.
    const asNamespace = ns as Namespace;
    if (asNamespace.sockets instanceof Map) {
      return asNamespace.sockets.get(socketId);
    }
    // Root Server fallback: server.sockets is the default Namespace.
    const asServer = ns as unknown as Server;
    return asServer.sockets?.sockets?.get(socketId);
  }

  notifyPlaylistUpdated(screenKeys: string[]) {
    void this.restartSync(screenKeys, {
      catchUpWhenUnchanged: true,
      reason: 'playlist:updated',
    });
  }

  /**
   * Collapse a burst of writes into one restart. Saving a playlist fires
   * several endpoints in a row, and each one used to tear the wall down.
   */
  private scheduleSession(
    playlistId: string,
    screenKeys: string[],
    signature: string | null,
    reason: string,
  ) {
    const pendingRestart = this.restartTimers.get(playlistId);
    if (pendingRestart) {
      clearTimeout(pendingRestart);
      this.logger.debug(
        `restart coalescido playlist=${playlistId} reason=${reason}`,
      );
    }
    this.restartTimers.set(
      playlistId,
      setTimeout(() => {
        this.restartTimers.delete(playlistId);
        this.startSession(playlistId, screenKeys, signature, reason);
      }, RESTART_COALESCE_MS),
    );
  }

  private startSession(
    playlistId: string,
    screenKeys: string[],
    signature: string | null,
    reason: string,
  ) {
    const prev = this.sessions.get(playlistId);
    if (prev?.timer) clearTimeout(prev.timer);
    if (prev) prev.done = true;

    const keys = screenKeys.map((k) => k.trim().toLowerCase()).filter(Boolean);
    const syncId = randomUUID();
    const pending = new Set(keys.filter((k) => this.isScreenConnected(k)));
    const session: SyncSession = {
      playlistId,
      syncId,
      signature,
      members: new Set(keys),
      pending,
      ready: new Set(),
      durations: null,
      done: false,
      timer: null,
    };
    this.sessions.set(playlistId, session);

    const payload = {
      syncId,
      playlistId,
      catchUp: false,
      playableUrls: this.playableUrls(playlistId),
      serverNow: Date.now(),
    };
    for (const key of keys) {
      this.server.to(this.room(key)).emit('playlist:sync', payload);
      this.server.to(this.room(key)).emit('playlist:updated');
    }

    this.logger.log(
      `sync start playlist=${playlistId} reason=${reason} pantallas=${pending.size}/${keys.length}`,
    );

    if (pending.size === 0) {
      // Nobody online to barrier-sync. Drop the stale clock so the next join
      // starts a fresh session for the new signature instead of serving old
      // content under a fingerprint that no longer matches the DB.
      this.clocks.delete(playlistId);
      this.sessions.delete(playlistId);
      this.logger.log(
        `sync skip playlist=${playlistId} reason=${reason} — sin pantallas conectadas`,
      );
      return;
    }

    session.timer = setTimeout(
      () => this.finishSession(session, 'barrier'),
      BARRIER_MS,
    );
  }

  private finishSession(session: SyncSession, cause: string) {
    if (session.done) return;
    session.done = true;
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    if (this.sessions.get(session.playlistId) === session) {
      this.sessions.delete(session.playlistId);
    }

    const clock: PlaylistClock = {
      syncId: session.syncId,
      epochMs: Date.now() + EPOCH_LEAD_MS,
      durationsMs: session.durations ?? [],
      signature: session.signature,
    };
    this.clocks.set(session.playlistId, clock);
    this.server
      .to(this.playlistRoom(session.playlistId))
      .emit('play:go', this.goPayload(session.playlistId, clock));
    this.logger.log(
      `play:go playlist=${session.playlistId} ready=${session.ready.size}/${session.pending.size} cause=${cause}`,
    );
  }

  /** An empty pending set must never read as "everybody is ready". */
  private allPendingReady(session: SyncSession): boolean {
    if (session.pending.size === 0) return false;
    for (const key of session.pending) {
      if (!session.ready.has(key)) return false;
    }
    return true;
  }

  /**
   * Hold the barrier open for a screen that reconnected mid-session so it is
   * counted once, on its new socket, instead of being silently dropped.
   */
  private rejoinLiveSession(
    client: Socket,
    screenKey: string,
    playlistId: string | null,
  ): boolean {
    if (!playlistId) return false;
    const session = this.sessions.get(playlistId);
    if (!session || session.done) return false;
    session.members.add(screenKey);
    session.pending.add(screenKey);
    session.ready.delete(screenKey);
    client.emit('playlist:sync', {
      syncId: session.syncId,
      playlistId,
      catchUp: false,
      playableUrls: this.playableUrls(playlistId),
      serverNow: Date.now(),
    });
    return true;
  }

  /**
   * A flapping link must not count as a screen leaving: dropping it from the
   * barrier immediately lets the session finish early and re-seeks every other
   * screen in the group.
   */
  private scheduleOffline(screenKey: string) {
    const existing = this.offlineTimers.get(screenKey);
    if (existing) clearTimeout(existing);
    this.offlineTimers.set(
      screenKey,
      setTimeout(() => {
        this.offlineTimers.delete(screenKey);
        if (this.isScreenConnected(screenKey)) return;
        this.onScreenOffline(screenKey);
      }, OFFLINE_GRACE_MS),
    );
  }

  private onScreenOffline(screenKey: string) {
    if (this.isScreenConnected(screenKey)) return;
    for (const session of this.sessions.values()) {
      if (session.done || !session.pending.has(screenKey)) continue;
      session.pending.delete(screenKey);
      session.ready.delete(screenKey);
      if (session.pending.size === 0) {
        // Nobody left to wait for. Only publish a clock if a screen actually
        // reported ready; otherwise the group is dark and a play:go would just
        // reset whoever comes back.
        if (session.ready.size > 0) this.finishSession(session, 'last-offline');
        else {
          session.done = true;
          if (session.timer) clearTimeout(session.timer);
          if (this.sessions.get(session.playlistId) === session) {
            this.sessions.delete(session.playlistId);
          }
        }
        continue;
      }
      if (this.allPendingReady(session)) {
        this.finishSession(session, 'offline-unblocked');
      }
    }
  }

  private broadcastTicks() {
    if (!this.server) return;
    const serverNow = Date.now();
    const live = new Set(this.playlistByScreen.values());
    for (const [playlistId, clock] of this.clocks) {
      if (!live.has(playlistId)) continue;
      this.server.to(this.playlistRoom(playlistId)).emit('play:tick', {
        playlistId,
        syncId: clock.syncId,
        epochMs: clock.epochMs,
        durationsMs: clock.durationsMs,
        playableUrls: this.playableUrls(playlistId),
        serverNow,
      });
    }
  }

  /**
   * Relative desync between siblings sharing a playlist. Soft tick/drift never
   * interrupts an active video, so a looping solo clip can drift forever until
   * something re-anchors both screens to the shared clock — same path as the
   * admin "Sincronizar todos" catch-up (never force).
   *
   * Stills/GIFs also report `mediaTimeMs` (local progress through the slot), so
   * sisters stuck on the same index with different offsets are detected too —
   * not only after one screen has already flipped.
   */
  private async checkPlaylistDesync() {
    const now = Date.now();
    const seen = new Set<string>();
    for (const playlistId of this.playlistByScreen.values()) {
      if (seen.has(playlistId)) continue;
      seen.add(playlistId);

      if (!this.clocks.has(playlistId)) {
        this.desyncStreak.delete(playlistId);
        continue;
      }
      const session = this.sessions.get(playlistId);
      if (session && !session.done) {
        this.desyncStreak.delete(playlistId);
        continue;
      }
      if ((this.desyncCooldownUntil.get(playlistId) ?? 0) > now) {
        this.desyncStreak.delete(playlistId);
        continue;
      }
      if (this.desyncInFlight.has(playlistId)) {
        this.desyncStreak.delete(playlistId);
        continue;
      }

      const keys = this.connectedKeysForPlaylist(playlistId);
      if (keys.length < 2) {
        this.desyncStreak.delete(playlistId);
        continue;
      }

      const playing: PlaybackStatus[] = [];
      for (const key of keys) {
        const row = this.playback.get(key);
        if (!row) continue;
        if (now - row.updatedAt > PLAYBACK_FRESH_MS) continue;
        if (row.holding) continue;
        playing.push(row);
      }
      if (playing.length < 2) {
        this.desyncStreak.delete(playlistId);
        continue;
      }

      const indices = new Set(playing.map((row) => row.index));
      let desynced = indices.size > 1;
      if (!desynced) {
        const times = playing
          .map((row) => row.mediaTimeMs)
          .filter((t): t is number => t != null);
        if (times.length >= 2) {
          const slotIndex = playing[0]?.index ?? 0;
          const slotMs =
            this.clocks.get(playlistId)?.durationsMs?.[slotIndex] ?? 0;
          desynced = mediaTimeSpreadMs(times, slotMs) > DESYNC_MEDIA_MS;
        }
      }

      if (!desynced) {
        this.desyncStreak.delete(playlistId);
        continue;
      }

      const streak = (this.desyncStreak.get(playlistId) ?? 0) + 1;
      this.desyncStreak.set(playlistId, streak);
      if (streak < DESYNC_STREAK_NEEDED) continue;

      this.desyncStreak.delete(playlistId);
      this.desyncCooldownUntil.set(playlistId, now + DESYNC_COOLDOWN_MS);
      this.desyncInFlight.add(playlistId);
      this.logger.warn(
        `desfase detectado playlist=${playlistId} pantallas=${keys.join(',')} — catch-up automático`,
      );
      try {
        await this.restartSync(keys, {
          catchUpWhenUnchanged: true,
          force: false,
          reason: 'auto:desync',
        });
      } finally {
        this.desyncInFlight.delete(playlistId);
      }
    }
  }

  private publicClock(
    playlistId: string | null,
  ): (PlaylistClock & { playlistId: string }) | null {
    if (!playlistId) return null;
    const clock = this.clocks.get(playlistId);
    return clock ? { ...clock, playlistId } : null;
  }

  private goPayload(playlistId: string, clock: PlaylistClock) {
    return {
      playlistId,
      syncId: clock.syncId,
      epochMs: clock.epochMs,
      durationsMs: clock.durationsMs,
      playableUrls: this.playableUrls(playlistId),
      serverNow: Date.now(),
    };
  }

  private playableUrls(playlistId: string | null): string[] {
    if (!playlistId) return [];
    return this.playableByPlaylist.get(playlistId) ?? this.computePlayable(playlistId);
  }

  private recordLocalUrls(
    screenKey: string,
    raw: unknown,
    playlistId: string | null,
  ) {
    const urls = sanitizeLocalUrls(raw);
    if (!urls) return;
    const next = new Set(urls);
    const prev = this.localUrlsByScreen.get(screenKey);
    const unchanged =
      !!prev && prev.size === next.size && [...next].every((url) => prev.has(url));
    this.localUrlsByScreen.set(screenKey, next);
    if (!unchanged && playlistId) this.publishPlayable(playlistId);
  }

  private connectedKeysForPlaylist(playlistId: string): string[] {
    const keys: string[] = [];
    for (const [key, pid] of this.playlistByScreen) {
      if (pid === playlistId && this.isScreenConnected(key)) keys.push(key);
    }
    return keys;
  }

  private computePlayable(playlistId: string): string[] {
    const screens = this.connectedKeysForPlaylist(playlistId);
    if (screens.length === 0) return [];
    let acc: Set<string> | null = null;
    let reported = 0;
    for (const key of screens) {
      // A connected screen that has not reported localUrls yet must not be
      // treated as an empty set — that zeroes the wall intersection and freezes
      // every video slot on every sibling.
      const urls = this.localUrlsByScreen.get(key);
      if (!urls) continue;
      reported += 1;
      if (!acc) {
        acc = new Set(urls);
        continue;
      }
      for (const url of [...acc]) {
        if (!urls.has(url)) acc.delete(url);
      }
    }
    // Nobody has reported yet: keep the last published consensus instead of
    // broadcasting an empty playable set.
    if (reported === 0) {
      return this.playableByPlaylist.get(playlistId) ?? [];
    }
    return acc ? [...acc] : [];
  }

  /**
   * A video is only "playable" for the wall when every connected screen has
   * the file locally. Publish as soon as that set changes so both TVs start
   * (or keep holding) on the same decision.
   */
  private publishPlayable(playlistId: string) {
    const next = this.computePlayable(playlistId);
    const prev = this.playableByPlaylist.get(playlistId) ?? [];
    if (sameUrlSet(next, prev)) return;
    this.playableByPlaylist.set(playlistId, next);
    this.logger.log(
      `playable playlist=${playlistId} clips=${next.length} pantallas=${this.connectedKeysForPlaylist(playlistId).length}`,
    );
    const clock = this.clocks.get(playlistId);
    this.server.to(this.playlistRoom(playlistId)).emit('play:tick', {
      playlistId,
      syncId: clock?.syncId,
      epochMs: clock?.epochMs,
      durationsMs: clock?.durationsMs,
      playableUrls: next,
      serverNow: Date.now(),
    });
  }

  private async refreshScreenAssignment(key: string, joiningClient?: Socket) {
    // A scheduled transition, join and heartbeat can all arrive while the
    // database is resolving the effective playlist for the same screen.
    const previousOperation = this.assignments.get(key) ?? Promise.resolve();
    const operation = previousOperation.catch(() => undefined).then(async () => {
      const playlistId = await this.service.getMonitorPlaylistId(key);
      const previous = this.playlistByScreen.get(key);
      if (playlistId && this.isScreenConnected(key)) {
        this.playlistByScreen.set(key, playlistId);
      } else {
        this.playlistByScreen.delete(key);
      }

      for (const socketId of this.connections.get(key) ?? []) {
        const client = socketId === joiningClient?.id
          ? joiningClient
          : this.socketById(socketId);
        if (client) await this.bindPlaylistRoom(client, playlistId);
      }

      if (previous && previous !== playlistId) {
        this.forgetPlaybackStatus(key);
        const session = this.sessions.get(previous);
        if (session && !session.done) {
          session.members.delete(key);
          session.pending.delete(key);
          session.ready.delete(key);
          if (this.allPendingReady(session)) {
            this.finishSession(session, 'schedule-transition');
          }
        }
        this.publishPlayable(previous);
      }
      return playlistId;
    });
    this.assignments.set(key, operation);
    try {
      return await operation;
    } finally {
      if (this.assignments.get(key) === operation) this.assignments.delete(key);
    }
  }

  private async bindPlaylistRoom(client: Socket, playlistId: string | null) {
    const previous = client.data.playlistId as string | null | undefined;
    if (previous === playlistId) return;
    client.data.playlistId = playlistId;
    if (previous) await client.leave(this.playlistRoom(previous));
    if (playlistId) await client.join(this.playlistRoom(playlistId));
  }

  private addConnection(screenKey: string, socketId: string) {
    const pendingOffline = this.offlineTimers.get(screenKey);
    if (pendingOffline) {
      clearTimeout(pendingOffline);
      this.offlineTimers.delete(screenKey);
    }
    let set = this.connections.get(screenKey);
    if (!set) {
      set = new Set();
      this.connections.set(screenKey, set);
    }
    set.add(socketId);
  }

  private removeConnection(screenKey: string, socketId: string) {
    const set = this.connections.get(screenKey);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) {
      const playlistId = this.playlistByScreen.get(screenKey) ?? null;
      this.connections.delete(screenKey);
      this.forgetPlaybackStatus(screenKey);
      this.playlistByScreen.delete(screenKey);
      if (playlistId) this.publishPlayable(playlistId);
    }
  }

  private room(screenKey: string) {
    return `screen:${screenKey}`;
  }

  private playlistRoom(playlistId: string) {
    return `playlist:${playlistId}`;
  }
}
