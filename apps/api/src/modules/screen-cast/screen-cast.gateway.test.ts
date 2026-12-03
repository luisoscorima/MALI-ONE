import assert from 'node:assert/strict';
import test from 'node:test';
import type { Namespace, Socket } from 'socket.io';
import { ScreenCastGateway } from './screen-cast.gateway';
import type { ScreenCastService } from './screen-cast.service';

test('the server owns playlist assignment and rejects delayed ready messages', async (t) => {
  let effectivePlaylist = 'base';
  const service = {
    getMonitorPlaylistId: async () => effectivePlaylist,
    recordHeartbeat: async () => ({ ok: true }),
    getScreenPlaylistMap: async () => new Map([['lobby', effectivePlaylist]]),
    getPlaylistSignature: async () => null,
    getScreenKeysForPlaylist: async () => ['lobby'],
  };
  const rooms = new Set<string>();
  const socket = {
    id: 'lobby-socket',
    rooms,
    data: {} as { playlistId?: string },
    async join(room: string) { rooms.add(room); },
    async leave(room: string) { rooms.delete(room); },
    emit() {},
  };
  const gateway = new ScreenCastGateway(service as unknown as ScreenCastService);
  t.after(() => gateway.onModuleDestroy());
  gateway.server = {
    sockets: new Map([[socket.id, socket]]),
    to: () => ({ emit() {} }),
  } as unknown as Namespace;
  const client = socket as unknown as Socket;

  await gateway.handleJoin(client, { screenKey: 'lobby' });
  assert.equal((await gateway.handleReady(client, {
    playlistId: 'base', durationsMs: [1_000],
  })).ok, true);
  const base = await gateway.handleHeartbeat(client, { screenKey: 'lobby' });
  assert.ok('clock' in base && base.clock);
  assert.equal(base.clock?.playlistId, 'base');
  assert.ok(base.clock?.syncId);

  effectivePlaylist = 'agenda';
  await gateway.catchUpScreen('lobby');
  assert.equal(socket.data.playlistId, 'agenda');
  assert.equal((await gateway.handleReady(client, {
    screenKey: 'lobby',
    syncId: base.clock.syncId,
    playlistId: 'base',
    durationsMs: [9_000],
  })).ok, false);
  assert.equal(socket.data.playlistId, 'agenda');
  assert.ok(rooms.has('playlist:agenda'));
  assert.ok(!rooms.has('playlist:base'));

  assert.equal((await gateway.handleReady(client, {
    playlistId: 'agenda', durationsMs: [2_000],
  })).ok, true);
  const agenda = await gateway.handleHeartbeat(client, { screenKey: 'lobby' });
  assert.ok('clock' in agenda && agenda.clock);
  assert.equal(agenda.clock?.playlistId, 'agenda');
  assert.notEqual(agenda.clock?.syncId, base.clock.syncId);
  assert.deepEqual(agenda.clock?.durationsMs, [2_000]);
});

test('the first ready fingerprints its clock so sync-all stays non-destructive', async (t) => {
  const emitted: Array<{ room: string; event: string; payload: Record<string, unknown> }> = [];
  const service = {
    getMonitorPlaylistId: async () => 'lobby-playlist',
    recordHeartbeat: async () => ({ ok: true }),
    getScreenPlaylistMap: async () => new Map([['lobby', 'lobby-playlist']]),
    getPlaylistSignature: async () => 'current-signature',
    getScreenKeysForPlaylist: async () => ['lobby'],
  };
  const rooms = new Set<string>();
  const socket = {
    id: 'lobby-socket',
    rooms,
    data: {} as { playlistId?: string },
    async join(room: string) { rooms.add(room); },
    async leave(room: string) { rooms.delete(room); },
    emit() {},
  };
  const gateway = new ScreenCastGateway(service as unknown as ScreenCastService);
  t.after(() => gateway.onModuleDestroy());
  gateway.server = {
    sockets: new Map([[socket.id, socket]]),
    to: (room: string) => ({
      emit(event: string, payload: Record<string, unknown>) {
        emitted.push({ room, event, payload });
      },
    }),
  } as unknown as Namespace;
  const client = socket as unknown as Socket;

  await gateway.handleJoin(client, { screenKey: 'lobby' });
  assert.equal((await gateway.handleReady(client, {
    playlistId: 'lobby-playlist', durationsMs: [10_000, 24_780],
  })).ok, true);

  await gateway.restartSync(['lobby'], {
    catchUpWhenUnchanged: true,
    reason: 'admin:sync-all',
  });

  const catchUp = emitted.find((entry) =>
    entry.event === 'playlist:sync' && entry.payload.catchUp === true,
  );
  assert.ok(catchUp);
  assert.equal(catchUp.room, 'playlist:lobby-playlist');
  assert.equal(
    emitted.some((entry) => entry.event === 'play:go'),
    false,
  );
});

test('only a sustained failure on the current item is visible as a playback error', (t) => {
  let now = Date.parse('2026-11-30T13:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const gateway = new ScreenCastGateway({} as ScreenCastService);
  t.after(() => gateway.onModuleDestroy());
  const client = {
    id: 'lobby-socket',
    handshake: { auth: { screenKey: 'lobby' } },
    data: { playlistId: 'base' },
  } as unknown as Socket;
  gateway.handleConnection(client);

  const failure = {
    index: 2,
    total: 5,
    holding: true,
    lastError: 'Video sin datos.',
    lastErrorDetail: {
      itemIndex: 2,
      mediaType: 'video',
      mediaName: 'https://mali.example/videos/visita.mp4?signature=hidden',
      since: 'ignored: the server sets this',
    },
  };
  assert.deepEqual(gateway.handleStatus(client, failure), { ok: true });
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);

  now += 2_000;
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);

  now += 2_000;
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);
  gateway.handleStatus(client, failure);
  const confirmed = {
    itemIndex: 2,
    mediaType: 'video',
    mediaName: 'visita.mp4',
    since: '2026-11-30T13:00:00.000Z',
  };
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, failure.lastError);
  assert.deepEqual(gateway.getPlaybackStatus('lobby')?.lastErrorDetail, confirmed);

  gateway.handleStatus(client, { index: 2, total: 5, holding: true, mediaTimeMs: 800 });
  assert.deepEqual(gateway.getPlaybackStatus('lobby')?.lastErrorDetail, confirmed);
  gateway.handleStatus(client, { index: 2, total: 5, mediaTimeMs: 1_200 });
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);

  gateway.handleStatus(client, failure);
  now += 4_000;
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, failure.lastError);
  gateway.handleStatus(client, { ...failure, index: 3 });
  assert.deepEqual(gateway.getPlaybackStatus('lobby'), {
    index: 3, total: 5, lastError: null, lastErrorDetail: null,
  });
});

test('playback errors expire without fresh confirmation and restart after reconnect', (t) => {
  let now = Date.parse('2026-11-30T13:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const gateway = new ScreenCastGateway({} as ScreenCastService);
  t.after(() => gateway.onModuleDestroy());
  const client = {
    id: 'lobby-socket',
    handshake: { auth: { screenKey: 'lobby' } },
    data: { playlistId: 'base' },
  } as unknown as Socket;
  gateway.handleConnection(client);
  const failure = { index: 0, total: 5, holding: true, lastError: 'Video sin datos.' };

  gateway.handleStatus(client, failure);
  now += 4_000;
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, failure.lastError);
  now += 15_001;
  gateway.handleStatus(client, { index: 0, total: 5, holding: true });
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);
  now += 4_000;
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, failure.lastError);

  gateway.handleDisconnect(client);
  assert.equal(gateway.getPlaybackStatus('lobby'), null);

  gateway.handleConnection(client);
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, null);
  now += 4_000;
  gateway.handleStatus(client, failure);
  assert.equal(gateway.getPlaybackStatus('lobby')?.lastError, failure.lastError);
  gateway.handleStatus(client, { index: 0, total: 5, lastError: null });
  assert.deepEqual(gateway.getPlaybackStatus('lobby'), {
    index: 0, total: 5, lastError: null, lastErrorDetail: null,
  });
});
