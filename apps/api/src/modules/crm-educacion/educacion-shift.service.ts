import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { isBackgroundProcess } from '../../core/process-role';
import { WhatsappCrmClientService } from '../crm/whatsapp-crm-client.service';
import { advisorsForCategory, linesOf, pickLeastLoaded, withProspectiaAccount } from './educacion-advisor';
import { recordReply, recordTouch, type TouchChannel } from './educacion-touch';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';
import {
  INACTIVITY_DAYS,
  INACTIVITY_DEFAULT_DAYS,
  limaDayKey,
  limaHm,
  limaWeekday,
} from './educacion-stages';

/** Horizonte de programación en la UI del coordinador (días Lima desde hoy). */
export const AVAILABILITY_HORIZON_DAYS = 14;

const PRESENCE_TTL_MS = 5 * 60_000;
/** Días en Por contactar desde que se asignó el asesor antes de pasar al coordinador para reasignar. */
export const REASSIGN_DAYS = 3;
/** Personas de mali-whatsapp para «Para reasignar»: correos con rol y equipos que cada uno dejó. */
export type ReassignPeople = { active: string[]; exits: Array<{ email: string; categories: string[] }> };

export async function reassignPeople(db: Pick<PrismaService, 'educacionMember'>): Promise<ReassignPeople> {
  const members = (await db.educacionMember.findMany({ select: { email: true, role: true, exitCategories: true } }))
    .filter(member => member.role);
  return {
    active: members.map(member => member.email),
    exits: members.filter(member => member.exitCategories.length)
      .map(member => ({ email: member.email, categories: member.exitCategories })),
  };
}

/**
 * Para reasignar (abiertos, con asesor): 3 días en Por contactar desde la asignación (se reinicia al reasignar). Quien
 * cambió de equipo: en lo que dejó, lo por contactar de inmediato y lo que lleva 3 días esperando respuesta del cliente.
 * Quien dejó de trabajar (sin rol en mali-whatsapp): todo. El pago reportado se queda con su asesor hasta que Caja lo revise.
 */
export const toReassignWhere = (now = new Date(), people?: ReassignPeople): Prisma.EducacionOpportunityWhereInput => {
  const ago = new Date(now.getTime() - REASSIGN_DAYS * 24 * 60 * 60_000);
  const keepsPayment: Prisma.EducacionOpportunityWhereInput = { stageSlug: { not: 'pago_reportado' }, paymentReviewPending: false };
  const cases: Prisma.EducacionOpportunityWhereInput[] = [{ stageSlug: 'por_contactar', assignedAt: { lte: ago } }];
  for (const exit of people?.exits ?? []) {
    cases.push({
      advisorEmail: { equals: exit.email, mode: 'insensitive' }, category: { in: exit.categories }, ...keepsPayment,
      OR: [{ stageSlug: 'por_contactar' }, { inactivitySide: 'lead', lastInteractionAt: { lte: ago } }],
    });
  }
  // Sin copia de las personas no se sabe quién se fue: nadie cuenta como dado de baja.
  if (people?.active.length) {
    cases.push({ advisorEmail: { notIn: [...people.active, ''], mode: 'insensitive' }, ...keepsPayment });
  }
  return { closedAt: null, advisorEmail: { not: null }, OR: cases };
};
const EIGHTH_WAIT_MS = 24 * 60 * 60_000;
/** Pago reportado espera la validación de Caja: no se cierra por tiempo. */
const NEVER_AUTO_CLOSE = ['pago_reportado'];
/** Un pago observado espera la corrección del asesor, esté en la etapa que esté. */
const withoutObservedPayment: Prisma.EducacionOpportunityWhereInput = {
  sales: { none: { paymentReports: { some: { status: 'observed' } } } },
};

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
    @Optional() private readonly wa?: WhatsappCrmClientService,
  ) {}

  /** Días Lima desde `from` (incluido), longitud `days`. */
  dayKeysFrom(from = new Date(), days = AVAILABILITY_HORIZON_DAYS): string[] {
    const start = limaDayKey(from);
    const [y, m, d] = start.split('-').map(Number);
    return Array.from({ length: Math.max(1, days) }, (_, i) => {
      const at = new Date(Date.UTC(y, m - 1, d + i, 17, 0, 0));
      return limaDayKey(at);
    });
  }

  /**
   * Quién no trabaja cada día. Manda lo marcado en el calendario; sin marca, descansa quien tiene horario
   * semanal y ningún turno ese día. Sin horario ni marca = disponible.
   */
  private async daysOff(dayKeys: string[]): Promise<Map<string, Set<string>>> {
    const [marks, shifts] = await Promise.all([
      this.prisma.educacionAdvisorAvailability.findMany({
        where: { dayKey: { in: dayKeys } }, select: { advisorEmail: true, dayKey: true, available: true },
      }),
      this.prisma.educacionAdvisorShift.findMany({ where: { active: true }, select: { advisorEmail: true, weekday: true } }),
    ]);
    const weekdays = new Map<string, Set<number>>();
    for (const shift of shifts) {
      const email = shift.advisorEmail.toLowerCase();
      weekdays.set(email, (weekdays.get(email) ?? new Set<number>()).add(shift.weekday));
    }
    return new Map(dayKeys.map((dayKey) => {
      const weekday = new Date(`${dayKey}T12:00:00Z`).getUTCDay();
      const off = new Set([...weekdays].filter(([, days]) => !days.has(weekday)).map(([email]) => email));
      for (const mark of marks.filter((m) => m.dayKey === dayKey)) {
        if (mark.available) off.delete(mark.advisorEmail.toLowerCase());
        else off.add(mark.advisorEmail.toLowerCase());
      }
      return [dayKey, off] as const;
    }));
  }

  async unavailableEmails(dayKey = limaDayKey()): Promise<Set<string>> {
    return (await this.daysOff([dayKey])).get(dayKey)!;
  }

  async isAvailable(advisorEmail: string, dayKey = limaDayKey()): Promise<boolean> {
    const email = advisorEmail.trim().toLowerCase();
    if (!email) return false;
    return !(await this.unavailableEmails(dayKey)).has(email);
  }

  /** Filtra candidatos quitando ausencias del día. */
  async filterAvailable(emails: string[], dayKey = limaDayKey()): Promise<string[]> {
    if (!emails.length) return [];
    const off = await this.unavailableEmails(dayKey);
    if (!off.size) return emails;
    return emails.filter((e) => !off.has(e.toLowerCase()));
  }

  async listAvailability(input?: { from?: Date; days?: number; emails?: string[] }) {
    const dayKeys = this.dayKeysFrom(input?.from, input?.days ?? AVAILABILITY_HORIZON_DAYS);
    const emails = [...new Set((input?.emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))].sort();
    const off = await this.daysOff(dayKeys);
    return {
      day_keys: dayKeys,
      advisors: emails.map((email) => ({
        email,
        days: Object.fromEntries(dayKeys.map((day) => [day, !off.get(day)!.has(email)])),
      })),
    };
  }

  async setAvailability(input: {
    entries: Array<{ advisorEmail: string; dayKey: string; available: boolean }>;
    actorEmail: string;
  }) {
    const dayRe = /^\d{4}-\d{2}-\d{2}$/;
    const allowed = new Set(this.dayKeysFrom(new Date(), AVAILABILITY_HORIZON_DAYS));
    const entries = input.entries.map((e) => ({
      email: e.advisorEmail.trim().toLowerCase(),
      dayKey: e.dayKey.trim(),
      available: e.available !== false,
    }));
    for (const e of entries) {
      if (!e.email.includes('@')) throw new BadRequestException('Correo de asesor inválido');
      if (!dayRe.test(e.dayKey) || !allowed.has(e.dayKey)) {
        throw new BadRequestException(`Día fuera de horizonte (${AVAILABILITY_HORIZON_DAYS} días): ${e.dayKey}`);
      }
    }
    for (const e of entries) {
      await this.prisma.educacionAdvisorAvailability.upsert({
        where: { advisorEmail_dayKey: { advisorEmail: e.email, dayKey: e.dayKey } },
        create: { id: randomUUID(), advisorEmail: e.email, dayKey: e.dayKey, available: e.available },
        update: { available: e.available },
      });
    }
    if (entries.some(e => e.dayKey === limaDayKey() && e.available)) await this.restoreAvailableOwners();
    return { updated: entries.length, actor: input.actorEmail.trim().toLowerCase() };
  }

  /**
   * Si el titular no está disponible hoy, cubre con otro disponible (nextActionOwnerEmail) sin cambiar advisorEmail.
   * Si el titular vuelve a estar disponible, restaura la atención al titular.
   */
  async ensureAbsenceCover(opportunityId: string): Promise<{
    opportunity_id: string;
    advisor_email: string | null;
    covered_by: string | null;
    action: 'covered' | 'restored' | 'kept' | 'skipped';
  }> {
    const opp = await this.prisma.educacionOpportunity.findUnique({
      where: { id: opportunityId },
      select: {
        id: true, advisorEmail: true, nextActionOwnerEmail: true, nextActionType: true,
        category: true, waCycleId: true, waProgram: true, prospectiaConversationId: true, closedAt: true,
      },
    });
    if (!opp || opp.closedAt) {
      return { opportunity_id: opportunityId, advisor_email: null, covered_by: null, action: 'skipped' };
    }
    const titular = opp.advisorEmail?.trim().toLowerCase() || null;
    if (!titular) {
      return { opportunity_id: opp.id, advisor_email: null, covered_by: null, action: 'skipped' };
    }
    const dayKey = limaDayKey();
    const titularOk = await this.isAvailable(titular, dayKey);
    const currentCover = opp.nextActionOwnerEmail?.trim().toLowerCase() || null;

    if (titularOk) {
      if (!currentCover || currentCover === titular) {
        return { opportunity_id: opp.id, advisor_email: titular, covered_by: null, action: 'kept' };
      }
      await this.restoreOwner(opp);
      return { opportunity_id: opp.id, advisor_email: titular, covered_by: null, action: 'restored' };
    }

    if (currentCover && currentCover !== titular && await this.isAvailable(currentCover, dayKey)) {
      return { opportunity_id: opp.id, advisor_email: titular, covered_by: currentCover, action: 'kept' };
    }

    if (!this.waQueue) {
      return { opportunity_id: opp.id, advisor_email: titular, covered_by: currentCover, action: 'skipped' };
    }
    const directory = await this.waQueue.advisorDirectory();
    const lines = linesOf([opp], await this.waQueue.lineByCycle().catch(() => undefined));
    const eligible = await this.filterAvailable(withProspectiaAccount(advisorsForCategory(directory, opp.category, [opp.waProgram], lines),
      [opp], await this.prospectia?.agentEmails()), dayKey);
    const candidates = eligible.filter((e) => e !== titular);
    if (!candidates.length) {
      return { opportunity_id: opp.id, advisor_email: titular, covered_by: currentCover, action: 'skipped' };
    }
    const open = await this.prisma.educacionOpportunity.groupBy({
      by: ['nextActionOwnerEmail'],
      where: { closedAt: null, nextActionOwnerEmail: { in: candidates } },
      _count: { _all: true },
    });
    const workload = new Map(open.map((row) => [
      row.nextActionOwnerEmail!.toLowerCase(), row._count._all,
    ]));
    const cover = pickLeastLoaded(candidates, workload);
    if (!cover) {
      return { opportunity_id: opp.id, advisor_email: titular, covered_by: currentCover, action: 'skipped' };
    }
    await this.applyCoverOwner(opp.id, titular, cover, 'Cobertura por ausencia del titular');
    if (!opp.nextActionType) {
      await this.prisma.educacionOpportunity.update({
        where: { id: opp.id },
        data: { nextActionType: 'otro', nextActionAt: new Date() },
      });
    }
    await this.syncWaAssignee(opp.waCycleId, cover);
    return { opportunity_id: opp.id, advisor_email: titular, covered_by: cover, action: 'covered' };
  }

  /** El mismo barrido a medianoche de Lima y cada diez minutos recupera reinicios del worker. */
  async restoreAvailableOwners() {
    const off = await this.unavailableEmails();
    const candidates = await this.prisma.educacionOpportunity.findMany({
      where: { closedAt: null, advisorEmail: { not: null }, nextActionOwnerEmail: { not: null },
        ownershipChanges: { some: { source: 'cover_absence' } } },
      select: { id: true, advisorEmail: true, nextActionOwnerEmail: true, waCycleId: true },
    });
    for (const row of candidates) {
      const owner = row.advisorEmail?.trim().toLowerCase();
      if (owner && owner !== row.nextActionOwnerEmail?.trim().toLowerCase() && !off.has(owner)) {
        await this.restoreOwner(row);
      }
    }
  }

  private async restoreOwner(row: {
    id: string; advisorEmail: string | null; nextActionOwnerEmail: string | null; waCycleId: number | null;
  }) {
    const owner = row.advisorEmail?.trim().toLowerCase();
    if (!owner || !row.nextActionOwnerEmail) return;
    await this.prisma.$transaction(async tx => {
      const changed = await tx.educacionOpportunity.updateMany({
        where: { id: row.id, closedAt: null, advisorEmail: row.advisorEmail, nextActionOwnerEmail: row.nextActionOwnerEmail },
        data: { nextActionOwnerEmail: owner },
      });
      if (!changed.count) return;
      await tx.educacionOwnershipChange.create({ data: {
        id: randomUUID(), opportunityId: row.id, fromEmail: row.nextActionOwnerEmail, toEmail: owner,
        actorEmail: 'MALI ONE', source: 'cover_absence', reason: 'Fin de cobertura: titular disponible',
      } });
      // La cola persistente publica el responsable vigente y reintenta si WA no responde.
      if (row.waCycleId) await tx.educacionWaStageSync.upsert({
        where: { opportunityId: row.id }, create: { opportunityId: row.id },
        update: { revision: { increment: 1 }, attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
    });
  }

  private async applyCoverOwner(opportunityId: string, fromEmail: string | null, toEmail: string, reason: string) {
    await this.prisma.educacionOpportunity.update({
      where: { id: opportunityId },
      data: { nextActionOwnerEmail: toEmail },
    });
    await this.prisma.educacionOwnershipChange.create({
      data: {
        id: randomUUID(),
        opportunityId,
        fromEmail,
        toEmail,
        actorEmail: 'MALI ONE',
        source: 'cover_absence',
        reason,
      },
    });
  }

  private async syncWaAssignee(waCycleId: number | null, advisorEmail: string) {
    if (!waCycleId || !this.wa?.configured) return;
    try {
      await this.wa.setEducationCycleAssignee(waCycleId, advisorEmail);
    } catch (err) {
      this.logger.warn(`Cobertura WA ${waCycleId}: ${err instanceof Error ? err.message : err}`);
    }
  }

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
      await this.restoreAvailableOwners();
    } catch (err) {
      this.logger.warn(`Restitución de cobertura: ${err instanceof Error ? err.message : err}`);
    }
    try {
      await this.applyAutoCloses();
    } catch (err) {
      this.logger.warn(`cronAutomations: ${err instanceof Error ? err.message : err}`);
    }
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
        ...withoutObservedPayment,
      },
      take: 100,
    });
    for (const opp of eighthDue) {
      // Respuestas pendientes de aplicar: no cerrar. mali-whatsapp identifica los candidatos por su id de ciclo.
      const pendingAmbiguous = await this.prisma.educacionChannelEvent.findFirst({
        where: {
          processedAt: null,
          eventType: { in: ['wa.message.ambiguous', 'message.ambiguous'] },
          OR: [opp.id, opp.waCycleId].flatMap(id => id == null ? []
            : [{ payload: { path: ['opportunityCandidates'], array_contains: [id] } }]),
        },
      });
      if (pendingAmbiguous) continue;
      // Condicional: una respuesta, un pago o un cierre entre la lectura y la escritura gana.
      closedSinRespuesta += (await this.prisma.educacionOpportunity.updateMany({
        where: { id: opp.id, closedAt: null, paymentReviewPending: false, eighthAttemptAt: opp.eighthAttemptAt, stageSlug: opp.stageSlug },
        data: {
          stageSlug: 'sin_respuesta',
          closeReason: 'sin_respuesta',
          closedAt: now,
          nextActionType: null,
          nextActionAt: null,
          nextActionOwnerEmail: null,
        },
      })).count;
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
          // Con 8 toques manda el cierre por Sin respuesta.
          eighthAttemptAt: null,
          stageSlug: { notIn: NEVER_AUTO_CLOSE },
          ...withoutObservedPayment,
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
        closedInactividad += (await this.prisma.educacionOpportunity.updateMany({
          where: { id: opp.id, closedAt: null, paymentReviewPending: false, lastInteractionAt: opp.lastInteractionAt, stageSlug: opp.stageSlug },
          data: {
            stageSlug: 'inactividad',
            closeReason: 'inactividad',
            closedAt: now,
            nextActionType: null,
            nextActionAt: null,
            nextActionOwnerEmail: null,
          },
        })).count;
      }
    }

    return { closedSinRespuesta, closedInactividad };
  }
}
