import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { safeFilenameEncode } from './safeFilename.js';
import { findToneGrid } from './tonegrid.js';

const FILE_MODE = 0o664;
const DIR_MODE = 0o775;
const THUMBNAILS = ['thumbnail.png', 'thumbnail.jpg', 'thumbnail.jpeg', 'thumbnail.webp'];
/** How long a found (or missing) ToneGrid installation is trusted before looking again. */
const SOURCE_TTL_MS = 10_000;
/** ToneGrid's user folder copied into the repository, for development on a machine without ToneGrid. */
const DEV_COPY = path.resolve('jam', 'PLAY', 'Amps');

export interface CuratedModel {
  id: string;
  /** File name without .nam, e.g. "FD-62 Clean Bright". */
  name: string;
  /** The name without the amp's abbreviation, e.g. "Clean Bright". */
  label: string;
  /** Gain setting of the capture, 0 to 1, when the file records it. */
  gain: number | null;
  installed: boolean;
}

export interface CuratedAmp {
  id: string;
  name: string;
  hasThumbnail: boolean;
  creator: string | null;
  /** The amp as the creator named it, e.g. "Mesa Boogie Dual Rectifier Multi-Watt". */
  gearMake: string | null;
  /** TONE3000 gear type: "amp" for head captures, "amp_cab" or "full-rig" with a cabinet. */
  gear: string;
  url: string | null;
  description: string | null;
  models: CuratedModel[];
}

export interface CuratedCategory {
  id: string;
  label: string;
  amps: CuratedAmp[];
}

/** Where the library comes from: an installed ToneGrid, or a folder set with curatedDir. */
export interface CuratedSource {
  app: 'ToneGrid' | null;
  version: string | null;
  dir: string;
}

export interface CuratedLibraryInfo {
  available: boolean;
  dir: string;
  source: CuratedSource | null;
  categories: CuratedCategory[];
}

interface IndexedAmp extends Omit<CuratedAmp, 'models'> {
  dir: string;
  thumbnail: string | null;
  models: (Omit<CuratedModel, 'installed'> & { file: string })[];
}

interface Index {
  signature: string;
  categories: { id: string; label: string; amps: IndexedAmp[] }[];
  amps: Map<string, IndexedAmp>;
  models: Map<string, { amp: IndexedAmp; file: string; name: string }>;
  /** Factory NAM content hash (lowercase hex) → curated model id. */
  shaByModel: Map<string, string>;
}

interface NamMetadata {
  modeled_by?: string;
  gear_make?: string;
  gear_type?: string;
  t3k_gear?: string;
  gain?: number;
}

interface ToneGridInfo {
  creator?: string;
  url?: string;
  gear?: string;
  description?: string;
  models?: { file: string; sha256?: string }[];
}

interface FactoryHistory {
  files?: { path: string; sha256: string }[];
}

export class CuratedError extends Error {
  readonly status = 400;
}

const shortId = (text: string) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

/** "01 - Clean" → "Clean"; "USER" → "User". */
function categoryLabel(dirName: string): string {
  const label = dirName.replace(/^\d+\s*-\s*/, '').trim();
  return label === label.toUpperCase() ? label.charAt(0) + label.slice(1).toLowerCase() : label;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

/**
 * A curated amp library on disk, read in place from an installed ToneGrid's PLAY/Amps folder (or a folder set with
 * curatedDir): category folders ("01 - Clean", "02 - Edge", ...) holding one folder per amp, with its NAM captures
 * and a thumbnail.png.
 */
export class CuratedLibrary {
  private index: Index | null = null;
  private found: { at: number; source: CuratedSource | null; root: string } | null = null;

  constructor(private readonly config: AppConfig) {}

  /** The library's source, looked up again every few seconds so installing or removing ToneGrid needs no restart. */
  private locate(): { source: CuratedSource | null; root: string } {
    if (this.found && Date.now() - this.found.at < SOURCE_TTL_MS) return this.found;
    let source: CuratedSource | null = null;
    let root = '';
    if (this.config.curatedDir) {
      source = { app: null, version: null, dir: this.config.curatedDir };
      root = this.config.curatedDir;
    } else {
      const toneGrid = findToneGrid(this.config.toneGridDir);
      if (toneGrid) {
        source = { app: 'ToneGrid', version: toneGrid.version, dir: toneGrid.dir };
        root = toneGrid.ampsDir;
      } else if (fs.existsSync(DEV_COPY)) {
        source = { app: 'ToneGrid', version: null, dir: DEV_COPY };
        root = DEV_COPY;
      }
    }
    this.found = { at: Date.now(), source, root };
    return this.found;
  }

  private get root(): string {
    return this.locate().root;
  }

  /** True when the library has at least one amp, so the Curated amps tab is worth showing. */
  get available(): boolean {
    return this.current().amps.size > 0;
  }

  info(): CuratedLibraryInfo {
    const index = this.current();
    const namRoot = path.join(this.config.uploadsDir, this.config.namSubdir);
    const { source, root } = this.locate();
    return {
      available: index.amps.size > 0,
      dir: root,
      source: index.amps.size > 0 ? source : null,
      categories: index.categories.map((category) => ({
        id: category.id,
        label: category.label,
        amps: category.amps.map(({ dir: _dir, thumbnail, models, ...amp }) => ({
          ...amp,
          models: models.map(({ file, ...model }) => ({
            ...model,
            installed: fs.existsSync(path.join(namRoot, safeFilenameEncode(amp.name), path.basename(file))),
          })),
        })),
      })),
    };
  }

  thumbnail(ampId: string): string | null {
    return this.current().amps.get(ampId)?.thumbnail ?? null;
  }

  model(modelId: string): { file: string; name: string; ampName: string; ampId: string; gear: string } | null {
    const entry = this.current().models.get(modelId);
    return entry ? { file: entry.file, name: entry.name, ampName: entry.amp.name, ampId: entry.amp.id, gear: entry.amp.gear } : null;
  }

  /** An amp's captures, to switch between them. */
  variants(ampId: string): { id: string; label: string }[] {
    return this.current().amps.get(ampId)?.models.map((m) => ({ id: m.id, label: m.label })) ?? [];
  }

  /** Resolves a ToneGrid factory NAM hash (from ToneBank presets) to a curated model for ▶ Rig. */
  resolveModelBySha256(sha256: string): { modelId: string; ampId: string; ampName: string; modelName: string } | null {
    const modelId = this.current().shaByModel.get(sha256.toLowerCase());
    if (!modelId) return null;
    const entry = this.current().models.get(modelId);
    if (!entry) return null;
    return { modelId, ampId: entry.amp.id, ampName: entry.amp.name, modelName: entry.name };
  }

  /** Copies captures into PiPedal's NeuralAmpModels folder, one subfolder per amp. */
  install(modelIds: unknown): { folders: string[]; files: number } {
    if (!Array.isArray(modelIds) || modelIds.length === 0) throw new CuratedError('Choose at least one model.');
    const folders = new Set<string>();
    let files = 0;
    for (const id of modelIds.slice(0, 100)) {
      const entry = typeof id === 'string' ? this.current().models.get(id) : undefined;
      if (!entry) throw new CuratedError(`Unknown curated model "${String(id)}".`);
      const folder = path.join(this.config.uploadsDir, this.config.namSubdir, safeFilenameEncode(entry.amp.name));
      if (fs.mkdirSync(folder, { recursive: true })) chmodQuiet(folder, DIR_MODE);
      const target = path.join(folder, path.basename(entry.file));
      fs.copyFileSync(entry.file, target);
      chmodQuiet(target, FILE_MODE);
      folders.add(folder);
      files++;
    }
    return { folders: [...folders], files };
  }

  /** The index, rebuilt when a category or amp folder has changed (added, removed or renamed files). */
  private current(): Index {
    const signature = this.signature();
    if (!this.index || this.index.signature !== signature) this.index = this.build(signature);
    return this.index;
  }

  private signature(): string {
    if (!this.root) return '';
    const parts: string[] = [this.root];
    for (const category of subdirs(this.root)) {
      const dir = path.join(this.root, category);
      parts.push(`${category}:${fs.statSync(dir).mtimeMs}`);
      for (const amp of subdirs(dir)) parts.push(`${amp}:${fs.statSync(path.join(dir, amp)).mtimeMs}`);
    }
    return parts.join('|');
  }

  private build(signature: string): Index {
    const index: Index = { signature, categories: [], amps: new Map(), models: new Map(), shaByModel: new Map() };
    if (!this.root) return index;
    for (const categoryDir of subdirs(this.root)) {
      const amps: IndexedAmp[] = [];
      for (const ampDir of subdirs(path.join(this.root, categoryDir))) {
        const amp = this.readAmp(categoryDir, ampDir);
        if (!amp) continue;
        amps.push(amp);
        index.amps.set(amp.id, amp);
        for (const model of amp.models) index.models.set(model.id, { amp, file: model.file, name: model.name });
      }
      if (amps.length > 0) index.categories.push({ id: shortId(categoryDir), label: categoryLabel(categoryDir), amps });
    }
    this.indexSha256(index);
    return index;
  }

  private indexSha256(index: Index): void {
    const history = readJson<FactoryHistory>(path.join(this.root, 'factory-history.json'));
    for (const entry of history?.files ?? []) {
      if (!entry.sha256 || !/\.nam$/i.test(entry.path)) continue;
      const parts = entry.path.replace(/\\/g, '/').split('/');
      if (parts.length < 3) continue;
      const modelId = shortId(`${parts[0]}/${parts[1]}/${parts[parts.length - 1]}`);
      if (index.models.has(modelId)) index.shaByModel.set(entry.sha256.toLowerCase(), modelId);
    }
    for (const categoryDir of subdirs(this.root)) {
      for (const ampDir of subdirs(path.join(this.root, categoryDir))) {
        const info = readJson<ToneGridInfo>(path.join(this.root, categoryDir, ampDir, '.tonegrid-tone3000.json'));
        for (const model of info?.models ?? []) {
          if (!model.sha256 || !model.file) continue;
          const file = model.file.endsWith('.nam') ? model.file : `${model.file}.nam`;
          const modelId = shortId(`${categoryDir}/${ampDir}/${file}`);
          if (index.models.has(modelId)) index.shaByModel.set(model.sha256.toLowerCase(), modelId);
        }
      }
    }
    for (const [modelId, entry] of index.models) {
      try {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(entry.file)).digest('hex');
        index.shaByModel.set(hash, modelId);
      } catch {
        // Unreadable capture.
      }
    }
  }

  private readAmp(categoryDir: string, ampDir: string): IndexedAmp | null {
    const dir = path.join(this.root, categoryDir, ampDir);
    const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.nam')).sort();
    if (files.length === 0) return null;
    const info = readJson<ToneGridInfo>(path.join(dir, '.tonegrid-tone3000.json'));
    const metadata = files.map((f) => readJson<{ metadata?: NamMetadata }>(path.join(dir, f))?.metadata ?? {});
    const names = files.map((f) => f.replace(/\.nam$/i, ''));
    // Files are named "<abbreviation> <setting>", e.g. "FD-62 Clean Bright"; the abbreviation is shared.
    const prefix = names.every((n) => n.includes(' ') && n.split(' ')[0] === names[0].split(' ')[0]) ? names[0].split(' ')[0] : '';
    const thumbnail = THUMBNAILS.map((t) => path.join(dir, t)).find((t) => fs.existsSync(t)) ?? null;
    const first = metadata[0];
    return {
      id: shortId(`${categoryDir}/${ampDir}`),
      name: ampDir,
      dir,
      thumbnail,
      hasThumbnail: thumbnail !== null,
      creator: info?.creator ?? first.modeled_by ?? null,
      gearMake: first.gear_make && !/null/i.test(first.gear_make) ? first.gear_make : null,
      gear: (info?.gear ?? first.t3k_gear ?? first.gear_type ?? 'amp').replace(/_/g, '-'),
      url: info?.url ?? null,
      description: info?.description ?? null,
      models: files.map((f, i) => ({
        id: shortId(`${categoryDir}/${ampDir}/${f}`),
        name: names[i],
        label: prefix ? names[i].slice(prefix.length).trim() : names[i],
        gain: typeof metadata[i].gain === 'number' ? metadata[i].gain! : null,
        file: path.join(dir, f),
      })),
    };
  }
}

function chmodQuiet(target: string, mode: number): void {
  try {
    fs.chmodSync(target, mode);
  } catch {
    // Not supported on every filesystem.
  }
}
