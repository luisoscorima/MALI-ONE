import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const origin = 'https://mali.test';
const workerSource = readFileSync(new URL('../public/screen-cast-sw.js', import.meta.url), 'utf8');
const clientSource = readFileSync(new URL('../src/lib/screen-cast-offline.ts', import.meta.url), 'utf8');
const clientModule = ts.transpileModule(clientSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const response = (body, type, status = 200) =>
  new Response(body, { status, headers: { 'content-type': type } });

function createWorker(fetch, options = {}) {
  const listeners = new Map();
  const entries = new Map();
  const lifecycle = [];
  const readKey = (input) => new URL(typeof input === 'string' ? input : input.url, origin).href;
  const cache = {
    async match(key) { return entries.get(readKey(key))?.clone(); },
    async put(key, value) { entries.set(readKey(key), value.clone()); },
  };
  vm.runInNewContext(workerSource, {
    URL, fetch, clearTimeout, setTimeout: options.setTimeout ?? setTimeout,
    caches: {
      open: options.open ?? (async () => cache),
    },
    self: {
      location: { origin },
      addEventListener: (name, listener) => listeners.set(name, listener),
      skipWaiting: async () => { lifecycle.push('skipWaiting'); },
      clients: { claim: async () => { lifecycle.push('claim'); } },
    },
  });
  return {
    cache,
    lifecycle,
    async runLifecycle(name) {
      let pending;
      listeners.get(name)({ waitUntil: (value) => { pending = value; } });
      await pending;
    },
    dispatch(path, override = {}) {
      const request = {
        url: new URL(path, origin).href, method: 'GET',
        mode: 'cors', headers: new Headers(), destination: '', ...override,
      };
      let response;
      let background;
      listeners.get('fetch')({
        request,
        respondWith: (value) => { response = value; },
        waitUntil: (value) => { background = value; },
      });
      return { response, background };
    },
  };
}

test('the replacement can activate even when legacy CacheStorage is stuck', async () => {
  const worker = createWorker(() => { throw new Error('Unexpected network'); }, {
    open: () => new Promise(() => undefined),
  });
  await worker.runLifecycle('install');
  await worker.runLifecycle('activate');
  assert.deepEqual(worker.lifecycle, ['skipWaiting', 'claim']);
});

test('a healthy HTML, script and image response bypasses pending CacheStorage', async () => {
  const calls = [];
  const worker = createWorker(async (request) => {
    calls.push(request.url);
    if (request.mode === 'navigate') return response('live HTML', 'text/html');
    if (request.destination === 'image') return response('live image', 'image/jpeg');
    return response('live JS', 'application/javascript');
  }, { open: () => new Promise(() => undefined) });
  const paths = [
    ['/screen-cast?id=lobby', { mode: 'navigate' }, 'live HTML'],
    ['/assets/kiosk-AbCd1234.js', {}, 'live JS'],
    ['/api/screen-cast/media?src=still.jpg', { destination: 'image' }, 'live image'],
  ];
  for (const [path, request, body] of paths) {
    assert.equal(await (await worker.dispatch(path, request).response).text(), body);
  }
  assert.equal(calls.length, paths.length);
});

test('a cached image is used only after a transient network failure', async () => {
  let status = 200;
  const path = '/api/screen-cast/media?src=still.jpg';
  const worker = createWorker(async () => status === 200
    ? response('fresh image', 'image/jpeg')
    : response('gateway error', 'text/html', status));
  await worker.cache.put(path, response('cached image', 'image/jpeg'));
  const request = { destination: 'image' };
  assert.equal(await (await worker.dispatch(path, request).response).text(), 'fresh image');
  status = 503;
  assert.equal(await (await worker.dispatch(path, request).response).headers.get('content-type'), 'image/jpeg');
  status = 404;
  assert.equal((await worker.dispatch(path, request).response).status, 404);
});

test('an invalid MIME cached under an image URL never becomes fallback', async () => {
  const path = '/api/screen-cast/media?src=still.jpg';
  const worker = createWorker(async () => response('unavailable', 'text/html', 503));
  await worker.cache.put(path, response('invalid backup', 'text/html'));
  assert.equal((await worker.dispatch(path, { destination: 'image' }).response).status, 503);
});

test('an offline storage lookup cannot suppress a retryable response indefinitely', async () => {
  const worker = createWorker(async () => response('unavailable', 'text/html', 503), {
    open: () => new Promise(() => undefined),
    setTimeout(callback) { return setTimeout(callback, 0); },
  });
  assert.equal((await worker.dispatch('/screen-cast', { mode: 'navigate' }).response).status, 503);
});

test('the last bootable shell is preserved until the new bundle is saved', async () => {
  const oldAsset = '/assets/kiosk-oldBuild.js';
  const newAsset = '/assets/kiosk-newBuild.js';
  const html = (asset) => response('<script src="' + asset + '"></script>', 'text/html');
  let online = true;
  const worker = createWorker(async (request) => {
    if (!online) throw new Error('Network unavailable');
    return request.mode === 'navigate' ? html(newAsset) : response('module', 'application/javascript');
  });
  await worker.cache.put('/screen-cast', html(oldAsset));
  await worker.cache.put(oldAsset, response('old module', 'application/javascript'));
  await worker.dispatch('/screen-cast?id=lobby', { mode: 'navigate' }).background;
  online = false;
  const fallback = worker.dispatch('/screen-cast/?id=lobby', { mode: 'navigate' });
  assert.match(await (await fallback.response).text(), /oldBuild/);
  online = true;
  await worker.dispatch(newAsset).background;
  online = false;
  assert.match(await (await worker.dispatch('/screen-cast?id=lobby', { mode: 'navigate' }).response).text(), /newBuild/);
});

test('configuration requests, video streams and the recovery route are native', () => {
  const worker = createWorker(() => { throw new Error('Unexpected interception'); });
  assert.equal(worker.dispatch('/api/screen-cast/screens/lobby/config').response, undefined);
  assert.equal(worker.dispatch('/api/screen-cast/media?src=clip.mp4', { destination: 'video' }).response, undefined);
  assert.equal(worker.dispatch('/api/screen-cast/media?src=clip.mp4', {
    headers: new Headers({ Range: 'bytes=0-' }),
  }).response, undefined);
  assert.equal(worker.dispatch('/kiosk?id=lobby', { mode: 'navigate' }).response, undefined);
});

test('the canonical player registers the network worker and recovery only updates legacy scope', async () => {
  const calls = [];
  for (const pathname of ['/screen-cast', '/kiosk']) {
    const exports = {};
    vm.runInNewContext(clientModule, {
      URL, exports, window: { location: { origin, pathname } },
      navigator: { serviceWorker: {
        async register(url, options) { calls.push([url, options.scope, options.updateViaCache]); },
        async getRegistration(scope) {
          assert.equal(scope, origin + '/screen-cast');
          return {
            scope, active: { scriptURL: origin + '/screen-cast-sw.js?build=prior' },
            async update() { calls.push('legacy update'); },
          };
        },
      } },
    });
    await exports.startScreenCastNetworkWorker();
  }
  assert.deepEqual(calls, [['/screen-cast-sw.js', '/screen-cast', 'none'], 'legacy update']);
});
