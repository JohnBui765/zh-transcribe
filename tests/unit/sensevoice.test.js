import test from 'node:test';
import assert from 'node:assert/strict';
import { readAnswers, toLine } from '../../docs/js/engine/sensevoice.js';

const TOKENS = ['<blank>', '你', '好', '吗'];
const INTRO = [3, 3, 3, 3];       // the model's first 4 answers are not text

// Builds the model's table of scores, one row per answer. The wanted answer gets the best score.
// Returns what readAnswers makes of it, for example "你 0.00, 好 0.12".
function read(answers) {
  const scores = new Float32Array(answers.length * TOKENS.length).fill(-5);
  answers.forEach((answer, row) => { scores[row * TOKENS.length + answer] = -1; });
  return readAnswers(scores, answers.length, TOKENS.length, TOKENS)
    .map(({ text, time }) => `${text} ${time.toFixed(2)}`).join(', ');
}

test('the first 4 answers are skipped, and the time starts after them', () => {
  assert.equal(read([...INTRO, 1, 2]), '你 0.00, 好 0.06');
  assert.equal(read([...INTRO, 3]), '吗 0.00');       // also when the text starts with the same answer
});

test('a run of the same answer counts once', () => {
  assert.equal(read([...INTRO, 1, 1, 1, 2]), '你 0.00, 好 0.18');
});

test('blanks are dropped, but a blank between two equal answers keeps both', () => {
  assert.equal(read([...INTRO, 0, 1, 0, 0, 1, 0]), '你 0.06, 你 0.24');
  assert.equal(read([...INTRO, 0, 0]), '');
});

// "第一" at 0.1 s, then a pause, then "书包" from 2 s.
const spoken = [{ text: '第', time: 0.1 }, { text: '一', time: 0.3 }, { text: '书', time: 2 }, { text: '包', time: 2.2 }];

test('toLine puts a space where the speaker paused', () => {
  assert.equal(toLine(spoken), '第一书包');
  assert.equal(toLine(spoken, [1]), '第一 书包');
});

test('toLine never writes double spaces, or a space at the start or the end', () => {
  assert.equal(toLine(spoken, [0.05, 1, 1.5, 9]), '第一 书包');
  assert.equal(toLine([], [1]), '');
});

test('toLine turns ▁, the sign of the model for a space, into a space', () => {
  assert.equal(toLine([{ text: '▁I', time: 0 }, { text: '▁like', time: 0.2 }, { text: '茶', time: 0.4 }]), 'I like茶');
});
