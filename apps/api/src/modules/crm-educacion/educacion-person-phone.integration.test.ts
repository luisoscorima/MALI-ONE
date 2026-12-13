import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { EducacionIntakeService } from './educacion-intake.service';
import { findPersonIdsByPhone } from './educacion-person-phone';

/**
 * Postgres real (copia de pruebas, ver docs/prospectia-contract.md):
 * CRM_IMPORT_ONE_URL=postgresql://mali:mali@127.0.0.1:5433/mali_one_crm_test
 */
test('un mismo número escrito de distintas formas reconoce a la misma persona', async (context) => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const prisma = new PrismaClient({ datasources: { db: { url: url.href } } });
  const intake = new EducacionIntakeService(prisma as never);
  const run = randomInt(10_000_000, 99_999_999);
  // Dos números de 9 dígitos únicos por corrida: «9» + 8 dígitos.
  const main = `9${run}`;
  const extra = `9${(run + 1) % 100_000_000}`.padEnd(9, '0');
  const created: string[] = [];
  context.after(async () => {
    await prisma.educacionOpportunity.deleteMany({ where: { personId: { in: created } } });
    await prisma.educacionCapture.deleteMany({ where: { externalId: { startsWith: `phone-test-${run}` } } });
    await prisma.educacionPersonMatchReview.deleteMany({ where: { candidatePersonId: { in: created } } });
    await prisma.educacionPerson.deleteMany({ where: { id: { in: created } } });
    await prisma.$disconnect();
  });

  // Alta con el número «bonito» y un teléfono adicional con prefijo internacional.
  const first = await intake.ingestCapture({
    sourceChannel: 'widget', externalId: `phone-test-${run}-1`, category: 'general',
    name: 'Ana', lastName: 'Prueba', phone: `+51 ${main.slice(0, 3)} ${main.slice(3, 6)} ${main.slice(6)}`,
  });
  const personId = first.opportunity.person.id;
  created.push(personId);
  await prisma.educacionPerson.update({
    where: { id: personId },
    data: { phones: [`+51${main}`, `0051-${extra.slice(0, 3)}-${extra.slice(3)}`] },
  });

  for (const written of [main, `51${main}`, `+51${main}`, `+51 ${main}`, `${main.slice(0, 3)}-${main.slice(3, 6)}-${main.slice(6)}`, `(+51) ${main}`]) {
    assert.deepEqual(await findPersonIdsByPhone(prisma, written), [personId], `principal: ${written}`);
  }
  for (const written of [extra, `+51 ${extra}`, `51-${extra}`]) {
    assert.deepEqual(await findPersonIdsByPhone(prisma, written), [personId], `adicional: ${written}`);
  }
  assert.deepEqual(await findPersonIdsByPhone(prisma, `9${(run + 7) % 100_000_000}`.padEnd(9, '1')), []);
  assert.deepEqual(await findPersonIdsByPhone(prisma, '12345'), []);

  // Otra entrada con el número escrito distinto cae en la misma ficha y no pisa el nombre.
  const second = await intake.ingestCapture({
    sourceChannel: 'meta', externalId: `phone-test-${run}-2`, category: 'general',
    name: 'Nombre de perfil', phone: `${main.slice(0, 3)}-${main.slice(3, 6)}-${main.slice(6)}`,
    forceNewCycle: true,
  });
  assert.equal(second.opportunity.person.id, personId);
  assert.equal(second.opportunity.person.name, 'Ana');

  // Entrar por el número adicional también la reconoce.
  const third = await intake.ingestCapture({
    sourceChannel: 'web', externalId: `phone-test-${run}-3`, category: 'general',
    phone: `+51${extra}`, forceNewCycle: true,
  });
  assert.equal(third.opportunity.person.id, personId);
});
