import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { isBackgroundProcess } from '../../core/process-role';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { ProspectiaStageSyncService } from './prospectia/prospectia-stage-sync.service';
import { pgListen } from './pg-listen';

/**
 * LISTEN educacion_sync: los triggers de las colas ONE → WA y ONE → Prospectia avisan al confirmar,
 * y el proceso de fondo envía de inmediato. La vuelta cada 30 s de cada cola queda de respaldo.
 */
@Injectable()
export class EducacionSyncListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EducacionSyncListenerService.name);
  private stop?: () => void;

  constructor(
    private readonly wa: EducacionWaStageSyncService,
    private readonly prospectia: ProspectiaStageSyncService,
  ) {}

  onModuleInit() {
    if (isBackgroundProcess()) this.stop = pgListen('educacion_sync', queue => this.onNotification(queue), this.logger);
  }

  onModuleDestroy() {
    this.stop?.();
  }

  /** 'wa' | 'prospectia': qué cola recibió algo. */
  onNotification(queue: string | undefined) {
    const drain = queue === 'wa' ? this.wa.drain() : queue === 'prospectia' ? this.prospectia.drain() : null;
    void drain?.catch(error => this.logger.warn(`Envío inmediato (${queue}): ${error instanceof Error ? error.message : error}`));
  }
}
