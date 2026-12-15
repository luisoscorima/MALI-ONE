import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';

type Opp = {
  id: string; stageSlug: string; closedAt: Date | null; closeReason: string | null;
  paymentReviewPending: boolean; activities: Array<{ occurredAt: Date }>;
  advisorEmail?: string | null; ownershipChanges?: Array<{ createdAt: Date }>;
};

async function apply(opp: Opp | null, payload: Record<string, unknown>, occurredAt = new Date('2026-12-08T15:00:00Z')) {
  const updates: Array<Record<string, unknown>> = [];
  const owners: Array<Record<string, unknown>> = [];
  const prisma = {
    educacionOpportunity: {
      findFirst: async () => opp,
      update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return null; },
    },
    educacionOwnershipChange: { create: async ({ data }: { data: Record<string, unknown> }) => { owners.push(data); return null; } },
    // Ciclo de mali-whatsapp con llegada unida a otro ciclo de la persona.
    educacionChannelEvent: { findFirst: async () => ({ id: 'llegada' }) },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const service = new EducacionChannelApplyService(prisma as never, {} as never, {} as never);
  const outcome = await (service as unknown as {
    applyOne: (row: { eventId: string; eventType: string; payload: unknown; occurredAt: Date }) => Promise<Record<string, unknown>>;
  }).applyOne({ eventId: 'e', eventType: 'education.cycle.update', payload, occurredAt });
  return { outcome, updates, owners };
}

const open = (over: Partial<Opp> = {}): Opp => ({
  id: 'opp-1', stageSlug: 'contactado', closedAt: null, closeReason: null,
  paymentReviewPending: false, activities: [{ occurredAt: new Date('2026-12-08T14:00:00Z') }], ...over,
});

describe('channel-apply · etapa desde mali-whatsapp', () => {
  it('aplica la etapa de WA con el actor mali-whatsapp', async () => {
    const { outcome, updates } = await apply(open(), { wa_cycle_id: 7, to_stage_slug: 'interesado' });
    assert.equal(outcome.applied, true);
    assert.deepEqual(updates, [{ stageSlug: 'interesado', stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp' }]);
  });

  it('normaliza slugs legados y cierra con etapa terminal', async () => {
    const { updates } = await apply(open(), {
      wa_cycle_id: 7, to_stage_slug: 'perdido', closed_at: '2026-12-08T14:30:00.000Z',
    });
    assert.deepEqual(updates, [{
      stageSlug: 'inactividad', stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp',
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

  it('adopta el asesor de WA y lo usa como autor del cambio de etapa', async () => {
    const { outcome, updates, owners } = await apply(open({ advisorEmail: 'a@mali.pe' }), {
      wa_cycle_id: 7, to_stage_slug: 'interesado', to_assigned_email: 'B@mali.pe',
    });
    assert.equal(outcome.advisor, 'aplicado');
    assert.deepEqual(owners, [{
      opportunityId: 'opp-1', fromEmail: 'a@mali.pe', toEmail: 'b@mali.pe', actorEmail: 'mali-whatsapp',
      source: 'mali_whatsapp', reason: 'Asignado en mali-whatsapp',
    }]);
    assert.deepEqual(updates, [
      { advisorEmail: 'b@mali.pe', nextActionOwnerEmail: 'b@mali.pe' },
      { stageSlug: 'interesado', stageChangeActor: 'b@mali.pe', stageChangeSource: 'mali_whatsapp' },
    ]);
  });

  it('no cambia el asesor: mismo correo, cambio posterior en ONE, ciclo cerrado', async () => {
    const cases: Array<[Opp, string]> = [
      [open({ advisorEmail: 'B@mali.pe' }), 'sin_cambio'],
      [open({ advisorEmail: 'a@mali.pe', ownershipChanges: [{ createdAt: new Date('2026-12-08T16:00:00Z') }] }), 'cambio_posterior_en_one'],
      [open({ advisorEmail: 'a@mali.pe', closedAt: new Date(), closeReason: 'no_interesado' }), 'cerrado_en_one'],
    ];
    for (const [opp, reason] of cases) {
      const { outcome, owners } = await apply(opp, { wa_cycle_id: 7, to_assigned_email: 'b@mali.pe' });
      assert.equal(outcome.advisor, reason);
      assert.equal(owners.length, 0, reason);
    }
  });
});

describe('channel-apply · ciclo de mali-whatsapp sin llegada (botón «Iniciar ciclo»)', () => {
  const now = Date.now();
  async function run(opts: { age: number; arrival?: boolean; cycle?: Record<string, unknown> | null; eventType?: string }) {
    const arrivals: Array<{ payload: Record<string, unknown>; occurredAt: Date }> = [];
    const prisma = {
      educacionOpportunity: { findFirst: async () => null },
      educacionChannelEvent: { findFirst: async () => (opts.arrival ? { id: 'llegada' } : null) },
    };
    const waQueue = { read: async () => ({ status: 'ok', rows: opts.cycle ? [opts.cycle] : [] }) };
    const service = new EducacionChannelApplyService(prisma as never, {} as never, {} as never, undefined, waQueue as never);
    const internal = service as unknown as {
      applyWaArrival: (payload: Record<string, unknown>, occurredAt: Date) => Promise<unknown>;
      applyOne: (row: { eventId: string; eventType: string; payload: unknown; occurredAt: Date }) => Promise<Record<string, unknown>>;
    };
    internal.applyWaArrival = async (payload, occurredAt) => { arrivals.push({ payload, occurredAt }); return { created: true }; };
    const outcome = await internal.applyOne({
      eventId: 'e', eventType: opts.eventType ?? 'education.cycle.insert',
      payload: { wa_cycle_id: 21548, to_stage_slug: 'por_contactar', closed_at: null }, occurredAt: new Date(now - opts.age),
    });
    return { outcome, arrivals };
  }
  const cycle = {
    id: 21548, contact_id: 38882, conversation_id: 900, category: 'ca', name: 'Ana', last_name: 'Pérez', phone: '999888777',
    stage_slug: 'por_contactar', advisor_email: 'asesor@mali.pe', interest_course: null, started_at: '2026-12-15T16:21:06.163Z',
    closed_at: null,
  };

  it('espera dos minutos a la llegada que suele crear el ciclo', async () => {
    const { outcome, arrivals } = await run({ age: 30_000, cycle });
    assert.deepEqual(outcome, { deferred: true, reason: 'espera_llegada' });
    assert.equal(arrivals.length, 0);
  });

  it('sin llegada, crea el ciclo en ONE como registro del asesor con los datos de mali-whatsapp', async () => {
    const { outcome, arrivals } = await run({ age: 5 * 60_000, cycle });
    assert.deepEqual(outcome, { created: true });
    assert.equal(arrivals.length, 1);
    assert.deepEqual(
      { ...arrivals[0].payload, wa_last_interaction_at: undefined },
      {
        area: 'educacion', event_key: 'cycle:21548', channel: 'other', source_label: 'Botón «Iniciar ciclo» en mali-whatsapp',
        wa_cycle_id: 21548, wa_contact_id: 38882, conversation_id: 900, category: 'ca', name: 'Ana', last_name: 'Pérez',
        phone: '999888777', email: undefined, document_id: undefined, wa_username: undefined, wa_user_id: undefined,
        course: null, stage_slug: 'por_contactar', assigned_email: 'asesor@mali.pe', wa_last_interaction_at: undefined,
      },
    );
    assert.equal(arrivals[0].occurredAt.toISOString(), '2026-12-15T16:21:06.163Z');
  });

  it('también con un cambio de etapa posterior (ciclos creados antes de esta regla)', async () => {
    const { arrivals } = await run({ age: 5 * 60_000, cycle, eventType: 'education.cycle.update' });
    assert.equal(arrivals.length, 1);
  });

  it('no crea nada si el ciclo tuvo llegada (se unió a otro ciclo de la persona) o ya está cerrado', async () => {
    assert.deepEqual((await run({ age: 5 * 60_000, cycle, arrival: true })).outcome, { skipped: true, reason: 'ciclo_solo_en_wa' });
    assert.deepEqual((await run({ age: 5 * 60_000, cycle: { ...cycle, closed_at: '2026-12-15T18:00:00Z' } })).outcome,
      { skipped: true, reason: 'cerrado_en_wa' });
  });

  it('si mali-whatsapp no lo muestra, reintenta durante un día y luego lo deja', async () => {
    assert.equal((await run({ age: 5 * 60_000, cycle: null })).outcome.deferred, true);
    assert.deepEqual((await run({ age: 2 * 24 * 60 * 60_000, cycle: null })).outcome, { skipped: true, reason: 'ciclo_no_visible_en_wa' });
  });
});
