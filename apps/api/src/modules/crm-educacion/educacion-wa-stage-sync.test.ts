import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionWaStageSyncService, reconcileWinner, waStageFor } from './educacion-wa-stage-sync.service';

describe('sincronización de etapa ONE → mali-whatsapp', () => {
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
    let rejected = false;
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
      setEducationCycleAssignee: async (...args: unknown[]) => { calls.push(['asesor', ...args]); return { changed: !rejected, reason: 'asesor_sin_acceso_al_programa' }; },
    };
    const service = new EducacionWaStageSyncService(prisma as never, wa as never, {} as never);
    await service.publish('opp-1');
    assert.deepEqual(calls, [[7, 'interesado', 'asesor@mali.pe'], ['asesor', 7, 'titular@mali.pe']]);
    assert.deepEqual(writes, [['delete', { where: { opportunityId: 'opp-1', revision: 2 } }]]);
    rejected = true;
    writes.length = 0;
    await service.publish('opp-1');
    assert.equal(writes[0][0], 'retry');
    assert.match(JSON.stringify(writes), /asesor_sin_acceso_al_programa/);
    fail = true;
    writes.length = 0;
    await service.publish('opp-1');
    assert.equal(writes[0][0], 'retry');
  });

  it('envía los datos del contacto solo con pago reportado y si el cliente es el alumno', async () => {
    const person = { name: 'Ana', lastName: 'Pérez', email: 'ana@mail.pe', documentId: '72921560' };
    const sent: unknown[] = [];
    const publish = async (extra: object) => {
      const tx = {
        $queryRaw: async () => [{ acquired: true }],
        educacionWaStageSync: {
          findUnique: async () => ({ revision: 1, attempts: 0, nextAttemptAt: new Date(0), opportunity: {
            waCycleId: 7, stageSlug: 'pago_reportado', closeReason: null, closedAt: null, advisorEmail: null, activities: [], person, ...extra,
          } }),
          deleteMany: async () => null,
        },
      };
      await new EducacionWaStageSyncService({ $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } as never, {
        setEducationCycleStage: async () => null,
        setEducationCycleAssignee: async () => ({ changed: true }),
        setEducationCycleContact: async (...args: unknown[]) => { sent.push(args); },
      } as never, {} as never).publish('opp-1');
    };
    await publish({ paymentReviewPending: false, beneficiaryPersonId: null });
    await publish({ paymentReviewPending: true, beneficiaryPersonId: 'hijo' });
    assert.deepEqual(sent, []);
    await publish({ paymentReviewPending: true, beneficiaryPersonId: null });
    assert.deepEqual(sent, [[7, person]]);
  });

  it('asesores: deja para revisión cuando solo WA tiene asesor y en conflicto conserva el de ONE (solo el coordinador transfiere)', async () => {
    const opps = [
      { id: 'vacio-wa', waCycleId: 1, advisorEmail: 'a@mali.pe' },
      { id: 'vacio-one', waCycleId: 2, advisorEmail: null },
      { id: 'conflicto', waCycleId: 3, advisorEmail: 'a@mali.pe' },
      { id: 'igual', waCycleId: 6, advisorEmail: 'A@mali.pe' },
    ];
    const cycle = (id: number, advisor: string | null) => ({ id, advisor_email: advisor, closed_at: null });
    const waQueue = { read: async () => ({ status: 'ok', rows: [
      cycle(1, null), cycle(2, 'b@mali.pe'), cycle(3, 'b@mali.pe'), cycle(6, 'a@mali.pe'),
    ] }) };
    const requeued: string[] = [];
    const owners: Array<Record<string, unknown>> = [];
    const prisma = {
      educacionOpportunity: { findMany: async () => opps, update: async () => null },
      educacionWaStageSync: { upsert: async ({ where }: { where: { opportunityId: string } }) => { requeued.push(where.opportunityId); } },
      educacionOwnershipChange: { create: async ({ data }: { data: Record<string, unknown> }) => { owners.push(data); } },
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    };
    const service = new EducacionWaStageSyncService(prisma as never, {} as never, waQueue as never);
    const plan = await service.reconcileAdvisors(false);
    assert.deepEqual(plan, { applied: false, compared: 4, same: 1, to_wa: 1, review: 1, conflict_kept_one: 1 });
    assert.equal(requeued.length + owners.length, 0);
    await assert.rejects(service.reconcileAdvisors(true), /revisión/);
    assert.deepEqual(requeued, []);
    assert.deepEqual(owners.map(row => [row.opportunityId, row.toEmail, row.source]), []);
  });
});
