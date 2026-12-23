// Finds where somebody is speaking.
//
// A tiny model (Silero VAD) listens to 32 ms of sound at a time and answers one question: how likely
// is it that this is speech, from 0 to 1? The rules in this file turn that row of answers into
// segments with a start and an end. The rules follow sherpa-onnx's VoiceActivityDetector (Apache-2.0),
// because the settings were tuned with it.
//
// This file knows nothing about the model itself. It only receives the numbers, so it is easy to test.

export const WINDOW = 512;   // samples per answer: 32 ms

// More than one voice can run on for a long time without a real pause. After this many seconds the
// detector stops waiting for a proper pause and cuts at the first short dip.
const IMPATIENT = { threshold: 0.9, silence: 0.1 };

export class SpeechDetector {
  /**
   * @param {object} options
   * @param {number} options.threshold   above this, a window counts as speech (lower = more sensitive)
   * @param {number} options.minSpeech   seconds of speech needed before a segment starts
   * @param {number} options.minSilence  seconds of silence needed before a segment ends
   * @param {number} options.maxSpeech   seconds after which a segment is cut at the first short dip
   */
  constructor({ threshold = 0.25, minSpeech = 0.1, minSilence = 0.4, maxSpeech = 25, sampleRate = 16000 } = {}) {
    this.threshold = threshold;
    this.minSpeechSamples = minSpeech * sampleRate;
    this.minSilenceSamples = minSilence * sampleRate;
    this.impatientSilenceSamples = IMPATIENT.silence * sampleRate;
    this.maxSpeechSamples = maxSpeech * sampleRate;

    this.position = 0;          // samples heard so far
    this.speaking = false;      // is a segment confirmed?
    this.maybeStart = 0;        // when speech was first suspected (0 = not suspected)
    this.maybeEnd = 0;          // when silence was first suspected (0 = not suspected)
    this.segmentStart = -1;     // start of the open segment (-1 = none)
    this.earliest = 0;          // nothing before this sample can belong to the next segment
  }

  // Give it the model's answer for the next window. Returns a finished { start, end } in samples, or null.
  push(probability) {
    const impatient = this.position - this.earliest > this.maxSpeechSamples;
    const threshold = impatient ? IMPATIENT.threshold : this.threshold;
    const silence = impatient ? this.impatientSilenceSamples : this.minSilenceSamples;

    this.position += WINDOW;
    const isSpeech = this.#decide(probability, threshold, silence);

    // Speech is confirmed a little late, so a segment starts a little before that moment.
    const lookBack = this.position - 2 * WINDOW - this.minSpeechSamples;

    if (isSpeech) {
      if (this.segmentStart < 0) this.segmentStart = Math.max(lookBack, this.earliest);
      return null;
    }
    let finished = null;
    if (this.segmentStart >= 0) {
      const end = this.position - silence;      // the silence at the end isn't part of the segment
      finished = { start: this.segmentStart, end };
      this.earliest = end;
      this.segmentStart = -1;
    } else {
      this.earliest = Math.max(this.earliest, lookBack);
    }
    return finished;
  }

  // The recording is over: close the segment that is still open, if there is one.
  finish(totalSamples) {
    if (this.segmentStart < 0) return null;
    const last = { start: this.segmentStart, end: totalSamples };
    this.segmentStart = -1;
    return last;
  }

  #decide(probability, threshold, silence) {
    const loud = probability > threshold;
    if (loud) this.maybeEnd = 0;

    if (!this.speaking) {
      if (!loud) {
        this.maybeStart = 0;
        return false;
      }
      if (this.maybeStart === 0) {
        this.maybeStart = this.position;
        return false;
      }
      this.speaking = this.position - this.maybeStart >= this.minSpeechSamples;
      return this.speaking;
    }

    // Already speaking. A second, lower limit stops the segment from flickering off during quiet sounds.
    if (loud || probability > Math.max(threshold - 0.15, 0.01)) return true;
    if (this.maybeEnd === 0) this.maybeEnd = this.position;
    if (this.position - this.maybeEnd < silence) return true;

    this.speaking = false;
    this.maybeStart = 0;
    this.maybeEnd = 0;
    return false;
  }
}
