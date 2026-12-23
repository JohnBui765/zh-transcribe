// A small web server for trying the app on your own computer:   node tools/serve.mjs
// It serves docs/ under the same path as GitHub Pages, and like GitHub Pages it sends no special
// headers, so the service worker has to do its work here too.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const docs = fileURLToPath(new URL('../docs/', import.meta.url));
const BASE = '/zh-transcribe/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};

export function serve(port = 0) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = join(docs, normalize(path.slice(BASE.length) || 'index.html'));
    const info = path.startsWith(BASE) && file.startsWith(docs) && statSync(file, { throwIfNoEntry: false });
    if (!info || !info.isFile()) return response.writeHead(404).end('Not found');
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size });
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, 'localhost', () => {
    resolve({ url: `http://localhost:${server.address().port}${BASE}`, close: () => server.close() });
  }));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Open', (await serve(8080)).url);
}
