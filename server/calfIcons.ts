import fs from 'node:fs';
import path from 'node:path';

const CALF_URI = /^http:\/\/calf\.sourceforge\.net\/plugins\/([A-Za-z0-9]+)$/;
/** The category icons of Calf's manual, installed with the calf-plugins package. */
const ICON_DIR = '/usr/share/doc/calf/images/icons';

/** Calf plugins by the categories of its manual (scripts/manual.js); it leaves out ReverseDelay, MultibandEnhancer and MultiSpread. */
const CATEGORIES: Record<string, string[]> = {
  synthesizer: ['Monosynth', 'Organ'],
  modulation: ['MultiChorus', 'Phaser', 'Flanger', 'RotarySpeaker', 'Pulsator', 'RingModulator'],
  delay: ['Reverb', 'VintageDelay', 'CompensationDelay', 'ReverseDelay'],
  dynamics: [
    'Compressor',
    'MonoCompressor',
    'MultibandCompressor',
    'SidechainCompressor',
    'Deesser',
    'Gate',
    'MultibandGate',
    'SidechainGate',
    'Limiter',
    'MultibandLimiter',
    'SidechainLimiter',
    'TransientDesigner',
  ],
  filters: ['Filter', 'Filterclavier', 'EnvelopeFilter', 'Emphasis', 'Equalizer5Band', 'Equalizer8Band', 'Equalizer12Band', 'Equalizer30Band', 'Vocoder'],
  distortion: ['Saturator', 'Exciter', 'BassEnhancer', 'TapeSimulator', 'Vinyl', 'Crusher', 'PsyClipper', 'MultibandEnhancer'],
  tools: ['MonoInput', 'StereoTools', 'HaasEnhancer', 'Analyzer', 'MultiSpread', 'XOver2Band', 'XOver3Band', 'XOver4Band'],
};
const CATEGORY_OF = new Map(Object.entries(CATEGORIES).flatMap(([category, ids]) => ids.map((id) => [id, category] as const)));

/** The PNG of a category, or null when it's unknown or Calf's manual isn't installed. */
export function calfIconFile(category: string): string | null {
  if (!Object.hasOwn(CATEGORIES, category)) return null;
  const file = path.join(ICON_DIR, `${category}.png`);
  return fs.existsSync(file) ? file : null;
}

/** The icon of a Calf plugin's category, or null for other plugins. */
export function calfIconUrl(uri: string): string | null {
  const category = CATEGORY_OF.get(uri.match(CALF_URI)?.[1] ?? '');
  return category && calfIconFile(category) ? `/api/play/icons/calf/${category}` : null;
}
