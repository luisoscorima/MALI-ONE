import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionFamilyService } from './educacion-family.service';
import { EducacionSaleService } from './educacion-sale.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';
import { EducacionIntakeService, type IntakeCaptureInput } from './educacion-intake.service';

/**
 * Postgres real (copia de pruebas):
 * CRM_IMPORT_ONE_URL=postgresql://mali:mali@127.0.0.1:5433/mali_one_crm_test
 */
test('familia: papá y mamá escriben desde números distintos y matriculan a los mismos hijos', async (context) => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const prisma = new PrismaClient({ datasources: { db: { url: url.href } } });
  const intake = new EducacionIntakeService(prisma as never);
  const families = new EducacionFamilyService(prisma as never);
  const run = randomInt(10_000_000, 89_999_999);
  const people = new Set<string>();
  let seq = 0;
  const capture = async (input: Omit<IntakeCaptureInput, 'sourceChannel' | 'externalId'>) => {
    const { opportunity } = await intake.ingestCapture({
      sourceChannel: 'widget', externalId: `family-test-${run}-${++seq}`, category: 'general', forceNewCycle: true, ...input,
    });
    people.add(opportunity.person.id);
    if (opportunity.beneficiary?.id) people.add(opportunity.beneficiary.id);
    return opportunity;
  };
  context.after(async () => {
    const ids = [...people];
    await prisma.educacionPaymentPool.deleteMany({ where: { transactionCode: 'FAM-' + run } });
    await prisma.educacionSale.deleteMany({ where: { reportedTxnCode: 'FAM-' + run } });
    await prisma.educacionCapture.deleteMany({ where: { personId: { in: ids }, sourceLabel: 'ciclo_adicional' } });
    await prisma.educacionOpportunity.deleteMany({ where: { OR: [{ personId: { in: ids } }, { beneficiaryPersonId: { in: ids } }] } });
    await prisma.educacionCapture.deleteMany({ where: { externalId: { startsWith: `family-test-${run}` } } });
    await prisma.educacionPersonMatchReview.deleteMany({ where: { candidatePersonId: { in: ids } } });
    await prisma.educacionFamilyChange.deleteMany({ where: { personId: { in: ids } } });
    await prisma.educacionPerson.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });
  const familyOf = async (id: string) => (await prisma.educacionPerson.findUniqueOrThrow({ where: { id } })).familyId;

  // Mes 1: el papá escribe desde su número por sus dos hijos (un ciclo por hijo).
  const lucia1 = await capture({ name: 'Papá', phone: `9${run}`, interestCourse: 'Pintura',
    beneficiary: { name: 'Lucía', documentId: `L${run}` } });
  const mateo1 = await capture({ phone: `9${run}`, interestCourse: 'Cerámica',
    beneficiary: { name: 'Mateo', documentId: `M${run}` } });
  const papa = lucia1.person.id;
  const lucia = lucia1.beneficiary!.id;
  const mateo = mateo1.beneficiary!.id;
  assert.equal(mateo1.person.id, papa);
  const familia = await familyOf(papa);
  assert.ok(familia);
  assert.equal(await familyOf(lucia), familia);
  assert.equal(await familyOf(mateo), familia);

  // Mes 2: la mamá escribe desde otro número. Antes tenía su propia familia con un sobrino.
  const sobrino = await capture({ name: 'Mamá', phone: `9${run + 1}`, beneficiary: { name: 'Pedro', documentId: `P${run}` } });
  const mama = sobrino.person.id;
  assert.notEqual(await familyOf(mama), familia);
  // Registra a Lucía al entrar (mismo DNI) y a Mateo desde la ficha del ciclo.
  const lucia2 = await capture({ phone: `+51 9${run + 1}`, interestCourse: 'Dibujo', beneficiary: { name: 'Lucia', documentId: `l${run}` } });
  assert.equal(lucia2.person.id, mama);
  assert.equal(lucia2.beneficiary?.id, lucia, 'mismo DNI = misma participante');
  const mateo2 = await capture({ phone: `9${run + 1}`, interestCourse: 'Escultura' });
  const repetido = { name: 'Otro', documentId: `m${run}` };
  await assert.rejects(families.setParticipant(mateo2.id, { person: repetido }, 'asesor@example.test'), /Ya existe una ficha.*Mateo/);
  await families.setParticipant(mateo2.id, { person: { ...repetido, useExisting: true } }, 'asesor@example.test');
  assert.equal((await prisma.educacionPerson.findUniqueOrThrow({ where: { id: mateo } })).name, 'Mateo', 'no pisa la ficha');
  await assert.rejects(new EducacionOpportunityService(prisma as never).patchPerson(papa, { documentId: `m${run}` }), /ya es de Mateo/);
  assert.equal((await prisma.educacionOpportunity.findUniqueOrThrow({ where: { id: mateo2.id } })).beneficiaryPersonId, mateo);

  // Una sola familia: papá, mamá, Lucía, Mateo y también Pedro (venía con la familia de la mamá).
  for (const id of [papa, mama, lucia, mateo, sobrino.beneficiary!.id]) assert.equal(await familyOf(id), familia);
  assert.ok(await prisma.educacionFamilyChange.count({ where: { familyId: familia!, personId: mama, source: 'participante' } }));

  // Trazabilidad: los dos meses de Lucía, cada uno con quién escribió.
  const view = await families.family(lucia);
  assert.equal(view.members.length, 5);
  const ciclosLucia = view.cycles.filter((row) => row.participant.id === lucia);
  assert.deepEqual(ciclosLucia.map((row) => row.contact.id).sort(), [mama, papa].sort());
  assert.deepEqual(ciclosLucia.map((row) => row.interest_course).sort(), ['Dibujo', 'Pintura']);

  // Titular: el primer contacto (papá), aunque después escribió la mamá. Los hijos son participantes, no contactos.
  const byId = new Map(view.members.map((row) => [row.id, row]));
  assert.equal(byId.get(papa)?.titular, true);
  assert.equal(byId.get(mama)?.titular, false);
  assert.equal(byId.get(mama)?.is_contact, true);
  assert.equal(byId.get(lucia)?.is_contact, false);
  // El papá escribe desde otro celular suyo (lo reconoce por su correo): queda como «otro número» de él, no de la familia.
  await prisma.educacionPerson.update({ where: { id: papa }, data: { email: `papa${run}@example.test` } });
  await capture({ email: `papa${run}@example.test`, phone: `9${run + 3}` });
  assert.deepEqual((await families.family(papa)).members.find((row) => row.id === papa)?.other_phones, [`9${run + 3}`]);

  // Manual: unir a la abuela (sin DNI) y quitarla si fue un error.
  const abuela = (await capture({ name: 'Abuela', phone: `9${run + 2}` })).person.id;
  await families.joinManual(lucia, abuela, 'coordinador@example.test');
  assert.equal(await familyOf(abuela), familia);
  await families.leave(abuela, 'coordinador@example.test');
  assert.equal(await familyOf(abuela), null);
  // Quien pregunta para sí mismo no tiene familia: su ficha es solo él.
  const sola = await families.family(abuela);
  assert.equal(sola.family_id, null);
  assert.deepEqual(sola.members.map((row) => [row.id, row.titular]), [[abuela, true]]);
  assert.equal((await families.family(lucia)).members.length, 5);

  // «El mismo contacto» deja al ciclo sin participante aparte; un ciclo cerrado ya no se cambia.
  await families.setParticipant(mateo2.id, { sameAsContact: true }, 'asesor@example.test');
  assert.equal((await prisma.educacionOpportunity.findUniqueOrThrow({ where: { id: mateo2.id } })).beneficiaryPersonId, null);
  await prisma.educacionOpportunity.update({ where: { id: mateo2.id }, data: { closedAt: new Date() } });
  await assert.rejects(families.setParticipant(mateo2.id, { personId: mateo }, 'asesor@example.test'), /cerrado/);

  await families.setRole(papa, lucia, 'Hija');
  assert.equal((await families.family(papa)).members.find(m => m.id === lucia)?.family_role, 'Hija');
  await assert.rejects(families.setRole(papa, abuela, 'Madre'), /no pertenece/);
  await prisma.educacionPerson.update({ where: { id: papa }, data: { email: 'papa' + run + '@example.test' } });
  await prisma.educacionPerson.updateMany({ where: { id: { in: [lucia, mateo] } }, data: { lastName: 'Prueba', documentType: 'ce', gender: 'otro' } });
  const add = (memberId: string) => intake.openAdditionalCycle({ personId: papa, memberId, category: 'general', interestCourse: 'Arte' });
  await assert.rejects(add(abuela), /no pertenece/);
  const first = (await add(lucia)).opportunity;
  const second = (await add(mateo)).opportunity;
  assert.equal(first.person.id, papa);
  assert.equal(first.beneficiary?.id, lucia);
  assert.equal(second.beneficiary?.id, mateo);
  const payments = new EducacionPaymentFlowService(prisma as never);
  const report = { contactId: papa, actorEmail: 'asesor@example.test', coordinator: true, code: 'FAM-' + run, total: 750,
    shares: [{ cycleId: first.id, participantId: lucia, amount: 350 }, { cycleId: second.id, participantId: mateo, amount: 400 }] };
  await assert.rejects(payments.reportFamily({ ...report, total: 700 }), /reparto/);
  await assert.rejects(payments.reportFamily({ ...report, shares: [report.shares[0], { ...report.shares[1], participantId: lucia }] }), /participante cambió/);
  assert.equal(await prisma.educacionSale.count({ where: { reportedTxnCode: report.code } }), 0);
  const pool = await payments.reportFamily(report);
  await assert.rejects(payments.reportFamily(report), /Ya se reportó/);
  const rows = await prisma.educacionPaymentAllocation.findMany({ where: { poolId: pool.id }, orderBy: { amount: 'asc' } });
  assert.deepEqual(rows.map(a => [Number(a.amount), a.confirmedByCaja]), [[350, false], [400, false]]);
  await assert.rejects(families.setParticipant(first.id, { personId: mateo }, report.actorEmail), /revisando/);

  // Buscar para unir: teléfono escrito de otra forma, DNI o nombre.
  assert.ok((await families.search(`+51 9${run + 2}`)).some((row) => row.id === abuela));
  assert.ok((await families.search(`l${run}`)).some((row) => row.id === lucia));
});

test('un solo pago para varios alumnos: cada uno lleva su curso a Caja y comparten operación y comprobante', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const intake = new EducacionIntakeService(db as never);
  const flow = new EducacionPaymentFlowService(db as never);
  const sales = new EducacionSaleService(db as never);
  const run = randomInt(10000000, 90000000);
  const actorEmail = `varios-${run}@example.test`;
  const people: string[] = [];
  const courses = await Promise.all(['Dibujo', 'Pintura'].map(nombre => db.educacionCatalogCurso.create({ data: { nombre: `${nombre} ${run}` } })));
  t.after(async () => {
    await db.educacionPaymentPool.deleteMany({ where: { reportedByEmail: actorEmail } });
    await db.educacionSale.deleteMany({ where: { opportunity: { personId: { in: people } } } });
    await db.educacionOpportunity.deleteMany({ where: { personId: { in: people } } });
    await db.educacionPerson.deleteMany({ where: { id: { in: people } } });
    await db.educacionCatalogCurso.deleteMany({ where: { id: { in: courses.map(course => course.id) } } });
    await db.mercadoPagoPayment.deleteMany({ where: { paymentId: `MP${run}` } });
    await db.treasurySource.deleteMany({ where: { name: `Prueba ${run}` } });
    await db.$disconnect();
  });
  const data = (n: number) => ({ lastName: 'Prueba', documentId: `${run}${n}`, documentType: 'ce', gender: 'otro',
    email: `a${n}-${run}@example.test`, phone: '+51912345678' });
  const contact = await db.educacionPerson.create({ data: { name: 'Marta', ...data(1) } });
  people.push(contact.id);
  // Marta estudia y, en el mismo pago, agrega a Lucía, que todavía no existe.
  const own = (await intake.openAdditionalCycle({ personId: contact.id, category: 'ca' })).opportunity;
  const child = (await intake.openAdditionalCycle({ personId: contact.id, category: 'ca',
    beneficiary: { name: 'Lucía', lastName: 'Prueba', documentId: `${run}2` } })).opportunity;
  const lucia = child.beneficiary!.id;
  people.push(lucia);
  await db.educacionPerson.update({ where: { id: lucia }, data: data(2) });
  const item = (index: number) => ({ catalogRef: `curso:${courses[index].id}`, schedule: '10 am', sede: 'Lima' });
  const report = (code: string, extra: object = {}) => flow.reportFamily({
    contactId: contact.id, actorEmail, coordinator: true, code, total: 300, cajaNote: 'Una sola boleta',
    receipt: { type: 'factura', ruc: '20100047218', name: 'Empresa SAC' },
    shares: [{ cycleId: own.id, participantId: contact.id, amount: 100, priceTotal: 250, item: item(0) },
      { cycleId: child.id, participantId: lucia, amount: 200, lines: [{ item: item(1) }] }], ...extra });
  const caja = async () => (await flow.listCaja('pending')).items.filter(row => row.person.id === contact.id)
    .sort((a, b) => a.report_amount - b.report_amount);
  const confirm = (row: Awaited<ReturnType<typeof caja>>[number], extra: object = {}) => flow.confirmByCaja({
    saleId: row.sale_id, reportId: row.report_id, provider: 'sin_operacion', amountApplied: row.report_amount,
    receiptNumber: `F001-${run}`, paidAt: new Date(), item: { catalogRef: row.item!.catalog_ref!, schedule: '10 am', sede: 'Lima' }, actorEmail, ...extra });

  // Si falla un alumno no queda nada a medias.
  await assert.rejects(report(`Y${run}`, { shares: [
    { cycleId: own.id, participantId: contact.id, amount: 100, item: item(0) },
    { cycleId: child.id, participantId: lucia, amount: 200, item: { catalogRef: item(1).catalogRef } }] }), /horario/);
  assert.equal((await caja()).length, 0);

  // Yape que no está en Tesorería.
  await report(`Y${run}`, { withoutTreasury: { method: 'yape' } });
  const [marta, hija] = await caja();
  assert.deepEqual([marta, hija].map(row => [row.item?.label, row.report_amount, row.family_share?.total, row.invoice_ruc, row.caja_note]), [
    [`Dibujo ${run}`, 100, 300, '20100047218', 'Una sola boleta'], [`Pintura ${run}`, 200, 300, '20100047218', 'Una sola boleta']]);
  assert.equal(marta.amount_agreed, 250, 'el precio total de quien paga en partes');
  await assert.rejects(confirm(marta, { amountApplied: 90 }), /reparto/);
  await confirm(marta);
  // La segunda matrícula acepta la misma factura.
  await confirm(hija);
  const applied = await db.educacionPaymentApplication.findMany({ where: { sale: { opportunity: { personId: contact.id } } } });
  assert.equal(new Set(applied.map(row => row.providerPaymentId)).size, 1);
  assert.equal((await db.educacionOpportunity.findUniqueOrThrow({ where: { id: child.id } })).closeReason, 'venta_exitosa');

  // Reportado con el número de pago de Mercado Pago, cuando la operación también tiene referencia externa.
  const again = async (memberId: string, index: number) => ({ cycleId: (await intake.openAdditionalCycle({
    personId: contact.id, memberId, category: 'ca' })).opportunity.id, participantId: memberId, amount: 150, item: item(index) });
  const shares = [await again(contact.id, 0), await again(lucia, 1)];
  const source = await db.treasurySource.create({ data: { provider: 'mercadopago', name: `Prueba ${run}`, legalEntity: 'MALI' } });
  const mp = await db.mercadoPagoPayment.create({ data: { sourceId: source.id, paymentId: `MP${run}`, externalReference: `REF${run}`, status: 'approved',
    currency: 'PEN', grossAmount: 300, createdAtMp: new Date(), lastUpdatedAtMp: new Date() } });
  const pool = await report(`MP${run}`, { shares });
  const viaMp = { provider: 'mercadopago' as const, providerPaymentId: mp.id, receiptNumber: `F002-${run}` };
  const rows = await caja();
  for (const row of rows) await confirm(row, viaMp);
  const confirmed = () => db.educacionPaymentAllocation.count({ where: { poolId: pool.id, confirmedByCaja: true } });
  assert.equal(await confirmed(), 2);
  // Anular uno libera solo su parte y se puede volver a validar.
  const undo = await db.educacionPaymentApplication.findFirstOrThrow({ where: { saleId: rows[0].sale_id } });
  await sales.reverseApplication(undo.id, { actorEmail, reason: 'prueba' });
  assert.equal(await confirmed(), 1);
  await confirm(rows[0], viaMp);
  assert.equal(await confirmed(), 2);
});
