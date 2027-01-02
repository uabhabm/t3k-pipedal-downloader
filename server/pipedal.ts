import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import type { PreviewCache } from './audition.js';
import type { AppConfig } from './config.js';
import { safeFilenameEncode } from './safeFilename.js';

export const NAM_PLUGIN_URI = 'http://two-play.com/plugins/toob-nam';
export const NAM_MODEL_FILE_URI = 'http://two-play.com/plugins/toob-nam#modelFile';
export const PLAYER_PLUGIN_URI = 'http://two-play.com/plugins/toob-player';
export const PLAYER_FILE_URI = 'http://two-play.com/plugins/toob-player#audioFile';
export const PLAYER_SEEK_URI = 'http://two-play.com/plugins/toob-player#seek';
/** Title of the preview preset's second File Player, after the NAM, which mixes backing tracks with the guitar. */
const BACKING_PLAYER_TITLE = 'Backing track';
const SAMPLE_PLAYER_TITLE = 'Sample track';
const MIDI_LEARN_MS = 15_000;
export const CAB_IR_URI = 'http://two-play.com/plugins/toob-cab-ir';
export const CAB_IR_FILE_URI = 'http://two-play.com/plugins/toob-cab-ir#impulseFile';
const CAB_PLUGIN_URIS = [CAB_IR_URI, 'http://two-play.com/plugins/toob-cab-sim'];
/** This app's LV2 plugin (lv2/t3k-stream-tap): passes audio through and, while active, sends it to Listen here over UDP. */
export const STREAM_TAP_URI = 'urn:t3k-pipedal:stream-tap';
export const STREAM_TAP_TITLE = 'Listen here';
/** TooB Record Input (mono): passes the input through and records it, here the dry guitar. */
export const RECORD_INPUT_URI = 'http://two-play.com/plugins/toob-record-mono';
export const RECORD_INPUT_FILE_URI = 'http://two-play.com/plugins/toob-record#audioFile';
/** Recordings of the player's guitars in the sample tracks' folder (di-<guitar>-<switch position>), played like a sample track. */
export const GUITAR_TRACK_NAME = /^di-[a-z0-9]{1,20}-(neck|middle|bridge|bridge-middle|middle-neck)$/;
/** The Play tab's preset, which ▶ Rig loads captures into. */
export const PREVIEW_PRESET_NAME = 'TONE3000 Play';
/** Its name before the Play tab; renamed on first use. */
export const OLD_PREVIEW_PRESET_NAME = 'TONE3000 Preview';
export const RECORD_PRESET_NAME = 'TONE3000 Record';
const PREVIEW_SUBDIR = '.t3k-preview';
const MAX_PREVIEW_FILES = 20;
const TIMEOUT_MS = 8000;

/** The DI clips of TONE3000's web player (`DEFAULT_INPUTS` in neural-amp-modeler-wasm). */
const SAMPLE_BASE_URL = 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/refs/heads/main/ui/public/inputs';
const SAMPLE_NAME = /^\w[\w '.-]{0,80}$/;
/** TooB File Player's file browser root, relative to PiPedal's upload directory. */
const TRACKS_SUBDIR = path.join('shared', 'audio', 'Tracks', '.t3k-samples');

/** TooB Neural Amp Modeler controls the app adjusts, with ranges and defaults from ToobAmp's plugin definition. */
export const NAM_CONTROLS: Record<string, { min: number; max: number; default: number }> = {
  inputGain: { min: -40, max: 40, default: 0 },
  outputGain: { min: -40, max: 40, default: 0 },
  gate: { min: -120, max: 0, default: -120 },
};

/** Levels of the backing-track File Player: the track itself and the guitar passing through it. */
const BACKING_CONTROLS: Record<string, { min: number; max: number; default: number }> = {
  volFile: { min: -40, max: 30, default: 0 },
  volIn: { min: -40, max: 30, default: 0 },
};

/** Backing-track transport actions a MIDI note or controller can be bound to: the File Player's trigger ports. */
export const BACKING_MIDI_ACTIONS = ['play', 'pause', 'stop'] as const;
export type BackingMidiAction = (typeof BACKING_MIDI_ACTIONS)[number];
export type BackingTransport = 'play' | 'pause' | 'stop' | 'restart' | 'seek';

const BINDING_TYPE_NOTE = 1;
const BINDING_TYPE_CONTROL = 2;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

interface MidiBinding {
  symbol: string;
  channel: number;
  bindingType: number;
  note: number;
  control: number;
  minControlValue: number;
  maxControlValue: number;
  minValue: number;
  maxValue: number;
  rotaryScale: number;
  linearControlType: number;
  switchControlType: number;
}

function midiBindingLabel(binding: MidiBinding): string | null {
  if (binding.bindingType === BINDING_TYPE_NOTE) {
    return `Note ${binding.note} (${NOTE_NAMES[binding.note % 12]}${Math.floor(binding.note / 12) - 1})`;
  }
  if (binding.bindingType === BINDING_TYPE_CONTROL) return `CC ${binding.control}`;
  return null;
}

/** TooB File Player's `state` output port (ProcessorState in ToobAmp's Lv2AudioFileProcessor). */
export const PlayerState = {
  Idle: 0,
  CuePlayingThenPlay: 3,
  CuePlayingThenPause: 4,
  Paused: 5,
  Playing: 6,
  Error: 7,
} as const;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface PedalboardItem {
  instanceId: number;
  uri: string;
  pluginName?: string;
  title?: string;
  isEnabled?: boolean;
  controlValues?: { key: string; value: number }[];
  midiBindings?: MidiBinding[];
  /** Property URI to a JSON atom string; paths are stored relative to the upload directory. */
  pathProperties?: Record<string, string>;
  topChain?: PedalboardItem[];
  bottomChain?: PedalboardItem[];
}

export interface Pedalboard {
  name: string;
  items: PedalboardItem[];
  nextInstanceId?: number;
}

/** PiPedal's VU instance ids for the pedalboard's own input and output. */
export const PIPEDAL_INPUT_METER = -2;
export const PIPEDAL_OUTPUT_METER = -3;

/** PiPedal's `onVuUpdate`: a block's peak levels since the last update, linear (1 is full scale). */
export interface VuUpdate {
  instanceId: number;
  isStereoInput: boolean;
  isStereoOutput: boolean;
  inputMaxValueL: number;
  inputMaxValueR: number;
  outputMaxValueL: number;
  outputMaxValueR: number;
}

export interface PresetIndex {
  selectedInstanceId: number;
  /** The loaded preset has unsaved edits; loading another preset discards them. */
  presetChanged: boolean;
  presets: { instanceId: number; name: string }[];
}

export interface PluginInfo {
  uri: string;
  name: string;
  controls: { symbol: string; default_value: number }[];
}

/** A new pedalboard block for `uri` with the plugin's default control values. */
export function newPluginItem(plugins: PluginInfo[], uri: string, title: string, instanceId: number): PedalboardItem {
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
    title,
    useModUi: false,
    iconColor: '',
    sideChainInputId: -1,
  } as PedalboardItem;
}

/** Polls `done` until it holds, for up to five seconds. */
export async function waitUntil(done: () => Promise<boolean>, message: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await done()) return;
    await sleep(150);
  }
  throw new PiPedalError(message);
}

/** PiPedal doesn't answer loadPreset, so this waits until the preset is selected. */
export async function selectPreset(socket: PiPedalSocket, instanceId: number): Promise<void> {
  socket.send('loadPreset', instanceId);
  await waitUntil(
    async () => (await socket.request<PresetIndex>('getPresets')).selectedInstanceId === instanceId,
    'PiPedal did not switch presets.',
  );
}

/**
 * Before switching presets: unsaved changes in one of the app's own presets are saved, so going between ▶ Rig and
 * Record never gets stuck; unsaved changes in the user's presets stop the switch, since it would lose them.
 */
export async function leaveCurrentPreset(socket: PiPedalSocket, index: PresetIndex, reason: string): Promise<void> {
  if (!index.presetChanged) return;
  const current = index.presets.find((p) => p.instanceId === index.selectedInstanceId);
  if (current && [PREVIEW_PRESET_NAME, OLD_PREVIEW_PRESET_NAME, RECORD_PRESET_NAME].includes(current.name)) {
    socket.send('saveCurrentPreset', null);
    await waitUntil(async () => !(await socket.request<PresetIndex>('getPresets')).presetChanged, `PiPedal didn't save the "${current.name}" preset.`);
    return;
  }
  throw new PiPedalError(
    `PiPedal's preset "${current?.name ?? ''}" has unsaved changes. Save it in PiPedal (or reload it to discard them) first: ${reason}, which would lose them.`,
  );
}

export class PiPedalError extends Error {
  readonly status = 409;
}

/**
 * PiPedal's websocket protocol: `[{message, replyTo}, body]`, answered by `[{reply, message}, body]`.
 * Notifications from PiPedal carry no `reply`; those with a `replyTo` expect an acknowledgement.
 */
export class PiPedalSocket {
  private nextId = 0;
  private pending = new Map<number, { resolve: (body: unknown) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(message: string, body: unknown) => void>();
  /** Settles when the connection closes or fails. */
  readonly closed: Promise<void>;

  private constructor(private readonly ws: WebSocket) {
    let markClosed!: () => void;
    this.closed = new Promise((resolve) => (markClosed = resolve));
    ws.on('message', (data) => this.onMessage(data.toString()));
    ws.on('close', () => {
      this.failAll(new PiPedalError('PiPedal closed the connection.'));
      markClosed();
    });
    ws.on('error', (e) => {
      this.failAll(new PiPedalError(`PiPedal connection failed: ${e.message}`));
      markClosed();
    });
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

  /** PiPedal's MIDI learn: the next note or controller message from any MIDI input; null after the timeout. */
  listenForMidi(timeoutMs: number): Promise<{ status: number; data1: number } | null> {
    const handle = Math.floor(Math.random() * 1e9);
    return new Promise((resolve) => {
      const finish = (event: { status: number; data1: number } | null) => {
        clearTimeout(timer);
        unsubscribe();
        this.send('cancelListenForMidiEvent', handle);
        resolve(event);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      const unsubscribe = this.onNotification((message, body) => {
        if (message !== 'onNotifyMidiListener') return;
        const { clientHandle, cc0, cc1 } = body as { clientHandle: number; cc0: number; cc1: number };
        const kind = cc0 & 0xf0;
        if (clientHandle === handle && (kind === 0x80 || kind === 0x90 || kind === 0xb0)) finish({ status: cc0, data1: cc1 });
      });
      this.send('listenForMidiEvent', { handle });
    });
  }

  /**
   * PiPedal's level meters for running blocks (-2 is the pedalboard's input, -3 its output), about 29 updates a
   * second each. Resolves to a function that ends the subscriptions.
   */
  async watchVu(instanceIds: number[], onUpdate: (update: VuUpdate) => void): Promise<() => void> {
    const unsubscribe = this.onNotification((message, body) => {
      if (message === 'onVuUpdate') onUpdate(body as VuUpdate);
    });
    const handles: number[] = [];
    try {
      await this.request('hello');
      for (const id of instanceIds) handles.push(await this.request<number>('addVuSubscription', id));
    } catch (e) {
      unsubscribe();
      throw e;
    }
    return () => {
      unsubscribe();
      for (const handle of handles) this.send('removeVuSubscription', handle);
    };
  }

  close(): void {
    this.ws.close();
  }

  onNotification(listener: (message: string, body: unknown) => void): () => void {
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

export function* walk(items: PedalboardItem[]): Generator<PedalboardItem> {
  for (const item of items) {
    yield item;
    if (item.topChain) yield* walk(item.topChain);
    if (item.bottomChain) yield* walk(item.bottomChain);
  }
}

/** The amp: the last Neural Amp Modeler, since the Play preset's pedals before it can be captures too. */
function findNamPlugin(board: Pedalboard): PedalboardItem | undefined {
  return [...walk(board.items ?? [])].filter((item) => item.uri === NAM_PLUGIN_URI).at(-1);
}

/**
 * The Play preset's blocks: sample File Player → pedals → amp → effects → Cab IR → backing-track File Player → stream
 * tap, with a dry recorder in front while a guitar is recorded.
 */
export interface PlayLayout {
  recorder?: PedalboardItem;
  sample?: PedalboardItem;
  pre: PedalboardItem[];
  amp?: PedalboardItem;
  post: PedalboardItem[];
  cab?: PedalboardItem;
  backing?: PedalboardItem;
  /** T3K Stream tap, last, which copies the rig's output to Listen here. */
  tap?: PedalboardItem;
}

export function playLayout(board: Pedalboard): PlayLayout {
  const items = [...walk(board.items ?? [])].filter((item) => !item.topChain && !item.bottomChain);
  const amp = findNamPlugin(board);
  const at = amp ? items.indexOf(amp) : items.length;
  const isPlayer = (item: PedalboardItem) => item.uri === PLAYER_PLUGIN_URI;
  const sample = items.find((item, i) => isPlayer(item) && i < at && item.title !== BACKING_PLAYER_TITLE);
  const backing = items.find((item, i) => isPlayer(item) && item !== sample && (i > at || item.title === BACKING_PLAYER_TITLE));
  const cab = items.find((item, i) => item.uri === CAB_IR_URI && i > at);
  const recorder = items.find((item) => item.uri === RECORD_INPUT_URI);
  const tap = items.find((item) => item.uri === STREAM_TAP_URI);
  const stage = (item: PedalboardItem) => !isPlayer(item) && item !== cab && item !== recorder && item.uri !== STREAM_TAP_URI;
  return {
    recorder,
    sample,
    pre: items.filter((item, i) => i < at && stage(item)),
    amp,
    post: items.filter((item, i) => i > at && stage(item)),
    cab,
    backing,
    tap,
  };
}

/** What `PiPedalPreview.editPlay` hands over: the Play preset, loaded in PiPedal. */
export interface PlayContext {
  socket: PiPedalSocket;
  board: Pedalboard;
  /** Writes a capture into the preview folder (pruned, except for files the Play preset uses). */
  previewFile(key: string, name: string, data: Buffer): string;
  /** Names the amp's capture, as ▶ Rig does. */
  setAmpInfo(file: string, info: CaptureInfo): void;
}

/** Replaces the live pedalboard's blocks with `layout`'s and waits until PiPedal has them. */
export async function updatePlayBoard(socket: PiPedalSocket, board: Pedalboard, layout: PlayLayout): Promise<Pedalboard> {
  const items = playItems(layout);
  const wanted = items.map((item) => item.instanceId).join(',');
  socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: { ...board, items } });
  let updated = board;
  await waitUntil(async () => {
    updated = await socket.request<Pedalboard>('currentPedalboard');
    return [...walk(updated.items ?? [])].map((item) => item.instanceId).join(',') === wanted;
  }, `PiPedal didn't accept the "${PREVIEW_PRESET_NAME}" pedalboard.`);
  return updated;
}

/** Pedalboard items in Play order, without splits. */
export function playItems(layout: PlayLayout): PedalboardItem[] {
  const unsplit = ({ topChain: _top, bottomChain: _bottom, ...item }: PedalboardItem) => item;
  return [layout.recorder, layout.sample, ...layout.pre, layout.amp, ...layout.post, layout.cab, layout.backing, layout.tap]
    .filter((item): item is PedalboardItem => Boolean(item))
    .map(unsplit);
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

/** The first TooB File Player after the Neural Amp Modeler: backing tracks played there skip the capture. */
function findBackingPlayer(board: Pedalboard): PedalboardItem | undefined {
  let namSeen = false;
  for (const item of walk(board.items ?? [])) {
    if (item.uri === NAM_PLUGIN_URI) namSeen = true;
    else if (namSeen && item.uri === PLAYER_PLUGIN_URI) return item;
  }
  return undefined;
}

function controlValue(item: PedalboardItem, symbol: string, fallback: number): number {
  return item.controlValues?.find((c) => c.key === symbol)?.value ?? fallback;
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
  /** Set instead of toneId and modelId when the capture comes from the curated amp library. */
  curatedModelId?: string;
  /** A pedal capture, loaded into the Play preset's first pedal instead of the amp. */
  slot?: 'pedal';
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
  /** The File Player after the NAM, which mixes a backing track with the guitar. */
  backing?: BackingStatus | null;
  preview: PreviewInfo | null;
}

export interface BackingStatus {
  instanceId: number;
  enabled: boolean;
  /** The loaded track, as a path on the PiPedal machine. */
  file: string | null;
  /** TooB File Player's state port (see PlayerState); null when no file is loaded. */
  state: number | null;
  playing: boolean;
  /** Seconds. */
  position: number | null;
  duration: number | null;
  /** volFile (the track) and volIn (the guitar), in dB. */
  levels: Record<string, number>;
  /** MIDI notes or controllers bound to the play, pause and stop triggers. */
  midi: Record<BackingMidiAction, string | null>;
}

export type CaptureInfo = Omit<PreviewInfo, 'preset' | 'returnPreset'>;

/**
 * A readable name for a .nam file, with safeFilenameEncode undone; `preview` files also lose the "<model id> - "
 * prefix this app gives them.
 */
export function captureName(file: string, preview: boolean): string {
  let base = path.basename(file, path.extname(file));
  if (preview) base = base.replace(/^(?:\d+|c-[\w-]+) - /, '');
  try {
    return decodeURIComponent(base);
  } catch {
    return base;
  }
}

interface ActivePreview extends PreviewInfo {
  presetId: number;
  file: string;
  returnPresetId: number | null;
}

/**
 * Plays TONE3000 captures through PiPedal. PiPedal switches to a preset of its own ("TONE3000 Play": TooB File
 * Player, pedals, the amp's TooB Neural Amp Modeler, effects, TooB Cab IR and the backing-track File Player), the
 * capture is loaded into the amp, and Stop switches back to the preset that was loaded before, so the user's presets
 * are never edited.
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
      await this.load(String(request.modelId), cached.data, request.sample, {
        toneId: request.toneId,
        toneTitle: request.toneTitle.slice(0, 200),
        gear: request.gear.slice(0, 40),
        modelId: request.modelId,
        modelName: cached.name,
      });
      return this.statusUnlocked();
    });
  }

  /** Like `play`, for a capture from the curated amp library. */
  playCurated(
    model: { id: string; file: string; name: string; ampName: string; gear: string },
    sample?: string,
  ): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.load(`c-${model.id}`, fs.readFileSync(model.file), sample, {
        toneId: 0,
        toneTitle: model.ampName,
        gear: model.gear,
        modelId: 0,
        modelName: model.name,
        curatedModelId: model.id,
      });
      return this.statusUnlocked();
    });
  }

  private async load(
    key: string,
    data: Buffer,
    sample: string | undefined,
    info: Omit<PreviewInfo, 'preset' | 'returnPreset'>,
  ): Promise<void> {
    await this.withSocket(async (socket) => {
      const entered = await this.enterPreviewPreset(socket);
      let board = await this.previewBoard(socket);
      const file = this.writePreviewFile(key, info.modelName, data);
      if (info.gear === 'pedal') board = await this.loadPedal(socket, board, file);
      else await this.setModel(socket, findNamPlugin(board)!.instanceId, file);
      this.setActive({ ...info, ...(info.gear === 'pedal' ? { slot: 'pedal' as const } : {}), preset: PREVIEW_PRESET_NAME, file, ...entered });
      // The last amp capture is also a new recording's guitar amp.
      if (info.gear !== 'pedal') this.rememberCapture(file, info);
      this.prunePreviewFiles(board);
      if (sample) await this.startSample(socket, board, sample);
      else await this.stopSampleOn(socket, board);
    });
  }

  /** A pedal capture goes into the Play preset's first pedal before the amp, which is added if there is none. */
  private async loadPedal(socket: PiPedalSocket, board: Pedalboard, file: string): Promise<Pedalboard> {
    const layout = playLayout(board);
    let pedal = layout.pre.find((item) => item.uri === NAM_PLUGIN_URI);
    if (!pedal) {
      const plugins = await socket.request<PluginInfo[]>('plugins');
      const nextId = Math.max(board.nextInstanceId ?? 1, ...[...walk(board.items ?? [])].map((i) => i.instanceId + 1));
      pedal = newPluginItem(plugins, NAM_PLUGIN_URI, '', nextId);
      board = await updatePlayBoard(socket, { ...board, nextInstanceId: nextId + 1 }, { ...layout, pre: [pedal, ...layout.pre] });
    }
    await this.setModel(socket, pedal.instanceId, file);
    socket.send('saveCurrentPreset', null);
    return board;
  }

  /**
   * Runs `fn` on the Play preset, switching PiPedal to it first, and answers PiPedal's status afterwards. Changes
   * are saved to the preset.
   */
  editPlay(fn: (play: PlayContext) => Promise<void>): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        const board = await this.enterPreview(socket);
        await fn({
          socket,
          board,
          previewFile: (key, name, data) => this.writePreviewFile(key, name, data),
          setAmpInfo: (file, info) => {
            const active = this.active!;
            this.setActive({ ...info, preset: active.preset, returnPreset: active.returnPreset, presetId: active.presetId, returnPresetId: active.returnPresetId, file });
            this.rememberCapture(file, info);
          },
        });
        socket.send('saveCurrentPreset', null);
        this.prunePreviewFiles(await socket.request<Pedalboard>('currentPedalboard'));
      });
      return this.statusUnlocked();
    });
  }

  /** Runs `fn` with the Play preset's pedalboard while PiPedal has it loaded, otherwise with null. */
  readPlay<T>(fn: (socket: PiPedalSocket, board: Pedalboard | null, info: PreviewInfo | null) => Promise<T>): Promise<T> {
    return this.serialize(() =>
      this.withSocket(async (socket) => {
        const inPlay = await this.inPreview(socket);
        return fn(socket, inPlay ? await socket.request<Pedalboard>('currentPedalboard') : null, this.publicPreview());
      }),
    );
  }

  /** Switches PiPedal to the Play preset, keeping what it holds. */
  openPlay(): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket((socket) => this.enterPreview(socket));
      return this.statusUnlocked();
    });
  }

  /** Loads one of the presets in PiPedal's current bank, as choosing it in PiPedal would. */
  loadPreset(instanceId: number): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        const index = await socket.request<PresetIndex>('getPresets');
        const preset = index.presets.find((p) => p.instanceId === instanceId);
        if (!preset) throw new PiPedalError("That preset is no longer in PiPedal's current bank.");
        if (index.selectedInstanceId === instanceId) return;
        await leaveCurrentPreset(socket, index, `loading "${preset.name}"`);
        await selectPreset(socket, instanceId);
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
          await selectPreset(socket, active.returnPresetId);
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
   * Sets a control of the preview preset: the Neural Amp Modeler's input gain, output gain or noise gate, or the
   * backing-track player's levels. Without `commit` only the sound changes, as while a knob is dragged; a commit
   * also saves the preset, so the levels carry over to the next capture or track.
   */
  setControl(target: 'nam' | 'backing', symbol: string, value: number, commit: boolean): Promise<PiPedalStatus | null> {
    return this.serialize(async () => {
      const controls = target === 'backing' ? BACKING_CONTROLS : NAM_CONTROLS;
      const range = Object.hasOwn(controls, symbol) ? controls[symbol] : undefined;
      if (!range || !Number.isFinite(value)) throw new PiPedalError(`Unknown control "${symbol}".`);
      await this.withSocket(async (socket) => {
        if (!(await this.inPreview(socket))) {
          throw new PiPedalError(
            target === 'backing'
              ? 'Play a backing track first. The knobs adjust its player in PiPedal.'
              : `Press ▶ Rig on a model first. The knobs adjust the Neural Amp Modeler in PiPedal's "${PREVIEW_PRESET_NAME}" preset.`,
          );
        }
        const board = await socket.request<Pedalboard>('currentPedalboard');
        const item = target === 'backing' ? findBackingPlayer(board) : findNamPlugin(board);
        if (!item) throw new PiPedalError(`PiPedal's "${PREVIEW_PRESET_NAME}" preset is missing that plugin; play a capture or track again to restore it.`);
        const body = { clientId: -1, instanceId: item.instanceId, symbol, value: Math.min(range.max, Math.max(range.min, value)) };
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

  /**
   * Turns the Play preset's stream tap on, sending the rig's output to UDP `port` and muting PiPedal's output, or off.
   * These are previewControl changes, so a saved preset always has the tap off; a pedalboard reload turns it off too.
   * Adds the tap to a Play preset that lacks one.
   */
  setStreamTap(on: boolean, port: number): Promise<'on' | 'off' | 'no-play' | 'no-plugin'> {
    return this.serialize(() =>
      this.withSocket(async (socket) => {
        if (!(await this.inPreview(socket))) return 'no-play';
        let board = await socket.request<Pedalboard>('currentPedalboard');
        let tap = playLayout(board).tap;
        if (!tap) {
          if (!on) return 'off';
          const plugins = await socket.request<PluginInfo[]>('plugins');
          if (!plugins.some((p) => p.uri === STREAM_TAP_URI)) return 'no-plugin';
          const id = Math.max(board.nextInstanceId ?? 1, ...[...walk(board.items ?? [])].map((i) => i.instanceId + 1));
          const layout = { ...playLayout(board), tap: newPluginItem(plugins, STREAM_TAP_URI, STREAM_TAP_TITLE, id) };
          board = await updatePlayBoard(socket, { ...board, nextInstanceId: id + 1 }, layout);
          socket.send('saveCurrentPreset', null);
          tap = playLayout(board).tap!;
        }
        for (const [symbol, value] of [['udp_port', port], ['active', on ? 1 : 0], ['mute', on ? 1 : 0]] as const) {
          socket.send('previewControl', { clientId: -1, instanceId: tap.instanceId, symbol, value });
        }
        await socket.request('getPresets');
        return on ? 'on' : 'off';
      }),
    );
  }

  private async inPreview(socket: PiPedalSocket): Promise<boolean> {
    const index = await socket.request<PresetIndex>('getPresets');
    await this.adoptPlayPreset(socket, index);
    return this.active !== null && index.selectedInstanceId === this.active.presetId;
  }

  /** The Play preset chosen in PiPedal's own UI is as good as one this app opened, though Stop has nowhere to return. */
  private async adoptPlayPreset(socket: PiPedalSocket, index: PresetIndex): Promise<void> {
    if (this.active && index.selectedInstanceId === this.active.presetId) return;
    if (index.presets.find((p) => p.instanceId === index.selectedInstanceId)?.name !== PREVIEW_PRESET_NAME) return;
    const item = findNamPlugin(await socket.request<Pedalboard>('currentPedalboard'));
    const model = item ? this.pathProperty(item, NAM_MODEL_FILE_URI) : null;
    this.setActive({
      ...this.captureInfo(model),
      preset: PREVIEW_PRESET_NAME,
      returnPreset: null,
      presetId: index.selectedInstanceId,
      returnPresetId: null,
      file: model ?? '',
    });
  }

  /** Loads the preview preset, creating it the first time, and tells which preset Stop should return to. */
  private async enterPreviewPreset(
    socket: PiPedalSocket,
  ): Promise<{ presetId: number; returnPresetId: number | null; returnPreset: string | null }> {
    let index = await socket.request<PresetIndex>('getPresets');
    const old = index.presets.find((p) => p.name === OLD_PREVIEW_PRESET_NAME);
    if (old && !index.presets.some((p) => p.name === PREVIEW_PRESET_NAME)) {
      await socket.request('renamePresetItem', { clientId: -1, instanceId: old.instanceId, name: PREVIEW_PRESET_NAME });
      index = await socket.request<PresetIndex>('getPresets');
    }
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
    await leaveCurrentPreset(socket, index, `▶ Rig switches to the "${PREVIEW_PRESET_NAME}" preset`);
    const presetId = existing?.instanceId ?? (await this.createPreviewPreset(socket, index));
    await selectPreset(socket, presetId);
    return { presetId, returnPresetId: index.selectedInstanceId, returnPreset: current?.name ?? null };
  }

  /**
   * Saves a new preset holding only File Player → NAM in the current bank. The live pedalboard is replaced first,
   * which is safe because the loaded preset has no unsaved changes and is reloaded from disk on return.
   */
  private async createPreviewPreset(socket: PiPedalSocket, index: PresetIndex): Promise<number> {
    socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: await this.buildPreviewBoard(socket) });
    await waitUntil(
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

  /**
   * The loaded Play preset's pedalboard, rebuilt if its sample File Player → amp → Cab IR → backing-track File Player
   * chain was changed. Blocks that are still there, pedals and effects included, keep their settings and MIDI bindings.
   */
  private async previewBoard(socket: PiPedalSocket): Promise<Pedalboard> {
    let board = await socket.request<Pedalboard>('currentPedalboard');
    const complete = (b: Pedalboard) => {
      const layout = playLayout(b);
      return Boolean(layout.sample && layout.amp && layout.cab && layout.backing);
    };
    if (!complete(board)) {
      socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: await this.buildPreviewBoard(socket, board) });
      await waitUntil(async () => {
        board = await socket.request<Pedalboard>('currentPedalboard');
        return complete(board);
      }, `PiPedal did not accept the "${PREVIEW_PRESET_NAME}" pedalboard.`);
      socket.send('saveCurrentPreset', null);
    }
    for (const item of [findPlayer(board)!.item, findNamPlugin(board)!, findBackingPlayer(board)!]) {
      if (item.isEnabled === false) socket.send('setPedalboardItemEnable', { clientId: -1, instanceId: item.instanceId, enabled: true });
    }
    return board;
  }

  /**
   * Sample File Player → pedals → amp → effects → Cab IR → backing-track File Player, reusing the blocks of
   * `existing`. A new Cab IR starts bypassed: through a guitar amp's speaker, the speaker is the cabinet.
   */
  private async buildPreviewBoard(socket: PiPedalSocket, existing?: Pedalboard): Promise<unknown> {
    const plugins = await socket.request<PluginInfo[]>('plugins');
    let nextId = Math.max(existing?.nextInstanceId ?? 1, ...[...walk(existing?.items ?? [])].map((i) => i.instanceId + 1));
    const fresh = (uri: string, title: string) => newPluginItem(plugins, uri, title, nextId++);
    const layout = existing ? playLayout(existing) : { pre: [], post: [] };
    const players = existing ? [...walk(existing.items ?? [])].filter((i) => i.uri === PLAYER_PLUGIN_URI) : [];
    const sample = layout.sample ?? players.find((i) => i.title !== BACKING_PLAYER_TITLE) ?? fresh(PLAYER_PLUGIN_URI, SAMPLE_PLAYER_TITLE);
    const backing = layout.backing ?? players.find((i) => i !== sample) ?? fresh(PLAYER_PLUGIN_URI, BACKING_PLAYER_TITLE);
    const amp = layout.amp ?? fresh(NAM_PLUGIN_URI, '');
    const cab = layout.cab ?? { ...fresh(CAB_IR_URI, ''), isEnabled: false };
    const tap = layout.tap ?? (plugins.some((p) => p.uri === STREAM_TAP_URI) ? fresh(STREAM_TAP_URI, STREAM_TAP_TITLE) : undefined);
    return {
      ...(existing ?? { input_volume_db: 0, output_volume_db: 0, snapshots: [], selectedSnapshot: -1 }),
      name: PREVIEW_PRESET_NAME,
      items: playItems({ ...layout, sample, amp, cab, backing: { ...backing, title: BACKING_PLAYER_TITLE }, tap }),
      nextInstanceId: nextId,
      selectedPlugin: amp.instanceId,
    };
  }

  private statusUnlocked(): Promise<PiPedalStatus> {
    return this.withSocket(async (socket) => {
      const index = await socket.request<PresetIndex>('getPresets');
      if (this.active && index.selectedInstanceId !== this.active.presetId) this.setActive(null);
      await this.adoptPlayPreset(socket, index);
      const board = await socket.request<Pedalboard>('currentPedalboard');
      const item = findNamPlugin(board);
      // A model loaded in PiPedal's own UI replaces the one this app loaded.
      const loaded = item ? this.pathProperty(item, NAM_MODEL_FILE_URI) : null;
      if (this.active && this.active.slot !== 'pedal' && loaded && loaded !== this.active.file) {
        const { preset, returnPreset, presetId, returnPresetId } = this.active;
        this.setActive({ ...this.captureInfo(loaded), preset, returnPreset, presetId, returnPresetId, file: loaded });
      }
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
        backing: this.active ? await this.backingStatus(socket, board) : null,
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
    await this.playFromStart(socket, player.item, await this.sampleFile(name));
  }

  /** Loads `file` into a File Player, or rewinds it if already loaded, and plays it from the start. */
  private async playFromStart(socket: PiPedalSocket, player: PedalboardItem, file: string): Promise<void> {
    const instanceId = player.instanceId;
    // Loading a file, or Stop, cues it paused at the start. Play toggles play/pause, so it is only sent once cued.
    if (this.pathProperty(player, PLAYER_FILE_URI) !== file) {
      await socket.request('setPatchProperty', { instanceId, propertyUri: PLAYER_FILE_URI, value: { otype_: 'Path', value: file } });
    } else {
      await this.trigger(socket, instanceId, 'stop');
    }
    await sleep(300);
    await this.playWhenCued(socket, instanceId);
  }

  private async playWhenCued(socket: PiPedalSocket, instanceId: number): Promise<void> {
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
      "TooB File Player couldn't load the track. It decodes audio files with ffmpeg; install it on the PiPedal machine with: sudo apt install ffmpeg",
    );
  }

  private playerStuckError(): PiPedalError {
    return new PiPedalError(
      'TooB File Player never finished loading the track. Its loader thread needs permission to raise its priority: add LimitNICE=-20 to the pipedald service (see README) and restart PiPedal.',
    );
  }

  /** The preview preset's pedalboard, switching to the preset first (keeping its capture) if another one is loaded. */
  private async enterPreview(socket: PiPedalSocket): Promise<Pedalboard> {
    if (await this.inPreview(socket)) return this.previewBoard(socket);
    const entered = await this.enterPreviewPreset(socket);
    const board = await this.previewBoard(socket);
    const model = this.pathProperty(findNamPlugin(board)!, NAM_MODEL_FILE_URI);
    this.setActive({ ...this.captureInfo(model), preset: PREVIEW_PRESET_NAME, file: model ?? '', ...entered });
    return board;
  }

  /** Plays a backing track from the start in the preview preset's File Player after the NAM, mixed with the guitar. */
  playBacking(file: string): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        const board = await this.enterPreview(socket);
        await this.playFromStart(socket, findBackingPlayer(board)!, file);
      });
      return this.statusUnlocked();
    });
  }

  /** Play (resume), pause, stop (back to the start, paused), restart, or seek to `position` seconds. */
  backingTransport(action: BackingTransport, position?: number): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        const player = await this.loadedBackingPlayer(socket);
        const id = player.instanceId;
        if (action === 'seek') {
          if (position === undefined || !Number.isFinite(position) || position < 0) throw new PiPedalError('Invalid position.');
          await socket.request('setPatchProperty', { instanceId: id, propertyUri: PLAYER_SEEK_URI, value: position });
        } else if (action === 'restart') {
          await this.trigger(socket, id, 'stop');
          await sleep(300);
          await this.playWhenCued(socket, id);
        } else if (action === 'play') {
          // Play toggles, so it is only sent when the track isn't already playing.
          const state = await socket.readOutputPort(id, 'state');
          if (state !== PlayerState.Playing && state !== PlayerState.CuePlayingThenPlay) await this.trigger(socket, id, 'play');
        } else {
          await this.trigger(socket, id, action);
        }
      });
      return this.statusUnlocked();
    });
  }

  /**
   * MIDI learn: waits for the next note or controller message and binds it to the backing-track player's play
   * (play/pause), pause or stop trigger. The binding is saved in the preview preset, so PiPedal handles the
   * footswitch on its own.
   */
  learnBackingMidi(action: BackingMidiAction): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        await this.loadedBackingPlayer(socket);
        const event = await socket.listenForMidi(MIDI_LEARN_MS);
        if (!event) {
          throw new PiPedalError(
            `No MIDI message arrived within ${MIDI_LEARN_MS / 1000} seconds. Check that your controller is selected under Settings → MIDI Input in PiPedal.`,
          );
        }
        const isNote = (event.status & 0xf0) !== 0xb0;
        const binding: MidiBinding = {
          symbol: action,
          channel: -1,
          bindingType: isNote ? BINDING_TYPE_NOTE : BINDING_TYPE_CONTROL,
          note: isNote ? event.data1 : 72,
          control: isNote ? 1 : event.data1,
          minControlValue: 0,
          maxControlValue: 127,
          minValue: 0,
          maxValue: 1,
          rotaryScale: 1,
          linearControlType: 0,
          // Trigger on the rising edge: a note-on, or a controller crossing the middle.
          switchControlType: 0,
        };
        const sameInput = (b: MidiBinding) =>
          b.bindingType === binding.bindingType && (isNote ? b.note === binding.note : b.control === binding.control);
        await this.updateBackingBindings(socket, (bindings) => [...bindings.filter((b) => b.symbol !== action && !sameInput(b)), binding]);
      });
      return this.statusUnlocked();
    });
  }

  clearBackingMidi(action: BackingMidiAction): Promise<PiPedalStatus> {
    return this.serialize(async () => {
      await this.withSocket(async (socket) => {
        await this.loadedBackingPlayer(socket);
        await this.updateBackingBindings(socket, (bindings) => bindings.filter((b) => b.symbol !== action));
      });
      return this.statusUnlocked();
    });
  }

  /** The backing-track player, when the preview preset is loaded. */
  private async loadedBackingPlayer(socket: PiPedalSocket): Promise<PedalboardItem> {
    const player = (await this.inPreview(socket)) ? findBackingPlayer(await socket.request<Pedalboard>('currentPedalboard')) : undefined;
    if (!player) throw new PiPedalError(`Play a backing track first: it plays in PiPedal's "${PREVIEW_PRESET_NAME}" preset.`);
    return player;
  }

  private async updateBackingBindings(socket: PiPedalSocket, change: (bindings: MidiBinding[]) => MidiBinding[]): Promise<void> {
    const board = await socket.request<Pedalboard>('currentPedalboard');
    const player = findBackingPlayer(board)!;
    player.midiBindings = change((player.midiBindings ?? []).filter((b) => b.bindingType !== 0));
    const wanted = JSON.stringify(player.midiBindings);
    socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: board });
    await waitUntil(async () => {
      const updated = findBackingPlayer(await socket.request<Pedalboard>('currentPedalboard'));
      return JSON.stringify((updated?.midiBindings ?? []).filter((b) => b.bindingType !== 0)) === wanted;
    }, 'PiPedal did not accept the MIDI binding.');
    socket.send('saveCurrentPreset', null);
    await socket.request('getPresets');
  }

  private async backingStatus(socket: PiPedalSocket, board: Pedalboard): Promise<BackingStatus | null> {
    const player = findBackingPlayer(board);
    if (!player) return null;
    const file = this.pathProperty(player, PLAYER_FILE_URI);
    const [state, position, duration] = file
      ? await Promise.all(['state', 'position', 'duration'].map((key) => socket.readOutputPort(player.instanceId, key)))
      : [null, null, null];
    const midi = Object.fromEntries(
      BACKING_MIDI_ACTIONS.map((action) => {
        const binding = player.midiBindings?.find((b) => b.symbol === action && b.bindingType !== 0);
        return [action, binding ? midiBindingLabel(binding) : null];
      }),
    ) as Record<BackingMidiAction, string | null>;
    return {
      instanceId: player.instanceId,
      enabled: player.isEnabled !== false,
      file,
      state,
      playing: state === PlayerState.Playing || state === PlayerState.CuePlayingThenPlay,
      position,
      duration,
      levels: Object.fromEntries(Object.entries(BACKING_CONTROLS).map(([symbol, range]) => [symbol, controlValue(player, symbol, range.default)])),
      midi,
    };
  }

  /** TooB File Player's transport ports are triggers: they act on a 0 → 1 change. */
  private async trigger(socket: PiPedalSocket, instanceId: number, symbol: BackingMidiAction): Promise<void> {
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

  /** Where a recording of the player's guitar is kept, so it plays as a sample track. */
  guitarTrackFile(name: string): string {
    if (!GUITAR_TRACK_NAME.test(name)) throw new PiPedalError(`Unknown guitar recording "${name}".`);
    return path.join(this.sampleDir, `${name}.wav`);
  }

  /** Copies a TONE3000 DI clip into TooB File Player's folder, downloading it the first time. */
  private async sampleFile(name: string): Promise<string> {
    if (!SAMPLE_NAME.test(name) || name.includes('..')) throw new PiPedalError(`Unknown sample track "${name}".`);
    const file = path.join(this.sampleDir, `${name}.wav`);
    if (fs.existsSync(file)) return file;
    if (GUITAR_TRACK_NAME.test(name)) throw new PiPedalError("That guitar recording isn't there any more. Record it again under Your guitars in Play.");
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

  private writePreviewFile(key: string, name: string, data: Buffer): string {
    fs.mkdirSync(this.previewDir, { recursive: true, mode: 0o775 });
    const file = path.join(this.previewDir, `${key} - ${safeFilenameEncode(name).slice(0, 120)}.nam`);
    if (!fs.existsSync(file)) {
      const part = `${file}.part`;
      fs.writeFileSync(part, data, { mode: 0o664 });
      fs.renameSync(part, file);
    }
    fs.utimesSync(file, new Date(), new Date());
    return file;
  }

  /** Keeps the newest preview files, and those the Play preset's pedals and amp use. */
  private prunePreviewFiles(board: Pedalboard): void {
    const used = new Set([this.active?.file, ...[...walk(board.items ?? [])].map((item) => this.pathProperty(item, NAM_MODEL_FILE_URI))]);
    try {
      const files = fs
        .readdirSync(this.previewDir)
        .filter((f) => f.endsWith('.nam'))
        .map((f) => path.join(this.previewDir, f))
        .filter((f) => !used.has(f))
        .map((f) => ({ f, mtime: fs.statSync(f).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const { f } of files.slice(MAX_PREVIEW_FILES - 1)) fs.rmSync(f, { force: true });
    } catch {
      // Pruning is best effort.
    }
  }

  /** The capture this app last loaded, kept after Stop so it can be named again when the preview preset comes back. */
  private get lastCaptureFile(): string {
    return path.join(this.config.dataDir, 'pipedal-last-capture.json');
  }

  private rememberCapture(file: string, info: CaptureInfo): void {
    try {
      fs.writeFileSync(this.lastCaptureFile, JSON.stringify({ file, info }));
    } catch {
      // Without it, the capture is named from its file.
    }
  }

  /** The capture this app last loaded for a preview, while its file is still there. */
  lastCapture(): { file: string; info: CaptureInfo } | null {
    try {
      const last = JSON.parse(fs.readFileSync(this.lastCaptureFile, 'utf8')) as { file: string; info: CaptureInfo };
      return fs.existsSync(last.file) ? last : null;
    } catch {
      return null;
    }
  }

  /** What is known about a capture file in the preview preset's Neural Amp Modeler. */
  private captureInfo(file: string | null): CaptureInfo {
    if (file) {
      try {
        const last = JSON.parse(fs.readFileSync(this.lastCaptureFile, 'utf8')) as { file: string; info: CaptureInfo };
        if (last.file === file) return last.info;
      } catch {
        // Fall back to the file name.
      }
    }
    return { toneId: 0, toneTitle: '', gear: '', modelId: 0, modelName: file ? captureName(file, path.dirname(file) === this.previewDir) : 'no capture loaded yet' };
  }

  private publicPreview(): PreviewInfo | null {
    if (!this.active) return null;
    const { toneId, toneTitle, gear, modelId, modelName, curatedModelId, slot, preset, returnPreset } = this.active;
    return { toneId, toneTitle, gear, modelId, modelName, curatedModelId, slot, preset, returnPreset };
  }

  /** What is known about a capture file in the Play preset. */
  captureInfoFor(file: string): CaptureInfo {
    if (this.active && this.active.file === file) return this.active;
    return this.captureInfo(file);
  }

  /**
   * Watches a block's levels (`input`, or PiPedal's input) and the pedalboard's output on a socket of its own, outside
   * the queue since it stays open. `onEnd` runs once if PiPedal closes the connection; the returned function stops.
   */
  async openMeters(input: number, onUpdate: (update: VuUpdate) => void, onEnd: (e: Error) => void): Promise<() => void> {
    const socket = await PiPedalSocket.open(this.config.pipedalUrl);
    let stopped = false;
    void socket.closed.then(() => {
      if (!stopped) onEnd(new PiPedalError('PiPedal closed the connection.'));
    });
    try {
      const unwatch = await socket.watchVu([input, PIPEDAL_OUTPUT_METER], onUpdate);
      return () => {
        stopped = true;
        unwatch();
        socket.close();
      };
    } catch (e) {
      stopped = true;
      socket.close();
      throw e;
    }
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
