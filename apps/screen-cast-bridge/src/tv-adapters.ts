import dgram from 'node:dgram';
import net from 'node:net';
import WebSocket from 'ws';

export type PowerAction = 'ON' | 'OFF';
export type ControlProtocol = 'NONE' | 'MDC' | 'CONSUMER_WS';

export type PowerResult = 'SENT' | 'FAILED' | 'TOKEN_REQUIRED';

function normalizeMac(mac: string): Buffer {
  const hex = mac.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 12) throw new Error(`MAC inválida: ${mac}`);
  return Buffer.from(hex, 'hex');
}

/** Wake-on-LAN magic packet to broadcast. */
export async function wakeOnLan(mac: string): Promise<void> {
  const macBuf = normalizeMac(mac);
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) {
    macBuf.copy(packet, 6 + i * 6);
  }
  await new Promise<void>((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 0, packet.length, 9, '255.255.255.255', (err) => {
        socket.close();
        if (err) reject(err);
        else resolve();
      });
    });
  });
}

/**
 * Minimal Samsung MDC power off (TCP 1515).
 * Frame: AA 11 FF 01 00 XX  — power off payload simplified for QB/QM series.
 * Prefer @weejewel/samsung-mdc in production for TLS/PIN models.
 */
export async function mdcPowerOff(ip: string, port = 1515): Promise<void> {
  const id = 0xff;
  const cmd = 0x11;
  const data = Buffer.from([0x00]); // OFF
  const body = Buffer.from([cmd, id, data.length, ...data]);
  let checksum = 0;
  for (const b of body) checksum = (checksum + b) & 0xff;
  const frame = Buffer.from([0xaa, ...body, checksum]);

  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({ host: ip, port }, () => {
      socket.write(frame);
      socket.end();
    });
    socket.setTimeout(5_000);
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('MDC timeout'));
    });
    socket.once('error', reject);
    socket.once('close', () => resolve());
  });
}

/**
 * Consumer SmartThings / Samsung remote WS (port 8002).
 * Sends KEY_POWER once (toggle). Caller must enforce anti double-off.
 */
export async function consumerPowerOff(
  ip: string,
  token: string,
  appName = 'MaliScreenCast',
): Promise<void> {
  if (!token) {
    const err = new Error('TOKEN_REQUIRED');
    (err as Error & { code?: string }).code = 'TOKEN_REQUIRED';
    throw err;
  }
  const nameB64 = Buffer.from(appName).toString('base64');
  const url =
    `wss://${ip}:8002/api/v2/channels/samsung.remote.control` +
    `?name=${encodeURIComponent(nameB64)}` +
    `&token=${encodeURIComponent(token)}`;

  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(url, {
      rejectUnauthorized: false,
      handshakeTimeout: 8_000,
    });
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('CONSUMER_WS timeout'));
    }, 10_000);

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          method: 'ms.remote.control',
          params: {
            Cmd: 'Click',
            DataOfCmd: 'KEY_POWER',
            Option: 'false',
            TypeOfRemote: 'SendRemoteKey',
          },
        }),
      );
      setTimeout(() => {
        clearTimeout(timer);
        ws.close();
        resolve();
      }, 400);
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function pairConsumerTv(
  ip: string,
  timeoutMs: number,
  appName = 'MaliScreenCast',
): Promise<{ status: 'PAIRED' | 'TIMEOUT' | 'FAILED'; token?: string; detail?: string }> {
  const nameB64 = Buffer.from(appName).toString('base64');
  const url =
    `wss://${ip}:8002/api/v2/channels/samsung.remote.control` +
    `?name=${encodeURIComponent(nameB64)}`;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      result: { status: 'PAIRED' | 'TIMEOUT' | 'FAILED'; token?: string; detail?: string },
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    const timer = setTimeout(
      () => finish({ status: 'TIMEOUT' }),
      Math.max(5_000, timeoutMs),
    );

    let ws: WebSocket;
    try {
      ws = new WebSocket(url, {
        rejectUnauthorized: false,
        handshakeTimeout: 8_000,
      });
    } catch (err) {
      finish({
        status: 'FAILED',
        detail: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          event?: string;
          data?: { token?: string };
        };
        if (msg.event === 'ms.channel.connect' && msg.data?.token) {
          finish({ status: 'PAIRED', token: msg.data.token });
        }
      } catch {
        /* ignore parse errors */
      }
    });
    ws.on('error', (err) => {
      finish({ status: 'FAILED', detail: err.message });
    });
  });
}

export async function handlePower(input: {
  action: PowerAction;
  protocol: ControlProtocol;
  mac: string | null;
  ip: string | null;
  token?: string;
}): Promise<{ result: PowerResult; detail?: string }> {
  try {
    if (input.action === 'ON') {
      if (!input.mac) return { result: 'FAILED', detail: 'MAC requerida' };
      await wakeOnLan(input.mac);
      return { result: 'SENT' };
    }

    if (!input.ip) return { result: 'FAILED', detail: 'IP requerida' };

    if (input.protocol === 'MDC') {
      await mdcPowerOff(input.ip);
      return { result: 'SENT' };
    }

    if (input.protocol === 'CONSUMER_WS') {
      if (!input.token) return { result: 'TOKEN_REQUIRED' };
      await consumerPowerOff(input.ip, input.token);
      return { result: 'SENT' };
    }

    return { result: 'FAILED', detail: 'Protocolo no soportado' };
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'TOKEN_REQUIRED' || (err instanceof Error && err.message === 'TOKEN_REQUIRED')) {
      return { result: 'TOKEN_REQUIRED' };
    }
    return {
      result: 'FAILED',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
