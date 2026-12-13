import fs from 'node:fs';
import path from 'node:path';
import { T3kClient, T3kError } from './t3kClient.js';
import type { Model } from './t3kTypes.js';

interface CachedFile {
  name: string;
  data: Buffer;
  contentType: string;
}

/**
 * Fetches model files for the in-browser player. TONE3000 model URLs need the bearer token,
 * so the browser gets them through this server. A small LRU keeps repeated plays off the rate limit.
 */
export class PreviewCache {
  private cache = new Map<number, Promise<CachedFile>>();

  constructor(
    private readonly client: T3kClient,
    private readonly maxEntries = 24,
  ) {}

  get(modelId: number): Promise<CachedFile> {
    const cached = this.cache.get(modelId);
    if (cached) {
      this.cache.delete(modelId);
      this.cache.set(modelId, cached);
      return cached;
    }
    const pending = this.fetch(modelId);
    pending.catch(() => this.cache.delete(modelId));
    this.cache.set(modelId, pending);
    while (this.cache.size > this.maxEntries) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    return pending;
  }

  private async fetch(modelId: number): Promise<CachedFile> {
    const model = await this.client.getJson<Model>(`models/${modelId}`);
    if (!model.model_url) {
      throw new T3kError(`Model "${model.name}" has no download URL.`, 404);
    }
    const response = await this.client.fetch(model.model_url);
    if (!response.ok) {
      throw new T3kError(`Fetching "${model.name}" failed: HTTP ${response.status}`, response.status);
    }
    const isWav = path.extname(new URL(model.model_url).pathname).toLowerCase() === '.wav';
    return {
      name: model.name,
      data: Buffer.from(await response.arrayBuffer()),
      contentType: isWav ? 'audio/wav' : 'application/json',
    };
  }
}

export interface InstalledIr {
  name: string;
  path: string;
}

const MAX_IRS = 300;

/** WAV files under PiPedal's CabIR folder (factory IRs and downloads), as paths relative to it. */
export function listInstalledIrs(root: string): InstalledIr[] {
  const result: InstalledIr[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 3 || result.length >= MAX_IRS) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.wav')) {
        const relative = path.relative(root, full).split(path.sep).join('/');
        result.push({ name: safeDecode(relative.replace(/\.wav$/i, '')), path: relative });
        if (result.length >= MAX_IRS) return;
      }
    }
  };
  walk(root, 0);
  return result;
}

/** Folder names use PiPedal's percent-encoding; show them decoded. */
function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/%(?![0-9a-fA-F]{2})/g, '%25'));
  } catch {
    return text;
  }
}
