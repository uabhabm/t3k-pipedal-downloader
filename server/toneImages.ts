import fs from 'node:fs';
import path from 'node:path';
import { run } from './backing.js';
import type { AppConfig } from './config.js';
import type { T3kClient } from './t3kClient.js';
import type { Model, PaginatedResponse, Tone } from './t3kTypes.js';

const IMAGE_HOST = 'assets.tone3000.com';
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
/** Wide enough for Play's cards on a high-density screen. */
const WIDTH = 480;

/** One of a TONE3000 tone's models, e.g. a pedal's settings or an amp's channels. */
export interface ToneVariant {
  id: number;
  name: string;
  architecture: string | null;
}

/**
 * What Play shows of TONE3000 tones put into it: the tone's photo, shrunk with ffmpeg to <data>/tone-images/<tone
 * id>.jpg, and its models (<tone id>.models.json) to switch between, with which tone each model belongs to so a
 * block's file leads to both.
 */
export class ToneImages {
  private models: Record<string, number> | null = null;
  private pending = new Map<string, Promise<void>>();
  private lookedUp = new Set<number>();

  constructor(
    private readonly config: AppConfig,
    private readonly client: T3kClient,
  ) {}

  private get dir(): string {
    return path.join(this.config.dataDir, 'tone-images');
  }

  private get modelsFile(): string {
    return path.join(this.dir, 'models.json');
  }

  private modelTones(): Record<string, number> {
    if (!this.models) {
      try {
        this.models = JSON.parse(fs.readFileSync(this.modelsFile, 'utf8')) as Record<string, number>;
      } catch {
        this.models = {};
      }
    }
    return this.models;
  }

  /** The tone's photo, if it was fetched. */
  file(toneId: number): string | null {
    if (!Number.isInteger(toneId) || toneId <= 0) return null;
    const file = path.join(this.dir, `${toneId}.jpg`);
    return fs.existsSync(file) ? file : null;
  }

  /** The tone's models, if they were fetched. */
  variants(toneId: number): ToneVariant[] | null {
    if (!Number.isInteger(toneId) || toneId <= 0) return null;
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, `${toneId}.models.json`), 'utf8')) as ToneVariant[];
    } catch {
      return null;
    }
  }

  /** The tone a model belongs to, if a model of it was put into Play. */
  toneOf(modelId: number): number | null {
    return this.modelTones()[String(modelId)] ?? null;
  }

  /** For blocks put into Play before this was kept: finds the model's tone, photo and models in the background, once. */
  lookUp(modelId: number, toneId: number | null): void {
    if (this.lookedUp.has(modelId) || (toneId !== null && this.file(toneId) && this.variants(toneId))) return;
    this.lookedUp.add(modelId);
    const tone = toneId !== null ? Promise.resolve(toneId) : this.client.getJson<{ tone_id?: number }>(`models/${modelId}`).then((m) => m.tone_id ?? null);
    tone
      .then((id) => (id ? this.fetch(id, modelId) : undefined))
      .catch((e: Error) => console.warn(`Photo and models for model ${modelId}: ${e.message}`));
  }

  /** Fetches the tone's first photo and its models once, and remembers the model's tone. */
  async fetch(toneId: number, modelId: number): Promise<void> {
    const models = this.modelTones();
    if (models[String(modelId)] !== toneId) {
      models[String(modelId)] = toneId;
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.modelsFile, JSON.stringify(models));
    }
    const jobs: Promise<void>[] = [];
    if (!this.file(toneId)) jobs.push(this.once(`photo:${toneId}`, () => this.downloadPhoto(toneId)));
    if (!this.variants(toneId)) jobs.push(this.once(`models:${toneId}`, () => this.downloadVariants(toneId)));
    await Promise.all(jobs);
  }

  private once(key: string, job: () => Promise<void>): Promise<void> {
    let pending = this.pending.get(key);
    if (!pending) {
      pending = job().finally(() => this.pending.delete(key));
      this.pending.set(key, pending);
    }
    return pending;
  }

  private async downloadVariants(toneId: number): Promise<void> {
    const variants: ToneVariant[] = [];
    for (let page = 1; page <= 10; page++) {
      const result = await this.client.getJson<PaginatedResponse<Model>>(`models?tone_id=${toneId}&page=${page}&page_size=300`);
      variants.push(...result.data.map((m) => ({ id: m.id, name: m.name, architecture: m.architecture_version })));
      if (page >= result.total_pages || result.data.length === 0) break;
    }
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, `${toneId}.models.json`), JSON.stringify(variants));
  }

  private async downloadPhoto(toneId: number): Promise<void> {
    const tone = await this.client.getJson<Tone>(`tones/${toneId}`);
    const url = tone.images?.find((u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'https:' && parsed.hostname === IMAGE_HOST;
      } catch {
        return false;
      }
    });
    if (!url) return;
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Fetching the tone's photo failed: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MAX_SOURCE_BYTES) throw new Error("The tone's photo is too large.");
    fs.mkdirSync(this.dir, { recursive: true });
    const source = path.join(this.dir, `${toneId}.source`);
    const target = path.join(this.dir, `${toneId}.jpg`);
    fs.writeFileSync(source, data);
    try {
      await run(this.config.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-vf', `scale='min(${WIDTH},iw)':-2`, '-frames:v', '1', '-q:v', '4', `${target}.part.jpg`], undefined, 60_000);
      fs.renameSync(`${target}.part.jpg`, target);
    } finally {
      fs.rmSync(source, { force: true });
      fs.rmSync(`${target}.part.jpg`, { force: true });
    }
  }
}
