// Turns sound into the table of numbers the speech model was trained on.
//
// The model never sees the sound wave itself. It sees a kind of picture of it:
//   1. Cut the sound into short frames: 25 ms long, a new one every 10 ms.
//   2. For each frame, measure the energy in 80 pitch bands, from low to high. The bands follow the
//      "mel" scale: narrow for low sounds and wide for high ones, like the human ear.
//   3. Stack 7 neighbouring frames into one row and move on by 6 frames. One row then covers 60 ms.
//   4. Shift and scale every column by averages that came with the model.
//
// Each step must match what the model saw in training, or the text comes out worse. The unit tests
// compare this file with numbers from an independent Python version.

const FRAME_LENGTH = 400;        // 25 ms at 16,000 samples a second
const FRAME_STEP = 160;          // 10 ms
const FFT_SIZE = 512;            // the next power of two above 400
const BANDS = 80;
const STACK = 7;                 // frames per row
const STACK_STEP = 6;            // frames to move on for the next row
const SMALLEST = 1.1920928955078125e-7;   // stops log(0), which is minus infinity

export const ROW_SIZE = BANDS * STACK;                      // 560 numbers per row
export const SECONDS_PER_ROW = (STACK_STEP * FRAME_STEP) / 16000;   // 0.06

const toMel = (hertz) => 1127 * Math.log(1 + hertz / 700);

// A soft-edged window: it fades each frame in and out, so the cut edges don't sound like clicks.
const hamming = Float64Array.from({ length: FRAME_LENGTH },
  (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1)));

const melBands = makeMelBands();

// Each band is a triangle over the FFT's pitches: { first pitch, the weights from there on }.
function makeMelBands() {
  const low = toMel(20);
  const step = (toMel(8000) - low) / (BANDS + 1);
  return Array.from({ length: BANDS }, (_, band) => {
    const left = low + band * step;
    const centre = left + step;
    const right = centre + step;
    let first = -1;
    const weights = [];
    for (let k = 0; k < FFT_SIZE / 2; k++) {
      const mel = toMel((k * 16000) / FFT_SIZE);
      if (mel <= left || mel >= right) continue;
      if (first < 0) first = k;
      weights.push(mel <= centre ? (mel - left) / step : (right - mel) / step);
    }
    return { first, weights: Float64Array.from(weights) };
  });
}

// The fast Fourier transform: how much of each pitch is in the frame. It works in place on two
// arrays, the "real" and "imaginary" halves of the numbers.
const cosTable = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT_SIZE));
const sinTable = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FFT_SIZE));

export function fft(re, im) {
  // First put the samples in "bit-reversed" order...
  for (let i = 1, j = 0; i < FFT_SIZE; i++) {
    let bit = FFT_SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  // ...then combine pairs, then pairs of pairs, and so on up to the full size.
  for (let size = 2; size <= FFT_SIZE; size *= 2) {
    const half = size / 2;
    const tableStep = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k++) {
        const cos = cosTable[k * tableStep];
        const sin = -sinTable[k * tableStep];
        const a = start + k;
        const b = a + half;
        const x = re[b] * cos - im[b] * sin;
        const y = re[b] * sin + im[b] * cos;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

// Steps 1 and 2. Returns one Float32Array with 80 numbers per frame, one frame after another.
export function melFrames(samples) {
  const count = samples.length < FRAME_LENGTH ? 0 : 1 + Math.floor((samples.length - FRAME_LENGTH) / FRAME_STEP);
  const out = new Float32Array(count * BANDS);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);

  for (let f = 0; f < count; f++) {
    const start = f * FRAME_STEP;
    // Samples run from -1 to 1 here, but the model was trained on 16-bit sound (-32768 to 32767).
    let mean = 0;
    for (let i = 0; i < FRAME_LENGTH; i++) mean += samples[start + i];
    mean /= FRAME_LENGTH;
    re.fill(0);
    im.fill(0);
    let previous = (samples[start] - mean) * 32768;
    for (let i = 0; i < FRAME_LENGTH; i++) {
      const value = (samples[start + i] - mean) * 32768;
      re[i] = (value - 0.97 * previous) * hamming[i];   // "pre-emphasis" lifts the quiet high sounds
      previous = value;
    }
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      const { first, weights } = melBands[b];
      let energy = 0;
      for (let w = 0; w < weights.length; w++) {
        const k = first + w;
        energy += weights[w] * (re[k] * re[k] + im[k] * im[k]);
      }
      out[f * BANDS + b] = Math.log(Math.max(energy, SMALLEST));
    }
  }
  return out;
}

// Steps 3 and 4. "shift" and "scale" are the model's own averages, 560 numbers each.
// The first frame is repeated 3 times at the start, and the last one fills up the final row, so the
// beginning and the end of a clip get as much attention as the middle.
export function stackFrames(frames, shift, scale) {
  const count = frames.length / BANDS;
  const rows = Math.ceil(count / STACK_STEP);
  const out = new Float32Array(rows * ROW_SIZE);
  const before = (STACK - 1) / 2;
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < STACK; s++) {
      const frame = Math.min(Math.max(r * STACK_STEP + s - before, 0), count - 1);
      for (let b = 0; b < BANDS; b++) {
        const column = s * BANDS + b;
        out[r * ROW_SIZE + column] = (frames[frame * BANDS + b] + shift[column]) * scale[column];
      }
    }
  }
  return { data: out, rows };
}
