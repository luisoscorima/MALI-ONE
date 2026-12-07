import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionShiftService } from './educacion-shift.service';
import { stageAfterConversation } from './educacion-stages';

/**
 * Aplica hechos comerciales de EducacionChannelEvent de forma idempotente.
 * La recepción (ingest) y la aplicación se pueden comprobar por separado.
 */
@Injectable()
export class EducacionChannelApplyService {
  private readonly logger = new Logger(EducacionChannelApplyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly intake: EducacionIntakeService,
    private readonly shifts: EducacionShiftService,
  ) {}

  async applyPending(limit = 50) {
    const rows = await this.prisma.educacionChannelEvent.findMany({
      where: { processedAt: null },
      orderBy: [{ occurredAt: 'asc' }],
      take: Math.min(100, Math.max(1, limit)),
    });
    const results = [];
    for (const row of rows) {
      try {
        const outcome = await this.applyOne(row);
        if (outcome && typeof outcome === 'object' && 'deferred' in outcome && outcome.deferred) {
          results.push({ event_id: row.eventId, ok: true, outcome, deferred: true });
          continue;
        }
        await this.prisma.educacionChannelEvent.update({
          where: { id: row.id },
          data: { processedAt: new Date(), error: null },
        });
        results.push({ event_id: row.eventId, ok: true, outcome });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.prisma.educacionChannelEvent.update({
          where: { id: row.id },
          data: { error: message.slice(0, 500) },
        });
        results.push({ event_id: row.eventId, ok: false, error: message });
        this.logger.warn(`apply ${row.eventId}: ${message}`);
      }
    }
    return { processed: results.length, results };
  }

  private async applyOne(row: {
    eventId: string;
    eventType: string;
    payload: unknown;
  }) {
    const payload = (row.payload && typeof row.payload === 'object'
      ? row.payload
      : {}) as Record<string, unknown>;

    switch (row.eventType) {
      case 'meta.leadgen':
      case 'tiktok.leadgen':
      case 'widget.lead':
      case 'web.lead':
        return this.applyLeadgen(row.eventType, payload);
      case 'wa.message.inbound':
        return this.applyInboundMessage(payload);
      case 'wa.template.followup':
        return this.applyMessagingAttempt(payload, true);
      case 'wa.campaign.send':
        return this.applyMessagingAttempt(payload, false);
      case 'wa.message.ambiguous':
      case 'message.ambiguous':
        // Queda sin processedAt hasta que el asesor decida (linkMessage).
        return { deferred: true, reason: 'ambiguous_awaits_advisor' };
      default:
        return { skipped: true, reason: `tipo_no_comercial:${row.eventType}` };
    }
  }

  private async applyLeadgen(eventType: string, payload: Record<string, unknown>) {
    const channel = eventType.startsWith('meta') ? 'meta'
      : eventType.startsWith('tiktok') ? 'tiktok'
        : eventType.startsWith('widget') ? 'widget' : 'web';
    const externalId = String(payload.externalId ?? payload.leadgen_id ?? payload.id ?? '').trim();
    if (!externalId) throw new Error('leadgen sin externalId');

    const result = await this.intake.ingestCapture({
      sourceChannel: channel,
      externalId,
      category: (payload.category as 'ca' | 'ep' | 'general') || 'general',
      name: payload.name ? String(payload.name) : undefined,
      lastName: payload.lastName ? String(payload.lastName) : undefined,
      phone: payload.phone ? String(payload.phone) : undefined,
      email: payload.email ? String(payload.email) : undefined,
      interestCourse: payload.interestCourse ? String(payload.interestCourse) : undefined,
      interestSede: payload.interestSede ? String(payload.interestSede) : undefined,
      sourceLabel: payload.sourceLabel ? String(payload.sourceLabel) : channel,
      payload,
    });

    if (result.created && result.opportunity?.id) {
      const rotated = await this.shifts.rotateNewLead(result.opportunity.id);
      if (!rotated.assigned) {
        // Fuera de horario / sin conectados: plazo de reasignación desde apertura del próximo turno.
        const within = await this.shifts.isWithinActiveShift();
        if (!within) {
          const nextOpen = await this.shifts.nextShiftOpenAt();
          if (nextOpen) {
            await this.prisma.educacionOpportunity.update({
              where: { id: result.opportunity.id },
              data: { deadlineStartedAt: nextOpen },
            });
          }
        }
      }
    }
    return result;
  }

  private async resolveOpportunityId(payload: Record<string, unknown>): Promise<string | null> {
    if (payload.opportunityId) return String(payload.opportunityId);
    const waCycleId = Number(payload.waCycleId ?? 0);
    if (!Number.isInteger(waCycleId) || waCycleId < 1) return null;
    const row = await this.prisma.educacionOpportunity.findFirst({
      where: { waCycleId, closedAt: null },
      select: { id: true },
      orderBy: { updatedAt: 'desc' },
    });
    return row?.id ?? null;
  }

  private async applyInboundMessage(payload: Record<string, unknown>) {
    const opportunityId = await this.resolveOpportunityId(payload);
    const clearLink = payload.clearCycleLink === true
      || payload.attribution === 'clear';

    if (!opportunityId) {
      // Saludo / sin ciclo claro → queda por responder (no abre ciclo).
      return { linked: false, reason: 'sin_ciclo_claro_por_responder' };
    }

    if (!clearLink) {
      // Ambiguo: no auto-atribuir.
      await this.prisma.educacionChannelEvent.create({
        data: {
          eventId: `ambiguous:${payload.messageId ?? randomFallback()}`,
          eventType: 'wa.message.ambiguous',
          occurredAt: new Date(),
          payload: {
            ...payload,
            opportunityCandidates: payload.opportunityCandidates ?? [opportunityId],
          } as Prisma.InputJsonValue,
        },
      }).catch(() => undefined);
      return { linked: false, reason: 'ambiguo_requiere_asesor' };
    }

    // Respuesta del lead: reinicia contador; NO reasigna titular.
    const before = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      select: { advisorEmail: true, commercialAuthority: true, stageSlug: true },
    });
    if (before?.commercialAuthority === 'wa') return { linked: false, reason: 'autoridad_wa' };
    await this.shifts.registerAttempt({
      opportunityId,
      kind: 'messaging',
      platform: 'mali_whatsapp',
      resetOnReply: true,
      actorEmail: payload.actorEmail ? String(payload.actorEmail) : undefined,
      externalRef: payload.messageId ? String(payload.messageId) : undefined,
    });

    await this.prisma.educacionOpportunity.updateMany({
      where: { id: opportunityId, closedAt: null, commercialAuthority: 'one' },
      data: {
        stageSlug: stageAfterConversation(before?.stageSlug),
        stageChangeActor: 'mali-whatsapp',
        cameWithInbound: true,
        lastInteractionAt: new Date(),
        inactivitySide: 'team',
      },
    });
    return {
      linked: true,
      opportunity_id: opportunityId,
      advisor_preserved: before?.advisorEmail ?? null,
    };
  }

  private async applyMessagingAttempt(
    payload: Record<string, unknown>,
    countsTowardLimit: boolean,
  ) {
    const opportunityId = await this.resolveOpportunityId(payload);
    if (!opportunityId) return { recorded: false, reason: 'sin_opportunity' };

    // Plantilla/campaña: no cambia titular.
    const before = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      select: { advisorEmail: true },
    });
    const recorded = await this.shifts.registerAttempt({
      opportunityId,
      kind: 'messaging',
      platform: 'mali_whatsapp',
      countsTowardLimit,
      actorEmail: payload.actorEmail ? String(payload.actorEmail) : undefined,
      externalRef: payload.messageId ? String(payload.messageId) : undefined,
      notes: countsTowardLimit ? 'plantilla_seguimiento' : 'campaña_general',
    });
    const after = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      select: { advisorEmail: true },
    });
    return {
      ...recorded,
      advisor_preserved: before?.advisorEmail === after?.advisorEmail,
      advisor_email: after?.advisorEmail ?? null,
    };
  }
}

function randomFallback(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
