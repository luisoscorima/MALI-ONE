import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';

type Opp = {
  id: string; stageSlug: string; closedAt: Date | null; closeReason: string | null;
  paymentReviewPending: boolean; activities: Array<{ occurredAt: Date }>;
};

async function apply(opp: Opp | null, payload: Record<string, unknown>, occurredAt = new Date('2026-12-08T15:00:00Z')) {
  const updates: Array<Record<string, unknown>> = [];
  const prisma = { educacionOpportunity: {
    findFirst: async () => opp,
    update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return null; },
  } };
  const service = new EducacionChannelApplyService(prisma as never, {} as never, {} as never);
  const outcome = await (service as unknown as {
    applyOne: (row: { eventId: string; eventType: string; payload: unknown; occurredAt: Date }) => Promise<Record<string, unknown>>;
  }).applyOne({ eventId: 'e', eventType: 'education.cycle.update', payload, occurredAt });
  return { outcome, updates };
}

const open = (over: Partial<Opp> = {}): Opp => ({
  id: 'opp-1', stageSlug: 'contactado', closedAt: null, closeReason: null,
  paymentReviewPending: false, activities: [{ occurredAt: new Date('2026-12-08T14:00:00Z') }], ...over,
});

describe('channel-apply · etapa desde mali-whatsapp', () => {
  it('aplica la etapa de WA con el actor mali-whatsapp', async () => {
    const { outcome, updates } = await apply(open(), { wa_cycle_id: 7, to_stage_slug: 'interesado' });
    assert.equal(outcome.applied, true);
    assert.deepEqual(updates, [{ stageSlug: 'interesado', stageChangeActor: 'mali-whatsapp' }]);
  });

  it('normaliza slugs legados y cierra con etapa terminal', async () => {
    const { updates } = await apply(open(), {
      wa_cycle_id: 7, to_stage_slug: 'perdido', closed_at: '2026-12-08T14:30:00.000Z',
    });
    assert.deepEqual(updates, [{
      stageSlug: 'inactividad', stageChangeActor: 'mali-whatsapp',
      closeReason: 'inactividad', closedAt: new Date('2026-12-08T14:30:00Z'),
      nextActionType: null, nextActionAt: null, nextActionOwnerEmail: null, deadlineStartedAt: null,
    }]);
  });

  it('no escribe: igual valor, venta confirmada, cambio posterior en ONE, pago en revisión, sin slug', async () => {
    const cases: Array<[Opp | null, Record<string, unknown>, string]> = [
      [open({ stageSlug: 'en_conversacion' }), { wa_cycle_id: 7, to_stage_slug: 'evaluando' }, 'sin_cambio'],
      [open({ stageSlug: 'venta_exitosa', closedAt: new Date(), closeReason: 'venta_exitosa' }),
        { wa_cycle_id: 7, to_stage_slug: 'no_interesado' }, 'venta_confirmada'],
      [open({ activities: [{ occurredAt: new Date('2026-12-08T16:00:00Z') }] }),
        { wa_cycle_id: 7, to_stage_slug: 'interesado' }, 'cambio_posterior_en_one'],
      [open({ paymentReviewPending: true }), { wa_cycle_id: 7, to_stage_slug: 'interesado' }, 'pago_en_revision'],
      [open({ closedAt: new Date(), closeReason: 'no_interesado', stageSlug: 'no_interesado' }),
        { wa_cycle_id: 7, to_stage_slug: 'interesado' }, 'cerrado_en_one'],
      [null, { wa_cycle_id: 7, to_stage_slug: 'interesado' }, 'ciclo_solo_en_wa'],
      [open(), { wa_cycle_id: 7, to_lead_status_id: 3 }, 'sin_etapa'],
    ];
    for (const [opp, payload, reason] of cases) {
      const { outcome, updates } = await apply(opp, payload);
      assert.equal(outcome.reason, reason);
      assert.equal(updates.length, 0, reason);
    }
  });
});
