// Guitar theory for the fretboard views. Notes, scale patterns, CAGED forms and triads are ported from
// radzionc/guitar (https://github.com/radzionc/guitar), MIT License, Copyright (c) 2023 Radzion Chachura;
// see THIRD_PARTY_NOTICES.md. The long form patterns and the scale overlay are this app's own.
//
// Conventions, as in radzionc/guitar: notes are numbered from A (0) to G# (11), strings from the high E (0) to
// the low E (5), and frets from -1 (the open string) up, so fret 0 is the first fret.

export const NOTE_NAMES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
export const NOTE_COUNT = NOTE_NAMES.length;
export const STANDARD_TUNING = [7, 2, 10, 5, 0, 7];
export const STRING_COUNT = STANDARD_TUNING.length;
/** The frets shown on a full fretboard: the open strings and frets 1 to 15. */
export const DEFAULT_FRETS = { start: -1, end: 14 };

export const TONALITIES = ['major', 'minor'] as const;
export type Tonality = (typeof TONALITIES)[number];
export const SCALE_TYPES = ['full', 'pentatonic', 'blues'] as const;
export type ScaleType = (typeof SCALE_TYPES)[number];

export interface NotePosition {
  string: number;
  fret: number;
}
export interface Scale {
  type: ScaleType;
  rootNote: number;
  tonality: Tonality;
}

export const SCALE_STEPS: Record<ScaleType, Record<Tonality, number[]>> = {
  full: { major: [2, 2, 1, 2, 2, 2, 1], minor: [2, 1, 2, 2, 1, 2, 2] },
  pentatonic: { major: [2, 2, 3, 2, 3], minor: [3, 2, 2, 3, 2] },
  blues: { major: [2, 1, 1, 3, 2, 3], minor: [3, 2, 1, 1, 3, 2] },
};
export const PATTERN_COUNT = 5;

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const rotate = <T>(array: T[], start: number): T[] => {
  const i = ((start % array.length) + array.length) % array.length;
  return [...array.slice(i), ...array.slice(0, i)];
};
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mod = (n: number) => ((n % NOTE_COUNT) + NOTE_COUNT) % NOTE_COUNT;

export const range = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

export function noteAt({ string, fret }: NotePosition): number {
  return mod(STANDARD_TUNING[string] + fret + 1);
}

function fretOf(openNote: number, note: number): number {
  return note === openNote ? -1 : mod(note - openNote) - 1;
}

export function shiftPositions(positions: NotePosition[], offset: number): NotePosition[] {
  return positions.map((p) => ({ ...p, fret: p.fret + offset }));
}

/** Moves a shape up an octave when part of it would sit below the open strings. */
export function normalizePositions(positions: NotePosition[]): NotePosition[] {
  return positions.some((p) => p.fret < -1) ? shiftPositions(positions, NOTE_COUNT) : positions;
}

export function scaleNotes(rootNote: number, steps: number[]): number[] {
  return steps.slice(0, -1).reduce((notes, step) => [...notes, mod(notes[notes.length - 1] + step)], [rootNote]);
}

export function notesOf(scale: Scale): number[] {
  return scaleNotes(scale.rootNote, SCALE_STEPS[scale.type][scale.tonality]);
}

export function blueNote(scale: Pick<Scale, 'rootNote' | 'tonality'>): number {
  const pentatonic = scaleNotes(scale.rootNote, SCALE_STEPS.pentatonic[scale.tonality]);
  return scaleNotes(scale.rootNote, SCALE_STEPS.blues[scale.tonality]).find((n) => !pentatonic.includes(n))!;
}

/** The root of the relative scale: the minor scale a minor third below a major one, and the other way round. */
export function relativeRoot({ rootNote, tonality }: Pick<Scale, 'rootNote' | 'tonality'>): number {
  return mod(rootNote + (tonality === 'minor' ? 3 : -3));
}

export function scaleName({ type, rootNote, tonality }: Scale): string {
  return [NOTE_NAMES[rootNote], capitalize(tonality), type === 'full' ? null : capitalize(type), 'Scale']
    .filter(Boolean)
    .join(' ');
}

// ---- Scale patterns ----

function pentatonicPattern(scale: Scale, index: number): NotePosition[] {
  if (scale.tonality === 'major') {
    return pentatonicPattern({ ...scale, tonality: 'minor', rootNote: relativeRoot(scale) }, index);
  }
  const steps = SCALE_STEPS.pentatonic.minor;
  const firstNote = mod(scale.rootNote + sum(steps.slice(0, index)));
  const result: NotePosition[] = [];
  for (let noteIndex = 0; noteIndex < STRING_COUNT * 2; noteIndex++) {
    const string = STRING_COUNT - Math.floor(noteIndex / 2) - 1;
    const previous = result[result.length - 1];
    let fret: number;
    if (!previous) {
      fret = fretOf(STANDARD_TUNING[string], firstNote);
    } else {
      fret = previous.fret + steps[(noteIndex + index - 1) % steps.length];
      if (noteIndex % 2 === 0) fret -= string === 1 ? 4 : 5;
    }
    result.push({ string, fret });
  }
  return normalizePositions(result);
}

const MAJOR_SCALE_PATTERNS: NotePosition[][] = [
  [[0, 1], [0, -1], [0, -2], [1, 1], [1, -1], [2, 1], [2, 0], [2, -2], [3, 1], [3, 0], [3, -2], [4, 1], [4, -1], [4, -2], [5, 1], [5, -1], [5, -2]],
  [[0, 2], [0, 1], [0, -1], [1, 2], [1, 1], [1, -1], [2, 1], [2, -1], [2, -2], [3, 1], [3, -1], [3, -2], [4, 1], [4, -1], [5, 2], [5, 1], [5, -1]],
  [[0, 2], [0, 0], [0, -1], [1, 2], [1, 0], [1, -1], [2, 1], [2, -1], [3, 2], [3, 1], [3, -1], [4, 2], [4, 1], [4, -1], [5, 2], [5, 0], [5, -1]],
  [[0, -1], [0, 1], [1, 1], [1, 2], [1, -1], [2, 1], [2, 0], [2, -2], [3, 1], [3, -1], [3, -2], [4, 1], [4, -1], [4, -2], [5, 1], [5, -1]],
  [[0, 2], [0, 1], [0, -1], [1, 2], [1, 0], [1, -1], [2, 1], [2, -1], [2, -2], [3, 1], [3, -1], [4, 2], [4, 1], [4, -1], [5, 2], [5, 1], [5, -1]],
].map((pattern) => pattern.map(([string, fret]) => ({ string, fret })));

function fullPattern(scale: Scale, index: number): NotePosition[] {
  if (scale.tonality === 'minor') {
    return fullPattern({ ...scale, tonality: 'major', rootNote: relativeRoot(scale) }, index);
  }
  const distances = rotate(CAGED_TEMPLATE_DISTANCES.major, CAGED_CHORDS.indexOf('e'));
  const offset = scale.rootNote - STANDARD_TUNING[STRING_COUNT - 1] + sum(distances.slice(0, index));
  return normalizePositions(shiftPositions(MAJOR_SCALE_PATTERNS[index], offset));
}

function bluesPattern(scale: Scale, index: number): NotePosition[] {
  const pentatonic = pentatonicPattern(scale, index);
  const blue = blueNote(scale);
  const result: NotePosition[] = [];
  pentatonic.forEach((position, i) => {
    result.push(position);
    const note = noteAt(position);
    if (i === 0 && note - 1 === blue) {
      result.push({ string: position.string, fret: position.fret - 1 });
    } else if (i < pentatonic.length - 1 && note + 1 === blue) {
      result.push({ string: position.string, fret: position.fret + 1 });
    }
  });
  return normalizePositions(result);
}

export function scalePattern(scale: Scale, index: number): NotePosition[] {
  return scale.type === 'full' ? fullPattern(scale, index) : scale.type === 'blues' ? bluesPattern(scale, index) : pentatonicPattern(scale, index);
}

/**
 * Pentatonic long form: three notes per string, starting on the low E string at the start of the same-numbered
 * pattern, so the shape runs diagonally up the neck through the patterns.
 */
export function pentatonicLongForm(scale: Scale, index: number): NotePosition[] {
  const pattern = pentatonicPattern(scale, index);
  const notes = scaleNotes(scale.rootNote, SCALE_STEPS.pentatonic[scale.tonality]);
  const low = STRING_COUNT - 1;
  let fret = Math.min(...pattern.filter((p) => p.string === low).map((p) => p.fret));
  if (fret >= 11) fret -= NOTE_COUNT;
  const result: NotePosition[] = [];
  let pitch = fret + 1;
  for (let string = low; string >= 0; string--) {
    for (let i = 0; i < 3; i++) {
      if (result.length > 0) {
        pitch++;
        while (!notes.includes(mod(STANDARD_TUNING[low] + pitch))) pitch++;
      }
      result.push({ string, fret: pitch - OPEN_PITCH[string] - 1 });
    }
  }
  return result.filter((p) => p.fret < LAST_FRET);
}

/** Semitones from the open low E to each open string. */
const OPEN_PITCH = [24, 19, 15, 10, 5, 0];
/** The 24th fret, the highest on most guitars. */
const LAST_FRET = 23;

/**
 * The notes of the full scale inside a pattern's frets, for showing a pentatonic or blues pattern in context. With
 * `perString`, each string only gets the frets its own notes span, which suits the diagonal long-form shapes.
 */
export function fullScaleAround(scale: Scale, pattern: NotePosition[], { perString = false } = {}): NotePosition[] {
  const notes = notesOf({ ...scale, type: 'full' });
  const span = (ps: NotePosition[]) => [Math.min(...ps.map((p) => p.fret)), Math.max(...ps.map((p) => p.fret))];
  const taken = new Set(pattern.map((p) => `${p.string}:${p.fret}`));
  return range(0, STRING_COUNT - 1).flatMap((string) => {
    const own = pattern.filter((p) => p.string === string);
    if (perString && own.length === 0) return [];
    const [lo, hi] = span(perString ? own : pattern);
    return range(lo, hi)
      .map((fret) => ({ string, fret }))
      .filter((p) => notes.includes(noteAt(p)) && !taken.has(`${p.string}:${p.fret}`));
  });
}

/** Every position of the given notes on the frets shown. */
export function positionsOf(notes: number[], frets = DEFAULT_FRETS): NotePosition[] {
  return range(0, STRING_COUNT - 1).flatMap((string) =>
    range(frets.start, frets.end)
      .map((fret) => ({ string, fret }))
      .filter((p) => notes.includes(noteAt(p))),
  );
}

const DEGREES = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
export function degreeName(note: number, rootNote: number): string {
  return DEGREES[mod(note - rootNote)];
}

// ---- CAGED ----

export const CAGED_VIEWS = ['chord', 'arpeggio'] as const;
export type CagedView = (typeof CAGED_VIEWS)[number];
export const CAGED_CHORDS = ['c', 'a', 'g', 'e', 'd'] as const;
export type CagedChord = (typeof CAGED_CHORDS)[number];

type Shapes = Record<Tonality, Record<CagedChord, NotePosition[]>>;
const shape = (...pairs: Array<[number, number]>) => pairs.map(([string, fret]) => ({ string, fret }));

const OPEN_CAGED_CHORDS: Shapes = {
  major: {
    c: shape([0, -1], [1, 0], [2, -1], [3, 1], [4, 2]),
    a: shape([0, -1], [1, 1], [2, 1], [3, 1], [4, -1]),
    g: shape([0, 2], [1, -1], [2, -1], [3, -1], [4, 1], [5, 2]),
    e: shape([0, -1], [1, -1], [2, 0], [3, 1], [4, 1], [5, -1]),
    d: shape([0, 1], [1, 2], [2, 1], [3, -1]),
  },
  minor: {
    c: shape([0, -1], [1, 0], [2, -1], [3, 0], [4, 2]),
    a: shape([0, -1], [1, 0], [2, 1], [3, 1], [4, -1]),
    g: shape([0, 2], [1, 2], [2, -1], [3, -1], [4, 1], [5, 2]),
    e: shape([0, -1], [1, -1], [2, -1], [3, 1], [4, 1], [5, -1]),
    d: shape([0, 0], [1, 2], [2, 1], [3, -1]),
  },
};

const CAGED_ARPEGGIOS: Shapes = {
  major: {
    c: shape([0, -1], [0, 2], [1, 0], [2, -1], [3, 1], [4, 2], [5, -1], [5, 2]),
    a: shape([0, -1], [1, 1], [2, 1], [3, -2], [3, 1], [4, -1], [5, -1]),
    g: shape([0, 2], [1, -1], [1, 2], [2, -1], [3, -1], [4, 1], [5, 2]),
    e: shape([0, -1], [1, -1], [2, 0], [3, 1], [4, 1], [4, -2], [5, -1]),
    d: shape([0, 1], [1, 2], [2, 1], [2, -2], [3, -1], [4, -1], [5, 1]),
  },
  minor: {
    c: shape([0, 2], [1, 3], [1, 0], [2, -1], [3, 0], [4, 2], [5, 2]),
    a: shape([0, -1], [1, 0], [2, 1], [3, 1], [4, 2], [4, -1], [5, -1]),
    g: shape([0, 2], [1, 2], [2, -1], [2, 2], [3, -1], [4, 0], [5, 2]),
    e: shape([0, 2], [0, -1], [1, -1], [2, -1], [3, 1], [4, 1], [5, 2], [5, -1]),
    d: shape([0, 0], [1, 2], [2, 1], [3, -1], [3, 2], [4, -1], [5, 0]),
  },
};

const CAGED_SHAPES: Record<CagedView, Shapes> = { chord: OPEN_CAGED_CHORDS, arpeggio: CAGED_ARPEGGIOS };

const CAGED_TEMPLATE_DISTANCES: Record<Tonality, number[]> = { major: [3, 2, 3, 2, 2], minor: [3, 2, 3, 2, 2] };

const CAGED_TEMPLATE_OPEN_CHORDS: Shapes = {
  major: { ...OPEN_CAGED_CHORDS.major, d: shape([0, 1], [1, 2], [2, 1], [3, -1], [4, -1], [5, 1]) },
  minor: { ...OPEN_CAGED_CHORDS.minor, d: shape([0, 0], [1, 2], [2, 1], [3, -1], [4, -1], [5, 0]) },
};

const CAGED_TEMPLATE_BARRE_CHORDS: Shapes = {
  major: { ...OPEN_CAGED_CHORDS.major, d: shape([1, 2], [2, 1], [3, -1], [4, -1], [5, 1]) },
  minor: { ...OPEN_CAGED_CHORDS.minor },
};

export function chordNote(chord: CagedChord): number {
  return NOTE_NAMES.indexOf(chord.toUpperCase());
}

export function cagedShape(view: CagedView, tonality: Tonality, chord: CagedChord): NotePosition[] {
  return normalizePositions(CAGED_SHAPES[view][tonality][chord]);
}

/** The CAGED form used for part `index` (0 to 5) of a chord's template: the chord's own form, then the next ones. */
export function cagedTemplateForm(chord: CagedChord, index: number): CagedChord {
  return CAGED_CHORDS[(CAGED_CHORDS.indexOf(chord) + index) % CAGED_CHORDS.length];
}

export function cagedTemplatePart(view: CagedView, tonality: Tonality, chord: CagedChord, index: number): NotePosition[] {
  const form = cagedTemplateForm(chord, index);
  const distances = rotate(CAGED_TEMPLATE_DISTANCES[tonality], CAGED_CHORDS.indexOf(chord));
  const open =
    view === 'arpeggio'
      ? CAGED_ARPEGGIOS[tonality][form]
      : (index === 0 ? CAGED_TEMPLATE_OPEN_CHORDS : CAGED_TEMPLATE_BARRE_CHORDS)[tonality][form];
  return shiftPositions(open, sum(distances.slice(0, index)));
}

/** The chord's root on the lowest string that has it, which is drawn as the main note. */
export function primaryPosition(positions: NotePosition[], note: number): NotePosition | undefined {
  return [...positions].sort((a, b) => b.string - a.string).find((p) => noteAt(p) === note);
}

// ---- Triads ----

export const TRIAD_NUMERALS = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
const TRIAD_QUALITIES = ['major', 'minor', 'minor', 'major', 'major', 'minor', 'diminished'];

export function triadName(index: number): string {
  const quality = TRIAD_QUALITIES[index];
  return [TRIAD_NUMERALS[index], capitalize(quality), 'Triad'].join(' ');
}

/** The triad's chord name in a major key, such as "Dm" for ii in C. */
export function triadChord(rootNote: number, index: number): string {
  const note = scaleNotes(rootNote, SCALE_STEPS.full.major)[index];
  const suffix = { major: '', minor: 'm', diminished: '°' }[TRIAD_QUALITIES[index] as 'major' | 'minor' | 'diminished'];
  return `${NOTE_NAMES[note]}${suffix}`;
}

/** Scale degrees counted from the triad's root, so the triad's notes are 1, 3 and 5. */
export function triadDegrees(rootNote: number, index: number): number[] {
  return rotate(scaleNotes(rootNote, SCALE_STEPS.full.major), index);
}

// ---- Fretboard geometry ----

export const TOTAL_FRETS = 22;

function fretPosition(n: number): number {
  return 1 - 1 / Math.pow(2, n / 12);
}

/** Where fret `index` starts and ends, from 0 to 1 across the visible frets, with real fret spacing. */
export function fretSpan(index: number, frets: { start: number; end: number }): { start: number; end: number } {
  const total = fretPosition(TOTAL_FRETS);
  const from = fretPosition(Math.max(frets.start, 0)) / total;
  const to = fretPosition(frets.end + 1) / total;
  const scale = (n: number) => (fretPosition(n) / total - from) / (to - from);
  return { start: scale(index), end: scale(index + 1) };
}

export function fretMarkers(frets: { start: number; end: number }): Array<{ index: number; double: boolean }> {
  return range(Math.max(frets.start, 0), frets.end).flatMap<{ index: number; double: boolean }>((index) => {
    const n = (index + 1) % NOTE_COUNT;
    if ([3, 5, 7, 9].includes(n)) return [{ index, double: false }];
    if (n === 0) return [{ index, double: true }];
    return [];
  });
}

// ---- Links ----

export function toUriNote(note: number): string {
  return NOTE_NAMES[mod(note)].replace('#', '-sharp').toLowerCase();
}

export function fromUriNote(value: string): number {
  return NOTE_NAMES.indexOf(value.replace('-sharp', '#').toUpperCase());
}
