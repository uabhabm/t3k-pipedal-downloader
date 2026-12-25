import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A ToneGrid installation whose factory amp library the Curated amps tab reads in place. */
export interface ToneGridInstall {
  /** The VST3 bundle or application folder, e.g. /usr/local/lib/vst3/ToneGrid.vst3. */
  dir: string;
  /** Resources root inside the bundle (Contents/Resources or equivalent). */
  resourcesDir: string;
  /** Its PLAY/Amps folder: category folders ("01 - Clean", ...) of amp folders. */
  ampsDir: string;
  /** Shipped preset libraries (ToneBank, Classic Tones, …). */
  presetsDir: string;
  version: string | null;
}

/** Where ToneGrid's resources live inside a VST3 bundle, the application folder, or a plain copy. */
const RESOURCE_DIRS = [path.join('Contents', 'Resources'), 'Resources', ''];

/**
 * Standard places ToneGrid ends up on Linux: its VST3 copied system-wide or per user (the ZIP's manual method), the
 * `tonegrid-vst3` and `tonegrid` packages its installer installs, or an unpacked folder in /opt.
 */
function candidates(explicit: string): string[] {
  const homes = new Set([os.homedir()]);
  try {
    for (const user of fs.readdirSync('/home')) homes.add(path.join('/home', user));
  } catch {
    // No /home here (Windows, containers).
  }
  return [
    ...(explicit ? [path.resolve(explicit)] : []),
    '/usr/local/lib/vst3/ToneGrid.vst3',
    '/usr/lib/vst3/ToneGrid.vst3',
    '/usr/lib/tonegrid',
    '/opt/tonegrid',
    '/opt/ToneGrid',
    ...[...homes].map((home) => path.join(home, '.vst3', 'ToneGrid.vst3')),
  ];
}

function hasCategories(dir: string): boolean {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).some((d) => d.isDirectory() && !d.name.startsWith('.'));
  } catch {
    return false;
  }
}

/** moduleinfo.json (VST3) or manifest.json (application). moduleinfo.json has trailing commas, so no JSON.parse. */
function readVersion(resources: string): string | null {
  for (const name of ['moduleinfo.json', 'manifest.json']) {
    try {
      const head = fs.readFileSync(path.join(resources, name), 'utf8').slice(0, 4096);
      const match = head.match(/"version"\s*:\s*"(\d+(?:\.\d+)+[^"]*)"/i);
      if (match) return match[1];
    } catch {
      // Not there or not readable.
    }
  }
  return null;
}

/** The first readable ToneGrid installation with a factory amp library, or null when ToneGrid isn't installed. */
export function findToneGrid(explicit = ''): ToneGridInstall | null {
  for (const dir of candidates(explicit)) {
    for (const sub of RESOURCE_DIRS) {
      const resources = path.join(dir, sub);
      const ampsDir = path.join(resources, 'PLAY', 'Amps');
      if (hasCategories(ampsDir)) {
        return {
          dir,
          resourcesDir: resources,
          ampsDir,
          presetsDir: path.join(resources, 'Presets'),
          version: readVersion(resources),
        };
      }
    }
  }
  return null;
}
