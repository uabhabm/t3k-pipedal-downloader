import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ETC_DOCS = '/etc/t3k-downloader/docs';

function hasSystemIndex(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'index.html'));
}

/** Ordered search paths for /docs/system (first match wins per file). */
export function listSystemDocsDirs(webDir: string): string[] {
  const ordered: string[] = [];
  const push = (dir: string) => {
    const resolved = path.resolve(dir);
    if (hasSystemIndex(resolved) && !ordered.includes(resolved)) ordered.push(resolved);
  };
  const configFile = process.env.T3K_CONFIG ?? path.resolve('config.json');
  push(path.join(path.dirname(path.resolve(configFile)), 'docs'));
  push(ETC_DOCS);
  push(path.join(webDir, 'docs', 'system'));
  push(path.resolve('docs', 'system'));
  return ordered;
}

/** Primary docs dir (first in {@link listSystemDocsDirs}). */
export function resolveSystemDocsDir(webDir: string): string | null {
  return listSystemDocsDirs(webDir)[0] ?? null;
}