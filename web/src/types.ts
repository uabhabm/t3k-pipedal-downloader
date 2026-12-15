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
  namDir: string;
  irDir: string;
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
  preview: {
    toneId: number;
    toneTitle: string;
    gear: string;
    modelId: number;
    modelName: string;
    preset: string;
    returnPreset: string | null;
  } | null;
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
