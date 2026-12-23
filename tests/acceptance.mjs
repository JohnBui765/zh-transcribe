// Tries the finished app in real Chrome, from the very first visit to working with no internet.
//
//   npm run test:app                               the recording in fixtures/
//   npm run test:app -- sound.mp3 reference.txt    also scores your own recording (only reported)
//
// Keep textbook recordings and their texts in local-tests/, which git ignores.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from '../tools/serve.mjs';

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));
const OUTPUT = pathOf('output/');
const PROFILE = pathOf('output/profile/');        // Chrome's memory: the app's files, the model, the settings
const PRACTICE = pathOf('fixtures/practice.mp3');
const REFERENCE = readFileSync(pathOf('fixtures/practice.txt'), 'utf8');
const SILENCE = { name: 'silence.wav', mimeType: 'audio/wav', buffer: silentWav(1) };
const ALLOWED_ERRORS = 4;
const MINUTE = 60_000;

const [otherSound, otherReference] = process.argv.slice(2);
if (otherSound && !otherReference) throw new Error('Give the text of the recording too: npm run test:app -- sound.mp3 reference.txt');
const otherText = otherSound && readFileSync(otherReference, 'utf8');

deleteFolder(OUTPUT);             // Chrome starts with an empty memory, so every run is a first visit
mkdirSync(OUTPUT, { recursive: true });
const server = await serve();
const chrome = await openChrome();
const page = chrome.pages()[0];
const problems = [];              // errors that the app writes into the browser's console
const otherWebsites = [];
let lines = [];                   // the transcript of practice.mp3: { time, text }

page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
chrome.on('request', (request) => {
  if (/^(http|ws)/.test(request.url()) && !request.url().startsWith(server.url)) otherWebsites.push(request.url());
});

try {
  await check('first visit: the page reloads itself, so that it may use several threads', async () => {
    await page.goto(server.url, { waitUntil: 'commit' });      // don't wait for more: the page may reload any moment
    await page.waitForFunction(() => crossOriginIsolated, null, { timeout: MINUTE });
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload');
  });

  await check('the button downloads the speech model', async () => {
    await page.getByRole('button', { name: 'Download the model' }).click();
    await waitForText('#title', 'Starting the speech model');
  });

  await check('the speech model starts', async () => {
    await waitForText('#status', 'Ready, works offline');
    await page.click('#open-settings');
    const speed = await page.locator('#facts dd').first().textContent();
    await page.keyboard.press('Escape');
    return speed;
  });

  await check('practice.mp3 becomes text', async () => {
    lines = await transcribe(PRACTICE);
    return `${lines.length} lines, ${await page.textContent('#strip-end')} of sound`;
  });

  await check(`at most ${ALLOWED_ERRORS} wrong characters`, () => {
    const { errors, summary } = score(lines, REFERENCE);
    assert.ok(errors <= ALLOWED_ERRORS, `${summary}\n${lines.map(({ text }) => text).join('\n')}`);
    return summary;
  });

  // Each of the six sentences has a label in front: "第二 我想喝一杯热茶". The app must join the two with a
  // space. Whether the label itself was heard correctly is counted above: the model writes 利益 for 第一.
  await check('the labels 第一 to 第六 share a line with their sentence', () => {
    const labels = lines.filter(({ text }) => /^\S\S \S{5,}$/.test(text)).map(({ text }) => text.slice(0, 2));
    assert.equal(labels.length, 6, `only these labels are joined to a sentence: ${labels}`);
    return `heard as ${labels.join(' ')}`;
  });

  await check('offline: the app opens again and writes the same text', async () => {
    await chrome.setOffline(true);
    server.close();
    await assert.rejects(fetch(server.url), 'the server still answers');
    await page.reload();
    await waitForText('#status', 'Ready, works offline');
    assert.deepEqual(await transcribe(PRACTICE), lines);
  });

  const plainText = lines.map(({ text }) => text).join('\n');
  const textWithTimes = lines.map(({ time, text }) => `[${time}] ${text}`).join('\n');

  await check('Copy, without and with times', async () => {
    assert.equal(await copy(), plainText);
    await page.check('#include-times');
    assert.match(textWithTimes, /^\[\d+:\d\d\] /);
    assert.equal(await copy(), textWithTimes);
  });

  await check('Save .txt, with and without times', async () => {
    assert.equal(await save(), fileWith(textWithTimes));
    await page.uncheck('#include-times');
    assert.equal(await save(), fileWith(plainText));
  });

  // ----- Each of these went wrong once -----

  await check('Stop really stops the engine', async () => {
    await page.setInputFiles('#file', PRACTICE);
    await page.locator('.line').nth(1).waitFor();
    await page.getByRole('button', { name: 'Stop' }).click();
    const started = performance.now();
    assert.equal((await transcribe(SILENCE)).length, 0);
    assert.ok(performance.now() - started < 5000, 'the next file had to wait for the old one');
  });

  await check('of two files opened in a row, the second one wins', async () => {
    await page.setInputFiles('#file', PRACTICE);
    await transcribe(SILENCE);
    await page.waitForTimeout(3000);             // time for the first one to push in, if it still can
    assert.equal(await page.textContent('#title'), SILENCE.name);
  });

  await check('a file without sound leaves the transcript alone', async () => {
    lines = await transcribe(PRACTICE);
    await page.setInputFiles('#file', { name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not sound') });
    await page.locator('#notice').getByRole('button', { name: 'OK' }).click();
    assert.equal(await page.locator('.line').count(), lines.length);
    assert.equal(await page.textContent('#title'), basename(PRACTICE));
    assert.match(problems.pop() ?? '', /decode/i);         // the app reports the broken file in the console, and should
  });

  await check('Enter in Settings means Done, not Transcribe again', async () => {
    await page.click('#open-settings');
    await page.locator('#settings').waitFor();             // Enter must not arrive before the window is open
    await page.locator('#sensitivity').press('Enter');
    await page.locator('#settings').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.line').count(), lines.length);
  });

  await check('the keys always work on the line that has the focus', async () => {
    await page.check('#include-times');                    // the keys once stopped working after this click
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await currentLine(), { current: 1, playing: 1, focused: 1 });
    await page.keyboard.press('Escape');
    assert.equal((await currentLine()).playing, -1);
    await page.locator('.line-time').nth(4).focus();
    await page.keyboard.press('F2');
    assert.ok(await page.locator('.line-text').nth(4).evaluate((text) => text === document.activeElement));
  });

  await check('Esc undoes a correction, and an undone correction asks nothing', async () => {
    await page.keyboard.type('错');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.line-text').nth(4).textContent(), lines[4].text);
    await page.setInputFiles('#file', SILENCE);
    await page.waitForFunction((name) => document.querySelector('#title').textContent === name, SILENCE.name);
  });

  await check('a correction is never lost without a question', async () => {
    await transcribe(PRACTICE);
    await page.locator('.line-text').nth(2).click();
    await page.keyboard.press('End');
    await page.keyboard.type('好');
    await page.keyboard.press('Enter');
    await page.setInputFiles('#file', SILENCE);
    await page.locator('#unsaved').getByRole('button', { name: 'Go back' }).click();
    assert.equal(await page.locator('.line-text').nth(2).textContent(), `${lines[2].text}好`);
    await page.setInputFiles('#file', SILENCE);
    const download = page.waitForEvent('download');
    await page.locator('#unsaved').getByRole('button', { name: 'Save .txt' }).click();
    assert.ok(readFileSync(await (await download).path(), 'utf8').includes(`${lines[2].text}好`));
    await waitForText('#title', SILENCE.name);
  });

  await check('no errors in the console, and no other website was asked for anything', () => {
    assert.deepEqual(problems, []);
    assert.deepEqual(otherWebsites, []);
  });

  if (otherText) {
    await check(`your own recording, ${basename(otherSound)}`, async () => score(await transcribe(otherSound), otherText).summary);
  }
  console.log('\nEverything works.');
} catch (error) {
  await page.screenshot({ path: pathOf('output/failed.png') }).catch(() => {});
  console.error(`\n${error.message}\n\nThe page at that moment: tests/output/failed.png`);
  if (problems.length) console.error('Errors in the console:', problems);
  process.exitCode = 1;
} finally {
  await chrome.close();
  server.close();
  deleteFolder(PROFILE);          // it holds a copy of the model: 240 MB
}

// ---------- Helpers ----------

// Runs one check and prints how long it took. "work" may return a note for the report.
async function check(name, work) {
  const started = performance.now();
  const report = (word, note) => {
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`${word.padEnd(6)} ${seconds.padStart(6)} s  ${name}${note ? ` (${note})` : ''}`);
  };
  try {
    report('ok', await work());
  } catch (error) {
    report('FAILED');
    throw error;
  }
}

// Windows keeps files locked for a moment after a program closes, so it may need a few tries.
function deleteFolder(path) {
  rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}

async function openChrome() {
  const options = {
    args: ['--no-sandbox'],                                 // Linux as root needs it. This Chrome only opens our own page.
    permissions: ['clipboard-read', 'clipboard-write'],     // to read back what Copy wrote
  };
  try {
    return await chromium.launchPersistentContext(PROFILE, { ...options, channel: 'chrome' });
  } catch {
    return chromium.launchPersistentContext(PROFILE, { ...options, executablePath: '/usr/bin/google-chrome' });
  }
}

// If the app shows a problem, waiting longer makes no sense: the problem itself is the answer.
async function waitForText(selector, wanted, minutes = 3) {
  const answer = await page.waitForFunction(([selector, wanted]) => {
    if (document.body.classList.contains('is-error')) return document.querySelector('.desk-title').innerText;
    return document.querySelector(selector).textContent.includes(wanted) && wanted;
  }, [selector, wanted], { timeout: minutes * MINUTE });
  assert.equal(await answer.jsonValue(), wanted);
}

// Which line is highlighted, which one sounds, and which one has the keyboard focus? -1 means none.
function currentLine() {
  return page.locator('.line').evaluateAll((rows) => ({
    current: rows.findIndex((row) => row.classList.contains('is-current')),
    playing: rows.findIndex((row) => row.classList.contains('is-playing')),
    focused: rows.findIndex((row) => row.contains(document.activeElement)),
  }));
}

// The smallest honest sound file: a 44-byte WAV header and nothing but zeros.
function silentWav(seconds) {
  const rate = 16000;
  const size = seconds * rate * 2;                          // 2 bytes for each number
  const wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + size, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);                                // size of the format block
  wav.writeUInt16LE(1, 20);                                 // plain numbers, not compressed
  wav.writeUInt16LE(1, 22);                                 // one channel
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);                                // 16 bits for each number
  wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  return wav;
}

async function transcribe(sound) {
  await page.setInputFiles('#file', sound);
  await waitForText('#status', 'Ready', 30);                // until then it says "Opening" or "Transcribing"
  return page.locator('.line').evaluateAll((rows) => rows.map((row) => ({
    time: row.querySelector('.line-time').textContent,
    text: row.querySelector('.line-text').textContent,
  })));
}

// Counts wrong characters. Spaces and punctuation don't count: the model writes no punctuation.
function score(transcript, reference) {
  const clean = (text) => [...text.replace(/[\s\p{P}]/gu, '')];
  const wanted = clean(reference);
  const errors = differences(clean(transcript.map(({ text }) => text).join('')), wanted);
  return { errors, summary: `${errors} of ${wanted.length} characters wrong` };
}

// The smallest number of characters to change, add or remove to turn one text into the other ("edit
// distance"). It fills a table row by row and only remembers the row above.
function differences(heard, wanted) {
  let above = Array.from({ length: wanted.length + 1 }, (_, i) => i);
  heard.forEach((character, h) => {
    const row = [h + 1];
    wanted.forEach((other, w) => {
      row.push(Math.min(above[w + 1] + 1, row[w] + 1, above[w] + (character === other ? 0 : 1)));
    });
    above = row;
  });
  return above.at(-1);
}

async function copy() {
  // After a click the button says "Copied" for a moment. Waiting for "Copy" keeps two clicks apart.
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  return text.replaceAll('\r\n', '\n');                     // the clipboard of Windows changes the line ends
}

async function save() {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  assert.equal(download.suggestedFilename(), 'practice.txt');
  return readFileSync(await download.path(), 'utf8');
}

// How the saved file must look: the UTF-8 mark in front, and Windows line ends.
function fileWith(text) {
  return `\uFEFF${text.replaceAll('\n', '\r\n')}\r\n`;
}
