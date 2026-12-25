import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { findToneGrid } from './tonegrid.js';

/** How long a found (or missing) ToneGrid installation is trusted before looking again. */
const SOURCE_TTL_MS = 10_000;
const PEDAL_IMAGES = ['face.png', 'face-sharp.png'];

export interface PedalCapture {
  id: string;
  /** e.g. "Light Gain — Gain 7h · Tone 9h". */
  label: string;
  recommended: boolean;
}

export interface ToneGridPedal {
  id: string;
  name: string;
  /** The captured pedal, e.g. "Blues Driver BD-2 - MaestrodiMusica". */
  section: string | null;
  /** ToneGrid's pedal family, e.g. "Overdrive". */
  family: string | null;
  description: string | null;
  hasImage: boolean;
  captures: PedalCapture[];
}

export interface CabinetIr {
  id: string;
  /** e.g. "Marshall 1960AV 4x12 Balanced". */
  name: string;
  /** The cabinet, e.g. "ToneGrid Marshall 1960AV 4x12". */
  pack: string;
  /** Speaker layout, e.g. "4x12". */
  category: string;
  mic: string;
  hasImage: boolean;
}

export interface ToneGridGearInfo {
  pedals: ToneGridPedal[];
  cabinets: CabinetIr[];
}

interface IndexedCapture extends PedalCapture {
  file: string;
  sha256: string;
  pedal: IndexedPedal;
}

interface IndexedPedal extends Omit<ToneGridPedal, 'captures' | 'hasImage'> {
  image: string | null;
  captures: IndexedCapture[];
}

interface IndexedIr extends Omit<CabinetIr, 'hasImage'> {
  file: string;
  image: string | null;
  sha256: string;
}

interface Index {
  root: string;
  pedals: IndexedPedal[];
  captures: Map<string, IndexedCapture>;
  captureBySha: Map<string, IndexedCapture>;
  irs: Map<string, IndexedIr>;
  irBySha: Map<string, IndexedIr>;
  irByFile: Map<string, IndexedIr>;
  /** Amp capture hash → ToneGrid's recommended cabinet IR for it. */
  recommendations: Map<string, IndexedIr>;
  /** ToneGrid preset pedal ids ("pedal-10") → pedal names, for pedals of every kind. */
  legacyNames: Map<number, string>;
}

interface ModuleJson {
  id?: string;
  name?: string;
  kind?: string;
  placement?: string;
  legacy?: { pedalId?: number };
  captures?: { label?: string; file?: string; sha256?: string; recommended?: string | boolean; section?: string }[];
}

interface PedalCatalogue {
  pedals?: { key?: string; runtimeFolder?: string; family?: string; descriptionKey?: string }[];
}

interface CabinetCatalog {
  irs?: { file?: string; image?: string; name?: string; pack?: string; category?: string; mic?: string; sha256?: string }[];
  recommendations?: Record<string, string>;
}

const shortId = (text: string) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** ToneGrid's English UI strings by key, e.g. "pedal.family.boost" → "Boost". */
function translations(file: string): Map<string, string> {
  const result = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const name = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'string') result.set(name, value);
      else if (value && typeof value === 'object') walk(value, name);
    }
  };
  const strings = readJson<{ strings?: unknown }>(file)?.strings;
  if (strings && typeof strings === 'object') walk(strings, '');
  return result;
}

/** ToneGrid's NAM pedals (PLAY/Pedals) and cabinet IRs (PLAY/Cabinets), read in place from its installation. */
export class ToneGridGear {
  private index: Index | null = null;
  private located: { at: number; root: string } | null = null;

  constructor(private readonly config: AppConfig) {}

  private root(): string {
    if (this.located && Date.now() - this.located.at < SOURCE_TTL_MS) return this.located.root;
    const toneGrid = findToneGrid(this.config.toneGridDir);
    this.located = { at: Date.now(), root: toneGrid ? path.join(toneGrid.resourcesDir, 'PLAY') : '' };
    return this.located.root;
  }

  private current(): Index {
    const root = this.root();
    if (this.index && this.index.root === root) return this.index;
    this.index = this.build(root);
    return this.index;
  }

  info(): ToneGridGearInfo {
    const index = this.current();
    return {
      pedals: index.pedals.map(({ image, captures, ...pedal }) => ({
        ...pedal,
        hasImage: image !== null,
        captures: captures.map(({ id, label, recommended }) => ({ id, label, recommended })),
      })),
      cabinets: [...index.irs.values()].map(({ id, name, pack, category, mic, image }) => ({ id, name, pack, category, mic, hasImage: image !== null })),
    };
  }

  capture(id: string): { file: string; label: string; pedalId: string; pedalName: string } | null {
    const capture = this.current().captures.get(id);
    return capture ? { file: capture.file, label: capture.label, pedalId: capture.pedal.id, pedalName: capture.pedal.name } : null;
  }

  captureBySha(sha256: string): { id: string; file: string; label: string; pedalId: string; pedalName: string } | null {
    const capture = this.current().captureBySha.get(sha256.toLowerCase());
    return capture ? { id: capture.id, file: capture.file, label: capture.label, pedalId: capture.pedal.id, pedalName: capture.pedal.name } : null;
  }

  /** A pedal's name by its number in ToneGrid presets. */
  pedalName(legacyId: number): string | null {
    return this.current().legacyNames.get(legacyId) ?? null;
  }

  /** The ToneGrid pedal capture a file is a copy of: copies are kept as <pedal folder>/<capture file>. */
  captureByCopy(pedalId: string, fileName: string): { id: string; label: string; pedalId: string; pedalName: string } | null {
    const pedal = this.current().pedals.find((p) => p.id === pedalId);
    const capture = pedal?.captures.find((c) => path.basename(c.file) === fileName);
    return pedal && capture ? { id: capture.id, label: capture.label, pedalId: pedal.id, pedalName: pedal.name } : null;
  }

  pedalImage(pedalId: string): string | null {
    return this.current().pedals.find((p) => p.id === pedalId)?.image ?? null;
  }

  ir(id: string): IndexedIr | null {
    return this.current().irs.get(id) ?? null;
  }

  irBySha(sha256: string): IndexedIr | null {
    return this.current().irBySha.get(sha256.toLowerCase()) ?? null;
  }

  /** The ToneGrid cabinet IR a file is a copy of, recognized by its name. */
  irByFileName(name: string): IndexedIr | null {
    return this.current().irByFile.get(name) ?? null;
  }

  /** ToneGrid's cabinet for an amp capture, by the capture's hash. */
  recommendedIr(ampSha256: string): IndexedIr | null {
    return this.current().recommendations.get(ampSha256.toLowerCase()) ?? null;
  }

  private build(root: string): Index {
    const index: Index = {
      root,
      pedals: [],
      captures: new Map(),
      captureBySha: new Map(),
      irs: new Map(),
      irBySha: new Map(),
      irByFile: new Map(),
      recommendations: new Map(),
      legacyNames: new Map(),
    };
    if (!root) return index;
    this.readPedals(path.join(root, 'Pedals'), index);
    this.readCabinets(path.join(root, 'Cabinets'), index);
    return index;
  }

  private readPedals(dir: string, index: Index): void {
    let folders: string[] = [];
    try {
      folders = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    } catch {
      return;
    }
    const strings = translations(path.join(dir, '..', '..', 'Shared', 'Translations', 'en.json'));
    const catalogue = new Map(
      (readJson<PedalCatalogue>(path.join(dir, 'catalogue.json'))?.pedals ?? []).map((p) => [p.runtimeFolder ?? p.key ?? '', p]),
    );
    for (const folder of folders) {
      const pedalDir = path.join(dir, folder);
      const entry = catalogue.get(folder);
      const family = entry?.family ? (strings.get(`pedal.family.${entry.family.toLowerCase()}`) ?? entry.family) : null;
      const description = entry?.descriptionKey ? (strings.get(entry.descriptionKey) ?? null) : null;
      const module = readJson<ModuleJson>(path.join(pedalDir, 'module.json'));
      if (module?.name && typeof module.legacy?.pedalId === 'number') index.legacyNames.set(module.legacy.pedalId, module.name);
      if (!module || module.kind !== 'nam' || module.placement !== 'pedal' || !module.captures?.length) continue;
      const assets = path.join(pedalDir, 'Assets');
      let image = PEDAL_IMAGES.map((f) => path.join(assets, f)).find((f) => fs.existsSync(f)) ?? null;
      if (!image) {
        try {
          const body = fs.readdirSync(assets).find((f) => /body\.png$/i.test(f));
          if (body) image = path.join(assets, body);
        } catch {
          // No artwork.
        }
      }
      const pedal: IndexedPedal = { id: folder, name: module.name ?? folder, section: null, family, description, image, captures: [] };
      for (const c of module.captures) {
        if (!c.file || !c.sha256) continue;
        const file = path.join(pedalDir, c.file);
        if (!fs.existsSync(file)) continue;
        const capture: IndexedCapture = {
          id: shortId(`${folder}/${c.file}`),
          label: c.label ?? path.basename(c.file, '.nam'),
          recommended: c.recommended === true || c.recommended === 'true',
          file,
          sha256: c.sha256.toLowerCase(),
          pedal,
        };
        pedal.section ??= c.section ?? null;
        pedal.captures.push(capture);
        index.captures.set(capture.id, capture);
        index.captureBySha.set(capture.sha256, capture);
      }
      if (pedal.captures.length) index.pedals.push(pedal);
    }
  }

  private readCabinets(dir: string, index: Index): void {
    const catalog = readJson<CabinetCatalog>(path.join(dir, 'catalog.json'));
    for (const entry of catalog?.irs ?? []) {
      if (!entry.file || !entry.sha256) continue;
      const file = path.join(dir, entry.file);
      if (!fs.existsSync(file)) continue;
      const image = entry.image && fs.existsSync(path.join(dir, entry.image)) ? path.join(dir, entry.image) : null;
      const ir: IndexedIr = {
        id: shortId(entry.file),
        name: entry.name ?? path.basename(entry.file, '.wav'),
        pack: entry.pack ?? path.basename(path.dirname(entry.file)),
        category: entry.category ?? '',
        mic: entry.mic ?? '',
        file,
        image,
        sha256: entry.sha256.toLowerCase(),
      };
      index.irs.set(ir.id, ir);
      index.irBySha.set(ir.sha256, ir);
      index.irByFile.set(path.basename(file), ir);
    }
    const byRelative = new Map([...index.irs.values()].map((ir) => [path.relative(dir, ir.file).replace(/\\/g, '/'), ir]));
    for (const [sha, relative] of Object.entries(catalog?.recommendations ?? {})) {
      const ir = byRelative.get(relative);
      if (ir) index.recommendations.set(sha.toLowerCase(), ir);
    }
  }

  cabinetImage(irId: string): string | null {
    return this.current().irs.get(irId)?.image ?? null;
  }
}
