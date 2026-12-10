import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import { isHttpProcess } from '../../core/process-role';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { pgListen } from './pg-listen';

/**
 * LISTEN educacion_changed en la API: cada cambio de ciclo, gestión, venta o evento de WA
 * se reenvía a las pantallas abiertas (SSE), que recargan sin intervención del usuario.
 */
@Injectable()
export class EducacionLiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EducacionLiveService.name);
  readonly changes = new Subject<string>();
  private stop?: () => void;

  constructor(private readonly waQueue: EducacionWaQueueService) {}

  onModuleInit() {
    if (isHttpProcess()) this.stop = pgListen('educacion_changed', source => this.onChange(source ?? 'one'), this.logger);
  }

  onModuleDestroy() {
    this.stop?.();
    this.changes.complete();
  }

  onChange(source: string) {
    // Un ciclo de WA cambió: la copia en memoria de su cola ya no sirve.
    if (source === 'wa') this.waQueue.invalidate();
    this.changes.next(source);
  }
}
