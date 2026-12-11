import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionShiftService } from './educacion-shift.service';
import { waToReassign } from './educacion-cycle.service';
import type { WaEducationQueueCycle } from '../crm/whatsapp-crm-client.service';

const DAY = 24 * 60 * 60_000;

/** Cierre por Inactividad: ONE solo cierra si mali-whatsapp y Prospectia tampoco tienen actividad reciente. */
describe('Cierre por Inactividad con la unión de herramientas', () => {
  it('renueva el ciclo con actividad en otra herramienta y cierra solo el que no tiene', async () => {
    const now = Date.now();
    const old = new Date(now - 90 * DAY);
    const rows = [
      { id: 'wa-reciente', waCycleId: 1, prospectiaConversationId: null, lastInteractionAt: old },
      { id: 'prospectia-reciente', waCycleId: null, prospectiaConversationId: 7, lastInteractionAt: old },
      { id: 'sin-actividad', waCycleId: 2, prospectiaConversationId: 8, lastInteractionAt: old },
    ];
    const closed: string[] = [];
    const renewed: Record<string, Date> = {};
    let calls = 0;
    const prisma = {
      educacionOpportunity: {
        // Solo la primera categoría devuelve ciclos (cada grupo hace su propia consulta).
        findMany: async ({ where }: { where: { eighthAttemptAt?: unknown } }) =>
          'eighthAttemptAt' in where && where.eighthAttemptAt === null && calls++ === 0 ? rows : [],
        update: async ({ where }: { where: { id: string } }) => { closed.push(where.id); },
        updateMany: async ({ where, data }: { where: { id: string }; data: { lastInteractionAt: Date } }) => {
          renewed[where.id] = data.lastInteractionAt;
        },
      },
      educacionChannelEvent: { findFirst: async () => null },
    };
    const waQueue = { read: async () => ({ status: 'ok', rows: [
      { id: 1, last_interaction_at: new Date(now - 2 * DAY).toISOString() },
      { id: 2, last_interaction_at: old.toISOString() },
    ] }) };
    const prospectia = {
      enabled: true,
      getConversation: async (id: number) => ({ last_activity_at: Math.floor((id === 7 ? now - DAY : old.getTime()) / 1000) }),
    };
    const service = new EducacionShiftService(prisma as never, waQueue as never, prospectia as never);
    const result = await service.applyAutoCloses();
    assert.deepEqual(closed, ['sin-actividad']);
    assert.deepEqual(Object.keys(renewed).sort(), ['prospectia-reciente', 'wa-reciente']);
    assert.equal(result.closedInactividad, 1);
  });

  it('no cierra si mali-whatsapp no responde', async () => {
    let closes = 0;
    let calls = 0;
    const prisma = {
      educacionOpportunity: {
        findMany: async ({ where }: { where: { eighthAttemptAt?: unknown } }) =>
          where.eighthAttemptAt === null && calls++ === 0
            ? [{ id: 'x', waCycleId: 1, prospectiaConversationId: null, lastInteractionAt: new Date(0) }] : [],
        update: async () => { closes += 1; },
        updateMany: async () => undefined,
      },
    };
    const service = new EducacionShiftService(prisma as never, { read: async () => ({ status: 'stale', rows: [] }) } as never);
    await service.applyAutoCloses();
    assert.equal(closes, 0);
  });
});

describe('Para reasignar en ciclos que solo viven en mali-whatsapp', () => {
  const now = new Date('2026-12-11T15:00:00Z');
  const cycle = (patch: Partial<WaEducationQueueCycle>) => ({
    id: 1, category: 'ca', advisor_email: 'ana@mali.pe', stage_slug: 'por_contactar', closed_at: null,
    assigned_at: new Date(now.getTime() - 4 * DAY).toISOString(), ...patch,
  }) as WaEducationQueueCycle;
  it('entra con 3 días en Por contactar desde la asignación', () => {
    assert.equal(waToReassign(cycle({}), now), true);
    assert.equal(waToReassign(cycle({ assigned_at: new Date(now.getTime() - DAY).toISOString() }), now), false);
    assert.equal(waToReassign(cycle({ stage_slug: 'contactado' }), now), false);
    assert.equal(waToReassign(cycle({ advisor_email: null }), now), false);
    assert.equal(waToReassign(cycle({ assigned_at: null }), now), false);
  });
});
