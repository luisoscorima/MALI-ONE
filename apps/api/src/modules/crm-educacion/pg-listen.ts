import type { Logger } from '@nestjs/common';
import { Client } from 'pg';

/** LISTEN con reconexión cada 5 s. Devuelve la función para cerrar la escucha. */
export function pgListen(channel: string, onPayload: (payload: string | undefined) => void, logger: Logger) {
  let stopped = false;
  let current: Client | undefined;
  const connect = async (): Promise<void> => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString || stopped) return;
    const client = new Client({ connectionString });
    current = client;
    let retried = false;
    const retry = () => {
      if (retried || stopped) return;
      retried = true;
      client.removeAllListeners();
      void client.end().catch(() => undefined);
      setTimeout(() => { void connect(); }, 5_000).unref();
    };
    client.on('notification', message => onPayload(message.payload));
    client.on('error', retry);
    client.on('end', retry);
    try {
      await client.connect();
      await client.query(`LISTEN ${channel}`);
    } catch (error) {
      logger.warn(`LISTEN ${channel} no conectó: ${error instanceof Error ? error.message : error}`);
      retry();
    }
  };
  void connect();
  return () => {
    stopped = true;
    void current?.end().catch(() => undefined);
  };
}
