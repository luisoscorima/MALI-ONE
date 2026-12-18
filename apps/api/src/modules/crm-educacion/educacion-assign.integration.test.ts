import { EducacionShiftService } from './educacion-shift.service';
import { EducacionWaStageSyncService } from './educacion-wa-stage-sync.service';
import { limaDayKey } from './educacion-stages';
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

test('toques de titular y cobertura, restitución sin mensaje y publicación a WA', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const owner = phone + '@example.test', cover = 'c' + owner;
  const waCycleId = Number(phone);
  const directory = { advisorDirectory: async () => [owner, cover].map(email => ({
    email, role: 'asesor_comercial', programs: ['ca'],
  })) };
  const intake = new EducacionIntakeService(db as never, undefined, directory as never);
  const entry = new EducacionLeadEntryService(db as never, intake);
  const input = { phone, category: 'ca', channel: 'llamada', course: 'Dibujo' } as const;
  const { opportunity_id: id } = await entry.add(input, owner);
  const { personId } = await db.educacionOpportunity.update({ where: { id }, data: { waCycleId } });
  context.after(async () => {
    await db.educacionAdvisorAvailability.deleteMany({ where: { advisorEmail: owner } });
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  const sent: string[] = [];
  const wa = { configured: true, setEducationCycleStage: async () => ({}),
    setEducationCycleAssignee: async (cycle: number, email: string) => {
      assert.equal(cycle, waCycleId); sent.push(email); return { changed: true };
    } };
  const shifts = new EducacionShiftService(db as never, directory as never, undefined, wa as never);
  const cycles = new EducacionCycleService(db as never);
  const sync = new EducacionWaStageSyncService(db as never, wa as never, directory as never);
  assert.equal((await entry.lookup(phone, cover)).cycles[0].can_touch, false);
  await assert.rejects(entry.add(input, cover), /titular/);
  await assert.rejects(cycles.registerFirstContact({ opportunityId: id, outcome: 'no_exchange', actorEmail: cover, requireOwner: true }), /titular/);
  assert.equal((await entry.add(input, owner)).action, 'touch');
  await db.educacionAdvisorAvailability.create({ data: {
    id: randomUUID(), advisorEmail: owner, dayKey: limaDayKey(), available: false,
  } });
  await shifts.ensureAbsenceCover(id);
  assert.equal((await cycles.summaryForWaCycle(waCycleId))?.cover_email, cover);
  assert.equal((await entry.lookup(phone, cover)).cycles[0].can_touch, true);
  assert.equal((await entry.add(input, cover)).action, 'touch');
  await db.educacionAdvisorAvailability.updateMany({ where: { advisorEmail: owner }, data: { available: true } });
  await assert.rejects(entry.add(input, cover), /titular/);
  await shifts.restoreAvailableOwners();
  await shifts.restoreAvailableOwners();
  await sync.publish(id);
  assert.deepEqual(sent, [cover, owner]);
  assert.equal((await cycles.summaryForWaCycle(waCycleId))?.cover_email, null);
  assert.equal(await db.educacionOwnershipChange.count({ where: { opportunityId: id, source: 'cover_absence' } }), 2);
});

test('asignar desde el chat: llegada unida a otro ciclo y ciclo cerrado por la migración', async context => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const phone = String(randomInt(900000000, 999999999));
  const first = Number(phone), joined = first + 1;
  const ana = 'ana@example.test', pedro = 'pedro@example.test';
  const waQueue = {
    advisorDirectory: async () => [ana, pedro].map(email => ({ email, role: 'asesor_comercial', programs: ['ca'] })),
    read: async () => ({ status: 'ok', rows: [{ id: joined, stage_slug: 'contactado' }] }),
  };
  const intake = new EducacionIntakeService(db as never, undefined, waQueue as never);
  const { opportunity_id: id } = await new EducacionLeadEntryService(db as never, intake)
    .add({ phone, category: 'ca', channel: 'llamada' }, ana);
  const { personId } = await db.educacionOpportunity.update({ where: { id }, data: { waCycleId: first } });
  context.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId } });
    await db.educacionPerson.delete({ where: { id: personId } });
    await db.$disconnect();
  });
  // Segunda línea, mismo programa: ONE unió la llegada y guardó solo el primer ciclo de mali-whatsapp.
  await db.educacionCapture.create({ data: {
    sourceChannel: 'wa_mirror', externalId: `educacion:inbound:${joined}`, personId, opportunityId: id,
    payload: { wa_cycle_id: joined },
  } });
  const cycles = new EducacionCycleService(db as never, waQueue as never);
  const coord = { advisorEmail: pedro, actorEmail: 'coord@example.test' };
  assert.equal((await cycles.summaryForWaCycle(joined))?.opportunity_id, id);
  await cycles.assignByWaCycleId({ ...coord, waCycleId: joined });
  assert.equal((await db.educacionOpportunity.findUniqueOrThrow({ where: { id } })).advisorEmail, pedro);

  const close = (stageChangeSource: string) => db.educacionOpportunity.update({ where: { id }, data: {
    stageSlug: 'inactividad', closeReason: 'inactividad', closedAt: new Date(), stageChangeActor: 'test', stageChangeSource,
  } });
  await close('migracion_inactividad');
  await assert.rejects(cycles.assignByWaCycleId({ ...coord, advisorEmail: ana, waCycleId: joined, claimOnly: true }), /coordinador/);
  await cycles.assignByWaCycleId({ ...coord, advisorEmail: ana, waCycleId: joined });
  const reopened = await db.educacionOpportunity.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([reopened.closedAt, reopened.stageSlug, reopened.advisorEmail], [null, 'contactado', ana]);

  await close('mali_one');
  await assert.rejects(cycles.assignByWaCycleId({ ...coord, waCycleId: joined }), /no se reabre/);
});
