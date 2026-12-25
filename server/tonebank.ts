import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import type { CuratedLibrary } from './curated.js';
import { findToneGrid } from './tonegrid.js';

const SOURCE_TTL_MS = 10_000;
const DEV_PRESETS = path.resolve('jam', 'Presets');

export interface Tone3000Link {
  toneId: number;
  url: string;
  label: string;
}

export type ToneBankCollection = 'tonebank' | 'classic';

export interface ToneBankGearItem {
  kind: string;
  /** Short label for UI: Amp head, Pedal, IR, etc. */
  kindLabel: string;
  /** TONE3000 tone page title when known (slug-derived on the server; client may refresh via API). */
  title: string;
  /** Capture / setting line from the preset dependency, when present. */
  subtitle: string | null;
  toneId: number | null;
  toneUrl: string | null;
  /** Curated amp folder id for `/api/curated/amps/:id/thumbnail` when this capture is in the factory library. */
  curatedAmpId: string | null;
}

export interface ToneBankPresetSummary {
  id: string;
  /** Which shipped bank this preset comes from. */
  collection: ToneBankCollection;
  collectionTitle: string;
  artist: string;
  song: string;
  part: string;
  genre: string;
  creator: string;
  displayName: string;
  curatedModelId: string | null;
  curatedAmpId: string | null;
  matchedAmpName: string | null;
  matchedModelName: string | null;
  tone3000: Tone3000Link[];
  playable: boolean;
  /** Pieces in the preset signal chain (amp, cab IR, pedals). */
  gearCount: number;
}

export interface ToneBankPresetDetail extends ToneBankPresetSummary {
  description: string;
  pedalNames: string[];
  bankTitle: string;
  bankVersion: string;
  gear: ToneBankGearItem[];
}

export interface ToneBankCollectionInfo {
  id: ToneBankCollection;
  title: string;
  presetCount: number;
  file: string;
}

export interface ToneBankLibraryInfo {
  available: boolean;
  presetCount: number;
  genres: string[];
  collections: ToneBankCollectionInfo[];
  presets: ToneBankPresetSummary[];
}

interface ToneBankFile {
  title?: string;
  bankVersion?: string;
  presetCount?: number;
  genres?: string[];
  presets?: RawBankPreset[];
}

export interface RawBankPreset {
  id: string;
  artist?: string;
  song?: string;
  part?: string;
  genre?: string;
  creator?: string;
  preset?: {
    name?: string;
    description?: string;
    sound?: {
      amp?: { sha256?: string; gainDb?: number; volumeDb?: number };
      cabinet?: { sha256?: string; bypassed?: boolean };
      layout?: number[];
      /** `tone` is ToneGrid's tilt after the capture, at 1 kHz, from -6 to +6 dB. */
      pedals?: { id: number; model?: string; enabled?: boolean; input?: number; output?: number; tone?: number; type?: string }[];
      fx?: Record<string, ({ enabled?: boolean } & Record<string, unknown>) | undefined>;
    };
    dependencies?: { kind?: string; sha256?: string; attribution?: string; name?: string }[];
  };
}

interface BankSource {
  collection: ToneBankCollection;
  relative: string;
}

const BANK_SOURCES: BankSource[] = [
  { collection: 'tonebank', relative: path.join('ToneBank', 'tonebank.json') },
  { collection: 'classic', relative: path.join('ClassicTones', 'classic-tones.json') },
];

interface ParsedCache {
  signature: string;
  summaries: ToneBankPresetSummary[];
  collections: ToneBankCollectionInfo[];
  genres: string[];
  byId: Map<string, { summary: ToneBankPresetSummary; raw: RawBankPreset; bankTitle: string; bankVersion: string }>;
}

const TONE_URL = /https?:\/\/(?:www\.)?tone3000\.com\/tones\/[^/\s]+-(\d+)\/?/gi;
const TONE_SLUG = /https?:\/\/(?:www\.)?tone3000\.com\/tones\/([^/\s]+)-(\d+)\/?/i;
const SHA256_HEX = /^[a-f0-9]{64}$/i;

const KIND_LABELS: Record<string, string> = {
  amp: 'Amp head',
  cab: 'IR',
  pedal: 'Pedal',
  ir: 'IR',
  rack: 'Rack',
};

function humanizeToneSlug(slug: string): string {
  return slug
    .split('-')
    .map((word) => {
      if (!word) return word;
      if (/^\d+[a-z]?$/i.test(word) || word.length <= 2) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function toneFromAttribution(attribution: string | undefined): { toneId: number; url: string; title: string } | null {
  if (!attribution) return null;
  const match = attribution.match(TONE_SLUG);
  if (!match) return null;
  const toneId = Number(match[2]);
  if (!Number.isFinite(toneId) || toneId <= 0) return null;
  const url = match[0].replace(/\/$/, '');
  return { toneId, url, title: humanizeToneSlug(match[1]) };
}

function splitDependencyName(name: string | undefined): { title: string; subtitle: string | null } {
  if (!name) return { title: '', subtitle: null };
  const sep = name.includes(' — ') ? ' — ' : name.includes(' - ') ? ' - ' : null;
  if (!sep) return { title: name, subtitle: null };
  const [a, b] = name.split(sep);
  return { title: a.trim(), subtitle: b?.trim() ?? null };
}

function chainShaOrder(raw: RawBankPreset): string[] {
  const sound = raw.preset?.sound;
  if (!sound) return [];
  const order: string[] = [];
  const seen = new Set<string>();
  const push = (sha?: string) => {
    const key = sha?.toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    order.push(key);
  };
  if (sound.cabinet?.sha256 && sound.cabinet.bypassed !== true) push(sound.cabinet.sha256);
  push(sound.amp?.sha256);
  const pedals = sound.pedals ?? [];
  const byId = new Map(pedals.map((p) => [p.id, p]));
  for (const slot of sound.layout ?? []) {
    if (slot < 0) continue;
    const pedal = byId.get(slot);
    if (!pedal || pedal.enabled !== true) continue;
    const model = pedal.model;
    if (model && SHA256_HEX.test(model)) push(model);
  }
  return order;
}

function buildGearItem(
  dep: { kind?: string; sha256?: string; attribution?: string; name?: string },
  curated: CuratedLibrary,
): ToneBankGearItem | null {
  const kind = dep.kind ?? 'other';
  if (!['amp', 'cab', 'pedal', 'ir', 'rack'].includes(kind)) return null;
  const t3k = toneFromAttribution(dep.attribution);
  const fromName = splitDependencyName(dep.name);
  const resolved = dep.sha256 ? curated.resolveModelBySha256(dep.sha256) : null;
  const title = t3k?.title ?? (fromName.title || resolved?.ampName || dep.name || 'Unknown');
  const subtitle =
    fromName.subtitle ?? (resolved && fromName.title && resolved.modelName !== fromName.title ? resolved.modelName : null);
  return {
    kind,
    kindLabel: KIND_LABELS[kind] ?? kind,
    title,
    subtitle,
    toneId: t3k?.toneId ?? null,
    toneUrl: t3k?.url ?? null,
    curatedAmpId: resolved?.ampId ?? null,
  };
}

function gearChain(raw: RawBankPreset, curated: CuratedLibrary): ToneBankGearItem[] {
  const deps = raw.preset?.dependencies ?? [];
  const bySha = new Map<string, (typeof deps)[number]>();
  for (const dep of deps) {
    if (dep.sha256) bySha.set(dep.sha256.toLowerCase(), dep);
  }
  const items: ToneBankGearItem[] = [];
  for (const sha of chainShaOrder(raw)) {
    const dep = bySha.get(sha);
    if (!dep) continue;
    const item = buildGearItem(dep, curated);
    if (item) items.push(item);
  }
  return items;
}

function parseTone3000Links(...texts: (string | undefined)[]): Tone3000Link[] {
  const out: Tone3000Link[] = [];
  const seen = new Set<number>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(TONE_URL)) {
      const toneId = Number(match[1]);
      if (!Number.isFinite(toneId) || seen.has(toneId)) continue;
      seen.add(toneId);
      const url = match[0].replace(/\/$/, '');
      const label = text.includes('|') ? text.split('|').pop()!.trim() : url;
      out.push({ toneId, url, label });
    }
  }
  return out;
}

function ampSha256(raw: RawBankPreset): string | null {
  const fromSound = raw.preset?.sound?.amp?.sha256;
  if (fromSound) return fromSound.toLowerCase();
  const dep = raw.preset?.dependencies?.find((d) => d.kind === 'amp' && d.sha256);
  return dep?.sha256?.toLowerCase() ?? null;
}

function displayName(raw: RawBankPreset): string {
  if (raw.preset?.name) return raw.preset.name;
  const bits = [raw.artist, raw.song, raw.part].filter(Boolean);
  return bits.join(' — ') || raw.id;
}

function summarizePreset(
  raw: RawBankPreset,
  collection: ToneBankCollection,
  collectionTitle: string,
  curated: CuratedLibrary,
): ToneBankPresetSummary {
  const sha = ampSha256(raw);
  const resolved = sha ? curated.resolveModelBySha256(sha) : null;
  const attributions = raw.preset?.dependencies?.map((d) => d.attribution) ?? [];
  const tone3000 = parseTone3000Links(...attributions);
  const gear = gearChain(raw, curated);
  return {
    id: raw.id,
    collection,
    collectionTitle,
    artist: raw.artist ?? '',
    song: raw.song ?? '',
    part: raw.part ?? '',
    genre: raw.genre ?? '',
    creator: raw.creator ?? '',
    displayName: displayName(raw),
    curatedModelId: resolved?.modelId ?? null,
    curatedAmpId: resolved?.ampId ?? null,
    matchedAmpName: resolved?.ampName ?? null,
    matchedModelName: resolved?.modelName ?? null,
    tone3000,
    playable: resolved !== null,
    gearCount: gear.length,
  };
}

/** ToneGrid's bundled ToneBank and Classic Tones presets, read from disk next to PLAY/Amps. */
export class ToneBankLibrary {
  private cache: ParsedCache | null = null;
  private located: { at: number; presetsDir: string } | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly curated: CuratedLibrary,
  ) {}

  get available(): boolean {
    return this.parsed().summaries.length > 0;
  }

  info(): ToneBankLibraryInfo {
    const parsed = this.parsed();
    return {
      available: parsed.summaries.length > 0,
      presetCount: parsed.summaries.length,
      genres: parsed.genres,
      collections: parsed.collections,
      presets: parsed.summaries,
    };
  }

  get(presetId: string): ToneBankPresetDetail | null {
    const entry = this.parsed().byId.get(presetId);
    if (!entry) return null;
    const { summary, raw, bankTitle, bankVersion } = entry;
    const pedalNames =
      raw.preset?.dependencies
        ?.filter((d) => d.kind === 'pedal' && d.name)
        .map((d) => d.name!)
        .slice(0, 12) ?? [];
    return {
      ...summary,
      description: raw.preset?.description ?? '',
      pedalNames,
      bankTitle,
      bankVersion,
      gear: gearChain(raw, this.curated),
    };
  }

  /** The preset as ToneGrid stores it, for loading its whole rig into the Play preset. */
  raw(presetId: string): RawBankPreset | null {
    return this.parsed().byId.get(presetId)?.raw ?? null;
  }

  private presetsRoot(): string {
    if (this.located && Date.now() - this.located.at < SOURCE_TTL_MS) return this.located.presetsDir;
    let presetsDir = '';
    const toneGrid = findToneGrid(this.config.toneGridDir);
    if (toneGrid && fs.existsSync(toneGrid.presetsDir)) presetsDir = toneGrid.presetsDir;
    else if (fs.existsSync(DEV_PRESETS)) presetsDir = DEV_PRESETS;
    this.located = { at: Date.now(), presetsDir };
    return presetsDir;
  }

  private parsed(): ParsedCache {
    const root = this.presetsRoot();
    if (!root) {
      return { signature: '', summaries: [], collections: [], genres: [], byId: new Map() };
    }

    const parts: string[] = [root];
    const collections: ToneBankCollectionInfo[] = [];
    for (const source of BANK_SOURCES) {
      const file = path.join(root, source.relative);
      if (fs.existsSync(file)) parts.push(`${source.collection}:${fs.statSync(file).mtimeMs}`);
    }
    const signature = parts.join('|');
    if (this.cache && this.cache.signature === signature) return this.cache;

    const summaries: ToneBankPresetSummary[] = [];
    const byId = new Map<
      string,
      { summary: ToneBankPresetSummary; raw: RawBankPreset; bankTitle: string; bankVersion: string }
    >();
    const genres = new Set<string>();

    for (const source of BANK_SOURCES) {
      const file = path.join(root, source.relative);
      if (!fs.existsSync(file)) continue;
      const body = JSON.parse(fs.readFileSync(file, 'utf8')) as ToneBankFile;
      const collectionTitle = body.title ?? (source.collection === 'classic' ? 'Classic Tones' : 'ToneBank');
      let count = 0;
      for (const raw of body.presets ?? []) {
        if (!raw.id || !raw.preset) continue;
        const summary = summarizePreset(raw, source.collection, collectionTitle, this.curated);
        summaries.push(summary);
        byId.set(raw.id, {
          summary,
          raw,
          bankTitle: collectionTitle,
          bankVersion: body.bankVersion ?? '',
        });
        if (summary.genre) genres.add(summary.genre);
        count++;
      }
      if (count > 0) collections.push({ id: source.collection, title: collectionTitle, presetCount: count, file });
    }

    summaries.sort((a, b) => {
      const c = a.collectionTitle.localeCompare(b.collectionTitle);
      if (c !== 0) return c;
      return a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
    });

    this.cache = {
      signature,
      summaries,
      collections,
      genres: [...genres].sort((a, b) => a.localeCompare(b)),
      byId,
    };
    return this.cache;
  }
}
