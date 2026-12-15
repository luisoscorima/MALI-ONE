import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isBackgroundProcess } from '../../core/process-role';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionShiftService } from './educacion-shift.service';
import { EDUCACION_CLOSE_REASONS, EDUCACION_OPEN_STAGES, normalizeEducacionStage } from './educacion-stages';
import { adoptAdvisor, advisorsForCategory, validEmail } from './educacion-advisor';
import { EducacionCaptacionService } from './educacion-captacion.service';
import { historicalClose, waReportedSale } from './educacion-captacion';
import { matchWhatsappLink } from '../links/whatsapp-ref.util';
import { EducacionWaQueueService } from './educacion-wa-queue.service';

const str = (value: unknown) => (value == null ? null : String(value).trim() || null);
const positiveInt = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
/** Espera a la llegada que suele crear el ciclo de mali-whatsapp antes de tratarlo como un ciclo sin llegada. */
export const WA_ARRIVAL_GRACE_MS = 2 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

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
    @Optional() private readonly captacion?: EducacionCaptacionService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
  ) {}

  private draining = false;

  /** La recepción solo aplica 5 eventos; esta tarea vacía el resto de la cola. */
  @Cron('*/30 * * * * *')
  async drain() {
    if (!isBackgroundProcess() || this.draining) return;
    this.draining = true;
    try {
      await this.applyPending(100);
    } finally {
      this.draining = false;
    }
  }

  async applyPending(limit = 50) {
    const rows = await this.prisma.educacionChannelEvent.findMany({
      // Los ambiguos esperan al asesor (linkMessage): no deben ocupar la cabeza de la cola.
      where: { processedAt: null, eventType: { notIn: ['wa.message.ambiguous', 'message.ambiguous'] } },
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
    occurredAt?: Date;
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
      case 'wa.message.outbound':
        return this.applyMessagingAttempt(payload, payload.massive === true ? 'masivo' : 'mali_whatsapp', row.occurredAt);
      case 'wa.campaign.send':
        return this.applyMessagingAttempt(payload, 'masivo', row.occurredAt);
      case 'education.cycle.insert':
      case 'education.cycle.update':
        return this.applyWaCycleEvent(payload, row.occurredAt ?? new Date());
      case 'education.lead.arrival':
        return this.applyWaArrival(payload, row.occurredAt ?? new Date());
      case 'wa.message.ambiguous':
      case 'message.ambiguous':
        // Queda sin processedAt hasta que el asesor decida (linkMessage).
        return { deferred: true, reason: 'ambiguous_awaits_advisor' };
      default:
        return { skipped: true, reason: `tipo_no_comercial:${row.eventType}` };
    }
  }

  /**
   * Un ciclo abierto en mali-whatsapp sin ninguna llegada (botón «Iniciar ciclo») no avisaría nunca a ONE:
   * ONE crea el suyo como registro del asesor. Si tuvo llegada, la llegada crea o une el ciclo.
   */
  private async applyWaCycleEvent(payload: Record<string, unknown>, occurredAt: Date) {
    const waCycleId = positiveInt(payload.wa_cycle_id);
    if (!waCycleId || payload.closed_at
      || await this.prisma.educacionOpportunity.findFirst({ where: { waCycleId }, select: { id: true } })) {
      return this.applyWaCycleStage(payload, occurredAt);
    }
    const age = Date.now() - occurredAt.getTime();
    if (age < WA_ARRIVAL_GRACE_MS) return { deferred: true, reason: 'espera_llegada' };
    // Una llegada unida a otro ciclo de la persona deja este ciclo de mali-whatsapp sin par en ONE a propósito.
    const arrival = await this.prisma.educacionChannelEvent.findFirst({
      where: { eventType: 'education.lead.arrival', payload: { path: ['wa_cycle_id'], equals: waCycleId } },
      select: { id: true },
    });
    if (arrival) return this.applyWaCycleStage(payload, occurredAt);
    const cycle = (await this.waQueue?.read())?.rows.find(row => row.id === waCycleId);
    if (!cycle) return age < DAY_MS ? { deferred: true, reason: 'ciclo_no_visible_en_wa' } : { skipped: true, reason: 'ciclo_no_visible_en_wa' };
    if (cycle.closed_at) return { skipped: true, reason: 'cerrado_en_wa' };
    return this.applyWaArrival({
      area: 'educacion', event_key: `cycle:${waCycleId}`, channel: 'other', source_label: 'Botón «Iniciar ciclo» en mali-whatsapp',
      wa_cycle_id: waCycleId, wa_contact_id: cycle.contact_id, conversation_id: cycle.conversation_id, category: cycle.category,
      name: cycle.name, last_name: cycle.last_name, phone: cycle.phone, email: cycle.email, document_id: cycle.dni,
      wa_username: cycle.wa_username, wa_user_id: cycle.whatsapp_user_id, course: cycle.interest_course,
      stage_slug: cycle.stage_slug, assigned_email: cycle.advisor_email, wa_last_interaction_at: cycle.last_interaction_at,
    }, new Date(cycle.started_at || occurredAt));
  }

  /**
   * Etapa escrita en mali-whatsapp → ONE arbitra: gana el último cambio,
   * salvo una venta confirmada por Caja. Igual valor = sin cambio (corta el eco).
   */
  private async applyWaCycleStage(payload: Record<string, unknown>, occurredAt: Date) {
    const waCycleId = Number(payload.wa_cycle_id);
    const toSlug = typeof payload.to_stage_slug === 'string' ? payload.to_stage_slug.trim() : '';
    // WA no permite quitar el asesor: un ciclo sin asesor no borra el de ONE.
    const advisorEmail = validEmail(payload.to_assigned_email);
    // Eventos anteriores a la migración de WA no traen el slug.
    if (!Number.isInteger(waCycleId) || (!toSlug && !advisorEmail)) return { skipped: true, reason: 'sin_etapa' };
    const opp = await this.prisma.educacionOpportunity.findFirst({
      where: { waCycleId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, stageSlug: true, closedAt: true, closeReason: true, paymentReviewPending: true, advisorEmail: true,
        activities: { where: { channel: 'stage' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { occurredAt: true } },
        ownershipChanges: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
      },
    });
    // Ciclo solo en WA (su llegada se unió a otro ciclo de ONE): no hay nada que escribir.
    if (!opp) return { skipped: true, reason: 'ciclo_solo_en_wa' };
    const advisor = advisorEmail ? await adoptAdvisor(this.prisma, {
      opportunityId: opp.id, currentEmail: opp.advisorEmail, closed: Boolean(opp.closedAt), email: advisorEmail,
      source: 'mali_whatsapp', occurredAt, lastOwnershipChangeAt: opp.ownershipChanges?.[0]?.createdAt,
    }) : undefined;
    const stage = toSlug
      ? await this.applyWaStage(opp, normalizeEducacionStage(toSlug), payload, occurredAt, advisorEmail)
      : { skipped: true, reason: 'sin_etapa' };
    return advisor ? { ...stage, advisor } : stage;
  }

  private async applyWaStage(opp: {
    id: string; stageSlug: string; closedAt: Date | null; closeReason: string | null;
    paymentReviewPending: boolean; activities: Array<{ occurredAt: Date }>;
  }, stage: string, payload: Record<string, unknown>, occurredAt: Date, advisorEmail: string | null) {
    if (opp.closedAt && opp.closeReason === 'venta_exitosa') return { skipped: true, reason: 'venta_confirmada' };
    // Venta exitosa solo la fija Caja al confirmar el pago (después de Pago reportado), nunca una herramienta.
    if (stage === 'venta_exitosa') return { skipped: true, reason: 'venta_solo_caja' };
    if (normalizeEducacionStage(opp.stageSlug) === stage) return { skipped: true, reason: 'sin_cambio' };
    if (opp.paymentReviewPending) return { skipped: true, reason: 'pago_en_revision' };
    const lastChange = opp.activities[0]?.occurredAt;
    if (lastChange && lastChange > occurredAt) return { skipped: true, reason: 'cambio_posterior_en_one' };
    const closes = (EDUCACION_CLOSE_REASONS as readonly string[]).includes(stage);
    // shortcut: no reabre en ONE un ciclo cerrado; WA abre un ciclo nuevo en vez de reabrir.
    if (opp.closedAt && !closes) return { skipped: true, reason: 'cerrado_en_one' };
    const closedAt = typeof payload.closed_at === 'string' ? new Date(payload.closed_at) : occurredAt;
    await this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        stageSlug: stage,
        // El evento de WA no trae quién cambió la etapa: se muestra el asesor del ciclo, como con Prospectia.
        stageChangeActor: advisorEmail ?? 'mali-whatsapp',
        stageChangeSource: 'mali_whatsapp',
        ...(closes ? {
          closeReason: stage,
          ...(opp.closedAt ? {} : {
            closedAt: Number.isNaN(closedAt.getTime()) ? occurredAt : closedAt,
            nextActionType: null, nextActionAt: null, nextActionOwnerEmail: null, deadlineStartedAt: null,
          }),
        } : {}),
      },
    });
    return { applied: true, opportunity_id: opp.id, stage };
  }

  /**
   * Fase 3: cada llegada registrada en mali-whatsapp crea o une un ciclo en ONE, con su captación.
   * Hasta la fase 5 asigna mali-whatsapp: no hay rotación; ONE adopta la etapa y el asesor del ciclo de mali-whatsapp.
   */
  private async applyWaArrival(payload: Record<string, unknown>, occurredAt: Date) {
    const area = str(payload.area);
    const eventKey = str(payload.event_key);
    if (!area || !eventKey) throw new Error('llegada sin area o event_key');
    const externalId = `${area}:${eventKey}`;
    const arrival: Record<string, unknown> = { ...payload, occurred_at: occurredAt.toISOString() };
    // En Educación solo ONE reconoce sus enlaces, con el primer mensaje; trae el curso, el programa y la sede del enlace.
    if (['organic_wa', 'other', ''].includes(str(arrival.channel) ?? '') && payload.first_message_text && this.captacion) {
      const catalog = await this.captacion.linkCatalog();
      const hit = matchWhatsappLink(str(payload.first_message_text), catalog);
      const link = hit && !hit.ambiguous ? catalog.find(item => item.slug === hit.slug) : undefined;
      if (hit && link) {
        Object.assign(arrival, {
          channel: 'mali_one_link', source_key: hit.slug, source_label: hit.tags[0] ?? hit.slug, link_match: 'one',
          course: str(arrival.course) ?? link.curso ?? null, programa: link.programa ?? null, sede: link.sede ?? null,
        });
      }
    }
    const waCycleId = positiveInt(payload.wa_cycle_id);
    const waContactId = positiveInt(payload.wa_contact_id);
    const sourceLabel = str(arrival.source_label) ?? 'mali-whatsapp';

    const category = ['ca', 'ep'].includes(String(payload.category)) ? payload.category as 'ca' | 'ep' : 'general';
    const result = await this.intake.ingestCapture({
      sourceChannel: 'wa_mirror', externalId, category,
      name: str(payload.name) ?? undefined, lastName: str(payload.last_name) ?? undefined,
      phone: str(payload.phone) ?? undefined, email: str(payload.email) ?? undefined,
      documentId: str(payload.document_id) ?? undefined, waUserId: str(payload.wa_user_id) ?? undefined,
      waUsername: str(payload.wa_username) ?? undefined, waContactId, waCycleId,
      interestCourse: sourceLabel.toLowerCase() === 'redireccionamiento' ? undefined : str(arrival.course) ?? undefined,
      interestSede: str(arrival.sede) ?? undefined,
      sourceLabel, payload: arrival,
    });
    const opportunityId = String(result.opportunity.id);
    const chat = positiveInt(payload.conversation_id);
    if (chat) {
      const key = { opportunityId, system: 'mali_whatsapp', externalId: String(chat) };
      // ON CONFLICT DO NOTHING: dos llegadas del mismo chat pueden aplicarse a la vez (api y api-worker).
      await this.prisma.educacionConversation.createMany({
        data: [{ ...key, channel: 'whatsapp', createdAt: occurredAt }], skipDuplicates: true,
      });
    }
    if (result.joined) {
      const reopened = await this.reopenAfterMigration(opportunityId, payload, occurredAt);
      return reopened ? { ...result, reopened } : result;
    }
    if (!waCycleId) return result;
    const current = await this.prisma.educacionOpportunity.findUnique({ where: { id: opportunityId }, select: { waCycleId: true, category: true } });
    if (current?.waCycleId !== waCycleId) {
      // Se unió a un ciclo de ONE ya enlazado a otro ciclo de mali-whatsapp: se conserva el primero y se revisa.
      await this.prisma.educacionOpportunity.update({ where: { id: opportunityId }, data: { requiresReview: true } });
      return { ...result, wa_cycle_conflict: { kept: current?.waCycleId ?? null, incoming: waCycleId } };
    }
    const adopted = await this.applyWaCycleStage({
      wa_cycle_id: waCycleId, to_stage_slug: payload.stage_slug, to_assigned_email: payload.assigned_email,
    }, occurredAt);
    if (result.created) await this.keepPreviousAdvisor(opportunityId, current.category);
    // Último contacto real de mali-whatsapp, no la hora en que ONE recibió la llegada (cuenta para la inactividad).
    const lastWa = str(payload.wa_last_interaction_at);
    if (result.created && lastWa && !Number.isNaN(Date.parse(lastWa))) {
      await this.prisma.educacionOpportunity.update({ where: { id: opportunityId }, data: { lastInteractionAt: new Date(lastWa) } });
    }
    if (waReportedSale(payload)) {
      // Venta exitosa solo la fija Caja: la venta de mali-whatsapp pasa a «Pago reportado», a la espera de Caja.
      // También si se unió a un ciclo abierto de ONE (decisión de Luis): uno cerrado o ya en pago no se toca.
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.educacionOpportunity.updateMany({
          where: { id: opportunityId, closedAt: null, stageSlug: { notIn: ['pago_reportado', 'venta_exitosa'] } },
          data: {
            stageSlug: 'pago_reportado', closedAt: null, closeReason: null,
            stageChangeActor: 'migración', stageChangeSource: 'migracion_venta',
            stageChangeNote: 'Venta o pago reportado en mali-whatsapp; falta que Caja confirme el pago (migración)',
            nextActionType: null, nextActionAt: null,
          },
        });
        // No baja a «Pago reportado» la venta en mali-whatsapp.
        if (count || result.created) await tx.educacionWaStageSync.deleteMany({ where: { opportunityId } });
      });
      return { ...result, adopted, sale: 'pago_reportado' };
    }
    // shortcut: solo cierra al crear; si el proceso cae entre crear y cerrar, el reintento ya no cierra (revisar con el control de la fase 4).
    const close = result.created ? historicalClose(payload, occurredAt, new Date(), current.category) : null;
    if (!close) return { ...result, adopted };
    await this.prisma.$transaction([
      this.prisma.educacionOpportunity.update({
        where: { id: opportunityId },
        data: {
          stageSlug: close.closeReason, closeReason: close.closeReason, closedAt: close.closedAt,
          stageChangeActor: 'migración', stageChangeSource: close.source, stageChangeNote: close.note,
          nextActionType: null, nextActionAt: null, nextActionOwnerEmail: null, deadlineStartedAt: null,
        },
      }),
      // El cierre de la migración queda solo en ONE: no cierra el ciclo en mali-whatsapp.
      this.prisma.educacionWaStageSync.deleteMany({ where: { opportunityId } }),
    ]);
    return { ...result, adopted, closed: close.note };
  }

  /**
   * Un ciclo nuevo sin asesor toma el del ciclo más reciente de la persona (primero los abiertos), si sigue atendiendo
   * esa línea en mali-whatsapp. Si no, espera el reparto. Solo ONE asigna: mali-whatsapp ya no hereda el asesor.
   */
  private async keepPreviousAdvisor(opportunityId: string, category: string) {
    if (!this.waQueue) return null;
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId }, select: { personId: true, advisorEmail: true, closedAt: true },
    });
    if (!opp || opp.advisorEmail || opp.closedAt) return null;
    const last = await this.prisma.educacionOpportunity.findFirst({
      where: { personId: opp.personId, id: { not: opportunityId }, advisorEmail: { not: null } },
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      select: { advisorEmail: true },
    });
    const email = validEmail(last?.advisorEmail);
    if (!email) return null;
    const directory = await this.waQueue.advisorDirectory().catch(() => null);
    const area = category === 'ca' || category === 'ep' ? category : 'general';
    if (!directory || !advisorsForCategory(directory, area).includes(email)) return null;
    return adoptAdvisor(this.prisma, {
      opportunityId, currentEmail: null, closed: false, email, source: 'asesor_anterior',
      reason: 'Mismo asesor del ciclo anterior de la persona',
    });
  }

  /** Un ciclo cerrado por inactividad en la migración se reabre solo si la persona vuelve a escribir. */
  private async reopenAfterMigration(opportunityId: string, payload: Record<string, unknown>, occurredAt: Date) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      // El trigger de historial pasa el origen del cambio de etapa a EducacionCrmActivity.
      select: { closedAt: true, activities: { where: { channel: 'stage' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { externalSystem: true } } },
    });
    if (!opp?.closedAt || opp.activities[0]?.externalSystem !== 'migracion_inactividad' || occurredAt <= opp.closedAt) return null;
    const waStage = normalizeEducacionStage(str(payload.stage_slug) ?? '');
    // La etapa abierta de mali-whatsapp evita un eco distinto al sincronizar.
    const stageSlug = (EDUCACION_OPEN_STAGES as readonly string[]).includes(waStage) ? waStage : 'por_contactar';
    await this.prisma.educacionOpportunity.update({
      where: { id: opportunityId },
      data: {
        stageSlug, closedAt: null, closeReason: null,
        stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp',
        stageChangeNote: 'Volvió a escribir después de la migración',
        nextActionType: 'primer_contacto', nextActionAt: occurredAt,
      },
    });
    return stageSlug;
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
      select: { advisorEmail: true, stageSlug: true },
    });
    // El cliente escribió: reinicia toques. La etapa no cambia (Por contactar sigue hasta que le escribamos).
    await this.shifts.registerAttempt({ opportunityId, channel: 'mali_whatsapp', resetOnReply: true });
    await this.prisma.educacionOpportunity.updateMany({
      where: { id: opportunityId, closedAt: null },
      data: { cameWithInbound: true },
    });
    return {
      linked: true,
      opportunity_id: opportunityId,
      advisor_preserved: before?.advisorEmail ?? null,
    };
  }

  private async applyMessagingAttempt(
    payload: Record<string, unknown>,
    channel: 'mali_whatsapp' | 'masivo',
    occurredAt?: Date,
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
      channel,
      at: occurredAt,
      actorEmail: payload.actorEmail ? String(payload.actorEmail) : undefined,
      externalRef: payload.messageId ? String(payload.messageId) : undefined,
      notes: channel === 'masivo' ? 'masivo' : payload.templateName ? 'plantilla_seguimiento' : undefined,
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
