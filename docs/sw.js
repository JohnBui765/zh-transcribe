// The service worker. It sits between the app and the internet and does two jobs:
//   1. It keeps the app's own files on this computer, so the app opens with no connection.
//   2. It adds two headers to every file it keeps. Only with them does the browser let a page use several
//      processor threads that share memory. GitHub Pages can't send such headers itself.
//
// VERSION and FILES are written by "node tools/update-sw.mjs". Run it after changing any app file, or
// installed apps keep the old one. The speech model isn't in this list: js/model-store.js looks after it.
//
// All my web apps share one address (johnbui765.github.io), and so one Cache Storage. This worker opens
// its caches by name (never caches.match(), which searches every app's), and deletes only caches whose
// name starts with "zh-transcribe-".
importScripts('js/config.js');

const VERSION = '71ff2cce8c';
const FILES = [
  'LICENSE.txt',
  'css/app.css',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  './',
  'js/app.js',
  'js/audio.js',
  'js/config.js',
  'js/engine/LICENSE-sherpa-onnx.txt',
  'js/engine/clips.js',
  'js/engine/features.js',
  'js/engine/sensevoice.js',
  'js/engine/speech-detector.js',
  'js/engine/worker.js',
  'js/model-store.js',
  'js/player.js',
  'js/settings.js',
  'js/strip.js',
  'js/text.js',
  'js/transcript.js',
  'licences.html',
  'manifest.webmanifest',
  'model/LICENSE-sensevoice.txt',
  'model/LICENSE-silero-vad.txt',
  'model/model.json',
  'vendor/onnxruntime-web/LICENSE.txt',
  'vendor/onnxruntime-web/ThirdPartyNotices.txt',
  'vendor/onnxruntime-web/VERSION.txt',
  'vendor/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  'vendor/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  'vendor/onnxruntime-web/ort.wasm.min.mjs',
];

const { PREFIX, MODEL_CACHE } = self.ZH;
const SHELL_CACHE = `${PREFIX}shell-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(FILES.map((file) => store(cache, file)));
    await self.skipWaiting();
  })());
});

// The headers are added here, once, and not each time a file is handed out. That matters during an update:
// the browser stops the old service worker, and whatever it was still passing on by itself would never
// arrive. A stored file needs no such help. The browser reads it straight from the cache.
async function store(cache, file) {
  // cache: 'reload' asks the server itself, so an update can't mix old and new files.
  const response = await fetch(file, { cache: 'reload' });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  await cache.put(file, new Response(response.body, { status: 200, headers }));
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== SHELL_CACHE && name !== MODEL_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { scope } = self.registration;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;

  const file = request.url.slice(scope.length).replace(/[?#].*$/, '') || './';
  if (FILES.includes(file)) event.respondWith(storedFile(file, request));
  else if (request.mode === 'navigate') event.respondWith(storedFile('./', request));
  // Everything else, such as the parts of the speech model, goes straight to the internet.
});

async function storedFile(file, request) {
  const cache = await caches.open(SHELL_CACHE);
  return (await cache.match(file)) ?? fetch(request);
}
