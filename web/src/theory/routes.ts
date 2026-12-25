import {
  CAGED_CHORDS,
  CAGED_VIEWS,
  NOTE_NAMES,
  SCALE_TYPES,
  TONALITIES,
  fromUriNote,
  toUriNote,
  type CagedChord,
  type CagedView,
  type Scale,
  type Tonality,
} from './theory.ts';

export const THEORY_VIEWS = ['notes', 'scales', 'caged', 'triads', 'songs'] as const;
export type TheoryView = (typeof THEORY_VIEWS)[number];

export interface TheoryState {
  view: TheoryView;
  scale: Scale;
  caged: { view: CagedView; tonality: Tonality; chord: CagedChord | null };
  triad: { index: number; rootNote: number };
  labels: 'notes' | 'intervals';
  /** Show the full scale around pentatonic and blues patterns. */
  overlay: boolean;
  shapes: 'patterns' | 'long';
}

export const DEFAULT_THEORY: TheoryState = {
  view: 'scales',
  scale: { type: 'pentatonic', rootNote: NOTE_NAMES.indexOf('E'), tonality: 'minor' },
  caged: { view: 'chord', tonality: 'major', chord: null },
  triad: { index: 0, rootNote: NOTE_NAMES.indexOf('C') },
  labels: 'notes',
  overlay: false,
  shapes: 'patterns',
};

/** Links such as #/scales/pentatonic/e/minor, #/caged/chords/major/c, #/triads/4/c, #/notes and #/songs. */
export const THEORY_HASH = /^#\/(notes|scales|caged|triads|songs)(?:\/|$)/;

export function theoryHash(s: TheoryState): string {
  switch (s.view) {
    case 'scales':
      return `#/scales/${s.scale.type}/${toUriNote(s.scale.rootNote)}/${s.scale.tonality}`;
    case 'caged':
      return `#/caged/${s.caged.view}s/${s.caged.tonality}${s.caged.chord ? `/${s.caged.chord}` : ''}`;
    case 'triads':
      return `#/triads/${s.triad.index + 1}/${toUriNote(s.triad.rootNote)}`;
    default:
      return `#/${s.view}`;
  }
}

const pick = <T extends string>(values: readonly T[], value: string | undefined): T | undefined =>
  values.find((v) => v === value);

export function parseTheoryHash(hash: string, base: TheoryState): TheoryState | null {
  if (!THEORY_HASH.test(hash)) return null;
  const [view, a, b, c] = hash
    .replace(/^#\//, '')
    .split('/')
    .map((part) => decodeURIComponent(part).toLowerCase());
  const note = (value: string | undefined, fallback: number) => {
    const n = value ? fromUriNote(value) : -1;
    return n >= 0 ? n : fallback;
  };
  switch (view) {
    case 'scales':
      return {
        ...base,
        view,
        scale: {
          type: pick(SCALE_TYPES, a) ?? base.scale.type,
          rootNote: note(b, base.scale.rootNote),
          tonality: pick(TONALITIES, c) ?? base.scale.tonality,
        },
      };
    case 'caged':
      return {
        ...base,
        view,
        caged: {
          view: pick(CAGED_VIEWS, a?.replace(/s$/, '')) ?? base.caged.view,
          tonality: pick(TONALITIES, b) ?? base.caged.tonality,
          chord: pick(CAGED_CHORDS, c) ?? null,
        },
      };
    case 'triads': {
      const index = Number(a) - 1;
      return {
        ...base,
        view,
        triad: { index: index >= 0 && index < 7 ? index : base.triad.index, rootNote: note(b, base.triad.rootNote) },
      };
    }
    default:
      return { ...base, view: view as TheoryView };
  }
}

/** The key in a track title such as "Slow Blues in A", "Jam Track in E minor" or "12 Bar Blues B Major". */
export function keyFromTitle(title: string): { rootNote: number; tonality: Tonality } | null {
  const withIn =
    /\b(?:in|In|IN|[Kk]ey(?: of)?)\s+([A-G])([#♯b♭])?(?:\s*-?\s*([Mm]inor|MINOR|[Mm]ajor|MAJOR|[Mm]in|[Mm]aj|m)(?![a-z]))?(?![\w#♯♭])/.exec(
      title,
    );
  const bare = /\b([A-G])([#♯b♭])?\s?([Mm]inor|MINOR|[Mm]ajor|MAJOR)\b/.exec(title);
  const match = withIn ?? bare;
  if (!match) return null;
  const [, letter, accidental, quality] = match;
  const shift = accidental === '#' || accidental === '♯' ? 1 : accidental ? -1 : 0;
  const tonality: Tonality = quality
    ? /^(m|min|minor)$/i.test(quality)
      ? 'minor'
      : 'major'
    : /blues/i.test(title)
      ? 'minor'
      : 'major';
  return { rootNote: (NOTE_NAMES.indexOf(letter) + shift + 12) % 12, tonality };
}
