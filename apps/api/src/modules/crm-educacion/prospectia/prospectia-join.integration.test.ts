import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { ProspectiaIngestService } from './prospectia-ingest.service';

test('un contacto de Prospectia con ciclo abierto por otro canal se une a él, una sola vez', async t => {
  const url = new URL(process.env.CRM_IMPORT_ONE_URL ?? '');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/mali_one_crm_test');
  const db = new PrismaClient({ datasources: { db: { url: url.href } } });
  const id = randomInt(100_000_000, 900_000_000);
  const phone = `+51${randomInt(900_000_000, 999_999_999)}`;
  const person = await db.educacionPerson.create({ data: { name: 'Prueba', phone } });
  const web = await db.educacionOpportunity.create({ data: {
    personId: person.id, channel: 'widget', externalId: `web-${id}`, category: 'general', sourceLabel: 'Web', interestCourse: 'Dibujo',
  } });
  t.after(async () => {
    await db.educacionCapture.deleteMany({ where: { personId: person.id } });
    await db.educacionOpportunity.deleteMany({ where: { personId: person.id } });
    await db.educacionPerson.delete({ where: { id: person.id } });
    await db.$disconnect();
  });
  const client = {
    normalizePhone: (value: string) => value, splitName: () => ({ name: 'Prueba', lastName: null }),
    primaryConversation: async () => ({ id, meta: { sender: { id } } }), firstClientMessage: async () => null,
  };
  const ingest = new ProspectiaIngestService(db as never, client as never, {} as never);
  const contact = { id, phone_number: phone, name: 'Prueba', created_at: Math.floor(Date.now() / 1000) };
  assert.equal(await ingest.upsertFromProspectiaContact(contact as never), 'updated');
  await ingest.upsertFromProspectiaContact(contact as never);
  const cycles = await db.educacionOpportunity.findMany({ where: { personId: person.id }, include: { captures: true } });
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0].id, web.id);
  assert.equal(cycles[0].prospectiaConversationId, id);
  // La captación del ciclo no se edita.
  assert.deepEqual([cycles[0].channel, cycles[0].sourceLabel, cycles[0].interestCourse], ['widget', 'Web', 'Dibujo']);
  assert.deepEqual(cycles[0].captures.map(capture => capture.externalId), [`${id}:${web.id}`]);
});
