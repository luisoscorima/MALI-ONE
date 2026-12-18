import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { EducacionShiftService, reassignPeople, toReassignWhere } from './educacion-shift.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';
import { MAX_TOUCHES, recordReply, recordTouch, type TouchChannel } from './educacion-touch';
import { missingReportData } from './educacion-sale-data';
import { cycleSearch, personSearch, searchWords } from './educacion-search';
import { EducacionCaptacionService } from './educacion-captacion.service';
import type { Captacion } from './educacion-captacion';
import { assignGroup, advisorsForCategory, linesOf, opensLines, pickLeastLoaded, lockProgram, programOwner, withProspectiaAccount } from './educacion-advisor';
import { opportunityIdForWaCycle } from './educacion-wa-cycle';
import {
  EDUCACION_LEGACY_STAGE_MAP,
  EDUCACION_OPEN_STAGES,
  INACTIVITY_DAYS,
  INACTIVITY_DEFAULT_DAYS,
  limaDayKey,
  normalizeEducacionStage,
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


export type QueueBucket = 'pending' | 'active' | 'closed';
// Pendientes: observados de Caja, no leídos, por contactar y observaciones para hoy (decisión de Luis).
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

export function captacionDto(c: Pick<Captacion, 'source' | 'medium' | 'campaign' | 'detail' | 'system'> | null, at?: Date | string | null) {
  if (!c?.source) return null;
  return { source: c.source, medium: c.medium, campaign: c.campaign, detail: c.detail, system: c.system, at: asIso(at ?? null) };
}

/** Ficha de la persona con los datos que Caja necesita para boletear. */
function saleFicha(person: {
  id: string; name: string | null; lastName: string | null; phone: string | null; email: string | null;
  documentId: string | null; birthDate: Date | null; district: string | null; department: string | null;
  documentType: string | null; gender: string | null; address: string | null;
}) {
  return {
    id: person.id, name: person.name, last_name: person.lastName, phone: person.phone, email: person.email,
    document_id: person.documentId, birth_date: person.birthDate?.toISOString().slice(0, 10) ?? null, district: person.district,
    department: person.department,
    document_type: person.documentType, gender: person.gender, address: person.address,
  };
}

@Injectable()
export class EducacionCycleService {
  private readonly logger = new Logger(EducacionCycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly waQueue?: EducacionWaQueueService,
    private readonly prospectia?: ProspectiaClientService,
    private readonly captacion?: EducacionCaptacionService,
    private readonly shifts?: EducacionShiftService,
  ) {}

  /**
   * Primera gestión / intento desde la ficha.
   * Sin intercambio → Contactado.
   * Conversación efectiva → Evaluando (si aún estaba en una etapa inicial).
   */
  async registerFirstContact(input: {
    requireOwner?: boolean;
    opportunityId: string;
    outcome: 'no_exchange' | 'conversation';
    channel?: 'call' | 'whatsapp' | 'other' | 'whatsapp_corporativo' | 'presencial' | 'correo';
    actorEmail: string;
    notes?: string;
    /** Resultado técnico Anura (si aplica). */
    technicalResult?: string;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const now = new Date();
    const channel: TouchChannel = input.channel === 'call' ? 'llamada' : input.channel === 'whatsapp'
      ? 'whatsapp_corporativo' : !input.channel || input.channel === 'other' ? 'manual' : input.channel;

    return this.prisma.$transaction(async (tx) => {
      await tx.educacionCrmActivity.create({
        data: {
          opportunityId: opp.id,
          waCycleId: opp.waCycleId,
          waContactId: opp.waContactId,
          channel: input.channel === 'whatsapp' ? 'whatsapp_corporativo' : input.channel ?? 'other',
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
        requireOwner: input.requireOwner, opportunityId: opp.id, channel, platform: input.technicalResult ? 'anura' : 'manual', at: now,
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
    /**
     * Puente chat WA (hasta el corte): basta con que el correo esté en el directorio.
     * La cola de ONE sigue exigiendo asesor_comercial + programa.
     */
    relaxEligibility?: boolean;
  }) {
    if (!input.isCoordinator) {
      throw new ForbiddenException('Solo el coordinador puede asignar desde la cola');
    }
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const toEmail = input.advisorEmail.trim().toLowerCase();
    const directory = await this.waQueue?.advisorDirectory();
    const lineByCycle = await this.waQueue?.lineByCycle().catch(() => undefined);
    const listed = (directory ?? []).find(
      (advisor) => advisor.email?.trim().toLowerCase() === toEmail,
    );
    if (input.relaxEligibility) {
      if (!directory || !listed) {
        throw new BadRequestException('El asesor no está en el directorio de Educación');
      }
    } else if (!directory || !advisorsForCategory(directory, opp.category, [], linesOf([opp], lineByCycle)).includes(toEmail)) {
      throw new BadRequestException('El asesor no está habilitado para este programa o para la línea de WhatsApp del ciclo');
    }
    const agents = input.relaxEligibility ? null : await this.prospectia?.agentEmails();
    const { ids, updated } = await this.prisma.$transaction(async tx => {
      await lockProgram(tx, opp.personId, opp.category);
      const rows = await tx.educacionOpportunity.findMany({
        where: { personId: opp.personId, category: opp.category, closedAt: null },
        select: { id: true, advisorEmail: true, waCycleId: true, waProgram: true, prospectiaConversationId: true },
      });
      if (!rows.some(row => row.id === opp.id)) throw new BadRequestException('El ciclo ya no está abierto en este programa');
      // Se asignan juntos: el asesor necesita la sede (Norte, Centro, Sur) y la línea del chat de cada ciclo en mali-whatsapp.
      const lines = linesOf(rows, lineByCycle);
      if (input.relaxEligibility && !opensLines(listed!, lines)) {
        throw new BadRequestException('El asesor no puede abrir en mali-whatsapp la línea de este ciclo');
      }
      if (!input.relaxEligibility && !advisorsForCategory(directory!, opp.category, rows.map(row => row.waProgram), lines).includes(toEmail)) {
        throw new BadRequestException('El asesor no tiene en mali-whatsapp la sede o la línea de este ciclo');
      }
      if (!withProspectiaAccount([toEmail], rows, agents).length) {
        throw new BadRequestException('El asesor no tiene cuenta en Prospectia y el ciclo tiene conversación allá');
      }
      await assignGroup(tx, rows, toEmail, input.actorEmail, input.reason?.trim() || 'Asignación manual desde cola');
      return {
        ids: rows.map(row => row.id),
        updated: await tx.educacionOpportunity.findUniqueOrThrow({ where: { id: opp.id }, include: { person: true, beneficiary: true } }),
      };
    });
    await this.coverAbsent(ids);
    return updated;
  }

  /** Quién puede recibir los ciclos abiertos de esta persona y programa: la misma regla de assignFromQueue. */
  async eligibleAdvisors(opportunityId: string): Promise<string[]> {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId }, select: { personId: true, category: true },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada');
    if (!this.waQueue) return [];
    const [directory, lineByCycle, rows, agents] = await Promise.all([
      this.waQueue.advisorDirectory(),
      this.waQueue.lineByCycle().catch(() => undefined),
      this.prisma.educacionOpportunity.findMany({
        where: { personId: opp.personId, category: opp.category, closedAt: null },
        select: { waCycleId: true, waProgram: true, prospectiaConversationId: true },
      }),
      this.prospectia?.agentEmails(),
    ]);
    return withProspectiaAccount(
      advisorsForCategory(directory, opp.category, rows.map(row => row.waProgram), linesOf(rows, lineByCycle)), rows, agents);
  }

  /** El titular recién asignado puede estar ausente hoy: otro disponible cubre y la titularidad no cambia. */
  private async coverAbsent(ids: string[]) {
    for (const id of ids) {
      await this.shifts?.ensureAbsenceCover(id)
        .catch(error => this.logger.warn(`Cobertura ${id}: ${error instanceof Error ? error.message : error}`));
    }
  }

  /**
   * Asignación desde el chat de mali-whatsapp (puente hasta el corte).
   * WA ya filtró rol/claim; aquí se escribe en ONE y el trigger sincroniza de vuelta.
   */
  async assignByWaCycleId(input: {
    waCycleId: number;
    advisorEmail: string;
    actorEmail: string;
    reason?: string;
    /** Claim del asesor: solo si el ciclo en ONE aún no tiene titular. */
    claimOnly?: boolean;
  }) {
    const id = await opportunityIdForWaCycle(this.prisma, input.waCycleId);
    const opp = id && await this.prisma.educacionOpportunity.findUnique({
      where: { id },
      select: {
        id: true, closedAt: true, advisorEmail: true,
        activities: { where: { channel: 'stage' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { externalSystem: true } },
      },
    });
    if (!opp) throw new NotFoundException('Ciclo no encontrado en ONE');
    let opportunityId = opp.id;
    if (opp.closedAt) {
      // El cierre de la migración quedó solo en ONE (el chat sigue abierto): el coordinador lo retoma al asignar.
      if (input.claimOnly || opp.activities[0]?.externalSystem !== 'migracion_inactividad') {
        throw new BadRequestException(input.claimOnly
          ? 'El ciclo está cerrado en ONE: pide al coordinador que lo asigne'
          : 'El ciclo está cerrado en ONE y no se reabre al asignar');
      }
      opportunityId = await this.reopenMigrationClosed(opp.id, input.waCycleId, input.actorEmail);
    } else if (input.claimOnly && opp.advisorEmail?.trim()) {
      throw new ForbiddenException('El ciclo ya tiene asesor en ONE');
    }
    return this.assignFromQueue({
      opportunityId,
      advisorEmail: input.advisorEmail,
      actorEmail: input.actorEmail,
      isCoordinator: true,
      relaxEligibility: true,
      reason: input.reason?.trim()
        || (input.claimOnly
          ? 'Claim desde chat mali-whatsapp'
          : 'Asignación desde chat mali-whatsapp'),
    });
  }

  /**
   * Reabre un ciclo cerrado por la migración para asignarlo. Si la persona ya tiene otro abierto en el programa,
   * se asigna ese y el cerrado queda igual.
   */
  private async reopenMigrationClosed(id: string, waCycleId: number, actorEmail: string) {
    const waStage = normalizeEducacionStage((await this.waQueue?.read())?.rows.find(row => row.id === waCycleId)?.stage_slug ?? '');
    // La etapa abierta del chat evita bajarla en mali-whatsapp al sincronizar.
    const stageSlug = (EDUCACION_OPEN_STAGES as readonly string[]).includes(waStage) ? waStage : 'por_contactar';
    return this.prisma.$transaction(async tx => {
      const opp = await tx.educacionOpportunity.findUniqueOrThrow({ where: { id }, select: { personId: true, category: true } });
      await lockProgram(tx, opp.personId, opp.category);
      const open = await tx.educacionOpportunity.findFirst({
        where: { personId: opp.personId, category: opp.category, closedAt: null },
        orderBy: { createdAt: 'desc' }, select: { id: true },
      });
      if (open) return open.id;
      const now = new Date();
      await tx.educacionOpportunity.update({
        where: { id },
        data: {
          stageSlug, closedAt: null, closeReason: null,
          stageChangeActor: actorEmail, stageChangeSource: 'mali_one',
          stageChangeNote: 'Reabierto por el coordinador al asignar desde el chat (lo había cerrado la migración)',
          // Cuenta desde hoy: si no, el cierre por inactividad lo volvería a cerrar en la siguiente vuelta.
          lastInteractionAt: now, inactivitySide: 'team', nextActionType: 'primer_contacto', nextActionAt: now,
        },
      });
      return id;
    });
  }

  /**
   * Reparto automático de los ciclos abiertos sin asesor, los más antiguos primero. Modo «carga»: al asesor comercial
   * con menos ciclos abiertos (la regla que usaba mali-whatsapp). Modo «equitativo»: la misma cantidad a cada asesor,
   * sin mirar lo que ya tiene. Se agrupan por persona y programa.
   */
  async distributeUnassigned(input: {
    categoria: string; modo?: 'carga' | 'equitativo'; actorEmail: string; isCoordinator: boolean;
  }) {
    if (!input.isCoordinator) throw new ForbiddenException('Solo el coordinador puede repartir la cola');
    if (!this.waQueue) throw new BadRequestException('mali-whatsapp no configurado: no hay lista de asesores');
    const directory = await this.waQueue.advisorDirectory();
    const lineByCycle = await this.waQueue.lineByCycle().catch(() => undefined);
    const categoria = input.categoria === 'all' ? null : input.categoria;
    const where: Prisma.EducacionOpportunityWhereInput = {
      closedAt: null, OR: [{ advisorEmail: null }, { advisorEmail: '' }],
      ...(categoria === 'otros' ? { category: { notIn: ['ca', 'ep'] } } : categoria ? { category: categoria } : {}),
    };
    const pending = await this.prisma.educacionOpportunity.findMany({
      where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { personId: true, category: true }, distinct: ['personId', 'category'],
    });
    const open = input.modo === 'equitativo' ? [] : await this.prisma.educacionOpportunity.groupBy({
      by: ['advisorEmail'], where: { closedAt: null, advisorEmail: { not: null } }, _count: { _all: true },
    });
    // Equitativo: solo cuenta lo repartido en esta vuelta. shortcut: el sobrante va a los primeros por correo; rotarlo si se nota.
    const workload = new Map(open.map(row => [row.advisorEmail!.toLowerCase(), row._count._all]));
    const byArea = new Map<string, number>();
    let conflicts = 0;
    // Disponibilidad por día Lima: ausencias (available=false) fuera del reparto.
    const dayKey = limaDayKey();
    const agents = await this.prospectia?.agentEmails();
    for (const { personId, category } of pending) {
      let available: string[] = [];
      const assigned = await this.prisma.$transaction(async tx => {
        await lockProgram(tx, personId, category);
        const rows = await tx.educacionOpportunity.findMany({
          where: { ...where, personId, category },
          select: { id: true, advisorEmail: true, waCycleId: true, waProgram: true, prospectiaConversationId: true },
        });
        if (!rows.length) return null;
        const eligible = withProspectiaAccount(
          advisorsForCategory(directory, category, rows.map(row => row.waProgram), linesOf(rows, lineByCycle)), rows, agents);
        available = this.shifts ? await this.shifts.filterAvailable(eligible, dayKey) : eligible;
        const owner = await programOwner(tx, personId, category, eligible);
        if (owner.hasOwner && !owner.email) { conflicts++; return null; }
        // El titular con ciclos abiertos conserva a la persona aunque hoy falte; uno anterior, solo si está disponible.
        const keeps = owner.email && (owner.hasOwner || available.includes(owner.email)) ? owner.email : null;
        const advisor = keeps ?? pickLeastLoaded(available, workload);
        if (!advisor) { conflicts++; return null; }
        await assignGroup(tx, rows, advisor, input.actorEmail, keeps
          ? 'Continuidad en el mismo programa' : input.modo === 'equitativo' ? 'Reparto equitativo' : 'Reparto por carga');
        return { advisor, count: rows.length, ids: rows.map(row => row.id) };
      });
      if (assigned) {
        if (!available.includes(assigned.advisor)) await this.coverAbsent(assigned.ids);
        workload.set(assigned.advisor, (workload.get(assigned.advisor) ?? 0) + assigned.count);
        byArea.set(category, (byArea.get(category) ?? 0) + assigned.count);
      }
    }
    const by_area = [...byArea].map(([area, assigned]) => ({ area, assigned }));
    return { assigned: by_area.reduce((sum, row) => sum + row.assigned, 0), by_area, conflicts };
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
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const agreed = input.nextActionType === 'contacto_acordado';
    return this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        nextActionType: input.nextActionType,
        nextActionAt: input.nextActionAt,
        nextActionOwnerEmail: opp.nextActionOwnerEmail ?? opp.advisorEmail,
        // Tarea con fecha pactada: el reloj de reasignación corre desde el vencimiento.
        deadlineStartedAt: agreed ? input.nextActionAt : (opp.deadlineStartedAt ?? new Date()),
        inactivitySide: 'team',
      },
      include: { person: true, beneficiary: true },
    });
  }

  /** Cursos, sedes y campañas presentes en los ciclos, de más a menos frecuente. */
  async queueFilterOptions() {
    const [courses, sedes, campaigns] = await Promise.all([
      this.prisma.educacionOpportunity.groupBy({
        by: ['interestCourse'], where: { interestCourse: { not: null } },
        _count: { _all: true }, orderBy: { _count: { interestCourse: 'desc' } }, take: 300,
      }),
      this.prisma.educacionOpportunity.groupBy({
        by: ['interestSede'], where: { interestSede: { not: null } },
        _count: { _all: true }, orderBy: { _count: { interestSede: 'desc' } }, take: 100,
      }),
      this.prisma.educacionOpportunity.groupBy({
        by: ['captureCampaign'], where: { captureCampaign: { not: null } },
        _count: { _all: true }, orderBy: { _count: { captureCampaign: 'desc' } }, take: 100,
      }),
    ]);
    return {
      courses: courses.flatMap(row => row.interestCourse?.trim() ? [row.interestCourse] : []),
      sedes: sedes.flatMap(row => row.interestSede?.trim() ? [row.interestSede] : []),
      campaigns: campaigns.flatMap(row => row.captureCampaign?.trim() ? [row.captureCampaign] : []),
    };
  }

  /** Detalle de ciclo para ficha del asesor. */
  /** Resumen de solo lectura para el panel junto al chat de mali-whatsapp (fase 5). null si el ciclo no está en ONE. */
  async summaryForWaCycle(waCycleId: number) {
    const id = await opportunityIdForWaCycle(this.prisma, waCycleId);
    if (!id) return null;
    const row = await this.prisma.educacionOpportunity.findUnique({
      where: { id },
      select: {
        id: true, stageSlug: true, closedAt: true, closeReason: true, advisorEmail: true, paymentReviewPending: true,
        nextActionOwnerEmail: true, nextActionType: true, nextActionAt: true, interestCourse: true, interestSede: true, category: true,
        person: { select: { id: true, name: true, lastName: true, documentId: true, email: true, phone: true, documentType: true, gender: true } },
        beneficiary: { select: { id: true, name: true, lastName: true, documentId: true, email: true, phone: true, documentType: true, gender: true } },
        captureSourceSlug: true, captureMedium: true, captureCampaign: true, captureDetail: true, captureSystem: true,
        captureAt: true,
      },
    });
    if (!row) return null;
    const student = row.beneficiary ?? row.person;
    return {
      payment_data: {
        contactId: row.person.id,
        participantId: student.id,
        participant: row.beneficiary ? [row.beneficiary.name, row.beneficiary.lastName].filter(Boolean).join(' ') || 'Participante' : null,
        missing: missingReportData(row.person, row.beneficiary),
        // Para prellenar el formulario del chat; celular y correo pueden ser del contacto.
        values: {
          name: student.name, lastName: student.lastName, documentType: student.documentType, documentId: student.documentId,
          gender: student.gender, phone: student.phone || row.person.phone,
          email: student.email?.includes('@') ? student.email : row.person.email,
        },
      },
      cover_email: !row.closedAt && row.advisorEmail && row.nextActionOwnerEmail?.toLowerCase() !== row.advisorEmail.toLowerCase()
        ? row.nextActionOwnerEmail : null,
      opportunity_id: row.id, category: row.category, stage_slug: normalizeEducacionStage(row.stageSlug),
      closed_at: row.closedAt?.toISOString() ?? null, close_reason: row.closeReason,
      advisor_email: row.advisorEmail?.toLowerCase() ?? null, payment_review_pending: row.paymentReviewPending,
      next_action_type: row.nextActionType, next_action_at: row.nextActionAt?.toISOString() ?? null,
      interest_course: row.interestCourse, interest_sede: row.interestSede,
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
    // Enlaces viejos a un ciclo de mali-whatsapp («wa-cycle-<id>»): abren su ciclo en ONE.
    const waCycleId = /^wa-cycle-(\d+)$/.exec(opportunityId)?.[1];
    if (waCycleId) {
      const linked = await opportunityIdForWaCycle(this.prisma, Number(waCycleId));
      if (!linked) throw new NotFoundException('Ciclo no encontrado');
      opportunityId = linked;
    }
    const row = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      include: {
        person: true,
        beneficiary: true,
        sales: {
          include: {
            applications: { where: { reversedAt: null } },
            paymentReports: { where: { status: { in: ['pending', 'observed'] } }, orderBy: { createdAt: 'asc' } },
          },
        },
        activities: { orderBy: { occurredAt: 'desc' } },
        captures: { orderBy: { createdAt: 'desc' } },
        attemptLogs: { orderBy: { createdAt: 'desc' } },
        ownershipChanges: { orderBy: { createdAt: 'desc' }, take: 10 },
        conversations: { where: { system: { not: 'mali_whatsapp_cycle' } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!row) throw new NotFoundException('Oportunidad no encontrada');

    if (access && !access.isCoordinator) {
      const actor = access.actorEmail.trim().toLowerCase();
      if (!actor || (row.advisorEmail?.toLowerCase() !== actor &&
          (row.closedAt || row.nextActionOwnerEmail?.toLowerCase() !== actor))) {
        throw new ForbiddenException('Este ciclo no está en tu bandeja');
      }
    }

    const savedChat = row.conversations?.filter(c => c.system === 'mali_whatsapp').at(-1);
    const linkedChat = savedChat ? Number(savedChat.externalId) : row.waCycleId
      ? (await this.waQueue?.readLast())?.rows.find(item => item.id === row.waCycleId)?.conversation_id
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
    // Solo este ciclo: los demás ciclos del cliente están en su misma ficha, cada uno con su actividad.
    const activities = [...(row.activities ?? []), ...legacyActivities]
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
    const advisorNames = await this.waQueue?.advisorLabels() ?? new Map<string, string>();
    // Un asesor por persona y programa: la ficha avisa si la persona también está en otro programa.
    const otherPrograms = await this.prisma.educacionOpportunity.findMany({
      where: {
        personId: row.personId, id: { not: row.id }, closedAt: null, category: { not: row.category },
        ...(access && !access.isCoordinator ? { OR: [
          { advisorEmail: access.actorEmail }, { nextActionOwnerEmail: access.actorEmail },
        ] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, category: true, interestCourse: true, stageSlug: true, advisorEmail: true },
    });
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
      stage_slug: stageSlug,
      /** Última observación escrita en la etapa actual. */
      observation: observation ? {
        text: observation.notes ?? '', actor: observation.actorEmail, date: observation.occurredAt.toISOString(),
        remind_at: row.nextActionType === 'observacion' || row.nextActionType === 'observacion_caja'
          ? row.nextActionAt?.toISOString() ?? null : null,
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
      // Prospectia trae ciclos en Pago reportado sin venta en ONE: también falta reportar el pago.
      payment_incomplete: (row.paymentReviewPending || row.stageSlug === 'pago_reportado') && !sale && !row.closedAt,
      payment_modality: row.paymentModality,
      first_installment_amount: row.firstInstallmentAmount
        ? Number(row.firstInstallmentAmount)
        : null,
      total_call_attempts: row.totalCallAttempts,
      total_message_attempts: row.totalMessageAttempts,
      /** Racha actual de toques (se reinicia al responder el lead). */
      touch_count: row.totalCallAttempts + row.totalMessageAttempts,
      touch_limit: MAX_TOUCHES,
      last_interaction_at: (row.lastInteractionAt ?? row.createdAt)?.toISOString() ?? null,
      inactivity_side: row.inactivitySide ?? null,
      inactivity_threshold_days: INACTIVITY_DAYS[row.category] ?? INACTIVITY_DEFAULT_DAYS,
      inactive_days: (() => {
        const anchor = row.lastInteractionAt ?? row.createdAt;
        if (!anchor) return null;
        return Math.max(0, Math.floor((Date.now() - anchor.getTime()) / (24 * 60 * 60_000)));
      })(),
      closed_at: row.closedAt?.toISOString() ?? null,
      close_reason: row.closeReason,
      conversation_url: prospectiaUrl ?? whatsappConversationUrl(linkedChat),
      prospectia_url: prospectiaUrl,
      whatsapp_url: whatsappConversationUrl(linkedChat),
      prospectia_last_at: typeof lastActivity === 'number' && Number.isFinite(lastActivity) ? new Date(lastActivity * 1000).toISOString() : null,
      whatsapp_history_unavailable: Boolean(row.waCycleId && !waHistory),
      other_programs: otherPrograms.map(item => ({
        id: item.id, category: item.category, interest_course: item.interestCourse,
        stage_slug: normalizeEducacionStage(item.stageSlug), advisor_email: item.advisorEmail,
      })),
      whatsapp_chats: (waHistory?.chats ?? []).map(chat => ({
        id: chat.id,
        line_phone: chat.line_phone ?? null,
        line_program: chat.line_program ?? null,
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
      missing_fields: missingReportData(row.person, row.beneficiary),
      sale: sale
        ? {
            id: sale.id,
            amount_agreed: Number(sale.amountAgreed),
            payment_status: sale.paymentStatus,
            status: sale.status,
            amount_applied: applied,
            balance: Math.max(0, Number(sale.amountAgreed) - applied),
            reported_txn_code: sale.reportedTxnCode,
            observed_reports: sale.paymentReports.filter(r => r.status === 'observed').map(r => ({
              id: r.id, amount: Number(r.amount), code: r.reportedTxnCode, method: r.reportedMethod,
              note: r.observedNote, item: r.soldItem,
              // Todo el carrito reportado, para prellenarlo al corregir.
              items: r.soldItems ?? (r.soldItem ? [r.soldItem] : []),
            })),
            pending_reports: sale.paymentReports.filter(r => r.status === 'pending').map(r => ({
              id: r.id,
              amount: Number(r.amount),
              reported_txn_code: r.reportedTxnCode,
              reported_method: r.reportedMethod,
              reported_at: r.createdAt.toISOString(),
            })),
          }
        : null,
      requires_review: row.requiresReview,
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

  /**
   * Cola: coordinador ve equipo; asesor solo titularidad o tareas que cubre.
   * El filtro de alcance es de servidor (no solo UI).
   */
  async listQueue(params: {
    categoria?: string;
    page?: number;
    limit?: number;
    view?: 'unassigned' | 'all_open' | 'all_cycles' | 'closed' | 'overdue' | 'to_reassign' | 'my_pending' | 'my_cycles' | 'portfolio';
    /** Ciclos con un pago que el asesor debe confirmar o descartar, aunque estén cerrados: van en Pendientes. */
    unclearPaymentIds?: string[];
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
    /** Solo total (KPIs): sin filas ni joins de beneficiarios. */
    totalsOnly?: boolean;
    /** Una fila por cliente (su ciclo más urgente) y totales por cliente. Sin esto, una fila por ciclo (Tablero). */
    byClient?: boolean;
  }) {
    const page = Number.isSafeInteger(params.page) ? Math.max(1, params.page!) : 1;
    const limit = Number.isSafeInteger(params.limit) ? Math.min(100, Math.max(1, params.limit!)) : 25;
    const view = params.view ?? 'unassigned';
    const now = new Date();
    const email = (params.actorEmail ?? '').trim().toLowerCase();
    const isCoordinator = params.isCoordinator === true;
    const advisor = isCoordinator ? params.advisorEmail?.trim().toLowerCase() : undefined;
    const totalsOnly = params.totalsOnly === true;
    const clauses: Prisma.EducacionOpportunityWhereInput[] = [];
    const portfolio = view === 'portfolio';
    // Solo la coordinación puede usar «Ver como».
    const selectedAdvisor = advisor || email;
    const advisorIs = { equals: selectedAdvisor, mode: 'insensitive' } as const;
    const owned = { advisorEmail: advisorIs };
    const covered = { closedAt: null, nextActionOwnerEmail: advisorIs };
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
      if (view === 'to_reassign') clauses.push(toReassignWhere(now, await reassignPeople(this.prisma)));
    }
    const inCategory: Prisma.EducacionOpportunityWhereInput = params.categoria === 'otros' ? { category: { notIn: ['ca', 'ep'] } }
      : params.categoria && params.categoria !== 'all' ? { category: params.categoria } : {};
    if (!isCoordinator && !portfolio) clauses.push(scope);
    if (inCategory.category) clauses.push(inCategory);
    if (params.stage) clauses.push({ stageSlug: { in: rawStageSlugs(params.stage) } });
    if (params.course) clauses.push({ interestCourse: { contains: params.course, mode: 'insensitive' } });
    if (params.sede) clauses.push({ interestSede: { contains: params.sede, mode: 'insensitive' } });
    if (params.from || params.to) clauses.push({ lastInteractionAt: { gte: params.from, lte: params.to } });
    if (params.bucket === 'closed') clauses.push({ closedAt: { not: null } });
    // Un cliente está en Cerrados solo si no le queda ningún ciclo abierto en la misma cartera y programa.
    if (params.bucket === 'closed' && params.byClient) clauses.push({ person: { opportunitiesAsContact: { none: {
      AND: [{ closedAt: null }, inCategory, portfolio ? scope : advisor ? owned : {}],
    } } } });
    if (params.bucket === 'active') clauses.push({ closedAt: null, stageSlug: { in: ACTIVE_STAGES.flatMap(rawStageSlugs) } });
    // WA/Prospectia solo bloquean el WHERE en Pendientes o filtro de chat; si no, van en paralelo o se omiten (KPI).
    const unreadInFilter = params.bucket === 'pending'
      || params.interaction === 'whatsapp'
      || params.interaction === 'none';
    const loadExternalUnread = async () => {
      const prospectiaUnread = this.prospectia?.unreadConversationIds() ?? new Set<number>();
      const waUnreadSnap = await this.waQueue?.readUnread();
      const unreadWa = waUnreadSnap?.rows ?? [];
      const waUnread = new Set(unreadWa.map(cycle => cycle.id));
      // Un ciclo de mali-whatsapp sin ciclo en ONE: su chat sin leer se marca por contacto.
      const linkedUnread = new Set(unreadWa.length ? (await this.prisma.educacionOpportunity.findMany({
        where: { waCycleId: { in: [...waUnread] } }, select: { waCycleId: true },
      })).map(row => row.waCycleId) : []);
      const waUnreadContacts = new Set(unreadWa.flatMap(cycle =>
        !linkedUnread.has(cycle.id) && cycle.contact_id ? [cycle.contact_id] : []));
      return { waUnreadSnap, prospectiaUnread, waUnread, waUnreadContacts };
    };
    type UnreadPack = Awaited<ReturnType<typeof loadExternalUnread>>;
    let unreadPack: UnreadPack | undefined;
    let deferredUnread: Promise<UnreadPack> | undefined;
    if (unreadInFilter) unreadPack = await loadExternalUnread();
    else if (!totalsOnly) deferredUnread = loadExternalUnread();
    const emptyUnread = {
      waUnreadSnap: undefined as UnreadPack['waUnreadSnap'],
      prospectiaUnread: new Set<number>(),
      waUnread: new Set<number>(),
      waUnreadContacts: new Set<number>(),
    };
    const activeUnread = () => unreadPack ?? emptyUnread;
    const unread: Prisma.EducacionOpportunityWhereInput = { OR: [
      { waCycleId: { in: [...activeUnread().waUnread] } },
      { waContactId: { in: [...activeUnread().waUnreadContacts] } },
      { person: { waContactId: { in: [...activeUnread().waUnreadContacts] } } },
      { prospectiaConversationId: { in: [...activeUnread().prospectiaUnread] } },
    ] };
    const cajaObserved = { OR: [
      { nextActionType: 'observacion_caja' },
      { paymentReviewPending: true, sales: { none: {} }, closedAt: null },
      { sales: { some: { paymentReports: { some: { status: 'observed' } } } } },
      { id: { in: params.unclearPaymentIds ?? [] } },
    ] };
    const reminder = { nextActionType: 'observacion', nextActionAt: { lte: endOfLimaDay(now) } };
    if (params.bucket === 'pending') clauses.push({ OR: [cajaObserved, { closedAt: null, OR: [
      unread, reminder, { stageSlug: { in: PENDING_STAGES.flatMap(rawStageSlugs) } },
    ] }] });
    if (params.origin) clauses.push({ channel: { in: [...EDUCACION_ORIGIN_CHANNELS[params.origin]] } });
    // Llamadas y gestiones manuales pueden estar ligadas solo al ciclo de WA (sin oportunidad en ONE).
    const activitySystem = params.interaction === 'anura' || params.interaction === 'manual' ? params.interaction : null;
    const waCyclesWithActivity = activitySystem ? new Set((await this.prisma.educacionCrmActivity.findMany({
      where: { externalSystem: activitySystem, waCycleId: { not: null } }, select: { waCycleId: true }, distinct: ['waCycleId'],
    })).map(row => row.waCycleId!)) : null;
    // Sin snapshot pesado: ciclo enlazado a WA o conversación local cuenta como chat WhatsApp.
    if (params.interaction === 'whatsapp') {
      clauses.push({ OR: [
        { waCycleId: { not: null } }, { conversations: { some: { system: 'mali_whatsapp' } } },
      ] });
    } else if (params.interaction === 'none') {
      clauses.push({
        waCycleId: null,
        prospectiaConversationId: null,
        conversations: { none: { system: { not: 'mali_whatsapp_cycle' } } },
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
    const words = searchWords(params.query);
    const matchingWa = new Set<number>();
    if (words.length) {
      const matchesPerson = personSearch(words);
      const visible = portfolio ? scope : {};
      // Otra ficha con el mismo contacto de WhatsApp.
      // shortcut: solo con hasta 200 contactos que coincidan; una búsqueda más amplia ya los trae por nombre.
      const families = await this.prisma.educacionOpportunity.findMany({
        where: { ...visible, AND: [{ OR: [{ person: matchesPerson }, { beneficiary: matchesPerson }] }] },
        select: { waContactId: true, person: { select: { waContactId: true } } }, take: 200,
      });
      for (const item of families) {
        const id = item.waContactId ?? item.person.waContactId;
        if (id) matchingWa.add(id);
      }
      clauses.push({ OR: [
        // Todos los ciclos del contacto, aunque quien coincida sea el alumno de otro de sus ciclos.
        { person: { opportunitiesAsContact: { some: { ...visible, beneficiary: matchesPerson } } } },
        { waContactId: { in: [...matchingWa] } }, { person: { waContactId: { in: [...matchingWa] } } },
        cycleSearch(words),
      ] });
    }
    const where = { AND: clauses };
    const pageOffset = (page - 1) * limit;
    const desc = params.order !== 'asc';
    const direction = desc ? 'desc' as const : 'asc' as const;
    // createdAt nunca es nulo: Prisma rechaza `nulls` en esa columna.
    const sortBy = params.sort === 'created' ? { createdAt: direction }
      : { lastInteractionAt: { sort: direction, nulls: 'last' as const } };
    // select mínimo: `include` arrastraba `payload` JSON de cada ciclo.
    const queueSelect = {
      id: true, waCycleId: true, waContactId: true, stageSlug: true, category: true, channel: true,
      sourceLabel: true, interestCourse: true, interestSede: true, advisorEmail: true,
      nextActionType: true, nextActionAt: true, nextActionOwnerEmail: true, closedAt: true, closeReason: true,
      lastInteractionAt: true, assignedAt: true, createdAt: true, updatedAt: true, paymentReviewPending: true,
      totalCallAttempts: true, totalMessageAttempts: true, prospectiaConversationId: true,
      requiresReview: true, captureSourceSlug: true, captureMedium: true, captureCampaign: true, captureDetail: true,
      captureSystem: true, captureAt: true,
      person: { select: { id: true, name: true, lastName: true, phone: true, email: true, waContactId: true } },
      beneficiary: { select: { id: true, name: true, lastName: true } },
      _count: { select: { sales: true } },
    } satisfies Prisma.EducacionOpportunitySelect;
    const read = (filter: Prisma.EducacionOpportunityWhereInput, take: number) =>
      this.prisma.educacionOpportunity.findMany({
        where: filter, select: queueSelect,
        orderBy: [sortBy, { id: 'asc' }],
        take,
      });
    // Priorizar antes de paginar: Caja → no leídos → recordatorios → resto. Sin duplicar.
    const readPage = async () => {
      const take = pageOffset + limit;
      if (params.bucket !== 'pending') return read(where, take);
      const rows = await read({ AND: [where, cajaObserved] }, take);
      for (const group of [unread, reminder, {}]) {
        if (rows.length >= take) break;
        const remaining = await read({ AND: [where, group], id: { notIn: rows.map(row => row.id) } }, take - rows.length);
        rows.push(...remaining);
      }
      return rows;
    };
    /** La misma prioridad, por cliente: cada uno sale una vez, con el ciclo que lo puso en ese lugar. */
    const readClients = async () => {
      const groups: Prisma.EducacionOpportunityWhereInput[] = params.bucket === 'pending' ? [cajaObserved, unread, reminder, {}] : [{}];
      const take = pageOffset + limit;
      const field = params.sort === 'created' ? 'createdAt' : 'lastInteractionAt';
      const clients: Array<{ id: string; group: Prisma.EducacionOpportunityWhereInput }> = [];
      for (const group of groups) {
        if (clients.length >= take) break;
        const found = await this.prisma.educacionOpportunity.groupBy({
          by: ['personId'], where: { AND: [where, group], personId: { notIn: clients.map(client => client.id) } },
          orderBy: [desc ? { _max: { [field]: 'desc' } } : { _min: { [field]: 'asc' } }, { personId: 'asc' }],
          take: take - clients.length,
        });
        clients.push(...found.map(row => ({ id: row.personId, group })));
      }
      const shown = clients.slice(pageOffset, take);
      const cycles = (await Promise.all(groups.map(group => {
        const ids = shown.filter(client => client.group === group).map(client => client.id);
        return ids.length ? this.prisma.educacionOpportunity.findMany({
          where: { AND: [where, group], personId: { in: ids } }, select: queueSelect,
          orderBy: [sortBy, { id: 'asc' }], distinct: ['personId'],
        }) : [];
      }))).flat();
      return shown.flatMap(client => cycles.find(cycle => cycle.person.id === client.id) ?? []);
    };
    const countPromise = params.system === 'wa'
      ? Promise.resolve(0)
      : params.byClient ? this.prisma.educacionPerson.count({ where: { opportunitiesAsContact: { some: where } } })
        : this.prisma.educacionOpportunity.count({ where });
    if (totalsOnly) {
      const oneTotal = await countPromise;
      return {
        items: [],
        total: oneTotal,
        page,
        limit,
        can_assign: isCoordinator,
        whatsapp_status: activeUnread().waUnreadSnap?.status ?? (deferredUnread ? 'ok' : 'unavailable'),
      };
    }
    const pagePromise = params.system === 'wa' ? Promise.resolve([]) : params.byClient ? readClients() : readPage();
    const [oneTotal, rows, packed] = await Promise.all([
      countPromise,
      pagePromise,
      deferredUnread ?? Promise.resolve(unreadPack ?? emptyUnread),
    ]);
    unreadPack = packed;
    const { waUnreadSnap, prospectiaUnread, waUnread, waUnreadContacts } = activeUnread();
    const oneItems = rows.map((row) => ({
        id: row.id,
        origin: 'one' as const,
        wa_cycle_id: row.waCycleId,
        wa_contact_id: row.person.waContactId ?? row.waContactId,
        // shortcut: todo usuario con crm_educacion abre cualquier ficha; acotar por rol cuando se defina.
        can_open: true,
        stage_slug: normalizeEducacionStage(row.stageSlug),
        category: row.category,
        channel: row.channel,
        source_label: row.sourceLabel,
        interest_course: row.interestCourse,
        interest_sede: row.interestSede,
        advisor_email: row.advisorEmail,
        next_action_type: row.nextActionType,
        next_action_at: row.nextActionAt?.toISOString() ?? null,
        next_action_owner_email: row.nextActionOwnerEmail,
        closed_at: row.closedAt?.toISOString() ?? null,
        close_reason: row.closeReason,
        last_contact_at: (row.lastInteractionAt ?? row.createdAt).toISOString(),
        assigned_at: row.assignedAt?.toISOString() ?? null,
        unread: (row.waCycleId != null && waUnread.has(row.waCycleId))
          || (!row.closedAt && [row.waContactId, row.person.waContactId].some(id => id != null && waUnreadContacts.has(id)))
          || (row.prospectiaConversationId != null && prospectiaUnread.has(row.prospectiaConversationId)),
        requires_review_for_action: !row.closedAt && !row.nextActionType && stagesToReview.includes(row.stageSlug),
        captacion: captacionDto(row.captureSourceSlug ? {
          source: row.captureSourceSlug, medium: row.captureMedium as Captacion['medium'], campaign: row.captureCampaign,
          detail: row.captureDetail, system: row.captureSystem as Captacion['system'],
        } : null, row.captureAt),
        payment_review_pending: row.paymentReviewPending,
        payment_incomplete: (row.paymentReviewPending || row.stageSlug === 'pago_reportado') && !row.closedAt && row._count.sales === 0,
        requires_review: row.requiresReview,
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
    const visible = params.byClient ? oneItems : oneItems.slice(pageOffset, pageOffset + limit);
    const personIds = visible.map(item => item.person.id);
    const relations = personIds.length ? await this.prisma.educacionOpportunity.findMany({
      where: {
        ...(!isCoordinator ? { AND: [scope] } : {}),
        beneficiaryPersonId: { not: null },
        personId: { in: personIds },
      },
      select: { personId: true, beneficiary: { select: { id: true, name: true, lastName: true } } },
      orderBy: { id: 'asc' },
    }) : [];
    // Cuántos ciclos tiene el cliente (abiertos y cerrados): los mismos que muestra su ficha.
    const cycleCounts = personIds.length ? await this.prisma.educacionOpportunity.groupBy({
      by: ['personId'],
      where: { personId: { in: personIds }, ...(!isCoordinator ? scope : {}) },
      _count: { _all: true, closedAt: true },
    }) : [];
    return {
      items: visible.map(item => {
        const beneficiaries = new Map<string, { id: string; name: string | null; last_name: string | null }>();
        for (const relation of relations) {
          const beneficiary = relation.beneficiary;
          if (!beneficiary) continue;
          if (relation.personId === item.person.id) beneficiaries.set(beneficiary.id, { id: beneficiary.id, name: beneficiary.name, last_name: beneficiary.lastName });
        }
        const count = cycleCounts.find(row => row.personId === item.person.id)?._count;
        return { ...item, contact_beneficiaries: [...beneficiaries.values()], contact_cycles: count?._all ?? 1,
          contact_open_cycles: count ? count._all - count.closedAt : item.closed_at ? 0 : 1 };
      }),
      total: oneTotal,
      page,
      limit,
      can_assign: isCoordinator,
      whatsapp_status: waUnreadSnap?.status ?? 'unavailable',
    };
  }

  async listQueueAdvisors() {
    const [owners, taskOwners, shifts, directory] = await Promise.all([
      this.prisma.educacionOpportunity.groupBy({ by: ['advisorEmail'], _count: { _all: true } }),
      this.prisma.educacionOpportunity.findMany({
        where: registeredTask, select: { nextActionOwnerEmail: true }, distinct: ['nextActionOwnerEmail'],
      }),
      this.prisma.educacionAdvisorShift.findMany({
        where: { active: true }, select: { advisorEmail: true }, distinct: ['advisorEmail'],
      }),
      this.waQueue?.advisorDirectory().catch(() => []) ?? [],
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
    // También quien atiende una línea incluida a mano aunque no sea asesor comercial (La Molina).
    const eligible = new Map(directory.flatMap(advisor => advisor.email
      && (advisorsForCategory([advisor], 'general').length || advisor.included_lines?.length)
      ? [[advisor.email.toLowerCase(), advisor] as const] : []));
    for (const email of eligible.keys()) if (!emails.has(email)) emails.set(email, 0);
    const users = await this.prisma.user.findMany({
      where: { email: { in: [...emails.keys()], mode: 'insensitive' } },
      select: { email: true, name: true },
    });
    const names = new Map(users.map(user => [user.email.toLowerCase(), user.name]));
    for (const advisor of directory) if (advisor.email && !names.get(advisor.email)?.trim()) names.set(advisor.email, advisor.label);
    return [...emails].map(([email, cycles]) => ({
      email, name: names.get(email)?.trim() || email, cycles,
      all_programs: !!eligible.get(email)?.all_programs, programs: eligible.get(email)?.programs ?? [],
      /** Puede recibir leads (en Reasignar en grupo); cada ciclo se valida igual al guardar. */
      can_receive: eligible.has(email),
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
