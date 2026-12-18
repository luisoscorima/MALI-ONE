import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { BcpSyncService } from './bcp-sync.service';

test('BCP en PostgreSQL local, exclusión, cinco cuentas, repetición y paginación', async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/bcp_test');
  assert.equal(url.search, '');
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const bcp = new BcpSyncService(db);
  const { id } = await db.treasurySource.create({ data: {
    provider: 'bcp', name: randomUUID(), legalEntity: 'Prueba', vaultItemId: randomUUID(),
  } });
  Object.assign(process.env, {
    BCP_LOGIN_SCRIPT: resolve('../../scripts/finance-runtime/bcp.fixture.cjs'),
    FINANCE_VAULT_URL: 'https://example.invalid', FINANCE_VAULT_CLIENT_ID: 'test',
    FINANCE_VAULT_CLIENT_SECRET: 'test', FINANCE_VAULT_MASTER_PASSWORD: 'test',
  });
  for (const added of [205, 0]) {
    await bcp.start(id, 'admin-test');
    await assert.rejects(bcp.start(id, 'otro'), ConflictException);
    let state = await bcp.status(id);
    for (let i = 0; state.running && i < 150; i++) {
      await wait(100);
      state = await bcp.status(id);
    }
    assert.equal(state.running, false);
    assert.equal(state.error, null);
    assert.equal(state.done, 5);
    assert.equal(state.added, added);
  }
  const first = await bcp.rows(id);
  const second = await bcp.rows(id, first.next!);
  assert.equal(Object.keys(first.accounts!).length, 5);
  assert.equal(first.rows.length, 200);
  assert.equal(second.rows.length, 5);
  assert.equal(new Set([...first.rows, ...second.rows].map(r => r.id)).size, 205);
  assert.equal(await db.bcpMovement.count({ where: { sourceId: id } }), 205);
  assert.equal((await bcp.rows(randomUUID())).rows.length, 0);
});
