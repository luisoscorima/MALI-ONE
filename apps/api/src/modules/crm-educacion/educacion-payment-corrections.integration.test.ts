import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PrismaClient, type Prisma } from '@prisma/client';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionCycleService } from './educacion-cycle.service';
import { EducacionSaleService } from './educacion-sale.service';
import { EducacionOpportunityService } from './prospectia/educacion-opportunity.service';

test('Caja conserva dos observaciones antes y después del cierre y permite corregir cada pago una vez', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const flow = new EducacionPaymentFlowService(db as never);
  const cycles = new EducacionCycleService(db as never);
  const waCycleId = randomInt(10000000, 90000000);
  const actorEmail = `asesor-${waCycleId}@example.test`;
  const course = await db.educacionCatalogCurso.create({ data: { nombre: 'Dibujo local' } });
  const opp = await db.educacionOpportunity.create({ data: {
    waCycleId, advisorEmail: actorEmail, channel: 'manual', category: 'ca', externalId: actorEmail,
    person: { create: { name: 'Prueba', lastName: 'Local', documentId: String(waCycleId), documentType: 'dni', gender: 'otro', email: actorEmail, phone: '+51912345678' } },
  } });
  const opportunityId = opp.id;
  t.after(async () => {
    await db.educacionPaymentProof.deleteMany({ where: { report: { opportunityId } } });
    await db.educacionSale.deleteMany({ where: { opportunityId } });
    await db.educacionOpportunity.delete({ where: { id: opportunityId } });
    await db.educacionPerson.delete({ where: { id: opp.personId } });
    await db.educacionCatalogCurso.delete({ where: { id: course.id } });
    await db.$disconnect();
  });
  const item = { catalogRef: 'curso:' + course.id, schedule: '10 am', sede: 'Lima' };
  const proofImage = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const base = { actorEmail, amountAgreed: 50, withoutTreasury: { method: 'yape' as const }, item };
  const first = await flow.reportFromWaCycle({ ...base, waCycleId, proofImage, transactionCode: 'WA01' });
  const second = await flow.reportPayment({ ...base, opportunityId, transactionCode: 'ONE2' });
  const third = await flow.reportPayment({ ...base, opportunityId, transactionCode: 'ONE3' });
  const observe = (reportId: string) => flow.observeByCaja({ actorEmail, opportunityId, reportId, note: 'Corregir código' });
  const confirm = (reportId: string) => flow.confirmByCaja({ actorEmail, item, reportId, saleId: first.sale_id,
    receiptNumber: 'B-' + reportId, paidAt: new Date(), provider: 'sin_operacion', amountApplied: 50 });
  await observe(first.report_id);
  await confirm(second.report_id);
  await observe(third.report_id);
  const queue = () => cycles.listQueue({ actorEmail, view: 'portfolio', bucket: 'pending' });
  assert.equal((await queue()).items[0]?.id, opportunityId);
  assert.equal((await cycles.getCycleDetail(opportunityId)).sale?.observed_reports.length, 2);
  const correct = (correctedFromId: string) => flow.reportPayment({ ...base, opportunityId, correctedFromId,
    transactionCode: 'OK-' + correctedFromId });
  const fixed = await correct(first.report_id);
  await assert.rejects(correct(first.report_id), /observado/);
  assert.equal((await flow.proof(fixed.report_id)).image, 'data:image/png;base64,' + proofImage);
  const row = (await flow.listCaja('pending')).items.find(r => r.report_id === fixed.report_id);
  assert.equal(row?.item?.schedule, '10 am');
  assert.equal(row?.has_proof, true);
  await confirm(fixed.report_id);
  assert.equal((await queue()).items[0]?.id, opportunityId);
  const last = await correct(third.report_id);
  await confirm(last.report_id);
  assert.equal((await queue()).items.length, 0);
  const detail = await cycles.getCycleDetail(opportunityId);
  assert.equal(detail.sale?.amount_applied, 150);
  assert.equal(detail.sale?.balance, 0);
  assert.equal(detail.sale?.status, 'won');
  assert.equal(await db.educacionPaymentReport.count({ where: { opportunityId, status: 'corrected' } }), 2);
});

test('Caja pagina todo el historial, filtra en hora de Lima y cuenta por estado', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const flow = new EducacionPaymentFlowService(db as never);
  const key = String(randomInt(10000000, 90000000));
  const opp = await db.educacionOpportunity.create({ data: {
    channel: 'manual', externalId: key, person: { create: { name: 'Contacto' } },
    beneficiary: { create: { name: 'Alumno', lastName: key, documentId: key } },
  } });
  const sale = await db.educacionSale.create({ data: { opportunityId: opp.id, amountAgreed: 210 } });
  t.after(async () => {
    await db.educacionSale.delete({ where: { id: sale.id } });
    await db.educacionOpportunity.delete({ where: { id: opp.id } });
    await db.educacionPerson.deleteMany({ where: { id: { in: [opp.personId, opp.beneficiaryPersonId!] } } });
    await db.$disconnect();
  });
  await db.educacionPaymentReport.createMany({ data: Array.from({ length: 210 }, (_, index) => ({
    saleId: sale.id, opportunityId: opp.id, amount: 1, reportedByEmail: 'test@example.test',
    status: ['pending', 'observed', 'confirmed'][index % 3], reportedTxnCode: 'TX' + key + '-' + index,
    createdAt: new Date(Date.parse('2026-12-16T05:00:00Z') + (index - 1) * 1000),
  })) });
  const last = await flow.listCaja('all', { q: 'alumno ' + key, limit: 100, page: 3 });
  assert.equal(last.items.length, 10);
  assert.deepEqual(last.counts, { all: 210, confirmed: 70, observed: 70, pending: 70 });
  // Sus pagos confirmados no tienen aplicación: lo revisa el coordinador, no Caja.
  assert.equal((await flow.reconciliation()).find(issue => issue.sale_id === sale.id)?.with_advisor, false);
  assert.equal(last.items.at(-1)?.reported_txn_code, 'TX' + key + '-0');
  const day = await flow.listCaja('observed', { q: key, from: '2026-12-16', to: '2026-12-16', page: 2, limit: 50 });
  assert.equal(day.counts.all, 209);
  assert.equal(day.items.length, 20);
  const code = await flow.listCaja('all', { q: 'tx' + key + '-0', to: '2026-12-15' });
  assert.equal(code.total, 1);
  await assert.rejects(flow.listCaja('all', { from: '2026-02-30' }), /inválida/);
});

test('La conciliación histórica recupera solo pagos comprobables, no duplica y lista el resto', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  t.after(() => db.$disconnect());
  const migration = readFileSync('prisma/migrations/20261216183000_educacion_caja_reconciliation/migration.sql', 'utf8');
  const key = `conc${randomInt(10000000, 90000000)}`;
  let wa = randomInt(100000000, 900000000);
  const rollback = new Error('rollback');
  // La migración recorre toda la base: se revierte para no tocar otros datos locales.
  await assert.rejects(db.$transaction(async tx => {
    const cycle = async (
      name: string,
      opp: Partial<Prisma.EducacionOpportunityUncheckedCreateInput>,
      sale?: Partial<Prisma.EducacionSaleUncheckedCreateInput>,
      receiptNumber?: string,
    ) => {
      const ids = { waCycleId: ++wa, waContactId: wa };
      const { id: personId } = await tx.educacionPerson.create({ data: { name } });
      const id = `${key}_${name}`;
      await tx.educacionOpportunity.create({ data: { id, personId, channel: 'manual', externalId: id, ...ids, ...opp } });
      if (sale) await tx.educacionSale.create({ data: { id, ...ids, amountAgreed: 300, ...sale } });
      if (receiptNumber) await tx.educacionPaymentApplication.create({ data: {
        id, saleId: id, provider: 'niubiz', providerPaymentId: id, transactionCode: id, amountApplied: 300,
        validatedByEmail: 'caja@example.test', receiptNumber,
      } });
    };
    const reported = { stageSlug: 'pago_reportado' };
    const closed = (closeReason: string) => ({ closedAt: new Date(), closeReason });
    const won = { status: 'won', billingStatus: 'boleteado', paymentStatus: 'pagado' };
    await cycle('abierta', reported, { reportedTxnCode: `${key}-1` });
    await cycle('inactiva', { ...reported, ...closed('inactividad') }, { reportedTxnCode: `${key}-2` });
    await cycle('otra_etapa', { stageSlug: 'evaluando' }, { reportedTxnCode: `${key}-3` });
    await cycle('otro_contacto', reported, { reportedTxnCode: `${key}-4`, waContactId: 1 });
    await cycle('sin_venta', { ...reported, paymentReviewPending: true });
    await cycle('boleteada', closed('venta_exitosa'), { ...won, opportunityId: `${key}_boleteada` }, 'B001-1');
    await cycle('solo_etapa', reported);

    await tx.$executeRawUnsafe(migration);
    await tx.$executeRawUnsafe(migration);

    const reports = await tx.educacionPaymentReport.findMany({
      where: { opportunityId: { startsWith: key } }, orderBy: { opportunityId: 'asc' },
      select: { opportunityId: true, status: true, applicationId: true },
    });
    assert.deepEqual(reports, [
      { opportunityId: `${key}_abierta`, status: 'pending', applicationId: null },
      { opportunityId: `${key}_boleteada`, status: 'confirmed', applicationId: `${key}_boleteada` },
    ]);
    const linked = await tx.educacionSale.findUniqueOrThrow({ where: { id: `${key}_abierta` }, include: { opportunity: true } });
    assert.equal(linked.opportunity?.paymentReviewPending, true);

    const flow = new EducacionPaymentFlowService(tx as never);
    const issues = new Map<string, string>();
    for (const item of await flow.reconciliation()) {
      if (item.opportunity_id?.startsWith(key)) issues.set(item.opportunity_id.slice(key.length + 1), item.reason);
    }
    assert.deepEqual([...issues.keys()].sort(), ['inactiva', 'otra_etapa', 'otro_contacto', 'sin_venta']);
    assert.match(issues.get('inactiva')!, /cerrado sin venta/);
    assert.match(issues.get('sin_venta')!, /Sin venta/);
    throw rollback;
  }, { timeout: 60_000 }), rollback);
});

test('Operación de otra persona, precio en cuotas, anulación de Caja y cierre con pago observado', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const flow = new EducacionPaymentFlowService(db as never);
  const sales = new EducacionSaleService(db as never);
  const opportunities = new EducacionOpportunityService(db as never);
  const key = String(randomInt(10000000, 90000000));
  const actorEmail = `asesor-${key}@example.test`;
  const course = await db.educacionCatalogCurso.create({ data: { nombre: 'Pintura local' } });
  const cycle = (n: number) => db.educacionOpportunity.create({ data: {
    advisorEmail: actorEmail, channel: 'manual', category: 'ca', externalId: `${key}-${n}`,
    person: { create: { name: 'Prueba', lastName: 'Local', documentId: `${key}${n}`, documentType: 'ce', gender: 'otro', email: `${n}${actorEmail}`, phone: '+51912345678' } },
  } });
  const [a, b] = [await cycle(1), await cycle(2)];
  const ids = [a.id, b.id];
  t.after(async () => {
    await db.educacionPaymentApplication.deleteMany({ where: { sale: { opportunityId: { in: ids } } } });
    await db.educacionSale.deleteMany({ where: { opportunityId: { in: ids } } });
    await db.educacionOpportunity.deleteMany({ where: { id: { in: ids } } });
    await db.educacionPerson.deleteMany({ where: { id: { in: [a.personId, b.personId] } } });
    await db.educacionCatalogCurso.delete({ where: { id: course.id } });
    await db.$disconnect();
  });
  const item = { catalogRef: 'curso:' + course.id, schedule: '10 am', sede: 'Lima' };
  const report = (opportunityId: string, code: string, amountAgreed: number, extra = {}) => flow.reportPayment({
    opportunityId, transactionCode: key + code, amountAgreed, actorEmail, item, withoutTreasury: { method: 'yape' }, ...extra });
  const read = (id: string) => db.educacionOpportunity.findUniqueOrThrow({ where: { id }, include: { sales: { include: { paymentReports: true } } } });

  const first = await report(a.id, 'A', 100, { priceTotal: 300 });
  await assert.rejects(report(b.id, 'A', 100), /otra persona/);
  assert.equal(Number((await read(a.id)).sales[0].amountAgreed), 300);
  const confirm = (receiptNumber: string) => flow.confirmByCaja({ actorEmail, item, reportId: first.report_id, saleId: first.sale_id,
    receiptNumber, paidAt: new Date(), provider: 'sin_operacion', amountApplied: 100 });
  await confirm('B' + key);
  assert.equal((await read(a.id)).stageSlug, 'venta_exitosa');

  const application = await db.educacionPaymentApplication.findFirstOrThrow({ where: { saleId: first.sale_id } });
  await sales.reverseApplication(application.id, { actorEmail, reason: 'Boleta equivocada' });
  await assert.rejects(sales.reverseApplication(application.id, { actorEmail }));
  const reopened = await read(a.id);
  assert.deepEqual([reopened.stageSlug, reopened.closedAt, reopened.paymentReviewPending, reopened.sales[0].status,
    reopened.sales[0].billingStatus, reopened.sales[0].paymentReports[0].status],
  ['pago_reportado', null, true, 'open', 'pending', 'pending']);
  await confirm('C' + key);
  assert.equal((await read(a.id)).sales[0].status, 'won');

  const observed = await report(b.id, 'B', 50);
  await flow.observeByCaja({ actorEmail, opportunityId: b.id, reportId: observed.report_id, note: 'No coincide' });
  await opportunities.patchCommercial(b.id, { observation: 'Ya hablé' }, { actorEmail, isCoordinator: false });
  assert.equal((await read(b.id)).nextActionType, 'observacion_caja');
  // Curso de interés: se cambia sin reportar pago y el anterior se conserva; cerrado el ciclo ya no.
  await opportunities.patchCommercial(b.id, { interestCourse: 'Ballet', interestSede: 'Surco' }, { actorEmail, isCoordinator: false });
  await opportunities.patchCommercial(b.id, { interestCourse: 'Guitarra' }, { actorEmail, isCoordinator: false });
  const interest = await read(b.id);
  assert.deepEqual([interest.interestCourse, interest.interestSede, (interest.interestOptions as object[]).at(-1)],
    ['Guitarra', 'Surco', { course: 'Ballet', sede: 'Surco' }]);
  await opportunities.patchCommercial(b.id, { stageSlug: 'no_interesado' }, { actorEmail, isCoordinator: false });
  await assert.rejects(opportunities.patchCommercial(b.id, { interestCourse: 'Canto' }, { actorEmail, isCoordinator: false }), /cerrado/);
  const closed = await read(b.id);
  assert.deepEqual([closed.closeReason, closed.sales[0].status, closed.sales[0].paymentReports[0].status],
    ['no_interesado', 'cancelled', 'discarded']);
});

test('El asesor confirma o descarta un pago que no cuadra, con el ciclo cerrado o abierto', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const flow = new EducacionPaymentFlowService(db as never);
  const key = `claro${randomInt(10000000, 90000000)}`;
  const actorEmail = `${key}@example.test`;
  let wa = randomInt(100000000, 900000000);
  const closed = { closedAt: new Date(), closeReason: 'inactividad', stageSlug: 'inactividad' };
  t.after(async () => {
    await db.educacionSale.deleteMany({ where: { id: { startsWith: key } } });
    await db.educacionOpportunity.deleteMany({ where: { id: { startsWith: key } } });
    await db.educacionPerson.deleteMany({ where: { name: key } });
    await db.$disconnect();
  });
  const make = async (name: string, opp: Partial<Prisma.EducacionOpportunityUncheckedCreateInput>, code: string | null, personId?: string) => {
    const id = `${key}_${name}`;
    const person = personId ?? (await db.educacionPerson.create({ data: { name: key } })).id;
    await db.educacionOpportunity.create({ data: {
      id, personId: person, channel: 'manual', externalId: id, category: 'ca', advisorEmail: actorEmail, waCycleId: ++wa, ...opp,
    } });
    // Como las ventas de mali-whatsapp: solo con el ciclo de WA, sin vínculo directo.
    if (code) await db.educacionSale.create({ data: { id, waCycleId: wa, amountAgreed: 890, reportedTxnCode: code } });
    return { id, personId: person };
  };
  const resolve = (id: string, paid: boolean, note?: string, actor = actorEmail) =>
    flow.resolveUnclear({ opportunityId: id, paid, note, actorEmail: actor, isCoordinator: false });
  const opp = (id: string) => db.educacionOpportunity.findUniqueOrThrow({ where: { id }, include: { sales: true, activities: true } });
  const unclear = async (id: string) => (await flow.reconciliation()).some(row => row.opportunity_id === id && row.with_advisor);

  const paid = await make('pago', closed, `${key}-1`);
  assert.equal(await unclear(paid.id), true);
  await assert.rejects(resolve(paid.id, true, undefined, 'otro@example.test'), /Solo el asesor/);
  await assert.rejects(resolve(paid.id, false), /motivo/);
  assert.equal((await resolve(paid.id, true)).reopened, true);
  const reopened = await opp(paid.id);
  assert.equal(reopened.closedAt, null);
  assert.equal(reopened.stageSlug, 'promesa_de_compra');
  assert.equal(reopened.sales.length, 1);
  assert.deepEqual(reopened.activities.map(row => row.notes), [`El cliente sí pagó · operación ${key}-1 · S/ 890.00`]);
  assert.equal(await unclear(paid.id), true); // sigue pendiente hasta reportarlo a Caja

  const other = await make('repetido', closed, `${key}-2`, paid.personId);
  await assert.rejects(resolve(other.id, true), /otro ciclo abierto/);
  await resolve(other.id, false, 'Se reportó en el otro ciclo');
  assert.equal((await db.educacionSale.findUniqueOrThrow({ where: { id: other.id } })).status, 'cancelled');
  assert.ok((await opp(other.id)).closedAt);
  assert.match((await opp(other.id)).activities.map(row => row.notes).join(), /Pago descartado.*890/);
  assert.equal(await unclear(other.id), false);
  await assert.rejects(resolve(other.id, false, 'otra vez'), /ya no está por confirmar/);

  // «Cerrar ciclos» en la bandeja de conflictos: lo hace coordinación, no el asesor.
  const idle = await make('inactivo', {}, null);
  const close = (isCoordinator: boolean) => new EducacionOpportunityService(db as never)
    .patchCommercial(idle.id, { stageSlug: 'inactividad', close: true, note: 'Ciclo antiguo' }, { actorEmail, isCoordinator });
  await assert.rejects(close(false), /automática/);
  await close(true);
  assert.equal((await opp(idle.id)).closeReason, 'inactividad');

  const open = await make('abierto', { stageSlug: 'pago_reportado', paymentReviewPending: true }, `${key}-3`);
  await resolve(open.id, false, 'No depositó');
  const after = await opp(open.id);
  assert.deepEqual([after.stageSlug, after.paymentReviewPending, after.sales[0]?.status, after.sales[0]?.reportedTxnCode],
    ['promesa_de_compra', false, 'open', null]);
  assert.deepEqual(after.activities.map(row => row.notes), [`Pago descartado · operación ${key}-3 · S/ 890.00 · No depositó`]);
  assert.equal(await unclear(open.id), false);
});
