import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';
import { EducacionCycleService } from './educacion-cycle.service';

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
    person: { create: { name: 'Prueba', lastName: 'Local', documentId: String(waCycleId), email: actorEmail, phone: '+51912345678' } },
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
