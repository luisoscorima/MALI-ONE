import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionIntakeService } from './educacion-intake.service';

test('ciclo de sede de mali-whatsapp: el reparto y la cola solo lo dan a quien tiene la sede', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.host, '127.0.0.1:5433');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const ana = 'ana@example.test', nora = 'nora@example.test';
  const directory = { lineByCycle: async () => new Map(), advisorDirectory: async () => [
    { email: ana, role: 'asesor_comercial', programs: ['ca'] },
    { email: nora, role: 'asesor_comercial', programs: ['ca', 'norte'] },
  ] };
  const intake = new EducacionIntakeService(db as never, undefined, directory as never);
  const { opportunity } = await intake.ingestCapture({
    sourceChannel: 'widget', externalId: randomUUID(), category: 'ca', phone, waProgram: 'norte',
  });
  const read = () => db.educacionOpportunity.findUniqueOrThrow({ where: { id: opportunity.id } });
  const { personId } = await read();
  context.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  assert.equal((await read()).waProgram, 'norte');
  const scoped = db.$extends({ query: { educacionOpportunity: {
    findMany({ args, query }) {
      args.where = { ...args.where, personId };
      return query(args);
    },
  } } });
  const cycles = new EducacionCycleService(scoped as never, directory as never);
  const actor = { isCoordinator: true, actorEmail: 'coord@example.test' };
  await db.educacionOpportunity.update({ where: { id: opportunity.id }, data: { advisorEmail: null } });
  // Sin sede, «ana» ganaría el empate por correo.
  assert.equal((await cycles.distributeUnassigned({ ...actor, categoria: 'ca', modo: 'equitativo' })).assigned, 1);
  assert.equal((await read()).advisorEmail, nora);
  await assert.rejects(cycles.assignFromQueue({ ...actor, opportunityId: opportunity.id, advisorEmail: ana }), /sede/);
  assert.equal((await read()).advisorEmail, nora);
});

test('ciclo con conversación en Prospectia: el reparto y la cola solo lo dan a quien tiene cuenta allá', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.host, '127.0.0.1:5433');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const ana = 'ana@example.test', beto = 'beto@example.test';
  const directory = { lineByCycle: async () => new Map(), advisorDirectory: async () => [ana, beto].map(email => ({ email, role: 'asesor_comercial', programs: ['ep'] })) };
  const prospectia = { agentEmails: async () => new Set([beto]) };
  const intake = new EducacionIntakeService(db as never, undefined, directory as never);
  const { opportunity } = await intake.ingestCapture({ sourceChannel: 'widget', externalId: randomUUID(), category: 'ep', phone });
  const read = () => db.educacionOpportunity.findUniqueOrThrow({ where: { id: opportunity.id } });
  const { personId } = await read();
  context.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  const scoped = db.$extends({ query: { educacionOpportunity: {
    findMany({ args, query }) {
      args.where = { ...args.where, personId };
      return query(args);
    },
  } } });
  const cycles = new EducacionCycleService(scoped as never, directory as never, prospectia as never);
  const actor = { isCoordinator: true, actorEmail: 'coord@example.test' };
  await db.educacionOpportunity.update({ where: { id: opportunity.id }, data: { advisorEmail: null, prospectiaConversationId: randomInt(1e8, 2e9) } });
  // Sin la regla, «ana» ganaría el empate por correo.
  assert.equal((await cycles.distributeUnassigned({ ...actor, categoria: 'ep', modo: 'equitativo' })).assigned, 1);
  assert.equal((await read()).advisorEmail, beto);
  await assert.rejects(cycles.assignFromQueue({ ...actor, opportunityId: opportunity.id, advisorEmail: ana }), /Prospectia/);
  assert.equal((await read()).advisorEmail, beto);
});

test('redireccionamiento de mali-whatsapp: CA y EP de la misma persona quedan en ciclos aparte', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.host, '127.0.0.1:5433');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const intake = new EducacionIntakeService(db as never);
  const redirect = (category: 'ca' | 'general') => intake.ingestCapture({
    sourceChannel: 'wa_mirror', externalId: randomUUID(), category, phone, waCycleId: randomInt(1e8, 2e9),
    sourceLabel: 'redireccionamiento', payload: { channel: 'mali_one_link' },
  });
  const ep = await intake.ingestCapture({ sourceChannel: 'widget', externalId: randomUUID(), category: 'ep', phone });
  const { personId } = await db.educacionOpportunity.findUniqueOrThrow({ where: { id: ep.opportunity.id } });
  context.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  const ca = await redirect('ca');
  assert.notEqual(ca.opportunity.id, ep.opportunity.id);
  assert.equal((await db.educacionOpportunity.findUniqueOrThrow({ where: { id: ca.opportunity.id } })).category, 'ca');
  // Sin categoría (un solo ciclo abierto) sí se une: puede ser un cambio de número.
  await db.educacionOpportunity.update({ where: { id: ca.opportunity.id }, data: { closedAt: new Date() } });
  assert.equal((await redirect('general')).opportunity.id, ep.opportunity.id);
});
