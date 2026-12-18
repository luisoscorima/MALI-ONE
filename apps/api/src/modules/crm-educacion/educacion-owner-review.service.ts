import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { WhatsappCrmClientService } from '../crm/whatsapp-crm-client.service';
import { advisorsForCategory, linesOf, lockProgram } from './educacion-advisor';
import { whatsappConversationUrl } from './educacion-cycle.service';
import { approvedOwners } from './educacion-owner-batch';
import { EducacionWaQueueService } from './educacion-wa-queue.service';

const email = (s?: string | null) => s?.trim().toLowerCase() || '';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const key = (s: string) => s ? createHash('md5').update(s).digest('hex') : '';
const seconds = (t: string | Date | null) => t ? Math.round(new Date(t).getTime() / 1000) : 0;
type Remote = Awaited<ReturnType<WhatsappCrmClientService['reviewEducationOwners']>>[number];

const fields = {
  id: true, personId: true, category: true, waCycleId: true, waProgram: true, waContactId: true, advisorEmail: true,
  stageSlug: true, assignedAt: true, updatedAt: true, paymentReportedAt: true, paymentReviewPending: true,
  requiresReview: true, nextActionOwnerEmail: true, createdAt: true, lastInteractionAt: true,
  person: { select: { name: true, lastName: true } },
  sales: { select: { id: true }, take: 1 },
  attemptLogs: { where: { platform: { not: 'masivo' } }, orderBy: { createdAt: 'desc' },
    select: { createdAt: true, actorEmail: true, platform: true } },
  activities: { where: { channel: { in: ['call','observation'] } }, orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true, actorEmail: true, channel: true } },
} satisfies Prisma.EducacionOpportunitySelect;
type Local = Prisma.EducacionOpportunityGetPayload<{ select: typeof fields }>;

export function reviewCase(row: Local, wa: Remote, group: Local[], eligible: string[]) {
  const one = email(row.advisorEmail), other = email(wa.owner);
  const target = one || other;
  const linked = row.waContactId === wa.contact && row.waCycleId === wa.id
    && (row.category === wa.program || (row.category === 'general' && !['ca','ep'].includes(wa.program)));
  const payment = group.some(x => x.paymentReportedAt || x.paymentReviewPending || x.sales.length || x.stageSlug === 'pago_reportado')
    || wa.stage === 'pago_reportado';
  const alert = wa.flagged || row.requiresReview;
  const touches = [
    ...row.attemptLogs.map(x => ({ at: x.createdAt, by: x.actorEmail, channel: x.platform })),
    ...row.activities.map(x => ({ at: x.occurredAt, by: x.actorEmail, channel: x.channel })),
  ].sort((a,b) => +b.at - +a.at);
  const third = [...wa.participants, wa.claimant, wa.sender, row.nextActionOwnerEmail, ...touches.map(x => x.by)]
    .some(x => email(x) && email(x) !== target);
  const disabled = [one, other].some(x => x && !eligible.includes(x));
  const evidence = !!wa.claim && email(wa.claimant) === other && !!wa.reply && email(wa.sender) === other;
  const fingerprint = hash([wa.id,row.category,row.stageSlug,wa.contact,key(one),key(other),
    seconds(row.assignedAt),seconds(wa.assigned)].join('|'));
  const automatic = linked && approvedOwners.has(fingerprint) && !!one !== !!other
    && !payment && !alert && !disabled && group.length === 1 && !third && !wa.unknown
    && (one ? touches.every(x => !!email(x.by)) : evidence);
  const reason = payment ? 'Pago reportado' : !linked ? 'Vínculo incompatible' :
    alert || group.length > 1 ? 'Alerta o ciclos paralelos' : disabled ? 'Asesor sin habilitación' :
    one && other ? 'Dos titulares' : third ? 'Otro asesor involucrado' :
    !one ? 'Solo WhatsApp' : 'Solo ONE';
  return {
    id: row.id, cycle: wa.id, name: [row.person.name,row.person.lastName].filter(Boolean).join(' '),
    program: row.category, stage: row.stageSlug, one, other, assigned: row.assignedAt, assignedWa: wa.assigned,
    claim: wa.claim, claimant: wa.claimant, reply: wa.reply, sender: wa.sender, touch: touches[0] ?? null,
    participants: wa.participants, payment, alert, linked, reason, eligible, automatic,
    affected: group.map(x => ({ id: x.id, cycle: x.waCycleId, owner: x.advisorEmail, stage: x.stageSlug })),
    version: hash(JSON.stringify([group,wa.version,eligible])),
  };
}

@Injectable()
export class EducacionOwnerReviewService {
  constructor(private readonly db: PrismaService, private readonly wa: WhatsappCrmClientService,
    private readonly queue: EducacionWaQueueService) {}

  async list() {
    const snapshot = await this.queue.read();
    if (snapshot.status !== 'ok') throw new ConflictException('WhatsApp no está disponible. Vuelve a intentar.');
    const remote = new Map(snapshot.rows.filter(x => !x.closed_at).map(x => [x.id,x]));
    const locals = await this.db.educacionOpportunity.findMany({
      where: { closedAt: null, waCycleId: { not: null } },
      select: { waCycleId: true, advisorEmail: true, personId: true },
    });
    const diff = locals.filter(x => remote.has(x.waCycleId!) && email(remote.get(x.waCycleId!)?.advisor_email) !== email(x.advisorEmail));
    if (!diff.length) return [];
    const details = new Map<number,Remote>();
    for (let i=0;i<diff.length;i+=500) {
      for (const item of await this.wa.reviewEducationOwners(diff.slice(i,i+500).map(x => x.waCycleId!))) details.set(item.id,item);
    }
    const { advisors } = await this.wa.fetchEducationManagementCatalogs(true);
    const rows = await this.db.educacionOpportunity.findMany({ where: { closedAt: null,
      personId: { in: [...new Set(diff.map(x => x.personId))] } }, select: fields, orderBy: { id: 'asc' } });
    // Aparte de `fields`: los datos del buscador no forman parte de la versión del caso.
    const texts = new Map((await this.db.educacionOpportunity.findMany({
      where: { id: { in: rows.map(x => x.id) } },
      select: { id: true, searchText: true, person: { select: { searchText: true } }, beneficiary: { select: { searchText: true } } },
    })).map(x => [x.id, [x.person.searchText, x.beneficiary?.searchText, x.searchText].join(' ')]));
    return rows.flatMap(row => {
      const wa = details.get(row.waCycleId!);
      if (!wa || email(row.advisorEmail) === email(wa.owner)) return [];
      const group = rows.filter(x => x.personId === row.personId && x.category === row.category);
      // Como el cierre automático: la última interacción de cualquier lado, o la creación si no hay ninguna.
      const activity = [row.lastInteractionAt, remote.get(wa.id)?.last_interaction_at].map(at => at ? +new Date(at) : 0);
      const chat = whatsappConversationUrl(remote.get(wa.id)?.conversation_id);
      const lines = group.map(x => remote.get(x.waCycleId!)?.wa_phone_number_id);
      return [{ ...reviewCase(row,wa,group,advisorsForCategory(advisors,row.category,group.map(x => x.waProgram),lines)),
        last_activity: new Date(Math.max(...activity) || row.createdAt).toISOString(), search: texts.get(row.id) ?? '',
        conversations: chat ? [{ kind: 'whatsapp' as const, url: chat, date: row.createdAt.toISOString() }] : [] }];
    }).sort((a,b) => Number(b.payment)-Number(a.payment) || a.cycle-b.cycle);
  }

  async resolve(id: string, version: string, target: string, actor: string, reason: string, batch = false) {
    if (!reason?.trim() || !actor) throw new BadRequestException('Indica el motivo y el responsable');
    const stale = () => new ConflictException('La asignación o la evidencia cambió. Actualiza la bandeja.');
    const row = await this.db.educacionOpportunity.findFirst({ where: { id, closedAt: null } });
    if (!row?.waCycleId) throw stale();
    const to = email(target);
    const { advisors } = await this.wa.fetchEducationManagementCatalogs(true);
    const eligible = advisorsForCategory(advisors,row.category,[row.waProgram],linesOf([row],await this.queue.lineByCycle()));
    if (!eligible.includes(to)) throw new BadRequestException('Asesor sin habilitación para el programa');
    const result = await this.db.$transaction(async tx => {
      await lockProgram(tx,row.personId,row.category);
      const group = await tx.educacionOpportunity.findMany({ where: { personId: row.personId, category: row.category,
        closedAt: null }, select: fields, orderBy: { id: 'asc' } });
      const current = group.find(x => x.id === id);
      if (!current || current.waCycleId !== row.waCycleId) throw stale();
      const [wa] = await this.wa.reviewEducationOwners([current.waCycleId!]);
      if (!wa || email(current.advisorEmail) === email(wa.owner)) throw stale();
      const item = reviewCase(current,wa,group,eligible);
      if (!item.linked || item.version !== version || (batch && (!item.automatic || to !== (item.one || item.other)))) throw stale();
      const changes = group.filter(x => email(x.advisorEmail) !== to);
      for (const x of changes) {
        const updated = await tx.educacionOpportunity.updateMany({
          where: { id: x.id, closedAt: null, advisorEmail: x.advisorEmail, updatedAt: x.updatedAt },
          data: { advisorEmail: to, nextActionOwnerEmail: to },
        });
        if (updated.count !== 1) throw stale();
      }
      // Si ONE ya era el titular, no hay cambio que active la cola habitual.
      if (item.one === to) {
        const response = await this.wa.setEducationCycleAssignee(wa.id,to,{ review_version: wa.version, actor_email: actor });
        if (!response.changed && response.reason !== 'sin_cambio') throw stale();
      }
      await tx.educacionOwnershipChange.createMany({ data: group.filter(x => x.id === id || changes.includes(x)).map(x => ({
        opportunityId: x.id, fromEmail: x.advisorEmail, toEmail: to, actorEmail: actor,
        source: batch ? 'owner_batch' : 'owner_review', reason: reason.trim(),
      })) });
      return {
        id: item.id, cycle: item.cycle, advisor_email: to, direction: item.one ? 'one_to_wa' : 'wa_to_one',
        queued: changes.some(x => !!x.waCycleId && (x.id !== id || item.other !== to)),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
    this.queue.invalidate();
    return result;
  }

  /**
   * Lote cerrado de 189 huellas (15/12/2026). Solo aplica si el caso sigue `automatic`.
   * dry_run=true no escribe; dry_run=false revalida y resuelve uno a uno.
   */
  async batch(dryRun: boolean, actor: string, reason = 'Lote sincronizables 15/12/2026') {
    if (!dryRun && (!reason?.trim() || !actor)) throw new BadRequestException('Indica el motivo y el responsable');
    const items = (await this.list()).filter(item => item.automatic);
    const preview = items.map(item => ({
      id: item.id, cycle: item.cycle, program: item.program, stage: item.stage,
      one: item.one, other: item.other, advisor_email: item.one || item.other,
      direction: item.one ? 'one_to_wa' as const : 'wa_to_one' as const,
      version: item.version,
    }));
    if (dryRun) {
      return {
        dry_run: true as const,
        total: preview.length,
        one_to_wa: preview.filter(x => x.direction === 'one_to_wa').length,
        wa_to_one: preview.filter(x => x.direction === 'wa_to_one').length,
        items: preview,
      };
    }
    const applied: Array<{ id: string; cycle: number; advisor_email: string; direction: string }> = [];
    const skipped: Array<{ id: string; cycle: number; error: string }> = [];
    for (const item of preview) {
      try {
        const result = await this.resolve(item.id, item.version, item.advisor_email!, actor, reason, true);
        applied.push({ id: result.id, cycle: result.cycle, advisor_email: result.advisor_email, direction: result.direction });
      } catch (error) {
        skipped.push({
          id: item.id, cycle: item.cycle,
          error: error instanceof Error ? error.message : 'No se pudo aplicar',
        });
      }
    }
    return {
      dry_run: false as const,
      total: preview.length,
      applied: applied.length,
      skipped: skipped.length,
      one_to_wa: applied.filter(x => x.direction === 'one_to_wa').length,
      wa_to_one: applied.filter(x => x.direction === 'wa_to_one').length,
      items: applied,
      errors: skipped,
    };
  }
}
