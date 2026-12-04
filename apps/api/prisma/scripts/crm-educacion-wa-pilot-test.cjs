const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { Module, ValidationPipe } = require('@nestjs/common');
const { ConfigService } = require('@nestjs/config');
const { NestFactory } = require('@nestjs/core');
const { PrismaClient } = require('@prisma/client');
const { CrmEducacionInternalController } = require('../../dist/modules/crm-educacion/crm-educacion-internal.controller');
const { EducacionWaPilotService } = require('../../dist/modules/crm-educacion/educacion-wa-pilot.service');

function databaseUrl(env, port, database) {
  const url = new URL(process.env[env] ?? '');
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, port);
  if (database) assert.equal(url.pathname, '/' + database);
  return url.href;
}

async function main() {
  const oneUrl = databaseUrl('CRM_IMPORT_ONE_URL', '5433', 'mali_one_crm_test');
  const waUrl = databaseUrl('CRM_IMPORT_WA_URL', '5435');
  assert.ok(process.env.CRM_PILOT_WA_CHECKOUT, 'Indica la ruta de mali-whatsapp');
  const waApi = resolve(process.env.CRM_PILOT_WA_CHECKOUT, 'api');
  const { PrismaClient: WaPrisma } = require(resolve(waApi, 'node_modules/@prisma/client'));
  const { MaliOneCommercialPilotService } = require(resolve(waApi, 'dist/leads/mali-one-commercial-pilot.service'));
  const { EducationLeadWorkflowService } = require(resolve(waApi, 'dist/leads/education-lead-workflow.service'));
  const { LeadsService } = require(resolve(waApi, 'dist/leads/leads.service'));
  const { ConversationsService } = require(resolve(waApi, 'dist/conversations/conversations.service'));
  const one = new PrismaClient({ datasources: { db: { url: oneUrl } } });
  const wa = new WaPrisma({ datasources: { db: { url: waUrl } } });
  const token = randomUUID();
  const advisor = 'crm-pilot-advisor@example.test';
  const coordinator = 'crm-pilot-coordinator@example.test';
  let app, cycleId, waCycle, opportunity, original, marked, conversation, assignee;
  const receipts = [];
  function requestId() {
    const key = randomUUID();
    receipts.push('wa:pilot:' + cycleId + ':' + key);
    return key;
  }
  try {
    const candidates = await one.educacionOpportunity.findMany({
      where: { commercialAuthority: 'wa', waCycleId: { not: null }, closedAt: null, requiresReview: false },
      select: { waCycleId: true, waContactId: true }, take: 500,
    });
    for (const candidate of candidates) {
      const id = candidate.waCycleId;
      const row = await wa.education_lead_cycles.findUnique({ where: { id } });
      if (!row || row.closed_at || row.requires_review || row.contact_id !== candidate.waContactId) continue;
      if (await one.educacionOpportunity.count({ where: { waCycleId: id } }) !== 1) continue;
      const contact = await wa.contacts.findFirst({ where: { id: row.contact_id, area: row.area } });
      if (!contact) continue;
      const chat = await wa.conversations.findFirst({ where: {
        contact_id: row.contact_id, area: row.area,
        OR: [
          { whatsapp_line: { is: { program_id: row.program_id } } },
          ...(row.program_id === null ? [{ whatsapp_line_id: null }] : []),
        ],
      } });
      if (!chat) continue;
      const available = await wa.users.findFirst({ where: {
        is_provisioned: true,
        OR: [{ area: row.area }, { is_master: true }, { user_areas: { some: { area: row.area } } }],
      }, select: { id: true, email: true } });
      if (!available?.email) continue;
      waCycle = row;
      cycleId = id;
      conversation = chat;
      assignee = available;
      break;
    }
    assert.ok(cycleId, 'Hace falta un ciclo abierto importado sin conflicto en la copia local');
    // Use a synthetic ONE opportunity that binds only during this test.
    original = await one.educacionOpportunity.findFirstOrThrow({ where: { waCycleId: cycleId } });
    opportunity = await one.$transaction(async tx => {
      await tx.educacionOpportunity.update({ where: { id: original.id }, data: { waCycleId: null, updatedAt: original.updatedAt } });
      return tx.educacionOpportunity.create({ data: {
        channel: 'manual', externalId: 'test-pilot-' + token, personId: original.personId,
        commercialAuthority: 'one', waCycleId: cycleId, waContactId: waCycle.contact_id,
        advisorEmail: advisor, category: original.category,
      } });
    });
    process.env.CRM_EDUCACION_ONE_PILOT_CYCLE_IDS = String(cycleId);
    const config = new ConfigService({ CRM_EDUCACION_SERVICE_TOKEN: token });
    const controllerTypes = Reflect.getMetadata('design:paramtypes', CrmEducacionInternalController);
    class PilotTestModule {}
    Module({
      controllers: [CrmEducacionInternalController],
      providers: controllerTypes.map(type => ({
        provide: type,
        useValue: type === ConfigService ? config : type === EducacionWaPilotService ? new EducacionWaPilotService(one, config) : {},
      })),
    })(PilotTestModule);
    app = await NestFactory.create(PilotTestModule, { logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const url = base + '/api/crm-educacion/internal/wa-pilot/' + cycleId;
    const bridge = new MaliOneCommercialPilotService({
      maliOneApiBaseUrl: base, maliOneCrmEducacionServiceToken: token,
    }, wa);
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url + '0', { headers: { 'x-crm-educacion-service-token': token } })).status, 404);
    const payment = await fetch(base + '/api/crm-educacion/internal/payments/associate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-crm-educacion-service-token': token },
      body: JSON.stringify({ waCycleId: cycleId, transactionCode: 'test-pilot-payment' }),
    });
    assert.equal(payment.status, 409);
    await assert.rejects(bridge.update(cycleId, { actorEmail: advisor, stage: 'en_conversacion' }), e => e.getStatus() === 503);
    await wa.education_one_pilot_cycles.create({ data: { cycle_id: cycleId } });
    marked = true;

    await one.educacionOpportunity.update({ where: { id: opportunity.id }, data: { requiresReview: true } });
    await assert.rejects(bridge.get(cycleId), e => e.getStatus() === 409);
    await one.educacionOpportunity.update({ where: { id: opportunity.id }, data: { requiresReview: false } });

    const workflow = new EducationLeadWorkflowService(wa, undefined, bridge);
    const leads = new LeadsService(wa, workflow, { write: async () => null });
    const stage = await workflow.onePilotStatus(waCycle.area, 'en_conversacion');
    assert.ok(stage);
    const savedFromInbox = await leads.setContactStatus(waCycle.area, waCycle.contact_id, stage.id, {
      leadId: cycleId, user: { email: advisor, area: waCycle.area, isMaster: true }, requestId: requestId(),
    });
    assert.equal(savedFromInbox.lead_status_id, stage.id);
    assert.equal((await bridge.get(cycleId)).stage, 'en_conversacion');
    assert.equal((await one.educacionOpportunity.findUniqueOrThrow({ where: { id: opportunity.id } })).stageSlug, 'en_conversacion');
    await assert.rejects(bridge.update(cycleId, { actorEmail: coordinator, stage: 'por_contactar' }), e => e.getStatus() === 403);
    await assert.rejects(bridge.update(cycleId, { actorEmail: advisor, stage: 'venta_exitosa' }), e => e.getStatus() === 400);
    await assert.rejects(bridge.update(cycleId, { actorEmail: advisor, advisorEmail: coordinator }), e => e.getStatus() === 403);

    const conversations = Object.assign(Object.create(ConversationsService.prototype), { prisma: wa, educationLeads: workflow });
    const coordinatorUser = { email: coordinator, area: waCycle.area, isMaster: true };
    const assignmentKey = requestId();
    const assignment = await conversations.assignConversation(coordinatorUser, conversation.id, assignee.id, assignmentKey);
    assert.equal(assignment.assigned_user_id, assignee.id);
    const storedAdvisor = assignee.email.toLowerCase();
    assert.equal((await bridge.get(cycleId)).advisorEmail, storedAdvisor);
    assert.equal((await workflow.getAttentionForContext({
      contactId: waCycle.contact_id, area: waCycle.area, conversationId: conversation.id, user: coordinatorUser,
    })).assigned_user_id, assignee.id);
    assert.deepEqual(await wa.conversations.findUnique({ where: { id: conversation.id } }), conversation);

    const command = { actorEmail: coordinator, advisorEmail: coordinator, canAssign: true };
    const key = requestId();
    await Promise.all([bridge.update(cycleId, command, key), bridge.update(cycleId, command, key)]);
    assert.equal(await one.educacionOwnershipChange.count({ where: { opportunityId: opportunity.id } }), 2);
    await assert.rejects(bridge.update(cycleId, { ...command, advisorEmail: advisor }, key), e => e.getStatus() === 409);
    const followup = new Date(Date.now() + 86_400_000).toISOString();
    await bridge.update(cycleId, { actorEmail: coordinator, stage: 'promesa_de_pago', followupAt: followup }, requestId());
    assert.equal((await bridge.get(cycleId)).nextActionType, 'consultar_pago');
    assert.equal((await bridge.get(cycleId)).followupAt, followup);
    await bridge.update(cycleId, { actorEmail: coordinator, stage: 'no_interesado' }, requestId());
    assert.ok((await bridge.get(cycleId)).closedAt);
    assert.equal((await bridge.get(cycleId)).followupAt, null);
    await assert.rejects(bridge.update(cycleId, { actorEmail: coordinator, stage: 'por_contactar' }), e => e.getStatus() === 409);

    // Prove even a legacy UPDATE cannot mutate the selected commercial row.
    await wa.education_lead_cycles.update({ where: { id: cycleId }, data: {
      lead_status_id: null, assigned_user_id: null, promise_at: new Date(), closed_at: new Date(),
    } });
    assert.deepEqual(await wa.education_lead_cycles.findUnique({ where: { id: cycleId } }), waCycle);
    await app.close();
    app = null;
    await assert.rejects(bridge.update(cycleId, { actorEmail: coordinator, stage: 'por_contactar' }), e => e.getStatus() === 503);
    assert.deepEqual(await wa.education_lead_cycles.findUnique({ where: { id: cycleId } }), waCycle);
    console.log('Piloto local OK: etapa y titular desde WA, token, reintento concurrente, fecha, cierre, Caja y WA intacto.');
  } finally {
    if (app) await app.close();
    try {
      if (marked) await wa.education_one_pilot_cycles.delete({ where: { cycle_id: cycleId } });
      if (opportunity) {
        await one.$transaction([
          one.educacionOpportunity.delete({ where: { id: opportunity.id } }),
          one.educacionOpportunity.update({ where: { id: original.id }, data: { waCycleId: cycleId, updatedAt: original.updatedAt } }),
          one.educacionChannelEvent.deleteMany({ where: { eventId: { in: receipts } } }),
        ]);
      }
    } finally {
      await Promise.all([one.$disconnect(), wa.$disconnect()]);
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
