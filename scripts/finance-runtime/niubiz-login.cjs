// Niubiz login worker in the shared Finance runtime. stdout is a private pipe
// to the API, never a log destination.
// No browser profiles, traces, screenshots or plaintext secrets are persisted.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const exec = promisify(execFile);
const base = 'https://api.niubiz.pe/api.backoffice.merchant';

// Keep time for graceful shutdown and forced reaping before the API's 180 s backstop.
const workBudgetMs = 145000;
const closeBudgetMs = 5000;
const timeoutError = () => new Error('LOGIN_TIMEOUT');
function remaining(deadline) {
  const ms = deadline - Date.now();
  if (ms <= 0) throw timeoutError();
  return ms;
}

async function bounded(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(timeoutError()), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function withBrowser(chromium, env, deadline, operation, report, closeMs = closeBudgetMs) {
  report('launch');
  const server = await chromium.launchServer({
    headless: true, host: '127.0.0.1', env, timeout: Math.min(30000, remaining(deadline)),
  });
  const child = server.process();
  // Subscribe before using the server. A disconnected Playwright client alone
  // does not prove the OS has delivered the child's exit status to Node.
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve));
  let page;
  let context;
  try {
    report('started', child.pid);
    const work = async () => {
      const browser = await chromium.connect(server.wsEndpoint(), { timeout: remaining(deadline) });
      context = await browser.newContext();
      page = await context.newPage();
      page.setDefaultTimeout(30000);
      return operation(page);
    };
    const ms = remaining(deadline);
    return await bounded(work(), ms);
  } finally {
    try {
      const close = async () => {
        await page?.close();
        await context?.close();
        await server.close();
        await exited;
      };
      await bounded(close(), closeMs);
    } catch {
      report('force_close', child.pid);
      await bounded(Promise.all([server.kill(), exited]), closeMs);
    }
    report('reaped', child.pid);
  }
}

async function portalLogin(page, item) {
  await page.goto('https://comercio.niubiz.com.pe/auth/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[formcontrolname="username"]').fill(item.login.username);
  await page.locator('input[formcontrolname="password"]').fill(item.login.password);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === base + '/login' && r.request().method() === 'POST'),
    page.locator('button[type="submit"]').click(),
  ]);
  const payload = await response.json();
  if (!response.ok() || payload.header?.errorCode !== 0 || typeof payload.data?.accessToken !== 'string') throw new Error();
  return payload.data.accessToken;
}

async function main() {
  const { chromium } = require('playwright');
  const deadline = Date.now() + workBudgetMs;
  const dir = await mkdtemp(join(tmpdir(), 'mali-niubiz-'));
  let stage = 'VAULT_AUTH';
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir,
    BITWARDENCLI_APPDATA_DIR: dir, BW_CLIENTID: process.env.FINANCE_VAULT_CLIENT_ID,
    BW_CLIENTSECRET: process.env.FINANCE_VAULT_CLIENT_SECRET,
    BW_PASSWORD: process.env.FINANCE_VAULT_MASTER_PASSWORD };
  const bw = async args => (await exec(process.execPath, [require.resolve('@bitwarden/cli/build/bw.js'), ...args],
    { env, timeout: Math.min(25000, remaining(deadline)), killSignal: 'SIGKILL',
      maxBuffer: 4 * 1024 * 1024, windowsHide: true })).stdout.trim();
  try {
    await bw(['config', 'server', process.env.FINANCE_VAULT_URL]);
    await bw(['login', '--apikey']);
    stage = 'VAULT_UNLOCK';
    env.BW_SESSION = await bw(['unlock', '--passwordenv', 'BW_PASSWORD', '--raw']);
    delete env.BW_PASSWORD;
    stage = 'VAULT_ITEM';
    await bw(['sync']);
    const item = JSON.parse(await bw(['get', 'item', process.env.FINANCE_VAULT_NIUBIZ_ITEM_ID]));
    if (!item.login?.username || !item.login?.password || item.deletedDate) throw new Error();
    stage = 'NIUBIZ_LOGIN_REQUIRED';
    const token = await withBrowser(chromium, { PATH: env.PATH, HOME: dir, SystemRoot: env.SystemRoot },
      deadline, page => portalLogin(page, item), (event, pid) => {
        process.stderr.write(`browser ${event}${pid ? ' ' + pid : ''}\n`);
      });
    return { token };
  } catch (error) {
    // Never forward raw CLI/Playwright exceptions: they can contain secret values.
    process.exitCode = 1;
    const timedOut = error?.message === 'LOGIN_TIMEOUT' || error?.name === 'TimeoutError' || error?.killed;
    return { error: stage, ...(timedOut && { reason: 'timeout' }) };
  } finally {
    for (const key of Object.keys(env)) delete env[key];
    await rm(dir, { recursive: true, force: true });
  }
}
if (require.main === module) {
  main().then(result => process.stdout.write(JSON.stringify(result))).catch(() => { process.exitCode = 1; });
}

module.exports = { withBrowser, portalLogin };
