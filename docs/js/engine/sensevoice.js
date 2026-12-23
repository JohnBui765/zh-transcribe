// The speech model: SenseVoice-small. It turns one clip of sound into Chinese characters.
import { melFrames, stackFrames, ROW_SIZE, SECONDS_PER_ROW } from './features.js';

// Settings the model takes as numbers (from its own description).
const LANGUAGE_CHINESE = 3;
const WITHOUT_PUNCTUATION = 15;   // 14 adds punctuation, but it also turned 十 into "1"

// The first 4 answers describe the clip (language, mood, kind of sound, punctuation). They aren't text.
const INTRO_ROWS = 4;
const BLANK = 0;                  // the model's way of saying "nothing new here"

export class SenseVoice {
  constructor(ort, session, info) {
    this.ort = ort;
    this.session = session;
    this.shift = Float32Array.from(info.shift);
    this.scale = Float32Array.from(info.scale);
    this.tokens = info.tokens;    // the text that belongs to each answer number
  }

  static async load(ort, modelBytes, info) {
    const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });
    return new SenseVoice(ort, session, info);
  }

  // Returns [{ text, time }]: usually one character each, with its time in seconds from the clip's start.
  async recognise(samples) {
    const { data, rows } = stackFrames(melFrames(samples), this.shift, this.scale);
    if (rows === 0) return [];

    const { Tensor } = this.ort;
    const answer = await this.session.run({
      x: new Tensor('float32', data, [1, rows, ROW_SIZE]),
      x_length: new Tensor('int32', Int32Array.of(rows), [1]),
      language: new Tensor('int32', Int32Array.of(LANGUAGE_CHINESE), [1]),
      text_norm: new Tensor('int32', Int32Array.of(WITHOUT_PUNCTUATION), [1]),
    });
    const [, answerRows, vocabulary] = answer.logits.dims;
    return readAnswers(answer.logits.data, answerRows, vocabulary, this.tokens);
  }
}

// For every row the model scores all 25,055 possible answers. Take the best one per row, skip the
// blanks, and count a run of the same answer once ("CTC greedy decoding").
export function readAnswers(scores, rows, vocabulary, tokens) {
  const out = [];
  let previous = BLANK;
  for (let r = INTRO_ROWS; r < rows; r++) {
    const from = r * vocabulary;
    let best = 0;
    for (let v = 1; v < vocabulary; v++) {
      if (scores[from + v] > scores[from + best]) best = v;
    }
    if (best !== BLANK && best !== previous) {
      out.push({ text: tokens[best], time: (r - INTRO_ROWS) * SECONDS_PER_ROW });
    }
    previous = best;
  }
  return out;
}

// Joins the characters into one line, with a space wherever the speaker paused between joined clips.
// "breaks" are times in seconds from the clip's start. ▁ is the model's own sign for a space.
export function toLine(characters, breaks = []) {
  let line = '';
  let next = 0;
  for (const { text, time } of characters) {
    while (next < breaks.length && time > breaks[next]) {
      line += ' ';
      next++;
    }
    line += text;
  }
  return line.replaceAll('▁', ' ').replace(/ +/g, ' ').trim();
}
