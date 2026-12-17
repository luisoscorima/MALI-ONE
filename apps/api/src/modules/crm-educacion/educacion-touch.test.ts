import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recordReply, recordTouch, type TouchChannel } from './educacion-touch';

type Log = { opportunityId: string; kind: string; platform: string; dayKey: string; countsTowardLimit: boolean; createdAt: Date; externalRef: string | null };

/** Transacción en memoria con lo que usan recordTouch y recordReply. */
function fakeTx(stageSlug = 'por_contactar') {
  const opp: Record<string, unknown> = {
    id: 'opp', closedAt: null, stageSlug, lastInteractionAt: null,
    totalCallAttempts: 0, totalMessageAttempts: 0, eighthAttemptAt: null,
  };
  const logs: Log[] = [];
  const tx = {
    $executeRaw: async () => 1,
    educacionOpportunity: {
      findUnique: async () => ({ ...opp }),
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(opp, data),
    },
    educacionAttemptLog: {
      count: async ({ where }: { where: Partial<Log> }) => logs.filter(log =>
        Object.entries(where).every(([key, value]) => log[key as keyof Log] === value)).length,
      create: async ({ data }: { data: Log }) => logs.push(data),
      updateMany: async ({ where, data }: { where: { createdAt: { lte: Date } }; data: Partial<Log> }) =>
        logs.filter(log => log.createdAt <= where.createdAt.lte).forEach(log => Object.assign(log, data)),
    },
  };
  const touch = (channel: TouchChannel, at: string, externalRef?: string) =>
    recordTouch(tx as never, { opportunityId: 'opp', channel, platform: channel === 'llamada' ? 'anura' : undefined, at: new Date(at), externalRef });
  return { opp, logs, tx, touch };
}

describe('toques: un intento por canal y por día', () => {
  it('distingue WhatsApp corporativo, mali-whatsapp, correo y presencial', async () => {
    const { opp, touch } = fakeTx();
    for (const channel of ['whatsapp_corporativo', 'mali_whatsapp', 'correo', 'presencial', 'correo'] as const) {
      await touch(channel, '2026-12-15T15:00:00Z');
    }
    assert.equal(opp.totalMessageAttempts, 4);
    assert.equal(opp.stageChangeSource, 'mali_one');
  });

  it('cuenta un toque por canal al día y pasa Por contactar → Contactado', async () => {
    const { opp, logs, touch } = fakeTx();
    // Mismo día en Lima: 3 mensajes por WA + 2 llamadas + 1 masivo + 1 por Prospectia = 4 toques.
    for (const channel of ['mali_whatsapp', 'mali_whatsapp', 'mali_whatsapp', 'llamada', 'llamada', 'masivo', 'prospectia'] as const) {
      await touch(channel, '2026-12-11T15:00:00Z');
    }
    assert.equal(logs.length, 7);
    assert.equal(Number(opp.totalCallAttempts) + Number(opp.totalMessageAttempts), 4);
    assert.equal(opp.stageSlug, 'contactado');
    assert.equal(opp.stageChangeSource, 'mali_whatsapp');
    // Al día siguiente (Lima) vuelve a contar.
    await touch('mali_whatsapp', '2026-12-12T15:00:00Z');
    assert.equal(Number(opp.totalCallAttempts) + Number(opp.totalMessageAttempts), 5);
  });

  it('el 8.º toque marca la espera de 24 h; la respuesta del cliente reinicia sin cambiar la etapa', async () => {
    const { opp, tx, touch } = fakeTx('evaluando');
    for (let day = 1; day <= 4; day += 1) {
      await touch('mali_whatsapp', `2026-12-0${day}T15:00:00Z`);
      await touch('llamada', `2026-12-0${day}T16:00:00Z`);
    }
    assert.deepEqual(opp.eighthAttemptAt, new Date('2026-12-04T16:00:00Z'));
    assert.equal(opp.stageSlug, 'evaluando');
    await recordReply(tx as never, 'opp', new Date('2026-12-04T17:00:00Z'));
    assert.equal(opp.eighthAttemptAt, null);
    assert.equal(Number(opp.totalCallAttempts) + Number(opp.totalMessageAttempts), 0);
    assert.equal(opp.stageSlug, 'evaluando');
    // Tras la respuesta, el mismo día vuelve a contar como toque nuevo.
    await touch('mali_whatsapp', '2026-12-04T18:00:00Z');
    assert.equal(opp.totalMessageAttempts, 1);
  });

  it('una respuesta que llega tarde solo borra los toques anteriores a ella', async () => {
    const { opp, tx, touch } = fakeTx('evaluando');
    await touch('mali_whatsapp', '2026-12-01T15:00:00Z');
    await touch('llamada', '2026-12-03T15:00:00Z');
    await recordReply(tx as never, 'opp', new Date('2026-12-02T15:00:00Z'));
    assert.deepEqual([opp.totalMessageAttempts, opp.totalCallAttempts], [0, 1]);
    assert.deepEqual(opp.lastInteractionAt, new Date('2026-12-03T15:00:00Z'));
    assert.equal(opp.inactivitySide, 'lead');
  });

  it('el mismo mensaje aplicado dos veces cuenta una', async () => {
    const { logs, touch } = fakeTx();
    await touch('mali_whatsapp', '2026-12-01T15:00:00Z', 'wamid.1');
    assert.equal((await touch('mali_whatsapp', '2026-12-01T15:00:00Z', 'wamid.1')).recorded, false);
    assert.equal(logs.length, 1);
  });

  it('un toque saca de Pendientes el recordatorio vencido o de hoy, no uno futuro', async () => {
    const { opp, touch } = fakeTx('evaluando');
    Object.assign(opp, { nextActionType: 'observacion', nextActionAt: new Date('2026-12-20T17:00:00Z') });
    await touch('llamada', '2026-12-18T15:00:00Z');
    assert.equal(opp.nextActionType, 'observacion');
    await touch('llamada', '2026-12-22T15:00:00Z');
    assert.equal(opp.nextActionType, null);
    assert.equal(opp.nextActionAt, null);
  });

  it('un ciclo cerrado no suma toques', async () => {
    const { opp, logs, touch } = fakeTx();
    opp.closedAt = new Date();
    assert.equal((await touch('llamada', '2026-12-11T15:00:00Z')).recorded, false);
    assert.equal(logs.length, 0);
  });
});
