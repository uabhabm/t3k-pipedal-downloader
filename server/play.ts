import fs from 'node:fs';
import path from 'node:path';
import type { PreviewCache } from './audition.js';
import { run } from './backing.js';
import { calfIconUrl } from './calfIcons.js';
import type { AppConfig } from './config.js';
import type { CuratedLibrary } from './curated.js';
import {
  CAB_IR_FILE_URI,
  CAB_IR_URI,
  GUITAR_TRACK_NAME,
  NAM_MODEL_FILE_URI,
  NAM_PLUGIN_URI,
  OLD_PREVIEW_PRESET_NAME,
  PIPEDAL_INPUT_METER,
  PLAYER_PLUGIN_URI,
  PREVIEW_PRESET_NAME,
  PiPedalError,
  RECORD_INPUT_FILE_URI,
  RECORD_INPUT_URI,
  RECORD_PRESET_NAME,
  STREAM_TAP_URI,
  captureName,
  newPluginItem,
  playLayout,
  sleep,
  updatePlayBoard,
  walk,
  type CaptureInfo,
  type Pedalboard,
  type PedalboardItem,
  type PiPedalPreview,
  type PiPedalSocket,
  type PiPedalStatus,
  type PluginInfo,
  type PresetIndex,
} from './pipedal.js';
import type { PluginImages } from './pluginImages.js';
import type { RawBankPreset, ToneBankLibrary } from './tonebank.js';
import type { ToneGridGear } from './tonegridGear.js';
import type { ToneImages } from './toneImages.js';

/** Copies of ToneGrid pedals and cabinets, and captures kept for saved presets, in PiPedal's NAM and IR folders. */
const PLAY_SUBDIR = '.t3k-play';
const PLUGIN_TTL_MS = 60_000;
const AUDIO_FILE = /\.(wav|flac|aiff?)$/i;
const CHORUS_URI = 'http://two-play.com/plugins/toob-chorus';
const FLANGER_URI = 'http://two-play.com/plugins/toob-flanger';
const DELAY_URI = 'http://two-play.com/plugins/toob-delay';
const FREEVERB_URI = 'http://two-play.com/plugins/toob-freeverb';
const PARAMETRIC_EQ_URI = 'http://two-play.com/plugins/toob-parametric-eq';
const TONE_URI = 'http://two-play.com/plugins/toob-tone';

/** TooB effects for the Play preset, after the amp or as pedals before it. */
export const PLAY_EFFECTS = [
  { uri: CHORUS_URI, label: 'CE-2 Chorus' },
  { uri: FLANGER_URI, label: 'BF-2 Flanger' },
  { uri: 'http://two-play.com/plugins/toob-flanger-stereo', label: 'BF-2 Flanger (stereo)' },
  { uri: DELAY_URI, label: 'Delay' },
  { uri: FREEVERB_URI, label: 'Freeverb' },
  { uri: 'http://two-play.com/plugins/toob-convolution-reverb', label: 'Convolution Reverb' },
  { uri: 'http://two-play.com/plugins/toob-convolution-reverb-stereo', label: 'Convolution Reverb (stereo)' },
  { uri: PARAMETRIC_EQ_URI, label: 'Parametric EQ' },
  { uri: TONE_URI, label: 'Tone' },
  { uri: 'http://two-play.com/plugins/toob-tuner', label: 'Tuner' },
];

export interface PlayEffect {
  uri: string;
  label: string;
  /** PiPedal's type, e.g. "Distortion" or "Reverb (Stereo)". */
  type: string;
  icon: string;
  /** The plugin's picture, if there is one (see PluginImages). */
  image: string | null;
  /** After the amp, a Neural Amp Modeler would become the amp and a Cab IR the cabinet. */
  roles: ('pre' | 'post')[];
}

/** The Neural Amp Modeler controls a pedal or amp shows; the rest are calibration settings. */
const NAM_SYMBOLS = ['inputGain', 'outputGain', 'gate', 'toneStack', 'bass', 'mid', 'treble'];
/** Cab IR loads one IR, so its second and third IR levels aren't shown. */
const CAB_SYMBOLS = ['reverb_mix', 'direct_mix'];
/** The stage's on/off switch is PiPedal's bypass, so plugins' own bypass controls aren't shown. */
const HIDDEN_SYMBOLS = new Set(['bypass']);
const UNITS: Record<string, string> = { db: 'dB', hz: 'Hz', khz: 'kHz', ms: 'ms', s: 's', pc: '%' };

interface UiControl {
  symbol: string;
  name: string;
  min_value: number;
  max_value: number;
  default_value: number;
  is_input?: boolean;
  is_logarithmic?: boolean;
  toggled_property?: boolean;
  enumeration_property?: boolean;
  integer_property?: boolean;
  trigger_property?: boolean;
  not_on_gui?: boolean;
  units?: string;
  scale_points?: { value: number; label: string }[];
  port_group?: string;
}

interface UiPlugin {
  uri: string;
  name: string;
  minorVersion?: number;
  microVersion?: number;
  modGui?: unknown;
  plugin_type?: string;
  plugin_display_type?: string;
  audio_outputs?: number;
  controls: UiControl[];
  port_groups?: { symbol: string; name: string }[];
  fileProperties?: { label?: string; directory: string; patchProperty: string }[];
}

export type PlayRole = 'pre' | 'amp' | 'post' | 'cab';

/** PiPedal's icon for each plugin type, as in its web UI (img/fx_*.svg). */
const PLUGIN_TYPE_ICONS: Record<string, string> = {
  NamPlugin: 'fx_nam.svg',
  PhaserPlugin: 'fx_phaser.svg',
  FilterPlugin: 'fx_filter.svg',
  BandpassPlugin: 'fx_filter.svg',
  AllpassPlugin: 'fx_filter.svg',
  DelayPlugin: 'fx_delay.svg',
  SimulatorPlugin: 'fx_simulator.svg',
  AmplifierPlugin: 'fx_amplifier.svg',
  ChorusPlugin: 'fx_chorus.svg',
  ModulatorPlugin: 'fx_modulator.svg',
  CombPlugin: 'fx_modulator.svg',
  ReverbPlugin: 'fx_reverb.svg',
  DistortionPlugin: 'fx_distortion.svg',
  FlangerPlugin: 'fx_flanger.svg',
  LowpassPlugin: 'fx_filter.svg',
  HighpassPlugin: 'fx_filter_hp.svg',
  ParaEQPlugin: 'fx_parametric_eq.svg',
  MultiEQPlugin: 'fx_multiband_eq.svg',
  EQPlugin: 'fx_eq.svg',
  UtilityPlugin: 'fx_utility.svg',
  CompressorPlugin: 'fx_compressor.svg',
  DynamicsPlugin: 'fx_compressor.svg',
  ExpanderPlugin: 'fx_compressor.svg',
  LimiterPlugin: 'fx_limiter.svg',
  ConstantPlugin: 'fx_constant.svg',
  FunctionPlugin: 'fx_function.svg',
  WaveshaperPlugin: 'fx_function.svg',
  GatePlugin: 'fx_gate.svg',
  ConverterPlugin: 'fx_converter.svg',
  GeneratorPlugin: 'fx_generator.svg',
  OscillatorPlugin: 'fx_oscillator.svg',
  InstrumentPlugin: 'fx_instrument.svg',
  MixerPlugin: 'fx_mixer.svg',
  PitchPlugin: 'fx_pitch.svg',
  SpatialPlugin: 'fx_spatial.svg',
  SpectralPlugin: 'fx_spectral.svg',
  AnalyserPlugin: 'fx_analyzer.svg',
};
export const PLUGIN_ICON_NAME = /^fx_[a-z0-9_]+\.svg$/;

export interface PlayControl {
  symbol: string;
  name: string;
  min: number;
  max: number;
  value: number;
  units: string;
  log: boolean;
  toggle: boolean;
  integer: boolean;
  /** Choices of an enumerated control. */
  options: { value: number; label: string }[] | null;
  /** Names of special values, such as "-INF" at a level's minimum. */
  labels: Record<string, string>;
}

export interface PlayFileChoice {
  property: string;
  label: string;
  /** The loaded file's choice value, or null. */
  value: string | null;
  choices: { value: string; label: string; group: string }[];
}

export interface PlayStage {
  instanceId: number;
  role: PlayRole;
  uri: string;
  plugin: string;
  enabled: boolean;
  title: string;
  subtitle: string | null;
  /** Artwork URL: the amp's or pedal's ToneGrid picture, the cabinet's, or the plugin's. */
  image: string | null;
  /** The icon PiPedal shows for the plugin's type. */
  icon: string;
  /** A ToneGrid pedal, whose captures can be switched. */
  pedal: { id: string; captureId: string } | null;
  /** The amp's curated model, to show which one plays in Curated amps. */
  curatedModelId: string | null;
  /** Other captures of the same pedal or amp (a TONE3000 tone's models, a curated amp's captures) to switch to. */
  variants: { value: string; choices: { value: string; label: string }[] } | null;
  controls: PlayControl[];
  file: PlayFileChoice | null;
}

export interface PlayStatus {
  reachable: boolean;
  error?: string;
  /** PiPedal has the Play preset loaded. */
  active: boolean;
  presetName: string;
  /** The preset loaded in PiPedal. */
  currentPreset: string | null;
  presetChanged: boolean;
  /** Where Stop returns to. */
  returnPreset: string | null;
  stages: PlayStage[];
  /**
   * The block whose output the IN meter shows: the sample File Player, which passes the guitar through or plays a
   * sample; -2 (PiPedal's input) without one.
   */
  inputMeter: number;
  /** Every plugin PiPedal has, as its Add plugin list shows them, with where in the chain each can go. */
  effects: PlayEffect[];
  /** The Library preset loaded last, with what of it PiPedal can't play. */
  loaded: { name: string; skipped: string[] } | null;
  /** The player's guitars; the selected one starts the chain. */
  guitars: PlayGuitar[];
  /** A pickup being recorded dry, with the seconds so far. */
  guitarRecording: { guitarId: string; pickup: PickupKey; seconds: number; maxSeconds: number } | null;
  /** The player's own speaker cabinet, the cabinet's first choice: the Cab IR is off while it plays. */
  cabinet: OwnCabinet | null;
  /** PiPedal has the T3K Stream tap plugin, which Listen here needs. */
  streamTap: boolean;
}

/** A guitar's picture, with what the player wrote about it and dry recordings of its pickup switch's positions. */
export interface PlayGuitar {
  id: string;
  url: string;
  selected: boolean;
  name: string;
  description: string;
  /** A 3-way switch (neck, middle, bridge) or a Stratocaster's 5-way. */
  positions: SwitchPositions;
  /** The switch's positions in order; their labels can be changed for unusual guitars. */
  pickups: { key: PickupKey; label: string; track: string | null; seconds: number | null }[];
}

/** A guitar's recordings for the rig's sample track list. */
export interface GuitarTracks {
  guitar: string;
  tracks: { name: string; label: string }[];
}

export type SwitchPositions = 3 | 5;
const PICKUP_KEYS = ['neck', 'middle', 'bridge', 'bridge-middle', 'middle-neck'] as const;
export type PickupKey = (typeof PICKUP_KEYS)[number];
export const isPickupKey = (key: string): key is PickupKey => (PICKUP_KEYS as readonly string[]).includes(key);

/** Each switch's positions in order, keyed so a recording stays with its position when the switch type changes. */
const SWITCH_POSITIONS: Record<SwitchPositions, { key: PickupKey; label: string }[]> = {
  3: [
    { key: 'neck', label: 'Neck' },
    { key: 'middle', label: 'Middle' },
    { key: 'bridge', label: 'Bridge' },
  ],
  5: [
    { key: 'bridge', label: 'Bridge' },
    { key: 'bridge-middle', label: 'Bridge + Middle' },
    { key: 'middle', label: 'Middle' },
    { key: 'middle-neck', label: 'Middle + Neck' },
    { key: 'neck', label: 'Neck' },
  ],
};

interface GuitarInfo {
  name: string;
  description: string;
  positions: SwitchPositions;
  /** Only changed labels are kept; the rest follow the switch. */
  pickups: Partial<Record<PickupKey, { label?: string; seconds: number | null }>>;
}

/** Before switch positions, pickups were numbered: bridge, neck, and both (now the 3-way's middle). */
const NUMBERED_PICKUPS: { key: PickupKey; label: string }[] = [
  { key: 'bridge', label: 'Bridge' },
  { key: 'neck', label: 'Neck' },
  { key: 'middle', label: 'Bridge + Neck' },
];
/** Characters of a guitar's description (plain text with Markdown's **bold** and *italic* markers): a few pages. */
const MAX_GUITAR_DESCRIPTION = 50_000;
const MAX_GUITAR_RECORDING_S = 180;
const MIN_GUITAR_RECORDING_S = 1;
/** TooB Record Input's "WAV (float32)" format, so a hard pick can't clip in the file. */
const RECORDER_FORMAT_FLOAT_WAV = 1;
const GUITAR_RECORDER_TITLE = 'Guitar recorder';

export interface OwnCabinet {
  /** Shown on the block, e.g. "Laney 1 x 12". */
  title: string;
  /** The model and speaker, e.g. "Lionheart 1 x 12 Celestion G12H 70th Anniversary". */
  subtitle: string;
  image: string | null;
}

/** A TONE3000 model's name as a file name. */
const fileName = (name: string, modelId: number) => name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 100) || String(modelId);

/** The cabinet file choice that stands for the player's own cabinet. */
const OWN_CABINET = 'own';

const GUITAR_IMAGE_TYPES: { ext: string; type: string; matches: (b: Buffer) => boolean }[] = [
  { ext: 'png', type: 'image/png', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', type: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'webp', type: 'image/webp', matches: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];
export const MAX_GUITAR_IMAGE_BYTES = 8 * 1024 * 1024;

export type StageSpec = { capture: string } | { uri: string };

/** A block of a saved pedalboard, as its card shows it. */
export interface ToneBlock {
  role: PlayRole;
  title: string;
  subtitle: string | null;
  image: string | null;
  icon: string;
  enabled: boolean;
}

/** A Play rig saved with Save as: a pedalboard, listed under Pedalboards and the Library's My Tones. */
export interface MyTone {
  id: string;
  name: string;
  savedAt: number;
  amp: { title: string; subtitle: string | null; image: string | null };
  cabinet: string | null;
  /** Pedal and effect titles, in signal order. */
  stages: string[];
  blocks: ToneBlock[];
}

/** A preset in PiPedal's current bank that wasn't saved from Play, listed under Pedalboards to load in PiPedal. */
export interface PipedalPreset {
  instanceId: number;
  name: string;
  /** The preset's last Neural Amp Modeler, if it has one. */
  amp: MyTone['amp'] | null;
  blocks: ToneBlock[];
}

type ToneLayout = { pre: PedalboardItem[]; amp: PedalboardItem | null; post: PedalboardItem[]; cab: PedalboardItem | null };

type SavedBank = { key: string; selectedPreset?: number; presets: { id?: number; board: Pedalboard }[] };

/** PiPedal's split and empty slots, which hold no plugin. */
const PEDALBOARD_SLOT_URI = 'uri://two-play/pipedal/pedalboard#';

interface StoredTone extends Omit<MyTone, 'blocks'> {
  blocks?: ToneBlock[];
  ampInfo: CaptureInfo | null;
  layout: ToneLayout;
}

/** The Play rig's blocks ("play") or a saved pedalboard's, for a recording's guitar. */
export interface RecordBoard {
  id: string;
  name: string;
  amp: MyTone['amp'];
  stages: string[];
  /** Pedals, amp, effects and cabinet, in signal order. */
  items: PedalboardItem[];
}

export const PLAY_BOARD_ID = 'play';

const unsplitItem = ({ topChain: _top, bottomChain: _bottom, ...item }: PedalboardItem): PedalboardItem => item;
const layoutItems = (layout: ToneLayout) =>
  [...layout.pre, layout.amp, ...layout.post, layout.cab].filter((item): item is PedalboardItem => Boolean(item)).map(unsplitItem);

const TONE_ID = /^[a-z0-9]{6,20}$/;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const pathValue = (file: string) => JSON.stringify({ otype_: 'Path', value: file });

function nextInstanceId(board: Pedalboard): number {
  return Math.max(board.nextInstanceId ?? 1, ...[...walk(board.items ?? [])].map((item) => item.instanceId + 1));
}

function setValues(item: PedalboardItem, values: Record<string, number>): void {
  const controls = item.controlValues ?? [];
  for (const [key, value] of Object.entries(values)) {
    const control = controls.find((c) => c.key === key);
    if (control) control.value = value;
    else controls.push({ key, value });
  }
  item.controlValues = controls;
}

/** CE-2 and BF-2 rates go from 0 to 1; ToneGrid's are in Hz (0.05–5). */
const rateFromHz = (hz: number) => clamp(Math.log(clamp(hz, 0.1, 10) / 0.1) / Math.log(100), 0, 1);

interface PostPlan {
  uri: string;
  label: string;
  values: Record<string, number>;
  /** Signal-chain position in ToneGrid. */
  order: number;
}

/** ToneGrid's modulation, delay and reverb, as TooB effects. */
function postPlans(fx: NonNullable<NonNullable<RawBankPreset['preset']>['sound']>['fx']): { plans: PostPlan[]; skipped: string[] } {
  const plans: PostPlan[] = [];
  const skipped: string[] = [];
  const chorus = fx?.chorus;
  if (chorus?.enabled) {
    plans.push({
      uri: CHORUS_URI,
      label: 'Chorus',
      order: 0,
      values: { rate: rateFromHz(num(chorus.rateHz, 0.7)), depth: num(chorus.depth, 40) / 100, dryWet: clamp(num(chorus.mix, 50) / 50, 0, 1) },
    });
  }
  const mod = fx?.mod;
  if (mod?.enabled) {
    const type = num(mod.type, 0);
    const values = { rate: rateFromHz(num(mod.rateHz, 0.8)), depth: num(mod.depth, 25) / 100, dryWet: clamp(num(mod.level, 20) / 50, 0, 1) };
    if (type === 0) plans.push({ uri: CHORUS_URI, label: 'Modulation (chorus)', order: 0, values });
    else if (type === 1) plans.push({ uri: FLANGER_URI, label: 'Modulation (flanger)', order: 0, values });
    else skipped.push('Modulation');
  }
  const delay = fx?.delay;
  if (delay?.enabled) {
    plans.push({
      uri: DELAY_URI,
      label: 'Delay',
      order: 1,
      values: { delay: clamp(num(delay.timeMs, 400), 5, 3000), feedback: clamp(num(delay.feedback, 20), 0, 100), level: clamp(num(delay.mix, 17.5), 0, 100) },
    });
  }
  const reverb = fx?.reverb;
  if (reverb?.enabled) {
    const parameters = (reverb.parameters ?? {}) as Record<string, unknown>;
    const level = num(parameters.level, num(reverb.mixPercent, 25));
    const decay = num(parameters.decay, clamp(num(reverb.timeSeconds, 1.5) * 25, 0, 100));
    plans.push({
      uri: FREEVERB_URI,
      label: 'Reverb',
      order: 2,
      values: { dryWet: clamp(level / 100, 0, 1), roomSize: clamp(decay / 100, 0, 1), damping: clamp(1 - num(reverb.color, 50) / 100, 0, 1) },
    });
  }
  plans.push(...eqPlans(fx?.eq));
  if (fx?.compressor?.enabled) skipped.push('Compressor');
  return { plans: plans.sort((a, b) => a.order - b.order), skipped };
}

/**
 * ToneGrid's post-capture pedal tone, a tilt at 1 kHz, as TooB Tone. Tone above 0 is a high shelf of up to 15 dB at
 * highFc, below 0 a low shelf of up to 20 dB at lowFc, with the level lowered by highBoost or lowBoost at full tone.
 * Both shelves at 1 kHz with the level lowered by half the shelf make highs rise by `db` and lows fall by `db`.
 */
function tiltValues(db: number): Record<string, number> {
  return { tone: db > 0 ? (2 * db) / 15 : db / 10, gain: 0, highFc: 1000, highBoost: -7.5, lowFc: 1000, lowBoost: -10 };
}

type EqSlot = 'lf' | 'lmf' | 'hmf' | 'hf';

/** TooB Parametric EQ's bands: frequency range (Hz) and its control's scale. */
const EQ_SLOTS: Record<EqSlot, { min: number; max: number; scale: number }> = {
  lf: { min: 30, max: 450, scale: 1 },
  lmf: { min: 129, max: 2500, scale: 1 },
  hmf: { min: 600, max: 7500, scale: 1000 },
  hf: { min: 1000, max: 16000, scale: 1000 },
};

/**
 * ToneGrid's EQ (six bands of low shelf, high shelf or peak, with low and high cuts) as TooB Parametric EQs, which
 * have a low shelf, two peaks, a high shelf and the cuts. Bands that don't fit the first go into a second.
 */
function eqPlans(eq: ({ enabled?: boolean } & Record<string, unknown>) | undefined): PostPlan[] {
  const rack = eq?.rackEq as Record<string, unknown> | undefined;
  if (!eq?.enabled || !rack || rack.enabled === false) return [];
  const on = (value: unknown) => value === true || value === 1 || value === '1';
  const units: Partial<Record<EqSlot, Record<string, number>>>[] = [];
  for (let i = 0; rack[`type${i}`] !== undefined; i++) {
    const db = clamp(num(rack[`gain${i}`], 0), -15, 15);
    if (!on(rack[`on${i}`]) || Math.abs(db) < 0.05) continue;
    const hz = num(rack[`freq${i}`], 1000);
    const type = num(rack[`type${i}`], 0);
    const fits = (slot: EqSlot) => hz >= EQ_SLOTS[slot].min && hz <= EQ_SLOTS[slot].max;
    const peaks: EqSlot[] = hz < 1200 ? ['lmf', 'hmf'] : ['hmf', 'lmf'];
    const slots: EqSlot[] = type === 1 ? ['lf'] : type === 2 ? ['hf'] : peaks.some(fits) ? peaks.filter(fits) : [peaks[0]];
    let unit = units.find((u) => slots.some((s) => !u[s]));
    if (!unit) units.push((unit = {}));
    const slot = slots.find((s) => !unit[s])!;
    const { min, max, scale } = EQ_SLOTS[slot];
    unit[slot] = { [`${slot}Level`]: db, [`${slot}C`]: clamp(hz, min, max) / scale, ...(slot === 'lmf' || slot === 'hmf' ? { [`${slot}Q`]: clamp(num(rack[`q${i}`], 1.5), 0.5, 3) } : {}) };
  }
  const lowCut = on(rack.lowCutOn) ? clamp(num(rack.lowCutHz, 20), 20, 350) : 20;
  const highCut = on(rack.highCutOn) ? clamp(num(rack.highCutHz, 21000) / 1000, 1, 21) : 21;
  if (!units.length && (lowCut > 20 || highCut < 21)) units.push({});
  return units.map((unit, i) => ({
    uri: PARAMETRIC_EQ_URI,
    label: 'EQ',
    order: -1,
    values: Object.assign({ loCut: i === 0 ? lowCut : 20, hiCut: i === 0 ? highCut : 21 }, ...Object.values(unit)),
  }));
}

/**
 * The Play tab: the Play preset's pedals, amp, effects and cabinet, edited in PiPedal. Library presets load as a
 * whole rig, with ToneGrid's NAM pedals and cabinet IRs and TooB effects for its modulation, delay and reverb.
 */
export class PlayRig {
  private plugins: { at: number; list: UiPlugin[] } | null = null;
  private loaded: PlayStatus['loaded'] = null;

  constructor(
    private readonly config: AppConfig,
    private readonly pipedal: PiPedalPreview,
    private readonly gear: ToneGridGear,
    private readonly curated: CuratedLibrary,
    private readonly tonebank: ToneBankLibrary,
    private readonly models: PreviewCache,
    private readonly toneImages: ToneImages,
    private readonly pluginImages: PluginImages,
  ) {}

  private get namDir(): string {
    return path.join(this.config.uploadsDir, this.config.namSubdir);
  }

  private get irDir(): string {
    return path.join(this.config.uploadsDir, this.config.irSubdir);
  }

  status(): Promise<PlayStatus> {
    return this.pipedal
      .readPlay(async (socket, board, info) => {
        const index = await socket.request<PresetIndex>('getPresets');
        const current = index.presets.find((p) => p.instanceId === index.selectedInstanceId)?.name ?? null;
        const plugins = await this.pluginList(socket);
        return {
          reachable: true,
          active: board !== null,
          presetName: PREVIEW_PRESET_NAME,
          currentPreset: current,
          presetChanged: index.presetChanged,
          returnPreset: info?.returnPreset ?? null,
          stages: board ? this.stages(board, plugins) : [],
          inputMeter: (board && playLayout(board).sample?.instanceId) ?? PIPEDAL_INPUT_METER,
          effects: this.effects(plugins),
          loaded: board ? this.loaded : null,
          guitars: this.guitars(),
          guitarRecording: this.guitarRecordingStatus(),
          cabinet: this.ownCabinet(),
          streamTap: plugins.some((p) => p.uri === STREAM_TAP_URI),
        };
      })
      .catch((e: Error) => ({
        reachable: false,
        error: e.message,
        active: false,
        presetName: PREVIEW_PRESET_NAME,
        currentPreset: null,
        presetChanged: false,
        returnPreset: null,
        stages: [],
        inputMeter: PIPEDAL_INPUT_METER,
        effects: [],
        loaded: null,
        guitars: this.guitars(),
        guitarRecording: this.guitarRecordingStatus(),
        cabinet: this.ownCabinet(),
        streamTap: false,
      }));
  }

  private icons = new Map<string, Buffer>();

  /** One of PiPedal's plugin-type icons, from its web server. */
  async pluginIcon(name: string): Promise<Buffer | null> {
    if (!PLUGIN_ICON_NAME.test(name)) return null;
    const cached = this.icons.get(name);
    if (cached) return cached;
    const url = new URL(`/img/${name}`, this.config.pipedalUrl.replace(/^ws/, 'http'));
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!response?.ok) return null;
    const svg = Buffer.from(await response.arrayBuffer());
    this.icons.set(name, svg);
    return svg;
  }

  // ---- Guitar pictures ----------------------------------------------------------------------------------------

  private get guitarDir(): string {
    return path.join(this.config.dataDir, 'play-guitars');
  }

  private get guitarSelectionFile(): string {
    return path.join(this.guitarDir, 'selected.json');
  }

  /** Picture file names, oldest first; a name is its id. */
  private guitarFiles(): string[] {
    try {
      return fs
        .readdirSync(this.guitarDir)
        .filter((name) => GUITAR_IMAGE_TYPES.some((t) => name.endsWith(`.${t.ext}`)))
        .map((name) => ({ name, at: fs.statSync(path.join(this.guitarDir, name)).mtimeMs }))
        .sort((a, b) => a.at - b.at)
        .map((f) => f.name);
    } catch {
      return [];
    }
  }

  private selectedGuitar(files: string[]): string | null {
    try {
      const id = (JSON.parse(fs.readFileSync(this.guitarSelectionFile, 'utf8')) as { selected?: string }).selected;
      if (id && files.includes(id)) return id;
    } catch {
      // No choice saved yet.
    }
    return files[0] ?? null;
  }

  guitars(): PlayGuitar[] {
    const files = this.guitarFiles();
    const selected = this.selectedGuitar(files);
    const infos = this.guitarInfos();
    // The version makes browsers fetch a picture again when it's replaced in place.
    const version = (id: string) => Math.round(fs.statSync(path.join(this.guitarDir, id)).ctimeMs).toString(36);
    return files.map((id) => {
      const info = this.guitarInfo(infos, id);
      return {
        id,
        url: `/api/play/guitars/${encodeURIComponent(id)}?v=${version(id)}`,
        selected: id === selected,
        name: info.name,
        description: info.description,
        positions: info.positions,
        pickups: SWITCH_POSITIONS[info.positions].map(({ key, label }) => {
          const track = this.guitarTrack(id, key);
          const recorded = track !== null && fs.existsSync(this.pipedal.guitarTrackFile(track));
          const saved = info.pickups[key];
          return { key, label: saved?.label || label, track: recorded ? track : null, seconds: recorded ? (saved?.seconds ?? null) : null };
        }),
      };
    });
  }

  /** The recorded pickups of each guitar, for the rig's sample track list. */
  guitarTracks(): GuitarTracks[] {
    return this.guitars()
      .map((g, i) => ({
        guitar: g.name || `Guitar ${i + 1}`,
        tracks: g.pickups.flatMap((p) => (p.track ? [{ name: p.track, label: p.label }] : [])),
      }))
      .filter((g) => g.tracks.length > 0);
  }

  private get guitarInfoFile(): string {
    return path.join(this.guitarDir, 'info.json');
  }

  private guitarInfos(): Record<string, GuitarInfo> {
    let infos: Record<string, GuitarInfo>;
    try {
      infos = JSON.parse(fs.readFileSync(this.guitarInfoFile, 'utf8')) as Record<string, GuitarInfo>;
    } catch {
      return {};
    }
    if (Object.values(infos).some((info) => Array.isArray(info.pickups))) {
      for (const [id, info] of Object.entries(infos)) {
        if (Array.isArray(info.pickups)) infos[id] = this.unnumberPickups(id, info.pickups as { label?: string; seconds?: number | null }[], info);
      }
      fs.writeFileSync(this.guitarInfoFile, JSON.stringify(infos, null, 1));
    }
    return infos;
  }

  /** A guitar saved with numbered pickups, its recordings renamed to switch positions (di-<id>-0 → di-<id>-bridge). */
  private unnumberPickups(id: string, numbered: { label?: string; seconds?: number | null }[], info: GuitarInfo): GuitarInfo {
    const pickups: GuitarInfo['pickups'] = {};
    NUMBERED_PICKUPS.forEach(({ key, label }, i) => {
      const old = numbered[i];
      const track = this.guitarTrack(id, key);
      if (track) {
        const file = this.pipedal.guitarTrackFile(track);
        const numberedFile = path.join(path.dirname(file), `di-${id.replace(/\.\w+$/, '')}-${i}.wav`);
        try {
          if (fs.existsSync(numberedFile) && !fs.existsSync(file)) fs.renameSync(numberedFile, file);
        } catch (e) {
          console.warn(`Renaming ${numberedFile}: ${(e as Error).message}`);
        }
      }
      const custom = old?.label && old.label !== label ? old.label : undefined;
      if (custom || old?.seconds) pickups[key] = { ...(custom ? { label: custom } : {}), seconds: old?.seconds ?? null };
    });
    return { name: info.name ?? '', description: info.description ?? '', positions: 3, pickups };
  }

  private guitarInfo(infos: Record<string, GuitarInfo>, id: string): GuitarInfo {
    const info = Object.hasOwn(infos, id) ? infos[id] : undefined;
    return {
      name: info?.name ?? '',
      description: info?.description ?? '',
      positions: info?.positions === 5 ? 5 : 3,
      pickups: { ...(info?.pickups ?? {}) },
    };
  }

  private updateGuitarInfo(id: string, change: (info: GuitarInfo) => void): void {
    if (!this.guitarFiles().includes(id)) throw new PiPedalError('Unknown guitar picture.');
    const infos = this.guitarInfos();
    const info = this.guitarInfo(infos, id);
    change(info);
    infos[id] = info;
    fs.writeFileSync(this.guitarInfoFile, JSON.stringify(infos, null, 1));
  }

  /** The sample track name of a switch position's recording: di-<picture id without extension>-<position>. */
  private guitarTrack(id: string, pickup: string): string | null {
    const name = `di-${id.replace(/\.\w+$/, '')}-${pickup}`;
    return isPickupKey(pickup) && GUITAR_TRACK_NAME.test(name) ? name : null;
  }

  /**
   * Changes what's given of a guitar's name, description, switch (3 or 5 positions) and position labels; an empty
   * label goes back to the position's name.
   */
  setGuitarInfo(id: string, change: { name?: string; description?: string; positions?: number; labels?: Record<string, string> }): void {
    this.updateGuitarInfo(id, (info) => {
      if (change.name !== undefined) info.name = change.name.trim().slice(0, 60);
      if (change.description !== undefined) info.description = change.description.trim().slice(0, MAX_GUITAR_DESCRIPTION);
      if (change.positions !== undefined) info.positions = change.positions === 5 ? 5 : 3;
      for (const [key, value] of Object.entries(change.labels ?? {})) {
        if (!isPickupKey(key)) continue;
        const label = value.trim().slice(0, 30);
        const defaults = Object.values(SWITCH_POSITIONS).flatMap((p) => p.filter((q) => q.key === key).map((q) => q.label));
        const seconds = info.pickups[key]?.seconds ?? null;
        info.pickups[key] = label && !defaults.includes(label) ? { label, seconds } : { seconds };
      }
    });
  }

  removeGuitarRecording(id: string, pickup: string): void {
    const track = this.guitarTrack(id, pickup);
    if (!track || !isPickupKey(pickup)) throw new PiPedalError('Unknown switch position.');
    if (this.recording?.guitarId === id && this.recording.pickup === pickup) throw new PiPedalError('Stop the recording first.');
    fs.rmSync(this.pipedal.guitarTrackFile(track), { force: true });
    this.updateGuitarInfo(id, (info) => (info.pickups[pickup] = { ...info.pickups[pickup], seconds: null }));
  }

  // ---- Dry recordings of the guitars' pickups -------------------------------------------------------------------

  private recording: { guitarId: string; pickup: PickupKey; instanceId: number; previous: string | null; startedAt: number; timer: NodeJS.Timeout } | null =
    null;

  private guitarRecordingStatus(): PlayStatus['guitarRecording'] {
    const r = this.recording;
    return r ? { guitarId: r.guitarId, pickup: r.pickup, seconds: (Date.now() - r.startedAt) / 1000, maxSeconds: MAX_GUITAR_RECORDING_S } : null;
  }

  /** Where TooB Record Input saves its files (PiPedal's "audiorecording" upload folder). */
  private get recordingsDir(): string {
    return path.join(this.config.uploadsDir, 'shared', 'audio', 'Audio Recordings');
  }

  /**
   * Starts recording a guitar's pickup dry: TooB Record Input goes in front of the Play rig, so the guitar is heard
   * through the rig meanwhile. Stops by itself after three minutes.
   */
  async startGuitarRecording(id: string, pickup: string): Promise<void> {
    if (this.recording) throw new PiPedalError('A pickup is already being recorded. Stop it first.');
    if (!this.guitarFiles().includes(id)) throw new PiPedalError('Unknown guitar picture.');
    if (!this.guitarTrack(id, pickup) || !isPickupKey(pickup)) throw new PiPedalError('Unknown switch position.');
    await this.pipedal.editPlay(async ({ socket, board }) => {
      const layout = playLayout(board);
      let recorder = layout.recorder;
      if (!recorder) {
        const plugins = (await this.pluginList(socket)) as unknown as PluginInfo[];
        if (!plugins.some((p) => p.uri === RECORD_INPUT_URI)) throw new PiPedalError('PiPedal has no TooB Record Input (mono) plugin to record with.');
        const instanceId = nextInstanceId(board);
        recorder = newPluginItem(plugins, RECORD_INPUT_URI, GUITAR_RECORDER_TITLE, instanceId);
        setValues(recorder, { fformat: RECORDER_FORMAT_FLOAT_WAV, level: 0 });
        await updatePlayBoard(socket, { ...board, nextInstanceId: instanceId + 1 }, { ...layout, recorder });
        // The new block runs once PiPedal has rebuilt the audio graph.
        await sleep(500);
      }
      const instanceId = recorder.instanceId;
      const previous = this.pathProperty(recorder, RECORD_INPUT_FILE_URI);
      socket.send('previewControl', { clientId: -1, instanceId, symbol: 'record', value: 1 });
      await sleep(100);
      socket.send('previewControl', { clientId: -1, instanceId, symbol: 'record', value: 0 });
      const timer = setTimeout(
        () => void this.stopGuitarRecording().catch((e: Error) => console.warn(`Guitar recording: ${e.message}`)),
        MAX_GUITAR_RECORDING_S * 1000,
      );
      this.recording = { guitarId: id, pickup, instanceId, previous, startedAt: Date.now(), timer };
    });
  }

  /** Stops the recording, keeps it as the pickup's track (mono 48 kHz WAV) and takes the recorder out of the rig. */
  async stopGuitarRecording(): Promise<void> {
    const r = this.recording;
    if (!r) throw new PiPedalError('Nothing is being recorded.');
    clearTimeout(r.timer);
    this.recording = null;
    const seconds = (Date.now() - r.startedAt) / 1000;
    let source: string | null = null;
    await this.pipedal.editPlay(async ({ socket, board }) => {
      const layout = playLayout(board);
      if (layout.recorder?.instanceId === r.instanceId) {
        socket.send('previewControl', { clientId: -1, instanceId: r.instanceId, symbol: 'stop', value: 1 });
        await sleep(100);
        socket.send('previewControl', { clientId: -1, instanceId: r.instanceId, symbol: 'stop', value: 0 });
        source = await this.waitForRecording(socket, r.instanceId, r.previous, r.startedAt);
      }
      if (layout.recorder) await updatePlayBoard(socket, board, { ...layout, recorder: undefined });
    });
    if (!source) throw new PiPedalError("TooB Record Input didn't save a recording. Try again.");
    const recorded: string = source;
    try {
      if (seconds < MIN_GUITAR_RECORDING_S) throw new PiPedalError('The recording was too short to keep.');
      const file = this.pipedal.guitarTrackFile(this.guitarTrack(r.guitarId, r.pickup)!);
      const part = `${file}.part`;
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o775 });
      await run(this.config.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', recorded, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_f32le', '-f', 'wav', part], undefined, 60_000);
      fs.chmodSync(part, 0o664);
      fs.renameSync(part, file);
      // The guitar may have been removed meanwhile.
      if (this.guitarFiles().includes(r.guitarId)) {
        this.updateGuitarInfo(r.guitarId, (info) => (info.pickups[r.pickup] = { ...info.pickups[r.pickup], seconds: Math.round(seconds * 10) / 10 }));
      }
      else fs.rmSync(file, { force: true });
    } finally {
      fs.rmSync(recorded, { force: true });
    }
  }

  /** The file TooB Record Input saved when it stopped, once it is complete. */
  private async waitForRecording(socket: PiPedalSocket, instanceId: number, previous: string | null, since: number): Promise<string | null> {
    let file: string | null = null;
    const deadline = Date.now() + 8000;
    while (!file && Date.now() < deadline) {
      const board = await socket.request<Pedalboard>('currentPedalboard');
      const item = [...walk(board.items ?? [])].find((i) => i.instanceId === instanceId);
      const current = item ? this.pathProperty(item, RECORD_INPUT_FILE_URI) : null;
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
      return (
        fs
          .readdirSync(this.recordingsDir)
          .filter((f) => f.startsWith('rec-'))
          .map((f) => ({ file: path.join(this.recordingsDir, f), mtime: fs.statSync(path.join(this.recordingsDir, f)).mtimeMs }))
          .filter((f) => f.mtime >= since - 2000)
          .sort((a, b) => b.mtime - a.mtime)[0]?.file ?? null
      );
    } catch {
      return null;
    }
  }

  guitarImage(id: string): string | null {
    return this.guitarFiles().includes(id) ? path.join(this.guitarDir, id) : null;
  }

  /** Adds a guitar picture (PNG, JPEG or WebP) and selects it. */
  addGuitar(data: Buffer): void {
    const kind = Buffer.isBuffer(data) ? GUITAR_IMAGE_TYPES.find((t) => t.matches(data)) : undefined;
    if (!kind) throw new PiPedalError('Choose a PNG, JPEG or WebP picture.');
    fs.mkdirSync(this.guitarDir, { recursive: true });
    const id = `${Date.now().toString(36)}.${kind.ext}`;
    fs.writeFileSync(path.join(this.guitarDir, id), data);
    this.selectGuitar(id);
  }

  selectGuitar(id: string): void {
    if (!this.guitarFiles().includes(id)) throw new PiPedalError('Unknown guitar picture.');
    fs.writeFileSync(this.guitarSelectionFile, JSON.stringify({ selected: id }));
  }

  removeGuitar(id: string): void {
    if (!this.guitarFiles().includes(id)) throw new PiPedalError('Unknown guitar picture.');
    if (this.recording?.guitarId === id) throw new PiPedalError('Stop the recording first.');
    for (const key of PICKUP_KEYS) {
      const track = this.guitarTrack(id, key);
      if (track) fs.rmSync(this.pipedal.guitarTrackFile(track), { force: true });
    }
    const infos = this.guitarInfos();
    if (Object.hasOwn(infos, id)) {
      delete infos[id];
      fs.writeFileSync(this.guitarInfoFile, JSON.stringify(infos, null, 1));
    }
    fs.rmSync(path.join(this.guitarDir, id), { force: true });
  }

  // ---- The player's own cabinet -------------------------------------------------------------------------------

  private get cabinetDir(): string {
    return path.join(this.config.dataDir, 'play-cabinet');
  }

  ownCabinet(): OwnCabinet | null {
    try {
      const { title, subtitle } = JSON.parse(fs.readFileSync(path.join(this.cabinetDir, 'cabinet.json'), 'utf8')) as Partial<OwnCabinet>;
      if (!title) return null;
      const image = this.ownCabinetImage();
      return { title, subtitle: subtitle ?? '', image: image ? `/api/play/cabinet/image?v=${Math.round(fs.statSync(image).mtimeMs)}` : null };
    } catch {
      return null;
    }
  }

  ownCabinetImage(): string | null {
    for (const { ext } of GUITAR_IMAGE_TYPES) {
      const file = path.join(this.cabinetDir, `cabinet.${ext}`);
      if (fs.existsSync(file)) return file;
    }
    return null;
  }

  setOwnCabinet(title: string, subtitle: string): void {
    const name = title.trim().slice(0, 80);
    if (!name) throw new PiPedalError('Give the cabinet a name.');
    fs.mkdirSync(this.cabinetDir, { recursive: true });
    fs.writeFileSync(path.join(this.cabinetDir, 'cabinet.json'), JSON.stringify({ title: name, subtitle: subtitle.trim().slice(0, 120) }));
  }

  /** PNG, JPEG or WebP. */
  setOwnCabinetImage(data: Buffer): void {
    const kind = Buffer.isBuffer(data) ? GUITAR_IMAGE_TYPES.find((t) => t.matches(data)) : undefined;
    if (!kind) throw new PiPedalError('Choose a PNG, JPEG or WebP picture.');
    if (!this.ownCabinet()) throw new PiPedalError('Name the cabinet first.');
    for (const { ext } of GUITAR_IMAGE_TYPES) fs.rmSync(path.join(this.cabinetDir, `cabinet.${ext}`), { force: true });
    fs.writeFileSync(path.join(this.cabinetDir, `cabinet.${kind.ext}`), data);
  }

  removeOwnCabinet(): void {
    fs.rmSync(this.cabinetDir, { recursive: true, force: true });
  }

  open(): Promise<PiPedalStatus> {
    return this.pipedal.openPlay();
  }

  private effects(plugins: UiPlugin[]): PlayEffect[] {
    return plugins
      .filter((p) => p.uri !== PLAYER_PLUGIN_URI && p.uri !== STREAM_TAP_URI)
      .map((p) => {
        const type = p.plugin_display_type || (p.plugin_type ?? 'Plugin').replace(/Plugin$/, '') || 'Plugin';
        return {
          uri: p.uri,
          label: p.name,
          type: (p.audio_outputs ?? 0) > 1 ? `${type} (Stereo)` : type,
          icon: this.iconUrl(p),
          image: this.pluginImages.url(p),
          roles: p.uri === NAM_PLUGIN_URI || p.uri === CAB_IR_URI ? ['pre' as const] : ['pre' as const, 'post' as const],
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
  }

  /** Adds a ToneGrid pedal capture or any PiPedal plugin before the amp (`pre`) or after it (`post`). */
  addStage(role: 'pre' | 'post', spec: StageSpec): Promise<PiPedalStatus> {
    if ('capture' in spec && role !== 'pre') throw new PiPedalError('Pedal captures go before the amp.');
    const capture = 'capture' in spec ? this.gear.capture(spec.capture) : null;
    if ('capture' in spec && !capture) throw new PiPedalError('Unknown ToneGrid pedal capture.');
    return this.pipedal.editPlay(async ({ socket, board }) => {
      if ('uri' in spec && !this.effects(await this.pluginList(socket)).some((e) => e.uri === spec.uri && e.roles.includes(role))) {
        throw new PiPedalError(role === 'post' ? "That plugin can't go after the amp." : 'Unknown plugin.');
      }
      const layout = playLayout(board);
      const id = nextInstanceId(board);
      const item = newPluginItem((await this.pluginList(socket)) as unknown as PluginInfo[], capture ? NAM_PLUGIN_URI : (spec as { uri: string }).uri, '', id);
      const file = capture ? this.copyPedal(spec as { capture: string }) : null;
      if (file) item.pathProperties = { [NAM_MODEL_FILE_URI]: pathValue(file) };
      await updatePlayBoard(socket, { ...board, nextInstanceId: id + 1 }, { ...layout, [role]: [...layout[role], item] });
      if (file) await this.setPath(socket, item.instanceId, NAM_MODEL_FILE_URI, file);
    });
  }

  removeStage(instanceId: number): Promise<PiPedalStatus> {
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const layout = playLayout(board);
      const role = this.roleOf(layout, instanceId);
      if (role !== 'pre' && role !== 'post') throw new PiPedalError("Only pedals and effects can be removed; the amp and the cabinet stay (turn the cabinet off instead).");
      await updatePlayBoard(socket, board, { ...layout, [role]: layout[role].filter((item) => item.instanceId !== instanceId) });
    });
  }

  /** Moves a pedal or effect one place earlier (-1) or later (+1) among its neighbours. */
  moveStage(instanceId: number, by: -1 | 1): Promise<PiPedalStatus> {
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const layout = playLayout(board);
      const role = this.roleOf(layout, instanceId);
      if (role !== 'pre' && role !== 'post') throw new PiPedalError('Only pedals and effects can be moved.');
      const list = [...layout[role]];
      const from = list.findIndex((item) => item.instanceId === instanceId);
      const to = from + by;
      if (to < 0 || to >= list.length) return;
      [list[from], list[to]] = [list[to], list[from]];
      await updatePlayBoard(socket, board, { ...layout, [role]: list });
    });
  }

  setEnabled(instanceId: number, enabled: boolean): Promise<PiPedalStatus> {
    return this.pipedal.editPlay(async ({ socket, board }) => {
      if (!this.roleOf(playLayout(board), instanceId)) throw new PiPedalError('That block is not part of the Play rig.');
      socket.send('setPedalboardItemEnable', { clientId: -1, instanceId, enabled });
      await socket.request('getPresets');
    });
  }

  /** Sets a control; without `commit` only the sound changes, as while a knob is dragged. */
  async setControl(instanceId: number, symbol: string, value: number, commit: boolean): Promise<PlayStatus | null> {
    await this.pipedal.readPlay(async (socket, board) => {
      if (!board) throw new PiPedalError(`Open the "${PREVIEW_PRESET_NAME}" preset first.`);
      const item = [...walk(board.items ?? [])].find((i) => i.instanceId === instanceId);
      if (!item || !this.roleOf(playLayout(board), instanceId)) throw new PiPedalError('That block is not part of the Play rig.');
      const control = (await this.pluginList(socket)).find((p) => p.uri === item.uri)?.controls.find((c) => c.symbol === symbol && c.is_input !== false);
      if (!control || !Number.isFinite(value)) throw new PiPedalError(`Unknown control "${symbol}".`);
      const body = { clientId: -1, instanceId, symbol, value: clamp(value, control.min_value, control.max_value) };
      if (commit) {
        socket.send('setControl', body);
        socket.send('saveCurrentPreset', null);
      } else {
        socket.send('previewControl', body);
      }
      await socket.request('getPresets');
    });
    return commit ? this.status() : null;
  }

  /** Switches a ToneGrid pedal to another of its captures. */
  setCapture(instanceId: number, captureId: string): Promise<PiPedalStatus> {
    if (!this.gear.capture(captureId)) throw new PiPedalError('Unknown ToneGrid pedal capture.');
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const layout = playLayout(board);
      const item = layout.pre.find((i) => i.instanceId === instanceId && i.uri === NAM_PLUGIN_URI);
      if (!item) throw new PiPedalError('That pedal is not part of the Play rig.');
      await this.setPath(socket, instanceId, NAM_MODEL_FILE_URI, this.copyPedal({ capture: captureId }));
    });
  }

  /** Loads a file into a block's file property: `tg:<id>` for a ToneGrid cabinet, `file:<path>` for PiPedal's files. */
  setFile(instanceId: number, property: string, value: string): Promise<PiPedalStatus> {
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const item = [...walk(board.items ?? [])].find((i) => i.instanceId === instanceId);
      if (!item || !this.roleOf(playLayout(board), instanceId)) throw new PiPedalError('That block is not part of the Play rig.');
      const fileProperty = (await this.pluginList(socket)).find((p) => p.uri === item.uri)?.fileProperties?.find((f) => f.patchProperty === property);
      if (!fileProperty) throw new PiPedalError('Unknown file setting.');
      const cab = playLayout(board).cab?.instanceId === instanceId;
      if (cab && value === OWN_CABINET) {
        if (!this.ownCabinet()) throw new PiPedalError('Add your cabinet first.');
        socket.send('setPedalboardItemEnable', { clientId: -1, instanceId, enabled: false });
        await socket.request('getPresets');
        return;
      }
      let file: string;
      if (value.startsWith('tg:') && property === CAB_IR_FILE_URI) {
        file = this.copyIr(value.slice(3));
      } else if (value.startsWith('file:')) {
        const root = path.join(this.config.uploadsDir, fileProperty.directory);
        file = path.resolve(root, value.slice(5));
        if (!file.startsWith(root + path.sep) || !AUDIO_FILE.test(file) || !fs.existsSync(file)) throw new PiPedalError('Unknown file.');
      } else {
        throw new PiPedalError('Unknown file.');
      }
      await this.setPath(socket, instanceId, property, file);
      // Choosing an IR replaces the player's own cabinet, which plays while the Cab IR is off.
      if (cab && this.ownCabinet() && item.isEnabled === false) {
        socket.send('setPedalboardItemEnable', { clientId: -1, instanceId, enabled: true });
        await socket.request('getPresets');
      }
    });
  }

  /** Loads a Library (ToneBank) preset as a whole rig: pedals, amp, effects and cabinet IR. */
  async loadToneBank(presetId: string, sample?: string): Promise<PiPedalStatus> {
    const raw = this.tonebank.raw(presetId);
    const sound = raw?.preset?.sound;
    if (!raw || !sound) throw new PiPedalError('Library preset not found.');
    const ampSha = sound.amp?.sha256 ?? raw.preset?.dependencies?.find((d) => d.kind === 'amp')?.sha256;
    const resolved = ampSha ? this.curated.resolveModelBySha256(ampSha) : null;
    const model = resolved ? this.curated.model(resolved.modelId) : null;
    if (!resolved || !model) throw new PiPedalError("This preset's amp isn't in ToneGrid's amp library on this machine.");

    const skipped: string[] = [];
    const pedals = new Map((sound.pedals ?? []).map((p) => [p.id, p]));
    const pre: { capture: string; inputGain: number; outputGain: number; tilt: number }[] = [];
    for (const slot of sound.layout ?? []) {
      const pedal = slot >= 0 ? pedals.get(slot) : undefined;
      if (!pedal?.enabled) continue;
      const capture = pedal.model && /^[a-f0-9]{64}$/i.test(pedal.model) ? this.gear.captureBySha(pedal.model) : null;
      const name = capture?.pedalName ?? this.gear.pedalName(pedal.id) ?? pedal.model ?? 'Pedal';
      const tilt = Math.round(clamp(num(pedal.tone, 0), -6, 6) * 10) / 10;
      if (capture) pre.push({ capture: capture.id, inputGain: num(pedal.input, 0), outputGain: num(pedal.output, 0), tilt });
      else skipped.push(name);
    }
    const post = postPlans(sound.fx);
    skipped.push(...post.skipped);
    const ir = (sound.cabinet?.sha256 && this.gear.irBySha(sound.cabinet.sha256)) || (ampSha && this.gear.recommendedIr(ampSha)) || null;
    const name = raw.preset?.name ?? [raw.artist, raw.song, raw.part].filter(Boolean).join(' — ');

    const status = await this.pipedal.editPlay(async ({ socket, board, previewFile, setAmpInfo }) => {
      const plugins = (await this.pluginList(socket)) as unknown as PluginInfo[];
      const layout = playLayout(board);
      let id = nextInstanceId(board);
      const preItems = pre.map((plan) => {
        const item = newPluginItem(plugins, NAM_PLUGIN_URI, '', id++);
        const file = this.copyPedal(plan);
        setValues(item, { inputGain: plan.inputGain, outputGain: plan.outputGain });
        item.pathProperties = { [NAM_MODEL_FILE_URI]: pathValue(file) };
        let tilt: PedalboardItem | null = null;
        if (plan.tilt !== 0 && plugins.some((p) => p.uri === TONE_URI)) {
          tilt = newPluginItem(plugins, TONE_URI, `Tone tilt ${plan.tilt > 0 ? '+' : ''}${plan.tilt} dB`, id++);
          setValues(tilt, tiltValues(plan.tilt));
        }
        return { item, file, tilt };
      });
      const postItems = post.plans
        .filter((plan) => plugins.some((p) => p.uri === plan.uri))
        .map((plan) => {
          const item = newPluginItem(plugins, plan.uri, '', id++);
          setValues(item, plan.values);
          return item;
        });
      const amp = layout.amp!;
      const ampFile = previewFile(`c-${resolved.modelId}`, model.name, fs.readFileSync(model.file));
      const ampLevels = { inputGain: clamp(num(sound.amp?.gainDb, 0), -40, 40), outputGain: clamp(num(sound.amp?.volumeDb, 0), -40, 40) };
      setValues(amp, ampLevels);
      amp.pathProperties = { ...amp.pathProperties, [NAM_MODEL_FILE_URI]: pathValue(ampFile) };
      const cab = layout.cab!;
      const irFile = ir ? this.copyIr(ir.id) : null;
      if (irFile) cab.pathProperties = { ...cab.pathProperties, [CAB_IR_FILE_URI]: pathValue(irFile) };

      await updatePlayBoard(socket, { ...board, nextInstanceId: id }, { ...layout, pre: preItems.flatMap((p) => (p.tilt ? [p.item, p.tilt] : [p.item])), amp, post: postItems, cab });
      for (const { item, file } of preItems) await this.setPath(socket, item.instanceId, NAM_MODEL_FILE_URI, file);
      await this.setPath(socket, amp.instanceId, NAM_MODEL_FILE_URI, ampFile);
      for (const [symbol, value] of Object.entries(ampLevels)) socket.send('setControl', { clientId: -1, instanceId: amp.instanceId, symbol, value });
      if (irFile) await this.setPath(socket, cab.instanceId, CAB_IR_FILE_URI, irFile);
      setAmpInfo(ampFile, { toneId: 0, toneTitle: model.ampName, gear: model.gear, modelId: 0, modelName: model.name, curatedModelId: resolved.modelId });
    });
    this.loaded = { name, skipped };
    if (sample) return this.pipedal.playSample(sample);
    return status;
  }

  /** Saves the Play rig as a new preset in PiPedal's current bank, keeping copies of the captures it uses. */
  saveAs(name: string): Promise<PiPedalStatus> {
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) throw new PiPedalError('Give the preset a name.');
    if (trimmed === PREVIEW_PRESET_NAME || trimmed === RECORD_PRESET_NAME) throw new PiPedalError('That name belongs to one of this app\'s presets.');
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const index = await socket.request<PresetIndex>('getPresets');
      if (index.presets.some((p) => p.name === trimmed)) throw new PiPedalError(`There is already a preset named "${trimmed}" in this bank.`);
      // Preview captures are pruned, so a saved preset gets copies that stay.
      const keep = path.join(this.namDir, PLAY_SUBDIR, 'saved');
      for (const item of walk(board.items ?? [])) {
        const file = this.pathProperty(item, NAM_MODEL_FILE_URI);
        if (!file || path.dirname(path.dirname(file)) !== this.namDir || !path.basename(path.dirname(file)).startsWith('.t3k-preview')) continue;
        const copy = path.join(keep, path.basename(file));
        this.copyFile(file, copy);
        await this.setPath(socket, item.instanceId, NAM_MODEL_FILE_URI, copy);
      }
      this.storeTone(trimmed, await socket.request<Pedalboard>('currentPedalboard'), await this.pluginList(socket));
      socket.send('saveCurrentPreset', null);
      const bank = await socket.request<{ selectedBank: number }>('getBankIndex');
      await socket.request<number>('saveCurrentPresetAs', {
        clientId: -1,
        bankInstanceId: bank.selectedBank,
        name: trimmed,
        saveAfterInstanceId: index.selectedInstanceId,
      });
    });
  }

  /** Replaces the amp's capture with one from the curated amp library, keeping its levels; nothing starts playing. */
  setAmp(modelId: string): Promise<PiPedalStatus> {
    const model = this.curated.model(modelId);
    if (!model) throw new PiPedalError('Unknown amp capture.');
    return this.pipedal.editPlay(async ({ socket, board, previewFile, setAmpInfo }) => {
      const amp = playLayout(board).amp;
      if (!amp) throw new PiPedalError('The Play rig has no amp.');
      const file = previewFile(`c-${modelId}`, model.name, fs.readFileSync(model.file));
      await this.setPath(socket, amp.instanceId, NAM_MODEL_FILE_URI, file);
      setAmpInfo(file, { toneId: 0, toneTitle: model.ampName, gear: model.gear, modelId: 0, modelName: model.name, curatedModelId: modelId });
    });
  }

  /** Loads a ToneGrid cabinet IR into the cabinet and switches it on. */
  setCabinet(irId: string): Promise<PiPedalStatus> {
    if (!this.gear.ir(irId)) throw new PiPedalError('Unknown ToneGrid cabinet.');
    return this.pipedal.editPlay(async ({ socket, board }) => {
      const cab = playLayout(board).cab;
      if (!cab) throw new PiPedalError('The Play rig has no cabinet.');
      await this.setPath(socket, cab.instanceId, CAB_IR_FILE_URI, this.copyIr(irId));
      if (cab.isEnabled === false) {
        socket.send('setPedalboardItemEnable', { clientId: -1, instanceId: cab.instanceId, enabled: true });
        await socket.request('getPresets');
      }
    });
  }

  /**
   * Puts a TONE3000 model into the Play rig, as the Library does: an IR into the cabinet, a pedal capture first in
   * the chain, any other capture in place of the amp.
   */
  async useToneModel(request: { modelId: number; toneId: number; toneTitle: string; gear: string }): Promise<PiPedalStatus> {
    const model = await this.models.get(request.modelId);
    const ir = model.contentType === 'audio/wav';
    const name = fileName(model.name, request.modelId);
    const toneTitle = request.toneTitle.trim().slice(0, 200);
    const gear = request.gear.slice(0, 40);
    // The block shows the tone's photo; Play works without it.
    const photo = this.toneImages.fetch(request.toneId, request.modelId).catch((e: Error) => console.warn(`Photo of tone ${request.toneId}: ${e.message}`));
    const status = await this.pipedal.editPlay(async ({ socket, board, previewFile, setAmpInfo }) => {
      const layout = playLayout(board);
      if (ir) {
        const cab = layout.cab;
        if (!cab) throw new PiPedalError('The Play rig has no cabinet.');
        const file = this.writeTone3000File(this.irDir, request.modelId, `${name}.wav`, model.data);
        await this.setPath(socket, cab.instanceId, CAB_IR_FILE_URI, file);
        if (cab.isEnabled === false) {
          socket.send('setPedalboardItemEnable', { clientId: -1, instanceId: cab.instanceId, enabled: true });
          await socket.request('getPresets');
        }
        return;
      }
      if (gear === 'pedal') {
        const id = nextInstanceId(board);
        const item = newPluginItem((await this.pluginList(socket)) as unknown as PluginInfo[], NAM_PLUGIN_URI, toneTitle.slice(0, 60), id);
        const file = this.writeTone3000File(this.namDir, request.modelId, `${name}.nam`, model.data);
        item.pathProperties = { [NAM_MODEL_FILE_URI]: pathValue(file) };
        await updatePlayBoard(socket, { ...board, nextInstanceId: id + 1 }, { ...layout, pre: [item, ...layout.pre] });
        await this.setPath(socket, item.instanceId, NAM_MODEL_FILE_URI, file);
        return;
      }
      const amp = layout.amp;
      if (!amp) throw new PiPedalError('The Play rig has no amp.');
      const file = previewFile(String(request.modelId), model.name, model.data);
      await this.setPath(socket, amp.instanceId, NAM_MODEL_FILE_URI, file);
      setAmpInfo(file, { toneId: request.toneId, toneTitle, gear, modelId: request.modelId, modelName: model.name });
    });
    await photo;
    return status;
  }

  /** The TONE3000 model and tone of a capture or IR kept as tone3000/<model id>/… or named "<model id> - …". */
  private tone3000(file: string, toneId?: number): { modelId: number; toneId: number | null } | null {
    const folder = path.basename(path.dirname(path.dirname(file))) === 'tone3000' ? Number(path.basename(path.dirname(file))) : NaN;
    const modelId = Number.isInteger(folder) ? folder : Number(path.basename(file).match(/^(\d+) - /)?.[1]);
    if (!Number.isInteger(modelId)) return null;
    const tone = toneId && toneId > 0 ? toneId : this.toneImages.toneOf(modelId);
    this.toneImages.lookUp(modelId, tone);
    return { modelId, toneId: tone };
  }

  private toneImage(tone: { toneId: number | null } | null): string | null {
    return tone?.toneId && this.toneImages.file(tone.toneId) ? `/api/play/tone-images/${tone.toneId}` : null;
  }

  /** The tone's other models with the loaded one's architecture (A1 or A2), or null when there's nothing to switch to. */
  private toneVariants(tone: { modelId: number; toneId: number | null } | null): PlayStage['variants'] {
    const all = tone?.toneId ? this.toneImages.variants(tone.toneId) : null;
    const current = all?.find((v) => v.id === tone!.modelId);
    const same = all?.filter((v) => v.architecture === current?.architecture).sort((a, b) => a.id - b.id) ?? [];
    if (!current || same.length < 2) return null;
    return { value: `t3k:${current.id}`, choices: same.map((v) => ({ value: `t3k:${v.id}`, label: v.name })) };
  }

  /** Switches a TONE3000 pedal or amp to another model of its tone, or the amp to another capture of its curated amp. */
  async setVariant(instanceId: number, value: string): Promise<PiPedalStatus> {
    if (value.startsWith('c:')) {
      const status = await this.status();
      if (status.stages.find((s) => s.role === 'amp')?.instanceId !== instanceId) throw new PiPedalError('Curated captures are for the amp.');
      return this.setAmp(value.slice(2));
    }
    const modelId = Number(value.replace(/^t3k:/, ''));
    if (!Number.isInteger(modelId) || modelId <= 0) throw new PiPedalError('Unknown variant.');
    return this.pipedal.editPlay(async ({ socket, board, previewFile, setAmpInfo }) => {
      const layout = playLayout(board);
      const role = this.roleOf(layout, instanceId);
      const item = [...walk(board.items ?? [])].find((i) => i.instanceId === instanceId);
      const file = item?.uri === NAM_PLUGIN_URI ? this.pathProperty(item, NAM_MODEL_FILE_URI) : null;
      if (!item || !role || !file) throw new PiPedalError('That block has no capture to switch.');
      const info = this.pipedal.captureInfoFor(file);
      const tone = this.tone3000(file, info.toneId);
      if (!tone?.toneId || !this.toneImages.variants(tone.toneId)?.some((v) => v.id === modelId)) throw new PiPedalError("That variant isn't a model of this tone.");
      const model = await this.models.get(modelId);
      if (role === 'amp') {
        const next = previewFile(String(modelId), model.name, model.data);
        await this.setPath(socket, instanceId, NAM_MODEL_FILE_URI, next);
        setAmpInfo(next, { toneId: tone.toneId, toneTitle: info.toneTitle, gear: info.gear, modelId, modelName: model.name });
      } else {
        await this.setPath(socket, instanceId, NAM_MODEL_FILE_URI, this.writeTone3000File(this.namDir, modelId, `${fileName(model.name, modelId)}.nam`, model.data));
      }
      await this.toneImages.fetch(tone.toneId, modelId);
    });
  }

  /** A TONE3000 pedal capture or IR kept for the Play rig, as <folder>/.t3k-play/tone3000/<model id>/<name>. */
  private writeTone3000File(root: string, modelId: number, name: string, data: Buffer): string {
    const file = path.join(root, PLAY_SUBDIR, 'tone3000', String(modelId), name);
    if (fs.existsSync(file)) return file;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o775 });
    fs.writeFileSync(`${file}.part`, data, { mode: 0o664 });
    fs.renameSync(`${file}.part`, file);
    return file;
  }

  // ---- My Tones ---------------------------------------------------------------------------------------------------

  private get toneDir(): string {
    return path.join(this.config.dataDir, 'play-tones');
  }

  private readTone(id: string): StoredTone | null {
    if (!TONE_ID.test(id)) return null;
    try {
      return JSON.parse(fs.readFileSync(path.join(this.toneDir, `${id}.json`), 'utf8')) as StoredTone;
    } catch {
      return null;
    }
  }

  private storedTones(): StoredTone[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.toneDir).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    return names
      .map((name) => this.readTone(name.slice(0, -5)))
      .filter((tone): tone is StoredTone => tone !== null)
      .sort((a, b) => b.savedAt - a.savedAt);
  }

  /** Saved Play rigs, newest first. */
  myTones(): MyTone[] {
    return this.storedTones().map(({ ampInfo: _info, layout, blocks, ...tone }) => ({
      ...tone,
      blocks: blocks ?? this.blocks(layout),
    }));
  }

  private blocks(layout: ToneLayout, plugins = this.plugins?.list ?? []): ToneBlock[] {
    const role = (item: PedalboardItem): PlayRole =>
      item === layout.amp ? 'amp' : item === layout.cab ? 'cab' : layout.post.includes(item) ? 'post' : 'pre';
    return [...layout.pre, layout.amp, ...layout.post, layout.cab]
      .filter((item): item is PedalboardItem => Boolean(item))
      .map((item) => {
        const stage = this.stage(item, role(item), plugins.find((p) => p.uri === item.uri));
        return { role: stage.role, title: stage.title, subtitle: stage.subtitle, image: stage.image, icon: stage.icon, enabled: stage.enabled };
      });
  }

  /** The blocks a recording's guitar plays through: the Play rig as last saved in PiPedal, or a saved pedalboard. */
  recordBoard(id: string): RecordBoard | null {
    if (id === PLAY_BOARD_ID) {
      const board = this.savedPlayBoard();
      if (!board) return null;
      const layout = playLayout(board);
      const stages = this.stages(board, this.plugins?.list ?? []);
      const amp = stages.find((s) => s.role === 'amp');
      return {
        id,
        name: 'Play rig',
        amp: { title: amp?.title ?? 'Amp', subtitle: amp?.subtitle ?? null, image: amp?.image ?? null },
        stages: stages.filter((s) => s.role === 'pre' || s.role === 'post').map((s) => s.title),
        items: layoutItems({ pre: layout.pre, amp: layout.amp ?? null, post: layout.post, cab: layout.cab ?? null }),
      };
    }
    const tone = this.readTone(id);
    return tone ? { id, name: tone.name, amp: tone.amp, stages: tone.stages, items: layoutItems(tone.layout) } : null;
  }

  private bank: SavedBank | null = null;
  private savedPlay: { key: string; board: Pedalboard | null } | null = null;
  /** The Play preset PiPedal had selected last, when a bank has more than one of that name. */
  private playPresetId: number | null = null;

  /** PiPedal's current bank as it last saved it (bank files sit next to its upload folder). */
  private currentBank(): SavedBank | null {
    const dir = path.join(path.dirname(this.config.uploadsDir), 'presets');
    try {
      const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.banks'), 'utf8')) as { selectedBank?: number; entries?: { instanceId: number; name: string }[] };
      const name = index.entries?.find((e) => e.instanceId === index.selectedBank)?.name;
      if (!name) return null;
      let file = path.join(dir, `${name.replace(/ /g, '+')}.bank`);
      if (!fs.existsSync(file)) {
        const named = (f: string) => (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { name?: string }).name === name;
        file = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.bank') && named(f)) ?? '');
      }
      const key = `${file}:${fs.statSync(file).mtimeMs}`;
      if (this.bank?.key === key) return this.bank;
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { selectedPreset?: number; presets?: ({ instanceId?: number; preset?: Pedalboard } & Pedalboard)[] };
      this.bank = { key, selectedPreset: raw.selectedPreset, presets: (raw.presets ?? []).map((p) => ({ id: p.instanceId, board: p.preset ?? p })) };
      return this.bank;
    } catch {
      // Not a bank this app can read.
      return null;
    }
  }

  /** The presets in PiPedal's current bank other than this app's own and those saved from Play (listed as pedalboards). */
  async pipedalPresets(): Promise<PipedalPreset[]> {
    const bank = this.currentBank();
    if (!bank) return [];
    const plugins = await this.pipedal.readPlay((socket) => this.pluginList(socket)).catch(() => this.plugins?.list ?? []);
    const saved = new Set(this.storedTones().map((t) => t.name));
    const own = [PREVIEW_PRESET_NAME, OLD_PREVIEW_PRESET_NAME, RECORD_PRESET_NAME];
    return bank.presets
      .filter((p): p is { id: number; board: Pedalboard } => p.id !== undefined && !own.includes(p.board.name) && !saved.has(p.board.name))
      .map(({ id, board }) => {
        const blocks = this.presetBlocks(board, plugins);
        const amp = blocks.find((b) => b.role === 'amp');
        return { instanceId: id, name: board.name, amp: amp ? { title: amp.title, subtitle: amp.subtitle, image: amp.image } : null, blocks };
      });
  }

  /** A preset's blocks in signal order: the last Neural Amp Modeler is the amp, Cab IRs are cabinets. */
  private presetBlocks(board: Pedalboard, plugins: UiPlugin[]): ToneBlock[] {
    const items = [...walk(board.items ?? [])].filter((item) => !item.uri.startsWith(PEDALBOARD_SLOT_URI) && item.uri !== STREAM_TAP_URI);
    const amp = items.filter((item) => item.uri === NAM_PLUGIN_URI).at(-1);
    const at = amp ? items.indexOf(amp) : items.length;
    return items.map((item, i) => {
      const role: PlayRole = item === amp ? 'amp' : item.uri === CAB_IR_URI ? 'cab' : i < at ? 'pre' : 'post';
      const stage = this.stage(item, role, plugins.find((p) => p.uri === item.uri));
      return { role, title: stage.title, subtitle: stage.subtitle, image: stage.image, icon: stage.icon, enabled: stage.enabled };
    });
  }

  /**
   * The Play preset as PiPedal last saved it in its current bank: the selected one, else the one selected last, else
   * the first, which is the one Play switches to.
   */
  private savedPlayBoard(): Pedalboard | null {
    const bank = this.currentBank();
    if (!bank) return null;
    const { key } = bank;
    if (this.savedPlay?.key === key) return this.savedPlay.board;
    let board: Pedalboard | null = null;
    try {
      const plays = bank.presets.filter((p) => p.board.name === PREVIEW_PRESET_NAME);
      const lastFile = path.join(this.config.dataDir, 'play-preset.json');
      if (this.playPresetId === null) {
        try {
          this.playPresetId = (JSON.parse(fs.readFileSync(lastFile, 'utf8')) as { instanceId: number }).instanceId;
        } catch {
          // Not selected while this app was running yet.
        }
      }
      const selected = plays.find((p) => p.id === bank.selectedPreset);
      if (selected?.id !== undefined && selected.id !== this.playPresetId) {
        this.playPresetId = selected.id;
        fs.writeFileSync(lastFile, JSON.stringify({ instanceId: selected.id }));
      }
      board = (selected ?? plays.find((p) => p.id === this.playPresetId) ?? plays[0])?.board ?? null;
    } catch {
      // play-preset.json couldn't be written.
    }
    this.savedPlay = { key, board };
    return board;
  }

  /** Keeps the Play rig's blocks under `name`, replacing a saved tone of that name. */
  private storeTone(name: string, board: Pedalboard, plugins: UiPlugin[]): void {
    const layout = playLayout(board);
    const stages = this.stages(board, plugins);
    const amp = stages.find((s) => s.role === 'amp');
    const cab = stages.find((s) => s.role === 'cab');
    const ampFile = layout.amp ? this.pathProperty(layout.amp, NAM_MODEL_FILE_URI) : null;
    const tone: StoredTone = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name,
      savedAt: Date.now(),
      amp: { title: amp?.title ?? 'Amp', subtitle: amp?.subtitle ?? null, image: amp?.image ?? null },
      cabinet: cab && (cab.enabled || this.ownCabinet()) ? cab.title : null,
      stages: stages.filter((s) => s.role === 'pre' || s.role === 'post').map((s) => s.title),
      blocks: stages.map(({ role, title, subtitle, image, icon, enabled }) => ({ role, title, subtitle, image, icon, enabled })),
      ampInfo: ampFile ? this.pipedal.captureInfoFor(ampFile) : null,
      layout: {
        pre: layout.pre.map(unsplitItem),
        amp: layout.amp ? unsplitItem(layout.amp) : null,
        post: layout.post.map(unsplitItem),
        cab: layout.cab ? unsplitItem(layout.cab) : null,
      },
    };
    fs.mkdirSync(this.toneDir, { recursive: true });
    for (const old of this.storedTones().filter((t) => t.name === name)) fs.rmSync(path.join(this.toneDir, `${old.id}.json`), { force: true });
    fs.writeFileSync(path.join(this.toneDir, `${tone.id}.json`), JSON.stringify(tone));
  }

  /** Replaces the Play rig with a saved tone. */
  async loadMyTone(id: string): Promise<PiPedalStatus> {
    const tone = this.readTone(id);
    if (!tone) throw new PiPedalError('Saved tone not found.');
    const status = await this.pipedal.editPlay(async ({ socket, board, setAmpInfo }) => {
      const layout = playLayout(board);
      let next = nextInstanceId(board);
      const fresh = (item: PedalboardItem): PedalboardItem => ({ ...structuredClone(item), instanceId: next++ });
      const pre = tone.layout.pre.map(fresh);
      const amp = tone.layout.amp ? fresh(tone.layout.amp) : layout.amp;
      const post = tone.layout.post.map(fresh);
      const cab = tone.layout.cab ? fresh(tone.layout.cab) : layout.cab;
      await updatePlayBoard(socket, { ...board, nextInstanceId: next }, { ...layout, pre, amp, post, cab });
      for (const item of [...pre, amp, ...post, cab]) {
        for (const property of Object.keys(item?.pathProperties ?? {})) {
          const file = this.pathProperty(item!, property);
          if (file && fs.existsSync(file)) await this.setPath(socket, item!.instanceId, property, file);
        }
      }
      const ampFile = amp ? this.pathProperty(amp, NAM_MODEL_FILE_URI) : null;
      if (ampFile && tone.ampInfo) setAmpInfo(ampFile, tone.ampInfo);
    });
    this.loaded = { name: tone.name, skipped: [] };
    return status;
  }

  removeMyTone(id: string): void {
    if (!this.readTone(id)) throw new PiPedalError('Saved tone not found.');
    fs.rmSync(path.join(this.toneDir, `${id}.json`), { force: true });
  }

  // ---- Status -----------------------------------------------------------------------------------------------------

  private stages(board: Pedalboard, plugins: UiPlugin[]): PlayStage[] {
    const layout = playLayout(board);
    const stages: PlayStage[] = [];
    const add = (item: PedalboardItem | undefined, role: PlayRole) => {
      if (item) stages.push(this.stage(item, role, plugins.find((p) => p.uri === item.uri)));
    };
    for (const item of layout.pre) add(item, 'pre');
    add(layout.amp, 'amp');
    for (const item of layout.post) add(item, 'post');
    add(layout.cab, 'cab');
    return stages;
  }

  private stage(item: PedalboardItem, role: PlayRole, plugin: UiPlugin | undefined): PlayStage {
    const pluginName = plugin?.name ?? item.pluginName ?? item.uri;
    const stage: PlayStage = {
      instanceId: item.instanceId,
      role,
      uri: item.uri,
      plugin: pluginName,
      enabled: item.isEnabled !== false,
      title:
        (item.title && item.title !== pluginName ? item.title : null) ??
        PLAY_EFFECTS.find((e) => e.uri === item.uri)?.label ??
        pluginName.replace(/^TooB\s+/i, ''),
      subtitle: null,
      image: plugin ? this.pluginImages.url(plugin) : null,
      icon: this.iconUrl(plugin),
      pedal: null,
      curatedModelId: null,
      variants: null,
      controls: this.controls(item, plugin),
      file: null,
    };
    if (item.uri === NAM_PLUGIN_URI) {
      const file = this.pathProperty(item, NAM_MODEL_FILE_URI);
      const copy = file && path.dirname(path.dirname(file)) === path.join(this.namDir, PLAY_SUBDIR, 'pedals') ? this.gear.captureByCopy(path.basename(path.dirname(file)), path.basename(file)) : null;
      if (copy) {
        stage.title = copy.pedalName;
        stage.subtitle = copy.label;
        stage.pedal = { id: copy.pedalId, captureId: copy.id };
        if (this.gear.pedalImage(copy.pedalId)) stage.image = `/api/play/pedals/${encodeURIComponent(copy.pedalId)}/image`;
      } else if (file) {
        const info = this.pipedal.captureInfoFor(file);
        // A curated amp's preview copy is named "c-<model id> - <model name>", which outlasts what PiPedal last loaded.
        const curatedModelId = info.curatedModelId ?? path.basename(file).match(/^c-([0-9a-f]+) - /)?.[1];
        const model = curatedModelId ? this.curated.model(curatedModelId) : null;
        if (model && !info.curatedModelId) {
          stage.title = model.ampName;
          stage.subtitle = model.name;
        } else if (item.title && item.title !== pluginName) {
          stage.subtitle = captureName(file, false);
        } else {
          const ownTitle = item.title && item.title !== pluginName ? item.title : '';
          stage.title = info.toneTitle || ownTitle || info.modelName || captureName(file, false);
          stage.subtitle = info.modelName !== stage.title ? info.modelName : null;
        }
        stage.curatedModelId = info.curatedModelId ?? (model ? curatedModelId! : null);
        if (model) {
          stage.image = `/api/curated/amps/${encodeURIComponent(model.ampId)}/thumbnail`;
          const captures = role === 'amp' ? this.curated.variants(model.ampId) : [];
          if (captures.length > 1) stage.variants = { value: `c:${stage.curatedModelId}`, choices: captures.map((c) => ({ value: `c:${c.id}`, label: c.label })) };
        } else {
          const tone = this.tone3000(file, info.toneId);
          stage.image = this.toneImage(tone);
          stage.variants = this.toneVariants(tone);
        }
      } else {
        stage.title = role === 'amp' ? 'No amp loaded' : 'No capture loaded';
      }
    }
    // TooB Cab IR lists its extra impulse slots (impulseFile3, impulseFile2) before the main one.
    const fileProperty = plugin?.fileProperties?.find((p) => p.patchProperty === CAB_IR_FILE_URI) ?? plugin?.fileProperties?.[0];
    if (fileProperty) {
      stage.file = this.fileChoice(item, fileProperty, role === 'cab');
      const chosen = stage.file.choices.find((c) => c.value === stage.file?.value);
      const own = role === 'cab' ? this.ownCabinet() : null;
      if (own) stage.file.choices.unshift({ value: OWN_CABINET, label: own.subtitle || own.title, group: own.title });
      if (own && !item.isEnabled) {
        stage.file.value = OWN_CABINET;
        stage.title = own.title;
        stage.subtitle = own.subtitle || null;
        stage.image = own.image;
      } else if (role === 'cab') {
        stage.title = chosen?.label ?? (stage.file.value ? path.basename(stage.file.value).replace(AUDIO_FILE, '') : 'No IR loaded');
        stage.subtitle = chosen?.group ?? null;
        const ir = stage.file.value?.startsWith('tg:') ? stage.file.value.slice(3) : null;
        const loaded = ir ? null : this.pathProperty(item, fileProperty.patchProperty);
        if (ir && this.gear.cabinetImage(ir)) stage.image = `/api/play/cabinets/${encodeURIComponent(ir)}/image`;
        else if (loaded) stage.image = this.toneImage(this.tone3000(loaded));
      } else if (chosen) {
        stage.subtitle = chosen.label;
      }
    }
    return stage;
  }

  private iconUrl(plugin: UiPlugin | undefined): string {
    return (plugin && calfIconUrl(plugin.uri)) ?? `/api/play/icons/${PLUGIN_TYPE_ICONS[plugin?.plugin_type ?? ''] ?? 'fx_plugin.svg'}`;
  }

  private controls(item: PedalboardItem, plugin: UiPlugin | undefined): PlayControl[] {
    if (!plugin) return [];
    const shown =
      item.uri === NAM_PLUGIN_URI
        ? NAM_SYMBOLS
        : item.uri === 'http://two-play.com/plugins/toob-cab-ir'
          ? CAB_SYMBOLS
          : plugin.controls.filter((c) => c.is_input !== false && !c.not_on_gui && !c.trigger_property && !HIDDEN_SYMBOLS.has(c.symbol)).map((c) => c.symbol);
    return shown
      .map((symbol) => plugin.controls.find((c) => c.symbol === symbol))
      .filter((c): c is UiControl => Boolean(c))
      .map((c) => {
        const points = c.scale_points ?? [];
        // Bands of an EQ share names ("Level", "Freq"); their group tells them apart.
        const group = plugin.controls.filter((o) => o.name === c.name).length > 1 ? plugin.port_groups?.find((g) => g.symbol === c.port_group)?.name : undefined;
        return {
          symbol: c.symbol,
          name: group ? `${group} ${c.name}` : c.name,
          min: c.min_value,
          max: c.max_value,
          value: item.controlValues?.find((v) => v.key === c.symbol)?.value ?? c.default_value,
          units: UNITS[c.units ?? ''] ?? '',
          log: Boolean(c.is_logarithmic),
          toggle: Boolean(c.toggled_property),
          integer: Boolean(c.integer_property),
          options: c.enumeration_property ? points.map((p) => ({ value: p.value, label: p.label })) : null,
          labels: c.enumeration_property ? {} : Object.fromEntries(points.map((p) => [String(p.value), p.label])),
        };
      });
  }

  private fileChoice(item: PedalboardItem, property: { label?: string; directory: string; patchProperty: string }, cab: boolean): PlayFileChoice {
    const root = path.join(this.config.uploadsDir, property.directory);
    const choices: PlayFileChoice['choices'] = [];
    if (cab) {
      for (const ir of this.gear.info().cabinets) choices.push({ value: `tg:${ir.id}`, label: ir.name, group: `ToneGrid ${ir.category}` });
    }
    for (const file of listAudio(root)) choices.push({ value: `file:${path.relative(root, file).replace(/\\/g, '/')}`, label: path.basename(file).replace(AUDIO_FILE, ''), group: `PiPedal ${property.directory}` });
    const loaded = this.pathProperty(item, property.patchProperty);
    let value: string | null = null;
    if (loaded) {
      const ir = cab && path.dirname(loaded) === path.join(this.irDir, PLAY_SUBDIR) ? this.gear.irByFileName(path.basename(loaded)) : null;
      value = ir ? `tg:${ir.id}` : loaded.startsWith(root + path.sep) ? `file:${path.relative(root, loaded).replace(/\\/g, '/')}` : loaded;
    }
    return { property: property.patchProperty, label: property.label ?? 'File', value, choices };
  }

  // ---- PiPedal and files ------------------------------------------------------------------------------------------

  private roleOf(layout: ReturnType<typeof playLayout>, instanceId: number): PlayRole | null {
    if (layout.pre.some((i) => i.instanceId === instanceId)) return 'pre';
    if (layout.amp?.instanceId === instanceId) return 'amp';
    if (layout.post.some((i) => i.instanceId === instanceId)) return 'post';
    if (layout.cab?.instanceId === instanceId) return 'cab';
    return null;
  }

  private async pluginList(socket: PiPedalSocket): Promise<UiPlugin[]> {
    if (this.plugins && Date.now() - this.plugins.at < PLUGIN_TTL_MS) return this.plugins.list;
    const list = await socket.request<UiPlugin[]>('plugins');
    this.plugins = { at: Date.now(), list };
    return list;
  }

  private async setPath(socket: PiPedalSocket, instanceId: number, propertyUri: string, file: string): Promise<void> {
    await socket.request('setPatchProperty', { instanceId, propertyUri, value: { otype_: 'Path', value: file } });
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

  /** A ToneGrid pedal capture, copied into PiPedal's NAM folder as <pedal folder>/<capture file>. */
  private copyPedal(spec: { capture: string }): string {
    const capture = this.gear.capture(spec.capture)!;
    const file = path.join(this.namDir, PLAY_SUBDIR, 'pedals', capture.pedalId, path.basename(capture.file));
    this.copyFile(capture.file, file);
    return file;
  }

  private copyIr(irId: string): string {
    const ir = this.gear.ir(irId);
    if (!ir) throw new PiPedalError('Unknown ToneGrid cabinet.');
    const file = path.join(this.irDir, PLAY_SUBDIR, path.basename(ir.file));
    this.copyFile(ir.file, file);
    return file;
  }

  private copyFile(source: string, target: string): void {
    if (fs.existsSync(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o775 });
    const part = `${target}.part`;
    fs.copyFileSync(source, part);
    fs.chmodSync(part, 0o664);
    fs.renameSync(part, target);
  }
}

/** Audio files under `root`, a few folders deep, without hidden folders. */
function listAudio(root: string, depth = 3): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory() && depth > 0) out.push(...listAudio(full, depth - 1));
    else if (entry.isFile() && AUDIO_FILE.test(entry.name)) out.push(full);
  }
  return out;
}
