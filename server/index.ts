import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { PreviewCache, listInstalledIrs } from './audition.js';
import { AudioSearch } from './audioSearch.js';
import { AuthManager } from './auth.js';
import { loadConfig } from './config.js';
import { BackingLibrary } from './backing.js';
import { calfIconFile } from './calfIcons.js';
import { CuratedLibrary } from './curated.js';
import { ToneBankLibrary } from './tonebank.js';
import { Downloader } from './downloader.js';
import {
  BACKING_MIDI_ACTIONS,
  PIPEDAL_INPUT_METER,
  PIPEDAL_OUTPUT_METER,
  PiPedalError,
  PiPedalPreview,
  type BackingTransport,
} from './pipedal.js';
import { PlayListener } from './listen.js';
import { MAX_GUITAR_IMAGE_BYTES, PlayRig } from './play.js';
import { ToneGridGear } from './tonegridGear.js';
import { ToneImages } from './toneImages.js';
import { startPipedalProxy } from './pipedalProxy.js';
import { listSystemDocsDirs } from './systemDocs.js';
import { PluginImages } from './pluginImages.js';
import { RECORD_MIDI_ACTIONS, Recorder, type GuitarIndex, type MixTarget } from './recorder.js';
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
const curated = new CuratedLibrary(config);
const tonebank = new ToneBankLibrary(config, curated);
const backing = new BackingLibrary(config);
const gear = new ToneGridGear(config);
const toneImages = new ToneImages(config, client);
const pluginImages = new PluginImages(config);
const play = new PlayRig(config, pipedal, gear, curated, tonebank, previewCache, toneImages, pluginImages);
const listener = new PlayListener(config, pipedal);
const recorder = new Recorder(config, backing, play);
recorder.startMidi();

const app = express();
app.disable('x-powered-by');
// cloudflared and other local reverse proxies terminate HTTPS; trust their X-Forwarded-Proto for the OAuth redirect URI.
app.set('trust proxy', 'loopback');
const json = express.json({ limit: '64kb' });
// A guitar's description can be a long text.
const guitarInfoJson = express.json({ limit: '512kb' });
app.use((req, res, next) => (/^\/api\/play\/guitars\/[^/]+\/info$/.test(req.path) ? guitarInfoJson : json)(req, res, next));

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
    curatedAvailable: curated.available,
    tonebankAvailable: tonebank.available,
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
    const body = (req.body ?? {}) as { target?: unknown; symbol?: unknown; value?: unknown; commit?: unknown };
    const target = body.target === 'backing' ? 'backing' : 'nam';
    const status = await pipedal.setControl(target, String(body.symbol ?? ''), Number(body.value), body.commit === true);
    return status ?? { ok: true };
  }),
);

app.post(
  '/api/pipedal/curated',
  route(async (req, res) => {
    const body = (req.body ?? {}) as { modelId?: unknown; sample?: unknown };
    const model = curated.model(String(body.modelId ?? ''));
    if (!model) {
      res.status(404).json({ error: 'Curated model not found.' });
      return;
    }
    const sample = typeof body.sample === 'string' && body.sample ? body.sample : undefined;
    return pipedal.playCurated({ id: String(body.modelId), ...model }, sample);
  }),
);

app.post(
  '/api/pipedal/backing',
  route((req) => pipedal.playBacking(backing.readyFile(String((req.body as { trackId?: unknown } | undefined)?.trackId ?? '')))),
);
app.post(
  '/api/pipedal/backing/transport',
  route(async (req, res) => {
    const body = (req.body ?? {}) as { action?: unknown; position?: unknown };
    const actions: BackingTransport[] = ['play', 'pause', 'stop', 'restart', 'seek'];
    const action = actions.find((a) => a === body.action);
    if (!action) {
      res.status(400).json({ error: `action must be one of ${actions.join(', ')}.` });
      return;
    }
    return pipedal.backingTransport(action, body.position === undefined ? undefined : Number(body.position));
  }),
);
const midiAction = (req: Request) => BACKING_MIDI_ACTIONS.find((a) => a === req.params.action);
app.post(
  '/api/pipedal/backing/midi/:action',
  route(async (req, res) => {
    const action = midiAction(req);
    if (!action) {
      res.status(404).json({ error: 'Unknown action.' });
      return;
    }
    return pipedal.learnBackingMidi(action);
  }),
);
app.delete(
  '/api/pipedal/backing/midi/:action',
  route(async (req, res) => {
    const action = midiAction(req);
    if (!action) {
      res.status(404).json({ error: 'Unknown action.' });
      return;
    }
    return pipedal.clearBackingMidi(action);
  }),
);

// ---- Recording (two guitars over a backing track, in PiPedal) -----------------

const guitarParam = (value: unknown): GuitarIndex => {
  const n = Number(value);
  if (n !== 1 && n !== 2) throw Object.assign(new Error('guitar must be 1 or 2.'), { status: 400 });
  return (n - 1) as GuitarIndex;
};
const recordMidiAction = (req: Request) => {
  const action = RECORD_MIDI_ACTIONS.find((a) => a === req.params.action);
  if (!action) throw Object.assign(new Error('Unknown action.'), { status: 404 });
  return action;
};

app.get('/api/record', route(() => recorder.status()));
app.post('/api/record/session', route((req) => recorder.start(String((req.body as { trackId?: unknown } | undefined)?.trackId ?? ''))));
app.post('/api/record/open', route(() => recorder.open()));
app.post('/api/record/close', route(() => recorder.close()));
app.post('/api/record/play', route(() => recorder.playPause()));
app.post('/api/record/record', route(() => recorder.record()));
app.post(
  '/api/record/guitar',
  route((req) => {
    const guitar = (req.body as { guitar?: unknown } | undefined)?.guitar;
    return recorder.selectGuitar(guitar === undefined ? undefined : guitarParam(guitar));
  }),
);
app.post('/api/record/cursor', route((req) => recorder.setCursor(Number((req.body as { position?: unknown } | undefined)?.position))));
app.post(
  '/api/record/board',
  route((req) => {
    const body = (req.body ?? {}) as { guitar?: unknown; boardId?: unknown };
    return recorder.setBoard(guitarParam(body.guitar), String(body.boardId ?? ''));
  }),
);
app.post(
  '/api/record/mix',
  route(async (req) => {
    const body = (req.body ?? {}) as { target?: unknown; level?: unknown; muted?: unknown; commit?: unknown };
    const targets: MixTarget[] = ['guitar1', 'guitar2', 'backing'];
    const target = targets.find((t) => t === body.target);
    if (!target) throw Object.assign(new Error(`target must be one of ${targets.join(', ')}.`), { status: 400 });
    const status = await recorder.setMix(
      target,
      { level: body.level === undefined ? undefined : Number(body.level), muted: typeof body.muted === 'boolean' ? body.muted : undefined },
      body.commit === true,
    );
    return status ?? { ok: true };
  }),
);
app.post(
  '/api/record/nam',
  route(async (req) => {
    const body = (req.body ?? {}) as { symbol?: unknown; value?: unknown; commit?: unknown };
    const status = await recorder.setNam(String(body.symbol ?? ''), Number(body.value), body.commit === true);
    return status ?? { ok: true };
  }),
);
app.post('/api/record/guitars/:guitar/undo', route((req) => recorder.undo(guitarParam(req.params.guitar))));
app.post('/api/record/guitars/:guitar/clear', route((req) => recorder.clear(guitarParam(req.params.guitar))));
app.get(
  '/api/record/guitars/:guitar/dry',
  route((req, res) => {
    const guitar = guitarParam(req.params.guitar);
    res.download(recorder.dryTrack(guitar), `Guitar ${guitar + 1} (dry).flac`, { dotfiles: 'allow' });
  }),
);
app.post(
  '/api/record/settings',
  route((req) => {
    const body = (req.body ?? {}) as { latencyMs?: unknown; returnToCursor?: unknown };
    return recorder.settings({
      latencyMs: body.latencyMs === null ? null : body.latencyMs === undefined ? undefined : Number(body.latencyMs),
      returnToCursor: typeof body.returnToCursor === 'boolean' ? body.returnToCursor : undefined,
    });
  }),
);
app.post('/api/record/midi/:action', route((req) => recorder.learnMidi(recordMidiAction(req))));
app.delete('/api/record/midi/:action', route((req) => recorder.clearMidi(recordMidiAction(req))));

// ---- Backing tracks (YouTube) -------------------------------------------------

app.get('/api/backing', route(async () => ({ tracks: backing.list(), tools: await backing.tools(), dir: backing.tracksDir })));
app.get('/api/backing/search', route((req) => backing.search(String(req.query.q ?? ''))));
app.post('/api/backing', route((req) => backing.add(req.body ?? {})));
app.patch('/api/backing/:id', route((req) => backing.update(String(req.params.id), req.body ?? {})));
app.delete(
  '/api/backing/:id',
  route((req) => {
    backing.remove(String(req.params.id));
    return { ok: true };
  }),
);
app.post('/api/backing/:id/retry', route((req) => backing.retry(String(req.params.id))));
app.get(
  '/api/backing/:id/thumbnail',
  route((req, res) => {
    const file = backing.thumbnail(String(req.params.id));
    if (!file) {
      res.status(404).json({ error: 'No thumbnail.' });
      return;
    }
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  }),
);
app.get(
  '/api/backing/:id/audio',
  route((req, res) => {
    res.sendFile(backing.readyFile(String(req.params.id)));
  }),
);

// ---- Curated amp library ----------------------------------------------------

app.get('/api/curated', route(() => curated.info()));
app.get(
  '/api/curated/amps/:id/thumbnail',
  route((req, res) => {
    const file = curated.thumbnail(String(req.params.id));
    if (!file) {
      res.status(404).json({ error: 'No thumbnail.' });
      return;
    }
    res.set('Cache-Control', 'public, max-age=86400');
    res.sendFile(file);
  }),
);
app.get(
  '/api/curated/models/:id/file',
  route((req, res) => {
    const model = curated.model(String(req.params.id));
    if (!model) {
      res.status(404).json({ error: 'Curated model not found.' });
      return;
    }
    res.set('Cache-Control', 'private, max-age=86400');
    res.type('application/json').sendFile(model.file);
  }),
);
app.post('/api/curated/install', route((req) => curated.install((req.body as { modelIds?: unknown } | undefined)?.modelIds)));

// ---- ToneBank (ToneGrid song presets) ---------------------------------------

app.get('/api/tonebank', route(() => tonebank.info()));
app.get('/api/tonebank/:id', route((req) => {
  const detail = tonebank.get(String(req.params.id));
  if (!detail) throw Object.assign(new Error('Preset not found.'), { status: 404 });
  return detail;
}));

// ---- Play (the Play preset's pedals, amp, effects and cabinet) ---------------

const stageId = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw Object.assign(new Error('Invalid block.'), { status: 400 });
  return id;
};
type Body = Record<string, unknown>;
const body = (req: Request) => (req.body ?? {}) as Body;

app.get('/api/play', route(async () => ({ ...(await play.status()), listen: listener.status() })));
app.post('/api/play/listen/stop', route(async () => (await listener.stop(), listener.status())));
app.get('/api/play/gear', route(() => gear.info()));
app.post('/api/play/open', route(async () => (await play.open(), play.status())));
app.post(
  '/api/play/stages',
  route(async (req) => {
    const { role, capture, uri } = body(req);
    if (role !== 'pre' && role !== 'post') throw Object.assign(new Error('role must be pre or post.'), { status: 400 });
    await play.addStage(role, typeof capture === 'string' ? { capture } : { uri: String(uri ?? '') });
    return play.status();
  }),
);
app.delete('/api/play/stages/:id', route(async (req) => (await play.removeStage(stageId(req)), play.status())));
app.post('/api/play/stages/:id/move', route(async (req) => (await play.moveStage(stageId(req), body(req).by === -1 ? -1 : 1), play.status())));
app.post('/api/play/stages/:id/enabled', route(async (req) => (await play.setEnabled(stageId(req), body(req).enabled === true), play.status())));
app.post(
  '/api/play/stages/:id/control',
  route(async (req) => {
    const { symbol, value, commit } = body(req);
    return (await play.setControl(stageId(req), String(symbol ?? ''), Number(value), commit === true)) ?? { ok: true };
  }),
);
app.post('/api/play/stages/:id/variant', route(async (req) => (await play.setVariant(stageId(req), String(body(req).value ?? '')), play.status())));
app.post('/api/play/stages/:id/capture', route(async (req) => (await play.setCapture(stageId(req), String(body(req).captureId ?? '')), play.status())));
app.post(
  '/api/play/stages/:id/file',
  route(async (req) => (await play.setFile(stageId(req), String(body(req).property ?? ''), String(body(req).value ?? '')), play.status())),
);
app.post(
  '/api/play/tonebank',
  route(async (req) => {
    const { presetId, sample } = body(req);
    await play.loadToneBank(String(presetId ?? ''), typeof sample === 'string' && sample ? sample : undefined);
    return play.status();
  }),
);
app.post('/api/play/save', route(async (req) => (await play.saveAs(String(body(req).name ?? '')), play.status())));
app.post('/api/play/amp', route(async (req) => (await play.setAmp(String(body(req).modelId ?? '')), play.status())));
app.post(
  '/api/play/tone-model',
  route(async (req) => {
    const { modelId, toneId, toneTitle, gear } = body(req);
    if (!Number.isInteger(modelId) || !Number.isInteger(toneId)) throw new PiPedalError('Choose a model.');
    await play.useToneModel({ modelId: modelId as number, toneId: toneId as number, toneTitle: String(toneTitle ?? ''), gear: String(gear ?? '') });
    return play.status();
  }),
);
app.post('/api/play/cab-ir', route(async (req) => (await play.setCabinet(String(body(req).irId ?? '')), play.status())));
app.get('/api/play/tones', route(() => play.myTones()));
app.post('/api/play/tones/:id/load', route(async (req) => (await play.loadMyTone(String(req.params.id)), play.status())));
app.delete('/api/play/tones/:id', route(async (req) => (play.removeMyTone(String(req.params.id)), play.myTones())));
app.get('/api/play/presets', route(() => play.pipedalPresets()));
app.post('/api/play/presets/:id/load', route((req) => pipedal.loadPreset(Number(req.params.id))));
const sendImage = (file: string | null, res: Response) => {
  if (!file) {
    res.status(404).json({ error: 'No picture.' });
    return;
  }
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(file);
};
app.get('/api/play/pedals/:id/image', route((req, res) => sendImage(gear.pedalImage(String(req.params.id)), res)));
app.get('/api/play/cabinets/:id/image', route((req, res) => sendImage(gear.cabinetImage(String(req.params.id)), res)));
app.get('/api/play/tone-images/:toneId', route((req, res) => sendImage(toneImages.file(Number(req.params.toneId)), res)));
app.get(
  '/api/play/plugins/:id/image',
  route(async (req, res) => {
    const image = await pluginImages.image(String(req.params.id));
    if (!image || 'file' in image) {
      sendImage(image?.file ?? null, res);
      return;
    }
    res.set('Cache-Control', 'public, max-age=86400').type(image.type).send(image.data);
  }),
);
app.get('/api/play/icons/calf/:category', route((req, res) => sendImage(calfIconFile(String(req.params.category)), res)));
app.get(
  '/api/play/icons/:name',
  route(async (req, res) => {
    const svg = await play.pluginIcon(String(req.params.name));
    if (!svg) {
      res.status(404).json({ error: 'No icon.' });
      return;
    }
    res.set('Cache-Control', 'public, max-age=86400').type('image/svg+xml').send(svg);
  }),
);
// A picture never changes under its id, so it can be cached.
app.get('/api/play/guitars/:id', route((req, res) => sendImage(play.guitarImage(String(req.params.id)), res)));
app.post(
  '/api/play/guitars',
  express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: MAX_GUITAR_IMAGE_BYTES }),
  route(async (req) => (play.addGuitar(req.body), play.status())),
);
app.post('/api/play/guitars/:id/select', route(async (req) => (play.selectGuitar(String(req.params.id)), play.status())));
app.put(
  '/api/play/guitars/:id/info',
  route(async (req) => {
    const { name, description, positions, labels } = body(req);
    play.setGuitarInfo(String(req.params.id), {
      name: typeof name === 'string' ? name : undefined,
      description: typeof description === 'string' ? description : undefined,
      positions: typeof positions === 'number' ? positions : undefined,
      labels:
        labels && typeof labels === 'object' && !Array.isArray(labels)
          ? Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, String(value ?? '')]))
          : undefined,
    });
    return play.status();
  }),
);
app.delete(
  '/api/play/guitars/:id/pickups/:pickup',
  route(async (req) => (play.removeGuitarRecording(String(req.params.id), String(req.params.pickup)), play.status())),
);
app.get('/api/play/guitar-tracks', route(() => play.guitarTracks()));
app.post(
  '/api/play/guitar-recording',
  route(async (req) => {
    const { guitarId, pickup } = body(req);
    await play.startGuitarRecording(String(guitarId ?? ''), String(pickup ?? ''));
    return play.status();
  }),
);
app.post('/api/play/guitar-recording/stop', route(async () => (await play.stopGuitarRecording(), play.status())));
app.delete('/api/play/guitars/:id', route(async (req) => (play.removeGuitar(String(req.params.id)), play.status())));
app.put(
  '/api/play/cabinet',
  route(async (req) => {
    const { title, subtitle } = body(req);
    play.setOwnCabinet(String(title ?? ''), String(subtitle ?? ''));
    return play.status();
  }),
);
app.delete('/api/play/cabinet', route(async () => (play.removeOwnCabinet(), play.status())));
app.get('/api/play/cabinet/image', route((_req, res) => sendImage(play.ownCabinetImage(), res)));
app.put(
  '/api/play/cabinet/image',
  express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: MAX_GUITAR_IMAGE_BYTES }),
  route(async (req) => (play.setOwnCabinetImage(req.body), play.status())),
);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---- System documentation (HTML / markdown / PDF under /etc on Pi) ---------

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const systemDocsDirs = listSystemDocsDirs(webDir);
if (systemDocsDirs.length > 0) {
  app.use('/docs/system', (req: Request, res: Response, next: NextFunction) => {
    const rel = req.path === '/' || req.path === '' ? 'index.html' : req.path.replace(/^\//, '');
    if (rel.includes('..') || rel.includes('\0')) {
      res.status(400).end();
      return;
    }
    for (const dir of systemDocsDirs) {
      const file = path.join(dir, rel);
      try {
        if (fs.existsSync(file) && fs.statSync(file).isFile()) {
          if (file.endsWith('.pdf')) res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.sendFile(file);
          return;
        }
      } catch {
        // try next dir
      }
    }
    next();
  });
}

// ---- Web UI ---------------------------------------------------------------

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
  app.get(/^\/(?!api\/|docs\/).*/, (_req, res) => {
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

/**
 * The rig's input (the output of block `input`, else PiPedal's input) and PiPedal's output, about 29 updates a second
 * each. A WebSocket rather than an HTTP stream: browsers allow only six HTTP/1.1 connections per site, and a stream
 * held open by each Play tab starves the app's other requests.
 */
function streamMeters(ws: WebSocket, requested: number): void {
  const input = Number.isInteger(requested) && requested !== PIPEDAL_OUTPUT_METER ? requested : PIPEDAL_INPUT_METER;
  let stop: (() => void) | null = null;
  let ended = false;
  const end = (error?: Error) => {
    if (ended) return;
    ended = true;
    stop?.();
    if (ws.readyState === WebSocket.OPEN) ws.close(error ? 1011 : 1000, error?.message.slice(0, 120));
  };
  const level = (v: number) => Math.round(v * 1e5) / 1e5;
  ws.on('close', () => end());
  ws.on('error', () => end());
  pipedal
    .openMeters(
      input,
      (u) => {
        // A client that can't keep up misses updates instead of queueing them.
        if (ended || ws.bufferedAmount > 16_384) return;
        const meter =
          u.instanceId === PIPEDAL_INPUT_METER
            ? { id: 'in', stereo: u.isStereoInput, l: level(u.inputMaxValueL), r: level(u.inputMaxValueR) }
            : { id: u.instanceId === input ? 'in' : 'out', stereo: u.isStereoOutput, l: level(u.outputMaxValueL), r: level(u.outputMaxValueR) };
        ws.send(JSON.stringify(meter));
      },
      (e) => end(e),
    )
    .then((close) => (ended ? close() : (stop = close)))
    .catch((e: Error) => end(e));
}

// /api/play/meters: the meters above. /api/play/listen: Listen here's audio, binary Stream tap packets with JSON status.
const sockets = new WebSocketServer({ noServer: true });
server.on('upgrade', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api/play/meters') {
    sockets.handleUpgrade(req, socket, head, (ws) => streamMeters(ws, Number(url.searchParams.get('input'))));
  } else if (url.pathname === '/api/play/listen') {
    sockets.handleUpgrade(req, socket, head, (ws) => listener.add(ws));
  } else {
    socket.destroy();
  }
});
listener.start();

server.listen(config.port, config.host, () => {
  console.log(`TONE3000 downloader listening on ${useTls ? 'https' : 'http'}://${config.host}:${config.port}`);
  console.log(`Installing NAM models to ${path.join(config.uploadsDir, config.namSubdir)}`);
  console.log(`Installing IRs to ${path.join(config.uploadsDir, config.irSubdir)}`);
  const library = curated.info();
  console.log(
    library.source
      ? `Curated amps from ${library.source.app ?? 'folder'}${library.source.version ? ` ${library.source.version}` : ''} in ${library.dir}`
      : 'Curated amps hidden: ToneGrid is not installed',
  );
  const bank = tonebank.info();
  console.log(
    bank.available
      ? `Library: ${bank.presetCount} presets (${bank.collections.map((c) => `${c.title} ${c.presetCount}`).join(', ')})`
      : 'Library hidden: ToneGrid preset banks not found',
  );
  if (!config.publishableKey) {
    console.warn('WARNING: no TONE3000 publishable key configured (T3K_PUBLISHABLE_KEY).');
  }
});

startPipedalProxy(config);
