import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, transcriptText, textFile, textFileName } from '../../docs/js/text.js';

test('clock writes minutes and seconds, and hours only when needed', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(59.99), '0:59');
  assert.equal(clock(83.4), '1:23');
  assert.equal(clock(3599), '59:59');
  assert.equal(clock(3723), '1:02:03');
});

test('transcriptText writes one line of text per line, and skips the empty ones', () => {
  const lines = [{ start: 0.6, text: '你好' }, { start: 5, text: ' ' }, { start: 83.4, text: ' 第一 书包 ' }];
  assert.equal(transcriptText(lines), '你好\n第一 书包');
  assert.equal(transcriptText(lines, { includeTimes: true }), '[0:00] 你好\n[1:23] 第一 书包');
});

test('textFileName swaps the ending of the audio file for .txt', () => {
  assert.equal(textFileName('模拟测练.mp3'), '模拟测练.txt');
  assert.equal(textFileName('Bai 3.4.m4a'), 'Bai 3.4.txt');
  assert.equal(textFileName('recording'), 'recording.txt');
  assert.equal(textFileName('.mp3'), 'transcript.txt');
});

test('textFile starts with the UTF-8 mark and uses Windows line ends', async () => {
  const bytes = Buffer.from(await textFile('你好\n再见').arrayBuffer());
  assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.equal(bytes.subarray(3).toString('utf8'), '你好\r\n再见\r\n');
});
