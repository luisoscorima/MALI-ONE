import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isBackgroundProcess } from '../../core/process-role';
import { PrismaService } from '../../core/prisma/prisma.service';
import { WhatsappCrmClientService } from '../crm/whatsapp-crm-client.service';
import { EDUCACION_CLOSE_REASONS, EDUCACION_OPEN_STAGES, normalizeEducacionStage } from './educacion-stages';
import { EducacionWaQueueService } from './educacion-wa-queue.service';

/** Etapa que ONE envía a WA: el motivo de cierre si es una etapa de cierre, si no la etapa actual. */
export function waStageFor(cycle: { stageSlug: string; closedAt: Date | null; closeReason: string | null }) {
  const reason = cycle.closedAt && cycle.closeReason ? normalizeEducacionStage(cycle.closeReason) : null;
  return reason && (EDUCACION_CLOSE_REASONS as readonly string[]).includes(reason)
    ? reason : normalizeEducacionStage(cycle.stageSlug);
}

/**
 * Conciliación inicial de ciclos abiertos en ambos sistemas: gana la etapa más avanzada del embudo,
 * salvo Pago reportado, que solo pone ONE. null = sin cambio o no comparable (cierres).
 */
export function reconcileWinner(oneStage: string, waStage: string): 'one' | 'wa' | null {
  const one = normalizeEducacionStage(oneStage);
  const wa = normalizeEducacionStage(waStage);
  const order = EDUCACION_OPEN_STAGES as readonly string[];
  if (one === wa || !order.includes(one) || !order.includes(wa)) return null;
  if (wa === 'pago_reportado') return 'one';
  return order.indexOf(one) > order.indexOf(wa) ? 'one' : 'wa';
}

/** Cola ONE → mali-whatsapp (EducacionWaStageSync), con reintentos. */
@Injectable()
export class EducacionWaStageSyncService {
  private readonly logger = new Logger(EducacionWaStageSyncService.name);
  private running = false;
  /** Llegó un aviso mientras se enviaba: se vuelve a revisar al terminar. */
  private again = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wa: WhatsappCrmClientService,
    private readonly waQueue: EducacionWaQueueService,
  ) {}

  /** Iguala etapas distintas entre ONE y WA (gana la más avanzada). Sin apply solo devuelve el plan. */
  async reconcileStages(apply: boolean, onlyIds?: string[]) {
    const snapshot = await this.waQueue.read();
    if (snapshot.status !== 'ok') throw new Error('No se pudo leer los ciclos de mali-whatsapp');
    const waCycles = new Map(snapshot.rows.map(row => [row.id, row]));
    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null }, closedAt: null, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
      select: { id: true, waCycleId: true, stageSlug: true, paymentReviewPending: true },
    });
    const plan = { toWa: [] as string[], toOne: [] as string[], skipped: {} as Record<string, number> };
    const skip = (reason: string) => { plan.skipped[reason] = (plan.skipped[reason] ?? 0) + 1; };
    const changes: Array<{ id: string; winner: 'one' | 'wa'; stage: string; detail: string }> = [];
    for (const opp of opps) {
      const cycle = waCycles.get(opp.waCycleId!);
      if (!cycle) { skip('sin_ciclo_wa'); continue; }
      if (cycle.closed_at) { skip('cerrado_en_wa'); continue; }
      const winner = reconcileWinner(opp.stageSlug, cycle.stage_slug);
      if (!winner) { if (normalizeEducacionStage(opp.stageSlug) !== normalizeEducacionStage(cycle.stage_slug)) skip('no_comparable'); continue; }
      if (winner === 'wa' && opp.paymentReviewPending) { skip('pago_en_revision'); continue; }
      const detail = `${normalizeEducacionStage(opp.stageSlug)} (ONE) vs ${normalizeEducacionStage(cycle.stage_slug)} (WA)`;
      (winner === 'one' ? plan.toWa : plan.toOne).push(detail);
      changes.push({ id: opp.id, winner, stage: normalizeEducacionStage(cycle.stage_slug), detail });
    }
    if (apply) {
      for (const change of changes) {
        if (change.winner === 'one') {
          await this.requeueWa(change.id);
        } else {
          await this.prisma.educacionOpportunity.updateMany({
            where: { id: change.id, closedAt: null },
            data: { stageSlug: change.stage, stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp', stageChangeNote: 'Conciliación inicial ONE ↔ WA' },
          });
        }
      }
    }
    const summary = (items: string[]) => Object.entries(items.reduce<Record<string, number>>((acc, item) => {
      acc[item] = (acc[item] ?? 0) + 1; return acc;
    }, {})).sort((a, b) => b[1] - a[1]).map(([detail, total]) => ({ detail, total }));
    return {
      applied: apply, compared: opps.length,
      to_wa: { total: plan.toWa.length, by_case: summary(plan.toWa) },
      to_one: { total: plan.toOne.length, by_case: summary(plan.toOne) },
      skipped: plan.skipped,
    };
  }

  private requeueWa(opportunityId: string) {
    return this.prisma.educacionWaStageSync.upsert({
      where: { opportunityId },
      create: { opportunityId },
      update: { revision: { increment: 1 }, attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
  }

  /** Los titulares externos sin correspondencia en ONE quedan para revisión. */
  async reconcileAdvisors(apply: boolean, onlyIds?: string[]) {
    const snapshot = await this.waQueue.read();
    if (snapshot.status !== 'ok') throw new Error('No se pudo leer los ciclos de mali-whatsapp');
    const waCycles = new Map(snapshot.rows.map(row => [row.id, row]));
    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null }, closedAt: null, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
      select: { id: true, waCycleId: true, advisorEmail: true },
    });
    const counts = { same: 0, to_wa: 0, review: 0, conflict_kept_one: 0 };

    for (const opp of opps) {
      const cycle = waCycles.get(opp.waCycleId!);
      if (!cycle || cycle.closed_at) continue;
      const one = opp.advisorEmail?.trim().toLowerCase() || null;
      const wa = cycle.advisor_email?.trim().toLowerCase() || null;
      if (one === wa) counts.same += 1;
      else if (!one) counts.review += 1;
      else {
        if (wa) counts.conflict_kept_one += 1; else counts.to_wa += 1;

      }
    }
    if (apply) throw new Error('Usa la revisión de titulares para evitar sobrescribir asignaciones');
    return { applied: apply, compared: opps.length, ...counts };
  }

  @Cron('*/30 * * * * *')
  async drain() {
    if (!isBackgroundProcess() || process.env.WA_STAGE_SYNC_ENABLED !== '1'
      || !this.wa.configured) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    this.again = false;
    try {
      const pending = await this.prisma.educacionWaStageSync.findMany({
        where: { nextAttemptAt: { lte: new Date() } },
        orderBy: [{ nextAttemptAt: 'asc' }, { opportunityId: 'asc' }],
        take: 30,
        select: { opportunityId: true },
      });
      for (let offset = 0; offset < pending.length; offset += 3) {
        await Promise.all(pending.slice(offset, offset + 3).map(row => this.publish(row.opportunityId)));
      }
    } catch (error) {
      this.logger.warn(`No se pudo procesar la cola de etapas WA: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
      if (this.again) void this.drain();
    }
  }

  async publish(opportunityId: string) {
    await this.prisma.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(20261210::integer, hashtext(${opportunityId})) AS acquired`;
      if (!lock?.acquired) return;
      const task = await tx.educacionWaStageSync.findUnique({
        where: { opportunityId },
        include: { opportunity: { select: {
          waCycleId: true, stageSlug: true, closeReason: true, closedAt: true, advisorEmail: true,
          nextActionOwnerEmail: true, paymentReviewPending: true, beneficiaryPersonId: true,
          person: { select: { name: true, lastName: true, email: true, documentId: true } },
          activities: { where: { channel: 'stage' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { actorEmail: true } },
        } } },
      });
      if (!task || task.nextAttemptAt > new Date()) return;
      const current = { opportunityId, revision: task.revision };
      const cycle = task.opportunity;
      if (!cycle.waCycleId) {
        await tx.educacionWaStageSync.deleteMany({ where: current });
        return;
      }
      try {
        await this.wa.setEducationCycleStage(cycle.waCycleId, waStageFor(cycle), cycle.activities[0]?.actorEmail);
        // Solo con un pago reportado y el cliente como alumno: los datos de otro alumno nunca van al contacto.
        if (cycle.paymentReviewPending && !cycle.beneficiaryPersonId) {
          await this.wa.setEducationCycleContact(cycle.waCycleId, cycle.person);
        }
        // Cobertura temporal: el chat WA sigue a nextActionOwnerEmail si cubre; el titular en ONE no cambia.
        if (!cycle.closedAt) {
          const assignee = (cycle.nextActionOwnerEmail || cycle.advisorEmail || '').trim().toLowerCase() || null;
          const result = await this.wa.setEducationCycleAssignee(cycle.waCycleId, assignee);
          // Una venta anulada por Caja se reabre solo en ONE: mali-whatsapp no reabre ciclos.
          if (!result.changed && !['sin_cambio', 'ciclo_cerrado'].includes(result.reason ?? '')) {
            throw new Error(`Asignación WA pendiente: ${result.reason ?? 'respuesta inválida'}`);
          }
        }
        // Un cambio más reciente conserva su propia revisión para la siguiente ejecución.
        await tx.educacionWaStageSync.deleteMany({ where: current });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error al sincronizar mali-whatsapp';
        const delay = Math.min(900, 30 * 2 ** Math.min(task.attempts, 5));
        await tx.educacionWaStageSync.updateMany({
          where: current,
          data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + delay * 1000), lastError: message.slice(0, 300) },
        });
        this.logger.warn(`Etapa WA pendiente para ${opportunityId}: ${message}`);
      }
    }, { timeout: 30_000 });
  }
}
