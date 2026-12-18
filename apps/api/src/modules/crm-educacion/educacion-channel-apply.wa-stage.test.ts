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

  it('normaliza slugs legados y cierra con No interesado', async () => {
    const { updates } = await apply(open(), {
      wa_cycle_id: 7, to_stage_slug: 'no_interesado', closed_at: '2026-12-08T14:30:00.000Z',
    });
    assert.deepEqual(updates, [{
      stageSlug: 'no_interesado', stageChangeActor: 'mali-whatsapp', stageChangeSource: 'mali_whatsapp',
      closeReason: 'no_interesado', closedAt: new Date('2026-12-08T14:30:00Z'),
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
      // Las automáticas las decide ONE («perdido» es Inactividad); Pago reportado sale del reporte del pago.
      ...['por_contactar', 'perdido', 'sin_respuesta', 'pago_reportado'].map(to_stage_slug =>
        [open(), { wa_cycle_id: 7, to_stage_slug }, 'etapa_automatica'] as [Opp, Record<string, unknown>, string]),
      [open({ stageSlug: 'evaluando' }), { wa_cycle_id: 7, to_stage_slug: 'contactado' }, 'etapa_automatica'],
    ];
    for (const [opp, payload, reason] of cases) {
      const { outcome, updates } = await apply(opp, payload);
      assert.equal(outcome.reason, reason);
      assert.equal(updates.length, 0, reason);
    }
  });

  it('el remitente de WA identifica al autor de la etapa sin cambiar al titular', async () => {
    const { outcome, updates, owners } = await apply(open({ advisorEmail: 'a@mali.pe' }), {
      wa_cycle_id: 7, to_stage_slug: 'interesado', to_assigned_email: 'B@mali.pe',
    });
    assert.equal(outcome.advisor, undefined);
    assert.deepEqual(owners, []);
    assert.deepEqual(updates, [
      { stageSlug: 'interesado', stageChangeActor: 'b@mali.pe', stageChangeSource: 'mali_whatsapp' },
    ]);
  });

  it('no acepta titularidad de WhatsApp aunque esté libre o llegue después', async () => {
    for (const advisorEmail of [null, 'a@mali.pe']) {
      const { owners, updates } = await apply(open({ advisorEmail }), { wa_cycle_id: 7, to_assigned_email: 'b@mali.pe' });
      assert.deepEqual(owners, []);
      assert.deepEqual(updates, []);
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

describe('channel-apply · enlace de ONE en el primer mensaje', () => {
  async function arrive(payload: Record<string, unknown>) {
    let captured: Record<string, unknown> = {};
    const intake = { ingestCapture: async (input: Record<string, unknown>) => { captured = input; return { created: true, opportunity: { id: 'o1' } }; } };
    const captacion = { linkCatalog: async () => [
      { slug: 'sea-ep-rrss', tags: ['rrss'], text_normalized: 'vi la informacion en redes sociales', curso: 'Storytelling', programa: 'EP', sede: 'MALI' },
    ] };
    const service = new EducacionChannelApplyService({} as never, intake as never, {} as never, captacion as never);
    await (service as unknown as { applyWaArrival: (p: Record<string, unknown>, at: Date) => Promise<unknown> })
      .applyWaArrival({ area: 'educacion', event_key: 'k1', ...payload }, new Date('2026-12-15T12:00:00Z'));
    return captured;
  }

  it('un mensaje directo con el enlace pasa a «Enlace MALI ONE» con curso, programa y sede del enlace', async () => {
    const input = await arrive({ channel: 'organic_wa', first_message_text: 'ref:sea-ep-rrss · Vi la información en redes sociales' });
    assert.equal(input.interestCourse, 'Storytelling');
    assert.equal(input.interestSede, 'MALI');
    assert.deepEqual(
      (({ channel, source_key, source_label, link_match, course, programa, sede }) => ({ channel, source_key, source_label, link_match, course, programa, sede }))(input.payload as Record<string, unknown>),
      { channel: 'mali_one_link', source_key: 'sea-ep-rrss', source_label: 'rrss', link_match: 'one', course: 'Storytelling', programa: 'EP', sede: 'MALI' },
    );
  });

  it('el curso que ya trae la llegada gana al del enlace; sin enlace no cambia nada', async () => {
    assert.equal((await arrive({ channel: 'organic_wa', course: 'Cerámica', first_message_text: 'ref:sea-ep-rrss' })).interestCourse, 'Cerámica');
    const plain = await arrive({ channel: 'organic_wa', first_message_text: 'hola, quiero información' });
    assert.equal((plain.payload as Record<string, unknown>).channel, 'organic_wa');
    assert.equal(plain.interestCourse, undefined);
  });
});

describe('channel-apply · línea de WhatsApp de una sede', () => {
  async function arrive(payload: Record<string, unknown>) {
    let captured: Record<string, unknown> = {};
    const intake = { ingestCapture: async (input: Record<string, unknown>) => { captured = input; return { created: true, opportunity: { id: 'o1' } }; } };
    const prisma = { educacionCatalogSede: { findUnique: async ({ where }: { where: { waPhoneNumberId: string } }) =>
      where.waPhoneNumberId === '146' ? { nombre: 'Pueblo Libre' } : null } };
    const service = new EducacionChannelApplyService(prisma as never, intake as never, {} as never);
    await (service as unknown as { applyWaArrival: (p: Record<string, unknown>, at: Date) => Promise<unknown> })
      .applyWaArrival({ area: 'educacion', event_key: 'k1', ...payload }, new Date('2026-12-15T12:00:00Z'));
    return captured;
  }

  it('la línea de la sede da la sede de interés y Norte/Centro/Sur cuentan como Cursos de Arte', async () => {
    const input = await arrive({ channel: 'organic_wa', category: 'centro', wa_phone_number_id: '146' });
    assert.equal(input.interestSede, 'Pueblo Libre');
    assert.equal(input.category, 'ca');
  });

  it('una línea sin sede no pone sede; la sede que ya trae la llegada no se pisa', async () => {
    assert.equal((await arrive({ category: 'general', wa_phone_number_id: '999' })).interestSede, undefined);
    assert.equal((await arrive({ category: 'ep', sede: 'Virtual', wa_phone_number_id: '146' })).interestSede, 'Virtual');
  });
});

describe('Prospectia · enlace de ONE en el primer mensaje', () => {
  const { normalizeWhatsappText } = require('../links/whatsapp-ref.util') as typeof import('../links/whatsapp-ref.util');
  const { ProspectiaIngestService } = require('./prospectia/prospectia-ingest.service') as typeof import('./prospectia/prospectia-ingest.service');
  const catalog = [{ slug: 'pros-ca', tags: ['prospectia'], text_normalized: normalizeWhatsappText('Hola, quiero información de cursos CA'), curso: 'Dibujo', programa: null, sede: 'MALI' }];
  const run = (text: string | null | Error) => {
    const prospectia = { firstClientMessage: async () => { if (text instanceof Error) throw text; return text; } };
    const service = new ProspectiaIngestService({} as never, prospectia as never, {} as never, { linkCatalog: async () => catalog } as never);
    return (service as unknown as { oneLink: (id: number) => Promise<unknown> }).oneLink(7);
  };

  it('reconoce el enlace por ref o por texto y trae curso y sede', async () => {
    assert.deepEqual(await run('ref:pros-ca · hola'), {
      slug: 'pros-ca', tag: 'prospectia', first_message_text: 'ref:pros-ca · hola', curso: 'Dibujo', programa: null, sede: 'MALI',
    });
    assert.equal((await run('Hola, quiero información de cursos CA') as { slug: string }).slug, 'pros-ca');
  });

  it('sin enlace, sin mensaje o Prospectia caído → null', async () => {
    assert.equal(await run('hola buenas tardes'), null);
    assert.equal(await run(null), null);
    assert.equal(await run(new Error('sin API')), null);
  });
});

describe('Anura · llamada de alguien nuevo', () => {
  const { AnuraIngestService } = require('./anura/anura-ingest.service') as typeof import('./anura/anura-ingest.service');
  async function call(cdr: Record<string, unknown>, advisors: Array<{ id: number; label: string; email: string }>,
    accounts: Array<{ id: number; name: string; email: string | null }> = []) {
    const inputs: Array<Record<string, unknown>> = [];
    const intake = { ingestCapture: async (input: Record<string, unknown>) => { inputs.push(input); return { opportunity: { id: 'o-nuevo' } }; } };
    const wa = { configured: true, educationAdvisorDirectory: async () => advisors };
    const service = new AnuraIngestService({ accounts: async () => accounts } as never, {} as never, wa as never, intake as never);
    const id = await (service as unknown as { newCallerArrival: (c: unknown, p: string, r: string) => Promise<string | null> })
      .newCallerArrival(cdr, '51916327806', '178683729');
    return { id, inputs };
  }
  const kelly = { id: 7, label: 'Kelly Huerta', email: 'khuerta@mali.pe' };
  const atendida = { direction: 'IN', status: 'ANSWER', called: '012040000', calling: '916327806', account: { name: 'Kelly-104' }, dialTime: 1796680670541 };

  it('entrante atendida por un asesor de Educación → llegada con ese asesor', async () => {
    const { id, inputs } = await call(atendida, [kelly]);
    assert.equal(id, 'o-nuevo');
    assert.equal(inputs[0].sourceChannel, 'anura');
    assert.equal(inputs[0].advisorEmail, 'khuerta@mali.pe');
    assert.equal(inputs[0].sourceLabel, '012040000');
  });

  it('saliente, o entrante que no atendió un asesor de Educación → no crea nada', async () => {
    assert.equal((await call({ ...atendida, status: 'NOANSWER' }, [kelly])).id, null);
    assert.equal((await call({ ...atendida, direction: 'OUT' }, [kelly])).id, null);
    assert.equal((await call({ ...atendida, account: { name: 'Cola Espera' } }, [kelly])).id, null);
    assert.equal((await call(atendida, [])).inputs.length, 0);
  });
});

describe('Anura · correo del asesor por su cuenta', () => {
  const { AnuraIngestService, normalizeWebhookPayload } = require('./anura/anura-ingest.service') as typeof import('./anura/anura-ingest.service');
  const { AnuraClientService } = require('./anura/anura-client.service') as typeof import('./anura/anura-client.service');
  const advisors = [{ id: 1, label: 'Asesor 1', email: 'asesor1@mali.pe' }, { id: 7, label: 'Kelly Huerta', email: 'khuerta@mali.pe' }];
  const accounts = [{ id: 31, name: 'Tony-106', email: 'asesor1@mali.pe' }, { id: 40, name: 'Kelly-999', email: 'externo@mali.pe' },
    { id: 50, name: 'Cola Espera', email: null }];
  const email = (raw: Record<string, unknown>, list = accounts) => {
    const wa = { configured: true, educationAdvisorDirectory: async () => advisors };
    const service = new AnuraIngestService({ accounts: async () => list } as never, {} as never, wa as never);
    return (service as unknown as { agentEmail: (c: unknown) => Promise<string | null> }).agentEmail(normalizeWebhookPayload({ id: '1', direction: 'OUT', ...raw }));
  };

  it('manda el ID de la cuenta aunque el nombre no coincida; sin ID, el nombre exacto de la cuenta', async () => {
    assert.equal(await email({ accountId: '31', accountName: 'Otro nombre' }), 'asesor1@mali.pe');
    assert.equal(await email({ accountName: 'Tony-106' }), 'asesor1@mali.pe');
  });

  it('cuenta de alguien que no es asesor de Educación → nadie; sin cuentas de Anura → por nombre', async () => {
    assert.equal(await email({ accountId: '40', accountName: 'Kelly-999' }), null);
    assert.equal(await email({ accountId: '50', accountName: 'Cola Espera' }), null);
    assert.equal(await email({ accountId: '29529', accountName: 'Kelly-104' }, []), 'khuerta@mali.pe');
  });

  it('lee las cuentas una sola vez y, si Anura falla, no reintenta enseguida', async () => {
    const prev = [process.env.ANURA_REFRESH_TOKEN, globalThis.fetch] as const;
    process.env.ANURA_REFRESH_TOKEN = 'x';
    let calls = 0;
    const client = (ok: boolean) => {
      globalThis.fetch = (async (url: string) => {
        calls += 1;
        if (!ok) return new Response('no', { status: 503 });
        return Response.json(String(url).includes('/token') ? { access_token: 'a' }
          : [{ account: { id: 31, name: 'Tony-106' }, userPanelUsername: 'Asesor1@mali.pe' }, { account: { id: 50, name: 'Cola Espera' } }]);
      }) as typeof fetch;
      return new AnuraClientService();
    };
    try {
      const good = client(true);
      const [first] = await Promise.all([good.accounts(), good.accounts()]);
      assert.deepEqual(first, [{ id: 31, name: 'Tony-106', email: 'asesor1@mali.pe' }, { id: 50, name: 'Cola Espera', email: null }]);
      await good.accounts();
      assert.equal(calls, 2);
      const bad = client(false);
      assert.deepEqual([await bad.accounts(), await bad.accounts()], [[], []]);
      assert.equal(calls, 3);
    } finally {
      if (prev[0] === undefined) delete process.env.ANURA_REFRESH_TOKEN; else process.env.ANURA_REFRESH_TOKEN = prev[0];
      globalThis.fetch = prev[1];
    }
  });
});

describe('Anura · resultado de la llamada', () => {
  const { mapResult, normalizeWebhookPayload } = require('./anura/anura-ingest.service') as typeof import('./anura/anura-ingest.service');

  it('saliente contestada con menos de 5 s cobrados es buzón; con 5 s o más, o sin dato, contestó', () => {
    assert.equal(mapResult({ status: 'ANSWER', direction: 'OUT', billSeconds: 1 }), 'left_voicemail');
    assert.equal(mapResult({ status: 'ANSWER', direction: 'OUT', billSeconds: 5 }), 'reached');
    assert.equal(mapResult({ status: 'ANSWER', direction: 'OUT' }), 'reached');
  });

  it('el webhook trae el inicio como texto en hora de Lima; la importación, en milisegundos', () => {
    const at = (dialTime: unknown) => normalizeWebhookPayload({ id: '1', dialTime }).dialTime;
    assert.equal(at('2026-12-18 13:02:52'), Date.parse('2026-12-18T18:02:52Z'));
    assert.equal(at(1795047637319), 1795047637319);
    for (const invalid of ['', '2026-13-45 99:00:00', '{{ dialtime }}']) assert.equal(at(invalid), undefined);
  });

  it('entrante corta sigue siendo contestada; no contestadas no cambian', () => {
    assert.equal(mapResult({ status: 'ANSWER', direction: 'IN', billSeconds: 1 }), 'reached');
    assert.equal(mapResult({ status: 'NOANSWER', direction: 'OUT', billSeconds: 0 }), 'no_answer');
    assert.equal(mapResult({ status: 'CANCEL', direction: 'OUT' }), 'attempted');
  });
});

describe('Anura · aviso de vencimiento del token de sesión', () => {
  const { AnuraClientService } = require('./anura/anura-client.service') as typeof import('./anura/anura-client.service');
  const jwt = (expSec: number) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64url')}.x`;
  const now = new Date('2026-12-18T18:00:00Z');
  function check(token: string | undefined) {
    const prev = process.env.ANURA_REFRESH_TOKEN;
    if (token === undefined) delete process.env.ANURA_REFRESH_TOKEN;
    else process.env.ANURA_REFRESH_TOKEN = token;
    try { return new AnuraClientService().tokenHealth(now); }
    finally { if (prev === undefined) delete process.env.ANURA_REFRESH_TOKEN; else process.env.ANURA_REFRESH_TOKEN = prev; }
  }

  it('sin aviso con más de 3 días; avisa dentro de 3 días, vencido o truncado', () => {
    assert.equal(check(jwt(Math.floor(now.getTime() / 1000) + 10 * 86_400)).warning, null);
    assert.match(check(jwt(Math.floor(now.getTime() / 1000) + 2 * 86_400)).warning ?? '', /vence en 2 días/);
    assert.match(check(jwt(Math.floor(now.getTime() / 1000) - 60)).warning ?? '', /venció/);
    assert.match(check('eyJhbGciOiJIUzI1NiJ9').warning ?? '', /incompleto/);
    assert.equal(check(undefined).warning, null);
  });
});

describe('Llegada unida a un ciclo cerrado por la migración', () => {
  async function reopen(payload: Record<string, unknown>, occurredAt: Date) {
    const updates: Array<Record<string, unknown>> = [];
    const prisma = { educacionOpportunity: {
      findUnique: async () => ({
        closedAt: new Date('2026-12-17T19:45:23.103Z'), category: 'ca', activities: [{ externalSystem: 'migracion_inactividad' }],
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return null; },
    } };
    const service = new EducacionChannelApplyService(prisma as never, {} as never, {} as never);
    const stage = await (service as unknown as {
      reopenAfterMigration: (id: string, p: Record<string, unknown>, at: Date) => Promise<string | null>;
    }).reopenAfterMigration('opp-1', payload, occurredAt);
    return { stage, updates };
  }

  it('un mensaje en vivo con hora anterior al cierre (llegó junto al aviso histórico) reabre', async () => {
    const at = new Date('2026-12-17T19:45:21Z');
    const { stage, updates } = await reopen({ stage_slug: 'por_contactar', wa_last_interaction_at: at.toISOString() }, at);
    assert.equal(stage, 'por_contactar');
    assert.equal(updates[0].closedAt, null);
  });

  it('el reintento del aviso histórico no reabre', async () => {
    const july = new Date('2026-07-31T17:27:55Z');
    const { stage, updates } = await reopen({ stage_slug: 'por_contactar', wa_last_interaction_at: july.toISOString() }, july);
    assert.equal(stage, null);
    assert.equal(updates.length, 0);
  });
});
