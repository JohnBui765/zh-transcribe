// Keeps the speech model on this computer: downloads it once, checks it, and reads it back.
//
// The big model file is cut into parts of 24 MiB. If the connection drops, only the unfinished part
// is lost, and the next try carries on from there. model/model.json lists every file with its size and
// its SHA-256, a fingerprint that shows whether the file arrived undamaged.
//
// The page downloads. The engine worker reads. Both use the browser's Cache Storage.
const { MODEL_CACHE, MODEL_DIR } = self.ZH;
const APP_ROOT = new URL('../', import.meta.url);
const addressOf = (name) => new URL(MODEL_DIR + name, APP_ROOT).href;

let listPromise = null;
function readList() {
  listPromise ??= fetch(addressOf('model.json')).then((answer) => {
    if (!answer.ok) throw new Error(`model.json: ${answer.status}`);
    return answer.json();
  });
  listPromise.catch(() => { listPromise = null; });   // a failed try must not be remembered
  return listPromise;
}

// Every piece that has to be downloaded: the parts of the big file, and the small files whole.
const piecesOf = (list) => list.files.flatMap((file) => file.parts ?? [file]);

export async function modelStatus() {
  const list = await readList();
  const cache = await caches.open(MODEL_CACHE);
  const stored = new Set((await cache.keys()).map((request) => request.url));
  const pieces = piecesOf(list);
  const missing = pieces.filter((piece) => !stored.has(addressOf(piece.name)));
  const sum = (some) => some.reduce((total, piece) => total + piece.size, 0);
  return { complete: missing.length === 0, missing, totalBytes: sum(pieces), missingBytes: sum(missing) };
}

// Downloads what is missing. onProgress gets a number from 0 to 1.
export async function downloadModel(onProgress) {
  const { missing, totalBytes, missingBytes } = await modelStatus();
  const cache = await caches.open(MODEL_CACHE);
  let done = totalBytes - missingBytes;
  onProgress(done / totalBytes);

  for (const piece of missing) {
    const bytes = await downloadPiece(piece, (received) => onProgress((done + received) / totalBytes));
    await cache.put(addressOf(piece.name), new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }));
    done += piece.size;
  }
  // Ask the browser to keep the model even when the disk gets full. It may say no, and that's fine:
  // the app checks at every start and downloads again if something is gone.
  await navigator.storage?.persist?.();
}

async function downloadPiece(piece, onReceived) {
  const answer = await fetch(addressOf(piece.name), { cache: 'no-store' });
  if (!answer.ok) throw new Error(`${piece.name}: the server answered ${answer.status}`);

  const bytes = new Uint8Array(piece.size);
  let received = 0;
  const reader = answer.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > piece.size) throw new Error(`${piece.name} is larger than expected`);
    bytes.set(value, received);
    received += value.length;
    onReceived(received);
  }
  if (received !== piece.size || await fingerprint(bytes) !== piece.sha256) {
    throw new Error(`${piece.name} arrived damaged`);
  }
  return bytes;
}

async function fingerprint(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Reads a model file back as bytes. A file that was cut into parts is put together again.
export async function readModelFile(name) {
  const file = (await readList()).files.find((one) => one.name === name);
  const cache = await caches.open(MODEL_CACHE);
  const bytes = new Uint8Array(file.size);
  let position = 0;
  for (const piece of file.parts ?? [file]) {
    const stored = await cache.match(addressOf(piece.name));
    if (!stored) throw new Error(`${piece.name} is missing`);
    bytes.set(new Uint8Array(await stored.arrayBuffer()), position);
    position += piece.size;
  }
  return bytes;
}

export async function readModelText(name) {
  return new TextDecoder().decode(await readModelFile(name));
}
