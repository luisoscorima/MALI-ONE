import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Client } from 'pg';
import { isBackgroundProcess } from '../../core/process-role';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { ProspectiaStageSyncService } from './prospectia/prospectia-stage-sync.service';

/**
 * LISTEN educacion_sync: los triggers de las colas ONE → WA y ONE → Prospectia avisan al confirmar,
 * y el proceso de fondo envía de inmediato. La vuelta cada 30 s de cada cola queda de respaldo.
 */
@Injectable()
export class EducacionSyncListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EducacionSyncListenerService.name);
  private client?: Client;
  private stopped = false;

  constructor(
    private readonly wa: EducacionWaStageSyncService,
    private readonly prospectia: ProspectiaStageSyncService,
  ) {}

  onModuleInit() {
    if (isBackgroundProcess()) void this.listen();
  }

  onModuleDestroy() {
    this.stopped = true;
    void this.client?.end().catch(() => undefined);
  }

  /** 'wa' | 'prospectia': qué cola recibió algo. */
  onNotification(queue: string | undefined) {
    const drain = queue === 'wa' ? this.wa.drain() : queue === 'prospectia' ? this.prospectia.drain() : null;
    void drain?.catch(error => this.logger.warn(`Envío inmediato (${queue}): ${error instanceof Error ? error.message : error}`));
  }

  private async listen(): Promise<void> {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString || this.stopped) return;
    const client = new Client({ connectionString });
    let retried = false;
    const retry = () => {
      if (retried || this.stopped) return;
      retried = true;
      client.removeAllListeners();
      void client.end().catch(() => undefined);
      setTimeout(() => { void this.listen(); }, 5_000).unref();
    };
    client.on('notification', message => this.onNotification(message.payload));
    client.on('error', retry);
    client.on('end', retry);
    try {
      await client.connect();
      await client.query('LISTEN educacion_sync');
      this.client = client;
    } catch (error) {
      this.logger.warn(`Aviso de colas no conectó: ${error instanceof Error ? error.message : error}`);
      retry();
    }
  }
}
