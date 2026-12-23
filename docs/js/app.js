// The page: connects the buttons, the strip, the list of lines and the engine.
import { modelStatus, downloadModel } from './model-store.js';
import { openAudio } from './audio.js';
import { Player } from './player.js';
import { Strip } from './strip.js';
import { Transcript } from './transcript.js';
import { clock, transcriptText, textFile, textFileName } from './text.js';
import { readSettings, saveSettings, thresholdFor } from './settings.js';

const { STORAGE_PREFIX } = self.ZH;
const $ = (id) => document.getElementById(id);
const megabytes = (bytes) => Math.round(bytes / 1e6);

const settings = readSettings();
const player = new Player();
const strip = new Strip($('strip'), playLine);
const transcript = new Transcript($('lines'), {
  onPlay: playLine,
  onSelect: (index) => { if (index !== playing) player.stop(); },     // the sound never belongs to another line
});

let engine = null;          // the worker
let engineReady = false;
let engineAlarm = 0;        // a timer that goes off if the engine never answers
let threads = 1;
let recording = null;       // { name, samples, sound, duration }
let waitingFile = null;     // a file dropped while the engine was still starting
let job = 0;                // goes up by one for every transcription
let opened = 0;             // goes up by one for every file, because a long file takes a while to open
let working = false;
let playing = -1;           // the line that is sounding, or -1

start();

async function start() {
  connectButtons();
  try {
    if (await prepareOffline()) return;      // the page is about to reload itself
    const model = await modelStatus();
    if (model.complete) startEngine();
    else offerDownload(model);
  } catch (error) {
    console.error(error);
    if (navigator.onLine) showProblem('The app could not start', 'Check your connection, then try again.', 'Try again', () => location.reload());
    else showProblem('Connect to the internet once', 'The speech model is not on this computer yet. After one download the app works offline.', 'Try again', () => location.reload());
  }
}

// ---------- Stage 1: work offline, and with several processor threads ----------

// The service worker (sw.js) does two jobs. It keeps the app's files for offline use, and it adds two
// headers that let the engine use several processor threads at once. A page only gets those headers when
// it loads through the service worker, so on the very first visit it has to load a second time.
async function prepareOffline() {
  if (!navigator.serviceWorker) return false;
  try {
    // updateViaCache: always ask the server for the newest sw.js and config.js.
    await installed(await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }));
  } catch (error) {
    console.warn('No offline use:', error);      // the app still works, just slower and only online
    return false;
  }
  const mark = `${STORAGE_PREFIX}reloaded`;       // so it can never reload in a loop
  if (crossOriginIsolated || sessionStorage.getItem(mark)) return false;
  sessionStorage.setItem(mark, 'yes');
  location.reload();
  return true;
}

// Waits until the service worker is in charge. Fails if one of the app's files couldn't be stored.
function installed(registration) {
  if (registration.active) return registration.active;
  showWaiting('Getting ready', 'The app is storing itself on this computer.');
  return new Promise((resolve, reject) => {
    const worker = registration.installing ?? registration.waiting;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') resolve(worker);
      if (worker.state === 'redundant') reject(new Error('sw.js could not be installed'));
    });
  });
}

// ---------- Stage 2: the speech model ----------

function offerDownload({ totalBytes, missingBytes }) {
  const started = missingBytes < totalBytes;
  setStatus('Not set up yet');
  strip.showDownload(1 - missingBytes / totalBytes);
  showWaiting(
    started ? 'Finish downloading the speech model' : 'First, download the speech model',
    `${megabytes(missingBytes)} MB, once. After that the app works with no internet, and your recordings never leave this computer.`,
    started ? 'Continue' : 'Download the model',
    () => download(totalBytes),
  );
}

async function download(totalBytes) {
  setStatus('Downloading');
  showWaiting('Downloading the speech model', '');
  try {
    await downloadModel((fraction) => {
      strip.showDownload(fraction);
      $('subtitle').textContent = `${megabytes(fraction * totalBytes)} of ${megabytes(totalBytes)} MB. If the connection drops, it carries on from here.`;
    });
    startEngine();
  } catch (error) {
    console.error(error);
    setStatus('Download stopped');
    showProblem('The download stopped', 'What has arrived is safe. Check your connection, then continue.', 'Continue', () => download(totalBytes));
  }
}

// ---------- Stage 3: the engine ----------

function startEngine(wanted = usefulThreads()) {
  threads = wanted;
  engineReady = false;
  setStatus('Starting the speech model');
  strip.showDownload(0);
  showWaiting('Starting the speech model', 'This takes a few seconds.');
  engine?.terminate();
  engine = new Worker('js/engine/worker.js', { type: 'module' });
  engine.onmessage = ({ data }) => hear(data);
  engine.onerror = (event) => hear({ type: 'failed', job: 0, message: event.message });
  engine.postMessage({ type: 'load', threads });
  // If nothing comes back at all, don't leave the page saying "Starting" forever.
  clearTimeout(engineAlarm);
  engineAlarm = setTimeout(() => hear({ type: 'failed', job: 0, message: 'no answer for 90 seconds' }), 90_000);
}

// One thread per real processor core, but four at most. Browsers count two per core, so half of what they
// report. More threads than free cores make it slower, not faster: they keep waiting for each other.
function usefulThreads() {
  if (!crossOriginIsolated) return 1;
  return Math.min(Math.max(Math.floor(navigator.hardwareConcurrency / 2), 1), 4);
}

// What the engine says back. See the list at the top of engine/worker.js.
function hear(message) {
  if (message.type === 'ready') {
    engineReady = true;
    clearTimeout(engineAlarm);
    setStatus(readyText());
    if (waitingFile) openFile(waitingFile);
    else if (recording) transcribeAgain();
    else showEmpty();
    return;
  }
  if (message.type === 'failed') return fail(message);
  if (message.job !== job) return;            // a leftover from a job that was stopped

  if (message.type === 'progress') {
    strip.reached = message.seconds;
    $('subtitle').textContent = `Transcribing, ${clock(message.seconds)} of ${clock(recording.duration)}`;
  } else if (message.type === 'line') {
    transcript.add({ start: message.start, end: message.end, text: message.text });
    strip.lines = transcript.lines;
  } else if (message.type === 'finished') {
    showResult();
  }
}

function fail({ job: failedJob, message }) {
  console.error('Engine:', message);
  if (!engineReady && threads > 1) return startEngine(1);     // perhaps there was too little memory
  if (failedJob && failedJob !== job) return;
  working = false;
  const advice = 'Close some other tabs to free up memory, then try again.';
  if (transcript.lines.length) {
    showResult({ stopped: true });
    $('subtitle').textContent = `The speech model stopped working. These lines are safe. ${advice}`;
    setMainAction('Try again', () => startEngine());
  } else {
    showProblem('The speech model stopped working', advice, 'Try again', () => startEngine());
  }
  setStatus('Stopped');
}

// ---------- Stage 4: a recording ----------

function showEmpty() {
  strip.showDownload(0);
  showWaiting('Drop a Chinese recording here', 'Mp3, m4a, wav, ogg and flac all work.', 'Choose a file', () => $('file').click());
}

async function openFile(file) {
  if (!file) return;
  if (!engineReady) {                           // it opens as soon as the engine is ready
    waitingFile = file;
    setStatus(`${file.name} opens as soon as the speech model is ready`);
    return;
  }
  waitingFile = null;
  opened += 1;
  const mine = opened;
  setStatus(`Opening ${file.name}`);
  if (!recording) showWaiting(`Opening ${file.name}`, 'Long recordings take a little while.');

  let audio;
  try {
    audio = await openAudio(file);
  } catch (error) {
    console.error(error);
  }
  if (mine !== opened) return;                  // another file was opened in the meantime

  // Whatever is on the desk stays there until the new file has proved to be readable.
  if (!audio) return refuseFile(file);
  if (transcript.hasUnsavedChanges && !(await settleCorrections())) {
    if (mine === opened) setStatus(working ? 'Transcribing' : readyText());
    return;
  }
  if (mine !== opened) return;
  recording = { name: file.name, ...audio };
  player.stop();
  player.sound = recording.sound;
  transcribe();
}

function refuseFile(file) {
  const title = 'This file has no sound the browser can read';
  const advice = 'Try an mp3, m4a, wav, ogg or flac file.';
  setStatus(working ? 'Transcribing' : readyText());
  if (!recording) return showProblem(title, advice, 'Choose another file', () => $('file').click());
  $('notice-title').textContent = title;
  $('notice-text').textContent = `${file.name} was not opened. ${advice}`;
  ask($('notice'));
}

async function transcribeAgain() {
  if (transcript.hasUnsavedChanges && !(await settleCorrections())) showResult();
  else transcribe();
}

function transcribe() {
  stopWork();
  transcript.clear();
  job += 1;
  working = true;
  setStatus('Transcribing');
  showRecording('Transcribing');
  setMainAction('Stop', () => { stopWork(); showResult({ stopped: true }); });
  strip.showRecording(recording.samples, recording.duration);
  engine.postMessage({
    type: 'transcribe',
    job,
    samples: recording.samples,
    settings: { threshold: thresholdFor(settings.sensitivity), joinShortClips: settings.join },
  });
}

function stopWork() {
  player.stop();
  if (!working) return;
  working = false;
  job += 1;                                   // answers for the old number are ignored from now on
  engine.postMessage({ type: 'cancel' });
}

function showResult({ stopped = false } = {}) {
  working = false;
  setStatus(readyText());
  const count = transcript.lines.length;
  const length = clock(recording.duration);
  if (count > 0) {
    showRecording(`${length}, ${count} ${count === 1 ? 'line' : 'lines'}${stopped ? '. Stopped early.' : ''}`);
    showTools(true);
  } else {
    showRecording(stopped ? 'Stopped before the first line.'
      : 'No speech found. If it is very quiet, open Settings and move the speech detector to the right.');
    $('open-another').hidden = false;
  }
  if (!stopped) strip.reached = recording.duration;
}

// ---------- Listening ----------

function playLine(index) {
  const line = transcript.lines[index];
  if (!line) return;
  player.stop();
  playing = index;
  transcript.select(index);
  // The keyboard focus moves along, so Space replays the right line. A correction in progress keeps it.
  if (!document.activeElement?.matches('.line-text')) transcript.focusTime(index);
  transcript.setPlaying(index);
  strip.active = index;
  player.play(line.start, line.end, () => {
    playing = -1;
    transcript.setPlaying(-1);
    strip.active = -1;
    strip.playhead = null;
  });
  followPlayhead();
}

function followPlayhead() {
  const position = player.position;
  if (position === null) return;
  strip.playhead = position;
  requestAnimationFrame(followPlayhead);
}

function pressKey(event) {
  const target = event.target;
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
  if (document.querySelector('dialog[open]') || target.closest('.line-text')) return;
  const { current, lines } = transcript;
  if (!lines.length) return;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? current + 1 : current - 1;
    playLine(Math.min(Math.max(next, 0), lines.length - 1));
  } else if (event.key === ' ' && !target.matches('button, a, input')) {     // those use Space themselves
    event.preventDefault();
    playLine(Math.max(current, 0));
  } else if (event.key === 'F2') {
    event.preventDefault();
    transcript.edit(Math.max(current, 0));
  } else if (event.key === 'Escape') {
    player.stop();
  }
}

// ---------- Taking the text with you ----------

function currentText() { return transcriptText(transcript.lines, { includeTimes: settings.includeTimes }); }

async function copyText() {
  await navigator.clipboard.writeText(currentText());
  transcript.markSaved();
  confirmOn($('copy'), 'Copied');
}

function saveText() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(textFile(currentText()));
  link.download = textFileName(recording.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  transcript.markSaved();
  confirmOn($('save'), 'Saved');
}

function confirmOn(button, word) {
  button.dataset.label ??= button.textContent;
  button.style.minWidth = `${button.offsetWidth}px`;       // the button keeps its width while the word changes
  button.textContent = word;
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; }, 1600);
}

// Asks what to do with unsaved corrections. Returns true when it is fine to go on.
async function settleCorrections() {
  const answer = await ask($('unsaved'));
  if (answer === 'save' && transcript.hasUnsavedChanges) saveText();
  return answer === 'save' || answer === 'discard';
}

function ask(dialog) {
  if (!dialog.open) {                            // two files dropped in a row can both have a question
    dialog.returnValue = 'cancel';               // what Esc means
    dialog.showModal();
  }
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

// ---------- Settings ----------

async function openSettings() {
  $('sensitivity').value = settings.sensitivity;
  $('join').checked = settings.join;
  $('run-again').hidden = !(recording && engineReady);
  const { usage = 0 } = await navigator.storage?.estimate?.() ?? {};
  showFacts([
    ['Speed', threads === 1 ? '1 processor thread' : `${threads} processor threads`],
    ['On this computer', `${megabytes(usage)} MB, all johnbui765.github.io apps together`],
  ]);
  const answer = await ask($('settings'));
  settings.sensitivity = Number($('sensitivity').value);
  settings.join = $('join').checked;
  saveSettings(settings);
  if (answer === 'again') transcribeAgain();
}

function showFacts(facts) {
  $('facts').replaceChildren(...facts.flatMap(([name, value]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = name;
    dd.textContent = value;
    return [dt, dd];
  }));
}

// ---------- What the desk shows ----------

function setStatus(text) { $('status').textContent = text; }
function readyText() { return navigator.serviceWorker?.controller ? 'Ready, works offline' : 'Ready'; }

function showWaiting(title, subtitle, actionLabel = null, action = null) {
  document.body.className = 'is-waiting';
  $('title').textContent = title;
  $('title').removeAttribute('title');
  $('subtitle').textContent = subtitle;
  $('strip-foot').hidden = true;
  showTools(false);
  setMainAction(actionLabel, action);
}

// The desk with a recording on it: file name, one line of facts, and the strip with its times.
function showRecording(subtitle) {
  document.body.className = '';
  $('title').textContent = $('title').title = recording.name;
  $('subtitle').textContent = subtitle;
  $('strip-end').textContent = clock(recording.duration);
  $('strip-foot').hidden = false;
  showTools(false);
  setMainAction(null);
}

function showProblem(title, subtitle, actionLabel, action) {
  showWaiting(title, subtitle, actionLabel, action);
  document.body.classList.add('is-error');
}

function setMainAction(label, action) {
  const button = $('main-action');
  button.hidden = !label;
  button.textContent = label ?? '';
  button.onclick = action;
}

function showTools(visible) {
  for (const id of ['times-option', 'copy', 'save', 'open-another']) $(id).hidden = !visible;
}

// ---------- Connections ----------

function connectButtons() {
  // The desk covers the top of the list. Its height depends on the window, so the stylesheet is told.
  new ResizeObserver(([desk]) => {
    document.documentElement.style.setProperty('--desk-height', `${desk.borderBoxSize[0].blockSize}px`);
  }).observe(document.querySelector('.desk'));

  $('copy').onclick = copyText;
  $('save').onclick = saveText;
  $('open-another').onclick = () => $('file').click();
  $('open-settings').onclick = openSettings;
  $('run-again').onclick = () => $('settings').close('again');
  $('include-times').checked = settings.includeTimes;
  $('include-times').onchange = (event) => {
    settings.includeTimes = event.target.checked;
    saveSettings(settings);
  };
  $('file').onchange = (event) => {
    openFile(event.target.files[0]);
    event.target.value = '';                   // so choosing the same file twice works
  };
  document.addEventListener('keydown', pressKey);

  // The whole window accepts files, so there is no small box to aim at.
  let depth = 0;                               // dragenter and dragleave also fire for every element inside
  const drag = (change) => {
    depth = Math.max(depth + change, 0);
    document.body.classList.toggle('is-dragging', depth > 0);
  };
  const hasFile = (event) => event.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', (event) => { if (hasFile(event)) drag(1); });
  addEventListener('dragleave', (event) => { if (hasFile(event)) drag(-1); });
  addEventListener('dragover', (event) => { if (hasFile(event)) event.preventDefault(); });
  addEventListener('drop', (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    drag(-depth);
    openFile(event.dataTransfer.files[0]);
  });

  addEventListener('beforeunload', (event) => { if (transcript.hasUnsavedChanges) event.preventDefault(); });

  // Chrome and Edge offer to install the app. Keep the offer, and show our own button for it.
  addEventListener('beforeinstallprompt', (offer) => {
    offer.preventDefault();
    $('install').hidden = false;
    $('install').onclick = () => offer.prompt();
  });
  addEventListener('appinstalled', () => { $('install').hidden = true; });
}
