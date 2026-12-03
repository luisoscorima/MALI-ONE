import { io, type Socket } from 'socket.io-client';
import { handlePower, pairConsumerTv, type ControlProtocol } from './tv-adapters.js';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Falta ${name}`);
    process.exit(1);
  }
  return value;
}

const apiUrl = requiredEnv('SCREEN_CAST_API_URL').replace(/\/$/, '');
const bridgeId = requiredEnv('SCREEN_CAST_BRIDGE_ID');
const bridgeSecret = requiredEnv('SCREEN_CAST_BRIDGE_SECRET');

const socketPath = process.env.SCREEN_CAST_SOCKET_PATH?.trim() || '/socket.io/';

console.log(`[bridge] connecting to ${apiUrl}/screen-cast as ${bridgeId}`);

const socket: Socket = io(`${apiUrl}/screen-cast`, {
  path: socketPath,
  transports: ['websocket'],
  auth: { bridgeId, bridgeSecret },
  reconnection: true,
  reconnectionDelay: 2_000,
  reconnectionDelayMax: 15_000,
});

socket.on('connect', () => {
  console.log('[bridge] connected');
});

socket.on('disconnect', (reason) => {
  console.warn('[bridge] disconnected', reason);
});

socket.on('connect_error', (err) => {
  console.error('[bridge] connect_error', err.message);
});

setInterval(() => {
  if (!socket.connected) return;
  socket.emit('bridge:heartbeat');
}, 20_000);

socket.on(
  'screen:power',
  async (payload: {
    monitorId?: string;
    action?: 'ON' | 'OFF';
    mac?: string | null;
    ip?: string | null;
    protocol?: ControlProtocol;
    token?: string;
  }) => {
    if (!payload?.monitorId || !payload.action || !payload.protocol) {
      return;
    }
    console.log(
      `[bridge] power ${payload.action} monitor=${payload.monitorId} via ${payload.protocol}`,
    );
    const outcome = await handlePower({
      action: payload.action,
      protocol: payload.protocol,
      mac: payload.mac ?? null,
      ip: payload.ip ?? null,
      token: payload.token,
    });
    socket.emit('bridge:power-ack', {
      monitorId: payload.monitorId,
      action: payload.action,
      result: outcome.result,
      detail: outcome.detail,
    });
  },
);

socket.on(
  'bridge:pair-tv',
  async (payload: {
    monitorId?: string;
    ip?: string;
    mac?: string | null;
    timeoutMs?: number;
  }) => {
    if (!payload?.monitorId || !payload.ip) return;
    console.log(`[bridge] pair-tv monitor=${payload.monitorId} ip=${payload.ip}`);
    const result = await pairConsumerTv(
      payload.ip,
      payload.timeoutMs ?? 45_000,
    );
    socket.emit('bridge:pair-ack', {
      monitorId: payload.monitorId,
      status: result.status,
      token: result.token,
      detail: result.detail,
    });
  },
);
