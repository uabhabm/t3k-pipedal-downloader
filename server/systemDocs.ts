import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ETC_DOCS = '/etc/t3k-downloader/docs';

/** Directory of shipped system documentation (HTML, markdown, PDF). Prefer /etc on Linux installs. */
export function resolveSystemDocsDir(webDir: string): string | null {
  const configFile = process.env.T3K_CONFIG ?? path.resolve('config.json');
  const besideConfig = path.join(path.dirname(path.resolve(configFile)), 'docs');
  if (fs.existsSync(path.join(besideConfig, 'index.html'))) return besideConfig;
  if (fs.existsSync(path.join(ETC_DOCS, 'index.html'))) return ETC_DOCS;
  const bundled = path.join(webDir, 'docs', 'system');
  if (fs.existsSync(path.join(bundled, 'index.html'))) return bundled;
  const dev = path.resolve('docs', 'system');
  if (fs.existsSync(path.join(dev, 'index.html'))) return dev;
  return null;
}