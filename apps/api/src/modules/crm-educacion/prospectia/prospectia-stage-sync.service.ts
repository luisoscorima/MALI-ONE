import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isBackgroundProcess } from '../../../core/process-role';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { commercialStagesCatalog, normalizeEducacionStage } from '../educacion-stages';
import { ProspectiaClientService, prospectiaOnlyConversationIds } from './prospectia-client.service';
import { prospectiaArrival, prospectiaContactOf } from './prospectia-ingest.service';

const stageNames = new Map(commercialStagesCatalog().stages.map(stage => [stage.slug, stage.label]));

@Injectable()
export class ProspectiaStageSyncService {
  private readonly logger = new Logger(ProspectiaStageSyncService.name);
  private running = false;
  /** Llegó un aviso mientras se enviaba: se vuelve a revisar al terminar. */
  private again = false;

  constructor(private readonly prisma: PrismaService, private readonly prospectia: ProspectiaClientService) {}

  @Cron('*/30 * * * * *')
  async drain() {
    if (!isBackgroundProcess() || process.env.PROSPECTIA_STAGE_SYNC_ENABLED !== '1'
      || !this.prospectia.enabled) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    this.again = false;
    try {
      const pending = await this.prisma.educacionProspectiaStageSync.findMany({
        where: {
          nextAttemptAt: { lte: new Date() },
          opportunity: {
            prospectiaConversationId: prospectiaOnlyConversationIds() ? { in: prospectiaOnlyConversationIds()! } : { not: null },
            requiresReview: false,
          },
        },
        orderBy: [{ nextAttemptAt: 'asc' }, { opportunityId: 'asc' }],
        take: 9,
        select: { opportunityId: true },
      });
      if (!pending.length) return;
      if (!await this.prospectia.hasCommercialStageAttribute()) {
        this.logger.warn('Falta el atributo de conversación «Estados CRM» (mali_one_stage) en Prospectia');
        return;
      }
      for (let offset = 0; offset < pending.length; offset += 3) {
        await Promise.all(pending.slice(offset, offset + 3).map(row => this.publish(row.opportunityId)));
      }
    } catch (error) {
      this.logger.warn(`No se pudo procesar la cola de etapas Prospectia: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
      if (this.again) void this.drain();
    }
  }

  private async publish(opportunityId: string) {
    await this.prisma.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(20261204::integer, hashtext(${opportunityId})) AS acquired`;
      if (!lock?.acquired) return;
      const task = await tx.educacionProspectiaStageSync.findUnique({
        where: { opportunityId },
        include: { opportunity: { select: {
          channel: true, captures: prospectiaArrival, stageSlug: true, closeReason: true,
          closedAt: true, prospectiaConversationId: true, externalId: true, requiresReview: true, advisorEmail: true,
        } } },
      });
      if (!task || task.nextAttemptAt > new Date()) return;
      const cycle = task.opportunity;
      if (!cycle.prospectiaConversationId || cycle.requiresReview) return;

      const current = { opportunityId, revision: task.revision };
      try {
        const conversationId = cycle.prospectiaConversationId;
        const contactId = prospectiaContactOf(cycle);
        const stage = stageNames.get(normalizeEducacionStage(
          (cycle.closedAt && cycle.closeReason) || cycle.stageSlug,
        ));
        const bindings = await tx.educacionOpportunity.count({ where: { prospectiaConversationId: conversationId } });
        if (!stage || !Number.isSafeInteger(contactId) || contactId <= 0 || bindings !== 1) {
          throw new Error('Revisa la etapa y el vínculo único de la conversación en ONE');
        }
        await this.prospectia.setCommercialStage(conversationId, contactId, stage);
        // El asesor viaja con la etapa; si no existe en Prospectia se deja el que tenga allá.
        if (cycle.advisorEmail && !cycle.closedAt
          && await this.prospectia.assignConversation(conversationId, cycle.advisorEmail) === 'asesor_no_existe_en_prospectia') {
          this.logger.warn(`${cycle.advisorEmail} no tiene cuenta en Prospectia: la conversación ${conversationId} conserva su asignado`);
        }
        // Un cambio comercial más reciente conserva su propia revisión para la siguiente ejecución.
        await tx.educacionProspectiaStageSync.deleteMany({ where: current });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error al sincronizar Prospectia';
        const delay = Math.min(900, 30 * 2 ** Math.min(task.attempts, 5));
        await tx.educacionProspectiaStageSync.updateMany({
          where: current,
          data: {
            attempts: { increment: 1 },
            nextAttemptAt: new Date(Date.now() + delay * 1000),
            lastError: message.slice(0, 300),
          },
        });
        this.logger.warn(`Etapa Prospectia pendiente para ${opportunityId}: ${message}`);
      }
    }, { timeout: 30_000 });
  }
}
