import type { TheoryState } from '../../theory/routes.ts';
import {
  NOTE_NAMES,
  PATTERN_COUNT,
  TRIAD_NUMERALS,
  noteAt,
  range,
  scaleName,
  scalePattern,
  triadChord,
  triadDegrees,
  triadName,
  type Scale,
} from '../../theory/theory.ts';
import { RootPicker, Section, Segmented } from './controls.tsx';
import { Fretboard, fretsFor, type FretNote } from './Fretboard.tsx';

type Props = {
  state: TheoryState;
  update: (patch: Partial<TheoryState>) => void;
};

export function TriadsView({ state, update }: Props) {
  const { index, rootNote } = state.triad;
  const setTriad = (patch: Partial<TheoryState['triad']>) => update({ triad: { ...state.triad, ...patch } });
  const scale: Scale = { type: 'full', rootNote, tonality: 'major' };
  const degrees = triadDegrees(rootNote, index);
  const chordNotes = [0, 2, 4].map((d) => NOTE_NAMES[degrees[d]]).join(' ');

  return (
    <div className="theory-view">
      <div className="theory-controls">
        <RootPicker label="Major scale" value={rootNote} onChange={(note) => setTriad({ rootNote: note })} />
        <Segmented
          label="Triad"
          value={index}
          options={TRIAD_NUMERALS.map((numeral, i) => [i, numeral] as const)}
          onChange={(i) => setTriad({ index: i })}
        />
      </div>
      <div className="theory-heading">
        <h5>
          {NOTE_NAMES[rootNote]} Major Scale – {triadName(index)}
        </h5>
        <span className="muted small">
          {triadChord(rootNote, index)}: {chordNotes}. The numbers count scale degrees from the triad's root, so the
          triad's notes are 1, 3 and 5.
        </span>
      </div>
      {range(0, PATTERN_COUNT - 1).map((pattern) => {
        const positions = scalePattern(scale, pattern);
        const notes: FretNote[] = positions.map((p) => {
          const degree = degrees.indexOf(noteAt(p)) + 1;
          return { ...p, kind: [1, 3, 5].includes(degree) ? 'primary' : 'regular', label: degree };
        });
        return (
          <Section key={pattern} title={`${triadName(index)} on ${scaleName(scale)} Pattern #${pattern + 1}`}>
            <Fretboard notes={notes} frets={fretsFor(positions, { full: true })} />
          </Section>
        );
      })}
    </div>
  );
}
