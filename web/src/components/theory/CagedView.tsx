import type { TheoryState } from '../../theory/routes.ts';
import {
  CAGED_CHORDS,
  cagedShape,
  cagedTemplateForm,
  cagedTemplatePart,
  chordNote,
  primaryPosition,
  range,
  type CagedChord,
  type NotePosition,
} from '../../theory/theory.ts';
import { Section, Segmented } from './controls.tsx';
import { Fretboard, fretsFor, type FretNote } from './Fretboard.tsx';

type Props = {
  state: TheoryState;
  update: (patch: Partial<TheoryState>) => void;
};

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function withRoot(positions: NotePosition[], chord: CagedChord): FretNote[] {
  const primary = primaryPosition(positions, chordNote(chord));
  return positions.map((p) => ({ ...p, kind: p === primary ? 'primary' : 'regular' }));
}

export function CagedView({ state, update }: Props) {
  const { view, tonality, chord } = state.caged;
  const setCaged = (patch: Partial<TheoryState['caged']>) => update({ caged: { ...state.caged, ...patch } });
  const views = view === 'chord' ? 'Chords' : 'Arpeggios';

  return (
    <div className="theory-view">
      <div className="theory-controls">
        <Segmented
          label="View"
          value={view}
          options={[
            ['chord', 'Chords'],
            ['arpeggio', 'Arpeggios'],
          ]}
          onChange={(value) => setCaged({ view: value })}
        />
        <Segmented
          label="Tonality"
          value={tonality}
          options={[
            ['major', 'Major'],
            ['minor', 'Minor'],
          ]}
          onChange={(value) => setCaged({ tonality: value })}
        />
        <Segmented<CagedChord | ''>
          label="Chord"
          value={chord ?? ''}
          options={[['', 'All five forms'], ...CAGED_CHORDS.map((c) => [c, `${c.toUpperCase()}${tonality === 'minor' ? 'm' : ''} template`] as const)]}
          onChange={(value) => setCaged({ chord: value || null })}
        />
      </div>

      {chord ? (
        <CagedTemplate state={state} chord={chord} />
      ) : (
        <>
          <div className="theory-heading">
            <h5>
              CAGED {title(tonality)} {views}
            </h5>
            <span className="muted small">
              The five open {view === 'chord' ? 'chord shapes' : 'arpeggio shapes'} that every {tonality}{' '}
              {view === 'chord' ? 'chord' : 'arpeggio'} on the neck is built from. Pick a template above to see one chord
              in all five.
            </span>
          </div>
          <div className="caged-grid">
            {CAGED_CHORDS.map((c) => {
              const positions = cagedShape(view, tonality, c);
              return (
                <Section key={c} title={`${c.toUpperCase()} ${tonality} ${view}`}>
                  <Fretboard notes={withRoot(positions, c)} frets={fretsFor(positions)} compact />
                </Section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function CagedTemplate({ state, chord }: { state: TheoryState; chord: CagedChord }) {
  const { view, tonality } = state.caged;
  const chordName = `${chord.toUpperCase()} ${tonality}`;
  return (
    <>
      <div className="theory-heading">
        <h5>
          {chordName} {view === 'chord' ? 'chords' : 'arpeggios'}: CAGED template
        </h5>
        <span className="muted small">
          The same {view} up the neck, moving through the {CAGED_CHORDS.map((c) => c.toUpperCase()).join(', ')} forms in turn.
        </span>
      </div>
      {range(0, CAGED_CHORDS.length).map((index) => {
        const positions = cagedTemplatePart(view, tonality, chord, index);
        const visible = positions.filter((p) => p.fret >= -1);
        const form = `"${cagedTemplateForm(chord, index).toUpperCase()}${tonality === 'minor' ? 'm' : ''}" form`;
        const name =
          view === 'arpeggio'
            ? positions.some((p) => p.fret < -1)
              ? `Open ${chordName} chord (incomplete arpeggio)`
              : `${chordName} arpeggio (${form})`
            : index === 0
              ? `Open ${chordName} chord`
              : `${chordName} (${form} barre chord)`;
        return (
          <Section key={index} title={name}>
            <Fretboard notes={withRoot(visible, chord)} frets={fretsFor(visible, { full: true })} />
          </Section>
        );
      })}
    </>
  );
}
