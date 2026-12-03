import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  GatewayTimeoutException,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ScreenCastPlaybackErrorDto } from '@mali-one/shared';
import { AppModule } from '@prisma/client';
import type { Request, Response } from 'express';
import { Public } from '../../core/guards/public.decorator';
import { RequireModule } from '../../core/guards/module.decorator';
import { S3ManagerService } from '../s3-manager/s3-manager.service';
import {
  CreateScreenCastBridgeDto,
  CreateScreenCastMonitorDto,
  CreateScreenCastPlaylistDto,
  CreateScreenCastPlaylistItemDto,
  CreateScreenCastScheduleOverrideDto,
  ScreenCastBlackoutDto,
  ScreenCastPowerDto,
  ScreenCastReloadDto,
  UpdateScreenCastMonitorControlDto,
  UpdateScreenCastMonitorDto,
  UpdateScreenCastPlaylistDto,
  UpdateScreenCastPlaylistItemDto,
  UpdateScreenCastScheduleOverrideDto,
} from './dto/screen-cast.dto';
import { ScreenCastGateway } from './screen-cast.gateway';
import { ScreenCastScheduleScheduler } from './screen-cast-schedule.scheduler';
import { ScreenCastService } from './screen-cast.service';

type UploadedMediaFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

const MEDIA_RESPONSE_TIMEOUT_MS = 10_000;

@Controller('screen-cast')
export class ScreenCastController {
  constructor(
    private readonly service: ScreenCastService,
    private readonly gateway: ScreenCastGateway,
    private readonly scheduleScheduler: ScreenCastScheduleScheduler,
    private readonly s3Manager: S3ManagerService,
  ) {}

  // --- Public ---

  @Public()
  @Get('screens/:screenKey/config')
  @Header('Cache-Control', 'no-store')
  getPublicConfig(@Param('screenKey') screenKey: string) {
    return this.service.getPublicConfig(screenKey);
  }

  /** Same-origin media for kiosk cache/playback (S3 screen-cast keys only). */
  @Public()
  @Get('media')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async proxyMedia(
    @Query('src') src: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const range =
      typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const upstream = new AbortController();
    let timedOut = false;
    let stream: Awaited<ReturnType<ScreenCastService['getPublicMedia']>>['stream'] | undefined;
    const onClose = () => {
      if (!res.writableFinished) {
        upstream.abort();
        stream?.destroy();
      }
    };
    res.once('close', onClose);
    if (res.destroyed) {
      res.off('close', onClose);
      return;
    }
    const timeout = setTimeout(() => {
      timedOut = true;
      upstream.abort();
    }, MEDIA_RESPONSE_TIMEOUT_MS);
    let media: Awaited<ReturnType<ScreenCastService['getPublicMedia']>>;
    try {
      media = await this.service.getPublicMedia(src, range, upstream.signal);
      stream = media.stream;
    } catch (error) {
      res.off('close', onClose);
      if (res.destroyed) return;
      if (timedOut) throw new GatewayTimeoutException('Tiempo de espera agotado al abrir el medio');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    if (res.destroyed) {
      stream.destroy();
      return;
    }

    res.setHeader('Accept-Ranges', 'bytes');
    if (media.etag) res.setHeader('ETag', media.etag);
    if (media.lastModified) res.setHeader('Last-Modified', media.lastModified);
    if (media.contentRange) {
      res.status(206);
      res.setHeader('Content-Range', media.contentRange);
    }

    return new StreamableFile(media.stream, {
      type: media.contentType,
      ...(media.contentLength ? { length: media.contentLength } : {}),
    });
  }

  // --- Playlists ---

  @Get('playlists')
  @RequireModule(AppModule.screen_cast)
  async listPlaylists() {
    const playlists = await this.service.listPlaylists();
    return playlists.map((playlist) => ({
      ...playlist,
      monitors: playlist.monitors.map((monitor) => ({
        ...monitor,
        online: this.gateway.isScreenOnline(
          monitor.screenKey,
          monitor.lastSeenAt,
        ),
      })),
    }));
  }

  @Get('playlists/:id')
  @RequireModule(AppModule.screen_cast)
  getPlaylist(@Param('id') id: string) {
    return this.service.getPlaylist(id);
  }

  @Post('playlists')
  @RequireModule(AppModule.screen_cast)
  createPlaylist(@Body() body: CreateScreenCastPlaylistDto) {
    return this.service.createPlaylist(body);
  }

  @Patch('playlists/:id')
  @RequireModule(AppModule.screen_cast)
  async updatePlaylist(
    @Param('id') id: string,
    @Body() body: UpdateScreenCastPlaylistDto,
  ) {
    // Capture keys before deactivate clears monitor assignments.
    const keysBefore = await this.service.getScreenKeysForPlaylist(id);
    const playlist = await this.service.updatePlaylist(id, body);
    const keysAfter = await this.service.getScreenKeysForPlaylist(id);
    const keys = [...new Set([...keysBefore, ...keysAfter])];
    // Same contract as "Sincronizar todos": hard restart when content changed,
    // otherwise re-anchor sisters to the shared clock.
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'playlist:update',
    });
    return playlist;
  }

  @Post('playlists/:id/duplicate')
  @RequireModule(AppModule.screen_cast)
  duplicatePlaylist(@Param('id') id: string) {
    return this.service.duplicatePlaylist(id);
  }

  @Delete('playlists/:id')
  @RequireModule(AppModule.screen_cast)
  async deletePlaylist(@Param('id') id: string) {
    const keys = await this.service.getScreenKeysForPlaylist(id);
    const result = await this.service.deletePlaylist(id);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'playlist:delete',
    });
    return result;
  }

  @Post('playlists/:id/items')
  @RequireModule(AppModule.screen_cast)
  async createItem(
    @Param('id') playlistId: string,
    @Body() body: CreateScreenCastPlaylistItemDto,
  ) {
    const item = await this.service.createPlaylistItem(playlistId, body);
    const keys = await this.service.getScreenKeysForPlaylist(playlistId);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'item:create',
    });
    return item;
  }

  @Post('playlists/:id/items/reorder')
  @RequireModule(AppModule.screen_cast)
  async reorderItems(
    @Param('id') playlistId: string,
    @Body() body: { orderedIds?: string[] },
  ) {
    const orderedIds = Array.isArray(body?.orderedIds) ? body.orderedIds : [];
    const items = await this.service.reorderPlaylistItems(
      playlistId,
      orderedIds,
    );
    const keys = await this.service.getScreenKeysForPlaylist(playlistId);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'item:reorder',
    });
    return items;
  }

  @Post('items/:id/duplicate')
  @RequireModule(AppModule.screen_cast)
  async duplicateItem(@Param('id') id: string) {
    const item = await this.service.duplicatePlaylistItem(id);
    const keys = await this.service.getScreenKeysForPlaylist(item.playlistId);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'item:duplicate',
    });
    return item;
  }

  @Patch('items/:id')
  @RequireModule(AppModule.screen_cast)
  async updateItem(
    @Param('id') id: string,
    @Body() body: UpdateScreenCastPlaylistItemDto,
  ) {
    const item = await this.service.updatePlaylistItem(id, body);
    const keys = await this.service.getScreenKeysForPlaylist(item.playlistId);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'item:update',
    });
    return item;
  }

  @Delete('items/:id')
  @RequireModule(AppModule.screen_cast)
  async deleteItem(@Param('id') id: string) {
    const result = await this.service.deletePlaylistItem(id);
    const keys = await this.service.getScreenKeysForPlaylist(result.playlistId);
    await this.gateway.restartSync(keys, {
      catchUpWhenUnchanged: true,
      reason: 'item:delete',
    });
    return { ok: true };
  }

  // --- Monitors ---

  @Get('monitors')
  @RequireModule(AppModule.screen_cast)
  async listMonitors() {
    const monitors = await this.service.listMonitors();
    return monitors.map((m) => this.withLivePresence(m));
  }

  /**
   * Manual "sincronizar todo". Restarting the wall is only worth the black
   * frames when the content changed; otherwise the screens are re-anchored to
   * the clock they already share. `force=1` still allows a hard restart.
   */
  @Post('monitors/sync')
  @RequireModule(AppModule.screen_cast)
  async syncAllMonitors(@Query('force') force?: string) {
    const keys = await this.service.getAllScreenKeys();
    await this.gateway.restartSync(keys, {
      force: force === '1' || force === 'true',
      catchUpWhenUnchanged: true,
      reason: 'admin:sync-all',
    });
    return { ok: true, notified: keys.length };
  }

  @Post('monitors/:id/sync')
  @RequireModule(AppModule.screen_cast)
  async syncMonitor(@Param('id') id: string) {
    const monitor = await this.service.getMonitor(id);
    await this.gateway.catchUpScreen(monitor.screenKey);
    return { ok: true, notified: 1, screenKey: monitor.screenKey };
  }

  @Get('monitors/:id')
  @RequireModule(AppModule.screen_cast)
  async getMonitor(@Param('id') id: string) {
    const monitor = await this.service.getMonitor(id);
    return this.withLivePresence(monitor);
  }

  @Post('monitors')
  @RequireModule(AppModule.screen_cast)
  async createMonitor(@Body() body: CreateScreenCastMonitorDto) {
    const monitor = await this.service.createMonitor(body);
    if (monitor.screenKey) {
      await this.gateway.catchUpScreen(monitor.screenKey);
    }
    return monitor;
  }

  @Patch('monitors/:id')
  @RequireModule(AppModule.screen_cast)
  async updateMonitor(
    @Param('id') id: string,
    @Body() body: UpdateScreenCastMonitorDto,
  ) {
    const before = await this.service.getMonitor(id);
    const monitor = await this.service.updateMonitor(id, body);
    if (before.screenKey !== monitor.screenKey) {
      this.gateway.forgetPlaybackStatus(before.screenKey);
    }
    const keys = new Set<string>([before.screenKey, monitor.screenKey]);
    for (const key of keys) {
      await this.gateway.catchUpScreen(key);
    }
    return monitor;
  }

  @Delete('monitors/:id')
  @RequireModule(AppModule.screen_cast)
  async deleteMonitor(@Param('id') id: string) {
    const monitor = await this.service.getMonitor(id);
    const result = await this.service.deleteMonitor(id);
    this.gateway.forgetPlaybackStatus(monitor.screenKey);
    return result;
  }

  @Patch('monitors/:id/control')
  @RequireModule(AppModule.screen_cast)
  async updateMonitorControl(
    @Param('id') id: string,
    @Body() body: UpdateScreenCastMonitorControlDto,
  ) {
    const monitor = await this.service.updateMonitorControl(id, body);
    return this.withLivePresence(monitor);
  }

  @Post('monitors/:id/blackout')
  @RequireModule(AppModule.screen_cast)
  async setMonitorBlackout(
    @Param('id') id: string,
    @Body() body: ScreenCastBlackoutDto,
  ) {
    const monitor = await this.service.setBlackoutDesired(id, body.enabled);
    await this.gateway.emitBlackout(monitor.screenKey, body.enabled);
    return this.withLivePresence(monitor);
  }

  @Post('monitors/:id/reload')
  @RequireModule(AppModule.screen_cast)
  async reloadMonitor(
    @Param('id') id: string,
    @Body() body: ScreenCastReloadDto,
  ) {
    const monitor = await this.service.getMonitor(id);
    await this.gateway.emitReload(monitor.screenKey, body?.hard);
    return { ok: true, screenKey: monitor.screenKey };
  }

  @Post('monitors/:id/power')
  @RequireModule(AppModule.screen_cast)
  async powerMonitor(
    @Param('id') id: string,
    @Body() body: ScreenCastPowerDto,
  ) {
    const resolved = await this.service.resolvePowerCommand(id, body.action);
    if (resolved.kind === 'TOKEN_REQUIRED') {
      return {
        ok: false,
        result: 'TOKEN_REQUIRED' as const,
        message: 'Vincula la TV antes de apagar (CONSUMER_WS)',
      };
    }
    if (!this.gateway.isBridgeOnline(resolved.bridgeId)) {
      throw new BadRequestException('Puente LAN desconectado');
    }
    const emitted = this.gateway.emitPowerToBridge(
      resolved.bridgeId,
      resolved.payload,
    );
    return {
      ok: emitted,
      result: 'SENT' as const,
      powerState: body.action === 'OFF' ? 'POWERING_OFF' : 'POWERING_ON',
    };
  }

  @Post('monitors/:id/link-tv')
  @RequireModule(AppModule.screen_cast)
  async linkTv(@Param('id') id: string) {
    const pair = await this.service.beginPairTv(id);
    if (!this.gateway.isBridgeOnline(pair.bridgeId)) {
      throw new BadRequestException('Puente LAN desconectado');
    }
    const emitted = this.gateway.emitPairTv(pair.bridgeId, pair.payload);
    return {
      ok: emitted,
      timeoutMs: pair.payload.timeoutMs,
      message: 'Acepta el permiso en el televisor ahora',
    };
  }

  // --- Bridges ---

  @Get('bridges')
  @RequireModule(AppModule.screen_cast)
  listBridges() {
    return this.service.listBridges((id) => this.gateway.isBridgeOnline(id));
  }

  @Post('bridges')
  @RequireModule(AppModule.screen_cast)
  createBridge(@Body() body: CreateScreenCastBridgeDto) {
    return this.service.createBridge(body);
  }

  @Post('bridges/:id/rotate-secret')
  @RequireModule(AppModule.screen_cast)
  rotateBridgeSecret(@Param('id') id: string) {
    return this.service.rotateBridgeSecret(id);
  }

  @Delete('bridges/:id')
  @RequireModule(AppModule.screen_cast)
  deleteBridge(@Param('id') id: string) {
    return this.service.deleteBridge(id);
  }

  // --- Schedule overrides ---

  @Get('schedule-overrides')
  @RequireModule(AppModule.screen_cast)
  listScheduleOverrides(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!from?.trim() || !to?.trim()) {
      throw new BadRequestException('from y to son requeridos');
    }
    return this.service.listScheduleOverrides(from, to);
  }

  @Post('schedule-overrides')
  @RequireModule(AppModule.screen_cast)
  async createScheduleOverride(
    @Body() body: CreateScreenCastScheduleOverrideDto,
  ) {
    const created = await this.service.createScheduleOverride(body);
    this.scheduleScheduler.armOverrideBoundaries(
      created.startsAt,
      created.endsAt,
    );
    await this.applyScheduleIfNeeded(created.screenKey, [
      created.startsAt,
      created.endsAt,
    ]);
    return created;
  }

  @Patch('schedule-overrides/:id')
  @RequireModule(AppModule.screen_cast)
  async updateScheduleOverride(
    @Param('id') id: string,
    @Body() body: UpdateScreenCastScheduleOverrideDto,
  ) {
    const previous = await this.service.getScheduleOverride(id);
    const updated = await this.service.updateScheduleOverride(id, body);
    this.scheduleScheduler.armOverrideBoundaries(
      updated.startsAt,
      updated.endsAt,
    );
    const keys = new Set<string>([previous.screenKey, updated.screenKey]);
    const windows: Array<[string, string]> = [
      [updated.startsAt, updated.endsAt],
      [previous.startsAt, previous.endsAt],
    ];
    for (const key of keys) {
      await this.applyScheduleIfNeeded(key, windows.flat());
    }
    return updated;
  }

  @Delete('schedule-overrides/:id')
  @RequireModule(AppModule.screen_cast)
  async deleteScheduleOverride(@Param('id') id: string) {
    const result = await this.service.deleteScheduleOverride(id);
    await this.applyScheduleIfNeeded(result.screenKey, [
      result.startsAt,
      result.endsAt,
    ]);
    return { ok: true };
  }

  /**
   * If any window touches now, push the same reload path as "Sincronizar"
   * and update the scheduler snapshot so the poll stays consistent.
   */
  private async applyScheduleIfNeeded(
    screenKey: string,
    instants: string[],
  ) {
    const now = Date.now();
    // Touching "now" if any [start,end) pair from consecutive pairs... 
    // Callers pass [start,end] or flat list of starts/ends for previous+updated.
    let touches = false;
    for (let i = 0; i + 1 < instants.length; i += 2) {
      const start = new Date(instants[i]!).getTime();
      const end = new Date(instants[i + 1]!).getTime();
      if (start <= now && end > now) {
        touches = true;
        break;
      }
    }
    // Also transition when deleting/updating an active window (already covered)
    // or when the effective playlist may have changed even if windows look past:
    // always transition if any instant is within 2s of now (boundary).
    if (!touches) {
      touches = instants.some((iso) => {
        const t = new Date(iso).getTime();
        return Number.isFinite(t) && Math.abs(t - now) < 2_000;
      });
    }
    if (!touches) return;

    const playlistId = await this.gateway.applyScheduleTransition(screenKey);
    this.scheduleScheduler.markEffective(screenKey, playlistId);
  }

  // --- S3 picker + upload (gated by screen_cast) ---

  @Post('s3/upload')
  @RequireModule(AppModule.screen_cast)
  @UseInterceptors(FileInterceptor('file'))
  uploadMedia(@UploadedFile() file: UploadedMediaFile) {
    return this.service.uploadMedia(file);
  }

  @Get('s3/config')
  @RequireModule(AppModule.screen_cast)
  getS3PickerConfig() {
    return this.s3Manager.getScreenCastPickerConfig();
  }

  @Get('s3/buckets')
  @RequireModule(AppModule.screen_cast)
  listS3Buckets() {
    return this.s3Manager.listScreenCastBuckets();
  }

  @Get('s3/buckets/:bucket/objects')
  @RequireModule(AppModule.screen_cast)
  listS3Objects(
    @Param('bucket') bucket: string,
    @Query('prefix') prefix?: string,
    @Query('continuationToken') continuationToken?: string,
  ) {
    return this.s3Manager.listScreenCastObjects(
      bucket,
      prefix ?? '',
      continuationToken,
    );
  }

  @Get('s3/buckets/:bucket/public-url')
  @RequireModule(AppModule.screen_cast)
  getS3PublicUrl(
    @Param('bucket') bucket: string,
    @Query('key') key: string,
  ) {
    return this.s3Manager.getScreenCastPublicUrl(bucket, key);
  }

  private withLivePresence<
    T extends { screenKey: string; online: boolean; lastSeenAt?: string | null },
  >(monitor: T): T & {
    playbackIndex: number | null;
    playbackTotal: number | null;
    lastError: string | null;
    lastErrorDetail: ScreenCastPlaybackErrorDto | null;
  } {
    const playback = this.gateway.getPlaybackStatus(monitor.screenKey);
    return {
      ...monitor,
      online: this.gateway.isScreenOnline(
        monitor.screenKey,
        monitor.lastSeenAt,
      ),
      playbackIndex: playback?.index ?? null,
      playbackTotal: playback?.total ?? null,
      lastError: playback?.lastError ?? null,
      lastErrorDetail: playback?.lastErrorDetail ?? null,
    };
  }
}
