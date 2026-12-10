import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { isBackgroundProcess } from '../../core/process-role';
import { PrismaService } from '../../core/prisma/prisma.service';
import { WhatsappCrmClientService, type WaEducationQueueCycle } from '../crm/whatsapp-crm-client.service';
import { EDUCACION_CLOSE_REASONS, EDUCACION_OPEN_STAGES, normalizeEducacionStage } from './educacion-stages';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { adoptAdvisor } from './educacion-advisor';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';

/** Etapa que ONE envía a WA: el motivo de cierre si es una etapa de cierre, si no la etapa actual. */
export function waStageFor(cycle: { stageSlug: string; closedAt: Date | null; closeReason: string | null }) {
  const reason = cycle.closedAt && cycle.closeReason ? normalizeEducacionStage(cycle.closeReason) : null;
  return reason && (EDUCACION_CLOSE_REASONS as readonly string[]).includes(reason)
    ? reason : normalizeEducacionStage(cycle.stageSlug);
}

/**
 * Conciliación inicial de ciclos abiertos en ambos sistemas: gana la etapa más avanzada del embudo,
 * salvo Pago reportado, que solo pone ONE. null = sin cambio o no comparable (cierres).
 */
export function reconcileWinner(oneStage: string, waStage: string): 'one' | 'wa' | null {
  const one = normalizeEducacionStage(oneStage);
  const wa = normalizeEducacionStage(waStage);
  const order = EDUCACION_OPEN_STAGES as readonly string[];
  if (one === wa || !order.includes(one) || !order.includes(wa)) return null;
  if (wa === 'pago_reportado') return 'one';
  return order.indexOf(one) > order.indexOf(wa) ? 'one' : 'wa';
}

const last9 = (phone?: string | null) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
};
/** El @username de WhatsApp es el mismo para todas las empresas (el BSUID no: es por cuenta comercial). */
const username = (value?: string | null) => {
  const clean = String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
  return /^[a-z0-9._]{3,128}$/.test(clean) ? clean : null;
};
const emailKey = (value?: string | null) => {
  const clean = String(value ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) ? clean : null;
};
export const WA_LINK_KEYS = {
  telefono: (row: { phone?: string | null }) => last9(row.phone),
  username: (row: { username?: string | null }) => username(row.username),
  correo: (row: { email?: string | null }) => emailKey(row.email),
};

type LinkSide = { id: string | number; category: string };

/**
 * Mismo lead en ONE y en WA sin vincular, según una clave (teléfono, @username o correo).
 * Par claro = un abierto en cada lado y misma categoría; varios en algún lado = ambiguo.
 */
export function planWaLinks<O extends LinkSide, W extends LinkSide>(
  one: O[], wa: W[], key: (row: O | W) => string | null,
) {
  const group = <T extends O | W>(rows: T[]) => rows.reduce((acc, row) => {
    const value = key(row);
    if (value) acc.set(value, [...(acc.get(value) ?? []), row]);
    return acc;
  }, new Map<string, T[]>());
  const waByKey = group(wa);
  const links: Array<{ one: O; wa: W }> = [];
  const ambiguous: Array<{ one: O[]; wa: W[] }> = [];
  let differentCategory = 0;
  for (const [value, oneRows] of group(one)) {
    const waRows = waByKey.get(value);
    if (!waRows) continue;
    if (oneRows.length !== 1 || waRows.length !== 1) ambiguous.push({ one: oneRows, wa: waRows });
    else if (oneRows[0].category !== waRows[0].category) differentCategory += 1;
    else links.push({ one: oneRows[0], wa: waRows[0] });
  }
  return { links, ambiguous, differentCategory };
}

type OneCandidate = {
  id: string; category: string; stageSlug: string; advisorEmail: string | null;
  name: string | null; lastName: string | null; phone: string | null; email: string | null; username: string | null;
};
type WaCandidate = WaEducationQueueCycle & { username: string | null };
export type WaLinkReason = 'correo' | 'telefono_varios' | 'username_varios';

/** Cola ONE → mali-whatsapp (EducacionWaStageSync), con reintentos. */
@Injectable()
export class EducacionWaStageSyncService {
  private readonly logger = new Logger(EducacionWaStageSyncService.name);
  private running = false;
  /** Llegó un aviso mientras se enviaba: se vuelve a revisar al terminar. */
  private again = false;
  private linking = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wa: WhatsappCrmClientService,
    private readonly waQueue: EducacionWaQueueService,
    private readonly prospectia: ProspectiaClientService,
  ) {}

  /** Vincula los leads nuevos que aparecen en ONE y en WA (pares claros) y concilia su etapa. */
  @Cron('0 */10 * * * *')
  async linkNew() {
    if (!isBackgroundProcess() || process.env.WA_STAGE_SYNC_ENABLED !== '1' || !this.wa.configured || this.linking) return;
    this.linking = true;
    try {
      const result = await this.linkWaCycles(true);
      if (result.links) this.logger.log(`Vinculados con mali-whatsapp: ${result.links}`);
    } catch (error) {
      this.logger.warn(`No se pudo vincular con mali-whatsapp: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.linking = false;
    }
  }

  /**
   * Cascada: teléfono → @username vinculan solos los pares claros; el correo solo sugiere.
   * Los pares descartados por un coordinador no se vuelven a proponer.
   */
  private async linkCandidates() {
    const snapshot = await this.waQueue.read();
    if (snapshot.status !== 'ok') throw new Error('No se pudo leer los ciclos de mali-whatsapp');
    const linked = new Set((await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null } }, select: { waCycleId: true },
    })).map(row => row.waCycleId!));
    const dismissed = new Set((await this.prisma.educacionPersonMatchReview.findMany({
      where: { reason: 'wa_link', status: 'dismissed' }, select: { payload: true },
    })).map(row => { const p = row.payload as { opportunityId?: string; waCycleId?: number } | null; return `${p?.opportunityId}:${p?.waCycleId}`; }));
    // Correo y @username de Prospectia vienen de la ficha guardada al importar el contacto.
    let one = await this.prisma.$queryRaw<OneCandidate[]>`
      SELECT o.id, o.category, o."stageSlug", o."advisorEmail", p.name, p."lastName", p.phone,
        COALESCE(NULLIF(p.email, ''), o.payload #>> '{contact,email}') AS email,
        o.payload #>> '{contact,additional_attributes,whatsapp_username}' AS username
      FROM "EducacionOpportunity" o JOIN "EducacionPerson" p ON p.id = o."personId"
      WHERE o."closedAt" IS NULL AND o."waCycleId" IS NULL`;
    let wa: WaCandidate[] = snapshot.rows
      .filter(cycle => !cycle.closed_at && !linked.has(cycle.id))
      .map(cycle => ({ ...cycle, username: cycle.wa_username ?? null }));
    const links: Array<{ one: OneCandidate; wa: WaCandidate; method: 'telefono' | 'username' }> = [];
    const review: Array<{ reason: WaLinkReason; one: OneCandidate; wa: WaCandidate }> = [];
    let differentCategory = 0;
    const drop = (pairs: Array<{ one: OneCandidate; wa: WaCandidate }>) => {
      const oneIds = new Set(pairs.map(pair => pair.one.id));
      const waIds = new Set(pairs.map(pair => pair.wa.id));
      one = one.filter(row => !oneIds.has(row.id));
      wa = wa.filter(row => !waIds.has(row.id));
    };
    const pairsOf = (groups: Array<{ one: OneCandidate[]; wa: WaCandidate[] }>, reason: WaLinkReason) =>
      groups.flatMap(group => group.one.flatMap(o => group.wa.map(w => ({ reason, one: o, wa: w }))));
    for (const method of ['telefono', 'username'] as const) {
      const plan = planWaLinks(one, wa, WA_LINK_KEYS[method] as (row: OneCandidate | WaCandidate) => string | null);
      links.push(...plan.links.map(pair => ({ ...pair, method })));
      review.push(...pairsOf(plan.ambiguous, method === 'telefono' ? 'telefono_varios' : 'username_varios'));
      differentCategory += plan.differentCategory;
      drop(plan.links);
    }
    const byEmail = planWaLinks(one, wa, WA_LINK_KEYS.correo as (row: OneCandidate | WaCandidate) => string | null);
    review.push(...byEmail.links.map(pair => ({ reason: 'correo' as const, ...pair })));
    return {
      links: links.filter(pair => !dismissed.has(`${pair.one.id}:${pair.wa.id}`)),
      // Un mismo par puede salir por teléfono y por correo: se propone una sola vez.
      review: [...new Map(review.filter(pair => !dismissed.has(`${pair.one.id}:${pair.wa.id}`))
        .map(pair => [`${pair.one.id}:${pair.wa.id}`, pair] as const)).values()],
      differentCategory,
    };
  }

  /** Sin apply solo devuelve el plan. Los ambiguos, los de correo y los de distinta categoría nunca se vinculan solos. */
  async linkWaCycles(apply: boolean) {
    const plan = await this.linkCandidates();
    const advisorMismatch = plan.links.filter(({ one, wa }) => one.advisorEmail && wa.advisor_email
      && one.advisorEmail.toLowerCase() !== wa.advisor_email.toLowerCase()).length;
    const stageDiffers = plan.links.filter(({ one, wa }) => reconcileWinner(one.stageSlug, wa.stage_slug)).length;
    let stages: Awaited<ReturnType<EducacionWaStageSyncService['reconcileStages']>> | null = null;
    let advisors: Awaited<ReturnType<EducacionWaStageSyncService['reconcileAdvisors']>> | null = null;
    if (apply && plan.links.length) {
      const done: string[] = [];
      for (const { one, wa } of plan.links) {
        if (await this.attach(one.id, wa)) done.push(one.id);
      }
      stages = await this.reconcileStages(true, done);
      advisors = await this.reconcileAdvisors(true, done);
    }
    const count = (method: string) => plan.links.filter(pair => pair.method === method).length;
    return {
      applied: apply, links: plan.links.length, by_phone: count('telefono'), by_username: count('username'),
      stage_differs: stageDiffers, advisor_mismatch: advisorMismatch, different_category: plan.differentCategory,
      review_total: plan.review.length, stages, advisors,
    };
  }

  /** Pares para que un coordinador confirme o descarte (correo y casos con varios registros). */
  async linkReview() {
    const plan = await this.linkCandidates();
    return plan.review.map(({ reason, one, wa }) => ({
      reason,
      one: { id: one.id, name: [one.name, one.lastName].filter(Boolean).join(' ') || null, phone: one.phone,
        email: one.email, username: one.username, category: one.category, stage: normalizeEducacionStage(one.stageSlug),
        advisor_email: one.advisorEmail },
      wa: { id: wa.id, name: [wa.name, wa.last_name].filter(Boolean).join(' ') || null, phone: wa.phone ?? null,
        email: wa.email ?? null, username: wa.username, category: wa.category, stage: normalizeEducacionStage(wa.stage_slug),
        advisor_email: wa.advisor_email },
    }));
  }

  /** Vinculación confirmada por un coordinador. */
  async confirmLink(opportunityId: string, waCycleId: number, actorEmail: string) {
    const snapshot = await this.waQueue.read();
    const cycle = snapshot.rows.find(row => row.id === waCycleId);
    if (!cycle || cycle.closed_at) throw new BadRequestException('El ciclo de mali-whatsapp no está abierto');
    if (await this.prisma.educacionOpportunity.count({ where: { waCycleId } })) {
      throw new ConflictException('Ese ciclo de mali-whatsapp ya está vinculado');
    }
    if (!await this.attach(opportunityId, cycle)) throw new ConflictException('El ciclo de ONE ya está vinculado o cerrado');
    await this.recordReview(opportunityId, waCycleId, 'linked', actorEmail);
    return {
      linked: true, stages: await this.reconcileStages(true, [opportunityId]),
      advisors: await this.reconcileAdvisors(true, [opportunityId]),
    };
  }

  async dismissLink(opportunityId: string, waCycleId: number, actorEmail: string) {
    await this.recordReview(opportunityId, waCycleId, 'dismissed', actorEmail);
    return { dismissed: true };
  }

  private async attach(opportunityId: string, cycle: WaEducationQueueCycle) {
    const { count } = await this.prisma.educacionOpportunity.updateMany({
      where: { id: opportunityId, waCycleId: null, closedAt: null },
      data: { waCycleId: cycle.id, waContactId: cycle.contact_id ?? null },
    });
    return count > 0;
  }

  private recordReview(opportunityId: string, waCycleId: number, status: 'linked' | 'dismissed', actorEmail: string) {
    return this.prisma.educacionPersonMatchReview.create({ data: {
      reason: 'wa_link', status, payload: { opportunityId, waCycleId },
      resolvedAt: new Date(), resolvedByEmail: actorEmail,
    } });
  }

  /** Iguala etapas distintas entre ONE y WA (gana la más avanzada). Sin apply solo devuelve el plan. */
  async reconcileStages(apply: boolean, onlyIds?: string[]) {
    const snapshot = await this.waQueue.read();
    if (snapshot.status !== 'ok') throw new Error('No se pudo leer los ciclos de mali-whatsapp');
    const waCycles = new Map(snapshot.rows.map(row => [row.id, row]));
    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null }, closedAt: null, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
      select: { id: true, waCycleId: true, stageSlug: true, paymentReviewPending: true },
    });
    const plan = { toWa: [] as string[], toOne: [] as string[], skipped: {} as Record<string, number> };
    const skip = (reason: string) => { plan.skipped[reason] = (plan.skipped[reason] ?? 0) + 1; };
    const changes: Array<{ id: string; winner: 'one' | 'wa'; stage: string; detail: string }> = [];
    for (const opp of opps) {
      const cycle = waCycles.get(opp.waCycleId!);
      if (!cycle) { skip('sin_ciclo_wa'); continue; }
      if (cycle.closed_at) { skip('cerrado_en_wa'); continue; }
      const winner = reconcileWinner(opp.stageSlug, cycle.stage_slug);
      if (!winner) { if (normalizeEducacionStage(opp.stageSlug) !== normalizeEducacionStage(cycle.stage_slug)) skip('no_comparable'); continue; }
      if (winner === 'wa' && opp.paymentReviewPending) { skip('pago_en_revision'); continue; }
      const detail = `${normalizeEducacionStage(opp.stageSlug)} (ONE) vs ${normalizeEducacionStage(cycle.stage_slug)} (WA)`;
      (winner === 'one' ? plan.toWa : plan.toOne).push(detail);
      changes.push({ id: opp.id, winner, stage: normalizeEducacionStage(cycle.stage_slug), detail });
    }
    if (apply) {
      for (const change of changes) {
        if (change.winner === 'one') {
          await this.requeueWa(change.id);
        } else {
          await this.prisma.educacionOpportunity.updateMany({
            where: { id: change.id, closedAt: null },
            data: { stageSlug: change.stage, stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp', stageChangeNote: 'Conciliación inicial ONE ↔ WA' },
          });
        }
      }
    }
    const summary = (items: string[]) => Object.entries(items.reduce<Record<string, number>>((acc, item) => {
      acc[item] = (acc[item] ?? 0) + 1; return acc;
    }, {})).sort((a, b) => b[1] - a[1]).map(([detail, total]) => ({ detail, total }));
    return {
      applied: apply, compared: opps.length,
      to_wa: { total: plan.toWa.length, by_case: summary(plan.toWa) },
      to_one: { total: plan.toOne.length, by_case: summary(plan.toOne) },
      skipped: plan.skipped,
    };
  }

  private requeueWa(opportunityId: string) {
    return this.prisma.educacionWaStageSync.upsert({
      where: { opportunityId },
      create: { opportunityId },
      update: { revision: { increment: 1 }, attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
  }

  /**
   * Asesor de los leads vinculados ONE ↔ WA. Lado vacío: se completa con el del otro sistema.
   * Asesores distintos: gana quien escribió el último mensaje al lead, en WA o en Prospectia;
   * sin mensajes de ninguno, no se toca. Sin apply solo devuelve el plan.
   */
  async reconcileAdvisors(apply: boolean, onlyIds?: string[]) {
    const snapshot = await this.waQueue.read();
    if (snapshot.status !== 'ok') throw new Error('No se pudo leer los ciclos de mali-whatsapp');
    const waCycles = new Map(snapshot.rows.map(row => [row.id, row]));
    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { waCycleId: { not: null }, closedAt: null, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
      select: { id: true, waCycleId: true, advisorEmail: true, prospectiaConversationId: true },
    });
    const counts = { same: 0, to_wa: 0, to_one: 0, conflict_wa_advisor: 0, conflict_one_advisor: 0, conflict_other_advisor: 0, conflict_without_messages: 0 };
    const toWa: string[] = [];
    const toOne: Array<{ id: string; from: string | null; to: string; source: 'mali_whatsapp' | 'conciliacion'; reason?: string }> = [];
    const conflicts: Array<{ id: string; waCycleId: number; one: string; wa: string; conversationId: number | null }> = [];
    for (const opp of opps) {
      const cycle = waCycles.get(opp.waCycleId!);
      if (!cycle || cycle.closed_at) continue;
      const one = opp.advisorEmail?.trim().toLowerCase() || null;
      const wa = cycle.advisor_email?.trim().toLowerCase() || null;
      if (one === wa) counts.same += 1;
      else if (!wa) { counts.to_wa += 1; toWa.push(opp.id); }
      else if (!one) { counts.to_one += 1; toOne.push({ id: opp.id, from: null, to: wa, source: 'mali_whatsapp' }); }
      else conflicts.push({ id: opp.id, waCycleId: cycle.id, one, wa, conversationId: opp.prospectiaConversationId });
    }
    const lastWa = new Map<number, { email: string; at: Date }>();
    for (let offset = 0; offset < conflicts.length; offset += 500) {
      const ids = conflicts.slice(offset, offset + 500).map(item => item.waCycleId);
      for (const row of await this.wa.fetchEducationCycleLastReplies(ids)) {
        lastWa.set(row.cycle_id, { email: row.email.toLowerCase(), at: new Date(row.at) });
      }
    }
    const lastProspectia = new Map<string, { email: string; at: Date } | null>();
    const withConversation = conflicts.filter(item => item.conversationId);
    for (let offset = 0; offset < withConversation.length; offset += 5) {
      await Promise.all(withConversation.slice(offset, offset + 5).map(async item => {
        lastProspectia.set(item.id, await this.prospectia.lastAgentMessage(item.conversationId!).catch(() => null));
      }));
    }
    for (const item of conflicts) {
      const candidates = [
        lastWa.get(item.waCycleId) && { ...lastWa.get(item.waCycleId)!, where: 'mali-whatsapp' },
        lastProspectia.get(item.id) && { ...lastProspectia.get(item.id)!, where: 'Prospectia' },
      ].filter((value): value is { email: string; at: Date; where: string } => Boolean(value));
      const winner = candidates.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
      if (!winner) { counts.conflict_without_messages += 1; continue; }
      if (winner.email === item.one) { counts.conflict_one_advisor += 1; toWa.push(item.id); continue; }
      if (winner.email === item.wa) counts.conflict_wa_advisor += 1;
      else counts.conflict_other_advisor += 1;
      toOne.push({ id: item.id, from: item.one, to: winner.email, source: 'conciliacion',
        reason: `Último mensaje del asesor en ${winner.where}` });
    }
    if (apply) {
      for (const id of toWa) await this.requeueWa(id);
      for (const change of toOne) {
        await adoptAdvisor(this.prisma, {
          opportunityId: change.id, currentEmail: change.from, closed: false, email: change.to,
          source: change.source, reason: change.reason,
        });
      }
    }
    return { applied: apply, compared: opps.length, ...counts };
  }

  @Cron('*/30 * * * * *')
  async drain() {
    if (!isBackgroundProcess() || process.env.WA_STAGE_SYNC_ENABLED !== '1'
      || !this.wa.configured) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    this.again = false;
    try {
      const pending = await this.prisma.educacionWaStageSync.findMany({
        where: { nextAttemptAt: { lte: new Date() } },
        orderBy: [{ nextAttemptAt: 'asc' }, { opportunityId: 'asc' }],
        take: 30,
        select: { opportunityId: true },
      });
      for (let offset = 0; offset < pending.length; offset += 3) {
        await Promise.all(pending.slice(offset, offset + 3).map(row => this.publish(row.opportunityId)));
      }
    } catch (error) {
      this.logger.warn(`No se pudo procesar la cola de etapas WA: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
      if (this.again) void this.drain();
    }
  }

  async publish(opportunityId: string) {
    await this.prisma.$transaction(async tx => {
      const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(20261210::integer, hashtext(${opportunityId})) AS acquired`;
      if (!lock?.acquired) return;
      const task = await tx.educacionWaStageSync.findUnique({
        where: { opportunityId },
        include: { opportunity: { select: {
          waCycleId: true, stageSlug: true, closeReason: true, closedAt: true, advisorEmail: true,
          activities: { where: { channel: 'stage' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { actorEmail: true } },
        } } },
      });
      if (!task || task.nextAttemptAt > new Date()) return;
      const current = { opportunityId, revision: task.revision };
      const cycle = task.opportunity;
      if (!cycle.waCycleId) {
        await tx.educacionWaStageSync.deleteMany({ where: current });
        return;
      }
      try {
        await this.wa.setEducationCycleStage(cycle.waCycleId, waStageFor(cycle), cycle.activities[0]?.actorEmail);
        // El asesor viaja con la etapa; WA lo empareja por correo y responde «sin cambio» si ya es el mismo.
        if (cycle.advisorEmail && !cycle.closedAt) await this.wa.setEducationCycleAssignee(cycle.waCycleId, cycle.advisorEmail);
        // Un cambio más reciente conserva su propia revisión para la siguiente ejecución.
        await tx.educacionWaStageSync.deleteMany({ where: current });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error al sincronizar mali-whatsapp';
        const delay = Math.min(900, 30 * 2 ** Math.min(task.attempts, 5));
        await tx.educacionWaStageSync.updateMany({
          where: current,
          data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + delay * 1000), lastError: message.slice(0, 300) },
        });
        this.logger.warn(`Etapa WA pendiente para ${opportunityId}: ${message}`);
      }
    }, { timeout: 30_000 });
  }
}
