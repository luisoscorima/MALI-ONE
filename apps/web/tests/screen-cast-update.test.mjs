import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/screen-cast-update.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function createUpdater({ remote, attemptedBuild, hangFirstRequest = false }) {
  const listeners = new Map();
  const timers = new Map();
  const navigations = [];
  const url = new URL('https://mali.test/screen-cast?id=lobby');
  if (attemptedBuild) url.searchParams.set('__sc_build', attemptedBuild);
  const location = { href: url.href, replace: (next) => navigations.push(next) };
  let requests = 0;
  let now = 0;
  let nextTimer = 0;
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, URL, AbortController, Date: { now: () => now },
    __SCREEN_CAST_BUILD_ID__: 'current',
    navigator: { serviceWorker: {
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name) => listeners.delete(name),
    } },
    document: { addEventListener() {}, removeEventListener() {} },
    window: {
      setTimeout(fn, delay) {
        timers.set(++nextTimer, { fn, delay });
        return nextTimer;
      },
      setInterval() {},
      clearInterval() {},
      clearTimeout(id) { timers.delete(id); },
      addEventListener() {},
      removeEventListener() {},
      history: { replaceState: (_state, _title, href) => { location.href = href; } },
      location,
    },
    fetch: async () => {
      requests += 1;
      if (requests === 1 && hangFirstRequest) return new Promise(() => undefined);
      return { ok: true, json: async () => ({ buildId: remote }) };
    },
  });
  return {
    start: exports.startScreenCastAutoUpdate,
    changed: () => listeners.get('controllerchange')?.(),
    runTimer(delay) {
      const match = [...timers].find(([, timer]) => timer.delay === delay);
      assert.ok(match);
      timers.delete(match[0]);
      now += delay;
      match[1].fn();
    },
    result: () => ({ requests, navigations, url: location.href }),
  };
}

test('activation on the current build leaves playback running and clears its attempt marker', async () => {
  const updater = createUpdater({ remote: 'current', attemptedBuild: 'current' });
  const stop = updater.start();
  await updater.changed();
  stop();
  await updater.changed();
  assert.deepEqual(updater.result(), {
    requests: 1, navigations: [], url: 'https://mali.test/screen-cast?id=lobby',
  });
});

test('a confirmed new build navigates once and preserves the screen identifier', async () => {
  const updater = createUpdater({ remote: 'newer' });
  updater.start();
  await Promise.all([updater.changed(), updater.changed()]);
  await updater.changed();
  assert.equal(updater.result().requests, 1);
  assert.deepEqual(updater.result().navigations, [
    'https://mali.test/screen-cast?id=lobby&__sc_build=newer',
  ]);
});

test('stale HTML carrying the current attempt marker does not loop', async () => {
  const updater = createUpdater({ remote: 'newer', attemptedBuild: 'newer' });
  updater.start();
  await updater.changed();
  assert.deepEqual(updater.result().navigations, []);
});

test('a pending version request releases the updater at its deadline', async () => {
  const updater = createUpdater({ remote: 'newer', hangFirstRequest: true });
  updater.start();
  const first = updater.changed();
  updater.runTimer(8_000);
  await first;
  assert.deepEqual(updater.result().navigations, []);
  await updater.changed();
  assert.equal(updater.result().navigations.length, 1);
});

test('a looping video only defers the update for three minutes', async () => {
  const updater = createUpdater({ remote: 'newer' });
  updater.start({ isVideoPlaying: () => true });
  await updater.changed();
  for (let seconds = 0; seconds < 179; seconds += 1) updater.runTimer(1_000);
  assert.deepEqual(updater.result().navigations, []);
  updater.runTimer(1_000);
  assert.equal(updater.result().navigations.length, 1);
});
