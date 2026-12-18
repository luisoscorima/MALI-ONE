import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient, type Prisma } from '@prisma/client';
import { EducacionCycleService } from './educacion-cycle.service';

test('la bandeja por cliente muestra cada cliente una vez, con su ciclo más urgente, y pagina sin repetir', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const service = new EducacionCycleService(db as never);
  const tag = randomInt(10000000, 90000000);
  const actorEmail = `clientes-${tag}@example.test`;
  const people: string[] = [];
  t.after(async () => {
    await db.educacionPerson.deleteMany({ where: { id: { in: people } } });
    await db.$disconnect();
  });
  type Cycle = Omit<Partial<Prisma.EducacionOpportunityUncheckedCreateInput>, 'externalId'> & { day: number };
  const client = async (name: string, cycles: Cycle[]) => {
    const person = await db.educacionPerson.create({ data: { name, email: `${name}-${tag}@example.test` } });
    people.push(person.id);
    for (const { day, ...cycle } of cycles) await db.educacionOpportunity.create({ data: {
      personId: person.id, channel: 'manual', externalId: `${name}-${day}-${tag}`, category: 'ca', stageSlug: 'por_contactar', advisorEmail: actorEmail,
      lastInteractionAt: new Date(Date.UTC(2026, 10, day)), createdAt: new Date(Date.UTC(2026, 10, day)),
      ...cycle,
    } });
  };
  const closed = { closedAt: new Date(), closeReason: 'no_interesado', stageSlug: 'no_interesado' };
  // Marta: lo más reciente es un ciclo por contactar, pero lo urgente es el que observó Caja.
  await client('Marta', [
    { day: 20, interestCourse: 'Cerámica' },
    { day: 2, interestCourse: 'Pintura', stageSlug: 'pago_reportado', nextActionType: 'observacion_caja' },
    { day: 1, ...closed },
  ]);
  await client('Jorge', [{ day: 15 }, { day: 14, category: 'ep' }]);
  await client('Elena', [{ day: 10, ...closed }, { day: 9, ...closed }]);
  // Rosa: cerrado aquí; su ciclo abierto es de otro asesor, fuera de esta cartera.
  await client('Rosa', [{ day: 8, ...closed }, { day: 7, advisorEmail: `otro-${tag}@example.test` }]);

  const list = (patch: object) => service.listQueue({ view: 'portfolio', actorEmail, byClient: true, ...patch });
  const names = (queue: Awaited<ReturnType<typeof list>>) => queue.items.map(item => item.person.name);

  const pending = await list({ bucket: 'pending' });
  assert.deepEqual(names(pending), ['Marta', 'Jorge']);
  assert.equal(pending.total, 2);
  assert.equal(pending.items[0].interest_course, 'Pintura');
  assert.deepEqual([pending.items[0].contact_cycles, pending.items[0].contact_open_cycles], [3, 2]);
  assert.equal((await list({ bucket: 'pending', totalsOnly: true })).total, 2);

  // Marta tiene un ciclo cerrado, pero también abiertos: no está en Cerrados.
  assert.deepEqual(names(await list({ bucket: 'closed' })), ['Elena', 'Rosa']);
  // Por programa, Jorge aparece con el ciclo de ese programa.
  assert.deepEqual((await list({ categoria: 'ep' })).items.map(item => item.category), ['ep']);

  for (const [bucket, order, expected] of [
    ['pending', 'desc', ['Marta', 'Jorge']],
    [undefined, 'desc', ['Marta', 'Jorge', 'Elena', 'Rosa']],
    [undefined, 'asc', ['Marta', 'Rosa', 'Elena', 'Jorge']],
  ] as const) for (const sort of ['last_contact', 'created'] as const) {
    const seen: (string | null)[] = [];
    for (let page = 1; page <= expected.length; page++) seen.push(...names(await list({ bucket, order, sort, page, limit: 1 })));
    assert.deepEqual(seen, expected, `${bucket} ${sort} ${order}`);
  }

  // El Tablero sigue por ciclo.
  assert.equal((await service.listQueue({ view: 'portfolio', actorEmail, bucket: 'pending' })).total, 4);
});
