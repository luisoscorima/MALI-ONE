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

  it('envía la etapa con el autor del último cambio y reintenta si WA falla', async () => {
    const calls: unknown[] = [];
    const writes: Array<[string, unknown]> = [];
    let fail = false;
    const tx = {
      $queryRaw: async () => [{ acquired: true }],
      educacionWaStageSync: {
        findUnique: async () => ({
          revision: 2, attempts: 0, nextAttemptAt: new Date(0),
          opportunity: { waCycleId: 7, stageSlug: 'interesado', closeReason: null, closedAt: null,
            activities: [{ actorEmail: 'asesor@mali.pe' }] },
        }),
        deleteMany: async (args: unknown) => { writes.push(['delete', args]); },
        updateMany: async (args: unknown) => { writes.push(['retry', args]); },
      },
    };
    const prisma = { $transaction: async (fn: (t: typeof tx) => Promise<void>) => fn(tx) };
    const wa = { setEducationCycleStage: async (...args: unknown[]) => {
      if (fail) throw new Error('WA caído');
      calls.push(args);
    } };
    const service = new EducacionWaStageSyncService(prisma as never, wa as never, {} as never);
    await service.publish('opp-1');
    assert.deepEqual(calls, [[7, 'interesado', 'asesor@mali.pe']]);
    assert.deepEqual(writes, [['delete', { where: { opportunityId: 'opp-1', revision: 2 } }]]);
    fail = true;
    writes.length = 0;
    await service.publish('opp-1');
    assert.equal(writes[0][0], 'retry');
  });
});
