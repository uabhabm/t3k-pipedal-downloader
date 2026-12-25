import fs from 'node:fs';
import path from 'node:path';
import { run, type BackingLibrary } from './backing.js';
import type { AppConfig } from './config.js';
import {
  NAM_CONTROLS,
  NAM_MODEL_FILE_URI,
  NAM_PLUGIN_URI,
  PLAYER_FILE_URI,
  PLAYER_PLUGIN_URI,
  PiPedalError,
  PiPedalSocket,
  PlayerState,
  RECORD_INPUT_FILE_URI,
  RECORD_INPUT_URI,
  RECORD_PRESET_NAME,
  leaveCurrentPreset,
  newPluginItem,
  selectPreset,
  sleep,
  waitUntil,
  walk,
  type Pedalboard,
  type PedalboardItem,
  type PluginInfo,
  type PresetIndex,
} from './pipedal.js';
import { PLAY_BOARD_ID, type RecordBoard } from './play.js';

/** Where a guitar's pedalboard comes from: the Play rig ("play") or a saved pedalboard. */
export interface RecordBoards {
  recordBoard(id: string): RecordBoard | null;
}

const RECORDER_URI = RECORD_INPUT_URI;
const RECORDER_FILE_URI = RECORD_INPUT_FILE_URI;
const SPLIT_URI = 'uri://two-play/pipedal/pedalboard#Split';
/** The split's L/R mode: both lanes get the (mono) guitar, each with its own level and pan. */
const SPLIT_LR = 2;
const RECORDER_TITLE = 'Dry recorder';
const GUITAR_TITLES = ['Guitar 1', 'Guitar 2'] as const;
const AMP_TITLES = ['Guitar 1 amp', 'Guitar 2 amp'] as const;
const BACKING_TITLE = 'Backing track';
/** TooB File Player's -INF. */
const PLAYER_MUTED_DB = -40;
/** The split's -INF. */
const SPLIT_MUTED_DB = -60;
const GUITAR_LEVEL = { min: -40, max: 12 };
const BACKING_LEVEL = { min: -40, max: 30 };
/** TooB Record Input's "WAV (float32)" format, so a hot take can't clip in the file. */
const RECORDER_FORMAT_FLOAT_WAV = 1;
const SAMPLE_RATE = 48_000;
/** Fades at the edges of a punched-in take, so the splice doesn't click. */
const FADE_S = 0.004;
const MIN_TAKE_S = 0.05;
/** File name parts of the cut copies, in the order of `passFiles`. */
const PASS_ROLES = ['guitar1', 'guitar2', 'backing'];
/** Converter delay of a USB audio interface, on top of PiPedal's buffers. */
const CONVERTER_LATENCY_MS = 1.5;
const MIDI_LEARN_MS = 15_000;
/** A momentary footswitch sends 0 when released; a latching one sends nothing until pressed again. */
const MIDI_RELEASE_MS = 1_500;
const MIDI_DEBOUNCE_MS = 250;
const MIDI_RECONNECT_MS = 5_000;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** What the footswitches do: the three buttons of ToneGrid's RECORD page. */
export const RECORD_MIDI_ACTIONS = ['playPause', 'record', 'guitar'] as const;
export type RecordMidiAction = (typeof RECORD_MIDI_ACTIONS)[number];
export type GuitarIndex = 0 | 1;
export type MixTarget = 'guitar1' | 'guitar2' | 'backing';

export interface RecordTake {
  start: number;
  end: number;
}

interface GuitarState {
  /** The dry track: a mono FLAC as long as the backing track, silent where nothing was recorded. */
  file: string;
  /** The pedalboard the guitar plays through: "play" or a saved pedalboard's id. */
  board: string;
  /** The pedalboard's blocks as last put into the record preset, to see when they change. */
  applied: string | null;
  takes: RecordTake[];
  /** dB after the amp: the split's volL (Guitar 1) or volR (Guitar 2). */
  level: number;
  muted: boolean;
  /** The track before the last take, clear or undo; undo swaps it back. */
  undo: { file: string; takes: RecordTake[] } | null;
}

interface Session {
  backingTrackId: string;
  backingTitle: string;
  backingFile: string;
  duration: number;
  /** Where Play and Record start, in seconds. */
  cursor: number;
  armed: GuitarIndex;
  guitars: [GuitarState, GuitarState];
  backingLevel: number;
  /** Null uses the latency of PiPedal's audio settings. */
  latencyMs: number | null;
  /** Stopping returns to the cursor, so the take can be heard again with one press. */
  returnToCursor: boolean;
  fileSeq: number;
}

interface PresetState {
  presetId: number;
  returnPresetId: number | null;
  returnPreset: string | null;
}

interface MidiTrigger {
  kind: 'note' | 'cc';
  channel: number;
  number: number;
  /** Acts only on the press (value > 0); otherwise every message is a press, as from a latching switch. */
  momentary: boolean;
}

interface MidiEvent {
  status: number;
  data1: number;
  data2: number;
}

interface Punch {
  guitar: GuitarIndex;
  start: number;
  end: number;
}

/**
 * A run of the transport. TooB Record Input captures the dry guitar for the whole run, started in the same burst
 * of messages as the players so the capture lines up with them; Record only marks which parts (punches) are kept.
 */
interface Pass {
  start: number;
  startedAt: number;
  punches: Punch[];
  open: Punch | null;
  recorderFile: string | null;
  endTimer: NodeJS.Timeout;
}

interface Rig {
  recorder: PedalboardItem;
  split: PedalboardItem;
  players: [PedalboardItem, PedalboardItem];
  /** Each guitar's amp: the last Neural Amp Modeler of its lane. */
  nams: [PedalboardItem, PedalboardItem];
  /** Each guitar's pedalboard blocks, after its player. */
  lanes: [PedalboardItem[], PedalboardItem[]];
  backing: PedalboardItem;
}

export interface RecordGuitarStatus {
  /** Null when the pedalboard is gone (or PiPedal hasn't saved the Play preset yet). */
  board: { id: string; name: string; amp: RecordBoard['amp']; stages: string[] } | null;
  takes: RecordTake[];
  level: number;
  muted: boolean;
  canUndo: boolean;
}

export interface RecordStatus {
  reachable: boolean;
  error?: string;
  /** PiPedal has the record preset loaded. */
  active: boolean;
  preset: string | null;
  presetChanged: boolean;
  recordPreset: string;
  returnPreset: string | null;
  session: {
    backingTrackId: string;
    backingTitle: string;
    duration: number;
    cursor: number;
    armed: GuitarIndex;
    guitars: [RecordGuitarStatus, RecordGuitarStatus];
    backingLevel: number;
    latencyMs: number | null;
    returnToCursor: boolean;
  } | null;
  playing: boolean;
  recording: boolean;
  /** Seconds; the cursor while stopped. */
  position: number;
  punchStart: number | null;
  /** A take is being saved into its track. */
  processing: boolean;
  /** The armed guitar's Neural Amp Modeler levels. */
  namControls: Record<string, number> | null;
  midi: Record<RecordMidiAction, string | null>;
  midiConnected: boolean;
  learning: RecordMidiAction | null;
  lastMidi: { action: RecordMidiAction; at: number } | null;
  latencyDefaultMs: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The cursor stays on whole seconds, so each cursor position needs one set of cut copies. */
function cursorAt(seconds: number, duration: number): number {
  return Math.floor(clamp(seconds, 0, Math.max(0, duration - 1)));
}

function controlValue(item: PedalboardItem, key: string): number | undefined {
  return item.controlValues?.find((c) => c.key === key)?.value;
}

/** Strips a reused block's split chains, which only split items have. */
function unsplit({ topChain: _top, bottomChain: _bottom, ...item }: PedalboardItem): PedalboardItem {
  return item;
}

/** The record preset's blocks; other blocks the user adds (a cab after an amp, effects at the end) are kept. */
function findRig(board: Pedalboard): Rig | null {
  const items = board.items ?? [];
  const recorder = items[0]?.uri === RECORDER_URI ? items[0] : undefined;
  const splitIndex = items.findIndex((i) => i.uri === SPLIT_URI);
  const split = splitIndex >= 0 ? items[splitIndex] : undefined;
  const backing = items.slice(splitIndex + 1).find((i) => i.uri === PLAYER_PLUGIN_URI);
  const lane = (chain: PedalboardItem[] | undefined) => {
    const player = chain?.[0]?.uri === PLAYER_PLUGIN_URI ? chain[0] : undefined;
    const nam = chain ? [...chain].reverse().find((i) => i.uri === NAM_PLUGIN_URI) : undefined;
    return player && nam ? { player, nam, blocks: chain!.slice(1) } : null;
  };
  const top = lane(split?.topChain);
  const bottom = lane(split?.bottomChain);
  if (!recorder || !split || !backing || !top || !bottom) return null;
  return { recorder, split, players: [top.player, bottom.player], nams: [top.nam, bottom.nam], lanes: [top.blocks, bottom.blocks], backing };
}

function mergeTakes(takes: RecordTake[], added: RecordTake[]): RecordTake[] {
  const sorted = [...takes, ...added].sort((a, b) => a.start - b.start);
  const merged: RecordTake[] = [];
  for (const take of sorted) {
    const last = merged.at(-1);
    if (last && take.start <= last.end + 0.01) last.end = Math.max(last.end, take.end);
    else merged.push({ ...take });
  }
  return merged;
}

function isNoteOn(e: MidiEvent): boolean {
  return (e.status & 0xf0) === 0x90 && e.data2 > 0;
}

function isControl(e: MidiEvent): boolean {
  return (e.status & 0xf0) === 0xb0;
}

function triggerLabel(t: MidiTrigger | undefined): string | null {
  if (!t) return null;
  const channel = ` · ch ${t.channel + 1}`;
  if (t.kind === 'note') return `Note ${t.number} (${NOTE_NAMES[t.number % 12]}${Math.floor(t.number / 12) - 1})${channel}`;
  return `CC ${t.number}${channel}${t.momentary ? '' : ' · latching'}`;
}

function matches(t: MidiTrigger | undefined, e: MidiEvent): boolean {
  if (!t || (e.status & 0x0f) !== t.channel || e.data1 !== t.number) return false;
  if (t.kind === 'note') return isNoteOn(e);
  return isControl(e) && (!t.momentary || e.data2 > 0);
}

/**
 * Two-guitar recording over a backing track in PiPedal, like ToneGrid's RECORD page, built from PiPedal's own blocks:
 * TooB Record Input (the dry guitar) → split [Guitar 1 File Player → NAM | Guitar 2 File Player → NAM] → backing
 * File Player. Takes are recorded dry and spliced into each guitar's dry track, which plays back through that
 * guitar's amp, so both tones stay editable. MIDI footswitches drive Play/Pause, Record and the guitar switch.
 */
export class Recorder {
  private session: Session | null = null;
  private preset: PresetState | null = null;
  private pass: Pass | null = null;
  private processing = false;
  private queue: Promise<unknown> = Promise.resolve();
  private pendingOps = 0;
  private audioLatencyMs: number | null = null;
  private passCache: ({ key: string; name: string; file: Promise<string> } | null)[] = [null, null, null];
  private passSeq = Math.floor(Date.now() / 1000);

  private midiBindings: Partial<Record<RecordMidiAction, MidiTrigger>> = {};
  private midiSocket: PiPedalSocket | null = null;
  private midiWaiters = new Set<(e: MidiEvent) => void>();
  private learning: RecordMidiAction | null = null;
  private lastMidi: { action: RecordMidiAction; at: number } | null = null;
  private lastFired = new Map<RecordMidiAction, number>();

  constructor(
    private readonly config: AppConfig,
    private readonly backing: BackingLibrary,
    private readonly boards: RecordBoards,
  ) {
    try {
      const saved = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as { session: Session | null; preset: PresetState | null };
      this.session = saved.session;
      this.preset = saved.preset;
      for (const g of this.session?.guitars ?? []) {
        g.board ??= PLAY_BOARD_ID;
        g.applied ??= null;
      }
    } catch {
      // No recording yet.
    }
    try {
      this.midiBindings = JSON.parse(fs.readFileSync(this.midiFile, 'utf8')) as typeof this.midiBindings;
    } catch {
      this.midiBindings = {};
    }
  }

  private get stateFile(): string {
    return path.join(this.config.dataDir, 'record-session.json');
  }

  private get midiFile(): string {
    return path.join(this.config.dataDir, 'record-midi.json');
  }

  /** In TooB File Player's Tracks folder, hidden. */
  private get tracksDir(): string {
    return path.join(this.config.uploadsDir, 'shared', 'audio', 'Tracks', '.t3k-record');
  }

  private get ampDir(): string {
    return path.join(this.config.uploadsDir, this.config.namSubdir, '.t3k-record');
  }

  /** Where TooB Record Input saves its files (PiPedal's "audiorecording" upload folder). */
  private get recordingsDir(): string {
    return path.join(this.config.uploadsDir, 'shared', 'audio', 'Audio Recordings');
  }

  private get latencyDefaultMs(): number {
    return Math.round((this.audioLatencyMs ?? 10.7) + CONVERTER_LATENCY_MS);
  }

  private save(): void {
    try {
      fs.writeFileSync(this.stateFile, JSON.stringify({ session: this.session, preset: this.preset }));
    } catch (e) {
      console.warn(`Could not save the recording session: ${(e as Error).message}`);
    }
    this.preparePass();
  }

  // ---- Status -------------------------------------------------------------------------------------------------

  async status(): Promise<RecordStatus> {
    const s = this.session;
    const result: RecordStatus = {
      reachable: true,
      active: false,
      preset: null,
      presetChanged: false,
      recordPreset: RECORD_PRESET_NAME,
      returnPreset: this.preset?.returnPreset ?? null,
      session: s
        ? {
            backingTrackId: s.backingTrackId,
            backingTitle: this.backing.get(s.backingTrackId)?.title ?? s.backingTitle,
            duration: s.duration,
            cursor: s.cursor,
            armed: s.armed,
            guitars: s.guitars.map((g) => {
              const board = this.boards.recordBoard(g.board);
              return {
                board: board ? { id: board.id, name: board.name, amp: board.amp, stages: board.stages } : null,
                takes: g.takes,
                level: g.level,
                muted: g.muted,
                canUndo: g.undo !== null,
              };
            }) as [RecordGuitarStatus, RecordGuitarStatus],
            backingLevel: s.backingLevel,
            latencyMs: s.latencyMs,
            returnToCursor: s.returnToCursor,
          }
        : null,
      playing: this.pass !== null,
      recording: Boolean(this.pass?.open),
      position: this.position(),
      punchStart: this.pass?.open?.start ?? null,
      processing: this.processing,
      namControls: null,
      midi: Object.fromEntries(RECORD_MIDI_ACTIONS.map((a) => [a, triggerLabel(this.midiBindings[a])])) as Record<RecordMidiAction, string | null>,
      midiConnected: this.midiSocket !== null,
      learning: this.learning,
      lastMidi: this.lastMidi,
      latencyDefaultMs: this.latencyDefaultMs,
    };
    try {
      await this.withSocket(async (socket) => {
        const index = await socket.request<PresetIndex>('getPresets');
        const selected = index.presets.find((p) => p.instanceId === index.selectedInstanceId);
        result.preset = selected?.name ?? null;
        result.presetChanged = index.presetChanged;
        result.active = selected?.name === RECORD_PRESET_NAME;
        if (result.active && s) {
          const rig = findRig(await socket.request<Pedalboard>('currentPedalboard'));
          if (rig) {
            const nam = rig.nams[s.armed];
            result.namControls = Object.fromEntries(
              Object.entries(NAM_CONTROLS).map(([key, range]) => [key, controlValue(nam, key) ?? range.default]),
            );
          }
        }
      });
    } catch (e) {
      result.reachable = false;
      result.error = (e as Error).message;
    }
    // Another preset was loaded in PiPedal meanwhile: the transport stopped with it.
    if (!result.active && result.reachable && this.pass && this.pendingOps === 0) {
      clearTimeout(this.pass.endTimer);
      this.pass = null;
      result.playing = false;
      result.recording = false;
      result.position = this.position();
    }
    return result;
  }

  private position(): number {
    const s = this.session;
    if (!s) return 0;
    if (!this.pass) return s.cursor;
    return Math.min(s.duration, this.pass.start + (Date.now() - this.pass.startedAt) / 1000);
  }

  // ---- Session ------------------------------------------------------------------------------------------------

  /** Starts a new recording over a backing track, with empty guitar tracks, and switches PiPedal to the record preset. */
  start(trackId: string): Promise<RecordStatus> {
    return this.op(async () => {
      if (this.pass) throw new PiPedalError('Stop the transport first.');
      const file = this.backing.readyFile(trackId);
      const track = this.backing.get(trackId)!;
      const duration = await this.probeDuration(file);
      const previous = this.session;
      const fileSeq = (previous?.fileSeq ?? 0) + 1;
      fs.mkdirSync(this.tracksDir, { recursive: true, mode: 0o775 });
      const guitar = async (g: GuitarIndex): Promise<GuitarState> => ({
        file: await this.silentTrack(g, fileSeq, duration),
        board: previous?.guitars[g].board ?? PLAY_BOARD_ID,
        applied: null,
        takes: [],
        level: previous?.guitars[g].level ?? 0,
        muted: false,
        undo: null,
      });
      const guitars: [GuitarState, GuitarState] = [await guitar(0), await guitar(1)];
      this.session = {
        backingTrackId: trackId,
        backingTitle: track.title,
        backingFile: file,
        duration,
        cursor: 0,
        armed: 0,
        guitars,
        backingLevel: previous?.backingLevel ?? 0,
        latencyMs: previous?.latencyMs ?? null,
        returnToCursor: previous?.returnToCursor ?? true,
        fileSeq,
      };
      if (previous) this.removeUnusedFiles(previous);
      this.save();
      await this.withSocket((socket) => this.enter(socket));
    });
  }

  /** Switches PiPedal to the record preset with the current session. */
  open(): Promise<RecordStatus> {
    return this.op(async () => {
      if (!this.session) throw new PiPedalError('Pick a backing track to record over first.');
      await this.withSocket((socket) => this.enter(socket));
    });
  }

  /** Stops, and switches PiPedal back to the preset loaded before recording. */
  close(): Promise<RecordStatus> {
    return this.op(async () => {
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (rig && this.pass) await this.stopPass(socket, rig);
        const index = await socket.request<PresetIndex>('getPresets');
        const back = this.preset?.returnPresetId;
        if (rig && back !== null && back !== undefined && index.presets.some((p) => p.instanceId === back)) {
          await leaveCurrentPreset(socket, index, 'going back switches presets');
          await selectPreset(socket, back);
        }
      });
      this.preset = null;
      this.save();
    });
  }

  // ---- Transport ------------------------------------------------------------------------------------------------

  /** Plays from the cursor, or stops (saving a take that was being recorded). */
  playPause(): Promise<RecordStatus> {
    return this.transport(async (socket, rig) => {
      if (this.pass) await this.stopPass(socket, rig);
      else await this.startPass(socket, rig, false);
    });
  }

  /** Starts recording the armed guitar (from the cursor when stopped), or ends the take and keeps playing. */
  record(): Promise<RecordStatus> {
    return this.transport(async (socket, rig) => {
      const s = this.session!;
      const pass = this.pass;
      if (!pass) {
        await this.startPass(socket, rig, true);
      } else if (!pass.open) {
        const at = this.position();
        pass.open = { guitar: s.armed, start: at, end: at };
        this.setControl(socket, rig.players[s.armed], 'volFile', PLAYER_MUTED_DB);
      } else {
        this.closePunch(socket, rig, pass);
      }
    });
  }

  /** Arms the other guitar (or `guitar`): the live guitar plays through its amp, and Record records it. */
  selectGuitar(guitar?: GuitarIndex): Promise<RecordStatus> {
    return this.transport(async (socket, rig) => {
      const s = this.session!;
      const next = guitar ?? (s.armed === 0 ? 1 : 0);
      if (next === s.armed) return;
      if (this.pass?.open) this.closePunch(socket, rig, this.pass);
      s.armed = next;
      this.applyArmed(socket, rig);
      this.save();
    });
  }

  setCursor(position: number): Promise<RecordStatus> {
    return this.op(async () => {
      const s = this.requireSession();
      if (this.pass) throw new PiPedalError('Stop the transport first.');
      if (!Number.isFinite(position)) throw new PiPedalError('Invalid position.');
      s.cursor = cursorAt(position, s.duration);
      this.save();
    });
  }

  private transport(action: (socket: PiPedalSocket, rig: Rig) => Promise<void>): Promise<RecordStatus> {
    return this.op(async () => {
      this.requireSession();
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (!rig) throw new PiPedalError(`PiPedal isn't on the "${RECORD_PRESET_NAME}" preset. Press Open in PiPedal first.`);
        await action(socket, rig);
        await socket.request('getPresets');
      });
    });
  }

  private async startPass(socket: PiPedalSocket, rig: Rig, punch: boolean): Promise<void> {
    const s = this.session!;
    const at = cursorAt(s.cursor, s.duration);
    const players = [...rig.players, rig.backing];
    // TooB File Player plays from the start after any seek, so each player gets a file that starts at the cursor.
    const files = await this.passFiles(at);
    for (const [i, player] of players.entries()) await this.cueFromStart(socket, player, files[i]);
    for (const player of players) await this.waitUntilCuedAtStart(socket, player);
    this.removeOldPassFiles(files);

    if (punch) this.setControl(socket, rig.players[s.armed], 'volFile', PLAYER_MUTED_DB);
    const recorderFile = this.pathProperty(rig.recorder, RECORDER_FILE_URI);
    // One burst, so PiPedal starts the players and the recorder in the same audio cycle.
    const fire = (value: number) => {
      for (const player of players) socket.send('previewControl', { clientId: -1, instanceId: player.instanceId, symbol: 'play', value });
      socket.send('previewControl', { clientId: -1, instanceId: rig.recorder.instanceId, symbol: 'record', value });
    };
    fire(1);
    const startedAt = Date.now();
    await sleep(100);
    fire(0);
    this.pass = {
      start: at,
      startedAt,
      punches: [],
      open: punch ? { guitar: s.armed, start: at, end: at } : null,
      recorderFile,
      endTimer: setTimeout(() => void this.stopAtEnd(), (s.duration - at) * 1000 + 300),
    };
    const state = await this.waitForState(socket, rig.backing.instanceId, (st) => st === PlayerState.Playing || st === PlayerState.Error);
    if (state !== PlayerState.Playing) {
      await this.stopPass(socket, rig, false);
      throw new PiPedalError("The backing track didn't start in PiPedal.");
    }
    // A take is placed by the clock, so the backing track must really be playing from the cursor (its file's start).
    const played = await socket.readOutputPort(rig.backing.instanceId, 'position');
    const expected = (Date.now() - startedAt) / 1000;
    if (played !== null && Math.abs(played - expected) > 0.5) {
      console.warn(`Record: backing track at ${played.toFixed(2)} s of its file, expected ${expected.toFixed(2)} s`);
      await this.stopPass(socket, rig, false);
      throw new PiPedalError(`PiPedal didn't start the backing track at the cursor (${at} s), so nothing was recorded. Press Play again.`);
    }
  }

  /** Loads `file` into the player, which cues it from the start; a file already loaded is rewound with Stop. */
  private async cueFromStart(socket: PiPedalSocket, player: PedalboardItem, file: string): Promise<void> {
    if (this.pathProperty(player, PLAYER_FILE_URI) !== file) {
      await this.loadTrack(socket, player, file);
    } else {
      socket.send('previewControl', { clientId: -1, instanceId: player.instanceId, symbol: 'stop', value: 1 });
      await sleep(100);
      socket.send('previewControl', { clientId: -1, instanceId: player.instanceId, symbol: 'stop', value: 0 });
    }
    await sleep(150);
  }

  private async waitUntilCuedAtStart(socket: PiPedalSocket, player: PedalboardItem): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.waitUntilCued(socket, player);
      const position = await socket.readOutputPort(player.instanceId, 'position');
      if (position === null || position < 0.05) return;
      console.warn(`Record: "${player.title}" cued at ${position.toFixed(2)} s instead of its start; rewinding again`);
      await this.cueFromStart(socket, player, this.pathProperty(player, PLAYER_FILE_URI) ?? '');
    }
    throw new PiPedalError(`TooB File Player "${player.title}" didn't go back to the start of its file. Press Play again.`);
  }

  // ---- Pass files -------------------------------------------------------------------------------------------------

  /** Guitar 1, Guitar 2 and backing files that start at `at`: the tracks themselves at 0, otherwise cut copies. */
  private passFiles(at: number): Promise<string[]> {
    const s = this.session!;
    return Promise.all([s.guitars[0].file, s.guitars[1].file, s.backingFile].map((source, role) => this.passFile(role, source, at)));
  }

  private passFile(role: number, source: string, at: number): Promise<string> {
    if (at <= 0) return Promise.resolve(source);
    const key = `${source}@${at}`;
    const cached = this.passCache[role];
    if (cached?.key === key) return cached.file;
    const file = path.join(this.tracksDir, `pass-${++this.passSeq}-${PASS_ROLES[role]}.flac`);
    const promise = this.cutFrom(source, at, file);
    const entry = { key, name: file, file: promise };
    this.passCache[role] = entry;
    promise.catch(() => {
      if (this.passCache[role] === entry) this.passCache[role] = null;
    });
    return promise;
  }

  /** Prepares the files for the next Play in the background, so it starts without waiting for ffmpeg. */
  private preparePass(): void {
    const s = this.session;
    if (!s) return;
    void this.passFiles(cursorAt(s.cursor, s.duration)).catch((e) => console.warn(`Record: ${(e as Error).message}`));
  }

  private async cutFrom(source: string, at: number, file: string): Promise<string> {
    fs.mkdirSync(this.tracksDir, { recursive: true, mode: 0o775 });
    const part = `${file}.part`;
    await run(this.config.ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', String(at), '-i', source,
      '-c:a', 'flac', '-sample_fmt', 's32',
      '-f', 'flac', part,
    ]);
    fs.renameSync(part, file);
    fs.chmodSync(file, 0o664);
    return file;
  }

  /** Deletes cut copies that are neither loaded (`keep`) nor prepared for the next Play. */
  private removeOldPassFiles(keep: string[]): void {
    const wanted = new Set([...keep, ...this.passCache.map((c) => c?.name)]);
    try {
      for (const name of fs.readdirSync(this.tracksDir)) {
        const file = path.join(this.tracksDir, name);
        if (name.startsWith('pass-') && !wanted.has(file) && !name.endsWith('.part')) fs.rmSync(file, { force: true });
      }
    } catch {
      // Nothing to clean.
    }
  }

  private async stopPass(socket: PiPedalSocket, rig: Rig, keep = true): Promise<void> {
    const s = this.session!;
    const pass = this.pass!;
    clearTimeout(pass.endTimer);
    const players = [...rig.players, rig.backing];
    const fire = (value: number) => {
      for (const player of players) socket.send('previewControl', { clientId: -1, instanceId: player.instanceId, symbol: 'pause', value });
      socket.send('previewControl', { clientId: -1, instanceId: rig.recorder.instanceId, symbol: 'stop', value });
    };
    fire(1);
    const end = Math.min(s.duration, pass.start + (Date.now() - pass.startedAt) / 1000);
    await sleep(100);
    fire(0);
    if (pass.open) this.closePunch(socket, rig, pass, end);
    this.pass = null;
    if (!s.returnToCursor) s.cursor = cursorAt(end, s.duration);

    this.processing = true;
    try {
      const capture = await this.waitForRecording(socket, rig.recorder.instanceId, pass.recorderFile, pass.startedAt);
      try {
        const punches = keep ? pass.punches.filter((p) => p.end - p.start >= MIN_TAKE_S) : [];
        for (const guitar of [0, 1] as const) {
          const mine = punches.filter((p) => p.guitar === guitar);
          if (mine.length) await this.keepTakes(socket, rig, guitar, capture, mine, pass.start);
        }
      } finally {
        if (capture) fs.rmSync(capture, { force: true });
      }
    } finally {
      this.processing = false;
      this.save();
      socket.send('saveCurrentPreset', null);
    }
  }

  private closePunch(socket: PiPedalSocket, rig: Rig, pass: Pass, end = this.position()): void {
    const punch = pass.open!;
    punch.end = end;
    pass.punches.push(punch);
    pass.open = null;
    this.setControl(socket, rig.players[punch.guitar], 'volFile', 0);
  }

  /** At the end of the backing track the players stop by themselves; this saves the take. */
  private stopAtEnd(): void {
    void this.op(async () => {
      if (!this.pass) return;
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (rig && this.pass) await this.stopPass(socket, rig);
      });
    }).catch((e) => console.warn(`Recording: ${(e as Error).message}`));
  }

  /** The file TooB Record Input saved when it stopped, once it is complete. */
  private async waitForRecording(socket: PiPedalSocket, instanceId: number, previous: string | null, since: number): Promise<string | null> {
    let file: string | null = null;
    const deadline = Date.now() + 8000;
    while (!file && Date.now() < deadline) {
      const board = await socket.request<Pedalboard>('currentPedalboard');
      const item = [...walk(board.items ?? [])].find((i) => i.instanceId === instanceId);
      const current = item ? this.pathProperty(item, RECORDER_FILE_URI) : null;
      if (current && current !== previous && fs.existsSync(current)) file = current;
      else await sleep(200);
    }
    file ??= this.newestRecording(since);
    if (!file) return null;
    let size = -1;
    for (let i = 0; i < 25; i++) {
      const now = fs.statSync(file).size;
      if (now > 0 && now === size) break;
      size = now;
      await sleep(200);
    }
    return file;
  }

  private newestRecording(since: number): string | null {
    try {
      const newest = fs
        .readdirSync(this.recordingsDir)
        .filter((f) => f.startsWith('rec-'))
        .map((f) => ({ file: path.join(this.recordingsDir, f), mtime: fs.statSync(path.join(this.recordingsDir, f)).mtimeMs }))
        .filter((f) => f.mtime >= since - 2000)
        .sort((a, b) => b.mtime - a.mtime)[0];
      return newest?.file ?? null;
    } catch {
      return null;
    }
  }

  /** Splices the punched parts of a pass's capture into a guitar's dry track, and loads the new track. */
  private async keepTakes(
    socket: PiPedalSocket,
    rig: Rig,
    guitar: GuitarIndex,
    capture: string | null,
    punches: Punch[],
    passStart: number,
  ): Promise<void> {
    if (!capture) throw new PiPedalError("TooB Record Input didn't save the take. Check that PiPedal can write to its Audio Recordings folder.");
    const s = this.session!;
    const g = s.guitars[guitar];
    const target = this.trackFile(guitar, ++s.fileSeq);
    if (!(await this.splice(g.file, capture, punches, passStart, target))) {
      s.fileSeq--;
      throw new PiPedalError('The take was too short or missing from the recording, so the track is unchanged.');
    }
    this.replaceTrack(guitar, target, mergeTakes(g.takes, punches));
    await this.loadTrack(socket, rig.players[guitar], target);
  }

  /**
   * Builds the new track in one ffmpeg run: the old track up to each punch, the capture for the punch (shifted by the
   * round-trip latency, so the take lines up with what the player heard), then the old track again. Every part is
   * cut to an exact number of samples, so the track keeps its length and later parts stay in time.
   */
  private async splice(track: string, capture: string, punches: Punch[], passStart: number, target: string): Promise<boolean> {
    const latency = this.latencySeconds();
    const samples = (seconds: number) => Math.max(0, Math.round(seconds * SAMPLE_RATE));
    const captured = await this.probeSamples(capture);
    const parts: { input: 0 | 1; from: number; to: number | null }[] = [];
    let t = 0;
    for (const p of [...punches].sort((a, b) => a.start - b.start)) {
      const start = Math.max(samples(p.start), t);
      const end = samples(p.end);
      const offset = samples(p.start - passStart + latency) + (start - samples(p.start));
      if (end - start < samples(MIN_TAKE_S) || offset >= captured) continue;
      if (start > t) parts.push({ input: 0, from: t, to: start });
      parts.push({ input: 1, from: offset, to: offset + (end - start) });
      t = end;
    }
    if (!parts.length) return false;
    parts.push({ input: 0, from: t, to: null });

    const format = `aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}:channel_layouts=mono`;
    const fade = samples(FADE_S);
    const counts = [parts.filter((p) => p.input === 0).length, parts.filter((p) => p.input === 1).length];
    const used = [0, 0];
    const chains = [0, 1]
      .filter((input) => counts[input] > 0)
      .map((input) => `[${input}:a]${format},asplit=${counts[input]}${Array.from({ length: counts[input] }, (_, i) => `[i${input}_${i}]`).join('')}`);
    parts.forEach((part, k) => {
      const source = `[i${part.input}_${used[part.input]++}]`;
      const filters = [`atrim=start_sample=${part.from}${part.to === null ? '' : `:end_sample=${part.to}`}`, 'asetpts=PTS-STARTPTS'];
      if (part.to !== null) {
        const length = part.to - part.from;
        filters.push(`apad=whole_len=${length}`, `atrim=end_sample=${length}`);
        if (length > 4 * fade) {
          filters.push(`afade=t=in:ns=${fade}`, `afade=t=out:start_sample=${length - fade}:ns=${fade}`);
        }
      } else if (part.from > 0) {
        filters.push(`afade=t=in:ns=${fade}`);
      }
      chains.push(`${source}${filters.join(',')}[p${k}]`);
    });
    chains.push(`${parts.map((_, k) => `[p${k}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`);
    const part = `${target}.part`;
    await run(this.config.ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', track,
      '-i', capture,
      '-filter_complex', chains.join(';'),
      '-map', '[out]',
      '-c:a', 'flac', '-sample_fmt', 's32', '-ar', String(SAMPLE_RATE),
      '-f', 'flac', part,
    ]);
    fs.renameSync(part, target);
    fs.chmodSync(target, 0o664);
    return true;
  }

  // ---- Editing --------------------------------------------------------------------------------------------------

  /** Swaps a guitar's track with the one before its last take or clear; a second undo redoes it. */
  undo(guitar: GuitarIndex): Promise<RecordStatus> {
    return this.edit(guitar, async (g) => {
      if (!g.undo || !fs.existsSync(g.undo.file)) throw new PiPedalError('Nothing to undo.');
      const current = { file: g.file, takes: g.takes };
      g.file = g.undo.file;
      g.takes = g.undo.takes;
      g.undo = current;
    });
  }

  /** Empties a guitar's track; undo brings it back. */
  clear(guitar: GuitarIndex): Promise<RecordStatus> {
    return this.edit(guitar, async (g, s) => {
      this.replaceTrack(guitar, await this.silentTrack(guitar, ++s.fileSeq, s.duration), []);
    });
  }

  private edit(guitar: GuitarIndex, change: (g: GuitarState, s: Session) => Promise<void>): Promise<RecordStatus> {
    return this.op(async () => {
      const s = this.requireSession();
      if (this.pass) throw new PiPedalError('Stop the transport first.');
      await change(s.guitars[guitar], s);
      this.save();
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (rig) await this.loadTrack(socket, rig.players[guitar], s.guitars[guitar].file);
      });
    });
  }

  /** Makes a guitar play through the Play rig ("play") or a saved pedalboard. */
  setBoard(guitar: GuitarIndex, id: string): Promise<RecordStatus> {
    return this.op(async () => {
      const s = this.requireSession();
      if (this.pass) throw new PiPedalError('Stop the transport first.');
      if (!this.boards.recordBoard(id)) throw new PiPedalError('Pedalboard not found.');
      s.guitars[guitar].board = id;
      s.guitars[guitar].applied = null;
      this.save();
      await this.withSocket((socket) => this.activeRig(socket));
    });
  }

  /** A guitar's level and mute (after its amp), or the backing track's level. Only a commit is saved in the preset. */
  setMix(target: MixTarget, change: { level?: number; muted?: boolean }, commit: boolean): Promise<RecordStatus | null> {
    return this.op(async () => {
      const s = this.requireSession();
      if (target === 'backing') {
        if (change.level !== undefined && Number.isFinite(change.level)) s.backingLevel = clamp(change.level, BACKING_LEVEL.min, BACKING_LEVEL.max);
      } else {
        const g = s.guitars[target === 'guitar1' ? 0 : 1];
        if (change.level !== undefined && Number.isFinite(change.level)) g.level = clamp(change.level, GUITAR_LEVEL.min, GUITAR_LEVEL.max);
        if (change.muted !== undefined) g.muted = change.muted;
      }
      if (commit) this.save();
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (!rig) return;
        const [item, key, value] =
          target === 'backing'
            ? [rig.backing, 'volFile', s.backingLevel]
            : [rig.split, target === 'guitar1' ? 'volL' : 'volR', this.splitLevel(s.guitars[target === 'guitar1' ? 0 : 1])];
        if (commit) {
          this.setControl(socket, item, key, value);
          socket.send('saveCurrentPreset', null);
        } else {
          socket.send('previewControl', { clientId: -1, instanceId: item.instanceId, symbol: key, value });
        }
        await socket.request('getPresets');
      });
    }, commit);
  }

  /** The armed guitar's Neural Amp Modeler input gain, output gain or noise gate. */
  setNam(symbol: string, value: number, commit: boolean): Promise<RecordStatus | null> {
    return this.op(async () => {
      const s = this.requireSession();
      const range = Object.hasOwn(NAM_CONTROLS, symbol) ? NAM_CONTROLS[symbol] : undefined;
      if (!range || !Number.isFinite(value)) throw new PiPedalError(`Unknown control "${symbol}".`);
      await this.withSocket(async (socket) => {
        const rig = await this.activeRig(socket);
        if (!rig) throw new PiPedalError(`PiPedal isn't on the "${RECORD_PRESET_NAME}" preset.`);
        const body = { clientId: -1, instanceId: rig.nams[s.armed].instanceId, symbol, value: clamp(value, range.min, range.max) };
        if (commit) {
          socket.send('setControl', body);
          socket.send('saveCurrentPreset', null);
        } else {
          socket.send('previewControl', body);
        }
        await socket.request('getPresets');
      });
    }, commit);
  }

  settings(change: { latencyMs?: number | null; returnToCursor?: boolean }): Promise<RecordStatus> {
    return this.op(async () => {
      const s = this.requireSession();
      if (change.latencyMs === null) s.latencyMs = null;
      else if (change.latencyMs !== undefined && Number.isFinite(change.latencyMs)) s.latencyMs = clamp(Math.round(change.latencyMs * 10) / 10, 0, 250);
      if (change.returnToCursor !== undefined) s.returnToCursor = change.returnToCursor;
      this.save();
    });
  }

  /** A guitar's dry track, for re-amping elsewhere. */
  dryTrack(guitar: GuitarIndex): string {
    const file = this.requireSession().guitars[guitar].file;
    if (!fs.existsSync(file)) throw new PiPedalError('The track is missing.');
    return file;
  }

  // ---- MIDI footswitches ----------------------------------------------------------------------------------------

  /** Listens to PiPedal's MIDI input for the footswitches, reconnecting when PiPedal restarts. */
  startMidi(): void {
    void (async () => {
      for (;;) {
        try {
          const socket = await PiPedalSocket.open(this.config.pipedalUrl);
          const handle = Math.floor(Math.random() * 1e9);
          const unsubscribe = socket.onNotification((message, body) => {
            if (message !== 'onNotifyMidiListener') return;
            const { clientHandle, cc0, cc1, cc2 } = body as { clientHandle: number; cc0: number; cc1: number; cc2: number };
            if (clientHandle === handle) this.onMidi({ status: cc0, data1: cc1, data2: cc2 });
          });
          socket.send('listenForMidiEvent', { handle });
          this.midiSocket = socket;
          await socket.closed;
          unsubscribe();
        } catch {
          // PiPedal isn't running; try again.
        }
        this.midiSocket = null;
        await sleep(MIDI_RECONNECT_MS);
      }
    })();
  }

  private onMidi(e: MidiEvent): void {
    for (const waiter of this.midiWaiters) waiter(e);
    if (this.learning) return;
    const action = RECORD_MIDI_ACTIONS.find((a) => matches(this.midiBindings[a], e));
    if (!action) return;
    const now = Date.now();
    if (now - (this.lastFired.get(action) ?? 0) < MIDI_DEBOUNCE_MS) return;
    this.lastFired.set(action, now);
    void this.footswitch(action).catch((err) => console.warn(`Record footswitch: ${(err as Error).message}`));
  }

  /** Footswitches only act while PiPedal is on the record preset. */
  private async footswitch(action: RecordMidiAction): Promise<void> {
    if (!this.session) return;
    const active = await this.withSocket(async (socket) => {
      const index = await socket.request<PresetIndex>('getPresets');
      return index.presets.find((p) => p.instanceId === index.selectedInstanceId)?.name === RECORD_PRESET_NAME;
    });
    if (!active) return;
    this.lastMidi = { action, at: Date.now() };
    if (action === 'playPause') await this.playPause();
    else if (action === 'record') await this.record();
    else await this.selectGuitar();
  }

  private nextMidi(accept: (e: MidiEvent) => boolean, timeoutMs: number): Promise<MidiEvent | null> {
    return new Promise((resolve) => {
      const waiter = (e: MidiEvent) => {
        if (!accept(e)) return;
        finish(e);
      };
      const finish = (e: MidiEvent | null) => {
        clearTimeout(timer);
        this.midiWaiters.delete(waiter);
        resolve(e);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      this.midiWaiters.add(waiter);
    });
  }

  /** MIDI learn: binds the next note or controller to `action`, and tells a momentary switch from a latching one. */
  async learnMidi(action: RecordMidiAction): Promise<RecordStatus> {
    if (!this.midiSocket) throw new PiPedalError("Can't reach PiPedal to listen to its MIDI input.");
    if (this.learning) throw new PiPedalError('Already listening for a footswitch.');
    this.learning = action;
    try {
      const first = await this.nextMidi((e) => isNoteOn(e) || isControl(e), MIDI_LEARN_MS);
      if (!first) {
        throw new PiPedalError(
          `No MIDI note or controller arrived within ${MIDI_LEARN_MS / 1000} seconds. Check that your controller is selected under Settings → MIDI Input in PiPedal, and that the footswitch sends CC or notes, not only Program Change.`,
        );
      }
      const channel = first.status & 0x0f;
      let trigger: MidiTrigger;
      if (isNoteOn(first)) {
        trigger = { kind: 'note', channel, number: first.data1, momentary: true };
      } else {
        const release =
          first.data2 > 0
            ? await this.nextMidi((e) => isControl(e) && (e.status & 0x0f) === channel && e.data1 === first.data1 && e.data2 === 0, MIDI_RELEASE_MS)
            : null;
        trigger = { kind: 'cc', channel, number: first.data1, momentary: release !== null };
      }
      const same = (t: MidiTrigger | undefined) => t && t.kind === trigger.kind && t.channel === trigger.channel && t.number === trigger.number;
      for (const other of RECORD_MIDI_ACTIONS) if (same(this.midiBindings[other])) delete this.midiBindings[other];
      this.midiBindings[action] = trigger;
      this.saveMidi();
    } finally {
      this.learning = null;
    }
    return this.status();
  }

  clearMidi(action: RecordMidiAction): Promise<RecordStatus> {
    delete this.midiBindings[action];
    this.saveMidi();
    return this.status();
  }

  private saveMidi(): void {
    fs.writeFileSync(this.midiFile, JSON.stringify(this.midiBindings));
  }

  // ---- PiPedal --------------------------------------------------------------------------------------------------

  /** Loads the record preset (creating it the first time), remembering the preset to return to. */
  private async enter(socket: PiPedalSocket): Promise<void> {
    const index = await socket.request<PresetIndex>('getPresets');
    const existing = index.presets.find((p) => p.name === RECORD_PRESET_NAME);
    if (existing && index.selectedInstanceId === existing.instanceId) {
      if (this.preset?.presetId !== existing.instanceId) this.preset = { presetId: existing.instanceId, returnPresetId: null, returnPreset: null };
    } else {
      const current = index.presets.find((p) => p.instanceId === index.selectedInstanceId);
      await leaveCurrentPreset(socket, index, `recording switches to the "${RECORD_PRESET_NAME}" preset`);
      const presetId = existing?.instanceId ?? (await this.createPreset(socket, index));
      await selectPreset(socket, presetId);
      this.preset = { presetId, returnPresetId: index.selectedInstanceId, returnPreset: current?.name ?? null };
    }
    this.save();
    try {
      const audio = await socket.request<{ sampleRate: number; bufferSize: number; numberOfBuffers: number }>('getJackServerSettings');
      if (audio.sampleRate > 0) this.audioLatencyMs = (((audio.numberOfBuffers + 1) * audio.bufferSize) / audio.sampleRate) * 1000;
    } catch {
      // Keep the usual latency.
    }
    await this.syncRig(socket);
  }

  private async createPreset(socket: PiPedalSocket, index: PresetIndex): Promise<number> {
    for (const g of this.session?.guitars ?? []) g.applied = null;
    socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: await this.buildBoard(socket) });
    await waitUntil(
      async () => (await socket.request<Pedalboard>('currentPedalboard')).name === RECORD_PRESET_NAME,
      `PiPedal did not accept the "${RECORD_PRESET_NAME}" pedalboard.`,
    );
    const bank = await socket.request<{ selectedBank: number }>('getBankIndex');
    return socket.request<number>('saveCurrentPresetAs', {
      clientId: -1,
      bankInstanceId: bank.selectedBank,
      name: RECORD_PRESET_NAME,
      saveAfterInstanceId: index.presets.at(-1)?.instanceId ?? -1,
    });
  }

  /** Dry recorder → split [Guitar 1 player → amp | Guitar 2 player → amp] → backing player, reusing existing blocks. */
  private async buildBoard(socket: PiPedalSocket, existing?: Pedalboard): Promise<unknown> {
    const plugins = await socket.request<PluginInfo[]>('plugins');
    const old = existing ? [...walk(existing.items ?? [])] : [];
    let nextId = Math.max(existing?.nextInstanceId ?? 1, ...old.map((i) => i.instanceId + 1));
    const reuse = (uri: string, title: string) => {
      const item = old.find((i) => i.uri === uri && i.title === title);
      return item ? unsplit(item) : newPluginItem(plugins, uri, title, nextId++);
    };
    const recorder = reuse(RECORDER_URI, RECORDER_TITLE);
    const players = GUITAR_TITLES.map((title) => reuse(PLAYER_PLUGIN_URI, title));
    const backing = reuse(PLAYER_PLUGIN_URI, BACKING_TITLE);
    const s = this.session;
    const lanes = ([0, 1] as const).map((guitar) => {
      const source = s ? this.boardFor(s.guitars[guitar]) : null;
      return source?.items.length ? source.items.map((item) => this.laneItem(item, nextId++)) : [reuse(NAM_PLUGIN_URI, AMP_TITLES[guitar])];
    });
    const split = {
      ...newPluginItem([{ uri: SPLIT_URI, name: '', controls: [] }], SPLIT_URI, '', nextId++),
      controlValues: [
        { key: 'splitType', value: SPLIT_LR },
        { key: 'select', value: 0 },
        { key: 'mix', value: 0 },
        { key: 'panL', value: 0 },
        { key: 'volL', value: s ? this.splitLevel(s.guitars[0]) : 0 },
        { key: 'panR', value: 0 },
        { key: 'volR', value: s ? this.splitLevel(s.guitars[1]) : 0 },
      ],
      topChain: [players[0], ...lanes[0]],
      bottomChain: [players[1], ...lanes[1]],
    };
    return {
      ...(existing ?? { input_volume_db: 0, output_volume_db: 0, snapshots: [], selectedSnapshot: -1 }),
      name: RECORD_PRESET_NAME,
      items: [recorder, split, backing],
      nextInstanceId: nextId,
      selectedPlugin: recorder.instanceId,
    };
  }

  /** The record preset's blocks when it is loaded, rebuilt if they were changed. */
  private async activeRig(socket: PiPedalSocket): Promise<Rig | null> {
    const index = await socket.request<PresetIndex>('getPresets');
    const selected = index.presets.find((p) => p.instanceId === index.selectedInstanceId);
    return selected?.name === RECORD_PRESET_NAME ? this.syncRig(socket) : null;
  }

  /** A guitar's pedalboard, or the Play rig when that pedalboard was removed. */
  private boardFor(g: GuitarState): RecordBoard | null {
    return this.boards.recordBoard(g.board) ?? this.boards.recordBoard(PLAY_BOARD_ID);
  }

  private static signature(board: RecordBoard | null): string {
    return JSON.stringify(board?.items.map(({ instanceId: _id, ...item }) => item) ?? null);
  }

  /** Whether a guitar's lane no longer has its pedalboard's blocks. */
  private laneStale(g: GuitarState, lane: PedalboardItem[]): boolean {
    const source = this.boardFor(g);
    if (!source?.items.length) return false;
    return g.applied !== Recorder.signature(source) || lane.map((i) => i.uri).join() !== source.items.map((i) => i.uri).join();
  }

  /**
   * A copy of a pedalboard block for a lane. Files from the preview folder are pruned to what Play uses, so a lane
   * gets copies of its own.
   */
  private laneItem(item: PedalboardItem, instanceId: number): PedalboardItem {
    const copy: PedalboardItem = { ...structuredClone(item), instanceId };
    for (const property of Object.keys(copy.pathProperties ?? {})) {
      const file = this.pathProperty(copy, property);
      if (!file || !path.basename(path.dirname(file)).startsWith('.t3k-preview') || !fs.existsSync(file)) continue;
      const kept = path.join(this.ampDir, 'boards', path.basename(file));
      if (!fs.existsSync(kept)) {
        fs.mkdirSync(path.dirname(kept), { recursive: true, mode: 0o775 });
        fs.copyFileSync(file, kept);
        fs.chmodSync(kept, 0o664);
      }
      copy.pathProperties![property] = JSON.stringify({ otype_: 'Path', value: kept });
    }
    return copy;
  }

  /** Makes the loaded record preset match the session: blocks, files, pedalboards and levels. */
  private async syncRig(socket: PiPedalSocket): Promise<Rig> {
    let board = await socket.request<Pedalboard>('currentPedalboard');
    const current = findRig(board);
    const sess = this.session;
    const rebuild = !current || (sess !== null && !this.pass && ([0, 1] as const).some((g) => this.laneStale(sess.guitars[g], current.lanes[g])));
    if (rebuild) {
      const built = (await this.buildBoard(socket, board)) as Pedalboard;
      const ids = (b: Pedalboard) => [...walk(b.items ?? [])].map((i) => i.instanceId).join();
      const wanted = ids(built);
      socket.send('updateCurrentPedalboard', { clientId: -1, pedalboard: built });
      await waitUntil(async () => {
        board = await socket.request<Pedalboard>('currentPedalboard');
        return findRig(board) !== null && ids(board) === wanted;
      }, `PiPedal did not accept the "${RECORD_PRESET_NAME}" pedalboard.`);
      const lanes = findRig(board)!.lanes;
      for (const item of [...lanes[0], ...lanes[1]]) {
        for (const property of Object.keys(item.pathProperties ?? {})) {
          const file = this.pathProperty(item, property);
          if (file && fs.existsSync(file)) {
            await socket.request('setPatchProperty', { instanceId: item.instanceId, propertyUri: property, value: { otype_: 'Path', value: file } });
          }
        }
      }
      if (sess) {
        for (const g of sess.guitars) g.applied = Recorder.signature(this.boardFor(g));
        this.save();
      }
      socket.send('saveCurrentPreset', null);
    }
    const rig = findRig(board)!;
    for (const item of [rig.recorder, rig.split, ...rig.players, ...rig.nams, rig.backing]) {
      if (item.isEnabled === false) socket.send('setPedalboardItemEnable', { clientId: -1, instanceId: item.instanceId, enabled: true });
    }
    const s = this.session;
    if (!s) return rig;

    let changed = false;
    const want = (item: PedalboardItem, key: string, value: number) => {
      if (controlValue(item, key) !== value) {
        this.setControl(socket, item, key, value);
        changed = true;
      }
    };
    want(rig.recorder, 'fformat', RECORDER_FORMAT_FLOAT_WAV);
    want(rig.recorder, 'level', 0);
    want(rig.split, 'splitType', SPLIT_LR);
    want(rig.split, 'volL', this.splitLevel(s.guitars[0]));
    want(rig.split, 'volR', this.splitLevel(s.guitars[1]));
    for (const guitar of [0, 1] as const) {
      const player = rig.players[guitar];
      want(player, 'volIn', guitar === s.armed ? 0 : PLAYER_MUTED_DB);
      want(player, 'volFile', this.pass?.open?.guitar === guitar ? PLAYER_MUTED_DB : 0);
      const g = s.guitars[guitar];
      if (!fs.existsSync(g.file)) g.file = await this.silentTrack(guitar, ++s.fileSeq, s.duration);
      if (this.pathProperty(player, PLAYER_FILE_URI) !== g.file) await this.loadTrack(socket, player, g.file);
    }
    want(rig.backing, 'volIn', 0);
    want(rig.backing, 'volFile', s.backingLevel);
    if (this.pathProperty(rig.backing, PLAYER_FILE_URI) !== s.backingFile) await this.loadTrack(socket, rig.backing, s.backingFile);
    if (changed && !this.pass) socket.send('saveCurrentPreset', null);
    await socket.request('getPresets');
    return rig;
  }

  /** The armed guitar hears the live input; the other plays only its track. */
  private applyArmed(socket: PiPedalSocket, rig: Rig): void {
    const s = this.session!;
    for (const guitar of [0, 1] as const) this.setControl(socket, rig.players[guitar], 'volIn', guitar === s.armed ? 0 : PLAYER_MUTED_DB);
    if (!this.pass) socket.send('saveCurrentPreset', null);
  }

  private setControl(socket: PiPedalSocket, item: PedalboardItem, symbol: string, value: number): void {
    socket.send('setControl', { clientId: -1, instanceId: item.instanceId, symbol, value });
    const control = item.controlValues?.find((c) => c.key === symbol);
    if (control) control.value = value;
  }

  private splitLevel(g: GuitarState): number {
    return g.muted ? SPLIT_MUTED_DB : g.level;
  }

  private async loadTrack(socket: PiPedalSocket, player: PedalboardItem, file: string): Promise<void> {
    await socket.request('setPatchProperty', { instanceId: player.instanceId, propertyUri: PLAYER_FILE_URI, value: { otype_: 'Path', value: file } });
    player.pathProperties = { ...player.pathProperties, [PLAYER_FILE_URI]: JSON.stringify({ otype_: 'Path', value: file }) };
  }

  private async waitUntilCued(socket: PiPedalSocket, player: PedalboardItem): Promise<void> {
    const state = await this.waitForState(socket, player.instanceId, (st) => st === PlayerState.Paused || st === PlayerState.Error);
    if (state === PlayerState.Error) {
      throw new PiPedalError(`TooB File Player "${player.title}" couldn't load its file. It decodes audio with ffmpeg: sudo apt install ffmpeg`);
    }
    if (state === null) {
      throw new PiPedalError(
        `TooB File Player "${player.title}" never finished loading. Its loader thread needs permission to raise its priority: add LimitNICE=-20 to the pipedald service (see README) and restart PiPedal.`,
      );
    }
  }

  private async waitForState(socket: PiPedalSocket, instanceId: number, done: (state: number) => boolean): Promise<number | null> {
    const deadline = Date.now() + 6000;
    let state: number | null = null;
    while (Date.now() < deadline) {
      state = await socket.readOutputPort(instanceId, 'state');
      if (state !== null && done(state)) return state;
      await sleep(100);
    }
    return null;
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

  // ---- Files ----------------------------------------------------------------------------------------------------

  private latencySeconds(): number {
    return (this.session?.latencyMs ?? this.latencyDefaultMs) / 1000;
  }

  private trackFile(guitar: GuitarIndex, seq: number): string {
    return path.join(this.tracksDir, `guitar${guitar + 1}-${seq}.flac`);
  }

  private async silentTrack(guitar: GuitarIndex, seq: number, duration: number): Promise<string> {
    fs.mkdirSync(this.tracksDir, { recursive: true, mode: 0o775 });
    const file = this.trackFile(guitar, seq);
    const part = `${file}.part`;
    await run(this.config.ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=mono`,
      '-t', duration.toFixed(3),
      '-c:a', 'flac', '-sample_fmt', 's32',
      '-f', 'flac', part,
    ]);
    fs.renameSync(part, file);
    fs.chmodSync(file, 0o664);
    return file;
  }

  /** Makes `file` the guitar's track; the previous one becomes its undo, and the one before that is deleted. */
  private replaceTrack(guitar: GuitarIndex, file: string, takes: RecordTake[]): void {
    const g = this.session!.guitars[guitar];
    if (g.undo && g.undo.file !== file) fs.rmSync(g.undo.file, { force: true });
    g.undo = { file: g.file, takes: g.takes };
    g.file = file;
    g.takes = takes;
  }

  private removeUnusedFiles(old: Session): void {
    const keep = new Set(this.session?.guitars.map((g) => g.file) ?? []);
    for (const g of old.guitars) {
      // Sessions from before pedalboards kept a copy of the guitar's amp capture.
      const capture = (g as { capture?: { file: string } | null }).capture?.file;
      for (const file of [g.file, g.undo?.file, capture]) {
        if (file && !keep.has(file)) fs.rmSync(file, { force: true });
      }
    }
  }

  private get ffprobePath(): string {
    return path.join(path.dirname(this.config.ffmpegPath), path.basename(this.config.ffmpegPath).replace(/ffmpeg/i, 'ffprobe'));
  }

  /** The file's length in samples at the session rate. */
  private async probeSamples(file: string): Promise<number> {
    let samples = NaN;
    await run(this.ffprobePath, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration_ts,sample_rate', '-of', 'csv=p=0', file], (line) => {
      const [rate, ts] = line.trim().split(',').map(Number);
      if (rate > 0 && ts > 0) samples = Math.round((ts * SAMPLE_RATE) / rate);
    }, 30_000);
    if (!Number.isFinite(samples)) throw new PiPedalError("Couldn't read the recording's length.");
    return samples;
  }

  private async probeDuration(file: string): Promise<number> {
    const ffprobe = this.ffprobePath;
    let duration = NaN;
    await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], (line) => {
      if (line.trim()) duration = Number(line.trim());
    }, 30_000);
    if (!Number.isFinite(duration) || duration <= 0) throw new PiPedalError("Couldn't read the backing track's length.");
    return duration;
  }

  // ---- Plumbing -------------------------------------------------------------------------------------------------

  private requireSession(): Session {
    if (!this.session) throw new PiPedalError('Pick a backing track to record over first.');
    return this.session;
  }

  private op(fn: () => Promise<void>): Promise<RecordStatus>;
  private op(fn: () => Promise<void>, withStatus: boolean): Promise<RecordStatus | null>;
  private op(fn: () => Promise<void>, withStatus = true): Promise<RecordStatus | null> {
    this.pendingOps++;
    const result = this.queue.then(fn, fn).finally(() => this.pendingOps--);
    this.queue = result.catch(() => undefined);
    return result.then(() => (withStatus ? this.status() : null));
  }

  private async withSocket<T>(fn: (socket: PiPedalSocket) => Promise<T>): Promise<T> {
    const socket = await PiPedalSocket.open(this.config.pipedalUrl);
    try {
      return await fn(socket);
    } finally {
      socket.close();
    }
  }
}
