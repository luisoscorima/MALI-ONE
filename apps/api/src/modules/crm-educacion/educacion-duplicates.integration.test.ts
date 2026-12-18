import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionDuplicatesService } from './educacion-duplicates.service';
import { EducacionFamilyService } from './educacion-family.service';
import { EducacionIntakeService, type IntakeCaptureInput } from './educacion-intake.service';
import { EducacionPaymentFlowService } from './educacion-payment-flow.service';

/** CRM_IMPORT_ONE_URL=postgresql://mali:mali@127.0.0.1:5433/mali_one_crm_test */
test('fichas repetidas: un papá que escribe por dos líneas queda en una sola ficha cuando el coordinador decide', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const run = randomInt(10_000_000, 89_999_999);
  const [blanca, sur] = [`blanca${run}@example.test`, `sur${run}@example.test`];
  const queue = { invalidate: () => undefined, readLast: async () => ({ rows: [{ id: run + 1, conversation_id: 701 }] }), lineByCycle: async () => new Map(), advisorDirectory: async () => [
    { email: blanca, role: 'asesor_comercial', programs: ['ca'] }, { email: sur, role: 'asesor_comercial', programs: ['ca', 'sur'] },
  ] };
  const intake = new EducacionIntakeService(db as never);
  const families = new EducacionFamilyService(db as never);
  const flow = new EducacionPaymentFlowService(db as never);
  const duplicates = new EducacionDuplicatesService(db as never, queue as never);
  const people = new Set<string>();
  let seq = 0;
  const capture = async (input: Partial<IntakeCaptureInput>) => {
    const { opportunity } = await intake.ingestCapture({
      sourceChannel: 'widget', externalId: `dup-${run}-${++seq}`, category: 'ca', ...input } as IntakeCaptureInput);
    people.add(opportunity.person.id);
    return opportunity;
  };
  t.after(async () => {
    const ids = [...people];
    const families = (await db.educacionPerson.findMany({ where: { id: { in: ids } }, select: { familyId: true } })).flatMap(row => row.familyId ?? []);
    await db.educacionSale.deleteMany({ where: { opportunity: { personId: { in: ids } } } });
    await db.educacionCapture.deleteMany({ where: { externalId: { startsWith: `dup-${run}-` } } });
    await db.educacionOpportunity.deleteMany({ where: { personId: { in: ids } } });
    await db.educacionPersonMatchReview.deleteMany({ where: { candidatePersonId: { in: ids } } });
    await db.educacionFamilyChange.deleteMany({ where: { OR: [{ personId: { in: ids } }, { familyId: { in: families } }] } });
    await db.educacionPerson.deleteMany({ where: { OR: [{ id: { in: ids } }, { familyId: { in: families } }] } });
    await db.$disconnect();
  });
  const phone = `+519${run}`;
  const mail = `jorge${run}@example.test`;
  const actorEmail = 'coordinador@example.test';

  const first = await capture({ name: 'Jorge Luis', lastName: 'Prueba', phone, email: mail, waContactId: run });
  const second = await capture({ name: 'Jorge Perfil', waUserId: `PE.${run}`, waContactId: run + 1, waCycleId: run, waProgram: 'sur' });
  const [keep, other] = [first.person.id, second.person.id];
  assert.notEqual(keep, other, 'sin teléfono ni correo llega como otra persona');
  await db.educacionOpportunity.update({ where: { id: first.id }, data: { advisorEmail: blanca, waCycleId: run + 1 } });
  await db.educacionOpportunity.update({ where: { id: second.id }, data: { advisorEmail: sur } });
  const { participant_id: child } = await families.setParticipant(second.id, { person: {
    name: 'Ricardo', lastName: 'Prueba', documentId: `D${run}`, documentType: 'ce', gender: 'masculino' } }, sur);
  people.add(child);
  const mine = async () => (await duplicates.list()).filter(item => item.persons.some(row => people.has(row.id)));
  assert.equal((await mine()).length, 0);

  // La asesora completa el celular del papá: ahí ONE nota que es la misma persona. El hijo con esos datos no cuenta.
  await db.educacionPerson.update({ where: { id: other }, data: { phone: `9${run}`, email: mail } });
  await db.educacionPerson.update({ where: { id: child }, data: { phone, email: mail } });
  // Cada ficha enlaza a sus chats: el guardado en la llegada, el de la cola de WhatsApp y el de Prospectia.
  await db.educacionConversation.create({ data: { opportunityId: second.id, system: 'mali_whatsapp', channel: 'whatsapp', externalId: '702' } });
  await db.educacionOpportunity.update({ where: { id: second.id }, data: { prospectiaConversationId: run } });
  const [item] = await mine();
  assert.deepEqual(item.persons.map(row => row.conversations.map(chat => [chat.kind, chat.url?.split('/').at(-1)])),
    [[['whatsapp', '701']], [['whatsapp', '702'], ['prospectia', String(run)]]]);
  assert.equal((await mine()).length, 1);
  assert.deepEqual(item.shared, ['teléfono', 'correo']);
  assert.deepEqual(item.persons.map(row => row.id), [keep, other]);
  assert.deepEqual(item.persons[1].cycles[0].eligible, [sur], 'la línea de zona exige su sede');

  // Un familiar con el mismo teléfono y otro documento es otra persona: no se avisa.
  await db.educacionPerson.updateMany({ where: { id: keep }, data: { documentId: `K${run}` } });
  await db.educacionPerson.updateMany({ where: { id: other }, data: { documentId: `O${run}` } });
  assert.equal((await mine()).length, 0);
  assert.deepEqual((await families.family(other)).duplicates, []);
  await db.educacionPerson.updateMany({ where: { id: { in: [keep, other] } }, data: { documentId: null } });
  await db.educacionPerson.update({ where: { id: other }, data: { documentId: `O${run}`, documentType: 'ce', gender: 'otro', lastName: 'Perfil' } });

  const pay = (opportunityId: string, code: string) => flow.reportPayment({
    opportunityId, amountAgreed: 360, transactionCode: code, withoutTreasury: { method: 'efectivo' }, actorEmail: sur });
  await assert.rejects(pay(second.id, `OP${run}`), /otra ficha \(Jorge Luis Prueba\).*blanca/);

  // «Son personas distintas» deja de avisar y permite el pago; después se puede unir igual.
  await duplicates.dismiss(other, keep, actorEmail);
  assert.equal((await mine()).length, 0);
  await pay(second.id, `OP${run}`);
  await db.educacionPersonMatchReview.deleteMany({ where: { candidatePersonId: other, reason: 'personas_distintas' } });

  await assert.rejects(duplicates.merge(keep, other, { actorEmail }), /Elige qué asesor/);
  await assert.rejects(duplicates.merge(keep, other, { actorEmail, advisors: [{ category: 'ca', email: blanca }] }), /no puede atender/);
  await assert.rejects(duplicates.merge(keep, other, { actorEmail, closeCycleIds: [second.id] }), /con pago/);
  assert.equal((await db.educacionPerson.findUniqueOrThrow({ where: { id: other } })).mergedIntoId, null, 'un rechazo no deja nada a medias');

  await duplicates.merge(keep, other, { actorEmail, closeCycleIds: [first.id] });
  const cycles = await db.educacionOpportunity.findMany({ where: { id: { in: [first.id, second.id] } } });
  const byId = new Map(cycles.map(row => [row.id, row]));
  assert.ok(cycles.every(row => row.personId === keep));
  assert.equal(byId.get(first.id)?.closeReason, 'inactividad');
  assert.equal(byId.get(second.id)?.closedAt, null);
  assert.equal(byId.get(second.id)?.advisorEmail, sur);
  assert.equal(byId.get(second.id)?.beneficiaryPersonId, child);
  assert.ok(await db.educacionWaStageSync.findUnique({ where: { opportunityId: first.id } }), 'el cierre se avisa a mali-whatsapp');
  const view = await families.family(keep);
  assert.deepEqual(view.members.map(row => row.id).sort(), [keep, child].sort());
  assert.equal(view.cycles.length, 2);
  assert.deepEqual(view.duplicates, []);
  assert.ok(!(await families.search('Jorge Perfil')).some(row => row.id === other));
  const old = await db.educacionPerson.findUniqueOrThrow({ where: { id: other } });
  assert.deepEqual([old.mergedIntoId, old.phone, old.email, old.familyId], [keep, null, null, null]);

  // Vuelve a escribir por cualquiera de las dos líneas, sin mostrar su número: misma ficha y mismo ciclo.
  for (const signals of [{ waUserId: `PE.${run}` }, { waContactId: run + 1 }, { waContactId: run }]) {
    const back = await capture(signals);
    assert.deepEqual([back.person.id, back.id], [keep, second.id], JSON.stringify(signals));
  }

  // Sin ningún dato en común, el coordinador también puede unirlas a mano; el segundo correo no se pierde.
  const third = await capture({ name: 'Jorge trabajo', email: `trabajo${run}@example.test`, category: 'ep' });
  assert.deepEqual((await duplicates.pair(keep, third.person.id)).shared, []);
  await duplicates.merge(keep, third.person.id, { actorEmail });
  assert.deepEqual((await families.family(keep)).members.find(row => row.id === keep)?.other_emails, [`trabajo${run}@example.test`]);
  assert.equal((await capture({ email: `trabajo${run}@example.test`, category: 'ep' })).id, third.id);

  // Con documentos distintos no se unen.
  const fourth = await capture({ name: 'Otro', documentId: `X${run}`, waContactId: run + 2 });
  await assert.rejects(duplicates.merge(child, fourth.person.id, { actorEmail }), /documentos distintos/);
});
