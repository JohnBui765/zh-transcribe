// Turns the detector's segments into the clips that become lines of the transcript.
//
// Textbook recordings say "二 … 东西": a lone number, a pause, then the word. Cut out on its own, a
// single syllable is too short to recognise (十 was once heard as 局). Joined to what follows, it comes
// out right. So a segment shorter than 0.8 s is joined to the next one if that starts within 3 s.

export const SHORT_SECONDS = 0.8;
export const REACH_SECONDS = 3;

// A little extra sound on both sides keeps soft endings, like the 儿 in 词儿.
const BEFORE_SECONDS = 0.1;
const AFTER_SECONDS = 0.2;

export class ClipJoiner {
  constructor({ join = true, sampleRate = 16000 } = {}) {
    this.join = join;
    this.shortSamples = SHORT_SECONDS * sampleRate;
    this.reachSamples = REACH_SECONDS * sampleRate;
    this.waiting = null;     // a short clip that may still be joined to the next segment
  }

  // Give it the next segment. Returns the clips that are now complete: none, one or two.
  add({ start, end }) {
    const ready = [];
    let clip = { start, end, breaks: [] };

    if (this.waiting) {
      const pause = start - this.waiting.end;
      if (pause < this.reachSamples) {
        // Remember the middle of the pause: the transcript gets a space there.
        clip = { start: this.waiting.start, end, breaks: [...this.waiting.breaks, this.waiting.end + pause / 2] };
      } else {
        ready.push(this.waiting);
      }
      this.waiting = null;
    }

    const isShort = clip.end - clip.start < this.shortSamples;
    if (this.join && isShort) this.waiting = clip;
    else ready.push(clip);
    return ready;
  }

  // The recording is over: hand out the clip that was still waiting.
  finish() {
    const last = this.waiting ? [this.waiting] : [];
    this.waiting = null;
    return last;
  }
}

// Adds the extra sound, without reaching back into the previous clip or past the end of the recording.
export function widen(clip, previousEnd, totalSamples, sampleRate = 16000) {
  return {
    ...clip,
    start: Math.max(clip.start - BEFORE_SECONDS * sampleRate, previousEnd, 0),
    end: Math.min(clip.end + AFTER_SECONDS * sampleRate, totalSamples),
  };
}
