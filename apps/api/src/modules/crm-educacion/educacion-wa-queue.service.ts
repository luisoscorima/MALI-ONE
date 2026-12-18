import { Injectable, Logger } from '@nestjs/common';
import { WhatsappCrmClientService, type WaEducationQueueCycle } from '../crm/whatsapp-crm-client.service';

type Snapshot = { rows: WaEducationQueueCycle[]; status: 'ok' | 'stale' | 'unavailable' };
type UnreadSnapshot = {
  rows: Array<{ id: number; contact_id: number }>;
  status: 'ok' | 'stale' | 'unavailable';
};

@Injectable()
export class EducacionWaQueueService {
  private readonly logger = new Logger(EducacionWaQueueService.name);
  private last: WaEducationQueueCycle[] | undefined;
  private expiresAt = 0;
  private retryAt = 0;
  private loading?: Promise<Snapshot>;
  private lastUnread: Array<{ id: number; contact_id: number }> | undefined;
  private unreadExpiresAt = 0;
  private unreadRetryAt = 0;
  private unreadLoading?: Promise<UnreadSnapshot>;

  constructor(private readonly client: WhatsappCrmClientService) {}

  /** Asesores de mali-whatsapp con rol y áreas; falla si mali-whatsapp no responde. */
  advisorDirectory() {
    return this.client.educationAdvisorDirectory();
  }

  /** Ciclo de WA → phone_number_id de la línea de su último chat. Usa la copia guardada si WA no responde. */
  async lineByCycle(): Promise<Map<number, string>> {
    const { rows } = await this.read();
    return new Map(rows.flatMap(row => row.wa_phone_number_id ? [[row.id, row.wa_phone_number_id] as const] : []));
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
    this.invalidateUnread();
  }

  /** Solo no leídos: invalidar en cada evento de canal sin tirar el snapshot pesado. */
  invalidateUnread() {
    this.unreadExpiresAt = 0;
    this.unreadRetryAt = 0;
  }

  read(): Promise<Snapshot> {
    if (this.last && Date.now() < this.expiresAt) return Promise.resolve({ rows: this.last, status: 'ok' });
    if (!this.client.configured || Date.now() < this.retryAt) return Promise.resolve(this.fallback());
    this.loading ??= this.refresh().finally(() => { this.loading = undefined; });
    return this.loading;
  }

  /** Enlaces al chat, que casi no cambian: responde con la última copia y la renueva de fondo. */
  readLast(): Promise<Snapshot> {
    const next = this.read();
    return this.last ? Promise.resolve(this.fallback()) : next;
  }

  /** Pendientes / badge: solo ids con inbox_unread (caché 20 s). */
  readUnread(): Promise<UnreadSnapshot> {
    if (this.lastUnread && Date.now() < this.unreadExpiresAt) {
      return Promise.resolve({ rows: this.lastUnread, status: 'ok' });
    }
    if (!this.client.configured || Date.now() < this.unreadRetryAt) {
      return Promise.resolve(this.unreadFallback());
    }
    this.unreadLoading ??= this.refreshUnread().finally(() => { this.unreadLoading = undefined; });
    return this.unreadLoading;
  }

  private fallback(): Snapshot {
    return this.last ? { rows: this.last, status: 'stale' } : { rows: [], status: 'unavailable' };
  }

  private unreadFallback(): UnreadSnapshot {
    return this.lastUnread
      ? { rows: this.lastUnread, status: 'stale' }
      : { rows: [], status: 'unavailable' };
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

  private async refreshUnread(): Promise<UnreadSnapshot> {
    try {
      const page = await this.client.fetchEducationUnreadCycles();
      this.lastUnread = page.items;
      this.unreadExpiresAt = Date.now() + 20_000;
      return { rows: page.items, status: 'ok' };
    } catch (cause) {
      this.logger.warn(`No leídos WA no disponibles: ${cause instanceof Error ? cause.message : String(cause)}`);
      this.unreadRetryAt = Date.now() + 10_000;
      return this.unreadFallback();
    }
  }
}
