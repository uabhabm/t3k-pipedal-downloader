import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { T3kError, type T3kClient } from './t3kClient.js';

/** The riffs on TONE3000's "Search by Audio" blog post. Not part of the documented API, so it is cached on disk. */
const EXAMPLES_PATH = '/labs/audio-search.json';
const EXAMPLES_TTL_MS = 24 * 60 * 60 * 1000;
const EXAMPLE_AUDIO_HOST = 'assets.tone3000.com';
const EMBEDDING_DIMENSIONS = 128;
const SAMPLE_RATE = 48_000;
const MIN_SECONDS = 2;
const MAX_SECONDS = 60;
const GEARS = ['amp', 'amp-cab', 'pedal', 'outboard', 'cab', 'space', 'experimental'];

interface RawExample {
  key: string;
  artist: string;
  title: string;
  url: string;
  seconds: number;
  input: string;
  audio: string;
}

export interface AudioSearchExample {
  key: string;
  artist: string;
  title: string;
  /** The record the riff comes from. */
  recordUrl: string;
  seconds: number;
  /** The TONE3000 DI clip the blog demo plays the results through. */
  input: string;
}

interface Upload {
  upload_id: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
}

class BadRequest extends Error {
  readonly status = 400;
}

function parseExamples(value: unknown): RawExample[] {
  if (!Array.isArray(value)) throw new Error('unexpected format');
  return value.filter((e): e is RawExample => {
    if (!e || typeof e !== 'object') return false;
    const { key, title, audio } = e as Record<string, unknown>;
    if (typeof key !== 'string' || !/^[a-z0-9_]+$/.test(key) || typeof title !== 'string' || typeof audio !== 'string') return false;
    try {
      const url = new URL(audio);
      return url.protocol === 'https:' && url.hostname === EXAMPLE_AUDIO_HOST;
    } catch {
      return false;
    }
  });
}

/** Node's fetch reports every network failure as a bare "fetch failed"; name the host and the reason instead. */
function unreachable(url: string, e: unknown): T3kError {
  const cause = (e as { cause?: { code?: string; message?: string } }).cause;
  return new T3kError(`Couldn't reach ${new URL(url).hostname}: ${cause?.code ?? cause?.message ?? (e as Error).message}`, 502);
}

async function reach(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    throw unreachable(url, e);
  }
}

/** Checks that a recording is what POST /embeddings accepts and returns its length in seconds. */
function checkSearchWav(wav: unknown): number {
  if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new BadRequest('The recording must be a WAV file.');
  }
  let format: { channels: number; rate: number; bits: number } | null = null;
  let dataBytes = 0;
  for (let offset = 12; offset + 8 <= wav.length; ) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ' && offset + 24 <= wav.length) {
      format = { channels: wav.readUInt16LE(offset + 10), rate: wav.readUInt32LE(offset + 12), bits: wav.readUInt16LE(offset + 22) };
    } else if (id === 'data') {
      dataBytes = Math.min(size, wav.length - offset - 8);
    }
    offset += 8 + size + (size % 2);
  }
  if (!format || format.channels !== 1 || format.rate !== SAMPLE_RATE || format.bits !== 24) {
    throw new BadRequest('The recording must be a mono, 48 kHz, 24-bit WAV.');
  }
  const seconds = dataBytes / (SAMPLE_RATE * 3);
  if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
    throw new BadRequest(`The recording is ${seconds.toFixed(1)} s long; search by sound needs ${MIN_SECONDS} to ${MAX_SECONDS} s.`);
  }
  return seconds;
}

/** TONE3000's search by audio: upload a recording, embed it with Tone2Vec, and find the closest NAM A2 captures. */
export class AudioSearch {
  private examples: { at: number; list: RawExample[] } | null = null;
  private readonly cacheDir: string;

  constructor(
    private readonly config: AppConfig,
    private readonly client: T3kClient,
  ) {
    this.cacheDir = path.join(config.dataDir, 'audio-search');
  }

  async listExamples(): Promise<AudioSearchExample[]> {
    return (await this.rawExamples()).map((e) => ({
      key: e.key,
      artist: String(e.artist ?? ''),
      title: e.title,
      recordUrl: String(e.url ?? ''),
      seconds: Number(e.seconds) || 0,
      input: String(e.input ?? ''),
    }));
  }

  /** The riff's audio, downloaded once into the data directory. */
  async exampleAudio(key: string): Promise<string> {
    const example = (await this.rawExamples()).find((e) => e.key === key);
    if (!example) throw new T3kError(`Unknown example "${key}".`, 404);
    const ext = path.extname(new URL(example.audio).pathname).toLowerCase();
    const file = path.join(this.cacheDir, `${key}${['.mp3', '.wav', '.ogg', '.m4a'].includes(ext) ? ext : '.mp3'}`);
    if (fs.existsSync(file)) return file;
    const response = await reach(example.audio);
    if (!response.ok) throw new T3kError(`The riff's audio isn't available (HTTP ${response.status}).`, 502);
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(`${file}.part`, Buffer.from(await response.arrayBuffer()));
    fs.renameSync(`${file}.part`, file);
    return file;
  }

  /** Uploads a mono 48 kHz 24-bit WAV and returns its Tone2Vec vector. */
  async embed(wav: unknown): Promise<{ embedding: number[]; seconds: number }> {
    const seconds = checkSearchWav(wav);
    const data = wav as Buffer;
    const upload = await this.postJson<Upload>('uploads', { kind: 'audio', filename: 'search.wav', size_bytes: data.length });
    const put = await reach(upload.url, { method: upload.method ?? 'PUT', headers: upload.headers, body: new Uint8Array(data) });
    if (!put.ok) throw new T3kError(`Uploading the recording to TONE3000 failed (HTTP ${put.status}).`, 502);
    try {
      const { embedding } = await this.postJson<{ embedding: number[] }>('embeddings', { audio: { upload_id: upload.upload_id } });
      return { embedding, seconds };
    } catch (e) {
      if (e instanceof T3kError && e.status === 422) throw new T3kError('TONE3000 heard only silence in the recording.', 422);
      if (e instanceof T3kError && e.status === 503) throw new T3kError("TONE3000's audio search is busy. Try again in a moment.", 503);
      throw e;
    }
  }

  /** The captures closest to a vector, nearest first. */
  async similar(body: unknown): Promise<unknown> {
    const { embedding, gear, creators, limit, popularOnly } = (body ?? {}) as Record<string, unknown>;
    if (!Array.isArray(embedding) || embedding.length !== EMBEDDING_DIMENSIONS || !embedding.every((v) => Number.isFinite(v))) {
      throw new BadRequest(`embedding must be ${EMBEDDING_DIMENSIONS} numbers.`);
    }
    const gears = Array.isArray(gear) ? gear.filter((g): g is string => GEARS.includes(String(g))) : [];
    const usernames = Array.isArray(creators)
      ? creators.filter((c): c is string => typeof c === 'string' && c.length > 0 && c.length <= 100).slice(0, 10)
      : [];
    const result = await this.postJson<{ data: unknown[] }>('models/similar', {
      embedding,
      limit: Math.min(25, Math.max(1, Number(limit) || 25)),
      ...(gears.length > 0 ? { gear: gears } : {}),
      ...(usernames.length > 0 ? { creators: usernames } : {}),
      // The value TONE3000's Related Tones uses.
      ...(popularOnly ? { min_trending_score: 0.5 } : {}),
    });
    return result.data;
  }

  private async rawExamples(): Promise<RawExample[]> {
    if (this.examples && Date.now() - this.examples.at < EXAMPLES_TTL_MS) return this.examples.list;
    const file = path.join(this.cacheDir, 'examples.json');
    try {
      const response = await reach(`${this.config.t3kBaseUrl}${EXAMPLES_PATH}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const list = parseExamples(((await response.json()) as { examples?: unknown }).examples);
      fs.mkdirSync(this.cacheDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(list));
      this.examples = { at: Date.now(), list };
    } catch (e) {
      if (!fs.existsSync(file)) throw new T3kError(`TONE3000's example riffs aren't available: ${(e as Error).message}`, 502);
      this.examples = { at: Date.now(), list: parseExamples(JSON.parse(fs.readFileSync(file, 'utf8'))) };
    }
    return this.examples.list;
  }

  private async postJson<T>(apiPath: string, body: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.client.request(apiPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw e instanceof T3kError ? e : unreachable(this.config.t3kBaseUrl, e);
    }
    const result = (await response.json().catch(() => undefined)) as { error?: string; message?: string } | undefined;
    if (!response.ok) {
      throw new T3kError(result?.message ?? result?.error ?? `TONE3000 request failed: HTTP ${response.status}`, response.status, result);
    }
    return result as T;
  }
}
