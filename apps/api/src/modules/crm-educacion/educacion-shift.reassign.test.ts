import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionShiftService } from './educacion-shift.service';

const now = new Date('2026-12-10T15:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60_000);

function opp(id: string, extra: Record<string, unknown> = {}) {
  return {
    id, advisorEmail: 'titular@mali.pe', createdAt: daysAgo(10), deadlineStartedAt: daysAgo(5),
    waCycleId: null, prospectiaConversationId: null, activities: [], ownershipChanges: [], ...extra,
  };
}

function setup(rows: ReturnType<typeof opp>[], opts: {
  onShift?: string[]; waReplies?: Array<{ cycle_id: number; at: string }>; waFails?: boolean;
  prospectia?: (id: number) => Promise<{ email: string; at: Date } | null>;
} = {}) {
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const changes: unknown[] = [];
  let findCalls = 0;
  const prisma = {
    educacionOpportunity: {
      findMany: async () => { findCalls += 1; return rows; },
      update: async (q: { where: { id: string }; data: Record<string, unknown> }) => { updates.push({ id: q.where.id, data: q.data }); },
    },
    educacionOwnershipChange: { create: async (q: { data: unknown }) => { changes.push(q.data); } },
    $transaction: async (fn: (tx: unknown) => Promise<void>) => fn(prisma),
  };
  const wa = {
    configured: true,
    fetchEducationCycleLastReplies: async () => {
      if (opts.waFails) throw new Error('caído');
      return (opts.waReplies ?? []).map(row => ({ ...row, email: 'x@mali.pe' }));
    },
  };
  const prospectia = { lastAgentMessage: opts.prospectia ?? (async () => null) };
  const service = new EducacionShiftService(prisma as never, wa as never, prospectia as never);
  const onShift = opts.onShift ?? ['otro@mali.pe'];
  Object.assign(service, {
    connectedOnShift: async () => onShift,
    pickReassignmentCandidate: async () => onShift.find(email => email !== 'titular@mali.pe') ?? null,
  });
  return { service, updates, changes, findCalls: () => findCalls };
}

describe('reasignación por días sin gestión', () => {
  it('sin nadie de turno no consulta ciclos', async () => {
    const { service, findCalls } = setup([opp('a')], { onShift: [] });
    assert.deepEqual(await service.applyReassignments('sys', now), { reassigned: 0, awaiting_coordinator: 0, refreshed: 0 });
    assert.equal(findCalls(), 0);
  });

  it('reasigna solo si no hubo gestión en 3 días en ningún sistema', async () => {
    const { service, updates, changes } = setup([
      opp('sin-gestion'),
      opp('actividad-one', { activities: [{ occurredAt: daysAgo(1) }] }),
      opp('responde-en-wa', { waCycleId: 7 }),
      opp('responde-en-prospectia', { prospectiaConversationId: 9 }),
    ], {
      waReplies: [{ cycle_id: 7, at: daysAgo(2).toISOString() }],
      prospectia: async () => ({ email: 'titular@mali.pe', at: daysAgo(0.5) }),
    });
    const result = await service.applyReassignments('sys', now);
    assert.deepEqual(result, { reassigned: 1, awaiting_coordinator: 0, refreshed: 3 });
    assert.deepEqual(updates.find(u => u.id === 'sin-gestion')?.data, {
      advisorEmail: 'otro@mali.pe', nextActionOwnerEmail: 'otro@mali.pe', deadlineStartedAt: now,
    });
    assert.deepEqual(updates.find(u => u.id === 'actividad-one')?.data, { deadlineStartedAt: daysAgo(1) });
    assert.equal((changes[0] as { reason: string }).reason, '3 días sin gestión');
  });

  it('si mali-whatsapp no responde no reasigna nada', async () => {
    const { service, updates } = setup([opp('a', { waCycleId: 7 }), opp('b')], { waFails: true });
    assert.equal((await service.applyReassignments('sys', now)).reassigned, 0);
    assert.equal(updates.length, 0);
  });

  it('si Prospectia no responde, ese ciclo espera a la próxima vuelta', async () => {
    const { service, updates } = setup([opp('a', { prospectiaConversationId: 9 })], {
      prospectia: async () => { throw new Error('caído'); },
    });
    assert.equal((await service.applyReassignments('sys', now)).reassigned, 0);
    assert.equal(updates.length, 0);
  });

  it('sin otro asesor elegible queda para coordinación', async () => {
    const { service, updates } = setup([opp('a')], { onShift: ['titular@mali.pe'] });
    assert.equal((await service.applyReassignments('sys', now)).awaiting_coordinator, 1);
    assert.equal(updates.length, 0);
  });
});
