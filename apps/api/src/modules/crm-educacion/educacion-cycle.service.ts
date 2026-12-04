import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  limaDayKey,
  normalizeEducacionStage,
  type EducacionCloseReason,
} from './educacion-stages';

@Injectable()
export class EducacionCycleService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Primera gestión / intento desde la ficha.
   * Sin intercambio → Esperando respuesta.
   * Conversación efectiva → En conversación.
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
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const stage = input.outcome === 'conversation'
      ? 'en_conversacion'
      : 'esperando_respuesta';
    const now = new Date();
    const dayKey = limaDayKey(now);
    const kind = input.channel === 'call' ? 'call' : 'messaging';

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

      await tx.educacionAttemptLog.create({
        data: {
          id: randomUUID(),
          opportunityId: opp.id,
          kind,
          platform: input.channel === 'call' ? 'anura' : 'manual',
          dayKey,
          countsTowardLimit: true,
          actorEmail: input.actorEmail,
          notes: input.notes?.trim() || null,
        },
      });

      const attemptPatch = kind === 'call'
        ? {
            callAttemptDay: dayKey,
            callAttemptsOnDay: opp.callAttemptDay === dayKey ? opp.callAttemptsOnDay + 1 : 1,
            totalCallAttempts: opp.totalCallAttempts + 1,
          }
        : {
            messageAttemptDay: dayKey,
            messageAttemptsOnDay: opp.messageAttemptDay === dayKey
              ? opp.messageAttemptsOnDay + 1
              : 1,
            totalMessageAttempts: opp.totalMessageAttempts + 1,
          };

      const totalAttempts =
        (kind === 'call' ? opp.totalCallAttempts + 1 : opp.totalCallAttempts) +
        (kind === 'messaging' ? opp.totalMessageAttempts + 1 : opp.totalMessageAttempts);

      return tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          stageSlug: stage,
          ...attemptPatch,
          eighthAttemptAt: totalAttempts >= 8 && !opp.eighthAttemptAt ? now : opp.eighthAttemptAt,
          nextActionType: input.outcome === 'conversation' ? null : 'reintento',
          nextActionAt: input.outcome === 'conversation' ? null : now,
          nextActionOwnerEmail: opp.advisorEmail,
          inactivitySide: input.outcome === 'conversation' ? 'lead' : 'lead',
          lastInteractionAt: now,
          deadlineStartedAt: now,
        },
        include: { person: true, beneficiary: true },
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
    if (opp.closedAt) throw new BadRequestException('El ciclo está cerrado');

    const toEmail = input.advisorEmail.trim().toLowerCase();
    const fromEmail = opp.advisorEmail;
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      await tx.educacionOwnershipChange.create({
        data: {
          id: randomUUID(),
          opportunityId: opp.id,
          fromEmail,
          toEmail,
          actorEmail: input.actorEmail,
          source: 'coordinator',
          reason: input.reason?.trim() || 'Asignación manual desde cola',
        },
      });
      return tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          advisorEmail: toEmail,
          nextActionOwnerEmail: toEmail,
          nextActionType: opp.nextActionType ?? 'primer_contacto',
          nextActionAt: opp.nextActionAt ?? now,
          deadlineStartedAt: opp.deadlineStartedAt ?? now,
          lastInteractionAt: now,
        },
        include: { person: true, beneficiary: true },
      });
    });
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
      throw new ForbiddenException('Solo el coordinador puede reasignar el titular');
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
        notes: `[cobertura] titular=${opp.advisorEmail ?? 'sin_titular'}; ${input.notes ?? ''}`.trim(),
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
        reason: 'Cobertura puntual; titular conservado',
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
      return this.prisma.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          stageSlug: normalizeEducacionStage(opp.stageSlug) === 'por_contactar'
            || normalizeEducacionStage(opp.stageSlug) === 'esperando_respuesta'
            ? 'en_conversacion'
            : opp.stageSlug,
          inactivitySide: 'lead',
          lastInteractionAt: new Date(),
          // Reinicia contador del ciclo al confirmar conversación sobre matrícula.
          totalCallAttempts: 0,
          totalMessageAttempts: 0,
          callAttemptsOnDay: 0,
          messageAttemptsOnDay: 0,
          eighthAttemptAt: null,
        },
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

    const stage = normalizeEducacionStage(opp.stageSlug);
    const nextStage = stage === 'por_contactar' || stage === 'esperando_respuesta'
      ? 'en_conversacion'
      : opp.stageSlug;

    await this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        stageSlug: nextStage,
        inactivitySide: 'team',
        lastInteractionAt: new Date(),
        totalCallAttempts: 0,
        totalMessageAttempts: 0,
        eighthAttemptAt: null,
      },
    });

    if (input.eventId) {
      await this.prisma.educacionChannelEvent.updateMany({
        where: { eventId: input.eventId },
        data: { processedAt: new Date(), error: null },
      });
    }

    return { linked: true, opportunity_id: opp.id, stage_slug: nextStage };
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
    if (opp.closedAt) return opp;

    return this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        stageSlug: input.reason,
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

  /** Detalle de ciclo para ficha del asesor. */
  async getCycleDetail(
    opportunityId: string,
    access?: { actorEmail: string; isCoordinator: boolean },
  ) {
    const row = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      include: {
        person: true,
        beneficiary: true,
        sales: { include: { applications: { where: { reversedAt: null } } } },
        attemptLogs: { orderBy: { createdAt: 'desc' }, take: 20 },
        ownershipChanges: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!row) throw new NotFoundException('Oportunidad no encontrada');

    if (access && !access.isCoordinator) {
      const email = access.actorEmail.trim().toLowerCase();
      const isOwner = row.advisorEmail?.toLowerCase() === email;
      const coversTask = row.nextActionOwnerEmail?.toLowerCase() === email;
      const coveredBefore = row.ownershipChanges.some(
        (o) => o.source === 'cover_task' && o.actorEmail?.toLowerCase() === email,
      );
      if (!isOwner && !coversTask && !coveredBefore) {
        throw new ForbiddenException('No tienes acceso a este ciclo');
      }
    }

    const sale = row.sales[0] ?? null;
    const applied = sale?.applications.reduce(
      (sum, a) => sum + Number(a.amountApplied),
      0,
    ) ?? 0;
    return {
      id: row.id,
      stage_slug: normalizeEducacionStage(row.stageSlug),
      category: row.category,
      channel: row.channel,
      source_label: row.sourceLabel,
      interest_course: row.interestCourse,
      interest_sede: row.interestSede,
      interest_options: row.interestOptions,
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
      wa_cycle_id: row.waCycleId,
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
            phone: row.beneficiary.phone,
            email: row.beneficiary.email,
          }
        : null,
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
    view?: 'unassigned' | 'all_open' | 'overdue' | 'my_pending' | 'my_cycles';
    actorEmail?: string;
    isCoordinator?: boolean;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
    const view = params.view ?? 'unassigned';
    const now = new Date();
    const email = (params.actorEmail ?? '').trim().toLowerCase();
    const isCoordinator = params.isCoordinator === true;

    const where = {
      ...(view !== 'my_cycles' ? { closedAt: null } : { advisorEmail: email }),
      ...(view === 'my_pending'
        ? { OR: [{ advisorEmail: email }, { nextActionOwnerEmail: email }] }
        : {}),
      ...(view === 'unassigned'
        ? { OR: [{ advisorEmail: null }, { advisorEmail: '' }] }
        : {}),
      ...(view === 'overdue'
        ? { nextActionAt: { lte: now } }
        : {}),
      ...(params.categoria && params.categoria !== 'all'
        ? { category: params.categoria }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.educacionOpportunity.count({ where }),
      this.prisma.educacionOpportunity.findMany({
        where,
        include: { person: true, beneficiary: true },
        orderBy: view === 'unassigned'
          ? [{ createdAt: 'asc' }]
          : [{ nextActionAt: 'asc' }, { createdAt: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        can_open: isCoordinator || row.advisorEmail === email || row.nextActionOwnerEmail === email,
        stage_slug: normalizeEducacionStage(row.stageSlug),
        category: row.category,
        channel: row.channel,
        source_label: row.sourceLabel,
        interest_course: row.interestCourse,
        interest_sede: row.interestSede,
        advisor_email: row.advisorEmail,
        next_action_type: row.nextActionType,
        next_action_at: row.nextActionAt?.toISOString() ?? null,
        payment_review_pending: row.paymentReviewPending,
        total_attempts: row.totalCallAttempts + row.totalMessageAttempts,
        created_at: row.createdAt.toISOString(),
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
      })),
      total,
      page,
      limit,
      can_assign: isCoordinator,
    };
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
