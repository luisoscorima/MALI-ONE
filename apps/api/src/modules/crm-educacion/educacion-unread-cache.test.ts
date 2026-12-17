import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EducacionWaQueueService } from './educacion-wa-queue.service';
import { ProspectiaClientService } from './prospectia/prospectia-client.service';

test('los no leídos de Prospectia no hacen esperar a la bandeja y avisan al cambiar', async (t) => {
  const client = new ProspectiaClientService();
  const open: Array<(value: unknown) => void> = [];
  Object.assign(client, {
    stageApi: () => ({ base: 'https://prospectia.test', token: 'x' }),
    get: () => new Promise((resolve) => { open.push(resolve); }),
  });
  t.mock.getter(client, 'enabled', () => true);
  let notices = 0;
  client.unreadChanged.subscribe(() => { notices += 1; });
  const answer = async () => {
    for (const payload of [[{ id: 7, unread_count: 2 }, { id: 8, unread_count: 0 }], []]) {
      open.shift()!({ data: { payload } });
      await new Promise((resolve) => { setImmediate(resolve); });
    }
  };

  assert.equal(client.unreadConversationIds().size, 0); // Prospectia aún no respondió
  client.unreadConversationIds();
  assert.equal(open.length, 1); // una sola lectura a la vez
  await answer();
  assert.deepEqual([...client.unreadConversationIds()], [7]);
  assert.equal(notices, 1);

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 91_000 });
  assert.deepEqual([...client.unreadConversationIds()], [7]); // vencido: responde igual y renueva de fondo
  await answer();
  assert.equal(notices, 1); // sin cambios no recarga pantallas
});

test('si Prospectia falla se conserva lo último y no se reintenta en cada carga', async (t) => {
  const client = new ProspectiaClientService();
  let calls = 0;
  Object.assign(client, {
    stageApi: () => ({ base: 'https://prospectia.test', token: 'x' }),
    get: async () => { calls += 1; throw new Error('timeout'); },
    logger: { warn() {} },
    unread: { at: 0, ids: new Set([7]) },
  });
  t.mock.getter(client, 'enabled', () => true);
  client.unreadConversationIds();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual([...client.unreadConversationIds()], [7]);
  assert.equal(calls, 1);
});

test('readLast responde con la última copia sin esperar a mali-whatsapp', async () => {
  let hang = false;
  const queue = new EducacionWaQueueService({
    configured: true,
    fetchEducationQueueSnapshot: () => hang ? new Promise(() => {}) : Promise.resolve({ items: [{ id: 1 }], next: null }),
  } as never);
  assert.equal((await queue.readLast()).rows.length, 1); // sin copia previa, la espera
  hang = true;
  queue.invalidate();
  assert.equal((await queue.readLast()).rows.length, 1);
});
