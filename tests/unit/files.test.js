// Checks the published folder, docs/: is everything there, undamaged, and safe next to my other apps?
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const allFiles = readdirSync(join(root, 'docs'), { recursive: true })
  .map((path) => `docs/${path.replaceAll('\\', '/')}`)
  .filter((path) => statSync(join(root, path)).isFile());

test('docs/sw.js lists the files as they are now', () => {
  const check = spawnSync(process.execPath, [join(root, 'tools/update-sw.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('the licence in docs/ is the same as the one of the repository', () => {
  assert.equal(read('docs/LICENSE.txt'), read('LICENSE'));
});

test('the model files match model.json, and the parts join to the whole model', () => {
  for (const file of JSON.parse(read('docs/model/model.json')).files) {
    const pieces = (file.parts ?? [file]).map((piece) => {
      const bytes = readFileSync(join(root, 'docs/model', piece.name));
      assert.equal(bytes.length, piece.size, piece.name);
      assert.equal(sha256(bytes), piece.sha256, piece.name);
      return bytes;
    });
    const whole = Buffer.concat(pieces);
    assert.equal(whole.length, file.size, file.name);
    assert.equal(sha256(whole), file.sha256, file.name);
  }
});

test('no file is larger than 25 MiB', () => {
  const tooLarge = allFiles.filter((path) => statSync(join(root, path)).size > 25 * 1024 * 1024);
  assert.deepEqual(tooLarge, []);
});

test('the manifest has a fixed id, so an installed app stays the same app', () => {
  assert.equal(JSON.parse(read('docs/manifest.webmanifest')).id, '/zh-transcribe/');
});

test('nothing is fetched from another website', () => {
  for (const path of allFiles.filter((name) => /\.(html|css|js|mjs|webmanifest)$/.test(name))) {
    const text = read(path).replace(/<a [^>]*>/g, '');           // links that people click are fine
    // An address that gets fetched stands right behind a quote or, in CSS, behind "url(".
    // An address in the middle of a comment or a message doesn't count.
    assert.doesNotMatch(text, /(["'`]|url\()\s*((https?|wss?):)?\/\/\w/, path);
  }
});

// All my web apps share one address, and so one cache storage. A mistake here could throw away the
// files of another app.

test('the code opens caches only by the two names of this app', () => {
  const code = allFiles.filter((path) => /^docs\/(sw\.js|js\/.*\.js)$/.test(path)).map(read).join('\n');
  const names = new Set([...code.matchAll(/caches\.open\((.*?)\)/g)].map((match) => match[1]));
  assert.deepEqual([...names].sort(), ['MODEL_CACHE', 'SHELL_CACHE']);
  assert.doesNotMatch(code.replace(/\/\/.*$/gm, ''), /caches\.match\(/);     // it searches the caches of every app
});

test('an update deletes the old files of this app and nothing else', async () => {
  const before = ['another-app-v3', 'zh-transcribe-model-v1', 'zh-transcribe-shell-old'];
  const { cacheNames: after } = await updateFrom(before);
  const added = after.filter((name) => !before.includes(name));
  assert.deepEqual(after.filter((name) => before.includes(name)), ['another-app-v3', 'zh-transcribe-model-v1']);
  assert.equal(added.length, 1);
  assert.match(added[0], /^zh-transcribe-shell-\w+$/);
});

// Without these two headers the engine gets one processor thread instead of several. They must be in the
// stored copy: adding them while handing a file out made the app hang during updates.
test('every stored file carries the two headers for threads', async () => {
  const { files } = await updateFrom([]);
  assert.ok(files.size > 20);
  for (const [name, response] of files) {
    assert.equal(response.headers.get('Cross-Origin-Opener-Policy'), 'same-origin', name);
    assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'), 'require-corp', name);
  }
});

// Runs the real sw.js in a pretend browser that already has some caches. Returns what it has afterwards.
async function updateFrom(names) {
  const stored = new Set(names);
  const files = new Map();
  const listeners = {};
  const browser = {
    caches: {
      keys: async () => [...stored],
      delete: async (name) => stored.delete(name),
      open: async (name) => { stored.add(name); return { put: async (file, response) => { files.set(file, response); } }; },
    },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (type, listener) => { listeners[type] = listener; },
    importScripts: (path) => vm.runInContext(read(`docs/${path}`), browser),
    fetch: async () => new Response('the file'),
    Headers,
    Response,
  };
  browser.self = browser;
  vm.createContext(browser);
  vm.runInContext(read('docs/sw.js'), browser);
  for (const type of ['install', 'activate']) {
    // waitUntil() is how a service worker tells the browser which work it has to wait for.
    await new Promise((resolve) => listeners[type]({ waitUntil: resolve }));
  }
  return { cacheNames: [...stored], files };
}
