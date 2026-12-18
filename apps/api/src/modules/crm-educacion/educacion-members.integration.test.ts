import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { AppModule, PrismaClient, UserRole } from '@prisma/client';
import { EducacionMembersService } from './educacion-members.service';

test('los usuarios de mali-whatsapp entran solo al CRM Educación y cada asesor abre solo lo suyo', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const tag = randomInt(10000000, 90000000);
  const mail = (name: string) => `${name}-${tag}@example.test`;
  const people: string[] = [];
  t.after(async () => {
    await db.educacionPerson.deleteMany({ where: { id: { in: people } } });
    await db.educacionMember.deleteMany({ where: { email: { endsWith: `-${tag}@example.test` } } });
    await db.user.deleteMany({ where: { email: { endsWith: `-${tag}@example.test` } } });
    await db.$disconnect();
  });
  const wa = (id: number, name: string, role: string | null) => ({
    id: tag + id, email: mail(name).toUpperCase(), name, role, area: 'educacion', extra_areas: [],
    categories: ['general', 'ca'], include_lines: [], exclude_lines: [], editable: true,
  });
  let users = [wa(1, 'ana', 'asesor_comercial'), wa(2, 'caja', 'cajero'), wa(3, 'jefa', null), wa(4, 'otro', 'asesor_comercial')];
  let cleared = 0;
  // Una prueba con directorio simulado nunca debe retirar accesos de otros usuarios locales.
  const scoped = db.$extends({ query: { educacionMember: {
    findMany({ args, query }) {
      return query({ ...args, where: { ...args.where, email: { endsWith: `-${tag}@example.test` } } });
    },
  } } });
  const service = new EducacionMembersService(scoped as never, {
    fetchEducationUsers: async () => users, clearEducationAdvisorDirectory: () => { cleared += 1; },
  } as never);
  // caja ya usaba otro módulo; jefa es administradora de ONE; ajeno no está en mali-whatsapp.
  await db.user.create({ data: { email: mail('caja'), name: 'Caja', googleId: `g-caja-${tag}`,
    moduleAccess: { create: { module: AppModule.treasury } } } });
  await db.user.create({ data: { email: mail('jefa'), name: 'Jefa', googleId: `g-jefa-${tag}`, role: UserRole.admin } });
  await db.user.create({ data: { email: mail('ajeno'), name: 'Ajeno', googleId: `g-ajeno-${tag}`,
    moduleAccess: { create: { module: AppModule.crm_educacion } } } });
  const modules = async (name: string) => (await db.user.findUniqueOrThrow({
    where: { email: mail(name) }, include: { moduleAccess: true } })).moduleAccess.map(item => item.module).sort();

  await service.refresh();
  assert.deepEqual(await modules('ana'), ['crm_educacion']);
  assert.deepEqual(await modules('caja'), ['crm_educacion', 'treasury']);
  assert.deepEqual(await modules('jefa'), []);
  const access = async (name: string) =>
    (await service.accessFor(await db.user.findUniqueOrThrow({ where: { email: mail(name) } }))).access;
  assert.deepEqual(await Promise.all(['ana', 'caja', 'jefa', 'ajeno'].map(access)), ['advisor', 'cashier', 'full', 'none']);

  // Sin cambios no vuelve a escribir; quitar el módulo a mano se repone.
  await service.refresh();
  assert.equal(cleared, 1);
  await db.userModuleAccess.deleteMany({ where: { user: { email: mail('ana') } } });
  await service.refresh();
  assert.deepEqual(await modules('ana'), ['crm_educacion']);

  const person = async (name: string, familyId?: string) => {
    const row = await db.educacionPerson.create({ data: { name, email: mail(name), familyId } });
    people.push(row.id);
    return row.id;
  };
  const cycle = async (personId: string, name: string, advisor: string, more: object = {}) => (await db.educacionOpportunity.create({
    data: { personId, channel: 'manual', externalId: `${name}-${tag}`, category: 'ca', stageSlug: 'por_contactar', advisorEmail: mail(advisor), ...more },
  })).id;
  const marta = await person('marta');
  const hijo = await person('hijo');
  const rosa = await person('rosa');
  const mine = await cycle(marta, 'mio', 'ana', { beneficiaryPersonId: hijo });
  const sibling = await cycle(marta, 'hermano', 'otro');
  const foreign = await cycle(rosa, 'ajeno', 'otro');
  const ana = mail('ana');
  assert.equal(await service.worksCycle(ana, mine), true);
  assert.equal(await service.worksCycle(ana, sibling), false);
  assert.equal(await service.worksCycle(ana, foreign), false);
  assert.equal(await service.worksCycle(ana, 'wa-cycle-2147483647'), false);
  assert.deepEqual([await service.worksPerson(ana, marta), await service.worksPerson(ana, hijo), await service.worksPerson(ana, rosa)], [true, true, false]);
  // Cubrir al titular da acceso mientras el ciclo está abierto.
  await db.educacionOpportunity.update({ where: { id: foreign }, data: { nextActionOwnerEmail: ana } });
  assert.equal(await service.worksCycle(ana, foreign), true);
  await db.educacionOpportunity.update({ where: { id: foreign }, data: { closedAt: new Date() } });
  assert.equal(await service.worksCycle(ana, foreign), false);

  // Quien sale de mali-whatsapp pierde el CRM y conserva lo demás; el resto no cambia.
  users = users.filter(user => user.name !== 'caja').map(user => user.name === 'ana' ? { ...user, role: 'coordinador' } : user);
  await service.refresh();
  assert.deepEqual(await modules('caja'), ['treasury']);
  assert.deepEqual(await modules('ajeno'), ['crm_educacion']);
  assert.equal(await access('ana'), 'full');
});
