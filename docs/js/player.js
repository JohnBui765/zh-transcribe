// Plays exactly one stretch of the recording. Web Audio starts and stops on the exact sample, which
// matters here: an <audio> element can land up to a second off when it jumps inside an MP3.

export class Player {
  #context = null;
  #playing = null;     // { source, startedAt, from, to, onEnd }
  sound = null;        // the AudioBuffer of the current recording

  // onEnd(finished) is called once: true when the stretch played to its end, false when it was stopped.
  play(from, to, onEnd) {
    this.stop();
    if (!this.sound) return;
    this.#context ??= new AudioContext();
    this.#context.resume();              // browsers keep sound paused until the first click or key

    const source = this.#context.createBufferSource();
    source.buffer = this.sound;
    source.connect(this.#context.destination);
    const playing = { source, startedAt: this.#context.currentTime, from, to, onEnd };
    source.onended = () => {
      if (this.#playing !== playing) return;   // it was stopped, or something else is playing now
      this.#playing = null;
      onEnd(true);
    };
    source.start(0, from, to - from);
    this.#playing = playing;
  }

  stop() {
    const playing = this.#playing;
    if (!playing) return;
    this.#playing = null;
    playing.source.stop();
    playing.onEnd(false);
  }

  // Where the sound is now, in seconds of the recording, or null when nothing plays.
  get position() {
    if (!this.#playing) return null;
    const { startedAt, from, to } = this.#playing;
    // currentTime runs a little ahead of the loudspeaker; outputLatency is that head start.
    const heard = this.#context.currentTime - startedAt - (this.#context.outputLatency || 0);
    return Math.min(Math.max(from + heard, from), to);
  }
}
