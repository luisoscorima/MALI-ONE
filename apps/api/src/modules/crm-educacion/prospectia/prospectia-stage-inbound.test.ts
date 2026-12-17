import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { ProspectiaStageInboundService } from './prospectia-stage-inbound.service';

type Opp = { id: string; channel: string; captures: Array<{ externalId: string }>; externalId: string; stageSlug: string; closedAt: Date | null; closeReason: string | null;
  prospectiaStageSync: { opportunityId: string } | null; advisorEmail?: string | null };

function setup(opps: Opp[], label: string | undefined, patch: () => Promise<unknown> = async () => null) {
  const patches: unknown[] = [];
  const requeued: unknown[] = [];
  const owners: Array<Record<string, unknown>> = [];
  const prisma = {
    educacionOpportunity: { findMany: async () => opps, update: async () => null },
    educacionProspectiaStageSync: { upsert: async (args: unknown) => { requeued.push(args); } },
    educacionOwnershipChange: { create: async ({ data }: { data: Record<string, unknown> }) => { owners.push(data); } },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const prospectia = { getConversation: async () => ({
    id: 5, meta: { sender: { id: 99 }, assignee: { email: 'asesor@mali.pe' } },
    custom_attributes: label ? { mali_one_stage: label } : {},
  }) };
  const opportunities = { patchCommercial: async (...args: unknown[]) => { patches.push(args); return patch(); } };
  const service = new ProspectiaStageInboundService(prisma as never, prospectia as never, opportunities as never);
  return { service, patches, requeued, owners };
}

const opp = (over: Partial<Opp> = {}): Opp => ({
  id: 'opp-1', channel: 'prospectia', captures: [], externalId: '99', stageSlug: 'contactado', closedAt: null, closeReason: null, prospectiaStageSync: null, ...over,
});

describe('etapa Prospectia → ONE', () => {
  it('aplica la etapa con las reglas de ONE y el asesor de Prospectia como autor', async () => {
    const { service, patches } = setup([opp()], 'Interesado');
    assert.deepEqual(await service.applyConversation(5), { applied: true, stage: 'interesado' });
    assert.deepEqual(patches, [['opp-1', { stageSlug: 'interesado' }, { actorEmail: 'asesor@mali.pe', isCoordinator: true, source: 'prospectia' }]]);
  });

  it('ciclo nacido en la web y unido a un contacto de Prospectia: vale el contacto de esa llegada', async () => {
    const web = { channel: 'widget', externalId: 'widget:abc' };
    const joined = setup([opp({ ...web, captures: [{ externalId: '99:opp-1' }] })], 'Interesado');
    assert.equal((await joined.service.applyConversation(5)).applied, true);
    const other = setup([opp({ ...web, captures: [{ externalId: '12:opp-1' }] })], 'Interesado');
    assert.equal((await other.service.applyConversation(5)).reason, 'contacto_distinto');
  });

  it('un cambio de asesor en Prospectia no transfiere la oportunidad', async () => {
    const quiet = setup([opp({ advisorEmail: 'otro@mali.pe' })], 'Contactado');
    assert.equal((await quiet.service.applyConversation(5)).advisor, undefined);
    assert.equal(quiet.owners.length, 0);
    const changed = setup([opp({ advisorEmail: 'otro@mali.pe' })], 'Contactado');
    assert.equal((await changed.service.applyConversation(5, { assigneeChanged: true })).advisor, undefined);
    assert.deepEqual(changed.owners.map(row => [row.toEmail, row.source]), []);
  });

  it('revisión periódica: gana el mayor rango; el webhook aplica aunque baje', async () => {
    const periodic = setup([opp({ stageSlug: 'interesado' })], 'Contactado');
    assert.equal((await periodic.service.applyConversation(5, { highestWins: true })).reason, 'menor_rango');
    assert.equal(periodic.patches.length, 0);
    assert.equal(periodic.requeued.length, 1);
    const live = setup([opp({ stageSlug: 'interesado' })], 'Contactado');
    assert.equal((await live.service.applyConversation(5)).applied, true);
    const higher = setup([opp({ stageSlug: 'contactado' })], 'Interesado');
    assert.equal((await higher.service.applyConversation(5, { highestWins: true })).applied, true);
  });

  it('si ONE rechaza la etapa, reenvía la suya a Prospectia', async () => {
    const { service, requeued } = setup([opp()], 'Venta exitosa', async () => {
      throw new BadRequestException('Caja debe confirmar el pago para cerrar la venta');
    });
    const outcome = await service.applyConversation(5);
    assert.equal(outcome.reason, 'rechazada');
    assert.equal(requeued.length, 1);
  });

  it('no escribe: misma etapa, envío pendiente, vínculo no único, otro contacto, sin etapa', async () => {
    const cases: Array<[Opp[], string | undefined, string]> = [
      [[opp({ closedAt: new Date(), closeReason: 'no_contesta' })], 'Sin respuesta', 'sin_cambio'],
      [[opp({ prospectiaStageSync: { opportunityId: 'opp-1' } })], 'Interesado', 'envio_pendiente'],
      [[opp(), opp({ id: 'opp-2' })], 'Interesado', 'vinculo_no_unico'],
      [[opp({ externalId: '7' })], 'Interesado', 'contacto_distinto'],
      [[opp()], undefined, 'sin_etapa'],
    ];
    for (const [opps, label, reason] of cases) {
      const { service, patches } = setup(opps, label);
      assert.equal((await service.applyConversation(5)).reason, reason);
      assert.equal(patches.length, 0, reason);
    }
  });
});
