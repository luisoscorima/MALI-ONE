import { Injectable, Logger } from '@nestjs/common';
import { WhatsappCrmClientService, type WaEducationQueueCycle } from '../crm/whatsapp-crm-client.service';

type Snapshot = { rows: WaEducationQueueCycle[]; status: 'ok' | 'stale' | 'unavailable' };

@Injectable()
export class EducacionWaQueueService {
  private readonly logger = new Logger(EducacionWaQueueService.name);
  private last: WaEducationQueueCycle[] | undefined;
  private expiresAt = 0;
  private retryAt = 0;
  private loading?: Promise<Snapshot>;

  constructor(private readonly client: WhatsappCrmClientService) {}

  /** Asesores de mali-whatsapp con rol y áreas; falla si mali-whatsapp no responde. */
  advisorDirectory() {
    return this.client.educationAdvisorDirectory();
  }

  /** correo → «Primer nombre Primer apellido» (catálogo de asesores de WA). */
  async advisorLabels() {
    try {
      return new Map((await this.client.educationAdvisorDirectory())
        .flatMap(advisor => advisor.email ? [[advisor.email.toLowerCase(), advisor.label] as const] : []));
    } catch {
      return new Map<string, string>();
    }
  }

  async history(id: number) {
    try {
      return await this.client.fetchEducationCycleHistory(id);
    } catch {
      return null;
    }
  }

  /** Un ciclo de WA cambió: la próxima lectura vuelve a pedir la cola (las lecturas simultáneas se agrupan). */
  invalidate() {
    this.expiresAt = 0;
    this.retryAt = 0;
  }

  read(): Promise<Snapshot> {
    if (this.last && Date.now() < this.expiresAt) return Promise.resolve({ rows: this.last, status: 'ok' });
    if (!this.client.configured || Date.now() < this.retryAt) return Promise.resolve(this.fallback());
    this.loading ??= this.refresh().finally(() => { this.loading = undefined; });
    return this.loading;
  }

  private fallback(): Snapshot {
    return this.last ? { rows: this.last, status: 'stale' } : { rows: [], status: 'unavailable' };
  }

  private async refresh(): Promise<Snapshot> {
    try {
      const rows: WaEducationQueueCycle[] = [];
      let cursor = 0;
      while (true) {
        const page = await this.client.fetchEducationQueueSnapshot(cursor);
        rows.push(...page.items);
        if (page.next === null) break;
        if (!Number.isSafeInteger(page.next) || page.next <= cursor) {
          throw new Error('Cursor de ciclos inválido');
        }
        cursor = page.next;
      }
      this.last = rows;
      this.expiresAt = Date.now() + 90_000;
      return { rows, status: 'ok' };
    } catch (cause) {
      this.logger.warn(`Cola de WhatsApp no disponible: ${cause instanceof Error ? cause.message : String(cause)}`);
      this.retryAt = Date.now() + 15_000;
      return this.fallback();
    }
  }
}
