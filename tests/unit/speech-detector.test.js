// The fixture holds what the detector model answered for four sounds, and the segments that the real
// sherpa-onnx detector cut from them. fixtures/make/speech-detector.py made it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SpeechDetector, WINDOW } from '../../docs/js/engine/speech-detector.js';

const sounds = JSON.parse(readFileSync(new URL('../fixtures/speech-detector.json', import.meta.url), 'utf8'));

function segmentsOf(probabilities) {
  const detector = new SpeechDetector();
  const segments = probabilities.map((probability) => detector.push(probability));
  segments.push(detector.finish(probabilities.length * WINDOW));
  return segments.filter(Boolean).map(({ start, end }) => [start, end]);
}

for (const { name, probabilities, segments } of sounds) {
  test(`cuts ${name} exactly like the real detector`, () => {
    assert.deepEqual(segmentsOf(probabilities), segments);
  });
}

test('silence gives no segments', () => {
  assert.deepEqual(segmentsOf(Array(200).fill(0.01)), []);
});

test('speech from the very first moment starts at 0, not before it', () => {
  assert.equal(segmentsOf([...Array(20).fill(0.9), ...Array(20).fill(0.01)])[0][0], 0);
});

test('a click that is too short to be speech gives no segment', () => {
  assert.deepEqual(segmentsOf([...Array(20).fill(0.01), 0.9, 0.9, ...Array(20).fill(0.01)]), []);
});
