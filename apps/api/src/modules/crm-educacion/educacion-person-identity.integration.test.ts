import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionIntakeService, type IntakeCaptureInput } from './educacion-intake.service';

/**
 * Postgres real (copia de pruebas):
 * CRM_IMPORT_ONE_URL=postgresql://mali:mali@127.0.0.1:5433/mali_one_crm_test
 */
test('reconocimiento combinado: teléfono, BSUID, @usuario, correo y DNI', async (context) => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const prisma = new PrismaClient({ datasources: { db: { url: url.href } } });
  const intake = new EducacionIntakeService(prisma as never);
  const run = randomInt(10_000_000, 89_999_999);
  const phone = (n: number) => `9${run + n}`;
  const people = new Set<string>();
  let seq = 0;
  const capture = async (input: Omit<IntakeCaptureInput, 'sourceChannel' | 'externalId'>) => {
    const result = await intake.ingestCapture({
      sourceChannel: 'widget', externalId: `identity-test-${run}-${++seq}`, category: 'general', forceNewCycle: true, ...input,
    });
    people.add(result.opportunity.person.id);
    if (result.opportunity.beneficiary?.id) people.add(result.opportunity.beneficiary.id);
    return result.opportunity;
  };
  context.after(async () => {
    const ids = [...people];
    await prisma.educacionOpportunity.deleteMany({ where: { OR: [{ personId: { in: ids } }, { beneficiaryPersonId: { in: ids } }] } });
    await prisma.educacionCapture.deleteMany({ where: { externalId: { startsWith: `identity-test-${run}` } } });
    await prisma.educacionPersonMatchReview.deleteMany({ where: { candidatePersonId: { in: ids } } });
    await prisma.educacionPerson.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });
  const reviews = (personId: string, reason: string) =>
    prisma.educacionPersonMatchReview.count({ where: { candidatePersonId: personId, reason } });

  // 1. Aprende: llega por WhatsApp con teléfono + BSUID; luego solo con BSUID y @usuario; luego solo @usuario.
  const papa = await capture({ name: 'Papá', phone: `+51 ${phone(0)}`, waUserId: `PE.${run}`, waUsername: `@Papa${run}` });
  assert.equal((await capture({ waUserId: `PE.${run}`, waUsername: `papa${run}` })).person.id, papa.person.id);
  assert.equal((await capture({ waUsername: `@PAPA${run}` })).person.id, papa.person.id);
  assert.equal((await capture({ name: 'Otro nombre', phone: phone(0) })).person.name, 'Papá');

  // 2. Señales en conflicto: el teléfono dice Papá y el DNI dice Mamá → gana el DNI, no se fusiona y queda para revisar.
  const mama = await capture({ name: 'Mamá', phone: phone(1), documentId: `M${run}` });
  const conflicto = await capture({ phone: phone(0), documentId: `m${run}` });
  assert.equal(conflicto.person.id, mama.person.id);
  assert.equal(conflicto.requires_review, true);
  assert.equal(await reviews(mama.person.id, 'senales_en_conflicto'), 1);
  const mamaRow = await prisma.educacionPerson.findUniqueOrThrow({ where: { id: mama.person.id } });
  assert.equal(JSON.stringify(mamaRow.phones).includes(phone(0)), false, 'con conflicto no aprende el teléfono ajeno');

  // 3. El @usuario es débil: si el teléfono apunta a otra persona, manda el teléfono.
  const conUsuario = await capture({ phone: phone(1), waUsername: `papa${run}` });
  assert.equal(conUsuario.person.id, mama.person.id);
  assert.equal(conUsuario.requires_review, false);

  // 4. El correo también reconoce y la ficha aprende el teléfono nuevo.
  const correo = `familia${run}@example.test`;
  await prisma.educacionPerson.update({ where: { id: mama.person.id }, data: { email: correo } });
  assert.equal((await capture({ email: correo.toUpperCase(), phone: phone(2) })).person.id, mama.person.id);
  assert.equal((await capture({ phone: `+51${phone(2)}` })).person.id, mama.person.id);

  // 5. Hijo que escribe desde el celular del papá, sin DNI: es otra persona.
  const hijo = await capture({ phone: phone(0), beneficiary: { name: 'Hijo', phone: phone(0) } });
  assert.equal(hijo.person.id, papa.person.id);
  assert.ok(hijo.beneficiary?.id && hijo.beneficiary.id !== papa.person.id);

  // 6. El mismo hijo con DNI, traído un mes por el papá y otro por la mamá: misma ficha de participante.
  const conPapa = await capture({ phone: phone(0), beneficiary: { name: 'Lucía', documentId: `H${run}` } });
  const conMama = await capture({ phone: phone(1), beneficiary: { name: 'Lucía', documentId: `h${run}` } });
  assert.equal(conMama.beneficiary?.id, conPapa.beneficiary?.id);
  assert.notEqual(conMama.person.id, conPapa.person.id);
});
