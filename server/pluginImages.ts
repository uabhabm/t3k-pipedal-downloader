import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';

const LIST_FILE = 'plugin-images.json';
const IMAGE_FILE = /\.(png|jpe?g|webp|svg)$/i;

export interface ImagePlugin {
  uri: string;
  minorVersion?: number;
  microVersion?: number;
  modGui?: unknown;
}

/**
 * Pictures of PiPedal plugins for the Play tab: the player's own, listed by plugin URI in `plugin-images.json` in
 * `pluginImagesDir`, or else the thumbnail of the plugin's MOD GUI, which PiPedal serves.
 */
export class PluginImages {
  private list: { at: number; files: Record<string, string> } = { at: -1, files: {} };
  /** Plugins with a MOD GUI, seen in PiPedal's plugin list. */
  private modGui = new Set<string>();
  private thumbnails = new Map<string, { type: string; data: Buffer }>();

  constructor(private readonly config: AppConfig) {}

  static id(uri: string): string {
    return Buffer.from(uri).toString('base64url');
  }

  /** The picture's URL, or null when the plugin has none. */
  url(plugin: ImagePlugin): string | null {
    const id = PluginImages.id(plugin.uri);
    const own = this.ownFile(plugin.uri);
    if (own) return `/api/play/plugins/${id}/image?v=${Math.round(fs.statSync(own).mtimeMs)}`;
    if (!plugin.modGui) return null;
    this.modGui.add(plugin.uri);
    return `/api/play/plugins/${id}/image?v=mod-${(plugin.minorVersion ?? 0) * 1000 + (plugin.microVersion ?? 0)}`;
  }

  /** The player's own picture file, or the MOD GUI thumbnail from PiPedal. */
  async image(id: string): Promise<{ file: string } | { type: string; data: Buffer } | null> {
    const uri = Buffer.from(id, 'base64url').toString();
    const own = this.ownFile(uri);
    if (own) return { file: own };
    if (!this.modGui.has(uri)) return null;
    const cached = this.thumbnails.get(uri);
    if (cached) return cached;
    const url = new URL('/resources/_/thumbnail', this.config.pipedalUrl.replace(/^ws/, 'http'));
    url.searchParams.set('ns', uri);
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    const type = response?.headers.get('content-type') ?? '';
    if (!response?.ok || !type.startsWith('image/')) return null;
    const thumbnail = { type, data: Buffer.from(await response.arrayBuffer()) };
    this.thumbnails.set(uri, thumbnail);
    return thumbnail;
  }

  private ownFile(uri: string): string | null {
    const name = this.files()[uri];
    if (typeof name !== 'string' || !IMAGE_FILE.test(name) || path.basename(name) !== name) return null;
    const file = path.join(this.config.pluginImagesDir, name);
    return fs.existsSync(file) ? file : null;
  }

  /** `plugin-images.json`, read again when it changes. */
  private files(): Record<string, string> {
    const file = path.join(this.config.pluginImagesDir, LIST_FILE);
    let at: number;
    try {
      at = fs.statSync(file).mtimeMs;
    } catch {
      return {};
    }
    if (at !== this.list.at) {
      try {
        const files = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
        this.list = { at, files: files && typeof files === 'object' && !Array.isArray(files) ? (files as Record<string, string>) : {} };
      } catch (e) {
        console.warn(`Invalid ${file}: ${(e as Error).message}`);
        this.list = { at, files: {} };
      }
    }
    return this.list.files;
  }
}
