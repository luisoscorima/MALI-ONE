import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EducacionShiftService } from './educacion-shift.service';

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
        updateMany: async ({ where, data }: { where: { id: string }; data: { lastInteractionAt?: Date } }) => {
          if (data.lastInteractionAt) renewed[where.id] = data.lastInteractionAt;
          else closed.push(where.id);
          return { count: 1 };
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

  it('8 toques: no cierra si hay una respuesta sin aplicar, identificada por el ciclo de mali-whatsapp', async () => {
    const closed: string[] = [];
    const candidates = [21026];
    const prisma = {
      educacionOpportunity: {
        findMany: async ({ where }: { where: { eighthAttemptAt?: unknown } }) => where.eighthAttemptAt === null ? []
          : [{ id: 'con-respuesta', waCycleId: 21026 }, { id: 'sin-respuesta', waCycleId: null }],
        updateMany: async ({ where }: { where: { id: string } }) => { closed.push(where.id); return { count: 1 }; },
      },
      educacionChannelEvent: {
        findFirst: async ({ where }: { where: { OR: Array<{ payload: { array_contains: unknown[] } }> } }) =>
          where.OR.some(({ payload }) => candidates.includes(payload.array_contains[0] as number)) ? { id: 'evento' } : null,
      },
    };
    const result = await new EducacionShiftService(prisma as never).applyAutoCloses();
    assert.deepEqual(closed, ['sin-respuesta']);
    assert.equal(result.closedSinRespuesta, 1);
  });

  it('no cierra si mali-whatsapp no responde', async () => {
    let closes = 0;
    let calls = 0;
    const prisma = {
      educacionOpportunity: {
        findMany: async ({ where }: { where: { eighthAttemptAt?: unknown } }) =>
          where.eighthAttemptAt === null && calls++ === 0
            ? [{ id: 'x', waCycleId: 1, prospectiaConversationId: null, lastInteractionAt: new Date(0) }] : [],
        updateMany: async () => { closes += 1; return { count: 1 }; },
      },
    };
    const service = new EducacionShiftService(prisma as never, { read: async () => ({ status: 'stale', rows: [] }) } as never);
    await service.applyAutoCloses();
    assert.equal(closes, 0);
  });
});

