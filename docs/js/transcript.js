// The list of lines: what was said, with the time in front. Click a time to hear the line, click the
// text to correct it.
import { clock } from './text.js';

export class Transcript {
  lines = [];             // { start, end, text, kept }: "kept" is the text that is already safe
  current = -1;           // the line the keys work on. It always follows the keyboard focus.
  #list;
  #handlers;
  #edited = null;         // the text being corrected right now...
  #before = '';           // ...and what it said before, for Esc

  // handlers: onPlay(index) when a line should sound, onSelect(index) when another line becomes current
  constructor(list, handlers) {
    this.#list = list;
    this.#handlers = handlers;

    list.addEventListener('click', (event) => {
      const button = event.target.closest('.line-time');
      if (button) handlers.onPlay(this.#indexOf(button));
    });
    list.addEventListener('focusin', (event) => {
      this.select(this.#indexOf(event.target));
      // Coming back from another window focuses the same text again. That is still the same correction.
      if (!event.target.matches('.line-text') || event.target === this.#edited) return;
      this.#edited = event.target;
      this.#before = event.target.textContent;
    });
    list.addEventListener('focusout', (event) => {
      // When only the window loses the focus, the text stays the active element.
      if (document.activeElement !== event.target) this.#edited = null;
    });
    list.addEventListener('input', (event) => this.#store(event.target));
    list.addEventListener('keydown', (event) => {
      if (event.target.matches('.line-text')) this.#editKey(event);
    });
  }

  clear() {
    this.lines = [];
    this.current = -1;
    this.#edited = null;
    this.#list.replaceChildren();
  }

  add({ start, end, text }) {
    this.lines.push({ start, end, text, kept: text });
    const row = document.createElement('li');
    row.className = 'line';

    const time = document.createElement('button');
    time.type = 'button';
    time.className = 'line-time';
    time.textContent = clock(start);
    time.setAttribute('aria-label', `Play line ${this.lines.length}, ${clock(start)}`);

    const words = document.createElement('div');
    words.className = 'line-text';
    words.lang = 'zh-CN';                 // so Windows picks the mainland Chinese letter shapes
    words.contentEditable = 'plaintext-only';
    words.spellcheck = false;
    words.setAttribute('role', 'textbox');
    words.setAttribute('aria-label', `Text of line ${this.lines.length}`);
    words.textContent = text;

    row.append(time, words);
    this.#list.append(row);
  }

  // Corrections that were neither copied nor saved yet.
  get hasUnsavedChanges() { return this.lines.some((line) => line.text !== line.kept); }
  markSaved() { for (const line of this.lines) line.kept = line.text; }

  // Makes a line the current one and brings it into view.
  select(index) {
    if (index === this.current) return;
    this.#row(this.current)?.classList.remove('is-current');
    this.current = index;
    const row = this.#row(index);
    row?.classList.add('is-current');
    row?.scrollIntoView({ block: 'nearest' });
    this.#handlers.onSelect(index);
  }

  focusTime(index) { this.#row(index)?.querySelector('.line-time').focus({ preventScroll: true }); }

  setPlaying(index) {
    this.#list.querySelector('.is-playing')?.classList.remove('is-playing');
    this.#row(index)?.classList.add('is-playing');
  }

  edit(index) {
    const words = this.#row(index)?.querySelector('.line-text');
    if (!words) return;
    words.focus();
    getSelection().selectAllChildren(words);
    getSelection().collapseToEnd();
  }

  #editKey(event) {
    // While a Chinese keyboard is composing, Enter and Esc belong to it, not to us.
    if (event.isComposing) return;
    const words = event.target;
    const index = this.#indexOf(words);
    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault();
      this.#handlers.onPlay(index);
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();           // this Esc ends the correction; it shouldn't also stop the sound
      if (event.key === 'Escape') {
        words.textContent = this.#before;
        this.#store(words);
      }
      this.focusTime(index);
    }
  }

  #store(words) { this.lines[this.#indexOf(words)].text = words.textContent.replace(/\s+/g, ' '); }
  #row(index) { return this.#list.children[index]; }
  #indexOf(element) { return [...this.#list.children].indexOf(element.closest('.line')); }
}
