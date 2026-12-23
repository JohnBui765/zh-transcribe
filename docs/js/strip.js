// The strip: the whole recording at a glance, drawn on a canvas.
//
// It has one job in each stage of the app:
//   while the model downloads   a flat line that fills up
//   before a file is opened     a flat, silent line
//   while transcribing          the sound wave, turning blue as each line is recognised
//   afterwards                  a map: click any blue stretch to hear that line

export class Strip {
  #canvas;
  #pen;
  #colours = {};
  #peaks = null;          // loudness per pixel column, 0 to 1
  #samples = null;
  #duration = 0;
  #lines = [];
  #reached = 0;           // seconds of the recording that have been worked through
  #filled = 0;            // 0 to 1, for the download
  #active = -1;
  #hovered = -1;
  #playhead = null;
  #scheduled = false;

  constructor(canvas, onPick) {
    this.#canvas = canvas;
    this.#pen = canvas.getContext('2d');
    this.#readColours();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.#readColours(); this.#redraw(); });
    new ResizeObserver(() => { this.#measure(); this.#redraw(); }).observe(canvas);

    canvas.addEventListener('pointermove', (event) => this.#hover(this.#lineAt(event)));
    canvas.addEventListener('pointerleave', () => this.#hover(-1));
    canvas.addEventListener('click', (event) => {
      const index = this.#lineAt(event);
      if (index >= 0) onPick(index);
    });
  }

  showDownload(fraction) {
    this.#samples = this.#peaks = null;
    this.#lines = [];
    this.#filled = fraction;
    this.#redraw();
  }

  showRecording(samples, duration) {
    this.#samples = samples;
    this.#duration = duration;
    this.#lines = [];
    this.#reached = 0;
    this.#active = this.#hovered = -1;
    this.#playhead = null;
    this.#measure();
    this.#redraw();
  }

  set lines(lines) { this.#lines = lines; this.#redraw(); }
  set reached(seconds) { this.#reached = seconds; this.#redraw(); }
  set active(index) { this.#active = index; this.#redraw(); }
  set playhead(seconds) { this.#playhead = seconds; this.#redraw(); }

  #readColours() {
    const style = getComputedStyle(document.documentElement);
    for (const name of ['strip-idle', 'strip-quiet', 'strip-line', 'cobalt', 'cobalt-wash', 'ink']) {
      this.#colours[name] = style.getPropertyValue(`--${name}`).trim();
    }
  }

  // Finds the loudest moment behind every pixel column.
  #measure() {
    const width = Math.round(this.#canvas.clientWidth * devicePixelRatio);
    const height = Math.round(this.#canvas.clientHeight * devicePixelRatio);
    if (this.#canvas.width !== width) this.#canvas.width = width;
    if (this.#canvas.height !== height) this.#canvas.height = height;
    if (!this.#samples || !width) return;

    const peaks = new Float32Array(width);
    const perColumn = this.#samples.length / width;
    for (let x = 0; x < width; x++) {
      const end = Math.floor((x + 1) * perColumn);
      let peak = 0;
      for (let i = Math.floor(x * perColumn); i < end; i++) peak = Math.max(peak, Math.abs(this.#samples[i]));
      peaks[x] = peak;
    }
    // Scale to a loud column, not the loudest: one bang shouldn't flatten everything else.
    const loud = Float32Array.from(peaks).sort()[Math.floor(width * 0.98)] || 1;
    this.#peaks = peaks.map((peak) => Math.min(peak / loud, 1));
  }

  #redraw() {
    if (this.#scheduled) return;       // draw at most once per screen refresh
    this.#scheduled = true;
    requestAnimationFrame(() => { this.#scheduled = false; this.#draw(); });
  }

  #draw() {
    const { width, height } = this.#canvas;
    const pen = this.#pen;
    const thin = Math.max(2, Math.round(2 * devicePixelRatio));
    const middle = Math.round(height / 2);
    pen.clearRect(0, 0, width, height);

    if (!this.#peaks) {
      pen.fillStyle = this.#colours['strip-idle'];
      pen.fillRect(0, middle - thin / 2, width, thin);
      pen.fillStyle = this.#colours.cobalt;
      pen.fillRect(0, middle - thin / 2, width * this.#filled, thin);
      return;
    }

    const toX = (seconds) => (seconds / this.#duration) * width;
    const shaded = this.#active >= 0 ? this.#active : this.#hovered;
    if (this.#lines[shaded]) {
      const { start, end } = this.#lines[shaded];
      pen.fillStyle = this.#colours['cobalt-wash'];
      pen.fillRect(toX(start), 0, Math.max(toX(end) - toX(start), thin), height);
    }

    // Every column asks: which line am I in, if any?
    const reachedX = toX(this.#reached);
    let index = 0;
    for (let x = 0; x < width; x++) {
      const seconds = ((x + 0.5) / width) * this.#duration;
      while (index < this.#lines.length && this.#lines[index].end < seconds) index++;
      const inLine = index < this.#lines.length && this.#lines[index].start <= seconds;
      let colour = x < reachedX ? 'strip-quiet' : 'strip-idle';
      if (inLine) colour = index === this.#active || index === this.#hovered ? 'cobalt' : 'strip-line';
      pen.fillStyle = this.#colours[colour];
      const tall = Math.max(thin / 2, this.#peaks[x] * (height - thin));
      pen.fillRect(x, middle - tall / 2, 1, tall);
    }

    if (this.#playhead !== null) {
      pen.fillStyle = this.#colours.ink;
      pen.fillRect(Math.round(toX(this.#playhead) - thin / 2), 0, thin, height);
    }
  }

  #hover(index) {
    if (index === this.#hovered) return;
    this.#hovered = index;
    this.#canvas.style.cursor = index >= 0 ? 'pointer' : '';
    this.#redraw();
  }

  // The line under the mouse. Short lines are only a few pixels wide, so 4 pixels off still counts.
  #lineAt(event) {
    if (!this.#peaks) return -1;
    const secondsPerPixel = this.#duration / this.#canvas.clientWidth;
    const seconds = event.offsetX * secondsPerPixel;
    let nearest = -1;
    let distance = 4 * secondsPerPixel;
    this.#lines.forEach(({ start, end }, index) => {
      const away = Math.max(start - seconds, seconds - end, 0);
      if (away < distance) {
        nearest = index;
        distance = away;
      }
    });
    return nearest;
  }
}
