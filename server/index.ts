import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PreviewCache, listInstalledIrs } from './audition.js';
import { AudioSearch } from './audioSearch.js';
import { AuthManager } from './auth.js';
import { loadConfig } from './config.js';
import { Downloader } from './downloader.js';
import { PiPedalPreview } from './pipedal.js';
import { startPipedalProxy } from './pipedalProxy.js';
import { NotSignedInError, T3kClient, T3kError } from './t3kClient.js';

// Many home networks have no working IPv6 route, and Node then times out connecting to hosts that also
// publish IPv6 addresses, such as the Cloudflare R2 storage search-by-sound uploads go to.
dns.setDefaultResultOrder('ipv4first');

const config = loadConfig();
const client = new T3kClient(config);
const auth = new AuthManager(client);
const downloader = new Downloader(config, client);
const previewCache = new PreviewCache(client);
const pipedal = new PiPedalPreview(config, previewCache);
const audioSearch = new AudioSearch(config, client);

const app = express();
app.disable('x-powered-by');
// cloudflared and other local reverse proxies terminate HTTPS; trust their X-Forwarded-Proto for the OAuth redirect URI.
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '64kb' }));

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
const route =
  (handler: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res))
      .then((result) => {
        if (result !== undefined && !res.headersSent) {
          res.json(result);
        }
      })
      .catch(next);
  };

function requireKey(_req: Request, res: Response, next: NextFunction): void {
  if (!config.publishableKey) {
    res.status(503).json({ error: 'No TONE3000 publishable key configured. Set T3K_PUBLISHABLE_KEY or config.json.' });
    return;
  }
  next();
}

function redirectUriFor(req: Request): string {
  if (config.redirectUri) {
    return config.redirectUri;
  }
  return `${req.protocol}://${req.get('host')}/callback`;
}

app.get(
  '/api/status',
  route(() => ({
    configured: Boolean(config.publishableKey),
    signedIn: client.signedIn,
    user: client.user ?? null,
    uploadsDir: config.uploadsDir,
    uploadsWritable: downloader.uploadsWritable,
    namDir: path.join(config.uploadsDir, config.namSubdir),
    irDir: path.join(config.uploadsDir, config.irSubdir),
  })),
);

// ---- Authentication -------------------------------------------------------

app.post('/api/auth/device', requireKey, route(async () => auth.startDeviceFlow()));
app.get('/api/auth/device', route(() => auth.deviceState));
app.delete(
  '/api/auth/device',
  route((_req, res) => {
    auth.cancelDeviceFlow();
    res.status(204).end();
  }),
);

app.post(
  '/api/auth/authorize-url',
  requireKey,
  route((req) => {
    const body = (req.body ?? {}) as { selectTone?: boolean; format?: string; architecture?: string };
    return {
      url: auth.createAuthorizeUrl(redirectUriFor(req), {
        selectTone: Boolean(body.selectTone),
        format: body.format === 'ir' ? 'ir' : body.format === 'nam' ? 'nam' : undefined,
        architecture: ['1', '2', 'custom'].includes(body.architecture ?? '') ? body.architecture : undefined,
      }),
      redirectUri: redirectUriFor(req),
    };
  }),
);

app.post(
  '/api/auth/logout',
  route((_req, res) => {
    client.signOut();
    res.status(204).end();
  }),
);

function callbackPage(payload: { ok: boolean; toneId?: number; canceled?: boolean; error?: string }): string {
  const json = JSON.stringify({ type: 't3k_callback', ...payload }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>TONE3000</title>
<style>body{font-family:system-ui,sans-serif;background:#121212;color:#eee;display:grid;place-items:center;height:100vh;margin:0}</style>
</head><body><p id="msg">${payload.ok ? 'Signed in. You can close this window.' : 'Sign-in failed.'}</p>
<script>
  const payload = ${json};
  try { new BroadcastChannel('t3k_callback').postMessage(payload); } catch (e) {}
  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(payload, window.location.origin);
    window.close();
  } else {
    const hash = payload.toneId ? '#/tone/' + payload.toneId : '';
    window.location.replace('/' + hash);
  }
  if (!payload.ok) document.getElementById('msg').textContent = payload.error;
</script></body></html>`;
}

app.get(
  '/callback',
  route(async (req, res) => {
    try {
      const result = await auth.handleCallback(req.query as Record<string, unknown>);
      res.type('html').send(callbackPage({ ok: true, ...result }));
    } catch (e) {
      res.status(400).type('html').send(callbackPage({ ok: false, error: (e as Error).message }));
    }
  }),
);

// ---- TONE3000 API proxy ---------------------------------------------------
// Tokens never leave this server; the browser calls these endpoints instead.

const ALLOWED_GET = [
  /^user$/,
  /^users$/,
  /^tones\/(trending|latest|favorited|created|downloaded|search)$/,
  /^tones\/\d+$/,
  /^models$/,
  /^models\/\d+$/,
  /^makes$/,
  /^tags$/,
];
const FAVORITE = /^tones\/\d+\/favorite$/;

app.use(
  '/api/t3k',
  route(async (req, res) => {
    const apiPath = req.path.replace(/^\/+/, '');
    const allowed =
      (req.method === 'GET' && ALLOWED_GET.some((re) => re.test(apiPath))) ||
      ((req.method === 'PUT' || req.method === 'DELETE') && FAVORITE.test(apiPath));
    if (!allowed) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    const response = await client.request(apiPath + query, {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
    });
    res.status(response.status);
    const contentType = response.headers.get('Content-Type');
    if (contentType) res.type(contentType);
    res.send(Buffer.from(await response.arrayBuffer()));
  }),
);

// ---- Downloads ------------------------------------------------------------

app.get('/api/jobs', route(() => downloader.listJobs()));
app.post(
  '/api/jobs',
  route((req, res) => {
    if (!client.signedIn) throw new NotSignedInError();
    const body = (req.body ?? {}) as { toneId?: unknown; modelIds?: unknown; architecture?: unknown };
    const toneId = Number(body.toneId);
    if (!Number.isInteger(toneId) || toneId <= 0) {
      res.status(400).json({ error: 'toneId is required.' });
      return;
    }
    const modelIds = Array.isArray(body.modelIds) ? body.modelIds.map(Number).filter(Number.isInteger) : undefined;
    const architecture = ['1', '2', 'custom'].includes(String(body.architecture)) ? String(body.architecture) : undefined;
    res.status(202).json(downloader.enqueue({ toneId, modelIds, architecture }));
  }),
);
app.delete(
  '/api/jobs/:id',
  route((req, res) => {
    res.status(downloader.cancel(String(req.params.id)) ? 204 : 404).end();
  }),
);
app.delete(
  '/api/jobs',
  route((_req, res) => {
    downloader.clearFinished();
    res.status(204).end();
  }),
);
app.get('/api/library', route(() => downloader.library()));

// ---- Audition (in-browser NAM player) -------------------------------------

app.get(
  '/api/models/:id/file',
  route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid model id.' });
      return;
    }
    const file = await previewCache.get(id);
    res.set('Cache-Control', 'private, max-age=3600');
    res.type(file.contentType).send(file.data);
  }),
);

app.get('/api/irs', route(() => listInstalledIrs(path.join(config.uploadsDir, config.irSubdir))));

app.get(
  '/api/irs/file',
  route((req, res) => {
    const root = path.resolve(config.uploadsDir, config.irSubdir);
    const target = path.resolve(root, String(req.query.path ?? ''));
    if (!target.startsWith(root + path.sep) || path.extname(target).toLowerCase() !== '.wav' || !fs.existsSync(target)) {
      res.status(404).json({ error: 'IR not found.' });
      return;
    }
    res.sendFile(target);
  }),
);

// ---- Search by sound (TONE3000 Tone2Vec) -----------------------------------

app.get('/api/audio-search/examples', route(() => audioSearch.listExamples()));
app.get(
  '/api/audio-search/examples/:key/audio',
  route(async (req, res) => {
    const file = await audioSearch.exampleAudio(String(req.params.key));
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  }),
);
app.post(
  '/api/audio-search/embed',
  express.raw({ type: ['audio/wav', 'audio/x-wav', 'audio/wave'], limit: '12mb' }),
  route((req) => {
    if (!client.signedIn) throw new NotSignedInError();
    return audioSearch.embed(req.body);
  }),
);
app.post(
  '/api/audio-search/similar',
  route((req) => {
    if (!client.signedIn) throw new NotSignedInError();
    return audioSearch.similar(req.body);
  }),
);

// ---- Rig preview (capture loaded into PiPedal's Neural Amp Modeler) ---------

app.get('/api/pipedal', route(() => pipedal.status()));
app.post(
  '/api/pipedal/preview',
  route(async (req, res) => {
    if (!client.signedIn) throw new NotSignedInError();
    const body = (req.body ?? {}) as { modelId?: unknown; toneId?: unknown; toneTitle?: unknown; gear?: unknown; sample?: unknown };
    const modelId = Number(body.modelId);
    const toneId = Number(body.toneId);
    if (!Number.isInteger(modelId) || modelId <= 0 || !Number.isInteger(toneId) || toneId <= 0) {
      res.status(400).json({ error: 'modelId and toneId are required.' });
      return;
    }
    const sample = typeof body.sample === 'string' && body.sample ? body.sample : undefined;
    return pipedal.play({ modelId, toneId, toneTitle: String(body.toneTitle ?? ''), gear: String(body.gear ?? ''), sample });
  }),
);
app.delete('/api/pipedal/preview', route(() => pipedal.stop()));
app.post(
  '/api/pipedal/sample',
  route(async (req, res) => {
    const sample = (req.body as { sample?: unknown } | undefined)?.sample;
    if (typeof sample !== 'string' || !sample) {
      res.status(400).json({ error: 'sample is required.' });
      return;
    }
    return pipedal.playSample(sample);
  }),
);
app.delete('/api/pipedal/sample', route(() => pipedal.stopSample()));
app.post(
  '/api/pipedal/control',
  route(async (req) => {
    const body = (req.body ?? {}) as { symbol?: unknown; value?: unknown; commit?: unknown };
    const status = await pipedal.setNamControl(String(body.symbol ?? ''), Number(body.value), body.commit === true);
    return status ?? { ok: true };
  }),
);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---- Web UI ---------------------------------------------------------------

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
if (fs.existsSync(path.join(webDir, 'index.html'))) {
  const alwaysRevalidate = new Set(['index.html', 'sw.js', 'manifest.webmanifest']);
  app.use(
    express.static(webDir, {
      index: 'index.html',
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        const file = path.relative(webDir, filePath).split(path.sep).join('/');
        if (alwaysRevalidate.has(file)) res.setHeader('Cache-Control', 'no-cache');
        else if (file.startsWith('assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(webDir, 'index.html'));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof T3kError) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({ error: err.message, signedIn: client.signedIn });
    return;
  }
  const status = (err as { status?: number }).status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: (err as Error).message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: (err as Error).message ?? 'Internal error' });
});

// Browsers only allow AudioWorklet and guitar input (getUserMedia) in a secure context,
// so the in-browser player needs HTTPS unless the page is opened on localhost.
const tlsConfigured = Boolean(config.tlsCert && config.tlsKey);
const useTls = tlsConfigured && fs.existsSync(config.tlsCert) && fs.existsSync(config.tlsKey);
if (tlsConfigured && !useTls) {
  console.warn(`WARNING: TLS certificate ${config.tlsCert} or key ${config.tlsKey} not found; serving plain HTTP.`);
}
const server = useTls
  ? https.createServer({ cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey) }, app)
  : http.createServer(app);

server.listen(config.port, config.host, () => {
  console.log(`TONE3000 downloader listening on ${useTls ? 'https' : 'http'}://${config.host}:${config.port}`);
  console.log(`Installing NAM models to ${path.join(config.uploadsDir, config.namSubdir)}`);
  console.log(`Installing IRs to ${path.join(config.uploadsDir, config.irSubdir)}`);
  if (!config.publishableKey) {
    console.warn('WARNING: no TONE3000 publishable key configured (T3K_PUBLISHABLE_KEY).');
  }
});

startPipedalProxy(config);
