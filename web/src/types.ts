export interface EmbeddedUser {
  id: number;
  username: string;
  display_name: string | null;
  is_verified: boolean;
  avatar_url: string | null;
  url: string;
}

/** A creator with public content, from GET /users. */
export interface PublicUser extends EmbeddedUser {
  bio: string | null;
  links: string[] | null;
  downloads_count: number;
  favorites_count: number;
  models_count: number;
  tones_count: number;
}

export interface Tone {
  id: number;
  title: string;
  description: string | null;
  user: EmbeddedUser;
  created_at: string;
  updated_at: string;
  gear: string;
  format?: string;
  platform?: string;
  images: string[] | null;
  links: string[] | null;
  license: string;
  sizes?: string[] | null;
  makes?: { id: number; name: string }[];
  tags?: { id: number; name: string }[];
  models_count: number;
  a1_models_count?: number;
  a2_models_count?: number;
  irs_count?: number;
  custom_models_count?: number;
  downloads_count: number;
  favorites_count: number;
  is_favorite?: boolean;
  url: string;
}

export interface Model {
  id: number;
  name: string;
  size: string;
  tone_id: number;
  architecture_version: string | null;
  model_url: string;
}

export interface Paginated<T> {
  data: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface Status {
  configured: boolean;
  signedIn: boolean;
  user: EmbeddedUser | null;
  uploadsDir: string;
  uploadsWritable: boolean;
  /** True when the server found ToneGrid's amp library (or a curatedDir folder) for the Library's amps. */
  curatedAvailable: boolean;
  /** True when ToneGrid's ToneBank tonebank.json is readable for the Library tab. */
  tonebankAvailable: boolean;
  namDir: string;
  irDir: string;
}

export interface Tone3000Link {
  toneId: number;
  url: string;
  label: string;
}

export type ToneBankCollection = 'tonebank' | 'classic';

export interface ToneBankCollectionInfo {
  id: ToneBankCollection;
  title: string;
  presetCount: number;
  file: string;
}

export interface ToneBankGearItem {
  kind: string;
  kindLabel: string;
  title: string;
  subtitle: string | null;
  toneId: number | null;
  toneUrl: string | null;
  curatedAmpId: string | null;
}

export interface ToneBankPresetSummary {
  id: string;
  collection: ToneBankCollection;
  collectionTitle: string;
  artist: string;
  song: string;
  part: string;
  genre: string;
  creator: string;
  displayName: string;
  curatedModelId: string | null;
  curatedAmpId: string | null;
  matchedAmpName: string | null;
  matchedModelName: string | null;
  tone3000: Tone3000Link[];
  playable: boolean;
  gearCount: number;
}

export interface ToneBankPresetDetail extends ToneBankPresetSummary {
  description: string;
  pedalNames: string[];
  bankTitle: string;
  bankVersion: string;
  gear: ToneBankGearItem[];
}

export interface ToneBankLibraryInfo {
  available: boolean;
  presetCount: number;
  genres: string[];
  collections: ToneBankCollectionInfo[];
  presets: ToneBankPresetSummary[];
}

export type DeviceState =
  | { status: 'idle' }
  | { status: 'pending'; userCode: string; verificationUri: string; verificationUriComplete: string; expiresAt: number }
  | { status: 'approved' }
  | { status: 'error'; error: string };

export interface Job {
  id: string;
  toneId: number;
  title: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  total: number;
  completed: number;
  current: string;
  error?: string;
  folder?: string;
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

export interface PiPedalStatus {
  reachable: boolean;
  error?: string;
  preset?: string;
  presetChanged?: boolean;
  previewPreset?: string;
  namPlugin?: { instanceId: number; title: string; enabled: boolean } | null;
  player?: { instanceId: number; enabled: boolean; beforeNam: boolean } | null;
  sample?: { name: string; playing: boolean } | null;
  cab?: { title: string; enabled: boolean; afterNam: boolean } | null;
  /** Neural Amp Modeler controls of the preview preset by LV2 symbol (inputGain, outputGain, gate). */
  namControls?: Record<string, number> | null;
  /** The preview preset's File Player after the NAM, which mixes a backing track with the guitar. */
  backing?: {
    instanceId: number;
    enabled: boolean;
    file: string | null;
    state: number | null;
    playing: boolean;
    position: number | null;
    duration: number | null;
    /** volFile (the track) and volIn (the guitar), in dB. */
    levels: Record<string, number>;
    midi: Record<BackingMidiAction, string | null>;
  } | null;
  preview: {
    toneId: number;
    toneTitle: string;
    gear: string;
    modelId: number;
    modelName: string;
    /** Set (with toneId and modelId 0) when the capture comes from the curated amp library. */
    curatedModelId?: string;
    /** A pedal capture, loaded into the Play preset's first pedal instead of the amp. */
    slot?: 'pedal';
    preset: string;
    returnPreset: string | null;
  } | null;
}

export type PlayRole = 'pre' | 'amp' | 'post' | 'cab';

/** A plugin control as PiPedal describes it. */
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
  options: { value: number; label: string }[] | null;
  labels: Record<string, string>;
}

export interface PlayStage {
  instanceId: number;
  role: PlayRole;
  uri: string;
  plugin: string;
  enabled: boolean;
  title: string;
  subtitle: string | null;
  image: string | null;
  /** PiPedal's icon for the plugin's type, shown when there is no picture. */
  icon: string;
  pedal: { id: string; captureId: string } | null;
  curatedModelId: string | null;
  /** Other captures of the same pedal or amp (a TONE3000 tone's models, a curated amp's captures) to switch to. */
  variants: { value: string; choices: { value: string; label: string }[] } | null;
  controls: PlayControl[];
  file: {
    property: string;
    label: string;
    value: string | null;
    choices: { value: string; label: string; group: string }[];
  } | null;
}

export interface PlayEffect {
  uri: string;
  label: string;
  /** PiPedal's type, e.g. "Distortion" or "Reverb (Stereo)". */
  type: string;
  icon: string;
  /** The plugin's picture: the player's own or its MOD GUI thumbnail. Such plugins are shown in a grid. */
  image: string | null;
  /** Where in the chain it can go: a Neural Amp Modeler or Cab IR only before the amp. */
  roles: ('pre' | 'post')[];
}

export interface PlayStatus {
  reachable: boolean;
  error?: string;
  active: boolean;
  presetName: string;
  currentPreset: string | null;
  presetChanged: boolean;
  returnPreset: string | null;
  stages: PlayStage[];
  /** The block whose output the IN meter shows (the sample File Player), or -2 for PiPedal's input. */
  inputMeter: number;
  /** Every plugin PiPedal has, as its Add plugin list shows them. */
  effects: PlayEffect[];
  loaded: { name: string; skipped: string[] } | null;
  guitars: PlayGuitar[];
  /** A pickup being recorded dry, with the seconds so far. */
  guitarRecording: { guitarId: string; pickup: string; seconds: number; maxSeconds: number } | null;
  /** The player's own speaker cabinet: the cabinet's first choice, which turns the Cab IR off. */
  cabinet: { title: string; subtitle: string; image: string | null } | null;
  /** PiPedal has the T3K Stream tap plugin, which Listen here needs. */
  streamTap: boolean;
  listen?: PlayListenStatus;
}

/** Listen here on the server: browsers listening, and whether the rig's speaker (USB out) is muted for them. */
export interface PlayListenStatus {
  listeners: number;
  muted: boolean;
  error: string | null;
}

/** A guitar's picture, with what the player wrote about it and dry recordings of its pickups. */
export interface PlayGuitar {
  id: string;
  url: string;
  selected: boolean;
  name: string;
  description: string;
  /** A 3-way switch (neck, middle, bridge) or a Stratocaster's 5-way. */
  positions: 3 | 5;
  /** The switch's positions in order, with labels that can be changed; `track` plays as a sample track. */
  pickups: { key: string; label: string; track: string | null; seconds: number | null }[];
}

export interface GuitarInfoChange {
  name?: string;
  description?: string;
  positions?: 3 | 5;
  /** Labels by position key; an empty one goes back to the position's name. */
  labels?: Record<string, string>;
}

/** A guitar's recordings for the rig's sample track list. */
export interface GuitarTracks {
  guitar: string;
  tracks: { name: string; label: string }[];
}

export interface ToneGridGearInfo {
  pedals: {
    id: string;
    name: string;
    section: string | null;
    /** ToneGrid's pedal family, e.g. "Overdrive". */
    family: string | null;
    description: string | null;
    hasImage: boolean;
    captures: { id: string; label: string; recommended: boolean }[];
  }[];
  cabinets: { id: string; name: string; pack: string; category: string; mic: string; hasImage: boolean }[];
}

/** A block of a saved pedalboard, as Play showed it. */
export interface ToneBlock {
  role: PlayRole;
  title: string;
  subtitle: string | null;
  image: string | null;
  icon: string;
  enabled: boolean;
}

/** A Play rig saved with Save as: a pedalboard, also listed under My Tones in the Library. */
export interface MyTone {
  id: string;
  name: string;
  savedAt: number;
  amp: { title: string; subtitle: string | null; image: string | null };
  cabinet: string | null;
  stages: string[];
  blocks: ToneBlock[];
}

/** A preset in PiPedal's current bank that wasn't saved from Play; loading it switches PiPedal to it. */
export interface PipedalPreset {
  instanceId: number;
  name: string;
  amp: MyTone['amp'] | null;
  blocks: ToneBlock[];
}

/** The pedalboard a recording's guitar plays through: "play" (the Play rig) or a saved pedalboard's id. */
export interface RecordBoardInfo {
  id: string;
  name: string;
  amp: MyTone['amp'];
  stages: string[];
}

export type RecordMidiAction = 'playPause' | 'record' | 'guitar';
export type RecordMixTarget = 'guitar1' | 'guitar2' | 'backing';

export interface RecordTake {
  start: number;
  end: number;
}

export interface RecordGuitar {
  /** Null when the pedalboard is gone, or PiPedal hasn't saved the Play preset yet. */
  board: RecordBoardInfo | null;
  takes: RecordTake[];
  /** dB after the amp. */
  level: number;
  muted: boolean;
  canUndo: boolean;
}

/** Two-guitar recording over a backing track in PiPedal's record preset. */
export interface RecordStatus {
  reachable: boolean;
  error?: string;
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
    /** 0 for Guitar 1, 1 for Guitar 2. */
    armed: 0 | 1;
    guitars: [RecordGuitar, RecordGuitar];
    backingLevel: number;
    latencyMs: number | null;
    returnToCursor: boolean;
  } | null;
  playing: boolean;
  recording: boolean;
  position: number;
  punchStart: number | null;
  processing: boolean;
  namControls: Record<string, number> | null;
  midi: Record<RecordMidiAction, string | null>;
  midiConnected: boolean;
  learning: RecordMidiAction | null;
  lastMidi: { action: RecordMidiAction; at: number } | null;
  latencyDefaultMs: number;
}

export type BackingMidiAction = 'play' | 'pause' | 'stop';
export type BackingTransport = 'play' | 'pause' | 'stop' | 'restart' | 'seek';

export interface BackingTrack {
  id: string;
  videoId: string;
  title: string;
  channel: string | null;
  /** The part of the video that plays, in seconds; end null plays to the end. */
  start: number;
  end: number | null;
  videoDuration: number | null;
  addedAt: number;
  status: 'queued' | 'downloading' | 'converting' | 'ready' | 'error';
  progress: number | null;
  error: string | null;
  /** The cut track on the server, once ready. */
  file: string | null;
  /** The Guitar theory song the track was added for. */
  song?: string;
}

export interface BackingSearchResult {
  videoId: string;
  title: string;
  channel: string | null;
  duration: number | null;
}

export interface BackingLibraryInfo {
  tracks: BackingTrack[];
  tools: { ytDlp: string | null; ffmpeg: boolean };
  dir: string;
}

export interface CuratedModel {
  id: string;
  /** File name without .nam, e.g. "FD-62 Clean Bright". */
  name: string;
  /** The setting part of the name, e.g. "Clean Bright". */
  label: string;
  gain: number | null;
  /** Already copied into PiPedal's NeuralAmpModels folder. */
  installed: boolean;
}

export interface CuratedAmp {
  id: string;
  name: string;
  hasThumbnail: boolean;
  creator: string | null;
  gearMake: string | null;
  gear: string;
  url: string | null;
  description: string | null;
  models: CuratedModel[];
}

export interface CuratedCategory {
  id: string;
  label: string;
  amps: CuratedAmp[];
}

/** Where the library comes from: an installed ToneGrid, or a folder set with curatedDir. */
export interface CuratedSource {
  app: 'ToneGrid' | null;
  version: string | null;
  dir: string;
}

export interface CuratedLibraryInfo {
  available: boolean;
  dir: string;
  source: CuratedSource | null;
  categories: CuratedCategory[];
}

export interface AudioSearchExample {
  key: string;
  artist: string;
  title: string;
  recordUrl: string;
  seconds: number;
  /** The TONE3000 DI clip the blog demo plays the results through. */
  input: string;
}

export interface SimilarModel {
  /** Cosine similarity to the recording: 1 is identical. */
  similarity: number;
  model: Model;
  tone: Tone;
}

export type Format = 'nam' | 'ir';
export type Architecture = '1' | '2';

export const GEAR_LABELS: Record<string, string> = {
  amp: 'Amp only',
  'amp-cab': 'Amp + Cab',
  'full-rig': 'Amp + Cab',
  pedal: 'Pedal',
  outboard: 'Outboard',
  cab: 'Cab',
  space: 'Space',
  experimental: 'Experimental',
};

export const FORMAT_LABELS: Record<string, string> = {
  nam: 'NAM',
  ir: 'IR',
  'aida-x': 'AIDA-X',
  'aa-snapshot': 'AA Snapshot',
  proteus: 'Proteus',
};

export function toneFormat(tone: Tone): string {
  return tone.format ?? tone.platform ?? '';
}

export function displayName(user: EmbeddedUser | null | undefined): string {
  return user?.display_name ?? user?.username ?? '';
}
