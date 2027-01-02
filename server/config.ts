import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export interface AppConfig {
  /** TONE3000 publishable key (t3k_pub_...). Generate one at https://www.tone3000.com/settings */
  publishableKey: string;
  host: string;
  port: number;
  /** Fixed OAuth redirect URI. When empty it is derived from the host the browser used to reach this server. */
  redirectUri: string;
  /** PiPedal's audio upload root. NAM models and IRs are installed in subfolders of this directory. */
  uploadsDir: string;
  namSubdir: string;
  irSubdir: string;
  thumbnailSubdir: string;
  /** Where tokens and the download library index are stored. */
  dataDir: string;
  t3kBaseUrl: string;
  /** Maximum TONE3000 requests per minute. The API allows 100/minute by default. */
  requestsPerMinute: number;
  /** PEM certificate and key. When both are set the server uses HTTPS. */
  tlsCert: string;
  tlsKey: string;
  /** PiPedal's websocket, used to load preview captures into its Neural Amp Modeler. */
  pipedalUrl: string;
  /** Port of the proxy that serves PiPedal's web UI through an HTTPS tunnel; 0 disables it. */
  pipedalProxyPort: number;
  pipedalProxyHost: string;
  /** UDP port on 127.0.0.1 where the T3K Stream tap plugin sends the Play rig's audio for Listen here. */
  listenPort: number;
  /**
   * Curated amp library: category folders ("01 - Clean", ...) of amp folders with NAM captures and a thumbnail.
   * Empty to use the library of an installed ToneGrid.
   */
  curatedDir: string;
  /** ToneGrid installation to read the curated library from, when it isn't in a standard place. */
  toneGridDir: string;
  /** Pictures of PiPedal plugins for the Play tab, listed by plugin URI in its `plugin-images.json`. */
  pluginImagesDir: string;
  /** yt-dlp and ffmpeg, which fetch and cut YouTube backing tracks. */
  ytDlpPath: string;
  ffmpegPath: string;
}

const PIPEDAL_UPLOADS = '/var/pipedal/audio_uploads';

function defaultUploadsDir(): string {
  if (process.platform === 'linux' && fs.existsSync(PIPEDAL_UPLOADS)) {
    return PIPEDAL_UPLOADS;
  }
  return path.resolve('data', 'audio_uploads');
}

/** PiPedal's web port is set by `pipedalconfig` (81 on Ubuntu installs that already run Apache on 80). */
function defaultPipedalUrl(): string {
  let port = 80;
  try {
    const match = fs.readFileSync('/var/pipedal/config/service.conf', 'utf8').match(/^\s*server_port\s*=\s*"?(\d+)/m);
    if (match) port = Number(match[1]);
  } catch {
    // Not installed here, or not readable: use PiPedal's default port.
  }
  return `ws://127.0.0.1:${port}/pipedal`;
}

function readConfigFile(): Partial<AppConfig> {
  const file = env('T3K_CONFIG') ?? path.resolve('config.json');
  if (!fs.existsSync(file)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<AppConfig>;
  } catch (e) {
    throw new Error(`Invalid config file ${file}: ${(e as Error).message}`);
  }
}

function resolveOptional(dir: string | undefined): string {
  return dir ? path.resolve(dir) : '';
}

function env(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

export function loadConfig(): AppConfig {
  const file = readConfigFile();
  const dataDir = path.resolve(env('T3K_DATA_DIR') ?? file.dataDir ?? 'data');
  const config: AppConfig = {
    publishableKey: env('T3K_PUBLISHABLE_KEY') ?? file.publishableKey ?? '',
    host: env('HOST') ?? file.host ?? '0.0.0.0',
    port: Number(env('PORT') ?? file.port ?? 8095),
    redirectUri: env('T3K_REDIRECT_URI') ?? file.redirectUri ?? '',
    uploadsDir: env('PIPEDAL_UPLOADS_DIR') ?? file.uploadsDir ?? defaultUploadsDir(),
    namSubdir: file.namSubdir ?? 'NeuralAmpModels',
    irSubdir: file.irSubdir ?? 'CabIR',
    thumbnailSubdir: file.thumbnailSubdir ?? 'tone3000_thumbnails',
    dataDir,
    t3kBaseUrl: (file.t3kBaseUrl ?? 'https://www.tone3000.com').replace(/\/+$/, ''),
    requestsPerMinute: Number(file.requestsPerMinute ?? 90),
    tlsCert: env('T3K_TLS_CERT') ?? file.tlsCert ?? '',
    tlsKey: env('T3K_TLS_KEY') ?? file.tlsKey ?? '',
    pipedalUrl: env('PIPEDAL_WS_URL') ?? file.pipedalUrl ?? defaultPipedalUrl(),
    pipedalProxyPort: Number(env('PIPEDAL_PROXY_PORT') ?? file.pipedalProxyPort ?? 8096),
    pipedalProxyHost: env('PIPEDAL_PROXY_HOST') ?? file.pipedalProxyHost ?? '127.0.0.1',
    listenPort: Number(env('T3K_LISTEN_PORT') ?? file.listenPort ?? 47800),
    curatedDir: resolveOptional(env('T3K_CURATED_DIR') ?? file.curatedDir),
    toneGridDir: resolveOptional(env('T3K_TONEGRID_DIR') ?? file.toneGridDir),
    pluginImagesDir: path.resolve(env('T3K_PLUGIN_IMAGES_DIR') ?? file.pluginImagesDir ?? path.join(dataDir, 'plugin-images')),
    ytDlpPath: env('T3K_YTDLP') ?? file.ytDlpPath ?? 'yt-dlp',
    ffmpegPath: env('T3K_FFMPEG') ?? file.ffmpegPath ?? 'ffmpeg',
  };
  fs.mkdirSync(config.dataDir, { recursive: true });
  return config;
}
