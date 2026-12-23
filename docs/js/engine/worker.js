// The engine room. It runs in a Web Worker, a second thread, so the page never freezes while it works.
//
// The page sends:    { type: 'load', threads }
//                    { type: 'transcribe', job, samples, settings }
//                    { type: 'cancel' }
// The worker sends:  { type: 'ready', threads }
//                    { type: 'progress', job, seconds }       how far into the recording it has got
//                    { type: 'line', job, start, end, text }  times in seconds
//                    { type: 'finished', job, milliseconds }
//                    { type: 'failed', job, message }
import '../config.js';
import * as ort from '../../vendor/onnxruntime-web/ort.wasm.min.mjs';
import { readModelFile, readModelText } from '../model-store.js';
import { SpeechDetector, WINDOW } from './speech-detector.js';
import { ClipJoiner, widen } from './clips.js';
import { SenseVoice, toLine } from './sensevoice.js';

const { SAMPLE_RATE, ENGINE_DIR } = self.ZH;
const APP_ROOT = new URL('../../', import.meta.url);   // the folder index.html is in

let recogniser = null;
let detectorModel = null;
let currentJob = 0;      // a new job, or a cancel, changes this number, and the old job stops by itself

self.onmessage = async ({ data: message }) => {
  try {
    if (message.type === 'load') await load(message.threads);
    if (message.type === 'cancel') currentJob = 0;
    if (message.type === 'transcribe') {
      currentJob = message.job;
      await transcribe(message);
    }
  } catch (error) {
    console.error(error);
    self.postMessage({ type: 'failed', job: message.job ?? 0, message: String(error?.message ?? error) });
  }
};

async function load(threads) {
  ort.env.wasm.wasmPaths = new URL(ENGINE_DIR, APP_ROOT).href;
  ort.env.wasm.numThreads = threads;   // more than one needs the two headers that sw.js adds

  const info = JSON.parse(await readModelText('sensevoice.json'));
  info.tokens = (await readModelText('tokens.txt')).split('\n');
  detectorModel = await ort.InferenceSession.create(await readModelFile('silero_vad.onnx'), { executionProviders: ['wasm'] });
  recogniser = await SenseVoice.load(ort, await readModelFile('sensevoice-small.int8.onnx'), info);
  self.postMessage({ type: 'ready', threads });
}

async function transcribe({ job, samples, settings }) {
  const started = performance.now();
  const detector = new SpeechDetector({ threshold: settings.threshold, sampleRate: SAMPLE_RATE });
  const joiner = new ClipJoiner({ join: settings.joinShortClips, sampleRate: SAMPLE_RATE });
  let previousEnd = 0;

  const recognise = async (clip) => {
    const { start, end, breaks } = widen(clip, previousEnd, samples.length, SAMPLE_RATE);
    previousEnd = clip.end;
    const characters = await recogniser.recognise(samples.subarray(start, end));
    const text = toLine(characters, breaks.map((sample) => (sample - start) / SAMPLE_RATE));
    if (text && job === currentJob) {
      self.postMessage({ type: 'line', job, start: start / SAMPLE_RATE, end: end / SAMPLE_RATE, text });
    }
  };

  // The detector remembers what it heard last. These two tables are its memory.
  let h = new ort.Tensor('float32', new Float32Array(128), [2, 1, 64]);
  let c = new ort.Tensor('float32', new Float32Array(128), [2, 1, 64]);

  // Walk through the recording 32 ms at a time. As soon as a clip is complete, recognise it.
  let lastBreak = performance.now();
  for (let position = 0; position + WINDOW <= samples.length; position += WINDOW) {
    const x = new ort.Tensor('float32', samples.slice(position, position + WINDOW), [1, WINDOW]);
    const answer = await detectorModel.run({ x, h, c });
    if (job !== currentJob) return;
    h = answer.new_h;
    c = answer.new_c;

    const segment = detector.push(answer.prob.data[0]);
    if (segment) for (const clip of joiner.add(segment)) await recognise(clip);
    if (job !== currentJob) return;

    // Ten times a second, report and take a real break. "await" alone isn't one: without this pause the
    // page's messages, such as "cancel", would have to wait until the whole recording is done.
    if (performance.now() - lastBreak > 100) {
      self.postMessage({ type: 'progress', job, seconds: position / SAMPLE_RATE });
      await new Promise((resolve) => setTimeout(resolve));
      if (job !== currentJob) return;
      lastBreak = performance.now();
    }
  }
  const last = detector.finish(samples.length);
  const rest = [...(last ? joiner.add(last) : []), ...joiner.finish()];
  for (const clip of rest) {
    await recognise(clip);
    if (job !== currentJob) return;
  }
  self.postMessage({ type: 'finished', job, milliseconds: Math.round(performance.now() - started) });
}
