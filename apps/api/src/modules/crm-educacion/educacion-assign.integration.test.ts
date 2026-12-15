import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionIntakeService } from './educacion-intake.service';
import { EducacionLeadEntryService } from './educacion-lead-entry.service';

test('asignación por programa, continuidad histórica y reparto concurrente', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.host, '127.0.0.1:5433');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const directory = { advisorDirectory: async () => [
    { email: 'ana@example.test', role: 'asesor_comercial', programs: ['ca'] },
    { email: 'carlos@example.test', role: 'asesor_comercial', programs: ['ep'] },
    { email: 'pedro@example.test', role: 'asesor_comercial', all_programs: true },
  ] };
  const intake = new EducacionIntakeService(db as never, undefined, directory as never);
  const entry = new EducacionLeadEntryService(db as never, intake);
  const ana = 'ana@example.test', carlos = 'carlos@example.test', pedro = 'pedro@example.test';
  assert.equal((await entry.lookup(phone)).person, null);
  const ca = await entry.add({ phone, category: 'ca', channel: 'llamada' }, ana);
  const read = (id: string) => db.educacionOpportunity.findUniqueOrThrow({ where: { id } });
  const { personId } = await read(ca.opportunity_id);
  context.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  // Aislar el reparto a la persona de prueba, incluso si la copia contiene otros pendientes.
  const scoped = db.$extends({ query: { educacionOpportunity: {
    findMany({ args, query }) {
      args.where = { ...args.where, personId };
      return query(args);
    },
  } } });
  const cycles = new EducacionCycleService(scoped as never, directory as never);
  const ep = await entry.add({ phone, category: 'ep', channel: 'llamada' }, carlos);
  assert.equal(ep.action, 'new_cycle');
  const add = async (category: 'ca' | 'ep') => (await intake.ingestCapture({
    sourceChannel: 'widget', externalId: randomUUID(), category, phone, forceNewCycle: true,
  })).opportunity.id;
  const other = await add('ca');
  assert.equal((await read(other)).advisorEmail, ana);
  const actor = { isCoordinator: true, actorEmail: 'coord@example.test' };
  await cycles.assignFromQueue({ ...actor, opportunityId: other, advisorEmail: pedro });
  assert.equal((await read(ca.opportunity_id)).advisorEmail, pedro);
  assert.equal((await read(ep.opportunity_id)).advisorEmail, carlos);
  await db.educacionOpportunity.updateMany({ where: { personId, category: 'ca' }, data: { closedAt: new Date() } });
  const returned = await add('ca');
  assert.equal((await read(returned)).advisorEmail, pedro);
  const pending = await add('ca');
  await db.educacionOpportunity.update({ where: { id: pending }, data: { advisorEmail: null } });
  const distribute = () => cycles.distributeUnassigned({ ...actor, categoria: 'ca', modo: 'equitativo' });
  const [one, two] = await Promise.all([distribute(), distribute()]);
  assert.equal(one.assigned + two.assigned, 1);
  assert.equal((await read(pending)).advisorEmail, pedro);
  await cycles.assignFromQueue({ ...actor, opportunityId: pending, advisorEmail: ana });
  assert.equal((await read(returned)).advisorEmail, ana);
  assert.equal((await read(other)).advisorEmail, pedro);
  assert.equal((await read(ep.opportunity_id)).advisorEmail, carlos);
});
