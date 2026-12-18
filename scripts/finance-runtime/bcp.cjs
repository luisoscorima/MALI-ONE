// Sesión efímera. Solo se leen controles y filas visibles de Telecrédito.
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { dirname } = require('node:path');
const accountPattern = /\b\d{3}-\d{7,8}-\d-\d{2}\b/;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function merge(previous, account, currency, rows) {
  const counts = new Map();
  const known = new Set(previous.map(r => r.id));
  const result = previous.slice();
  for (const row of rows) {
    const [date, valueDate, description, operation, amount, agency] = row;
    if (row.length !== 6 || !/^\d\d\/\d\d\/\d{4}$/.test(date) || !amount || !description)
      throw Error('fila');
    // Dos filas idénticas en el mismo extracto pueden ser operaciones distintas.
    const key = hash([account, currency, ...row]);
    const occurrence = (counts.get(key) || 0) + 1;
    counts.set(key, occurrence);
    const id = key + '-' + occurrence;
    if (!known.has(id)) result.push({ id, account: account.slice(-4), currency,
      date, valueDate, description, operation, amount, agency });
  }
  return result;
}

async function sync(page, file, report, save) {
  const data = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { rows: [], accounts: {} };
  const table = page.locator('.cols-center-container:visible');
  const cells = () => table.locator(':scope > *').evaluateAll(rows =>
    rows.map(r => Array.from(r.children, c => c.innerText.trim().replace(/\s+/g, ' '))));
  let done = 0, added = 0;
  async function check() {
    const timer = await page.getByText(/Tu sesión expira en:/i).innerText({ timeout: 3000 }).catch(() => '');
    const m = timer.match(/(\d+):(\d{2})/);
    if (!m || Number(m[1]) * 60 + Number(m[2]) <= 60) throw Error('sesion');
    report({ done, added, seconds: Number(m[1]) * 60 + Number(m[2]) });
  }
  async function list() {
    await page.getByRole('tab', { name: 'Cuentas', exact: true }).click();
    await table.getByText('Ver detalle', { exact: true }).nth(4).waitFor({ state: 'attached' });
    const [header, ...rows] = await cells();
    const ids = rows.map(r => r[1]?.match(accountPattern)?.[0]);
    if (header[1] !== 'CUENTA' || rows.length !== 5 || ids.includes(undefined) ||
        new Set(ids).size !== 5 || rows.some(r => !r[1].includes('ASOCIACION MUSEO DE ARTE DE LIMA') ||
          !['Soles', 'Dólares'].includes(r[4]))) throw Error('cuentas');
    return ids.map((id, i) => ({ id, currency: rows[i][4] }));
  }
  await check();
  const accounts = await list();
  for (const { id, currency } of accounts) {
    await check();
    const row = table.locator(':scope > *').filter({ hasText: id });
    await row.getByText('Ver detalle', { exact: true }).locator('..').click();
    await page.getByRole('heading', { name: 'Últimos movimientos' }).waitFor();
    await page.locator('p:visible').filter({ hasText: id }).first().waitFor();
    await check();
    const counter = page.getByText(/^[\d,]+ movimientos?(?:\(s\))?$/i);
    const count = Number((await counter.innerText()).split(' ')[0].replace(/,/g, ''));
    let movements = [];
    if (count) {
      await table.locator(':scope > *').nth(count).waitFor();
      const [header, ...body] = await cells();
      if (header.slice(1).join('|') !== 'FECHA|FECHA VALUTA|DESCRIPCIÓN|N° DE OPERACIÓN|MONTO|AGENCIA' ||
          body.length !== count) throw Error('tabla');
      movements = body.map(r => r.slice(1));
    }
    if (!Number.isInteger(count)) throw Error('tabla');
    await check();
    const suffix = id.replace(/-/g, '').slice(-4);
    const account = { suffix, currency, count, at: new Date().toISOString() };
    if (save) {
      const rows = merge([], id, currency, movements).map(r => ({ ...r, account: suffix }));
      added += await save({ accountHash: hash(id), account, rows });
    } else {
      const next = merge(data.rows, id, currency, movements);
      added += next.length - data.rows.length;
      data.rows = next;
      data.accounts[hash(id)] = { ...account, suffix: id.slice(-4) };
      fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    }
    done++;
    report({ done, added });
    if (done < 5) {
      await check();
      await page.getByRole('button', { name: /Volver/ }).click();
      await list();
    }
  }
}

async function credentials() {
  if (!process.env.FINANCE_VAULT_ITEM_ID) return;
  const env = { FINANCE_PROVIDER: 'bcp', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP, TMP: process.env.TMP };
  for (const key of Object.keys(process.env).filter(k => k.startsWith('FINANCE_VAULT_'))) {
    env[key] = process.env[key];
    delete process.env[key];
  }
  try {
    const url = new URL(env.FINANCE_VAULT_URL);
    if (url.protocol !== 'https:' || url.username || url.password ||
        !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(env.FINANCE_VAULT_ITEM_ID) ||
        !env.FINANCE_VAULT_CLIENT_ID || !env.FINANCE_VAULT_CLIENT_SECRET || !env.FINANCE_VAULT_MASTER_PASSWORD)
      throw Error();
    return await new Promise((resolve, reject) => {
      const child = require('node:child_process').fork(require.resolve('./vault-credentials.cjs'), [], {
        env, execArgv: [], stdio: ['ignore','ignore','ignore','ipc'], windowsHide: true,
      });
      let login;
      child.once('message', value => { login = value; });
      child.once('error', reject);
      child.once('close', code => code === 0 && login?.card ? resolve(login) : reject());
    });
  } catch { throw Error('vault'); }
}

async function assist(page, login, submit = false) {
  const trusted = () => new URL(page.url()).origin === 'https://loginunico.viabcp.com';
  const card = page.getByRole('textbox', { name: 'Número de tarjeta', exact: true });
  await card.waitFor({ timeout: 30000 });
  if (!trusted()) throw Error('portal');
  const prefix = (await card.inputValue()).replace(/\s/g, '');
  if (prefix && prefix !== '0006') return;
  await card.fill(login.card);
  if (!trusted() || (await card.inputValue()).replace(/[ -]/g, '') !== login.card) return;
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  if (!login.pin) return;
  // Solo pulsaciones sobre el teclado visible. Un único envío en el servidor.
  const digit = n => page.getByRole('button', { name: String(n), exact: true });
  try {
    await digit(0).waitFor({ timeout: 8000 });
    if (!trusted() || !await page.getByText(/clave.*6 dígitos/i).first().isVisible()) return;
    for (let n = 0; n < 10; n++) if (!await digit(n).isEnabled({ timeout: 500 }) || !await digit(n).isVisible()) return;
    for (const n of login.pin) {
      if (!trusted()) return;
      await digit(n).click({ timeout: 1200 });
    }
    if (submit && trusted()) {
      const enter = page.getByRole('button', { name: /^(Ingresar|Iniciar sesión|Entrar)$/i });
      if (await enter.count() === 1 && await enter.isEnabled()) await enter.click({ timeout: 3000 });
    }
    return true;
  } catch { /* El usuario conserva el control si cambia el teclado. */ }
}

function persist(batch) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('database')), 30000);
    process.once('message', reply => {
      clearTimeout(timer);
      if (!Number.isInteger(reply?.added)) reject(Error('database'));
      else resolve(reply.added);
    });
    process.send({ batch });
  });
}

async function run(file) {
  const server = !file;
  const login = await credentials();
  if (server && !login?.pin) throw Error('vault');
  const browser = await chromium.launch(server ? { headless: true } :
    { channel: 'msedge', headless: false, chromiumSandbox: true });
  try {
    const page = await browser.newPage({ locale: 'es-PE', timezoneId: 'America/Lima' });
    page.setDefaultTimeout(15000);
    await page.goto('https://www.tlcbcp.com/', { waitUntil: 'domcontentloaded' });
    if (login) {
      try {
        const ok = await assist(page, login, server);
        if (server && !ok) throw Error('intervention');
      }
      finally { login.card = login.pin = ''; }
    }
    await page.getByText(/Tu sesión expira en:/i).waitFor({ timeout: server ? 30000 : 300000 })
      .catch(() => { throw Error('intervention'); });
    if (new URL(page.url()).origin !== 'https://www.tlcbcp.com') throw Error('sesion');
    const accounts = page.getByRole('tab', { name: 'Cuentas', exact: true });
    if (!await accounts.isVisible()) {
      const menu = page.getByRole('complementary');
      const summary = menu.getByText('Resumen de Cuentas', { exact: true });
      if (!await menu.isVisible()) await page.getByRole('button', { name: 'Menu', exact: true }).click();
      if (!await summary.isVisible()) await menu.getByText('Cuentas', { exact: true }).click();
      if (!await accounts.isVisible()) await summary.click();
    }
    await sync(page, file, message => process.send(message), server ? persist : undefined);
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const orphan = () => process.exit(1);
  process.on('disconnect', orphan);
  run(process.argv[2]).catch(e => {
    process.exitCode = 1;
    process.send({ error: ['intervention', 'database', 'vault', 'sesion', 'cuentas', 'tabla', 'fila'].includes(e.message) ? e.message : 'portal' });
  }).finally(() => { process.off('disconnect', orphan); process.disconnect(); });
}
module.exports = { merge, sync, assist };
