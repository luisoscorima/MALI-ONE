import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  limaDayKey,
  limaHm,
  limaWeekday,
} from './educacion-stages';

const PRESENCE_TTL_MS = 5 * 60_000;
const SHIFT_RESERVE_MS = 15 * 60_000;
const REASSIGN_ATTENTION_DAYS = 3;
const MAX_ATTEMPTS = 8;
const EIGHTH_WAIT_MS = 24 * 60 * 60_000;
const INACTIVITY_DAYS: Record<string, number> = { ca: 30, ep: 60 };

function parseHm(hm: string): number {
  const [h, m] = hm.split(':').map((n) => Number(n));
  return (h || 0) * 60 + (m || 0);
}

@Injectable()
export class EducacionShiftService {
  private readonly logger = new Logger(EducacionShiftService.name);

  constructor(private readonly prisma: PrismaService) {}

  async upsertShift(input: {
    advisorEmail: string;
    weekday: number;
    startTime: string;
    endTime: string;
    active?: boolean;
  }) {
    const email = input.advisorEmail.trim().toLowerCase();
    if (input.weekday < 0 || input.weekday > 6) {
      throw new BadRequestException('weekday 0..6');
    }
    const existing = await this.prisma.educacionAdvisorShift.findFirst({
      where: {
        advisorEmail: email,
        weekday: input.weekday,
        startTime: input.startTime,
        endTime: input.endTime,
      },
    });
    if (existing) {
      return this.prisma.educacionAdvisorShift.update({
        where: { id: existing.id },
        data: { active: input.active ?? true },
      });
    }
    return this.prisma.educacionAdvisorShift.create({
      data: {
        id: randomUUID(),
        advisorEmail: email,
        weekday: input.weekday,
        startTime: input.startTime,
        endTime: input.endTime,
        active: input.active ?? true,
      },
    });
  }

  async listShifts() {
    return this.prisma.educacionAdvisorShift.findMany({
      where: { active: true },
      orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    });
  }

  /** Heartbeat de presencia (asesor conectado). */
  async heartbeat(advisorEmail: string) {
    const email = advisorEmail.trim().toLowerCase();
    const dayKey = limaDayKey();
    const now = new Date();
    return this.prisma.educacionAdvisorPresence.upsert({
      where: { advisorEmail_dayKey: { advisorEmail: email, dayKey } },
      create: {
        id: randomUUID(),
        advisorEmail: email,
        dayKey,
        connectedAt: now,
        lastSeenAt: now,
        shiftShareStatus: 'reserved',
      },
      update: { lastSeenAt: now },
    });
  }

  advisorsOnShiftNow(at = new Date()) {
    const weekday = limaWeekday(at);
    const hm = limaHm(at);
    const minutes = parseHm(hm);
    return this.prisma.educacionAdvisorShift.findMany({
      where: {
        active: true,
        weekday,
      },
    }).then((rows) => rows.filter((row) => {
      const start = parseHm(row.startTime);
      const end = parseHm(row.endTime);
      if (end >= start) return minutes >= start && minutes < end;
      // Cruza medianoche
      return minutes >= start || minutes < end;
    }));
  }

  async connectedOnShift(at = new Date()) {
    const onShift = await this.advisorsOnShiftNow(at);
    if (!onShift.length) return [];
    const dayKey = limaDayKey(at);
    const emails = onShift.map((s) => s.advisorEmail.toLowerCase());
    const since = new Date(at.getTime() - PRESENCE_TTL_MS);
    const presence = await this.prisma.educacionAdvisorPresence.findMany({
      where: {
        dayKey,
        advisorEmail: { in: emails },
        lastSeenAt: { gte: since },
      },
    });
    return presence.map((p) => p.advisorEmail.toLowerCase());
  }

  /**
   * Al abrir turno: reparte cola equitativa.
   * Primero conectado recibe su parte (más antiguos).
   * Reserva 15 min para ausentes; luego redistribuye.
   */
  async distributeShiftQueue(actorEmail = 'system@mali') {
    const now = new Date();
    const onShift = await this.advisorsOnShiftNow(now);
    if (!onShift.length) {
      return { distributed: 0, note: 'No hay turnos activos ahora' };
    }
    const scheduled = [...new Set(onShift.map((s) => s.advisorEmail.toLowerCase()))];
    const connected = await this.connectedOnShift(now);
    if (!connected.length) {
      return { distributed: 0, note: 'Turno abierto sin asesores conectados; cola visible' };
    }

    // Detectar inicio de turno ≈ startTime del shift actual
    const hm = limaHm(now);
    const currentStarts = onShift
      .filter((s) => connected.includes(s.advisorEmail.toLowerCase()) || scheduled.includes(s.advisorEmail.toLowerCase()))
      .map((s) => parseHm(s.startTime));
    const shiftStartMinutes = Math.min(...currentStarts);
    const [y, m, d] = limaDayKey(now).split('-').map(Number);
    // Aprox: construir Date en UTC-5 para el start
    const shiftStart = new Date(Date.UTC(y, m - 1, d, Math.floor(shiftStartMinutes / 60) + 5, shiftStartMinutes % 60));
    const reserveExpired = now.getTime() - shiftStart.getTime() >= SHIFT_RESERVE_MS;

    const recipients = reserveExpired
      ? connected
      : scheduled.filter((email) => connected.includes(email));
    // Si aún en ventana de reserva, solo asigna parte de conectados; resto queda en cola.
    const queue = await this.prisma.educacionOpportunity.findMany({
      where: {
        closedAt: null,
        OR: [{ advisorEmail: null }, { advisorEmail: '' }],
        stageSlug: { in: ['por_contactar', 'esperando_respuesta'] },
        commercialAuthority: 'one',
      },
      orderBy: [{ createdAt: 'asc' }],
      take: 500,
    });
    if (!queue.length || !recipients.length) {
      return { distributed: 0, queued: queue.length, connected: connected.length };
    }

    const share = Math.ceil(queue.length / Math.max(scheduled.length, 1));
    let cursor = 0;
    let distributed = 0;

    // Primero el más temprano conectado recibe su cupo de los más antiguos.
    const orderedRecipients = [...recipients].sort((a, b) => a.localeCompare(b));
    for (const email of orderedRecipients) {
      const slice = queue.slice(cursor, cursor + share);
      cursor += share;
      for (const opp of slice) {
        await this.prisma.$transaction(async (tx) => {
          const updated = await tx.educacionOpportunity.updateMany({
            where: {
              id: opp.id,
              OR: [{ advisorEmail: null }, { advisorEmail: '' }],
              closedAt: null,
            },
            data: {
              advisorEmail: email,
              nextActionOwnerEmail: email,
              nextActionType: opp.nextActionType ?? 'primer_contacto',
              nextActionAt: opp.nextActionAt ?? now,
              deadlineStartedAt: opp.deadlineStartedAt ?? now,
            },
          });
          if (!updated.count) return;
          await tx.educacionOwnershipChange.create({
            data: {
              id: randomUUID(),
              opportunityId: opp.id,
              fromEmail: null,
              toEmail: email,
              actorEmail,
              source: reserveExpired ? 'shift_open' : 'rotate',
              reason: reserveExpired
                ? 'Redistribución post-15min'
                : 'Reparto al abrir turno',
            },
          });
          distributed += 1;
        });
      }
    }

    return {
      distributed,
      queued_remaining: Math.max(0, queue.length - cursor),
      recipients: orderedRecipients,
      reserve_expired: reserveExpired,
    };
  }

  /** Rotación de un lead nuevo durante el turno. */
  async rotateNewLead(
    opportunityId: string,
    actorEmail = 'system@mali',
    opts?: { independentCycle?: boolean },
  ) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
    });
    if (!opp || opp.advisorEmail || opp.closedAt || opp.commercialAuthority === 'wa') {
      return { assigned: false, reason: 'ya_asignado_o_cerrado' };
    }

    // Continuidad: ciclo abierto previo (consulta ligada) o último venta_exitosa.
    // Matrícula independiente con varios titulares posibles → coordinador elige.
    const continuity = await this.findContinuityAdvisor(opp.personId, {
      independentCycle: opts?.independentCycle === true,
    });
    if (continuity === 'needs_coordinator') {
      return {
        assigned: false,
        reason: 'varios_titulares_coordinador',
        note: 'Matrícula independiente con varios titulares posibles; el coordinador elige',
      };
    }

    const pick = continuity
      ?? await this.pickReassignmentCandidate(null);
    if (!pick) {
      return { assigned: false, reason: 'sin_conectados' };
    }

    const withinShift = await this.isWithinActiveShift();
    const deadlineStartedAt = withinShift
      ? new Date()
      : (await this.nextShiftOpenAt()) ?? new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          advisorEmail: pick,
          nextActionOwnerEmail: pick,
          nextActionType: 'primer_contacto',
          nextActionAt: new Date(),
          deadlineStartedAt,
        },
      });
      await tx.educacionOwnershipChange.create({
        data: {
          id: randomUUID(),
          opportunityId: opp.id,
          fromEmail: null,
          toEmail: pick,
          actorEmail,
          source: continuity ? 'continuity' : 'rotate',
          reason: continuity
            ? 'Continuidad titular ciclo abierto / venta exitosa'
            : 'Rotación durante turno',
        },
      });
    });
    return { assigned: true, advisor_email: pick, continuity: Boolean(continuity) };
  }

  /**
   * Continuidad de titular.
   * - Ciclo abierto ligado → conserva ese asesor.
   * - Independiente con varios titulares históricos posibles → 'needs_coordinator'.
   * - Último cierre venta_exitosa → ese titular.
   */
  private async findContinuityAdvisor(
    personId: string,
    opts?: { independentCycle?: boolean },
  ): Promise<string | null | 'needs_coordinator'> {
    const open = await this.prisma.educacionOpportunity.findFirst({
      where: {
        personId,
        closedAt: null,
        advisorEmail: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
    });
    if (open?.advisorEmail && !opts?.independentCycle) {
      return open.advisorEmail.toLowerCase();
    }
    if (open?.advisorEmail && opts?.independentCycle) {
      // Nueva matrícula independiente: mismo asesor del ciclo abierto (regla acuerdos).
      return open.advisorEmail.toLowerCase();
    }

    if (opts?.independentCycle) {
      const recentOwners = await this.prisma.educacionOpportunity.findMany({
        where: {
          personId,
          advisorEmail: { not: null },
        },
        select: { advisorEmail: true },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      });
      const distinct = [...new Set(
        recentOwners
          .map((r) => r.advisorEmail?.toLowerCase())
          .filter((e): e is string => Boolean(e)),
      )];
      if (distinct.length > 1) return 'needs_coordinator';
      if (distinct.length === 1) return distinct[0];
    }

    const lastWon = await this.prisma.educacionOpportunity.findFirst({
      where: {
        personId,
        closeReason: 'venta_exitosa',
        advisorEmail: { not: null },
      },
      orderBy: { closedAt: 'desc' },
    });
    return lastWon?.advisorEmail?.toLowerCase() ?? null;
  }

  /** Registra intento de mensajería/llamada con tope diario por ciclo. */
  async registerAttempt(input: {
    opportunityId: string;
    kind: 'call' | 'messaging';
    platform: string;
    actorEmail?: string;
    countsTowardLimit?: boolean;
    externalRef?: string;
    notes?: string;
    /** Reinicia contadores (respuesta atribuida). */
    resetOnReply?: boolean;
  }) {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: input.opportunityId },
    });
    if (!opp || opp.closedAt) {
      return { recorded: false, reason: 'cerrado_o_inexistente' };
    }
    if (opp.commercialAuthority === 'wa') return { recorded: false, reason: 'autoridad_wa' };
    if (input.resetOnReply) {
      await this.prisma.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          totalCallAttempts: 0,
          totalMessageAttempts: 0,
          callAttemptsOnDay: 0,
          messageAttemptsOnDay: 0,
          eighthAttemptAt: null,
          inactivitySide: 'team',
          lastInteractionAt: new Date(),
        },
      });
      return { recorded: true, reset: true };
    }

    const dayKey = limaDayKey();
    const counts = input.countsTowardLimit !== false;
    if (counts) {
      if (input.kind === 'call' && opp.callAttemptDay === dayKey && opp.callAttemptsOnDay >= 1) {
        return { recorded: false, reason: 'limite_diario_llamada' };
      }
      if (input.kind === 'messaging' && opp.messageAttemptDay === dayKey && opp.messageAttemptsOnDay >= 1) {
        return { recorded: false, reason: 'limite_diario_mensajeria' };
      }
    }

    await this.prisma.educacionAttemptLog.create({
      data: {
        id: randomUUID(),
        opportunityId: opp.id,
        kind: input.kind,
        platform: input.platform,
        dayKey,
        countsTowardLimit: counts,
        actorEmail: input.actorEmail ?? null,
        externalRef: input.externalRef ?? null,
        notes: input.notes ?? null,
      },
    });

    if (!counts) return { recorded: true, counts_toward_limit: false };

    const totalCall = input.kind === 'call' ? opp.totalCallAttempts + 1 : opp.totalCallAttempts;
    const totalMsg = input.kind === 'messaging' ? opp.totalMessageAttempts + 1 : opp.totalMessageAttempts;
    const total = totalCall + totalMsg;
    await this.prisma.educacionOpportunity.update({
      where: { id: opp.id },
      data: {
        ...(input.kind === 'call'
          ? {
              callAttemptDay: dayKey,
              callAttemptsOnDay: opp.callAttemptDay === dayKey ? opp.callAttemptsOnDay + 1 : 1,
              totalCallAttempts: totalCall,
            }
          : {
              messageAttemptDay: dayKey,
              messageAttemptsOnDay: opp.messageAttemptDay === dayKey
                ? opp.messageAttemptsOnDay + 1
                : 1,
              totalMessageAttempts: totalMsg,
            }),
        eighthAttemptAt: total >= MAX_ATTEMPTS && !opp.eighthAttemptAt
          ? new Date()
          : opp.eighthAttemptAt,
        inactivitySide: 'lead',
        lastInteractionAt: new Date(),
      },
    });
    return { recorded: true, total_attempts: total };
  }

  @Cron('*/10 * * * *')
  async cronAutomations() {
    try {
      await this.distributeShiftQueue();
      await this.applyReassignments();
      await this.applyAutoCloses();
    } catch (err) {
      this.logger.warn(`cronAutomations: ${err instanceof Error ? err.message : err}`);
    }
  }

  /**
   * Elige asesor para reasignación: turno + conectado + disponible,
   * excluye titular actual. Prioridad: menos tareas vencidas; desempate rotación.
   * Sin elegibles → null (queda visible al coordinador).
   */
  async pickReassignmentCandidate(
    excludeEmail: string | null | undefined,
    at = new Date(),
  ): Promise<string | null> {
    const connected = await this.connectedOnShift(at);
    const candidates = connected.filter(
      (email) => email !== excludeEmail?.trim().toLowerCase(),
    );
    if (!candidates.length) return null;

    const now = at;
    const overdueRows = await this.prisma.educacionOpportunity.groupBy({
      by: ['advisorEmail'],
      where: {
        closedAt: null,
        advisorEmail: { in: candidates },
        nextActionAt: { lte: now },
      },
      _count: { _all: true },
    });
    const overdueMap = new Map(
      overdueRows.map((r) => [String(r.advisorEmail).toLowerCase(), r._count._all]),
    );

    const recent = await this.prisma.educacionOwnershipChange.findMany({
      where: {
        source: { in: ['reassign_sla', 'rotate', 'shift_open'] },
        createdAt: { gte: new Date(now.getTime() - 12 * 60 * 60_000) },
        toEmail: { in: candidates },
      },
      orderBy: { createdAt: 'desc' },
      take: 80,
    });
    const rotationMap = new Map<string, number>();
    for (const email of candidates) rotationMap.set(email, 0);
    for (const row of recent) {
      const to = row.toEmail?.toLowerCase();
      if (to && rotationMap.has(to)) {
        rotationMap.set(to, (rotationMap.get(to) ?? 0) + 1);
      }
    }

    const ranked = [...candidates].sort((a, b) => {
      const overdueDiff = (overdueMap.get(a) ?? 0) - (overdueMap.get(b) ?? 0);
      if (overdueDiff !== 0) return overdueDiff;
      const rotDiff = (rotationMap.get(a) ?? 0) - (rotationMap.get(b) ?? 0);
      if (rotDiff !== 0) return rotDiff;
      return a.localeCompare(b);
    });
    return ranked[0] ?? null;
  }

  /** Próxima apertura de turno activo (Lima) a partir de `at`. */
  async nextShiftOpenAt(at = new Date()): Promise<Date | null> {
    const shifts = await this.prisma.educacionAdvisorShift.findMany({
      where: { active: true },
    });
    if (!shifts.length) return null;

    const weekday = limaWeekday(at);
    const minutesNow = parseHm(limaHm(at));
    const [y, m, d] = limaDayKey(at).split('-').map(Number);

    let best: Date | null = null;
    for (let dayOffset = 0; dayOffset < 8; dayOffset += 1) {
      const wd = (weekday + dayOffset) % 7;
      const dayShifts = shifts.filter((s) => s.weekday === wd);
      for (const shift of dayShifts) {
        const startMin = parseHm(shift.startTime);
        if (dayOffset === 0 && startMin <= minutesNow) continue;
        const target = new Date(Date.UTC(
          y,
          m - 1,
          d + dayOffset,
          Math.floor(startMin / 60) + 5,
          startMin % 60,
        ));
        if (!best || target < best) best = target;
      }
      if (best && dayOffset === 0) break;
    }
    return best;
  }

  /** ¿Hay turno activo en este momento? */
  async isWithinActiveShift(at = new Date()): Promise<boolean> {
    const onShift = await this.advisorsOnShiftNow(at);
    return onShift.length > 0;
  }

  /** 3 días de atención con tarea vencida → reasignar. */
  async applyReassignments(actorEmail = 'system@mali') {
    const now = new Date();
    const cutoff = new Date(now.getTime() - REASSIGN_ATTENTION_DAYS * 24 * 60 * 60_000);
    const overdue = await this.prisma.educacionOpportunity.findMany({
      where: {
        closedAt: null,
        nextActionAt: { lte: cutoff },
        deadlineStartedAt: { lte: cutoff },
        advisorEmail: { not: null },
        commercialAuthority: 'one',
      },
      take: 100,
    });
    let reassigned = 0;
    let awaitingCoordinator = 0;
    for (const opp of overdue) {
      const next = await this.pickReassignmentCandidate(opp.advisorEmail, now);
      if (!next) {
        // Sin elegibles: ciclo visible al coordinador; no forzar titular inválido.
        awaitingCoordinator += 1;
        continue;
      }
      await this.prisma.$transaction(async (tx) => {
        await tx.educacionOpportunity.update({
          where: { id: opp.id },
          data: {
            advisorEmail: next,
            nextActionOwnerEmail: next,
            deadlineStartedAt: now,
          },
        });
        await tx.educacionOwnershipChange.create({
          data: {
            id: randomUUID(),
            opportunityId: opp.id,
            fromEmail: opp.advisorEmail,
            toEmail: next,
            actorEmail,
            source: 'reassign_sla',
            reason: '3 días de atención con tarea vencida',
          },
        });
      });
      reassigned += 1;
    }
    return { reassigned, awaiting_coordinator: awaitingCoordinator };
  }

  /**
   * Cierres automáticos:
   * - Tras 8.º intento + 24h sin respuesta → sin_respuesta
   * - Inactividad 30d CA / 60d EP si acción del lado del lead
   * Prioridad: respeta 24h del 8.º intento aunque inactividad esté cerca.
   */
  async applyAutoCloses() {
    const now = new Date();
    let closedSinRespuesta = 0;
    let closedInactividad = 0;

    const eighthDue = await this.prisma.educacionOpportunity.findMany({
      where: {
        closedAt: null,
        eighthAttemptAt: { lte: new Date(now.getTime() - EIGHTH_WAIT_MS) },
        paymentReviewPending: false,
        commercialAuthority: 'one',
      },
      take: 100,
    });
    for (const opp of eighthDue) {
      // Respuestas ambiguas pendientes: no cerrar.
      const pendingAmbiguous = await this.prisma.educacionChannelEvent.findFirst({
        where: {
          processedAt: null,
          eventType: { in: ['wa.message.ambiguous', 'message.ambiguous'] },
          payload: { path: ['opportunityCandidates'], array_contains: [opp.id] },
        },
      });
      if (pendingAmbiguous) continue;
      if (opp.nextActionType === 'contacto_acordado' && opp.nextActionAt && opp.nextActionAt > now) {
        continue;
      }
      await this.prisma.educacionOpportunity.update({
        where: { id: opp.id },
        data: {
          stageSlug: 'sin_respuesta',
          closeReason: 'sin_respuesta',
          closedAt: now,
          nextActionType: null,
          nextActionAt: null,
        },
      });
      closedSinRespuesta += 1;
    }

    for (const [category, days] of Object.entries(INACTIVITY_DAYS)) {
      const since = new Date(now.getTime() - days * 24 * 60 * 60_000);
      const stale = await this.prisma.educacionOpportunity.findMany({
        where: {
          closedAt: null,
          category,
          inactivitySide: 'lead',
          paymentReviewPending: false,
          commercialAuthority: 'one',
          lastInteractionAt: { lte: since },
          OR: [{ eighthAttemptAt: null }, { eighthAttemptAt: { gt: new Date(now.getTime() - EIGHTH_WAIT_MS) } }],
        },
        take: 100,
      });
      for (const opp of stale) {
        // Si ya está en ventana de 8.º intento, no cerrar por inactividad aún.
        if (opp.eighthAttemptAt) {
          const waitEnd = opp.eighthAttemptAt.getTime() + EIGHTH_WAIT_MS;
          if (now.getTime() < waitEnd) continue;
        }
        if (opp.nextActionType === 'contacto_acordado' && opp.nextActionAt && opp.nextActionAt > now) {
          continue;
        }
        if (opp.totalCallAttempts + opp.totalMessageAttempts >= MAX_ATTEMPTS) {
          continue; // Prioridad del cierre sin_respuesta
        }
        await this.prisma.educacionOpportunity.update({
          where: { id: opp.id },
          data: {
            stageSlug: 'inactividad',
            closeReason: 'inactividad',
            closedAt: now,
            nextActionType: null,
            nextActionAt: null,
          },
        });
        closedInactividad += 1;
      }
    }

    return { closedSinRespuesta, closedInactividad };
  }
}
