import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import type { PreviewCache } from './audition.js';
import type { AppConfig } from './config.js';
import { safeFilenameEncode } from './safeFilename.js';

const NAM_PLUGIN_URI = 'http://two-play.com/plugins/toob-nam';
const NAM_MODEL_FILE_URI = 'http://two-play.com/plugins/toob-nam#modelFile';
const PLAYER_PLUGIN_URI = 'http://two-play.com/plugins/toob-player';
const PLAYER_FILE_URI = 'http://two-play.com/plugins/toob-player#audioFile';
const CAB_PLUGIN_URIS = ['http://two-play.com/plugins/toob-cab-ir', 'http://two-play.com/plugins/toob-cab-sim'];
const PREVIEW_PRESET_NAME = 'TONE3000 Preview';
const PREVIEW_SUBDIR = '.t3k-preview';
const MAX_PREVIEW_FILES = 20;
const TIMEOUT_MS = 8000;

/** The DI clips of TONE3000's web player (`DEFAULT_INPUTS` in neural-amp-modeler-wasm). */
const SAMPLE_BASE_URL = 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/refs/heads/main/ui/public/inputs';
const SAMPLE_NAME = /^\w[\w '.-]{0,80}$/;
/** TooB File Player's file browser root, relative to PiPedal's upload directory. */
const TRACKS_SUBDIR = path.join('shared', 'audio', 'Tracks', '.t3k-samples');

/** TooB Neural Amp Modeler controls the app adjusts, with ranges and defaults from ToobAmp's plugin definition. */
const NAM_CONTROLS: Record<string, { min: number; max: number; default: number }> = {
  inputGain: { min: -40, max: 40, default: 0 },
  outputGain: { min: -40, max: 40, default: 0 },
  gate: { min: -120, max: 0, default: -120 },
};

/** TooB File Player's `state` output port (ProcessorState in ToobAmp's Lv2AudioFileProcessor). */
const PlayerState = {
  Idle: 0,
  CuePlayingThenPlay: 3,
  CuePlayingThenPause: 4,
  Paused: 5,
  Playing: 6,
  Error: 7,
} as const;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface PedalboardItem {
  instanceId: number;
  uri: string;
  pluginName?: string;
  title?: string;
  isEnabled?: boolean;
  controlValues?: { key: string; value: number }[];
  /** Property URI to a JSON atom string; paths are stored relative to the upload directory. */
  pathProperties?: Record<string, string>;
  topChain?: PedalboardItem[];
  bottomChain?: PedalboardItem[];
}

interface Pedalboard {
  name: string;
  items: PedalboardItem[];
}

interface PresetIndex {
  selectedInstanceId: number;
  /** The loaded preset has unsaved edits; loading another preset discards them. */
  presetChanged: boolean;
  presets: { instanceId: number; name: string }[];
}

interface PluginInfo {
  uri: string;
  name: string;
  controls: { symbol: string; default_value: number }[];
}

export class PiPedalError extends Error {
  readonly status = 409;
}

/**
 * PiPedal's websocket protocol: `[{message, replyTo}, body]`, answered by `[{reply, message}, body]`.
 * Notifications from PiPedal carry no `reply`; those with a `replyTo` expect an acknowledgement.
 */
class PiPedalSocket {
  private nextId = 0;
  private pending = new Map<number, { resolve: (body: unknown) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(message: string, body: unknown) => void>();

  private constructor(private readonly ws: WebSocket) {
    ws.on('message', (data) => this.onMessage(data.toString()));
    ws.on('close', () => this.failAll(new PiPedalError('PiPedal closed the connection.')));
    ws.on('error', (e) => this.failAll(new PiPedalError(`PiPedal connection failed: ${e.message}`)));
  }

  static open(url: string): Promise<PiPedalSocket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { handshakeTimeout: TIMEOUT_MS });
      ws.once('open', () => resolve(new PiPedalSocket(ws)));
      ws.once('error', (e) => reject(new PiPedalError(`Can't reach PiPedal at ${url}: ${e.message}`)));
    });
  }

  request<T>(message: string, body?: unknown): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PiPedalError(`PiPedal did not answer "${message}".`));
      }, TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      const header = { message, replyTo: id };
      this.ws.send(JSON.stringify(body === undefined ? [header] : [header, body]));
    });
  }

  send(message: string, body: unknown): void {
    this.ws.send(JSON.stringify([{ message }, body]));
  }

  /** Reads an output control port (a meter or state) of a running plugin; null when PiPedal doesn't report it. */
  async readOutputPort(instanceId: number, key: string): Promise<number | null> {
    let handle: number | null = null;
    const early = new Map<number, number>();
    let resolveValue!: (value: number | null) => void;
    const value = new Promise<number | null>((resolve) => (resolveValue = resolve));
    const unsubscribe = this.onNotification((message, body) => {
      if (message !== 'onMonitorPortOutput') return;
      const { subscriptionHandle, value: portValue } = body as { subscriptionHandle: number; value: number };
      if (handle === null) early.set(subscriptionHandle, portValue);
      else if (subscriptionHandle === handle) resolveValue(portValue);
    });
    const timer = setTimeout(() => resolveValue(null), 2000);
    try {
      handle = await this.request<number>('monitorPort', { instanceId, key, updateRate: 0.05 });
      if (early.has(handle)) resolveValue(early.get(handle)!);
      return await value;
    } finally {
      clearTimeout(timer);
      unsubscribe();
      if (handle !== null) this.send('unmonitorPort', handle);
    }
  }

  close(): void {
    this.ws.close();
  }

  private onNotification(listener: (message: string, body: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private onMessage(text: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (!Array.isArray(parsed)) return;
    const [header, body] = parsed as [{ reply?: number; replyTo?: number; message?: string }, unknown];
    if (header?.reply === undefined) {
      if (!header?.message) return;
      for (const listener of this.listeners) listener(header.message, body);
      if (header.replyTo !== undefined) {
        this.ws.send(JSON.stringify([{ reply: header.replyTo, message: header.message }, true]));
      }
      return;
    }
    const handler = this.pending.get(header.reply);
    if (!handler) return;
    this.pending.delete(header.reply);
    if (header.message === 'error') handler.reject(new PiPedalError(`PiPedal: ${String(body)}`));
    else handler.resolve(body);
  }

  private failAll(error: Error): void {
    for (const handler of this.pending.values()) handler.reject(error);
    this.pending.clear();
  }
}

function* walk(items: PedalboardItem[]): Generator<PedalboardItem> {
  for (const item of items) {
    yield item;
    if (item.topChain) yield* walk(item.topChain);
    if (item.bottomChain) yield* walk(item.bottomChain);
  }
}

function findNamPlugin(board: Pedalboard): PedalboardItem | undefined {
  for (const item of walk(board.items ?? [])) {
    if (item.uri === NAM_PLUGIN_URI) return item;
  }
  return undefined;
}

/** The first TooB File Player, and whether it comes before the Neural Amp Modeler in the signal chain. */
function findPlayer(board: Pedalboard): { item: PedalboardItem; beforeNam: boolean } | undefined {
  let namSeen = false;
  for (const item of walk(board.items ?? [])) {
    if (item.uri === NAM_PLUGIN_URI) namSeen = true;
    if (item.uri === PLAYER_PLUGIN_URI) return { item, beforeNam: !namSeen };
  }
  return undefined;
}

/** The first cabinet block (TooB Cab IR or Cab Simulator), and whether it comes after the Neural Amp Modeler. */
function findCab(board: Pedalboard): { item: PedalboardItem; afterNam: boolean } | undefined {
  let namSeen = false;
  for (const item of walk(board.items ?? [])) {
    if (item.uri === NAM_PLUGIN_URI) namSeen = true;
    if (CAB_PLUGIN_URIS.includes(item.uri)) return { item, afterNam: namSeen };
  }
  return undefined;
}

function namControlValues(item: PedalboardItem): Record<string, number> {
  return Object.fromEntries(
    Object.entries(NAM_CONTROLS).map(([symbol, range]) => [
      symbol,
      item.controlValues?.find((c) => c.key === symbol)?.value ?? range.default,
    ]),
  );
}

export interface PreviewInfo {
  toneId: number;
  toneTitle: string;
  /** TONE3000 gear type of the tone, e.g. "amp" or "full-rig". */
  gear: string;
  modelId: number;
  modelName: string;
  preset: string;
  /** The preset that Stop returns to; null when unknown. */
  returnPreset: string | null;
}

export interface PiPedalStatus {
  reachable: boolean;
  error?: string;
  preset?: string;
  presetChanged?: boolean;
  previewPreset?: string;
  namPlugin?: { instanceId: number; title: string; enabled: boolean } | null;
  /** TooB File Player in the preset, which plays sample tracks into the Neural Amp Modeler. */
  player?: { instanceId: number; enabled: boolean; beforeNam: boolean } | null;
  /** The sample track loaded in that player by this app. */
  sample?: { name: string; playing: boolean } | null;
  cab?: { title: string; enabled: boolean; afterNam: boolean } | null;
  /** Input gain, output gain and noise gate of the preview preset's Neural Amp Modeler, while a capture plays. */
  namControls?: Record<string, number> | null;
  preview: PreviewInfo | null;
}

interface ActivePreview extends PreviewInfo {
  presetId: number;
  file: string;
  returnPresetId: number | null;
}

/**
 * Plays TONE3000 captures through PiPedal. PiPedal switches to a preset of its own ("TONE3000 Preview": TooB File
 * Player into TooB Neural Amp Modeler), the capture is loaded into its NAM, and Stop switches back to the preset
 * that was loaded before, so the user's presets are never edited.
 */
export class PiPedalPreview {
  private active: ActivePreview | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly config: AppConfig,
    private readonly cache: PreviewCache,
  ) {
    try {
      this.active = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as ActivePreview;
    } catch {
      this.active = null;
    }
  }

  private get previewDir(): string {
    return path.join(this.config.uploadsDir, this.config.namSubdir, PREVIEW_SUBDIR);
  }

  /** Survives restarts, so Stop can still return to the user's preset. */
  private get stateFile(): string {
    return path.join(this.config.dataDir, 'pipedal-preview.json');
  }

  private setActive(active: ActivePreview | null): void {
    this.active = active;
    try {
      if (active) fs.writeFileSync(this.stateFile, JSON.stringify(active));
      else fs.rmSync(this.stateFile, { force: true });
    } catch {
      // Without the file, Stop after a restart leaves PiPedal on the preview preset.
    }
  }

  status(): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      try {
        return await this.statusUnlocked();
      } catch (e) {
        return { reachable: false, error: (e as Error).message, preview: this.publicPreview() };
      }
    });
  }

  /**
   * Switches PiPedal to the preview preset and loads a capture into its Neural Amp Modeler; with `sample`, also plays
   * that sample track through it, otherwise the guitar is heard.
   */
  play(request: { modelId: number; toneId: number; toneTitle: string; gear: string; sample?: string }): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      const cached = await this.cache.get(request.modelId);
      if (cached.contentType !== 'application/json') {
        throw new PiPedalError(`"${cached.name}" is not a NAM model.`);
      }
      await this.withSocket(async (socket) => {
        const entered = await this.enterPreviewPreset(socket);
        const board = await this.previewBoard(socket);
        const nam = findNamPlugin(board)!;
        const file = this.writePreviewFile(request.modelId, cached.name, cached.data);
        await this.setModel(socket, nam.instanceId, file);
        this.setActive({
          toneId: request.toneId,
          toneTitle: request.toneTitle.slice(0, 200),
          gear: request.gear.slice(0, 40),
          modelId: request.modelId,
          modelName: cached.name,
          preset: PREVIEW_PRESET_NAME,
          file,
          ...entered,
        });
        this.prunePreviewFiles();
        if (request.sample) await this.startSample(socket, board, request.sample);
        else await this.stopSampleOn(socket, board);
      });
      return this.statusUnlocked();
    });
  }

  /** Stops the sample track and switches PiPedal back to the preset loaded before the preview. */
  stop(): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      const active = this.active;
      await this.withSocket(async (socket) => {
        const index = await socket.request<PresetIndex>('getPresets');
        // The user may have switched presets in PiPedal meanwhile; then there is nothing to undo.
        if (!active || index.selectedInstanceId !== active.presetId) return;
        await this.stopSampleOn(socket, await socket.request<Pedalboard>('currentPedalboard'));
        if (active.returnPresetId !== null && index.presets.some((p) => p.instanceId === active.returnPresetId)) {
          await this.loadPreset(socket, active.returnPresetId);
        }
      });
      this.setActive(null);
      return this.statusUnlocked();
    });
  }

  /** Plays (or restarts) a sample track through the capture in the preview preset. */
  playSample(name: string): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        if (!(await this.inPreview(socket))) {
          throw new PiPedalError(`Press ▶ Rig on a model first. Sample tracks play through the capture in PiPedal's "${PREVIEW_PRESET_NAME}" preset.`);
        }
        await this.startSample(socket, await socket.request<Pedalboard>('currentPedalboard'), name);
      });
      return this.statusUnlocked();
    });
  }

  stopSample(): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        if (await this.inPreview(socket)) await this.stopSampleOn(socket, await socket.request<Pedalboard>('currentPedalboard'));
      });
      return this.statusUnlocked();
    });
  }

  /**
   * Sets an input gain, output gain or noise gate control of the preview preset's Neural Amp Modeler. Without
   * `commit` only the sound changes, as while a knob is dragged; a commit also saves the preset, so the levels
   * carry over to the next capture.
   */
  setNamControl(symbol: string, value: number, commit: boolean): Promise<PiPedalStatus | null> {
    return this.serialize(async () => {
      const range = Object.hasOwn(NAM_CONTROLS, symbol) ? NAM_CONTROLS[symbol] : undefined;
      if (!range || !Number.isFinite(value)) throw new PiPedalError(`Unknown Neural Amp Modeler control "${symbol}".`);
      await this.withSocket(async (socket) => {
        if (!(await this.inPreview(socket))) {
          throw new PiPedalError(`Press ▶ Rig on a model first. The knobs adjust the Neural Amp Modeler in PiPedal's "${PREVIEW_PRESET_NAME}" preset.`);
        }
        const nam = findNamPlugin(await socket.request<Pedalboard>('currentPedalboard'));
        if (!nam) throw new PiPedalError(`PiPedal's "${PREVIEW_PRESET_NAME}" preset has no Neural Amp Modeler.`);
        const body = { clientId: -1, instanceId: nam.instanceId, symbol, value: Math.min(range.max, Math.max(range.min, value)) };
        if (commit) {
          socket.send('setControl', body);
          socket.send('saveCurrentPreset', null);
        } else {
          socket.send('previewControl', body);
        }
        // PiPedal handles a socket's messages in order, so this answer means the control has been applied.
        await socket.request('getPresets');
      });
      return commit ? this.statusUnlocked() : null;
    });
  }

  private async inPreview(socket: PiPedalSocket): Promise<boolean> {
    const index = await socket.request<PresetIndex>('getPresets');
    return this.active !== null && index.selectedInstanceId === this.active.presetId;
  }

  /** Loads the preview preset, creating it the first time, and tells which preset Stop should return to. */
  private async enterPreviewPreset(
    socket: PiPedalSocket,
  ): Promise<{ presetId: number; returnPresetId: number | null; returnPreset: string | null }> {
    const index = await socket.request<PresetIndex>('getPresets');
    const existing = index.presets.find((p) => p.name === PREVIEW_PRESET_NAME);
    if (existing && index.selectedInstanceId === existing.instanceId) {
      const previous = this.active?.presetId === existing.instanceId ? this.active : null;
      return {
        presetId: existing.instanceId,
        returnPresetId: previous?.returnPresetId ?? null,
        returnPreset: previous?.returnPreset ?? null,
      };
    }
    const current = index.presets.find((p) => p.instanceId === index.selectedInstanceId);
    if (index.presetChanged) {
      throw new PiPedalError(
        `PiPedal's preset "${current?.name ?? ''}" has unsaved changes. Save it in PiPedal (or reload it to discard them) first: ▶ Rig switches to the "${PREVIEW_PRESET_NAME}" preset, which would lose them.`,
      );
    }
    const presetId = existing?.instanceId ?? (await this.createPreviewPreset(socket, index));
    await this.loadPreset(socket, presetId);
    return { presetId, returnPresetId: index.selectedInstanceId, returnPreset: current?.name ?? null };
  }

  /**
   * Saves a new preset holding only File Player → NAM in the current bank. The live pedalboard is replaced first,
   * which is safe because the loaded preset has no unsaved changes and is reloaded from disk on return.
   */
  private async createPreviewPreset(socket: PiPedalSocket, index: PresetIndex): Promise<number> {
    socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: await this.buildPreviewBoard(socket) });
    await this.waitFor(
      async () => (await socket.request<Pedalboard>('currentPedalboard')).name === PREVIEW_PRESET_NAME,
      `PiPedal did not accept the "${PREVIEW_PRESET_NAME}" pedalboard.`,
    );
    const bank = await socket.request<{ selectedBank: number }>('getBankIndex');
    return socket.request<number>('saveCurrentPresetAs', {
      clientId: -1,
      bankInstanceId: bank.selectedBank,
      name: PREVIEW_PRESET_NAME,
      saveAfterInstanceId: index.presets.at(-1)?.instanceId ?? -1,
    });
  }

  /** The loaded preview preset's pedalboard, rebuilt if its File Player or NAM was removed or reordered. */
  private async previewBoard(socket: PiPedalSocket): Promise<Pedalboard> {
    let board = await socket.request<Pedalboard>('currentPedalboard');
    if (!findNamPlugin(board) || !findPlayer(board)?.beforeNam) {
      socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: await this.buildPreviewBoard(socket) });
      await this.waitFor(async () => {
        board = await socket.request<Pedalboard>('currentPedalboard');
        return Boolean(findNamPlugin(board) && findPlayer(board)?.beforeNam);
      }, `PiPedal did not accept the "${PREVIEW_PRESET_NAME}" pedalboard.`);
      socket.send('saveCurrentPreset', null);
    }
    for (const item of [findPlayer(board)!.item, findNamPlugin(board)!]) {
      if (item.isEnabled === false) socket.send('setPedalboardItemEnable', { clientId: -1, instanceId: item.instanceId, enabled: true });
    }
    return board;
  }

  private async buildPreviewBoard(socket: PiPedalSocket): Promise<unknown> {
    const plugins = await socket.request<PluginInfo[]>('plugins');
    const item = (uri: string, instanceId: number) => {
      const plugin = plugins.find((p) => p.uri === uri);
      if (!plugin) throw new PiPedalError(`PiPedal doesn't have the plugin ${uri}. Install ToobAmp on the PiPedal machine.`);
      return {
        instanceId,
        uri,
        isEnabled: true,
        controlValues: plugin.controls.map((c) => ({ key: c.symbol, value: c.default_value })),
        pluginName: plugin.name,
        midiBindings: [],
        midiChannelBinding: null,
        stateUpdateCount: 0,
        lv2State: [false, {}],
        lilvPresetUri: '',
        pathProperties: {},
        title: '',
        useModUi: false,
        iconColor: '',
        sideChainInputId: -1,
      };
    };
    return {
      name: PREVIEW_PRESET_NAME,
      input_volume_db: 0,
      output_volume_db: 0,
      items: [item(PLAYER_PLUGIN_URI, 1), item(NAM_PLUGIN_URI, 2)],
      nextInstanceId: 3,
      snapshots: [],
      selectedSnapshot: -1,
      selectedPlugin: 2,
    };
  }

  /** PiPedal doesn't answer loadPreset, so this waits until the preset is selected. */
  private async loadPreset(socket: PiPedalSocket, instanceId: number): Promise<void> {
    socket.send('loadPreset', instanceId);
    await this.waitFor(
      async () => (await socket.request<PresetIndex>('getPresets')).selectedInstanceId === instanceId,
      "PiPedal did not switch presets.",
    );
  }

  private async waitFor(done: () => Promise<boolean>, message: string): Promise<void> {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (await done()) return;
      await sleep(150);
    }
    throw new PiPedalError(message);
  }

  private statusUnlocked(): Promise<PiPedalStatus> {
    return this.withSocket(async (socket) => {
      const index = await socket.request<PresetIndex>('getPresets');
      if (this.active && index.selectedInstanceId !== this.active.presetId) this.setActive(null);
      const board = await socket.request<Pedalboard>('currentPedalboard');
      const item = findNamPlugin(board);
      const player = findPlayer(board);
      const cab = findCab(board);
      const sampleFile = player ? this.pathProperty(player.item, PLAYER_FILE_URI) : null;
      let sample: PiPedalStatus['sample'] = null;
      if (player && sampleFile && this.isSampleFile(sampleFile)) {
        const state = await socket.readOutputPort(player.item.instanceId, 'state');
        sample = { name: path.basename(sampleFile, path.extname(sampleFile)), playing: state === PlayerState.Playing };
      }
      return {
        reachable: true,
        preset: board.name,
        presetChanged: index.presetChanged,
        previewPreset: PREVIEW_PRESET_NAME,
        namPlugin: item
          ? { instanceId: item.instanceId, title: item.title || item.pluginName || 'Neural Amp Modeler', enabled: item.isEnabled !== false }
          : null,
        player: player ? { instanceId: player.item.instanceId, enabled: player.item.isEnabled !== false, beforeNam: player.beforeNam } : null,
        sample,
        cab: cab
          ? { title: cab.item.title || cab.item.pluginName || 'Cab IR', enabled: cab.item.isEnabled !== false, afterNam: cab.afterNam }
          : null,
        namControls: this.active && item ? namControlValues(item) : null,
        preview: this.publicPreview(),
      };
    });
  }

  private async startSample(socket: PiPedalSocket, board: Pedalboard, name: string): Promise<void> {
    const player = findPlayer(board);
    if (!player) {
      throw new PiPedalError(
        `PiPedal's current preset "${board.name}" has no TooB File Player. Add one before the Neural Amp Modeler to play sample tracks through your rig.`,
      );
    }
    if (!player.beforeNam) {
      throw new PiPedalError('Move TooB File Player before the Neural Amp Modeler in PiPedal, so the sample track goes through the capture.');
    }
    if (player.item.isEnabled === false) {
      throw new PiPedalError('TooB File Player is bypassed in PiPedal. Turn it on to play sample tracks.');
    }
    const file = await this.sampleFile(name);
    const instanceId = player.item.instanceId;
    // Loading a file, or Stop, cues it paused at the start. Play toggles play/pause, so it is only sent once cued.
    if (this.pathProperty(player.item, PLAYER_FILE_URI) !== file) {
      await socket.request('setPatchProperty', { instanceId, propertyUri: PLAYER_FILE_URI, value: { otype_: 'Path', value: file } });
    } else {
      await this.trigger(socket, instanceId, 'stop');
    }
    await sleep(300);
    const cued = await this.waitForPlayerState(socket, instanceId, (s) => s !== PlayerState.Playing && s !== PlayerState.CuePlayingThenPlay);
    if (cued === PlayerState.Error) throw this.playerError();
    if (cued === null) throw this.playerStuckError();
    await this.trigger(socket, instanceId, 'play');
    const started = await this.waitForPlayerState(socket, instanceId, (s) => s === PlayerState.Playing || s === PlayerState.Error);
    if (started === PlayerState.Error) throw this.playerError();
    if (started === null) throw this.playerStuckError();
  }

  private async stopSampleOn(socket: PiPedalSocket, board: Pedalboard): Promise<void> {
    const player = findPlayer(board);
    const file = player ? this.pathProperty(player.item, PLAYER_FILE_URI) : null;
    if (player && file && this.isSampleFile(file)) await this.trigger(socket, player.item.instanceId, 'stop');
  }

  private playerError(): PiPedalError {
    return new PiPedalError(
      "TooB File Player couldn't load the sample track. It decodes audio files with ffmpeg; install it on the PiPedal machine with: sudo apt install ffmpeg",
    );
  }

  private playerStuckError(): PiPedalError {
    return new PiPedalError(
      'TooB File Player never finished loading the sample track. Its loader thread needs permission to raise its priority: add LimitNICE=-20 to the pipedald service (see README) and restart PiPedal.',
    );
  }

  /** TooB File Player's transport ports are triggers: they act on a 0 → 1 change. */
  private async trigger(socket: PiPedalSocket, instanceId: number, symbol: 'play' | 'stop'): Promise<void> {
    socket.send('previewControl', { clientId: -1, instanceId, symbol, value: 1 });
    await sleep(100);
    socket.send('previewControl', { clientId: -1, instanceId, symbol, value: 0 });
    await sleep(50);
  }

  private async waitForPlayerState(socket: PiPedalSocket, instanceId: number, done: (state: number) => boolean): Promise<number | null> {
    const deadline = Date.now() + 6000;
    let state: number | null = null;
    while (Date.now() < deadline) {
      state = await socket.readOutputPort(instanceId, 'state');
      if (state !== null && done(state)) return state;
      await sleep(150);
    }
    return null;
  }

  private get sampleDir(): string {
    return path.join(this.config.uploadsDir, TRACKS_SUBDIR);
  }

  private isSampleFile(file: string): boolean {
    return path.dirname(file) === this.sampleDir;
  }

  /** Copies a TONE3000 DI clip into TooB File Player's folder, downloading it the first time. */
  private async sampleFile(name: string): Promise<string> {
    if (!SAMPLE_NAME.test(name) || name.includes('..')) throw new PiPedalError(`Unknown sample track "${name}".`);
    const file = path.join(this.sampleDir, `${name}.wav`);
    if (fs.existsSync(file)) return file;
    const response = await fetch(`${SAMPLE_BASE_URL}/${encodeURIComponent(name)}.wav`);
    if (!response.ok) throw new PiPedalError(`Sample track "${name}" isn't available (HTTP ${response.status}).`);
    const data = Buffer.from(await response.arrayBuffer());
    fs.mkdirSync(this.sampleDir, { recursive: true, mode: 0o775 });
    const part = `${file}.part`;
    fs.writeFileSync(part, data, { mode: 0o664 });
    fs.renameSync(part, file);
    return file;
  }

  private setModel(socket: PiPedalSocket, instanceId: number, file: string): Promise<unknown> {
    return socket.request('setPatchProperty', {
      instanceId,
      propertyUri: NAM_MODEL_FILE_URI,
      value: { otype_: 'Path', value: file },
    });
  }

  private pathProperty(item: PedalboardItem, propertyUri: string): string | null {
    const raw = item.pathProperties?.[propertyUri];
    if (!raw || raw === 'null') return null;
    try {
      const value = (JSON.parse(raw) as { value?: string }).value;
      if (!value) return null;
      return path.isAbsolute(value) ? value : path.join(this.config.uploadsDir, value);
    } catch {
      return null;
    }
  }

  private writePreviewFile(modelId: number, name: string, data: Buffer): string {
    fs.mkdirSync(this.previewDir, { recursive: true, mode: 0o775 });
    const file = path.join(this.previewDir, `${modelId} - ${safeFilenameEncode(name).slice(0, 120)}.nam`);
    if (!fs.existsSync(file)) {
      const part = `${file}.part`;
      fs.writeFileSync(part, data, { mode: 0o664 });
      fs.renameSync(part, file);
    }
    fs.utimesSync(file, new Date(), new Date());
    return file;
  }

  private prunePreviewFiles(): void {
    try {
      const files = fs
        .readdirSync(this.previewDir)
        .filter((f) => f.endsWith('.nam'))
        .map((f) => path.join(this.previewDir, f))
        .filter((f) => f !== this.active?.file)
        .map((f) => ({ f, mtime: fs.statSync(f).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const { f } of files.slice(MAX_PREVIEW_FILES - 1)) fs.rmSync(f, { force: true });
    } catch {
      // Pruning is best effort.
    }
  }

  private publicPreview(): PreviewInfo | null {
    if (!this.active) return null;
    const { toneId, toneTitle, gear, modelId, modelName, preset, returnPreset } = this.active;
    return { toneId, toneTitle, gear, modelId, modelName, preset, returnPreset };
  }

  private async withSocket<T>(fn: (socket: PiPedalSocket) => Promise<T>): Promise<T> {
    const socket = await PiPedalSocket.open(this.config.pipedalUrl);
    try {
      return await fn(socket);
    } finally {
      socket.close();
    }
  }

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn, fn);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
