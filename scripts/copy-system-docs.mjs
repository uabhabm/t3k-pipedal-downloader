import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'docs', 'system');
const dest = path.join(root, 'dist', 'web', 'docs', 'system');
const imagesSrc = path.join(root, 'docs', 'images');
const imagesDest = path.join(dest, 'images');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (name.startsWith('_')) continue;
    const s = path.join(from, name);
    const d = path.join(to, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

if (!fs.existsSync(src)) {
  console.warn('copy-system-docs: no docs/system');
  process.exit(0);
}
copyDir(src, dest);
if (fs.existsSync(imagesSrc)) copyDir(imagesSrc, imagesDest);
console.log('Copied system docs →', dest);