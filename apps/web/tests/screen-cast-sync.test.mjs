import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(
  new URL('../src/lib/screen-cast-sync.ts', import.meta.url),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function loadSyncModule() {
  const filename = path.join(__dirname, 'screen-cast-sync.compiled.cjs');
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(__dirname);
  const originalRequire = mod.require.bind(mod);
  mod.require = (id) => {
    if (id === '@/lib/screen-cast-offline') {
      return { isCorsCacheableMediaUrl: () => false };
    }
    return originalRequire(id);
  };
  mod._compile(outputText, filename);
  return mod.exports;
}

const { nextVideoItem } = loadSyncModule();

test('nextVideoItem returns the first video after the current slot', () => {
  const items = [
    { mediaType: 'image', mediaUrl: 'a.jpg', durationMs: 1_000 },
    { mediaType: 'gif', mediaUrl: 'b.gif', durationMs: 1_000 },
    { mediaType: 'video', mediaUrl: 'c.mp4', durationMs: 5_000 },
    { mediaType: 'image', mediaUrl: 'd.jpg', durationMs: 1_000 },
  ];
  assert.equal(nextVideoItem(items, 0)?.mediaUrl, 'c.mp4');
  assert.equal(nextVideoItem(items, 2)?.mediaUrl, 'c.mp4');
});

test('nextVideoItem wraps around the cyclic playlist', () => {
  const items = [
    { mediaType: 'video', mediaUrl: 'lead.mp4', durationMs: 5_000 },
    { mediaType: 'image', mediaUrl: 'still.jpg', durationMs: 1_000 },
  ];
  assert.equal(nextVideoItem(items, 0)?.mediaUrl, 'lead.mp4');
  assert.equal(nextVideoItem(items, 1)?.mediaUrl, 'lead.mp4');
});

test('nextVideoItem returns null when there is no video', () => {
  assert.equal(
    nextVideoItem(
      [
        { mediaType: 'image', mediaUrl: 'a.jpg', durationMs: 1_000 },
        { mediaType: 'gif', mediaUrl: 'b.gif', durationMs: 1_000 },
      ],
      0,
    ),
    null,
  );
  assert.equal(nextVideoItem([], 0), null);
});
