import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { AppConfig } from './config.js';
import { toneReadme } from './readme.js';
import { safeFilenameEncode } from './safeFilename.js';
import { T3kClient, T3kError } from './t3kClient.js';
import type { Model, PaginatedResponse, Tone } from './t3kTypes.js';

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export interface DownloadRequest {
  toneId: number;
  /** Subset of model ids to download. All models are downloaded when omitted. */
  modelIds?: number[];
  /** NAM architecture: '1' (A1), '2' (A2) or 'custom'. Ignored for IRs. */
  architecture?: string;
}

export interface Job {
  id: string;
  toneId: number;
  title: string;
  status: JobStatus;
  total: number;
  completed: number;
  current: string;
  error?: string;
  folder?: string;
  createdAt: number;
  finishedAt?: number;
}

export interface LibraryEntry {
  toneId: number;
  title: string;
  format: string;
  gear: string;
  username: string;
  image: string | null;
  folder: string;
  architecture: string | null;
  files: { modelId: number; name: string; file: string }[];
  downloadedAt: number;
}

const FILE_MODE = 0o664;
const DIR_MODE = 0o775;
const MAX_FINISHED_JOBS = 20;
const MODEL_EXTENSIONS = new Set(['.nam', '.wav', '.json', '.aidax']);
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpeg',
  'image/jpg': '.jpeg',
  'image/png': '.png',
  'image/webp': '.webp',
};

class CancelledError extends Error {}

function toneFormat(tone: Tone): string {
  return tone.format ?? tone.platform ?? '';
}

function chmodQuiet(target: string, mode: number): void {
  try {
    fs.chmodSync(target, mode);
  } catch {
    /* not supported on every filesystem */
  }
}

function mkdirShared(dir: string): void {
  const created = fs.mkdirSync(dir, { recursive: true });
  if (created) {
    chmodQuiet(dir, DIR_MODE);
  }
}

function writeFileShared(file: string, contents: string | Buffer): void {
  fs.writeFileSync(file, contents);
  chmodQuiet(file, FILE_MODE);
}

export class Downloader {
  private jobs: Job[] = [];
  private queue: { job: Job; request: DownloadRequest }[] = [];
  private running = false;
  private abort: AbortController | null = null;
  private readonly libraryFile: string;

  constructor(
    private readonly config: AppConfig,
    private readonly client: T3kClient,
  ) {
    this.libraryFile = path.join(config.dataDir, 'library.json');
  }

  get uploadsWritable(): boolean {
    try {
      mkdirShared(this.config.uploadsDir);
      fs.accessSync(this.config.uploadsDir, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  listJobs(): Job[] {
    return [...this.jobs].reverse();
  }

  enqueue(request: DownloadRequest): Job {
    const job: Job = {
      id: crypto.randomUUID(),
      toneId: request.toneId,
      title: `Tone ${request.toneId}`,
      status: 'queued',
      total: 0,
      completed: 0,
      current: 'Waiting...',
      createdAt: Date.now(),
    };
    this.jobs.push(job);
    this.queue.push({ job, request });
    void this.runQueue();
    return job;
  }

  cancel(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) {
      return false;
    }
    if (job.status === 'queued') {
      this.queue = this.queue.filter((q) => q.job.id !== jobId);
      this.finish(job, 'cancelled');
    } else if (job.status === 'running') {
      job.status = 'cancelled';
      this.abort?.abort();
    }
    return true;
  }

  clearFinished(): void {
    this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
  }

  private finish(job: Job, status: JobStatus, error?: string): void {
    job.status = status;
    job.error = error;
    job.finishedAt = Date.now();
    job.current = '';
    const finished = this.jobs.filter((j) => j.finishedAt !== undefined);
    if (finished.length > MAX_FINISHED_JOBS) {
      const drop = new Set(finished.slice(0, finished.length - MAX_FINISHED_JOBS).map((j) => j.id));
      this.jobs = this.jobs.filter((j) => !drop.has(j.id));
    }
  }

  private async runQueue(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      for (let next = this.queue.shift(); next; next = this.queue.shift()) {
        const { job, request } = next;
        this.abort = new AbortController();
        job.status = 'running';
        try {
          await this.download(job, request, this.abort.signal);
          this.finish(job, 'done');
        } catch (e) {
          if (e instanceof CancelledError || (job.status as JobStatus) === 'cancelled' || (e as Error).name === 'AbortError') {
            this.finish(job, 'cancelled');
          } else {
            const message = (e as Error).message;
            const partial = job.completed > 0 ? ` (${job.completed}/${job.total} models downloaded)` : '';
            this.finish(job, 'error', message + partial);
          }
        } finally {
          this.abort = null;
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async listAllModels(toneId: number, architecture: string | undefined, signal: AbortSignal): Promise<Model[]> {
    const models: Model[] = [];
    for (let page = 1; ; page++) {
      if (signal.aborted) throw new CancelledError();
      const params = new URLSearchParams({ tone_id: String(toneId), page: String(page), page_size: '300' });
      if (architecture) params.set('architecture', architecture);
      const result = await this.client.getJson<PaginatedResponse<Model>>(`models?${params}`);
      models.push(...result.data);
      if (page >= result.total_pages || result.data.length === 0) {
        return models;
      }
    }
  }

  private async download(job: Job, request: DownloadRequest, signal: AbortSignal): Promise<void> {
    job.current = 'Fetching tone information...';
    const architecture = request.architecture ?? '2';
    const tone = await this.client.getJson<Tone>(`tones/${request.toneId}?architecture=${encodeURIComponent(architecture)}`);
    job.title = tone.title;

    const format = toneFormat(tone);
    let subdir: string;
    let defaultExtension: string;
    if (format === 'nam') {
      subdir = this.config.namSubdir;
      defaultExtension = '.nam';
    } else if (format === 'ir') {
      subdir = this.config.irSubdir;
      defaultExtension = '.wav';
    } else {
      throw new Error(`Unsupported tone format "${format}". PiPedal uses NAM models and IRs.`);
    }

    job.current = 'Listing models...';
    let models = await this.listAllModels(tone.id, format === 'nam' ? architecture : undefined, signal);
    if (request.modelIds && request.modelIds.length > 0) {
      const wanted = new Set(request.modelIds);
      models = models.filter((m) => wanted.has(m.id));
    }
    if (models.length === 0) {
      throw new Error('No downloadable models found for this tone and architecture.');
    }
    job.total = models.length;

    const folder = path.join(this.config.uploadsDir, subdir, safeFilenameEncode(tone.title));
    mkdirShared(folder);
    job.folder = folder;

    const usedNames = new Set<string>();
    const files: LibraryEntry['files'] = [];
    for (const model of models) {
      if (signal.aborted) throw new CancelledError();
      job.current = model.name;
      const urlExtension = path.extname(new URL(model.model_url).pathname).toLowerCase();
      const extension = MODEL_EXTENSIONS.has(urlExtension) ? urlExtension : defaultExtension;
      let base = safeFilenameEncode(model.name);
      for (let n = 2; usedNames.has(base.toLowerCase()); n++) {
        base = `${safeFilenameEncode(model.name)} (${n})`;
      }
      usedNames.add(base.toLowerCase());
      const fileName = base + extension;
      await this.downloadModel(model, path.join(folder, fileName), signal);
      files.push({ modelId: model.id, name: model.name, file: fileName });
      job.completed++;
    }

    job.current = 'Writing README...';
    await this.downloadThumbnail(tone, signal).catch((e) => console.warn(`Thumbnail for tone ${tone.id}:`, (e as Error).message));
    writeFileShared(path.join(folder, 'README.md'), toneReadme(tone));

    this.recordLibrary({
      toneId: tone.id,
      title: tone.title,
      format,
      gear: tone.gear,
      username: tone.user?.username ?? '',
      image: tone.images?.[0] ?? null,
      folder,
      architecture: format === 'nam' ? architecture : null,
      files,
      downloadedAt: Date.now(),
    });
  }

  private async downloadModel(model: Model, target: string, signal: AbortSignal): Promise<void> {
    if (!model.model_url) {
      throw new Error(`Model "${model.name}" has no download URL.`);
    }
    const response = await this.client.fetch(model.model_url, {}, signal);
    if (!response.ok || !response.body) {
      throw new T3kError(`Download of "${model.name}" failed: HTTP ${response.status}`, response.status);
    }
    const temp = `${target}.part`;
    try {
      await pipeline(Readable.fromWeb(response.body as unknown as WebReadableStream), fs.createWriteStream(temp), { signal });
      fs.renameSync(temp, target);
      chmodQuiet(target, FILE_MODE);
    } catch (e) {
      fs.rmSync(temp, { force: true });
      throw e;
    }
  }

  private async downloadThumbnail(tone: Tone, signal: AbortSignal): Promise<void> {
    const imageUrl = tone.images?.[0];
    if (!imageUrl) {
      return;
    }
    await this.client.limiter.acquire();
    const response = await fetch(imageUrl, { signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const mediaType = (response.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    const extension = IMAGE_EXTENSIONS[mediaType];
    if (!extension) {
      throw new Error(`unexpected media type "${mediaType}"`);
    }
    const dir = path.join(this.config.uploadsDir, this.config.thumbnailSubdir);
    mkdirShared(dir);
    for (const existing of fs.readdirSync(dir)) {
      if (path.parse(existing).name === String(tone.id)) {
        fs.rmSync(path.join(dir, existing), { force: true });
      }
    }
    writeFileShared(path.join(dir, `${tone.id}${extension}`), Buffer.from(await response.arrayBuffer()));
  }

  private readLibrary(): Record<string, LibraryEntry> {
    try {
      return JSON.parse(fs.readFileSync(this.libraryFile, 'utf8')) as Record<string, LibraryEntry>;
    } catch {
      return {};
    }
  }

  private recordLibrary(entry: LibraryEntry): void {
    const library = this.readLibrary();
    library[String(entry.toneId)] = entry;
    fs.writeFileSync(this.libraryFile, JSON.stringify(library, null, 2));
  }

  /** Tones downloaded by this app whose folder still exists (PiPedal's file browser can delete them). */
  library(): LibraryEntry[] {
    const library = this.readLibrary();
    let changed = false;
    for (const [key, entry] of Object.entries(library)) {
      if (!fs.existsSync(entry.folder)) {
        delete library[key];
        changed = true;
      }
    }
    if (changed) {
      fs.writeFileSync(this.libraryFile, JSON.stringify(library, null, 2));
    }
    return Object.values(library).sort((a, b) => b.downloadedAt - a.downloadedAt);
  }
}
