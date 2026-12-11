import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { isBackgroundProcess } from '../../core/process-role';
import { recordReply, recordTouch, type TouchChannel } from './educacion-touch';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';
import {
  limaDayKey,
  limaHm,
  limaWeekday,
} from './educacion-stages';

const PRESENCE_TTL_MS = 5 * 60_000;
const SHIFT_RESERVE_MS = 15 * 60_000;
/** Días en Por contactar desde que se asignó el asesor antes de pasar al coordinador para reasignar. */
export const REASSIGN_DAYS = 3;
/** Para reasignar: con asesor, 3 días en Por contactar contados desde la asignación (se reinicia al reasignar). */
export const toReassignWhere = (now = new Date()): Prisma.EducacionOpportunityWhereInput => ({
  closedAt: null,
  advisorEmail: { not: null },
  stageSlug: 'por_contactar',
  assignedAt: { lte: new Date(now.getTime() - REASSIGN_DAYS * 24 * 60 * 60_000) },
});
const EIGHTH_WAIT_MS = 24 * 60 * 60_000;
/** Días sin interacción de ningún lado antes de cerrar por Inactividad (otras categorías: 30). */
const INACTIVITY_DAYS: Record<string, number> = { ca: 30, ep: 60 };
const INACTIVITY_DEFAULT_DAYS = 30;
/** Pago reportado espera la validación de Caja: no se cierra por tiempo. */
const NEVER_AUTO_CLOSE = ['pago_reportado'];

function parseHm(hm: string): number {
  const [h, m] = hm.split(':').map((n) => Number(n));
  return (h || 0) * 60 + (m || 0);
}

@Injectable()
export class EducacionShiftService {
  private readonly logger = new Logger(EducacionShiftService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly waQueue?: EducacionWaQueueService,
    private readonly prospectia?: ProspectiaClientService,
  ) {}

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
        stageSlug: { in: ['por_contactar', 'contactado'] },
        commercialAuthority: 'one',
        // Los importados los reparte el coordinador.
        NOT: { externalId: { startsWith: 'manual:import:' } },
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
        note: 'El coordinador elige entre los posibles asesores para esta matrícula',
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
            ? 'Continúa el asesor del ciclo abierto o de la venta exitosa'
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

  /** Toque de nuestro lado (un toque por canal al día) o respuesta del cliente (reinicia los toques). */
  async registerAttempt(input: {
    opportunityId: string;
    channel: TouchChannel;
    platform?: string;
    at?: Date;
    actorEmail?: string;
    externalRef?: string;
    notes?: string;
    resetOnReply?: boolean;
  }) {
    return this.prisma.$transaction(async (tx): Promise<Record<string, unknown>> => input.resetOnReply
      ? recordReply(tx, input.opportunityId, input.at)
      : recordTouch(tx, input));
  }

  @Cron('*/10 * * * *')
  async cronAutomations() {
    if (!isBackgroundProcess()) return;
    try {
      await this.applyAutoCloses();
    } catch (err) {
      this.logger.warn(`cronAutomations: ${err instanceof Error ? err.message : err}`);
    }
  }

  /**
   * Elige asesor para reasignación: turno + conectado + disponible,
   * excluye titular actual. Prioridad: menos ciclos abiertos; desempate rotación.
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
    const loadRows = await this.prisma.educacionOpportunity.groupBy({
      by: ['advisorEmail'],
      where: { closedAt: null, advisorEmail: { in: candidates } },
      _count: { _all: true },
    });
    const loadMap = new Map(
      loadRows.map((r) => [String(r.advisorEmail).toLowerCase(), r._count._all]),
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
      const loadDiff = (loadMap.get(a) ?? 0) - (loadMap.get(b) ?? 0);
      if (loadDiff !== 0) return loadDiff;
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

  /**
   * Cierres automáticos:
   * - 8 toques sin respuesta + 24 h → sin_respuesta
   * - Sin interacción de ningún lado: 30 días CA, 60 días EP, 30 días otras → inactividad
   */
  /**
   * Última actividad del ciclo en mali-whatsapp y Prospectia. null: no hay otra herramienta o no registra
   * actividad; undefined: no se pudo consultar (entonces no se cierra).
   */
  private async lastActivityOutsideOne(
    opp: { waCycleId: number | null; prospectiaConversationId: number | null },
    waRows: Map<number, { last_interaction_at?: string | null }> | null,
  ): Promise<Date | null | undefined> {
    const dates: number[] = [];
    if (opp.waCycleId != null) {
      if (!waRows) return undefined;
      const at = Date.parse(waRows.get(opp.waCycleId)?.last_interaction_at ?? '');
      if (Number.isFinite(at)) dates.push(at);
    }
    if (opp.prospectiaConversationId != null && this.prospectia?.enabled) {
      try {
        const conversation = await this.prospectia.getConversation(opp.prospectiaConversationId);
        const at = Number(conversation?.last_activity_at) * 1000;
        if (Number.isFinite(at) && at > 0) dates.push(at);
      } catch {
        return undefined;
      }
    }
    return dates.length ? new Date(Math.max(...dates)) : null;
  }

  async applyAutoCloses() {
    const now = new Date();
    let closedSinRespuesta = 0;
    let closedInactividad = 0;

    const eighthDue = await this.prisma.educacionOpportunity.findMany({
      where: {
        closedAt: null,
        eighthAttemptAt: { lte: new Date(now.getTime() - EIGHTH_WAIT_MS) },
        paymentReviewPending: false,
        stageSlug: { notIn: NEVER_AUTO_CLOSE },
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

    const known = Object.keys(INACTIVITY_DAYS);
    const groups: Array<[Prisma.EducacionOpportunityWhereInput, number]> = [
      ...Object.entries(INACTIVITY_DAYS).map(([category, days]) => [{ category }, days] as [Prisma.EducacionOpportunityWhereInput, number]),
      [{ category: { notIn: known } }, INACTIVITY_DEFAULT_DAYS],
    ];
    const wa = await this.waQueue?.read();
    const waRows = new Map((wa?.rows ?? []).map(row => [row.id, row]));
    for (const [byCategory, days] of groups) {
      const since = new Date(now.getTime() - days * 24 * 60 * 60_000);
      // Sin interacción de ningún lado: lastInteractionAt guarda la última, nuestra o del cliente.
      const stale = await this.prisma.educacionOpportunity.findMany({
        where: {
          AND: [byCategory, {
            OR: [{ lastInteractionAt: { lte: since } }, { lastInteractionAt: null, createdAt: { lte: since } }],
          }],
          closedAt: null,
          paymentReviewPending: false,
          commercialAuthority: 'one',
          // Con 8 toques manda el cierre por Sin respuesta.
          eighthAttemptAt: null,
          stageSlug: { notIn: NEVER_AUTO_CLOSE },
        },
        orderBy: { lastInteractionAt: { sort: 'asc', nulls: 'first' } },
        take: 100,
      });
      for (const opp of stale) {
        // ONE es la unión: antes de cerrar se mira la última actividad en mali-whatsapp y Prospectia.
        const outside = await this.lastActivityOutsideOne(opp, wa?.status === 'ok' ? waRows : null);
        if (outside === undefined) continue;
        if (outside && outside > since) {
          await this.prisma.educacionOpportunity.updateMany({
            where: { id: opp.id, OR: [{ lastInteractionAt: null }, { lastInteractionAt: { lt: outside } }] },
            data: { lastInteractionAt: outside },
          });
          continue;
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
