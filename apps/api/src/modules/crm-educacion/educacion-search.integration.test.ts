import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { AnuraIngestService } from './anura/anura-ingest.service';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionFamilyService } from './educacion-family.service';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';

test('los buscadores del CRM encuentran por nombre, DNI, teléfono, correo, alumno, curso y sede', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const tag = randomInt(10000000, 69999999); // no empieza en 7: el DNI no queda dentro del teléfono
  const phone = `9${tag}`, extra = `8${tag}`, dni = `7${String(tag).slice(1)}`;
  const advisor = `busca-${tag}@example.test`;
  t.after(async () => {
    await db.educacionCrmActivity.deleteMany({ where: { externalRef: { in: [`c-${tag}`, `d-${tag}`] } } });
    await db.educacionPaymentReport.deleteMany({ where: { reportedTxnCode: `TX${tag}` } });
    await db.educacionSale.deleteMany({ where: { reportedTxnCode: `TX${tag}` } });
    await db.educacionPerson.deleteMany({ where: { name: { in: [`Rosa${tag}`, `Nilo${tag}`] } } });
    await db.$disconnect();
  });
  const contact = await db.educacionPerson.create({ data: {
    name: `Rosa${tag}`, lastName: 'Quispe', phone: `+51${phone}`, phones: [`+51 ${extra}`], email: `rosa-${tag}@example.test`,
  } });
  const student = await db.educacionPerson.create({ data: { name: `Nilo${tag}`, lastName: 'Huamán', documentId: dni } });
  const data = { personId: contact.id, channel: 'prospectia', category: 'ca', advisorEmail: advisor, stageSlug: 'pago_reportado' };
  const cycle = await db.educacionOpportunity.create({ data: {
    ...data, externalId: `a-${tag}`, beneficiaryPersonId: student.id, interestCourse: `Grabado ${tag}`, interestSede: 'Surco',
    sales: { create: { amountAgreed: 100, reportedTxnCode: `TX${tag}`, items: { create: { label: `Xilografía ${tag}`, amount: 100 } } } },
  }, include: { sales: true } });
  // Otro ciclo del mismo contacto, sin alumno y de otro curso.
  const other = await db.educacionOpportunity.create({ data: { ...data, externalId: `b-${tag}`, interestCourse: 'Pintura', closedAt: new Date() } });
  await db.educacionPaymentReport.create({ data: {
    saleId: cycle.sales[0].id, opportunityId: cycle.id, amount: 100, reportedTxnCode: `TX${tag}`, status: 'pending', reportedByEmail: advisor,
  } });
  const call = await db.educacionCrmActivity.create({ data: {
    opportunityId: cycle.id, channel: 'call', result: 'reached', occurredAt: new Date(), externalSystem: 'anura', externalRef: `c-${tag}`,
    notes: `103 → +51${phone} · Karol-103 · 5s`,
  } });
  const loose = await db.educacionCrmActivity.create({ data: {
    channel: 'call', result: 'no_answer', occurredAt: new Date(), externalSystem: 'anura', externalRef: `d-${tag}`,
    notes: `103 → +51${phone} · Karol-103 · 0s`,
  } });

  const queue = new EducacionCycleService(db as never);
  const caja = new EducacionPaymentFlowService(db as never);
  const calls = new AnuraIngestService({} as never, db as never, { configured: false } as never);
  const native = new EducacionOpportunityService(db as never);
  const family = new EducacionFamilyService(db as never);
  const spaced = `+51 ${phone.slice(0, 3)} ${phone.slice(3, 6)}-${phone.slice(6)}`;
  // De la persona: la cola trae todos los ciclos del contacto; las demás listas, solo los que coinciden.
  for (const [q, both] of [
    [`rosa${tag} quispe`, true], [`Quispe Rosa${tag}`, true], [spaced, true], [phone, true], [extra, true],
    [`rosa-${tag}@example.test`, true], [`nilo${tag}`, false], [dni, false], [`grabado ${tag}`, false],
    [`rosa${tag} grabado`, false], [`xilografía ${tag}`, false], [`XILOGRAFIA ${tag}`, false], [`huaman ${dni}`, false], [`huamán nilo${tag}`, false], [`tx${tag}`, false], [`rosa${tag} surco`, false],
  ] as const) {
    const found = (await queue.listQueue({ view: 'all_cycles', isCoordinator: true, query: q })).items.map(item => item.id);
    const student = q === dni || q.includes('nilo') || q.includes(dni);
    assert.deepEqual(found.sort(), (both || student ? [cycle.id, other.id] : [cycle.id]).sort(), `cola: ${q}`);
    assert.deepEqual((await native.list({ q })).items.map(item => item.id).sort(), (both ? [cycle.id, other.id] : [cycle.id]).sort(), `captaciones: ${q}`);
    assert.deepEqual((await caja.listCaja('pending', { q })).items.map(item => item.opportunity_id), [cycle.id], `caja: ${q}`);
    // La llamada sin ciclo se reconoce por el número de la persona.
    assert.deepEqual((await calls.listRecent({ q })).items.map(item => item.id).sort(), [call.id, loose.id].sort(), `llamadas: ${q}`);
  }
  assert.equal((await queue.listQueue({ view: 'all_cycles', isCoordinator: true, query: `rosa${tag} escultura` })).total, 0);
  assert.equal((await calls.listRecent({ q: `rosa${tag} escultura` })).total, 0);
  for (const q of [spaced, extra, `rosa-${tag}@example.test`, `quispe rosa${tag}`]) {
    assert.deepEqual((await family.search(q)).map(row => row.id), [contact.id], `familia: ${q}`);
  }
  assert.deepEqual((await family.search(dni)).map(row => row.id), [student.id]);
  // La búsqueda no amplía la cartera del asesor.
  assert.equal((await queue.listQueue({ view: 'portfolio', actorEmail: 'otro@example.test', query: `rosa${tag}` })).total, 0);
});
