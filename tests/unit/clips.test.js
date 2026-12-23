import test from 'node:test';
import assert from 'node:assert/strict';
import { ClipJoiner, widen } from '../../docs/js/engine/clips.js';

const RATE = 16000;

// Gives segments to a joiner, one by one. Everything goes in and comes out in seconds:
// [start, end] in, [start, end, breaks] out.
function join(segments, options) {
  const joiner = new ClipJoiner(options);
  const clips = segments.flatMap(([start, end]) => joiner.add({ start: start * RATE, end: end * RATE }));
  clips.push(...joiner.finish());
  return clips.map(({ start, end, breaks }) => [start / RATE, end / RATE, breaks.map((at) => at / RATE)]);
}

test('a short clip joins the next one, with a break in the middle of the pause', () => {
  assert.deepEqual(join([[1, 1.5], [2.5, 5]]), [[1, 5, [2]]]);
});

test('a short clip stays alone when the next one starts 3 seconds later', () => {
  assert.deepEqual(join([[1, 1.5], [4.5, 6]]), [[1, 1.5, []], [4.5, 6, []]]);
});

test('a long clip does not join the next one', () => {
  assert.deepEqual(join([[1, 2], [2.5, 4]]), [[1, 2, []], [2.5, 4, []]]);
});

test('short clips keep joining until the result is long enough', () => {
  assert.deepEqual(join([[1, 1.25], [1.5, 1.75], [2, 4], [4.5, 6]]), [[1, 4, [1.375, 1.875]], [4.5, 6, []]]);
});

test('nothing is joined when the setting is off', () => {
  assert.deepEqual(join([[1, 1.5], [2.5, 5]], { join: false }), [[1, 1.5, []], [2.5, 5, []]]);
});

test('finish() hands out a short clip at the very end, once', () => {
  const joiner = new ClipJoiner();
  assert.deepEqual(joiner.add({ start: 0, end: 8000 }), []);       // it waits for the next segment
  assert.deepEqual(joiner.finish(), [{ start: 0, end: 8000, breaks: [] }]);
  assert.deepEqual(joiner.finish(), []);
});

test('widen adds 0.1 s in front and 0.2 s behind, and keeps the breaks', () => {
  const clip = { start: 16000, end: 32000, breaks: [20000] };
  assert.deepEqual(widen(clip, 0, 160000), { start: 14400, end: 35200, breaks: [20000] });
});

test('widen stops at the previous clip and at both ends of the recording', () => {
  assert.equal(widen({ start: 16000, end: 32000 }, 15000, 160000).start, 15000);
  assert.equal(widen({ start: 500, end: 32000 }, 0, 160000).start, 0);
  assert.equal(widen({ start: 16000, end: 32000 }, 0, 33000).end, 33000);
});
