import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionOpportunityService } from './educacion-opportunity.service';
import { PROSPECTIA_STAGE_ATTRIBUTE, ProspectiaClientService } from './prospectia-client.service';
import { ProspectiaIngestService } from './prospectia-ingest.service';
import { ProspectiaStageSyncService } from './prospectia-stage-sync.service';

test('ONE guarda la etapa, reintenta el reflejo y conserva la gestión ante una reimportación', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '5433');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const prisma = new PrismaClient({ datasources: { db: { url: url.href } } });
  const client = new ProspectiaClientService();
  const ingest = new ProspectiaIngestService(prisma as never, client, {} as never);
  const opportunities = new EducacionOpportunityService(prisma as never);
  const sync = new ProspectiaStageSyncService(prisma as never, client);
  const id = randomInt(1_000_000_000, 1_500_000_000);
  const conversationId = id + 1;
  const actor = { actorEmail: `crm-${id}@example.test`, isCoordinator: false };
  const contact = {
    id, email: `prospectia-${id}@example.test`, name: 'Contacto de prueba',
    last_activity_at: 1_795_000_000,
  };
  const where = { channel: 'prospectia', externalId: String(id) };
  const legacyAttributes = { cursos_arte_y_taller: 'Cerámica', estados_atc: 'Solo información' };
  let attributes: Record<string, unknown> = { ...legacyAttributes };
  let sender = id;
  let failWrite = true;
  let posts = 0;
  let opportunityId: string | undefined;
  const env = {
    PROSPECTIA_API_ACCESS_TOKEN: 'test-token',
    PROSPECTIA_ACCOUNT_ID: '21',
    PROSPECTIA_STAGE_SYNC_ENABLED: '1',
    PROCESS_ROLE: 'all',
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    context.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  context.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
    const request = new URL(String(input));
    assert.equal(request.origin, 'https://prospectia.attachmedia.com');
    assert.equal(new Headers(options?.headers).get('api_access_token'), 'test-token');
    const root = '/api/v1/accounts/21';
    const remoteConversation = {
      id: conversationId, status: 'open', labels: ['venta_exitosa_arte'],
      custom_attributes: attributes, meta: { sender: { id: sender }, assignee: { email: actor.actorEmail } },
    };
    if (request.pathname === `${root}/contacts/${id}/conversations`) {
      return Response.json({ payload: [remoteConversation] });
    }
    if (request.pathname === `${root}/custom_attribute_definitions`) {
      return Response.json([{
        attribute_key: PROSPECTIA_STAGE_ATTRIBUTE,
        attribute_model: 'conversation_attribute', attribute_display_type: 'list',
      }]);
    }
    if (request.pathname === `${root}/conversations/${conversationId}`) return Response.json(remoteConversation);
    assert.equal(request.pathname, `${root}/conversations/${conversationId}/custom_attributes`);
    assert.equal(options?.method, 'POST');
    posts += 1;
    if (failWrite) return new Response(null, { status: 503 });
    // Reproduce el reemplazo de atributos de versiones anteriores.
    const body = JSON.parse(String(options?.body)) as { merge: boolean; custom_attributes: Record<string, unknown> };
    assert.equal(body.merge, true);
    attributes = body.custom_attributes;
    return Response.json({ custom_attributes: attributes });
  });
  try {
    assert.equal(await ingest.upsertFromProspectiaContact(contact), 'created');
    const cycle = await prisma.educacionOpportunity.findFirstOrThrow({ where });
    opportunityId = cycle.id;
    const task = { opportunityId };
    assert.equal(cycle.prospectiaConversationId, conversationId);
    assert.equal(await prisma.educacionProspectiaStageSync.count({ where: task }), 0);

    await prisma.educacionOpportunity.update({
      where: { id: cycle.id },
      data: { paymentReviewPending: false, paymentReportedAt: null, inactivitySide: 'team' },
    });
    await assert.rejects(opportunities.patchCommercial(cycle.id, { stageSlug: 'promesa' }, {
      ...actor, actorEmail: 'ajeno@example.test',
    }), { status: 403 });
    await assert.rejects(opportunities.patchCommercial(cycle.id, { stageSlug: 'venta_exitosa' }, actor), { status: 400 });
    // Contactado, Sin respuesta e Inactividad son automáticas: nadie las pone a mano.
    for (const stageSlug of ['contactado', 'sin_respuesta', 'inactividad', 'pago_reportado']) {
      await assert.rejects(opportunities.patchCommercial(cycle.id, { stageSlug }, actor), { status: 400 });
    }
    await opportunities.patchCommercial(cycle.id, { stageSlug: 'evaluando' }, actor);
    await opportunities.patchCommercial(cycle.id, { stageSlug: 'promesa' }, actor);
    assert.equal((await prisma.educacionProspectiaStageSync.findUniqueOrThrow({ where: task })).revision, 2);

    await sync.drain();
    const failed = await prisma.educacionProspectiaStageSync.findUniqueOrThrow({ where: task });
    assert.equal(failed.attempts, 1);
    assert.equal(failed.lastError, 'Prospectia HTTP 503');
    assert.equal((await prisma.educacionOpportunity.findFirstOrThrow({ where })).stageSlug, 'promesa_de_compra');

    failWrite = false;
    await prisma.educacionProspectiaStageSync.update({ where: task, data: { nextAttemptAt: new Date(0) } });
    await sync.drain();
    assert.equal(posts, 2);
    assert.deepEqual(attributes, { ...legacyAttributes, [PROSPECTIA_STAGE_ATTRIBUTE]: 'Promesa de compra' });
    assert.equal(await prisma.educacionProspectiaStageSync.count({ where: task }), 0);
    await opportunities.patchCommercial(cycle.id, { stageSlug: 'promesa_de_compra' }, actor);
    assert.equal(await prisma.educacionProspectiaStageSync.count({ where: task }), 0);

    assert.equal(await ingest.upsertFromProspectiaContact(contact, { advisorEmail: 'otro@example.test' }), 'updated');
    const unchanged = await prisma.educacionOpportunity.findFirstOrThrow({ where });
    assert.equal(unchanged.stageSlug, 'promesa_de_compra');
    assert.equal(unchanged.advisorEmail, actor.actorEmail);
    assert.equal(unchanged.paymentReviewPending, false);
    assert.equal(unchanged.closedAt, null);

    await opportunities.patchCommercial(cycle.id, { stageSlug: 'no_interesado' }, actor);
    assert.equal((await prisma.educacionOpportunity.findFirstOrThrow({ where })).closeReason, 'no_interesado');
    sender = id + 2;
    await sync.drain();
    assert.equal(posts, 2);
    assert.equal((await prisma.educacionProspectiaStageSync.findUniqueOrThrow({ where: task })).attempts, 1);
  } finally {
    try {
      if (opportunityId) {
        const opportunity = await prisma.educacionOpportunity.findUnique({ where: { id: opportunityId } });
        if (opportunity) await prisma.educacionPerson.delete({ where: { id: opportunity.personId } });
      }
    } finally {
      await prisma.$disconnect();
    }
  }
});
