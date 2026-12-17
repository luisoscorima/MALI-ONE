import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject, type Subscription } from 'rxjs';
import { isHttpProcess } from '../../core/process-role';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { pgListen } from './pg-listen';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';

/**
 * LISTEN educacion_changed en la API: cada cambio de ciclo, gestión, venta o evento de WA
 * se reenvía a las pantallas abiertas (SSE), que recargan sin intervención del usuario.
 */
@Injectable()
export class EducacionLiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EducacionLiveService.name);
  readonly changes = new Subject<string>();
  private stop?: () => void;
  private unread?: Subscription;

  constructor(private readonly waQueue: EducacionWaQueueService, private readonly prospectia: ProspectiaClientService) {}

  onModuleInit() {
    if (isHttpProcess()) {
      this.stop = pgListen('educacion_changed', source => this.onChange(source ?? 'one'), this.logger);
      void this.waQueue.read(); // tarda segundos: se lee al arrancar para que la primera ficha no la espere
    }
    this.unread = this.prospectia.unreadChanged.subscribe(() => this.changes.next('prospectia'));
  }

  onModuleDestroy() {
    this.stop?.();
    this.unread?.unsubscribe();
    this.changes.complete();
  }

  onChange(source: string) {
    // Evento de canal: refrescar no leídos; el snapshot pesado solo se invalida si algo lo pide.
    if (source === 'wa') this.waQueue.invalidateUnread();
    this.changes.next(source);
  }
}
