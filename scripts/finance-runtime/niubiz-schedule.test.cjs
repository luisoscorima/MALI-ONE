// Integration test for the two cron callbacks in the local API image.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { setInterval } = require('node:timers/promises');
const { scenario, remainingProcesses } = require('./niubiz-browser.test.cjs');

// Same private JSON pipe as the Finance helper, with synthetic portal replies.
async function loginFixture() {
  const mode = process.env.FINANCE_VAULT_NIUBIZ_ITEM_ID;
  assert.ok(['ok', 'denied'].includes(mode));
  await scenario(mode);
  if (mode === 'denied') {
    process.exitCode = 1;
    process.stdout.write(JSON.stringify({ error: 'NIUBIZ_LOGIN_REQUIRED' }));
  } else {
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 }));
    process.stdout.write(JSON.stringify({ token: 'fixture.' + payload.toString('base64url') + '.fixture' }));
  }
}

async function observe() {
  const { NiubizSyncService } = require(resolve('dist/modules/treasury/niubiz-sync.service.js'));
  const { NiubizPayCashService } = require(resolve('dist/modules/treasury/niubiz-paycash.service.js'));
  Object.assign(process.env, {
    NIUBIZ_SYNC_ENABLED: 'true', PROCESS_ROLE: 'worker', FINANCE_VAULT_URL: 'https://fixture.invalid',
    FINANCE_RUNTIME_NODE: process.execPath, NIUBIZ_LOGIN_SCRIPT: __filename,
    FINANCE_VAULT_CLIENT_ID: 'fixture', FINANCE_VAULT_CLIENT_SECRET: 'fixture', FINANCE_VAULT_MASTER_PASSWORD: 'fixture',
  });
  const finished = [];
  const state = {
    findUnique: async () => null,
    upsert: async () => {},
    updateMany: async ({ where, data }) => {
      if (data.finishedAt) finished.push([where.id, data.status, data.errorCode]);
      return { count: 1 };
    },
  };
  const merchant = { reference: '123456789' };
  const db = {
    niubizSyncState: state, niubizPayCashSyncState: state,
    treasurySource: { findFirst: async () => ({ id: 'fixture' }) },
    treasuryTarget: { findMany: async () => [merchant], findFirst: async () => merchant },
    $transaction: async fn => fn({ niubizPayCashPayment: { findMany: async () => [] } }),
  };
  global.fetch = async () => Response.json({ header: { errorCode: 0 }, data: { count: 0, list: [] } });
  const sales = new NiubizSyncService(db, {}, {});
  const paycash = new NiubizPayCashService(db, sales, {});
  const modes = ['ok', 'denied', 'ok'];
  for await (const _ of setInterval(4000)) {
    const mode = modes.shift();
    process.env.FINANCE_VAULT_NIUBIZ_ITEM_ID = mode;
    finished.length = 0;
    // Shortened interval and coincident ticks deliberately exercise overlap.
    await Promise.all([sales.scheduled(), paycash.scheduled()]);
    const outcome = mode === 'ok' ? ['completed', null] : ['failed', 'NIUBIZ_LOGIN_REQUIRED'];
    assert.deepEqual(finished.sort(), [['niubiz', ...outcome], ['niubiz_paycash', ...outcome]]);
    assert.deepEqual(await remainingProcesses(), []);
    console.log(`scheduled sales + paycash / ${mode}: 0 browsers, 0 zombies`);
    if (!modes.length) break;
  }
}

if (process.argv[2] === '--observe') {
  require('node:test').test('three accelerated worker schedule cycles', { timeout: 90000 }, observe);
} else if (process.env.FINANCE_VAULT_URL === 'https://fixture.invalid') {
  loginFixture().catch(error => { console.error(error); process.exitCode = 1; });
}
