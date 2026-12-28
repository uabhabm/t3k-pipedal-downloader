import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const systemDir = path.join(root, 'docs', 'system');
const before = path.join(systemDir, '_manual-before.html');
const after = path.join(systemDir, '_manual-after.html');

function findPandoc() {
  const local = path.join(process.env.LOCALAPPDATA ?? '', 'Pandoc', 'pandoc.exe');
  if (process.env.LOCALAPPDATA && fs.existsSync(local)) return local;
  const r = spawnSync('pandoc', ['--version'], { encoding: 'utf8', shell: true });
  if (r.status === 0) return 'pandoc';
  for (const p of ['/usr/bin/pandoc', '/usr/local/bin/pandoc']) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** Pandoc has no Mermaid filter; emit raw HTML blocks it can pass through. */
function prepareMarkdownForPandoc(mdText) {
  return mdText.replace(/```mermaid\r?\n([\s\S]*?)```/g, (_match, body) => {
    return `<pre class="mermaid">\n${body.trim()}\n</pre>\n\n`;
  });
}

const pandoc = findPandoc();
const builds = [
  { md: 'manual.sv.md', out: 'manual.sv.html', title: 'Bruksanvisning — TONE3000 × PiPedal' },
  { md: 'manual.md', out: 'manual.en.html', title: 'User manual — TONE3000 × PiPedal' },
];

if (!pandoc) {
  const missing = builds.filter((b) => !fs.existsSync(path.join(systemDir, b.out)));
  if (missing.length > 0) {
    console.warn('build-manual-html: pandoc not found; keep existing HTML or install pandoc');
    process.exit(missing.every((b) => fs.existsSync(path.join(systemDir, b.out))) ? 0 : 0);
  }
  console.warn('build-manual-html: pandoc not found; using committed HTML');
  process.exit(0);
}

for (const { md, out, title } of builds) {
  const mdPath = path.join(root, 'docs', md);
  const outPath = path.join(systemDir, out);
  if (!fs.existsSync(mdPath)) {
    console.warn('skip missing', md);
    continue;
  }
  const prepared = prepareMarkdownForPandoc(fs.readFileSync(mdPath, 'utf8'));
  const tempMd = path.join(systemDir, `_build-${path.basename(md)}`);
  fs.writeFileSync(tempMd, prepared, 'utf8');
  const args = [
    tempMd,
    '-o',
    outPath,
    '-s',
    `--metadata=title:${title}`,
    '--css=system.css',
    `--include-before-body=${before}`,
    `--include-after-body=${after}`,
    '--resource-path=docs',
    '--from=markdown+pipe_tables+raw_html',
  ];
  const r = spawnSync(pandoc, args, { encoding: 'utf8', cwd: root, shell: false });
  fs.unlinkSync(tempMd);
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status ?? 1);
  }
  console.log('Wrote', outPath);
}