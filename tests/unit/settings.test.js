import test from 'node:test';
import assert from 'node:assert/strict';

// The app's values live on "self", which only a browser has. This gives Node one too.
// It must happen before the imports, so they are written as await import(...).
globalThis.self = globalThis;
await import('../../docs/js/config.js');
const { readSettings, thresholdFor } = await import('../../docs/js/settings.js');

test('the slider runs from 0.50 (ignores more noise) to 0.15 (catches quieter words)', () => {
  assert.deepEqual([1, 6, 8].map(thresholdFor), [0.5, 0.25, 0.15]);
});

test('the slider starts at 0.25, the value the speech detector was tuned with', () => {
  globalThis.localStorage = { getItem: () => null };
  assert.equal(thresholdFor(readSettings().sensitivity), 0.25);
});

test('rubbish in localStorage gives the normal settings', () => {
  const normal = { sensitivity: 6, join: true, includeTimes: false };
  globalThis.localStorage = { getItem: () => '{oops' };
  assert.deepEqual(readSettings(), normal);
  globalThis.localStorage = { getItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(readSettings(), normal);
});
