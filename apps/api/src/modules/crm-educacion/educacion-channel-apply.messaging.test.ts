import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionChannelApplyService } from './educacion-channel-apply.service';

describe('channel-apply · plantilla e inbound', () => {
  it('plantilla de seguimiento registra intento y conserva titular', async () => {
    const attempts: unknown[] = [];
    const prisma = {
      educacionOpportunity: {
        findFirst: async () => ({ id: 'opp-1' }),
        findUnique: async () => ({ advisorEmail: 'titular@mali.pe' }),
      },
      educacionChannelEvent: { findMany: async () => [], update: async () => null, create: async () => null },
    };
    const shifts = {
      registerAttempt: async (input: unknown) => {
        attempts.push(input);
        return { recorded: true, total_attempts: 1 };
      },
      rotateNewLead: async () => ({ assigned: false }),
      isWithinActiveShift: async () => true,
      nextShiftOpenAt: async () => null,
    };
    const service = new EducacionChannelApplyService(
      prisma as never,
      {} as never,
      shifts as never,
    );
    const outcome = await (service as unknown as {
      applyOne: (row: { eventId: string; eventType: string; payload: unknown }) => Promise<Record<string, unknown>>;
    }).applyOne({
      eventId: 'e1',
      eventType: 'wa.template.followup',
      payload: {
        waCycleId: 42,
        messageId: 'wamid.1',
        actorEmail: 'asesor@mali.pe',
      },
    });
    assert.equal(attempts.length, 1);
    assert.equal((attempts[0] as { channel?: string }).channel, 'mali_whatsapp');
    assert.equal((attempts[0] as { opportunityId: string }).opportunityId, 'opp-1');
    assert.equal(outcome.advisor_preserved, true);
  });

  it('inbound sin clearCycleLink no reinicia (queda por clasificar)', async () => {
    const attempts: unknown[] = [];
    const ambiguousCreates: unknown[] = [];
    const prisma = {
      educacionOpportunity: {
        findFirst: async () => ({ id: 'opp-1' }),
        findUnique: async () => ({ advisorEmail: 'titular@mali.pe' }),
        updateMany: async () => ({ count: 0 }),
      },
      educacionChannelEvent: {
        create: async (q: unknown) => {
          ambiguousCreates.push(q);
          return q;
        },
      },
    };
    const shifts = {
      registerAttempt: async (input: unknown) => {
        attempts.push(input);
        return { recorded: true };
      },
    };
    const service = new EducacionChannelApplyService(
      prisma as never,
      {} as never,
      shifts as never,
    );
    const outcome = await (service as unknown as {
      applyOne: (row: { eventId: string; eventType: string; payload: unknown }) => Promise<Record<string, unknown>>;
    }).applyOne({
      eventId: 'e-amb',
      eventType: 'wa.message.inbound',
      payload: {
        waCycleId: 42,
        messageId: 'wamid.amb',
        clearCycleLink: false,
        attribution: 'ambiguous',
      },
    });
    assert.equal(attempts.length, 0);
    assert.equal(outcome.linked, false);
    assert.equal(outcome.reason, 'ambiguo_requiere_asesor');
    assert.equal(ambiguousCreates.length, 1);
  });

  it('respuesta sin cita: con un solo ciclo abierto posible es suya, a la hora del mensaje', async () => {
    const attempts: Array<{ opportunityId: string; at: Date }> = [];
    const prisma = {
      educacionOpportunity: {
        // El ciclo de mali-whatsapp se unió a otro de ONE: se reconoce por el chat.
        findFirst: async () => null,
        findMany: async () => [{ id: 'opp-chat' }],
        findUnique: async () => ({ advisorEmail: 'titular@mali.pe' }),
        updateMany: async () => ({ count: 1 }),
      },
    };
    const shifts = {
      registerAttempt: async (input: { opportunityId: string; at: Date }) => { attempts.push(input); return { reset: true }; },
      ensureAbsenceCover: async () => { throw new Error('un mensaje antiguo no mueve la cobertura de hoy'); },
    };
    const service = new EducacionChannelApplyService(prisma as never, {} as never, shifts as never);
    const apply = (opportunityCandidates: number[]) => (service as unknown as {
      applyOne: (row: object) => Promise<Record<string, unknown>>;
    }).applyOne({
      eventId: 'e', eventType: 'wa.message.ambiguous', occurredAt: new Date('2026-12-10T15:00:00Z'),
      payload: { conversationId: 85348, messageId: 'wamid.x', clearCycleLink: false, attribution: 'ambiguous', opportunityCandidates },
    });
    assert.equal((await apply([21026])).linked, true);
    assert.equal(attempts[0].opportunityId, 'opp-chat');
    assert.deepEqual(attempts[0].at, new Date('2026-12-10T15:00:00Z'));
    assert.equal((await apply([])).skipped, true);
    assert.equal((await apply([1, 2])).deferred, true);
    assert.equal(attempts.length, 1);
  });

  it('respuesta entrante reinicia intentos y conserva titular', async () => {
    const attempts: unknown[] = [];
    const updates: unknown[] = [];
    const prisma = {
      educacionOpportunity: {
        findFirst: async () => ({ id: 'opp-1' }),
        findUnique: async () => ({ advisorEmail: 'titular@mali.pe' }),
        updateMany: async (q: unknown) => {
          updates.push(q);
          return { count: 1 };
        },
      },
      educacionChannelEvent: { create: async () => null },
    };
    const covers: unknown[] = [];
    const shifts = {
      registerAttempt: async (input: unknown) => {
        attempts.push(input);
        return { recorded: true, reset: true };
      },
      ensureAbsenceCover: async (id: string) => {
        covers.push(id);
        return { opportunity_id: id, advisor_email: 'titular@mali.pe', covered_by: null, action: 'kept' };
      },
    };
    const service = new EducacionChannelApplyService(
      prisma as never,
      {} as never,
      shifts as never,
    );
    const outcome = await (service as unknown as {
      applyOne: (row: { eventId: string; eventType: string; payload: unknown }) => Promise<Record<string, unknown>>;
    }).applyOne({
      eventId: 'e2',
      eventType: 'wa.message.inbound',
      payload: {
        waCycleId: 42,
        messageId: 'wamid.2',
        clearCycleLink: true,
        attribution: 'clear',
      },
    });
    assert.equal((attempts[0] as { resetOnReply?: boolean }).resetOnReply, true);
    assert.equal(outcome.advisor_preserved, 'titular@mali.pe');
    assert.equal(Object.hasOwn((updates[0] as { data: object }).data, 'advisorEmail'), false);
    // La respuesta del cliente no cambia la etapa (pasar a Evaluando es manual).
    assert.equal(Object.hasOwn((updates[0] as { data: object }).data, 'stageSlug'), false);
    assert.deepEqual(covers, ['opp-1']);
  });
});
