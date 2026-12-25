import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { safeFilenameEncode } from './safeFilename.js';

export type BackingTrackStatus = 'queued' | 'downloading' | 'converting' | 'ready' | 'error';

/** A favourite backing track: a YouTube video, or a part of one, cut into an audio file for TooB File Player. */
export interface BackingTrack {
  id: string;
  videoId: string;
  title: string;
  channel: string | null;
  /** The part of the video that plays, in seconds; end null plays to the end of the video. */
  start: number;
  end: number | null;
  /** Length of the whole video, once known. */
  videoDuration: number | null;
  addedAt: number;
  status: BackingTrackStatus;
  /** 0 to 1 while downloading. */
  progress: number | null;
  error: string | null;
  /** The cut track on the server, once ready. */
  file: string | null;
  /** The Guitar theory song the track was added for, as an id from the app's song list. */
  song?: string;
}

/** A YouTube search result, for picking a backing track without leaving the app. */
export interface BackingSearchResult {
  videoId: string;
  title: string;
  channel: string | null;
  duration: number | null;
}

export interface BackingTools {
  /** yt-dlp's version, or null when it isn't installed. */
  ytDlp: string | null;
  ffmpeg: boolean;
}

export class BackingError extends Error {
  readonly status = 400;
}

const VIDEO_ID = /^[\w-]{11}$/;
const MAX_TRACKS = 500;
const INFO_PREFIX = 'T3K-INFO\t';
const SEARCH_RESULTS = 6;
const SEARCH_TIMEOUT_MS = 45_000;
const TOOLS_TTL_MS = 60_000;
/** yt-dlp needs a JavaScript runtime for YouTube from this version on; it can use the Node.js this app runs on. */
const JS_RUNTIMES_SINCE = '2025.11.12';
const FILE_MODE = 0o664;
const DIR_MODE = 0o775;

/** The video id and `t=` start of a YouTube link (watch, youtu.be, shorts, embed, live or music), or of a bare id. */
export function parseYouTubeUrl(input: string): { videoId: string; start: number | null } | null {
  const text = input.trim();
  if (VIDEO_ID.test(text)) return { videoId: text, start: null };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(url.pathname)?.[1] ?? null;
  }
  if (!id || !VIDEO_ID.test(id)) return null;
  const t = url.searchParams.get('t') ?? url.searchParams.get('start');
  return { videoId: id, start: t ? parseTime(t) : null };
}

/** "95", "95s", "1:35", "1:02:03", "1m35s" or "1h2m3s" → seconds; null when unreadable. */
export function parseTime(text: string): number | null {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?s?$/.test(s)) return parseFloat(s);
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s)) {
    const parts = s.split(':').map(parseFloat);
    return parts.slice(1).every((p) => p < 60) ? parts.reduce((total, part) => total * 60 + part, 0) : null;
  }
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(s);
  if (m && (m[1] || m[2] || m[3])) return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return null;
}

function timeValue(value: unknown, name: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const seconds = typeof value === 'number' ? value : parseTime(String(value));
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) throw new BackingError(`${name} must be a time such as 1:35.`);
  return Math.round(seconds * 100) / 100;
}

function chmodQuiet(target: string, mode: number): void {
  try {
    fs.chmodSync(target, mode);
  } catch {
    // Not supported on every filesystem.
  }
}

/** Runs a command, passing each output line to `onLine`; rejects with its last error line when it fails. */
export function run(command: string, args: string[], onLine?: (line: string) => void, timeoutMs = 20 * 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const errors: string[] = [];
    const split = (stream: NodeJS.ReadableStream, isError: boolean) => {
      let buffer = '';
      stream.on('data', (chunk: Buffer) => {
        const parts = (buffer + chunk.toString()).split(/\r\n|\r|\n/);
        buffer = parts.pop() ?? '';
        for (const line of parts) {
          if (isError && line.trim()) errors.push(line.trim());
          onLine?.(line);
        }
      });
    };
    split(child.stdout, false);
    split(child.stderr, true);
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new Error(e.code === 'ENOENT' ? `${path.basename(command)} is not installed on the server.` : e.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else {
        const message = [...errors].reverse().find((l) => /error/i.test(l)) ?? errors.at(-1) ?? `exit code ${code}`;
        reject(new Error(`${path.basename(command)}: ${message.replace(/^ERROR:\s*/, '')}`));
      }
    });
  });
}

/**
 * The backing-track collection. Adding a YouTube link fetches its title and thumbnail right away; yt-dlp then
 * downloads the audio in the background, and ffmpeg cuts the chosen part into a FLAC file (with the thumbnail as
 * cover art) in TooB File Player's Tracks folder.
 */
export class BackingLibrary {
  private tracks: BackingTrack[] = [];
  private queue: string[] = [];
  private running = false;
  private toolsCache: { at: number; value: Promise<BackingTools> } | null = null;

  constructor(private readonly config: AppConfig) {
    try {
      this.tracks = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as BackingTrack[];
    } catch {
      this.tracks = [];
    }
    for (const track of this.tracks) {
      if (track.status !== 'ready' && track.status !== 'error') this.enqueue(track);
    }
  }

  private get dir(): string {
    return path.join(this.config.dataDir, 'backing');
  }

  private get stateFile(): string {
    return path.join(this.dir, 'tracks.json');
  }

  private get sourceDir(): string {
    return path.join(this.dir, 'source');
  }

  private get thumbnailDir(): string {
    return path.join(this.dir, 'thumbnails');
  }

  /** In TooB File Player's file browser, so the tracks can be used in your own presets too. */
  get tracksDir(): string {
    return path.join(this.config.uploadsDir, 'shared', 'audio', 'Tracks', 'Backing tracks');
  }

  list(): BackingTrack[] {
    return this.tracks;
  }

  get(id: string): BackingTrack | undefined {
    return this.tracks.find((t) => t.id === id);
  }

  readyFile(id: string): string {
    const track = this.get(id);
    if (!track) throw new BackingError('Backing track not found.');
    if (track.status !== 'ready' || !track.file || !fs.existsSync(track.file)) {
      throw new BackingError(`"${track.title}" isn't ready yet.`);
    }
    return track.file;
  }

  thumbnail(id: string): string | null {
    const track = this.get(id);
    const file = track ? this.thumbnailFile(track.videoId) : null;
    return file && fs.existsSync(file) ? file : null;
  }

  tools(): Promise<BackingTools> {
    if (!this.toolsCache || Date.now() - this.toolsCache.at > TOOLS_TTL_MS) {
      this.toolsCache = { at: Date.now(), value: this.detectTools() };
    }
    return this.toolsCache.value;
  }

  /** The first few YouTube results for a search, found with yt-dlp without downloading anything. */
  async search(query: string): Promise<BackingSearchResult[]> {
    const text = query.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) throw new BackingError('Type something to search for.');
    const tools = await this.tools();
    if (!tools.ytDlp) {
      throw new BackingError('yt-dlp is not installed on the server, so YouTube can\'t be searched. See "Backing tracks" in Install on PiPedal.');
    }
    const args = ['--flat-playlist', '--no-warnings', '--no-cache-dir', '--print', `${INFO_PREFIX}%(id)s\t%(title)s\t%(channel)s\t%(duration)s`];
    if (tools.ytDlp >= JS_RUNTIMES_SINCE) args.push('--js-runtimes', `node:${process.execPath}`);
    args.push('--', `ytsearch${SEARCH_RESULTS}:${text}`);
    const results: BackingSearchResult[] = [];
    await run(
      this.config.ytDlpPath,
      args,
      (line) => {
        if (!line.startsWith(INFO_PREFIX)) return;
        const [videoId, title, channel, duration] = line.slice(INFO_PREFIX.length).split('\t');
        if (!VIDEO_ID.test(videoId) || results.some((r) => r.videoId === videoId)) return;
        results.push({
          videoId,
          title: title && title !== 'NA' ? title.slice(0, 200) : videoId,
          channel: channel && channel !== 'NA' ? channel : null,
          duration: duration && Number.isFinite(Number(duration)) ? Number(duration) : null,
        });
      },
      SEARCH_TIMEOUT_MS,
    );
    return results;
  }

  async add(body: { url?: unknown; start?: unknown; end?: unknown; song?: unknown }): Promise<BackingTrack> {
    const link = parseYouTubeUrl(String(body.url ?? ''));
    if (!link) throw new BackingError('Paste a YouTube link, such as https://www.youtube.com/watch?v=… or https://youtu.be/…');
    if (this.tracks.length >= MAX_TRACKS) throw new BackingError(`The collection is full (${MAX_TRACKS} tracks).`);
    const start = timeValue(body.start, 'Start') ?? link.start ?? 0;
    const end = timeValue(body.end, 'End');
    if (end !== null && end <= start) throw new BackingError('End must come after Start.');
    if (this.tracks.some((t) => t.videoId === link.videoId && t.start === start && t.end === end)) {
      throw new BackingError('That part of the video is already in your collection.');
    }
    const [info] = await Promise.all([this.oEmbed(link.videoId), this.fetchThumbnail(link.videoId)]);
    const track: BackingTrack = {
      id: crypto.randomBytes(4).toString('hex'),
      videoId: link.videoId,
      title: info?.title ?? link.videoId,
      channel: info?.channel ?? null,
      start,
      end,
      videoDuration: null,
      addedAt: Date.now(),
      status: 'queued',
      progress: null,
      error: null,
      file: null,
    };
    const song = typeof body.song === 'string' ? body.song.trim().slice(0, 300) : '';
    if (song) track.song = song;
    this.tracks.unshift(track);
    this.save();
    this.enqueue(track);
    return track;
  }

  /** Renames a track or changes its part of the video; a new part is cut again from the downloaded audio. */
  update(id: string, body: { title?: unknown; start?: unknown; end?: unknown; song?: unknown }): BackingTrack {
    const track = this.get(id);
    if (!track) throw new BackingError('Backing track not found.');
    const title = body.title === undefined ? track.title : String(body.title).trim().slice(0, 200);
    if (!title) throw new BackingError('The title cannot be empty.');
    const start = body.start === undefined ? track.start : (timeValue(body.start, 'Start') ?? 0);
    const end = body.end === undefined ? track.end : timeValue(body.end, 'End');
    if (end !== null && end <= start) throw new BackingError('End must come after Start.');
    if (track.videoDuration !== null && start >= track.videoDuration) {
      throw new BackingError(`Start is past the end of the video (${Math.floor(track.videoDuration / 60)}:${String(Math.floor(track.videoDuration % 60)).padStart(2, '0')}).`);
    }
    const changed = title !== track.title || start !== track.start || end !== track.end;
    Object.assign(track, { title, start, end });
    if (typeof body.song === 'string') {
      const song = body.song.trim().slice(0, 300);
      if (song) track.song = song;
      else delete track.song;
    }
    if (changed && track.status !== 'queued' && !this.queue.includes(track.id)) {
      track.status = 'queued';
      track.error = null;
      this.enqueue(track);
    }
    this.save();
    return track;
  }

  retry(id: string): BackingTrack {
    const track = this.get(id);
    if (!track) throw new BackingError('Backing track not found.');
    if (track.status === 'error') {
      Object.assign(track, { status: 'queued', error: null, progress: null });
      this.save();
      this.enqueue(track);
    }
    return track;
  }

  remove(id: string): void {
    const track = this.get(id);
    if (!track) return;
    this.tracks = this.tracks.filter((t) => t !== track);
    this.queue = this.queue.filter((q) => q !== id);
    if (track.file) fs.rmSync(track.file, { force: true });
    if (!this.tracks.some((t) => t.videoId === track.videoId)) {
      const source = this.sourceFile(track.videoId);
      if (source) fs.rmSync(source, { force: true });
      fs.rmSync(this.thumbnailFile(track.videoId), { force: true });
    }
    this.save();
  }

  private save(): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const part = `${this.stateFile}.part`;
    fs.writeFileSync(part, JSON.stringify(this.tracks, null, 1));
    fs.renameSync(part, this.stateFile);
  }

  private patch(track: BackingTrack, changes: Partial<BackingTrack>, persist = true): void {
    Object.assign(track, changes);
    if (persist && this.tracks.includes(track)) this.save();
  }

  private enqueue(track: BackingTrack): void {
    if (!this.queue.includes(track.id)) this.queue.push(track.id);
    void this.work();
  }

  private async work(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let id = this.queue.shift(); id !== undefined; id = this.queue.shift()) {
        const track = this.get(id);
        if (!track) continue;
        try {
          await this.prepare(track);
        } catch (e) {
          this.patch(track, { status: 'error', progress: null, error: (e as Error).message });
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async prepare(track: BackingTrack): Promise<void> {
    let source = this.sourceFile(track.videoId);
    if (!source) {
      this.patch(track, { status: 'downloading', progress: 0, error: null });
      const info = await this.download(track.videoId, (progress) => this.patch(track, { progress }, false));
      this.patch(track, {
        title: track.title === track.videoId && info.title ? info.title : track.title,
        channel: track.channel ?? info.channel,
        videoDuration: info.duration ?? track.videoDuration,
      });
      source = this.sourceFile(track.videoId);
      if (!source) throw new Error('yt-dlp finished without an audio file.');
    }
    if (!this.tracks.includes(track)) return;
    this.patch(track, { status: 'converting', progress: null });
    const previous = track.file;
    const file = await this.convert(track, source);
    if (!this.tracks.includes(track)) {
      fs.rmSync(file, { force: true });
      return;
    }
    if (previous && previous !== file) fs.rmSync(previous, { force: true });
    this.patch(track, { status: 'ready', file, error: null });
  }

  private async download(
    videoId: string,
    onProgress: (progress: number) => void,
  ): Promise<{ title: string | null; channel: string | null; duration: number | null }> {
    const tools = await this.tools();
    if (!tools.ytDlp) {
      throw new Error('yt-dlp is not installed on the server. See "Backing tracks" in Install on PiPedal.');
    }
    fs.mkdirSync(this.sourceDir, { recursive: true });
    const info = { title: null as string | null, channel: null as string | null, duration: null as number | null };
    const args = [
      '--no-playlist',
      '--no-cache-dir',
      '--newline',
      '--progress',
      '--no-simulate',
      '-f',
      'bestaudio/best',
      '-o',
      path.join(this.sourceDir, `${videoId}.%(ext)s`),
      '--print',
      `${INFO_PREFIX}%(title)s\t%(channel)s\t%(duration)s`,
    ];
    if (tools.ytDlp >= JS_RUNTIMES_SINCE) args.push('--js-runtimes', `node:${process.execPath}`);
    args.push('--', `https://www.youtube.com/watch?v=${videoId}`);
    await run(this.config.ytDlpPath, args, (line) => {
      if (line.startsWith(INFO_PREFIX)) {
        const [title, channel, duration] = line.slice(INFO_PREFIX.length).split('\t');
        info.title = title && title !== 'NA' ? title : null;
        info.channel = channel && channel !== 'NA' ? channel : null;
        info.duration = Number.isFinite(Number(duration)) ? Number(duration) : null;
        return;
      }
      const percent = /^\[download\]\s+([\d.]+)%/.exec(line);
      if (percent) onProgress(Math.min(1, Number(percent[1]) / 100));
    });
    return info;
  }

  private async convert(track: BackingTrack, source: string): Promise<string> {
    if (!(await this.tools()).ffmpeg) throw new Error('ffmpeg is not installed on the server: sudo apt install ffmpeg');
    if (fs.mkdirSync(this.tracksDir, { recursive: true })) chmodQuiet(this.tracksDir, DIR_MODE);
    const file = path.join(this.tracksDir, `${safeFilenameEncode(track.title).slice(0, 100).trim()} - ${track.id}.flac`);
    const part = `${file}.part`;
    const thumbnail = this.thumbnailFile(track.videoId);
    const base = ['-hide_banner', '-loglevel', 'error', '-y'];
    const input = [
      ...(track.start > 0 ? ['-ss', String(track.start)] : []),
      ...(track.end !== null ? ['-to', String(track.end)] : []),
      '-i',
      source,
    ];
    const output = [
      '-metadata',
      `title=${track.title}`,
      '-metadata',
      `artist=${track.channel ?? ''}`,
      '-metadata',
      'album=Backing tracks',
      '-metadata',
      `comment=https://www.youtube.com/watch?v=${track.videoId}`,
      '-c:a',
      'flac',
      '-f',
      'flac',
      part,
    ];
    try {
      if (!fs.existsSync(thumbnail)) throw new Error('No thumbnail.');
      const cover = ['-i', thumbnail, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic'];
      await run(this.config.ffmpegPath, [...base, ...input, ...cover, ...output]);
    } catch {
      // Without cover art, which TooB File Player shows but doesn't need.
      await run(this.config.ffmpegPath, [...base, ...input, '-map', '0:a:0', ...output]);
    }
    fs.renameSync(part, file);
    chmodQuiet(file, FILE_MODE);
    return file;
  }

  private sourceFile(videoId: string): string | null {
    try {
      const name = fs
        .readdirSync(this.sourceDir)
        .find((f) => f.startsWith(`${videoId}.`) && !/\.(part|ytdl|temp)$/.test(f) && !f.includes('.part-'));
      return name ? path.join(this.sourceDir, name) : null;
    } catch {
      return null;
    }
  }

  private thumbnailFile(videoId: string): string {
    return path.join(this.thumbnailDir, `${videoId}.jpg`);
  }

  /** YouTube's 16:9 thumbnail, cached on disk for the collection and the track's cover art. */
  private async fetchThumbnail(videoId: string): Promise<void> {
    const file = this.thumbnailFile(videoId);
    if (fs.existsSync(file)) return;
    try {
      const response = await fetch(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return;
      fs.mkdirSync(this.thumbnailDir, { recursive: true });
      fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    } catch {
      // The collection shows a placeholder instead.
    }
  }

  /** Title and channel from YouTube's oEmbed endpoint, which needs no API key. */
  private async oEmbed(videoId: string): Promise<{ title: string; channel: string | null } | null> {
    try {
      const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return null;
      const body = (await response.json()) as { title?: string; author_name?: string };
      return body.title ? { title: body.title.slice(0, 200), channel: body.author_name ?? null } : null;
    } catch {
      return null;
    }
  }

  private async detectTools(): Promise<BackingTools> {
    let ytDlp: string | null = null;
    try {
      await run(this.config.ytDlpPath, ['--version'], (line) => (ytDlp ??= line.trim() || null), 10_000);
    } catch {
      ytDlp = null;
    }
    let ffmpeg = true;
    try {
      await run(this.config.ffmpegPath, ['-hide_banner', '-version'], undefined, 10_000);
    } catch {
      ffmpeg = false;
    }
    return { ytDlp, ffmpeg };
  }
}
