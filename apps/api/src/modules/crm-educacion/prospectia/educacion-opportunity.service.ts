import { initialAdvisor } from '../educacion-advisor';
import { EducacionWaQueueService } from '../educacion-wa-queue.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service';
import {
  EDUCACION_CLOSE_REASONS, isManualEducacionStage, isOpenEducacionStage, limaDayKey, normalizeEducacionStage,
} from '../educacion-stages';
import { MIN_PARTICIPANT_AGE_YEARS } from '@mali-one/shared';
import { documentProblem, personPlace } from '../educacion-sale-data';
import { matchPersonBySignals, resolvePersonBySignals } from '../educacion-person-identity';
import { EducacionCaptacionService } from '../educacion-captacion.service';

function enrichmentOf(payload: unknown): {
  fromMeta?: boolean;
  inbox?: { id?: number; kind?: string; label?: string } | null;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const enrichment = (payload as { enrichment?: unknown }).enrichment;
  if (!enrichment || typeof enrichment !== 'object') return null;
  return enrichment as {
    fromMeta?: boolean;
    inbox?: { id?: number; kind?: string; label?: string } | null;
  };
}

function fromMetaFlag(sourceLabel: string | null, payload: unknown): boolean {
  if (sourceLabel && /(^|·\s)Meta(\s·|$)/.test(sourceLabel)) return true;
  return enrichmentOf(payload)?.fromMeta === true;
}

function inboxLabelOf(sourceLabel: string | null, payload: unknown): string | null {
  const fromPayload = enrichmentOf(payload)?.inbox?.label?.trim();
  if (fromPayload) return fromPayload;
  if (!sourceLabel) return null;
  const known = ['Web', 'WA CA', 'WA EP', 'WA XP'];
  for (const label of known) {
    if (sourceLabel.includes(`· ${label}`) || sourceLabel.endsWith(label)) return label;
  }
  return null;
}

export type OpportunityListItem = {
  id: string;
  channel: string;
  external_id: string;
  source_label: string | null;
  /** Prospectia con atribución anuncio Meta (ctwa_*). */
  from_meta: boolean;
  /** Inbox Prospectia corto: Web | WA CA | WA EP | WA XP */
  prospectia_inbox: string | null;
  /** Alias honesto de came_with_inbound: hay conversación en Prospectia/Chatwoot. */
  has_prospectia_chat: boolean;
  /** Puente a mali-whatsapp; no define solo contacto. */
  linked_wa: boolean;
  category: string;
  stage_slug: string;
  advisor_email: string | null;
  /** Solo lectura UI (Chatwoot); no es la etapa comercial */
  prospectia_status: string | null;
  interest_course: string | null;
  lead_score: number | null;
  /** @deprecated Prefer has_prospectia_chat (mismo valor). */
  came_with_inbound: boolean;
  wa_cycle_id: number | null;
  wa_contact_id: number | null;
  requires_review: boolean;
  first_seen_at: string;
  last_interaction_at: string | null;
  closed_at: string | null;
  classification: string;
  assigned_user_label: string | null;
  person: {
    id: string;
    phone: string | null;
    email: string | null;
    name: string | null;
    last_name: string | null;
  };
  /** Shape compatible con EducationLead del historial WA */
  contacts: {
    name: string | null;
    last_name: string | null;
    phone: string | null;
    email: string | null;
  };
};

@Injectable()
export class EducacionOpportunityService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly captacion?: EducacionCaptacionService,
    @Optional() private readonly waQueue?: EducacionWaQueueService,
  ) {}

  async list(params: {
    categoria?: string;
    channel?: string;
    q?: string;
    view?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
    const where = this.buildWhere(params);
    const [total, rows] = await Promise.all([
      this.prisma.educacionOpportunity.count({ where }),
      this.prisma.educacionOpportunity.findMany({
        where,
        include: { person: true },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: rows.map((row) => this.toListItem(row)),
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async listSoloContacto(params: {
    categoria?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    return this.list({
      ...params,
      channel: 'prospectia',
      view: 'solo_contacto',
    });
  }

  async findOpenByPhone(phone: string) {
    const digits = String(phone ?? '').replace(/\D/g, '');
    if (!digits) return null;
    const e164 = digits.startsWith('+') ? digits : `+${digits}`;
    const variants = [...new Set([e164, `+${digits}`, digits])];
    return this.prisma.educacionOpportunity.findFirst({
      where: {
        closedAt: null,
        channel: 'prospectia',
        person: { phone: { in: variants } },
      },
      include: { person: true },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async findOpenByEmail(email: string) {
    const normalized = String(email ?? '').trim().toLowerCase();
    if (!normalized) return null;
    return this.prisma.educacionOpportunity.findFirst({
      where: {
        closedAt: null,
        channel: 'prospectia',
        person: { email: normalized },
      },
      include: { person: true },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async linkCycle(input: {
    waCycleId: number;
    waContactId?: number;
    phone?: string;
    email?: string;
    waUserId?: string;
    waUsername?: string;
    documentId?: string;
    category?: string;
    markInbound?: boolean;
  }) {
    if (!Number.isInteger(input.waCycleId) || input.waCycleId < 1) {
      throw new BadRequestException('waCycleId inválido');
    }
    return this.prisma.$transaction(async (tx) => {
      // Serialize this small binding operation, including different cycles
      // competing for one opportunity. No network calls inside the transaction.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261120, 1)`;
      const existing = await tx.educacionOpportunity.findMany({
        where: { waCycleId: input.waCycleId }, include: { person: true }, take: 2,
      });
      const unmatched = (reason: string) => ({ linked: false, reason, opportunity: null });
      if (existing.length > 1) return unmatched('ambiguous_existing_link');
      if (existing.length === 1) {
        const row = existing[0];
        if ((input.category && row.category !== input.category) ||
            (input.waContactId && row.waContactId && row.waContactId !== input.waContactId)) {
          return unmatched('existing_link_conflict');
        }
        return { linked: true, reason: null, opportunity: this.toListItem(row) };
      }
      const signals = {
        waContactId: input.waContactId, waUserId: input.waUserId, waUsername: input.waUsername,
        phone: input.phone, email: input.email, documentId: input.documentId,
      };
      if (!Object.values(signals).some((value) => value != null && String(value).trim())) {
        return unmatched('missing_identity');
      }
      const match = await matchPersonBySignals(tx, signals);
      if (!match.personId) return unmatched('not_found');
      if (match.ambiguous) return unmatched('ambiguous_match');
      const candidates = await tx.educacionOpportunity.findMany({
        where: {
          closedAt: null, waCycleId: null,
          channel: { in: ['prospectia', 'manual', 'widget', 'anura'] },
          ...(input.category ? { category: input.category } : {}),
          personId: match.personId,
        },
        include: { person: true }, take: 2,
      });
      if (candidates.length !== 1) {
        return unmatched(candidates.length ? 'ambiguous_match' : 'not_found');
      }
      const opportunity = candidates[0];
      if (input.waContactId && opportunity.waContactId && opportunity.waContactId !== input.waContactId) {
        return unmatched('contact_conflict');
      }
      const updated = await tx.educacionOpportunity.update({
        where: { id: opportunity.id },
        data: { waCycleId: input.waCycleId, waContactId: input.waContactId ?? opportunity.waContactId },
        include: { person: true },
      });
      if (updated.advisorEmail) {
        await tx.educacionWaStageSync.upsert({
          where: { opportunityId: updated.id }, create: { opportunityId: updated.id },
          update: { revision: { increment: 1 }, nextAttemptAt: new Date() },
        });
      }
      return { linked: true, reason: null, opportunity: this.toListItem(updated) };
    });
  }

  async getById(id: string) {
    const row = await this.prisma.educacionOpportunity.findUnique({
      where: { id },
      include: { person: true },
    });
    if (!row) throw new NotFoundException('Oportunidad no encontrada');
    return this.toListItem(row);
  }

  /**
   * Cambia etapa (cualquier ciclo guardado en ONE) y asesor.
   * prospectiaStatus no se escribe aquí (solo lectura Chatwoot).
   */
  async patchCommercial(id: string, input: {
    stageSlug?: string;
    note?: string;
    advisorEmail?: string | null;
    interestCourse?: string | null;
    interestSede?: string | null;
    close?: boolean;
    /** Observación de la etapa (texto libre por ahora; luego lista cerrada por etapa). */
    observation?: string;
    /** Fecha opcional: ese día el ciclo aparece en Pendientes (sin etiqueta «Vencida»). */
    observationAt?: Date;
    /** Coordinación ya revisó la alerta de posible duplicado. */
    reviewed?: boolean;
  }, access: { actorEmail: string; isCoordinator: boolean; source?: 'prospectia' }) {
    const row = await this.prisma.educacionOpportunity.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Oportunidad no encontrada');
    const actor = access.actorEmail.trim().toLowerCase();
    if (!access.isCoordinator && (!actor ||
      ![row.advisorEmail?.toLowerCase(), row.nextActionOwnerEmail?.toLowerCase()].includes(actor))) {
      throw new ForbiddenException('No tienes permiso para cambiar esta oportunidad');
    }
    const data: Prisma.EducacionOpportunityUpdateInput = {};
    if (input.reviewed) {
      if (!access.isCoordinator) throw new ForbiddenException('Solo Coordinación puede cerrar esta revisión');
      data.requiresReview = false;
    }
    const currentStage = normalizeEducacionStage(row.stageSlug);
    const stage = input.stageSlug?.trim() ? normalizeEducacionStage(input.stageSlug) : currentStage;
    if (input.close || stage !== currentStage) {
      if (row.closedAt) throw new ConflictException('El ciclo está cerrado');
      if (stage === 'venta_exitosa') throw new BadRequestException('Caja debe confirmar el pago para cerrar la venta');
      if (stage === 'pago_reportado') throw new BadRequestException('Registra el comprobante para pasar a Pago reportado');
      const terminal = (EDUCACION_CLOSE_REASONS as readonly string[]).includes(stage);
      if ((!isOpenEducacionStage(stage) && !terminal) || (input.close && !terminal)) {
        throw new BadRequestException('Selecciona una etapa comercial válida');
      }
      if (!isManualEducacionStage(stage)) {
        throw new BadRequestException('Esa etapa es automática: a mano solo Evaluando, Interesado, Promesa de compra o No interesado');
      }
      if (row.paymentReviewPending) {
        throw new ConflictException('El ciclo tiene un comprobante pendiente de Caja');
      }
      data.stageSlug = stage;
      data.stageChangeActor = access.actorEmail.trim();
      data.stageChangeNote = input.note?.trim() || null;
      if (access.source) data.stageChangeSource = access.source;
      if (terminal) Object.assign(data, {
        closedAt: new Date(), closeReason: stage, nextActionType: null, nextActionAt: null,
        nextActionOwnerEmail: null, deadlineStartedAt: null,
      });
      // Cerrar descarta el pago que Caja observó; queda en el historial. Solo se decide desde ONE.
      const observed = terminal ? await this.prisma.educacionSale.findFirst({
        where: { opportunityId: id, paymentReports: { some: { status: 'observed' } } },
        select: { id: true, paymentReports: { where: { status: 'observed' }, select: { amount: true, reportedTxnCode: true } } },
      }) : null;
      if (observed) {
        if (access.source) throw new ConflictException('El ciclo tiene un pago observado por Caja');
        data.sales = { update: { where: { id: observed.id }, data: {
          status: 'cancelled',
          paymentReports: { updateMany: { where: { status: 'observed' }, data: { status: 'discarded' } } },
        } } };
        data.stageChangeNote = [input.note?.trim(), `Pago observado descartado: ${observed.paymentReports
          .map(report => `${report.reportedTxnCode ?? 'sin código'} (S/ ${report.amount})`).join(', ')}`].filter(Boolean).join(' · ');
      }
    }
    if (input.advisorEmail !== undefined && (input.advisorEmail?.trim().toLowerCase() || null) !== (row.advisorEmail?.toLowerCase() ?? null)) {
      throw new BadRequestException('Reasigna desde la cola para actualizar todo el programa');
    }
    const course = input.interestCourse === undefined ? row.interestCourse : input.interestCourse?.trim() || null;
    const sede = input.interestSede === undefined ? row.interestSede : input.interestSede?.trim() || null;
    if (course !== row.interestCourse || sede !== row.interestSede) {
      if (row.closedAt) throw new ConflictException('El ciclo está cerrado');
      Object.assign(data, { interestCourse: course, interestSede: sede });
      // El interés anterior queda en las opciones del ciclo.
      if (row.interestCourse || row.interestSede) data.interestOptions = [
        ...(Array.isArray(row.interestOptions) ? row.interestOptions : []),
        { ...(row.interestCourse ? { course: row.interestCourse } : {}), ...(row.interestSede ? { sede: row.interestSede } : {}) },
      ] as Prisma.InputJsonValue;
    }
    const observation = input.observation?.trim();
    if (observation) {
      data.activities = { create: {
        waCycleId: row.waCycleId, channel: 'observation', occurredAt: new Date(), actorEmail: actor,
        result: 'observation', notes: observation, externalSystem: 'mali_one',
        payload: { stage, ...(input.observationAt ? { remind_at: input.observationAt.toISOString() } : {}) },
      } };
      // La observación nueva reemplaza el recordatorio de la anterior; no toca otras tareas internas.
      if (input.observationAt) Object.assign(data, { nextActionType: 'observacion', nextActionAt: input.observationAt });
      else if (row.nextActionType === 'observacion' || (row.nextActionType === 'observacion_caja'
        && !await this.prisma.educacionPaymentReport.count({ where: { opportunityId: id, status: 'observed' } }))) {
        Object.assign(data, { nextActionType: null, nextActionAt: null });
      }
    }
    try {
      const updated = await this.prisma.educacionOpportunity.update({
        where: {
          id, stageSlug: row.stageSlug, closedAt: row.closedAt,
          advisorEmail: row.advisorEmail, nextActionOwnerEmail: row.nextActionOwnerEmail,
          paymentReviewPending: row.paymentReviewPending,
        },
        data,
        include: { person: true },
      });
      return this.toListItem(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('El ciclo cambió. Actualiza la ficha e inténtalo de nuevo.');
      }
      throw error;
    }
  }

  /** Alta nativa ONE (manual/widget). Escritor = one. */
  /** Ficha de la persona (contacto o participante): datos que Caja necesita para boletear. */
  async patchPerson(id: string, input: {
    phone?: string;
    name?: string; lastName?: string; email?: string | null; documentId?: string | null;
    birthDate?: string | null; district?: string | null; department?: string | null;
    documentType?: string; gender?: string; address?: string | null;
  }) {
    const person = await this.prisma.educacionPerson.findUnique({ where: { id }, select: { id: true, documentId: true, documentType: true } });
    if (!person) throw new NotFoundException('Persona no encontrada');
    const text = (value?: string | null) => (value === undefined ? undefined : value?.trim() || null);
    const document = documentProblem(input.documentType ?? person.documentType,
      input.documentId === undefined ? person.documentId : text(input.documentId)?.toUpperCase());
    if (document) throw new BadRequestException(document);
    const documentId = text(input.documentId)?.toUpperCase();
    if (documentId && documentId !== person.documentId?.toUpperCase()) {
      const owner = await this.prisma.educacionPerson.findFirst({
        where: { documentId: { equals: documentId, mode: 'insensitive' }, id: { not: id } }, select: { name: true, lastName: true },
      });
      if (owner) throw new ConflictException(
        `El documento ${documentId} ya es de ${[owner.name, owner.lastName].filter(Boolean).join(' ') || 'otra ficha'}. Elige a esa persona como alumno.`,
      );
    }
    let place: ReturnType<typeof personPlace>;
    try {
      place = personPlace(text(input.district), text(input.department));
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    let birthDate: Date | null | undefined;
    if (input.birthDate !== undefined) {
      birthDate = input.birthDate ? new Date(`${input.birthDate.slice(0, 10)}T00:00:00Z`) : null;
      const year = birthDate?.getUTCFullYear();
      if (birthDate && (Number.isNaN(year) || year! < 1900 || birthDate > new Date())) {
        throw new BadRequestException('Fecha de nacimiento inválida');
      }
      const today = limaDayKey();
      const youngest = `${Number(today.slice(0, 4)) - MIN_PARTICIPANT_AGE_YEARS}${today.slice(4)}`;
      if (birthDate && input.birthDate!.slice(0, 10) > youngest) {
        throw new BadRequestException(`El participante debe tener al menos ${MIN_PARTICIPANT_AGE_YEARS} años`);
      }
    }
    const updated = await this.prisma.educacionPerson.update({
      where: { id, ...(input.phone ? { OR: [{ phone: null }, { phone: '' }] } : {}) },
      data: {
        phone: input.phone,
        name: text(input.name) ?? undefined,
        lastName: text(input.lastName) ?? undefined,
        email: text(input.email)?.toLowerCase() ?? (input.email === undefined ? undefined : null),
        documentId: text(input.documentId)?.toUpperCase() ?? (input.documentId === undefined ? undefined : null),
        birthDate,
        district: place.district,
        department: place.department,
        documentType: input.documentType,
        gender: input.gender,
        address: text(input.address),
      },
    });
    return {
      id: updated.id, name: updated.name, last_name: updated.lastName, email: updated.email, phone: updated.phone,
      document_id: updated.documentId, birth_date: updated.birthDate?.toISOString().slice(0, 10) ?? null,
      district: updated.district,
      department: updated.department,
      document_type: updated.documentType, gender: updated.gender, address: updated.address,
    };
  }

  async createNative(input: {
    channel: 'manual' | 'widget' | 'anura';
    category: 'ca' | 'ep' | 'general';
    name?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    interestCourse?: string;
    advisorEmail?: string;
    sourceLabel?: string;
    waCycleId?: number;
    waContactId?: number;
  }) {
    const phone = input.phone?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    if (!phone && !email) {
      throw new BadRequestException('Indica teléfono o email');
    }
    const externalId = `${input.channel}:${phone || email}:${Date.now()}`;
    const { personId } = await this.prisma.$transaction((tx) => resolvePersonBySignals(tx, {
      phone, email, name: input.name, lastName: input.lastName, waContactId: input.waContactId,
    }, { channel: input.channel, externalId }));
    const directory = await this.waQueue?.advisorDirectory().catch(() => []) ?? [];
    const created = await this.prisma.$transaction(async tx => {
      const advisorEmail = await initialAdvisor(tx, personId, input.category, directory, input.advisorEmail);
      return tx.educacionOpportunity.create({
        data: {
          advisorEmail, nextActionOwnerEmail: advisorEmail,
          personId,
          channel: input.channel,
          externalId,
          category: input.category,
          stageSlug: 'por_contactar',
          interestCourse: input.interestCourse?.trim() || null,
          sourceLabel: input.sourceLabel?.trim() || input.channel,
          cameWithInbound: false,
          waCycleId: input.waCycleId ?? null,
          ...(input.waCycleId && advisorEmail ? { waStageSync: { create: {} } } : {}),
          waContactId: input.waContactId ?? null,
          lastInteractionAt: new Date(),
        },
        include: { person: true },
      });
    });
    await this.captacion?.fillOne(created.id).catch(() => undefined);
    return this.toListItem(created);
  }

  private buildWhere(params: {
    categoria?: string;
    channel?: string;
    q?: string;
    view?: string;
  }): Prisma.EducacionOpportunityWhereInput {
    const where: Prisma.EducacionOpportunityWhereInput = {};
    if (params.channel) where.channel = params.channel;
    const cat = String(params.categoria ?? 'all').trim().toLowerCase();
    if (cat && cat !== 'all') {
      where.category = cat === 'general' ? 'general' : cat;
    }
    const view = String(params.view ?? '').trim().toLowerCase();
    if (view === 'solo_contacto') {
      // Prospectia-first: sin conversación Chatwoot. Independiente de mali-whatsapp.
      where.cameWithInbound = false;
      where.closedAt = null;
    } else if (view === 'open') {
      where.closedAt = null;
    } else if (view === 'closed') {
      where.closedAt = { not: null };
    } else if (view === 'unassigned') {
      where.closedAt = null;
      where.OR = [{ advisorEmail: null }, { advisorEmail: '' }];
    }
    const q = String(params.q ?? '').trim();
    if (q) {
      where.person = {
        OR: [
          { phone: { contains: q.replace(/\D/g, '') || q } },
          { email: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { lastName: { contains: q, mode: 'insensitive' } },
        ],
      };
    }
    return where;
  }

  private toListItem(row: {
    id: string;
    channel: string;
    externalId: string;
    sourceLabel: string | null;
    payload?: unknown;
    category: string;
    stageSlug: string;
    advisorEmail: string | null;
    prospectiaStatus: string | null;
    interestCourse: string | null;
    leadScore: number | null;
    cameWithInbound: boolean;
    waCycleId: number | null;
    waContactId: number | null;
    requiresReview: boolean;
    createdAt: Date;
    lastInteractionAt: Date | null;
    closedAt: Date | null;
    person: {
      id: string;
      phone: string | null;
      email: string | null;
      name: string | null;
      lastName: string | null;
    };
  }): OpportunityListItem {
    return {
      id: row.id,
      channel: row.channel,
      external_id: row.externalId,
      source_label: row.sourceLabel,
      from_meta: fromMetaFlag(row.sourceLabel, row.payload),
      prospectia_inbox: inboxLabelOf(row.sourceLabel, row.payload),
      has_prospectia_chat: row.cameWithInbound,
      linked_wa: row.waCycleId != null,
      category: row.category,
      stage_slug: row.stageSlug,
      advisor_email: row.advisorEmail,
      prospectia_status: row.prospectiaStatus,
      interest_course: row.interestCourse,
      lead_score: row.leadScore,
      came_with_inbound: row.cameWithInbound,
      wa_cycle_id: row.waCycleId,
      wa_contact_id: row.waContactId,
      requires_review: row.requiresReview,
      first_seen_at: row.createdAt.toISOString(),
      last_interaction_at: row.lastInteractionAt?.toISOString() ?? null,
      closed_at: row.closedAt?.toISOString() ?? null,
      classification: row.cameWithInbound ? 'con_chat' : 'solo_contacto',
      assigned_user_label: row.advisorEmail,
      person: {
        id: row.person.id,
        phone: row.person.phone,
        email: row.person.email,
        name: row.person.name,
        last_name: row.person.lastName,
      },
      contacts: {
        name: row.person.name,
        last_name: row.person.lastName,
        phone: row.person.phone,
        email: row.person.email,
      },
    };
  }
}
