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
  assert.equal(gateway.handleReady(client, { playlistId: 'base', durationsMs: [1_000] }).ok, true);
  const base = await gateway.handleHeartbeat(client, { screenKey: 'lobby' });
  assert.ok('clock' in base && base.clock);
  assert.equal(base.clock?.playlistId, 'base');
  assert.ok(base.clock?.syncId);

  effectivePlaylist = 'agenda';
  await gateway.catchUpScreen('lobby');
  assert.equal(socket.data.playlistId, 'agenda');
  assert.equal(gateway.handleReady(client, {
    screenKey: 'lobby',
    syncId: base.clock.syncId,
    playlistId: 'base',
    durationsMs: [9_000],
  }).ok, false);
  assert.equal(socket.data.playlistId, 'agenda');
  assert.ok(rooms.has('playlist:agenda'));
  assert.ok(!rooms.has('playlist:base'));

  assert.equal(gateway.handleReady(client, { playlistId: 'agenda', durationsMs: [2_000] }).ok, true);
  const agenda = await gateway.handleHeartbeat(client, { screenKey: 'lobby' });
  assert.ok('clock' in agenda && agenda.clock);
  assert.equal(agenda.clock?.playlistId, 'agenda');
  assert.notEqual(agenda.clock?.syncId, base.clock.syncId);
  assert.deepEqual(agenda.clock?.durationsMs, [2_000]);
});
