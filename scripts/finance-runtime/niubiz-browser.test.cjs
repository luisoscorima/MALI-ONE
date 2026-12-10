// Run in a dedicated Linux PID namespace with Docker --init (see docs).
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { readdir, readFile } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { portalLogin, withBrowser } = require('./niubiz-login.cjs');

const scenarios = ['ok', 'denied', 'timeout', 'stalled_close', 'killed_helper'];
async function scenario(mode) {
  const { chromium } = require('playwright');
  const events = [];
  const deadline = Date.now() + (mode === 'timeout' ? 4000 : 20000);
  const operation = async page => {
    // Simulate the API's final watchdog after Chromium's renderer exists.
    if (mode === 'killed_helper') process.kill(process.pid, 'SIGKILL');
    await page.route('**/*', async route => {
      if (route.request().method() === 'POST') {
        return route.fulfill({ status: mode === 'denied' ? 401 : 200,
          json: { header: { errorCode: 0 }, data: { accessToken: 'fixture' } } });
      }
      return route.fulfill({ contentType: 'text/html', body:
        '<input formcontrolname="username"><input formcontrolname="password">' +
        '<button type="submit">Login</button><script>document.querySelector("button").onclick = () => ' +
        'fetch("https://api.niubiz.pe/api.backoffice.merchant/login", {method:"POST"})</script>' });
    });
    if (mode === 'timeout') await page.locator('#never-appears').waitFor({ timeout: 0 });
    if (mode === 'stalled_close') page.close = () => new Promise(() => {});
    return portalLogin(page, { login: { username: 'fixture', password: 'fixture' } });
  };
  const result = withBrowser(chromium, { HOME: '/tmp', PATH: process.env.PATH }, deadline,
    operation, (event, pid) => events.push({ event, pid }), mode === 'stalled_close' ? 100 : 5000);
  if (mode === 'denied') await assert.rejects(result, error => error.message === '');
  else if (mode === 'timeout') await assert.rejects(result, /LOGIN_TIMEOUT/);
  else assert.equal(await result, 'fixture');
  assert.deepEqual(events.map(e => e.event), mode === 'stalled_close'
    ? ['launch', 'started', 'force_close', 'reaped'] : ['launch', 'started', 'reaped']);
  assert.equal(events[1].pid, events.at(-1).pid);
  assert.throws(() => process.kill(events[1].pid, 0), { code: 'ESRCH' });
}

async function remainingProcesses() {
  const found = [];
  for (const pid of await readdir('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
      if (/\) Z /.test(stat) || /\((?:headless_shell|chrome[^)]*|chromium[^)]*)\)/.test(stat)) found.push(stat.split(' ').slice(0, 4).join(' '));
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error;
    }
  }
  return found;
}

module.exports = { scenario, remainingProcesses };

if (require.main === module && process.argv[2] === '--scenario') {
  scenario(process.argv[3]).catch(error => { console.error(error); process.exitCode = 1; });
} else if (require.main === module) {
  const { test } = require('node:test');
  for (let cycle = 1; cycle <= 3; cycle++) {
    for (const mode of scenarios) {
      test(`cycle ${cycle} / ${mode}: no surviving browser or zombie`, async () => {
        const run = promisify(execFile)(process.execPath, [__filename, '--scenario', mode], { timeout: 35000 });
        if (mode === 'killed_helper') await assert.rejects(run, { signal: 'SIGKILL', killed: false });
        else await run;
        let found = await remainingProcesses();
        for (let i = 0; found.length && i < 20; i++) {
          await delay(50);
          found = await remainingProcesses();
        }
        assert.deepEqual(found, []);
      });
    }
  }
}
