import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { NiubizSyncService } from './niubiz-sync.service';

test('Ventas y PagoEfectivo serializan sus helpers, liberan el turno tras un error y filtran los logs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'niubiz-login-test-'));
  const script = join(dir, 'helper.cjs');
  const keys = ['FINANCE_RUNTIME_NODE', 'NIUBIZ_LOGIN_SCRIPT'] as const;
  const previous = keys.map(key => process.env[key]);
  t.after(async () => {
    keys.forEach((key, i) => {
      if (previous[i] === undefined) delete process.env[key];
      else process.env[key] = previous[i];
    });
    await rm(dir, { recursive: true, force: true });
  });
  await writeFile(script, `
    const { appendFileSync } = require('node:fs');
    const { join } = require('node:path');
    const item = process.env.FINANCE_VAULT_NIUBIZ_ITEM_ID;
    const record = event => appendFileSync(join(__dirname, 'events'), JSON.stringify([item, event, process.env.TMPDIR]) + '\\n');
    record('start');
    console.error('private-fixture-value');
    console.error('browser started ' + process.pid);
    setTimeout(() => {
      record('end');
      if (item === 'denied') {
        console.log(JSON.stringify({ error: 'VAULT_UNLOCK' }));
        process.exitCode = 1;
      } else if (item === 'malformed') {
        console.log('private-fixture-value');
      } else {
        console.log(JSON.stringify({ token: 'Bearer private-fixture-value' }));
      }
    }, 50);
  `);
  process.env.FINANCE_RUNTIME_NODE = process.execPath;
  process.env.NIUBIZ_LOGIN_SCRIPT = script;
  const service = new NiubizSyncService({} as never, {} as never, {} as never);
  const logs: string[] = [];
  for (const method of ['log', 'warn'] as const) {
    t.mock.method(service['logger'], method, (message: string) => logs.push(message));
  }
  const sales = assert.rejects(service['login']('denied', 'sales', 'r1'), /VAULT_UNLOCK/);
  const paycash = service['login']('ok', 'paycash', 'r2');
  await assert.rejects(service['login']('overflow', 'sales', 'r3'), /LOGIN_WORKER_FAILED/);
  await sales;
  assert.equal(await paycash, 'private-fixture-value');
  await assert.rejects(service['login']('malformed', 'sales', 'r4'), /LOGIN_WORKER_FAILED/);
  const events: string[][] = (await readFile(join(dir, 'events'), 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.map(([item, event]) => [item, event]), [
    ['denied', 'start'], ['denied', 'end'], ['ok', 'start'], ['ok', 'end'], ['malformed', 'start'], ['malformed', 'end'],
  ]);
  const directories = new Set(events.map(([, , temp]) => temp));
  assert.equal(directories.size, 3);
  for (const temp of directories) await assert.rejects(access(temp), { code: 'ENOENT' });
  assert.ok(logs.some(line => /browser started \d+ task=paycash run=r2/.test(line)));
  assert.ok(logs.some(line => line.includes('status=failed code=VAULT_UNLOCK')));
  assert.ok(logs.every(line => !line.includes('private-fixture-value')));
});
