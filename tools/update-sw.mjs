// Writes the list of app files, and a version made from their contents, into docs/sw.js.
// Run it after changing anything in docs/:   node tools/update-sw.mjs
// Add --check to only test whether sw.js is up to date (the unit tests do that).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = fileURLToPath(new URL('../docs/', import.meta.url));
const swPath = join(docs, 'sw.js');

// Everything in docs/ belongs to the app shell, except the service worker itself, hidden files, and the
// speech model. From model/ only the list of files and the licences are kept.
const belongs = (path) => path !== 'sw.js' && !path.split('/').some((part) => part.startsWith('.'))
  && (!path.startsWith('model/') || path === 'model/model.json' || path.startsWith('model/LICENSE'));

const files = readdirSync(docs, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(docs, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .filter(belongs)
  .sort();

const hash = createHash('sha256');
for (const file of files) hash.update(file).update(readFileSync(join(docs, file)));
const version = hash.digest('hex').slice(0, 10);

// The start page is stored under './', the address the app opens at.
const list = files.map((file) => (file === 'index.html' ? './' : file));
const before = readFileSync(swPath, 'utf8');
const after = before
  .replace(/const VERSION = '.*';/, `const VERSION = '${version}';`)
  .replace(/const FILES = \[[^\]]*\];/, `const FILES = [\n${list.map((file) => `  '${file}',`).join('\n')}\n];`);

if (process.argv.includes('--check')) {
  if (before !== after) { console.error('docs/sw.js is out of date. Run: node tools/update-sw.mjs'); process.exit(1); }
  console.log(`docs/sw.js is up to date (${version}, ${files.length} files)`);
} else {
  writeFileSync(swPath, after);
  console.log(`docs/sw.js: version ${version}, ${files.length} files`);
}
