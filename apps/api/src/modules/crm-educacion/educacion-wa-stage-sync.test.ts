import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionWaStageSyncService, WA_LINK_KEYS, planWaLinks, reconcileWinner, waStageFor } from './educacion-wa-stage-sync.service';

describe('sincronización de etapa ONE → mali-whatsapp', () => {
  it('vincula solo pares claros: mismo teléfono, uno en cada lado y misma categoría', () => {
    const plan = planWaLinks(
      [
        { id: 'a', phone: '+51 951 653 205', category: 'ep' },
        { id: 'b', phone: '999111222', category: 'ca' },
        { id: 'c', phone: '988777666', category: 'ca' },
        { id: 'd', phone: '988777666', category: 'ca' },
        { id: 'e', phone: null, category: 'ca' },
      ],
      [
        { id: 1, phone: '951653205', category: 'ep' },
        { id: 2, phone: '51999111222', category: 'ep' },
        { id: 3, phone: '988777666', category: 'ca' },
        { id: 4, phone: '900000000', category: 'ca' },
      ],
      WA_LINK_KEYS.telefono,
    );
    assert.deepEqual(plan.links.map(({ one, wa }) => [one.id, wa.id]), [['a', 1]]);
    assert.equal(plan.differentCategory, 1);
    assert.deepEqual(plan.ambiguous.map(group => [group.one.map(r => r.id), group.wa.map(r => r.id)]), [[['c', 'd'], [3]]]);
  });

  it('@username y correo se normalizan; un username inválido no vincula', () => {
    const byUser = planWaLinks(
      [{ id: 'a', username: '@Ana.Arte', category: 'ca' }, { id: 'b', username: 'x', category: 'ca' }],
      [{ id: 1, username: 'ana.arte', category: 'ca' }, { id: 2, username: 'x', category: 'ca' }],
      WA_LINK_KEYS.username,
    );
    assert.deepEqual(byUser.links.map(({ one, wa }) => [one.id, wa.id]), [['a', 1]]);
    const byEmail = planWaLinks(
      [{ id: 'a', email: ' Ana@Mail.com ', category: 'ep' }],
      [{ id: 1, email: 'ana@mail.com', category: 'ep' }],
      WA_LINK_KEYS.correo,
    );
    assert.equal(byEmail.links.length, 1);
  });

  it('conciliación: gana la etapa más avanzada; Pago reportado nunca se toma de WA', () => {
    assert.equal(reconcileWinner('evaluando', 'por_contactar'), 'one');
    assert.equal(reconcileWinner('por_contactar', 'interesado'), 'wa');
    assert.equal(reconcileWinner('pago_reportado', 'contactado'), 'one');
    assert.equal(reconcileWinner('evaluando', 'pago_reportado'), 'one');
    assert.equal(reconcileWinner('en_conversacion', 'evaluando'), null);
    assert.equal(reconcileWinner('evaluando', 'no_interesado'), null);
  });

  it('envía el motivo de cierre si es etapa de cierre; si no, la etapa', () => {
    assert.equal(waStageFor({ stageSlug: 'interesado', closedAt: null, closeReason: null }), 'interesado');
    assert.equal(waStageFor({ stageSlug: 'evaluando', closedAt: new Date(), closeReason: 'no_contesta' }), 'sin_respuesta');
    assert.equal(waStageFor({ stageSlug: 'en_conversacion', closedAt: new Date(), closeReason: 'duplicado' }), 'evaluando');
  });

  it('envía la etapa con el autor del último cambio, el asesor, y reintenta si WA falla', async () => {
    const calls: unknown[] = [];
    const writes: Array<[string, unknown]> = [];
    let fail = false;
    const tx = {
      $queryRaw: async () => [{ acquired: true }],
      educacionWaStageSync: {
        findUnique: async () => ({
          revision: 2, attempts: 0, nextAttemptAt: new Date(0),
          opportunity: { waCycleId: 7, stageSlug: 'interesado', closeReason: null, closedAt: null,
            advisorEmail: 'titular@mali.pe', activities: [{ actorEmail: 'asesor@mali.pe' }] },
        }),
        deleteMany: async (args: unknown) => { writes.push(['delete', args]); },
        updateMany: async (args: unknown) => { writes.push(['retry', args]); },
      },
    };
    const prisma = { $transaction: async (fn: (t: typeof tx) => Promise<void>) => fn(tx) };
    const wa = {
      setEducationCycleStage: async (...args: unknown[]) => {
        if (fail) throw new Error('WA caído');
        calls.push(args);
      },
      setEducationCycleAssignee: async (...args: unknown[]) => { calls.push(['asesor', ...args]); },
    };
    const service = new EducacionWaStageSyncService(prisma as never, wa as never, {} as never, {} as never);
    await service.publish('opp-1');
    assert.deepEqual(calls, [[7, 'interesado', 'asesor@mali.pe'], ['asesor', 7, 'titular@mali.pe']]);
    assert.deepEqual(writes, [['delete', { where: { opportunityId: 'opp-1', revision: 2 } }]]);
    fail = true;
    writes.length = 0;
    await service.publish('opp-1');
    assert.equal(writes[0][0], 'retry');
  });

  it('asesores: completa el lado vacío y en conflicto gana el último mensaje (WA o Prospectia)', async () => {
    const opps = [
      { id: 'vacio-wa', waCycleId: 1, advisorEmail: 'a@mali.pe', prospectiaConversationId: null },
      { id: 'vacio-one', waCycleId: 2, advisorEmail: null, prospectiaConversationId: null },
      { id: 'gana-wa', waCycleId: 3, advisorEmail: 'a@mali.pe', prospectiaConversationId: 30 },
      { id: 'gana-prospectia', waCycleId: 4, advisorEmail: 'a@mali.pe', prospectiaConversationId: 40 },
      { id: 'sin-mensajes', waCycleId: 5, advisorEmail: 'a@mali.pe', prospectiaConversationId: null },
      { id: 'igual', waCycleId: 6, advisorEmail: 'A@mali.pe', prospectiaConversationId: null },
    ];
    const cycle = (id: number, advisor: string | null) => ({ id, advisor_email: advisor, closed_at: null });
    const waQueue = { read: async () => ({ status: 'ok', rows: [
      cycle(1, null), cycle(2, 'b@mali.pe'), cycle(3, 'b@mali.pe'), cycle(4, 'b@mali.pe'), cycle(5, 'b@mali.pe'), cycle(6, 'a@mali.pe'),
    ] }) };
    const wa = { fetchEducationCycleLastReplies: async () => [
      { cycle_id: 3, email: 'b@mali.pe', at: '2026-12-10T12:00:00Z' },
      { cycle_id: 4, email: 'b@mali.pe', at: '2026-12-10T12:00:00Z' },
    ] };
    const prospectia = { lastAgentMessage: async (id: number) => id === 30
      ? { email: 'a@mali.pe', at: new Date('2026-12-10T11:00:00Z') }
      : { email: 'c@mali.pe', at: new Date('2026-12-10T13:00:00Z') } };
    const requeued: string[] = [];
    const owners: Array<Record<string, unknown>> = [];
    const prisma = {
      educacionOpportunity: { findMany: async () => opps, update: async () => null },
      educacionWaStageSync: { upsert: async ({ where }: { where: { opportunityId: string } }) => { requeued.push(where.opportunityId); } },
      educacionOwnershipChange: { create: async ({ data }: { data: Record<string, unknown> }) => { owners.push(data); } },
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    };
    const service = new EducacionWaStageSyncService(prisma as never, wa as never, waQueue as never, prospectia as never);
    const plan = await service.reconcileAdvisors(false);
    assert.deepEqual(plan, {
      applied: false, compared: 6, same: 1, to_wa: 1, to_one: 1,
      conflict_wa_advisor: 1, conflict_one_advisor: 0, conflict_other_advisor: 1, conflict_without_messages: 1,
    });
    assert.equal(requeued.length + owners.length, 0);
    await service.reconcileAdvisors(true);
    assert.deepEqual(requeued, ['vacio-wa']);
    assert.deepEqual(owners.map(row => [row.opportunityId, row.toEmail, row.source]), [
      ['vacio-one', 'b@mali.pe', 'mali_whatsapp'],
      ['gana-wa', 'b@mali.pe', 'conciliacion'],
      ['gana-prospectia', 'c@mali.pe', 'conciliacion'],
    ]);
  });
});
