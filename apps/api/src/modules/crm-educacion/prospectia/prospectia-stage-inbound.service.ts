import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isBackgroundProcess } from '../../../core/process-role';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { EDUCACION_OPEN_STAGES, educacionStageFromLabel, normalizeEducacionStage } from '../educacion-stages';
import { EducacionOpportunityService } from './educacion-opportunity.service';
import { adoptAdvisor, validEmail } from '../educacion-advisor';
import { recordReply, recordTouch } from '../educacion-touch';
import { PROSPECTIA_STAGE_ATTRIBUTE, ProspectiaClientService, prospectiaOnlyConversationIds } from './prospectia-client.service';

/**
 * Prospectia → ONE: «Estados CRM» (mali_one_stage) de la conversación.
 * Pasa por las mismas reglas que un cambio manual en ONE; si ONE la rechaza, reenvía su etapa.
 */
@Injectable()
export class ProspectiaStageInboundService {
  private readonly logger = new Logger(ProspectiaStageInboundService.name);
  private cursor = '';
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly prospectia: ProspectiaClientService,
    private readonly opportunities: EducacionOpportunityService,
  ) {}

  get enabled() {
    return process.env.PROSPECTIA_STAGE_SYNC_ENABLED === '1' && this.prospectia.enabled;
  }

  /** message_created: mensaje del asesor = toque por Prospectia; del cliente = reinicia los toques. */
  async applyMessage(conversationId: number, messageId: number) {
    const only = prospectiaOnlyConversationIds();
    if (only && !only.includes(conversationId)) return { skipped: true, reason: 'fuera_de_prueba' };
    const bound = await this.prisma.educacionOpportunity.findMany({
      where: { prospectiaConversationId: conversationId, closedAt: null }, select: { id: true }, take: 2,
    });
    if (bound.length !== 1) return { skipped: true, reason: 'vinculo_no_unico' };
    const message = await this.prospectia.conversationMessage(conversationId, messageId);
    if (!message) return { skipped: true, reason: 'mensaje_no_cuenta' };
    const opportunityId = bound[0].id;
    return this.prisma.$transaction(async (tx): Promise<Record<string, unknown>> => message.from === 'client'
      ? recordReply(tx, opportunityId, message.at)
      : recordTouch(tx, {
        opportunityId, channel: 'prospectia', at: message.at, actorEmail: message.email, externalRef: `prospectia:${messageId}`,
      }));
  }

  /**
   * highestWins (revisión periódica): ante etapas distintas gana la de mayor rango; si Prospectia
   * va por debajo, ONE le reenvía la suya. El webhook (cambio deliberado) aplica aunque baje.
   */
  /**
   * assigneeChanged: el aviso dice que cambió el asesor de la conversación; solo entonces ONE adopta
   * el asesor de Prospectia (hay asesores de ONE que no existen en Prospectia y no deben pisarse).
   */
  async applyConversation(conversationId: number, opts: { highestWins?: boolean; assigneeChanged?: boolean } = {}): Promise<{
    applied?: boolean; stage?: string; skipped?: boolean; reason?: string; message?: string; advisor?: string;
  }> {
    const only = prospectiaOnlyConversationIds();
    if (only && !only.includes(conversationId)) return { skipped: true, reason: 'fuera_de_prueba' };
    const bound = await this.prisma.educacionOpportunity.findMany({
      where: { prospectiaConversationId: conversationId },
      select: {
        id: true, externalId: true, stageSlug: true, closedAt: true, closeReason: true, advisorEmail: true,
        prospectiaStageSync: { select: { opportunityId: true } },
      },
      take: 2,
    });
    if (bound.length !== 1) return { skipped: true, reason: 'vinculo_no_unico' };
    const opp = bound[0];
    // ONE tiene un cambio sin enviar: ese envío gana y corrige Prospectia.
    if (opp.prospectiaStageSync) return { skipped: true, reason: 'envio_pendiente' };
    // Se lee la conversación en la API: el webhook solo avisa, no se confía en su contenido.
    const conversation = await this.prospectia.getConversation(conversationId);
    if (conversation.meta?.sender?.id !== Number(opp.externalId)) return { skipped: true, reason: 'contacto_distinto' };
    const assigneeEmail = validEmail(conversation.meta?.assignee?.email);
    const advisor = opts.assigneeChanged && assigneeEmail ? await adoptAdvisor(this.prisma, {
      opportunityId: opp.id, currentEmail: opp.advisorEmail, closed: Boolean(opp.closedAt),
      email: assigneeEmail, source: 'prospectia',
    }) : undefined;
    const stage = await this.applyStage(opp, conversation, assigneeEmail, opts);
    return advisor ? { ...stage, advisor } : stage;
  }

  private async applyStage(
    opp: { id: string; stageSlug: string; closedAt: Date | null; closeReason: string | null },
    conversation: { custom_attributes?: Record<string, unknown> | null },
    assigneeEmail: string | null, opts: { highestWins?: boolean },
  ) {
    const stage = educacionStageFromLabel(conversation.custom_attributes?.[PROSPECTIA_STAGE_ATTRIBUTE]);
    if (!stage) return { skipped: true, reason: 'sin_etapa' };
    const current = normalizeEducacionStage((opp.closedAt && opp.closeReason) || opp.stageSlug);
    if (stage === current) return { skipped: true, reason: 'sin_cambio' };
    const order = EDUCACION_OPEN_STAGES as readonly string[];
    if (opts.highestWins && order.includes(stage) && order.includes(current) && order.indexOf(stage) < order.indexOf(current)) {
      await this.requeue(opp.id);
      return { skipped: true, reason: 'menor_rango' };
    }
    try {
      await this.opportunities.patchCommercial(opp.id, { stageSlug: stage }, {
        // Prospectia no informa quién editó el atributo: se muestra el asesor asignado.
        actorEmail: assigneeEmail ?? 'Prospectia', isCoordinator: true, source: 'prospectia',
      });
      return { applied: true, stage };
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      await this.requeue(opp.id);
      return { skipped: true, reason: 'rechazada', message: error.message };
    }
  }

  /** ONE reenvía su etapa a Prospectia. */
  private requeue(opportunityId: string) {
    return this.prisma.educacionProspectiaStageSync.upsert({
      where: { opportunityId },
      create: { opportunityId },
      update: { revision: { increment: 1 }, attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
  }

  /** Respaldo del webhook: recorre por tandas los ciclos abiertos vinculados. */
  @Cron('0 */5 * * * *')
  async reconcile() {
    if (!isBackgroundProcess() || !this.enabled || this.running) return;
    this.running = true;
    try {
      // shortcut: solo ciclos abiertos, 25 cada 5 min (cursor en memoria); si hay miles abiertos, pasar a un cursor persistente.
      const rows = await this.prisma.educacionOpportunity.findMany({
        where: {
          prospectiaConversationId: prospectiaOnlyConversationIds() ? { in: prospectiaOnlyConversationIds()! } : { not: null },
          closedAt: null, id: { gt: this.cursor },
        },
        orderBy: { id: 'asc' },
        take: 25,
        select: { id: true, prospectiaConversationId: true },
      });
      this.cursor = rows.length < 25 ? '' : rows[rows.length - 1].id;
      for (const row of rows) {
        await this.applyConversation(row.prospectiaConversationId!, { highestWins: true }).catch(error =>
          this.logger.warn(`Etapa Prospectia → ONE (${row.id}): ${error instanceof Error ? error.message : String(error)}`));
      }
    } finally {
      this.running = false;
    }
  }
}
