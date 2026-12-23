// The numbers in fixtures/features.json come from a well-known C++ library. fixtures/make/features.py made them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { melFrames, stackFrames } from '../../docs/js/engine/features.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const expected = readJson('../fixtures/features.json');
const averages = readJson('../../docs/model/sensevoice.json');

// The same sound as in features.py: two tones and a little noise, then silence.
// Whole numbers only, so both languages get exactly the same samples.
function testSound() {
  let seed = 1;
  return Float32Array.from({ length: 1620 }, (_, i) => {
    seed = (seed * 75 + 74) % 65537;       // a very simple random number generator
    if (i >= 1000) return 0;
    const low = 6000 * Math.sin((2 * Math.PI * 220 * i) / 16000);
    const high = 2500 * Math.sin((2 * Math.PI * 3100 * i) / 16000);
    return Math.floor(low + high + (seed % 401) + 0.5) / 32768;
  });
}

// The library calculates with fewer digits than JavaScript, so the last digits may differ.
function assertClose(actual, wanted) {
  assert.equal(actual.length, wanted.length);
  const worst = Math.max(...wanted.map((value, i) => Math.abs(value - actual[i])));
  assert.ok(worst < 0.001, `the numbers are up to ${worst} apart`);
}

test('melFrames gives the same numbers as the C++ library', () => {
  assertClose(melFrames(testSound()), expected.mel.flat());
});

test('stackFrames gives the same rows as the Python version', () => {
  const { data, rows } = stackFrames(melFrames(testSound()), averages.shift, averages.scale);
  assert.equal(rows, expected.stacked.length);
  assertClose(data, expected.stacked.flat());
});

test('a row is 7 frames, and the next row starts 6 frames later', () => {
  // 8 frames. All 80 numbers of a frame are its own frame number, so the order is easy to see.
  const frames = Float32Array.from({ length: 8 * 80 }, (_, i) => Math.floor(i / 80));
  const { data } = stackFrames(frames, new Float32Array(560), new Float32Array(560).fill(1));
  const order = Array.from(data).filter((_, i) => i % 80 === 0);
  assert.deepEqual(order, [
    0, 0, 0, 0, 1, 2, 3,       // the first frame is repeated 3 times in front
    3, 4, 5, 6, 7, 7, 7,       // the last frame fills up the last row
  ]);
});

test('a sound shorter than one frame gives nothing, and does not crash', () => {
  assert.equal(melFrames(new Float32Array(399)).length, 0);
  assert.equal(melFrames(new Float32Array(400)).length, 80);
  assert.equal(stackFrames(new Float32Array(0), averages.shift, averages.scale).rows, 0);
});
