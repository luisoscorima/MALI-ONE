import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { WaEducationQueueCycle } from '../crm/whatsapp-crm-client.service';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { REASSIGN_DAYS, toReassignWhere } from './educacion-shift.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';
import { recordReply, recordTouch, type TouchChannel } from './educacion-touch';
import { missingSaleData } from './educacion-sale-data';
import { EducacionCaptacionService } from './educacion-captacion.service';
import { classifyWaChannel, type Captacion, type LinkSourceMap } from './educacion-captacion';
import { advisorsForCategory, pickLeastLoaded } from './educacion-advisor';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import {
  EDUCACION_LEGACY_STAGE_MAP,
  limaDayKey,
  normalizeEducacionStage,
  type EducacionCloseReason,
} from './educacion-stages';

const stagesToReview = ['por_contactar', 'contactado', 'seguimiento', 'negociacion'];

/** Canal de origen → valores de EducacionOpportunity.channel. */
export const EDUCACION_ORIGIN_CHANNELS = {
  whatsapp: ['wa_mirror'],
  prospectia: ['prospectia'],
  web: ['widget', 'web'],
  meta: ['meta'],
  tiktok: ['tiktok'],
  anura: ['anura'],
  manual: ['manual'],
} as const satisfies Record<string, readonly string[]>;
export type EducacionOrigin = keyof typeof EDUCACION_ORIGIN_CHANNELS;

/** Canales por los que se interactúa con el lead (chats, llamadas, gestiones). */
export const EDUCACION_INTERACTION_CHANNELS = ['whatsapp', 'prospectia', 'anura', 'manual', 'none'] as const;
export type EducacionInteraction = (typeof EDUCACION_INTERACTION_CHANNELS)[number];
const historicalReview: Prisma.EducacionOpportunityWhereInput = {
  closedAt: null,
  nextActionType: null,
  stageSlug: { in: stagesToReview },
};
const registeredTask: Prisma.EducacionOpportunityWhereInput = { nextActionType: { not: null } };
const waReviewStages = new Set([...stagesToReview, 'evaluando', 'interesado', 'promesa_de_compra']);

function assertOneWriter(opportunity: { commercialAuthority?: string }) {
  if (opportunity.commercialAuthority === 'wa') {
    throw new ConflictException('Este ciclo se gestiona en mali-whatsapp');
  }
}

function waFlags(cycle: WaEducationQueueCycle) {
  const stage = normalizeEducacionStage(cycle.stage_slug);
  const actionDate = !cycle.closed_at && stage === 'promesa_de_compra' ? cycle.promise_at : null;
  const review = !cycle.closed_at && !actionDate && (cycle.requires_review || waReviewStages.has(stage));
  return { stage, actionDate, review };
}

export type QueueBucket = 'pending' | 'active' | 'closed';
// Pendientes: por contactar, más los no leídos y las observaciones para hoy de cualquier etapa (decisión de Luis).
const PENDING_STAGES = ['por_contactar'];
const ACTIVE_STAGES = ['contactado', 'evaluando', 'interesado', 'promesa_de_compra', 'pago_reportado'];

/** Una etapa y sus nombres antiguos aún guardados. */
function rawStageSlugs(stage: string) {
  return [stage, ...Object.keys(EDUCACION_LEGACY_STAGE_MAP).filter(old => EDUCACION_LEGACY_STAGE_MAP[old] === stage)];
}

/** Fin del día en Lima (UTC-5, sin horario de verano). */
function endOfLimaDay(now: Date) {
  return new Date(`${limaDayKey(now)}T23:59:59.999-05:00`);
}

function inBucket(cycle: WaEducationQueueCycle, bucket: QueueBucket, now: Date) {
  if (bucket === 'closed') return Boolean(cycle.closed_at);
  if (cycle.closed_at) return false;
  const stage = normalizeEducacionStage(cycle.stage_slug);
  if (bucket === 'active') return ACTIVE_STAGES.includes(stage);
  const { actionDate } = waFlags(cycle);
  return PENDING_STAGES.includes(stage) || Boolean(cycle.unread)
    || Boolean(actionDate && Date.parse(actionDate) <= endOfLimaDay(now).getTime());
}

/** Igual que toReassignWhere, para ciclos que solo viven en mali-whatsapp. */
export function waToReassign(cycle: WaEducationQueueCycle, now: Date) {
  const assigned = cycle.assigned_at ? Date.parse(cycle.assigned_at) : NaN;
  return !cycle.closed_at && Boolean(waOwner(cycle)) && normalizeEducacionStage(cycle.stage_slug) === 'por_contactar'
    && assigned <= now.getTime() - REASSIGN_DAYS * 24 * 60 * 60_000;
}

function waOwner(cycle: WaEducationQueueCycle) {
  return cycle.advisor_email?.trim().toLowerCase() || null;
}

export function whatsappConversationUrl(id?: number | null) {
  if (!id) return null;
  const base = process.env.WHATSAPP_CRM_PUBLIC_URL || 'https://whatsapp.mali.pe';
  return new URL(`/conversations/${id}`, base).href;
}

export function prospectiaConversationUrl(id?: number | null) {
  if (!id) return null;
  return `https://prospectia.attachmedia.com/app/accounts/${encodeURIComponent(process.env.PROSPECTIA_ACCOUNT_ID?.trim() || '21')}/conversations/${id}`;
}

function asIso(value: string | Date | null | undefined) {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const text = String(value).trim();
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString();
}

/** Captación de un ciclo que solo está en mali-whatsapp: su primera llegada (canal y etiqueta del enlace). */
function waCaptacion(cycle: WaEducationQueueCycle, links: LinkSourceMap) {
  return captacionDto(classifyWaChannel(cycle.channel, cycle.source_label, links), cycle.started_at);
}

export function captacionDto(c: Pick<Captacion, 'source' | 'medium' | 'campaign' | 'detail' | 'system'> | null, at?: Date | string | null) {
  if (!c?.source) return null;
  return { source: c.source, medium: c.medium, campaign: c.campaign, detail: c.detail, system: c.system, at: asIso(at ?? null) };
}

function waQueueItem(cycle: WaEducationQueueCycle, email: string, coordinator: boolean, links: LinkSourceMap = new Map()) {
  const owner = waOwner(cycle);
  const { stage, actionDate, review } = waFlags(cycle);
  return {
    id: `wa-cycle-${cycle.id}`,
    origin: 'wa' as const,
    commercial_authority: 'wa' as const,
    wa_cycle_id: cycle.id,
    wa_contact_id: cycle.contact_id,
    // shortcut: todo usuario con crm_educacion ve el detalle (solo lectura); acotar por rol cuando se defina.
    can_open: true,
    stage_slug: stage,
    category: cycle.category,
    channel: cycle.channel || 'wa',
    source_label: cycle.source_label || 'mali-whatsapp',
    interest_course: cycle.interest_course,
    interest_sede: null,
    advisor_email: owner,
    next_action_type: actionDate ? 'consultar_pago' : null,
    next_action_at: actionDate,
    closed_at: cycle.closed_at,
    close_reason: null,
    last_contact_at: asIso(cycle.last_interaction_at ?? cycle.updated_at),
    unread: Boolean(cycle.unread),
    captacion: waCaptacion(cycle, links),
    requires_review_for_action: review,
    created_at: cycle.started_at,
    updated_at: cycle.updated_at,
    person: { id: `wa-cycle-${cycle.id}`, name: cycle.name, last_name: cycle.last_name, phone: null, email: null },
    beneficiary: null,
  };
}

/** Ficha de la persona con los datos que Caja necesita para boletear. */
function saleFicha(person: {
  id: string; name: string | null; lastName: string | null; phone: string | null; email: string | null;
  documentId: string | null; birthDate: Date | null; district: string | null;
}) {
  return {
    id: person.id, name: person.name, last_name: person.lastName, phone: person.phone, email: person.email,
    document_id: person.documentId, birth_date: person.birthDate?.toISOString().slice(0, 10) ?? null, district: person.district,
  };
}

@Injectable()
export class EducacionCycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly waQueue?: EducacionWaQueueService,
    private readonly prospectia?: ProspectiaClientService,
    private readonly captacion?: EducacionCaptacionService,
    private readonly waStageSync?: EducacionWaStageSyncService,
  ) {}

  private async readStandaloneWa() {
    const snapshot = await this.waQueue?.read();
    if (!snapshot?.rows.length) return { rows: [], status: snapshot?.status ?? 'unavailable' } as const;
    const links = await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null } }, select: { waCycleId: true }, distinct: ['waCycleId'],
    });
    const linked = new Set(links.map(link => link.waCycleId));
    return { rows: snapshot.rows.filter(row => !linked.has(row.id)), status: snapshot.status };
  }

  /**
   * Primera gestión / intento desde la ficha.
   * Sin intercambio → Contactado.
   * Conversación efectiva → Evaluando (si aún estaba en una etapa inicial).
   */
  async registerFirstContact(input: {
    opportunityId: string;
    outcome: 'no_exchange' | 'conversation';
    channel?: 'call' | 'whatsapp' | 'other';
    actorEmail: string;
    notes?: string;
    /** Resultado técnico Anura (si aplica). */
    technicalResult?: string;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const now = new Date();
    const channel: TouchChannel = input.channel === 'call' ? 'llamada' : input.channel === 'whatsapp' ? 'mali_whatsapp' : 'manual';

    return this.prisma.$transaction(async (tx) => {
      await tx.educacionCrmActivity.create({
        data: {
          opportunityId: opp.id,
          waCycleId: opp.waCycleId,
          waContactId: opp.waContactId,
          channel: input.channel ?? 'other',
          direction: 'outbound',
          occurredAt: now,
          actorEmail: input.actorEmail,
          result: input.outcome === 'conversation' ? 'reached' : 'attempted',
          notes: input.notes?.trim() || null,
          externalSystem: input.technicalResult ? 'anura' : 'manual',
          payload: input.technicalResult
            ? { technicalResult: input.technicalResult }
            : undefined,
        },
      });
      // Por contactar → Contactado. Con conversación, el cliente respondió: se reinician los toques.
      await recordTouch(tx, {
        opportunityId: opp.id, channel, platform: input.technicalResult ? 'anura' : 'manual', at: now,
        actorEmail: input.actorEmail, notes: input.notes?.trim() || null,
      });
      if (input.outcome === 'conversation') await recordReply(tx, opp.id, now);
      return tx.educacionOpportunity.findUniqueOrThrow({
        where: { id: opp.id }, include: { person: true, beneficiary: true },
      });
    });
  }

  /** Coordinador asigna un ciclo de la cola al asesor. */
  async assignFromQueue(input: {
    opportunityId: string;
    advisorEmail: string;
    actorEmail: string;
    isCoordinator: boolean;
    reason?: string;
  }) {
    if (!input.isCoordinator) {
      throw new ForbiddenException('Solo el coordinador puede asignar desde la cola');
    }
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const toEmail = input.advisorEmail.trim().toLowerCase();
    const fromEmail = opp.advisorEmail;
    const now = new Date();

    const reason = input.reason?.trim() || 'Asignación manual desde cola';
    return this.prisma.$transaction(async (tx) => {
      // Un asesor por lead: los demás ciclos abiertos de la persona pasan al mismo asesor.
      const siblings = await tx.educacionOpportunity.findMany({
        where: {
          personId: opp.personId, id: { not: opp.id }, closedAt: null, commercialAuthority: 'one',
          NOT: { advisorEmail: { equals: toEmail, mode: 'insensitive' } },
        },
        select: { id: true, advisorEmail: true },
      });
      await tx.educacionOwnershipChange.createMany({
        data: [{ id: opp.id, advisorEmail: fromEmail }, ...siblings].map(row => ({
          id: randomUUID(),
          opportunityId: row.id,
          fromEmail: row.advisorEmail,
          toEmail,
          actorEmail: input.actorEmail,
          source: 'coordinator',
          reason: row.id === opp.id ? reason : `${reason} (mismo lead)`,
        })),
      });
      if (siblings.length) {
        await tx.educacionOpportunity.updateMany({
          where: { id: { in: siblings.map(row => row.id) } },
          data: { advisorEmail: toEmail, nextActionOwnerEmail: toEmail },
        });
      }
      return tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          advisorEmail: toEmail,
          nextActionOwnerEmail: toEmail,
          nextActionType: opp.nextActionType ?? 'primer_contacto',
          nextActionAt: opp.nextActionAt ?? now,
          deadlineStartedAt: opp.deadlineStartedAt ?? now,
        },
        include: { person: true, beneficiary: true },
      });
    });
  }

  /**
   * Reparto automático de los ciclos abiertos sin asesor, los más antiguos primero. Modo «carga»: al asesor comercial
   * con menos ciclos abiertos (la regla que usaba mali-whatsapp). Modo «equitativo»: la misma cantidad a cada asesor,
   * sin mirar lo que ya tiene. Cada uno pasa por assignFromQueue.
   */
  async distributeUnassigned(input: {
    categoria: string; modo?: 'carga' | 'equitativo'; actorEmail: string; isCoordinator: boolean;
  }) {
    if (!input.isCoordinator) throw new ForbiddenException('Solo el coordinador puede repartir la cola');
    if (!this.waQueue || !this.waStageSync) throw new BadRequestException('mali-whatsapp no configurado: no hay lista de asesores');
    const directory = await this.waQueue.advisorDirectory();
    const categoria = input.categoria === 'all' ? null : input.categoria;
    const where: Prisma.EducacionOpportunityWhereInput = {
      closedAt: null, commercialAuthority: 'one', OR: [{ advisorEmail: null }, { advisorEmail: '' }],
      ...(categoria === 'otros' ? { category: { notIn: ['ca', 'ep'] } } : categoria ? { category: categoria } : {}),
    };
    // Antes de repartir, los que ya tienen asesor en mali-whatsapp lo toman (no se le cambia el dueño a un chat).
    const linked = await this.prisma.educacionOpportunity.findMany({
      where: { ...where, waCycleId: { not: null } }, select: { id: true },
    });
    const adopted = linked.length ? (await this.waStageSync.reconcileAdvisors(true, linked.map(row => row.id))).to_one : 0;
    const pending = await this.prisma.educacionOpportunity.findMany({
      where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, category: true },
    });
    const open = input.modo === 'equitativo' ? [] : await this.prisma.educacionOpportunity.groupBy({
      by: ['advisorEmail'], where: { closedAt: null, advisorEmail: { not: null } }, _count: { _all: true },
    });
    // Equitativo: solo cuenta lo repartido en esta vuelta. shortcut: el sobrante va a los primeros por correo; rotarlo si se nota.
    const workload = new Map(open.map(row => [row.advisorEmail!.toLowerCase(), row._count._all]));
    const byArea = new Map<string, number>();
    for (const opp of pending) {
      const area = opp.category === 'ca' || opp.category === 'ep' ? opp.category : 'general';
      const advisor = pickLeastLoaded(advisorsForCategory(directory, area), workload);
      if (!advisor) continue;
      // shortcut: sin bloqueo; si dos coordinadores reparten a la vez, el segundo puede reasignar un ciclo recién repartido.
      const fresh = await this.prisma.educacionOpportunity.findUnique({ where: { id: opp.id }, select: { advisorEmail: true, closedAt: true } });
      if (fresh?.advisorEmail || fresh?.closedAt) continue;
      await this.assignFromQueue({
        opportunityId: opp.id, advisorEmail: advisor, actorEmail: input.actorEmail, isCoordinator: true,
        reason: input.modo === 'equitativo' ? 'Reparto automático (equitativo)' : 'Reparto automático (menos ciclos abiertos)',
      });
      workload.set(advisor, (workload.get(advisor) ?? 0) + 1);
      byArea.set(area, (byArea.get(area) ?? 0) + 1);
    }
    const by_area = [...byArea].map(([area, assigned]) => ({ area, assigned }));
    return { assigned: by_area.reduce((sum, row) => sum + row.assigned, 0), by_area, kept_wa_advisor: adopted };
  }

  /** Reasignación manual (solo coordinador) con motivo. */
  async reassignOwner(input: {
    opportunityId: string;
    toEmail: string;
    actorEmail: string;
    isCoordinator: boolean;
    reason: string;
  }) {
    if (!input.isCoordinator) {
      throw new ForbiddenException('Solo el coordinador puede reasignar el ciclo a otro asesor');
    }
    if (!input.reason?.trim()) {
      throw new BadRequestException('Indica el motivo de reasignación');
    }
    return this.assignFromQueue({
      opportunityId: input.opportunityId,
      advisorEmail: input.toEmail,
      actorEmail: input.actorEmail,
      isCoordinator: true,
      reason: input.reason,
    }).then(async (updated) => {
      await this.prisma.educacionOwnershipChange.updateMany({
        where: {
          opportunityId: input.opportunityId,
          actorEmail: input.actorEmail,
          source: 'coordinator',
        },
        data: { source: 'coordinator', reason: input.reason.trim() },
      });
      return updated;
    });
  }

  /** Cubrir tarea puntual sin cambiar titular. */
  async coverTask(input: {
    opportunityId: string;
    actorEmail: string;
    notes?: string;
    result?: 'attempted' | 'reached' | 'no_answer' | 'other';
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const now = new Date();
    await this.prisma.educacionCrmActivity.create({
      data: {
        opportunityId: opp.id,
        waCycleId: opp.waCycleId,
        channel: 'other',
        direction: 'outbound',
        occurredAt: now,
        actorEmail: input.actorEmail,
        result: input.result ?? 'attempted',
        notes: `[cobertura] asesor=${opp.advisorEmail ?? 'sin asesor'}; ${input.notes ?? ''}`.trim(),
        externalSystem: 'manual',
      },
    });
    await this.prisma.educacionOwnershipChange.create({
      data: {
        id: randomUUID(),
        opportunityId: opp.id,
        fromEmail: opp.advisorEmail,
        toEmail: opp.advisorEmail,
        actorEmail: input.actorEmail,
        source: 'cover_task',
        reason: 'Cobertura puntual con el mismo asesor',
      },
    });
    return {
      opportunity_id: opp.id,
      advisor_email: opp.advisorEmail,
      covered_by: input.actorEmail,
      titular_preserved: true,
    };
  }

  /**
   * Confirma resultado comercial de una llamada Anura sobre el ciclo.
   * Conserva el resultado técnico en la actividad.
   */
  async confirmAnuraCommercial(input: {
    opportunityId: string;
    activityId?: string;
    producedConversation: boolean;
    actorEmail: string;
    technicalResult?: string;
    notes?: string;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);

    if (input.activityId) {
      await this.prisma.educacionCrmActivity.update({
        where: { id: input.activityId },
        data: {
          result: input.producedConversation ? 'reached' : 'attempted',
          notes: input.notes?.trim() || undefined,
          payload: {
            technicalResult: input.technicalResult,
            commercialConfirmed: true,
            producedConversation: input.producedConversation,
            confirmedBy: input.actorEmail,
          },
        },
      });
    }

    if (input.producedConversation) {
      const now = new Date();
      return this.prisma.$transaction(async (tx) => {
        await recordTouch(tx, {
          opportunityId: opp.id, channel: 'llamada', platform: 'anura', at: now,
          actorEmail: input.actorEmail, notes: input.notes?.trim() || null,
        });
        await recordReply(tx, opp.id, now);
        return tx.educacionOpportunity.findUniqueOrThrow({ where: { id: opp.id } });
      });
    }
    return this.registerFirstContact({
      opportunityId: opp.id,
      outcome: 'no_exchange',
      channel: 'call',
      actorEmail: input.actorEmail,
      notes: input.notes,
      technicalResult: input.technicalResult,
    });
  }

  /** Asesor vincula mensaje ambiguo a un ciclo o lo marca consulta general. */
  async linkMessage(input: {
    opportunityId?: string | null;
    markGeneralInquiry?: boolean;
    eventId?: string;
    actorEmail: string;
    waMessageId?: string;
    notes?: string;
  }) {
    if (input.markGeneralInquiry) {
      if (input.eventId) {
        await this.prisma.educacionChannelEvent.updateMany({
          where: { eventId: input.eventId, processedAt: null },
          data: {
            processedAt: new Date(),
            error: null,
            payload: undefined,
          },
        });
      }
      return {
        linked: false,
        general_inquiry: true,
        note: 'Consulta general; no abre ni modifica ciclo',
      };
    }
    if (!input.opportunityId) {
      throw new BadRequestException('Indica opportunityId o markGeneralInquiry');
    }
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);

    await this.prisma.educacionCrmActivity.create({
      data: {
        opportunityId: opp.id,
        waCycleId: opp.waCycleId,
        channel: 'whatsapp',
        direction: 'inbound',
        occurredAt: new Date(),
        actorEmail: input.actorEmail,
        result: 'other',
        notes: input.notes?.trim() || 'Mensaje vinculado manualmente',
        externalRef: input.waMessageId ?? input.eventId ?? null,
        externalSystem: 'mali_whatsapp',
      },
    });

    await this.prisma.$transaction(tx => recordReply(tx, opp.id));

    if (input.eventId) {
      await this.prisma.educacionChannelEvent.updateMany({
        where: { eventId: input.eventId },
        data: { processedAt: new Date(), error: null },
      });
    }

    return { linked: true, opportunity_id: opp.id, stage_slug: normalizeEducacionStage(opp.stageSlug) };
  }

  async closeCycle(input: {
    opportunityId: string;
    reason: EducacionCloseReason;
    actorEmail: string;
    notes?: string;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);
    if (opp.closedAt) return opp;

    return this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        stageSlug: input.reason,
        stageChangeActor: input.actorEmail, stageChangeNote: input.notes?.trim() || null,
        closeReason: input.reason,
        closedAt: new Date(),
        nextActionType: null,
        nextActionAt: null,
        lastInteractionAt: new Date(),
      },
    });
  }

  /**
   * Agenda próxima acción. Para contacto_acordado el plazo de 3 días
   * empieza al vencer la tarea (deadlineStartedAt = nextActionAt).
   */
  async scheduleNextAction(input: {
    opportunityId: string;
    nextActionType: string;
    nextActionAt: Date;
    actorEmail: string;
    notes?: string;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    assertOneWriter(opp);
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const agreed = input.nextActionType === 'contacto_acordado';
    return this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        nextActionType: input.nextActionType,
        nextActionAt: input.nextActionAt,
        nextActionOwnerEmail: opp.advisorEmail,
        // Tarea con fecha pactada: el reloj de reasignación corre desde el vencimiento.
        deadlineStartedAt: agreed ? input.nextActionAt : (opp.deadlineStartedAt ?? new Date()),
        inactivitySide: 'team',
      },
      include: { person: true, beneficiary: true },
    });
  }

  /** Cursos y sedes presentes en los ciclos (ONE y solo-WA), de más a menos frecuente. */
  async queueFilterOptions() {
    const [courses, sedes, wa, campaigns] = await Promise.all([
      this.prisma.educacionOpportunity.groupBy({
        by: ['interestCourse'], where: { interestCourse: { not: null } },
        _count: { _all: true }, orderBy: { _count: { interestCourse: 'desc' } }, take: 300,
      }),
      this.prisma.educacionOpportunity.groupBy({
        by: ['interestSede'], where: { interestSede: { not: null } },
        _count: { _all: true }, orderBy: { _count: { interestSede: 'desc' } }, take: 100,
      }),
      this.readStandaloneWa(),
      this.prisma.educacionOpportunity.groupBy({
        by: ['captureCampaign'], where: { captureCampaign: { not: null } },
        _count: { _all: true }, orderBy: { _count: { captureCampaign: 'desc' } }, take: 100,
      }),
    ]);
    const courseSet = new Set(courses.flatMap(row => row.interestCourse?.trim() ? [row.interestCourse] : []));
    for (const cycle of wa.rows) if (cycle.interest_course?.trim()) courseSet.add(cycle.interest_course);
    return {
      courses: [...courseSet].slice(0, 400),
      sedes: sedes.flatMap(row => row.interestSede?.trim() ? [row.interestSede] : []),
      campaigns: campaigns.flatMap(row => row.captureCampaign?.trim() ? [row.captureCampaign] : []),
    };
  }

  /** Detalle de ciclo para ficha del asesor. */
  /** Resumen de solo lectura para el panel junto al chat de mali-whatsapp (fase 5). null si el ciclo no está en ONE. */
  async summaryForWaCycle(waCycleId: number) {
    const row = await this.prisma.educacionOpportunity.findFirst({
      where: { waCycleId }, orderBy: { createdAt: 'desc' },
      select: {
        id: true, stageSlug: true, closedAt: true, closeReason: true, advisorEmail: true, paymentReviewPending: true,
        nextActionType: true, nextActionAt: true, interestCourse: true, category: true,
        captureSourceSlug: true, captureMedium: true, captureCampaign: true, captureDetail: true, captureSystem: true,
        captureAt: true,
      },
    });
    if (!row) return null;
    return {
      opportunity_id: row.id, category: row.category, stage_slug: normalizeEducacionStage(row.stageSlug),
      closed_at: row.closedAt?.toISOString() ?? null, close_reason: row.closeReason,
      advisor_email: row.advisorEmail?.toLowerCase() ?? null, payment_review_pending: row.paymentReviewPending,
      next_action_type: row.nextActionType, next_action_at: row.nextActionAt?.toISOString() ?? null,
      interest_course: row.interestCourse,
      captacion: captacionDto(row.captureSourceSlug ? {
        source: row.captureSourceSlug, medium: row.captureMedium as Captacion['medium'], campaign: row.captureCampaign,
        detail: row.captureDetail, system: row.captureSystem as Captacion['system'],
      } : null, row.captureAt),
    };
  }

  async getCycleDetail(
    opportunityId: string,
    access?: { actorEmail: string; isCoordinator: boolean },
  ) {
    if (opportunityId.startsWith('wa-cycle-')) return this.getStandaloneWaDetail(opportunityId, access);
    const row = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      include: {
        person: true,
        beneficiary: true,
        sales: { include: { applications: { where: { reversedAt: null } } } },
        activities: { orderBy: { occurredAt: 'desc' } },
        captures: { orderBy: { createdAt: 'desc' } },
        attemptLogs: { orderBy: { createdAt: 'desc' } },
        ownershipChanges: { orderBy: { createdAt: 'desc' }, take: 10 },
        conversations: { where: { system: { not: 'mali_whatsapp_cycle' } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!row) throw new NotFoundException('Oportunidad no encontrada');

    const savedChat = row.conversations?.filter(c => c.system === 'mali_whatsapp').at(-1);
    const linkedChat = savedChat ? Number(savedChat.externalId) : row.waCycleId
      ? (await this.waQueue?.read())?.rows.find(item => item.id === row.waCycleId)?.conversation_id
      : null;
    const waHistory = row.waCycleId ? await this.waQueue?.history(row.waCycleId) : null;
    const prospectiaUrl = prospectiaConversationUrl(row.prospectiaConversationId);
    const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload) ? row.payload : {};
    const conversation = payload.conversation;
    const lastActivity = conversation && typeof conversation === 'object' && !Array.isArray(conversation) ? conversation.last_activity_at : null;
    const sale = row.sales[0] ?? null;
    const legacyActivities = row.waCycleId ? await this.prisma.educacionCrmActivity.findMany({
      where: { waCycleId: row.waCycleId, opportunityId: null },
      orderBy: { occurredAt: 'desc' },
    }) : [];
    // El CRM muestra todo el historial de la persona, también el de sus otros ciclos.
    const personActivities = await this.prisma.educacionCrmActivity.findMany({
      where: { opportunity: { personId: row.personId }, opportunityId: { not: row.id } },
      orderBy: { occurredAt: 'desc' },
    });
    const activities = [...(row.activities ?? []), ...legacyActivities, ...personActivities]
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
    const advisorNames = await this.waQueue?.advisorLabels() ?? new Map<string, string>();
    const stageSlug = normalizeEducacionStage(row.stageSlug);
    // La observación es de este ciclo y su etapa actual.
    const observation = (row.activities ?? []).find(item => item.channel === 'observation' && item.payload
      && typeof item.payload === 'object' && !Array.isArray(item.payload) && item.payload.stage === stageSlug);
    const applied = sale?.applications.reduce(
      (sum, a) => sum + Number(a.amountApplied),
      0,
    ) ?? 0;
    return {
      id: row.id,
      commercial_authority: row.commercialAuthority === 'wa' ? 'wa' : 'one',
      stage_slug: stageSlug,
      /** Última observación escrita en la etapa actual. */
      observation: observation ? {
        text: observation.notes ?? '', actor: observation.actorEmail, date: observation.occurredAt.toISOString(),
        remind_at: row.nextActionType === 'observacion' ? row.nextActionAt?.toISOString() ?? null : null,
      } : null,
      category: row.category,
      channel: row.channel,
      source_label: row.sourceLabel,
      interest_course: row.interestCourse,
      interest_sede: row.interestSede,
      interest_options: row.interestOptions,
      /** Primera llegada (Fuente, Medio, Campaña), cada llegada y las conversaciones del ciclo. */
      captacion: captacionDto(row.captureSourceSlug ? {
        source: row.captureSourceSlug, medium: row.captureMedium as Captacion['medium'], campaign: row.captureCampaign,
        detail: row.captureDetail, system: row.captureSystem as Captacion['system'],
      } : null, row.captureAt),
      arrivals: (row.captures ?? []).filter(c => c.sourceSlug && c.medium).map(c => ({
        id: c.id, date: (c.arrivedAt ?? c.createdAt).toISOString(), source: c.sourceSlug, medium: c.medium,
        campaign: c.campaign, detail: c.detail, system: c.system, external_id: c.externalId,
      })),
      conversations: (row.conversations ?? []).map(c => ({ id: c.id, channel: c.channel, system: c.system, external_id: c.externalId, date: c.createdAt.toISOString() })),
      advisor_email: row.advisorEmail,
      next_action_type: row.nextActionType,
      next_action_at: row.nextActionAt?.toISOString() ?? null,
      next_action_owner_email: row.nextActionOwnerEmail,
      payment_reported_at: row.paymentReportedAt?.toISOString() ?? null,
      payment_review_pending: row.paymentReviewPending,
      payment_modality: row.paymentModality,
      first_installment_amount: row.firstInstallmentAmount
        ? Number(row.firstInstallmentAmount)
        : null,
      total_call_attempts: row.totalCallAttempts,
      total_message_attempts: row.totalMessageAttempts,
      closed_at: row.closedAt?.toISOString() ?? null,
      close_reason: row.closeReason,
      conversation_url: prospectiaUrl ?? whatsappConversationUrl(linkedChat),
      prospectia_url: prospectiaUrl,
      whatsapp_url: whatsappConversationUrl(linkedChat),
      prospectia_last_at: typeof lastActivity === 'number' && Number.isFinite(lastActivity) ? new Date(lastActivity * 1000).toISOString() : null,
      whatsapp_history_unavailable: Boolean(row.waCycleId && !waHistory),
      whatsapp_chats: (waHistory?.chats ?? []).map(chat => ({
        id: chat.id,
        date: asIso(chat.date) ?? '',
        count: chat.count,
        url: whatsappConversationUrl(chat.id),
      })),
      stage_history: [
        // Un cambio hecho en WA se muestra con el registro de WA, que trae al asesor real.
        ...activities.filter(item => item.channel === 'stage' && !(waHistory && item.externalSystem === 'mali_whatsapp')).flatMap(item => {
          const data = item.payload;
          if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
          return [{ id: item.id, date: item.occurredAt.toISOString(), previous: String(data.from), next: String(data.to),
            actor: item.actorEmail || 'MALI ONE', system: item.externalSystem || 'mali_one', note: item.notes }];
        }),
        ...(waHistory?.stages ?? []).map(item => ({
          ...item,
          system: 'mali_whatsapp',
          date: asIso(item.date) ?? String(item.date),
          note: item.note ?? null,
        })),
      ].sort((a, b) => b.date.localeCompare(a.date))
        .map(item => ({ ...item, actor_name: advisorNames.get(item.actor?.toLowerCase()) ?? null })),
      wa_cycle_id: row.waCycleId,
      person: saleFicha(row.person),
      beneficiary: row.beneficiary ? saleFicha(row.beneficiary) : null,
      missing_fields: missingSaleData(row.person, row.beneficiary),
      sale: sale
        ? {
            id: sale.id,
            amount_agreed: Number(sale.amountAgreed),
            payment_status: sale.paymentStatus,
            status: sale.status,
            amount_applied: applied,
            balance: Math.max(0, Number(sale.amountAgreed) - applied),
            reported_txn_code: sale.reportedTxnCode,
          }
        : null,
      attempts: row.attemptLogs.map((a) => ({
        id: a.id,
        kind: a.kind,
        platform: a.platform,
        day_key: a.dayKey,
        counts_toward_limit: a.countsTowardLimit,
        actor_email: a.actorEmail,
        created_at: a.createdAt.toISOString(),
        notes: a.notes,
      })),
      activities: activities.filter(activity => activity.channel !== 'stage').map(activity => ({
        id: activity.id,
        channel: activity.channel,
        direction: activity.direction,
        result: activity.result,
        system: activity.externalSystem,
        occurred_at: activity.occurredAt.toISOString(),
        notes: activity.notes,
      })),
      captures: (row.captures ?? []).map(capture => {
        const payload = capture.payload;
        const origin = payload && !Array.isArray(payload) && typeof payload === 'object'
          ? payload.sourceLabel ?? payload.channel : null;
        return {
          id: capture.id,
          created_at: capture.createdAt.toISOString(),
          platform: capture.sourceChannel,
          source: typeof origin === 'string' ? origin : capture.sourceChannel,
        };
      }),
      ownership: row.ownershipChanges.map((o) => ({
        from_email: o.fromEmail,
        to_email: o.toEmail,
        actor_email: o.actorEmail,
        source: o.source,
        reason: o.reason,
        created_at: o.createdAt.toISOString(),
      })),
    };
  }

  private async getStandaloneWaDetail(id: string, access?: { actorEmail: string; isCoordinator: boolean }) {
    const waId = Number(id.slice('wa-cycle-'.length));
    if (!/^wa-cycle-\d+$/.test(id) || !Number.isSafeInteger(waId)) {
      throw new NotFoundException('Ciclo no encontrado');
    }
    const { rows } = await this.readStandaloneWa();
    const cycle = rows.find(row => row.id === waId);
    if (!cycle) throw new NotFoundException('Ciclo no encontrado');
    const item = waQueueItem(cycle, access?.actorEmail.trim().toLowerCase() ?? '', Boolean(access?.isCoordinator),
      await this.captacion?.linkSources());
    const waHistory = await this.waQueue?.history(waId);
    const advisorNames = await this.waQueue?.advisorLabels() ?? new Map<string, string>();
    const activities = await this.prisma.educacionCrmActivity.findMany({
      where: { waCycleId: waId, channel: { not: 'stage' } }, orderBy: { occurredAt: 'desc' },
      select: { id: true, channel: true, direction: true, result: true, externalSystem: true, occurredAt: true, notes: true },
    });
    return {
      ...item,
      conversation_url: whatsappConversationUrl(cycle.conversation_id),
      whatsapp_url: whatsappConversationUrl(cycle.conversation_id),
      whatsapp_history_unavailable: !waHistory,
      arrivals: [],
      conversations: cycle.conversation_id
        ? [{ id: `wa-${cycle.conversation_id}`, channel: 'whatsapp', system: 'mali_whatsapp', external_id: String(cycle.conversation_id), date: cycle.started_at }]
        : [],
      whatsapp_chats: (waHistory?.chats ?? []).map(chat => ({
        id: chat.id,
        date: asIso(chat.date) ?? '',
        count: chat.count,
        url: whatsappConversationUrl(chat.id),
      })),
      stage_history: (waHistory?.stages ?? []).map(item => ({
        ...item,
        actor_name: advisorNames.get(item.actor?.toLowerCase()) ?? null,
        system: 'mali_whatsapp',
        date: asIso(item.date) ?? String(item.date),
        note: item.note ?? null,
      })),
      next_action_owner_email: item.advisor_email,
      sale: null,
      attempts: [],
      ownership: [],
      captures: [],
      activities: activities.map(activity => ({
        id: activity.id, channel: activity.channel, direction: activity.direction, result: activity.result,
        system: activity.externalSystem, occurred_at: activity.occurredAt.toISOString(), notes: activity.notes,
      })),
    };
  }

  /**
   * Cola: coordinador ve equipo; asesor solo titularidad o tareas que cubre.
   * El filtro de alcance es de servidor (no solo UI).
   */
  async listQueue(params: {
    categoria?: string;
    page?: number;
    limit?: number;
    view?: 'unassigned' | 'all_open' | 'all_cycles' | 'closed' | 'overdue' | 'to_reassign' | 'my_pending' | 'my_cycles' | 'portfolio';
    contactId?: string;
    waContactId?: number;
    advisorEmail?: string;
    query?: string;
    task?: 'registered' | 'review' | 'overdue';
    cycleState?: 'open' | 'closed';
    /** Sistema donde está guardado el ciclo: one = registro en MALI ONE · wa = solo en mali-whatsapp. */
    system?: 'one' | 'wa';
    /** Canal de origen (por dónde llegó), para trazabilidad. */
    origin?: EducacionOrigin;
    /** Canal de interacción: hay chat, llamada o gestión del ciclo por ese canal; none = sin conversación. */
    interaction?: EducacionInteraction;
    /** Captación: Fuente, Medio y Campaña o Detalle de la primera llegada. */
    source?: string;
    medium?: string;
    campaign?: string;
    actorEmail?: string;
    isCoordinator?: boolean;
    /** Pendientes (por contactar, promesa, no leídos, observación para hoy) · Activos · Cerrados. */
    bucket?: QueueBucket;
    stage?: string;
    course?: string;
    sede?: string;
    /** Último contacto (cualquier lado) o fecha de llegada. Por defecto: último contacto, del más reciente. */
    sort?: 'last_contact' | 'created';
    order?: 'asc' | 'desc';
    /** Rango sobre la fecha de último contacto. */
    from?: Date;
    to?: Date;
    /** Un ciclo de ONE por id: enlace «Abrir ficha en ONE» desde mali-whatsapp. */
    opportunityId?: string;
  }) {
    const page = Number.isSafeInteger(params.page) ? Math.max(1, params.page!) : 1;
    const limit = Number.isSafeInteger(params.limit) ? Math.min(100, Math.max(1, params.limit!)) : 25;
    const view = params.view ?? 'unassigned';
    const now = new Date();
    const email = (params.actorEmail ?? '').trim().toLowerCase();
    const isCoordinator = params.isCoordinator === true;
    const advisor = params.advisorEmail?.trim().toLowerCase();
    const clauses: Prisma.EducacionOpportunityWhereInput[] = [];
    const portfolio = view === 'portfolio';
    // shortcut: «Ver como» abre la cartera de cualquier asesor a todo usuario del CRM; acotar por rol cuando se defina.
    const selectedAdvisor = advisor || email;
    const advisorIs = { equals: selectedAdvisor, mode: 'insensitive' } as const;
    const owned = { advisorEmail: advisorIs };
    const covered = { closedAt: null, nextActionOwnerEmail: advisorIs, nextActionType: { not: null } };
    const scope = { OR: [owned, covered] };
    if (params.opportunityId) {
      clauses.push({ id: params.opportunityId });
      params = { ...params, system: 'one' };
    }
    if (portfolio) {
      if (!isCoordinator || advisor || (!params.contactId && !params.waContactId)) clauses.push(scope);
      if (params.cycleState) clauses.push({ closedAt: params.cycleState === 'open' ? null : { not: null } });
      if (params.task === 'registered') clauses.push(registeredTask, { closedAt: null });
    }
    if (params.contactId || params.waContactId) clauses.push({ OR: [
      ...(params.contactId ? [{ personId: params.contactId }] : []),
      ...(params.waContactId ? [{ waContactId: params.waContactId }, { person: { waContactId: params.waContactId } }] : []),
    ] });
    if (view === 'my_pending') {
      clauses.push({
        OR: [
          { nextActionOwnerEmail: advisorIs },
          { nextActionOwnerEmail: null, advisorEmail: advisorIs },
          { nextActionOwnerEmail: '', advisorEmail: advisorIs },
        ],
      }, { OR: [registeredTask, historicalReview] });
      if (params.task === 'registered') clauses.push(registeredTask);
      if (params.task === 'review') clauses.push(historicalReview);
      if (params.task === 'overdue') clauses.push(registeredTask, { nextActionAt: { lte: now } });
    } else if (view === 'my_cycles') {
      clauses.push({ advisorEmail: advisorIs });
      if (params.cycleState === 'open') clauses.push({ closedAt: null });
      if (params.cycleState === 'closed') clauses.push({ closedAt: { not: null } });
    } else if (!portfolio) {
      if (view !== 'all_cycles' && view !== 'closed') clauses.push({ closedAt: null });
      if (view === 'closed') clauses.push({ closedAt: { not: null } });
      if (advisor) clauses.push({ advisorEmail: advisorIs });
      if (view === 'unassigned') clauses.push({ OR: [{ advisorEmail: null }, { advisorEmail: '' }] });
      if (view === 'overdue') clauses.push(registeredTask, { nextActionAt: { lte: now } });
      if (view === 'to_reassign') clauses.push(toReassignWhere(now));
    }
    if (params.categoria === 'otros') clauses.push({ category: { notIn: ['ca', 'ep'] } });
    else if (params.categoria && params.categoria !== 'all') clauses.push({ category: params.categoria });
    if (params.stage) clauses.push({ stageSlug: { in: rawStageSlugs(params.stage) } });
    if (params.course) clauses.push({ interestCourse: { contains: params.course, mode: 'insensitive' } });
    if (params.sede) clauses.push({ interestSede: { contains: params.sede, mode: 'insensitive' } });
    if (params.from || params.to) clauses.push({ lastInteractionAt: { gte: params.from, lte: params.to } });
    if (params.bucket === 'closed') clauses.push({ closedAt: { not: null } });
    if (params.bucket === 'active') clauses.push({ closedAt: null, stageSlug: { in: ACTIVE_STAGES.flatMap(rawStageSlugs) } });
    // No leídos: el chat de mali-whatsapp o la conversación de Prospectia del ciclo.
    const [waSnapshot, prospectiaUnread] = await Promise.all([
      this.waQueue?.read(), this.prospectia?.unreadConversationIds() ?? new Set<number>(),
    ]);
    const waUnread = new Set(waSnapshot?.rows.filter(cycle => cycle.unread).map(cycle => cycle.id) ?? []);
    if (params.bucket === 'pending') clauses.push({ closedAt: null, OR: [
      { stageSlug: { in: PENDING_STAGES.flatMap(rawStageSlugs) } },
      { nextActionType: 'observacion', nextActionAt: { lte: endOfLimaDay(now) } },
      { waCycleId: { in: [...waUnread] } },
      { prospectiaConversationId: { in: [...prospectiaUnread] } },
    ] });
    if (params.origin) clauses.push({ channel: { in: [...EDUCACION_ORIGIN_CHANNELS[params.origin]] } });
    // Llamadas y gestiones manuales pueden estar ligadas solo al ciclo de WA (sin oportunidad en ONE).
    const activitySystem = params.interaction === 'anura' || params.interaction === 'manual' ? params.interaction : null;
    const waCyclesWithActivity = activitySystem ? new Set((await this.prisma.educacionCrmActivity.findMany({
      where: { externalSystem: activitySystem, waCycleId: { not: null } }, select: { waCycleId: true }, distinct: ['waCycleId'],
    })).map(row => row.waCycleId!)) : null;
    if (params.interaction === 'whatsapp' || params.interaction === 'none') {
      const withChat = waSnapshot?.rows.filter(c => c.conversation_id).map(c => c.id) ?? [];
      if (params.interaction === 'whatsapp') clauses.push({ OR: [
        { waCycleId: { in: withChat } }, { conversations: { some: { system: 'mali_whatsapp' } } },
      ] });
      else clauses.push({
        OR: [{ waCycleId: null }, { waCycleId: { notIn: withChat } }],
        prospectiaConversationId: null, conversations: { none: { system: { not: 'mali_whatsapp_cycle' } } },
      });
    }
    if (params.source) clauses.push({ captureSourceSlug: params.source });
    if (params.medium) clauses.push({ captureMedium: params.medium });
    if (params.campaign) clauses.push({ OR: [
      { captureCampaign: { contains: params.campaign, mode: 'insensitive' } },
      { captureDetail: { contains: params.campaign, mode: 'insensitive' } },
    ] });
    if (params.interaction === 'prospectia') clauses.push({ prospectiaConversationId: { not: null } });
    if (activitySystem) clauses.push({ OR: [
      { activities: { some: { externalSystem: activitySystem } } }, { waCycleId: { in: [...waCyclesWithActivity!] } },
    ] });
    const search = params.query?.trim().slice(0, 120);
    const matchingWa = new Set<number>();
    // Los ciclos que solo existen en mali-whatsapp llegaron e interactúan por mali-whatsapp.
    const wa = params.system === 'one' || (params.origin && params.origin !== 'whatsapp') || params.interaction === 'prospectia'
      ? { rows: [], status: 'excluded' } as const : await this.readStandaloneWa();
    if (search) {
      const words = search.toLowerCase().split(/\s+/);
      for (const item of wa.rows) {
        if (portfolio && waOwner(item) !== selectedAdvisor) continue;
        const name = [item.name, item.last_name].join(' ').toLowerCase();
        if (item.contact_id && words.every(word => name.includes(word))) matchingWa.add(item.contact_id);
      }
      const matchesName = search.split(/\s+/).map(word => ({
        OR: [{ name: { contains: word, mode: 'insensitive' as const } }, { lastName: { contains: word, mode: 'insensitive' as const } }],
      }));
      const families = await this.prisma.educacionOpportunity.findMany({
        where: { ...(portfolio ? scope : {}), AND: [{ OR: [{ person: { AND: matchesName } }, { beneficiary: { AND: matchesName } }] }] },
        select: { personId: true, waContactId: true, person: { select: { waContactId: true } } },
        distinct: ['personId', 'waContactId'],
      });
      for (const item of families) {
        const id = item.waContactId ?? item.person.waContactId;
        if (id) matchingWa.add(id);
      }
      clauses.push({ OR: [
        { personId: { in: families.map(item => item.personId) } },
        { waContactId: { in: [...matchingWa] } }, { person: { waContactId: { in: [...matchingWa] } } },
        { person: { AND: matchesName } },
        { beneficiary: { AND: matchesName } },
        { interestCourse: { contains: search, mode: 'insensitive' } },
        { interestSede: { contains: search, mode: 'insensitive' } },
      ] });
    }
    const where = { AND: clauses };
    const pageOffset = (page - 1) * limit;
    const links = await this.captacion?.linkSources() ?? new Map();
    const waItems = wa.rows.filter(cycle => {
      if (params.interaction === 'whatsapp' && !cycle.conversation_id) return false;
      if (params.interaction === 'none' && cycle.conversation_id) return false;
      if (params.source || params.medium || params.campaign) {
        const c = classifyWaChannel(cycle.channel, cycle.source_label, links);
        const campaign = params.campaign?.toLowerCase();
        if ((params.source && c.source !== params.source) || (params.medium && c.medium !== params.medium)) return false;
        if (campaign && !`${c.campaign ?? ''} ${c.detail ?? ''}`.toLowerCase().includes(campaign)) return false;
      }
      if (waCyclesWithActivity && !waCyclesWithActivity.has(cycle.id)) return false;
      if (params.categoria === 'otros' ? ['ca', 'ep'].includes(cycle.category)
        : params.categoria && params.categoria !== 'all' && params.categoria !== cycle.category) return false;
      if (params.stage && normalizeEducacionStage(cycle.stage_slug) !== params.stage) return false;
      // Los ciclos que solo están en mali-whatsapp no guardan sede.
      if (params.sede || (params.course && !cycle.interest_course?.toLowerCase().includes(params.course.toLowerCase()))) return false;
      const lastContact = Date.parse(cycle.last_interaction_at ?? cycle.updated_at);
      if ((params.from && lastContact < params.from.getTime()) || (params.to && lastContact > params.to.getTime())) return false;
      if (params.bucket && !inBucket(cycle, params.bucket, now)) return false;
      if ((params.contactId || params.waContactId) && (!params.waContactId || cycle.contact_id !== params.waContactId)) return false;
      const owner = waOwner(cycle);
      const closed = Boolean(cycle.closed_at);
      const { actionDate, review } = waFlags(cycle);
      const overdue = Boolean(actionDate && new Date(actionDate) <= now);
      if (view === 'my_pending' && (
        owner !== selectedAdvisor || (!actionDate && !review)
        || (params.task === 'registered' && !actionDate) || (params.task === 'review' && !review)
        || (params.task === 'overdue' && !overdue)
      )) return false;
      if (view === 'my_cycles' && (
        owner !== selectedAdvisor || (params.cycleState === 'open' && closed) || (params.cycleState === 'closed' && !closed)
      )) return false;
      if (portfolio) {
        if ((!isCoordinator || advisor || (!params.contactId && !params.waContactId)) && owner !== selectedAdvisor) return false;
        if ((params.cycleState === 'open' && closed) || (params.cycleState === 'closed' && !closed)) return false;
        if (params.task === 'registered' && !actionDate) return false;
      }
      if (!portfolio && view !== 'my_pending' && view !== 'my_cycles') {
        if (advisor && advisor !== owner) return false;
        if (view === 'closed' && !closed) return false;
        if (view !== 'all_cycles' && view !== 'closed' && closed) return false;
        if (view === 'unassigned' && owner) return false;
        if (view === 'to_reassign' && !waToReassign(cycle, now)) return false;
        if (view === 'overdue' && !overdue) return false;
      }
      const query = search?.toLowerCase();
      if (!query || (cycle.contact_id && matchingWa.has(cycle.contact_id))) return true;
      const name = `${cycle.name ?? ''} ${cycle.last_name ?? ''}`.toLowerCase();
      return query.split(/\s+/).every(part => name.includes(part))
        || Boolean(cycle.interest_course?.toLowerCase().includes(query));
    }).map(cycle => waQueueItem(cycle, email, isCoordinator, links));
    const desc = params.order !== 'asc';
    const sortField = params.sort === 'created' ? 'createdAt' : 'lastInteractionAt';
    const [oneTotal, rows] = params.system === 'wa' ? [0, []] as const : await Promise.all([
      this.prisma.educacionOpportunity.count({ where }),
      this.prisma.educacionOpportunity.findMany({
        where,
        include: { person: true, beneficiary: true },
        orderBy: [{ [sortField]: { sort: desc ? 'desc' : 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: pageOffset + limit,
      }),
    ]);
    const oneItems = rows.map((row) => ({
        id: row.id,
        origin: 'one' as const,
        commercial_authority: row.commercialAuthority === 'wa' ? 'wa' as const : 'one' as const,
        wa_cycle_id: row.waCycleId,
        wa_contact_id: row.person.waContactId ?? row.waContactId,
        can_open: true, // ver waQueueItem
        stage_slug: normalizeEducacionStage(row.stageSlug),
        category: row.category,
        channel: row.channel,
        source_label: row.sourceLabel,
        interest_course: row.interestCourse,
        interest_sede: row.interestSede,
        advisor_email: row.advisorEmail,
        next_action_type: row.nextActionType,
        next_action_at: row.nextActionAt?.toISOString() ?? null,
        closed_at: row.closedAt?.toISOString() ?? null,
        close_reason: row.closeReason,
        last_contact_at: (row.lastInteractionAt ?? row.createdAt).toISOString(),
        unread: (row.waCycleId != null && waUnread.has(row.waCycleId))
          || (row.prospectiaConversationId != null && prospectiaUnread.has(row.prospectiaConversationId)),
        requires_review_for_action: !row.closedAt && !row.nextActionType && stagesToReview.includes(row.stageSlug),
        captacion: captacionDto(row.captureSourceSlug ? {
          source: row.captureSourceSlug, medium: row.captureMedium as Captacion['medium'], campaign: row.captureCampaign,
          detail: row.captureDetail, system: row.captureSystem as Captacion['system'],
        } : null, row.captureAt),
        payment_review_pending: row.paymentReviewPending,
        total_attempts: row.totalCallAttempts + row.totalMessageAttempts,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
        person: {
          id: row.person.id,
          name: row.person.name,
          last_name: row.person.lastName,
          phone: row.person.phone,
          email: row.person.email,
        },
        beneficiary: row.beneficiary
          ? {
              id: row.beneficiary.id,
              name: row.beneficiary.name,
              last_name: row.beneficiary.lastName,
            }
          : null,
    }));
    const key = (item: { last_contact_at: string | null; created_at: string }) =>
      Date.parse((params.sort === 'created' ? item.created_at : item.last_contact_at) ?? item.created_at) || 0;
    const combined = [...oneItems, ...waItems].sort((a, b) =>
      (desc ? key(b) - key(a) : key(a) - key(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const start = pageOffset;
    const visible = combined.slice(start, start + limit);
    const personIds = visible.filter(item => item.origin === 'one').map(item => item.person.id);
    const waIds = visible.filter(item => item.origin === 'wa').flatMap(item => item.wa_contact_id ? [item.wa_contact_id] : []);
    const relations = personIds.length || waIds.length ? await this.prisma.educacionOpportunity.findMany({
      where: {
        ...(portfolio && !isCoordinator ? { AND: [scope] } : {}),
        beneficiaryPersonId: { not: null },
        OR: [{ personId: { in: personIds } }, { person: { waContactId: { in: waIds } } }, { waContactId: { in: waIds } }],
      },
      select: { personId: true, waContactId: true, person: { select: { waContactId: true } },
        beneficiary: { select: { id: true, name: true, lastName: true } } },
      orderBy: { id: 'asc' },
    }) : [];
    return {
      items: visible.map(item => {
        const beneficiaries = new Map<string, { id: string; name: string | null; last_name: string | null }>();
        for (const relation of relations) {
          const beneficiary = relation.beneficiary;
          if (!beneficiary) continue;
          const sameContact = item.origin === 'one' ? relation.personId === item.person.id
            : item.wa_contact_id != null && [relation.waContactId, relation.person.waContactId].includes(item.wa_contact_id);
          if (sameContact) beneficiaries.set(beneficiary.id, { id: beneficiary.id, name: beneficiary.name, last_name: beneficiary.lastName });
        }
        return { ...item, contact_beneficiaries: [...beneficiaries.values()] };
      }),
      total: oneTotal + waItems.length,
      page,
      limit,
      can_assign: isCoordinator,
      whatsapp_status: wa.status,
    };
  }

  async listQueueAdvisors() {
    const [owners, taskOwners, shifts, wa] = await Promise.all([
      this.prisma.educacionOpportunity.groupBy({ by: ['advisorEmail'], _count: { _all: true } }),
      this.prisma.educacionOpportunity.findMany({
        where: registeredTask, select: { nextActionOwnerEmail: true }, distinct: ['nextActionOwnerEmail'],
      }),
      this.prisma.educacionAdvisorShift.findMany({
        where: { active: true }, select: { advisorEmail: true }, distinct: ['advisorEmail'],
      }),
      this.readStandaloneWa(),
    ]);
    const emails = new Map<string, number>();
    for (const row of owners) {
      const key = row.advisorEmail?.trim().toLowerCase();
      if (key) emails.set(key, (emails.get(key) ?? 0) + row._count._all);
    }
    for (const email of [...taskOwners.map(row => row.nextActionOwnerEmail), ...shifts.map(row => row.advisorEmail)]) {
      const key = email?.trim().toLowerCase();
      if (key && !emails.has(key)) emails.set(key, 0);
    }
    const users = await this.prisma.user.findMany({
      where: { email: { in: [...emails.keys()], mode: 'insensitive' } },
      select: { email: true, name: true },
    });
    const names = new Map(users.map(user => [user.email.toLowerCase(), user.name]));
    for (const cycle of wa.rows) {
      const key = waOwner(cycle);
      if (!key) continue;
      emails.set(key, (emails.get(key) ?? 0) + 1);
      if (!names.has(key) && cycle.advisor_name) names.set(key, cycle.advisor_name);
    }
    return [...emails].map(([email, cycles]) => ({
      email, name: names.get(email)?.trim() || email, cycles,
    })).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.email.localeCompare(b.email));
  }

  /** Pendientes del asesor (titular o cobertura). */
  async listAdvisorPending(advisorEmail: string) {
    const email = advisorEmail.trim().toLowerCase();
    const rows = await this.prisma.educacionOpportunity.findMany({
      where: {
        closedAt: null,
        OR: [
          { advisorEmail: email },
          { nextActionOwnerEmail: email },
        ],
      },
      include: { person: true, beneficiary: true },
      orderBy: [{ nextActionAt: 'asc' }, { createdAt: 'asc' }],
      take: 100,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        stage_slug: normalizeEducacionStage(row.stageSlug),
        advisor_email: row.advisorEmail,
        next_action_type: row.nextActionType,
        next_action_at: row.nextActionAt?.toISOString() ?? null,
        is_owner: row.advisorEmail?.toLowerCase() === email,
        person: {
          name: row.person.name,
          last_name: row.person.lastName,
          phone: row.person.phone,
        },
      })),
    };
  }
}
