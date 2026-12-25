import { useMemo } from 'react';
import { keyFromTitle, type TheoryState } from '../../theory/routes.ts';
import {
  NOTE_NAMES,
  PATTERN_COUNT,
  blueNote,
  degreeName,
  fullScaleAround,
  noteAt,
  notesOf,
  pentatonicLongForm,
  positionsOf,
  range,
  relativeRoot,
  scaleName,
  scalePattern,
  type NotePosition,
  type Scale,
} from '../../theory/theory.ts';
import { RootPicker, Section, Segmented } from './controls.tsx';
import { Fretboard, fretsFor, type FretNote } from './Fretboard.tsx';

type Props = {
  state: TheoryState;
  update: (patch: Partial<TheoryState>) => void;
  trackTitle: string | null;
};

export function ScalesView({ state, update, trackTitle }: Props) {
  const { scale, labels, overlay, shapes } = state;
  const setScale = (patch: Partial<Scale>) => update({ scale: { ...scale, ...patch } });
  const canOverlay = scale.type !== 'full';
  const showOverlay = canOverlay && overlay;
  const longForm = shapes === 'long' && scale.type === 'pentatonic';
  const name = scaleName(scale);
  const blue = scale.type === 'blues' ? blueNote(scale) : null;

  const toNotes = (positions: NotePosition[], extras: NotePosition[] = []): FretNote[] => {
    const label = (p: NotePosition) => (labels === 'intervals' ? degreeName(noteAt(p), scale.rootNote) : undefined);
    return [
      ...extras.map((p) => ({ ...p, kind: 'extra' as const, label: label(p) })),
      ...positions.map((p) => {
        const note = noteAt(p);
        return { ...p, kind: note === scale.rootNote ? ('primary' as const) : note === blue ? ('blue' as const) : ('regular' as const), label: label(p) };
      }),
    ];
  };

  const neck = useMemo(() => {
    const positions = positionsOf(notesOf(scale));
    const extras = showOverlay ? positionsOf(notesOf({ ...scale, type: 'full' })).filter((p) => !positions.some((q) => q.string === p.string && q.fret === p.fret)) : [];
    return { positions, extras };
  }, [scale, showOverlay]);

  const patterns = useMemo(
    () =>
      range(0, PATTERN_COUNT - 1).map((index) => {
        const positions = longForm ? pentatonicLongForm(scale, index) : scalePattern(scale, index);
        return { positions, extras: showOverlay ? fullScaleAround(scale, positions, { perString: longForm }) : [] };
      }),
    [scale, longForm, showOverlay],
  );

  const relative: Scale = { ...scale, rootNote: relativeRoot(scale), tonality: scale.tonality === 'major' ? 'minor' : 'major' };
  const trackKey = trackTitle ? keyFromTitle(trackTitle) : null;
  const extraDegrees = scale.tonality === 'minor' ? '2 and ♭6' : '4 and 7';

  return (
    <div className="theory-view">
      <div className="theory-controls">
        <RootPicker value={scale.rootNote} onChange={(rootNote) => setScale({ rootNote })} />
        <Segmented
          label="Scale type"
          value={scale.type}
          options={[
            ['full', 'Full scale'],
            ['pentatonic', 'Pentatonic'],
            ['blues', 'Blues'],
          ]}
          onChange={(type) => setScale({ type })}
        />
        <Segmented
          label="Tonality"
          value={scale.tonality}
          options={[
            ['major', 'Major'],
            ['minor', 'Minor'],
          ]}
          onChange={(tonality) => setScale({ tonality })}
        />
        <Segmented
          label="Labels"
          value={labels}
          options={[
            ['notes', 'Notes'],
            ['intervals', 'Intervals'],
          ]}
          onChange={(value) => update({ labels: value })}
        />
        {canOverlay && (
          <label className="theory-check">
            <input type="checkbox" checked={overlay} onChange={(e) => update({ overlay: e.target.checked })} /> Show the full scale
          </label>
        )}
        {trackKey && (trackKey.rootNote !== scale.rootNote || trackKey.tonality !== scale.tonality) && (
          <button className="btn small" onClick={() => setScale({ rootNote: trackKey.rootNote, tonality: trackKey.tonality })}>
            Use the track's key: {NOTE_NAMES[trackKey.rootNote]} {trackKey.tonality}
          </button>
        )}
      </div>

      <Section
        title={name}
        subtitle={
          scale.type === 'blues' ? (
            <>
              {scaleName({ ...scale, type: 'pentatonic' })} + {NOTE_NAMES[blue!]} (blue note)
            </>
          ) : (
            <button className="link" onClick={() => setScale(relative)}>
              Same notes as in {scaleName(relative)}
            </button>
          )
        }
      >
        <Fretboard notes={toNotes(neck.positions, neck.extras)} />
        <Legend scale={scale} overlay={showOverlay} extraDegrees={extraDegrees} />
      </Section>

      <div className="theory-heading">
        <h5>
          {name} {longForm ? 'long form' : 'patterns'}
        </h5>
        {scale.type === 'pentatonic' && (
          <Segmented
            label="Shapes"
            value={shapes}
            options={[
              ['patterns', 'Patterns'],
              ['long', 'Long form'],
            ]}
            onChange={(value) => update({ shapes: value })}
          />
        )}
        <span className="muted small">
          {longForm
            ? 'Three notes per string, each starting where the same-numbered pattern starts and sliding up through the next ones.'
            : scale.type === 'full'
              ? `${PATTERN_COUNT} positions across the neck.`
              : scale.tonality === 'minor'
                ? `${PATTERN_COUNT} essential shapes for guitar solos. Pattern 1 starts on the root.`
                : `${PATTERN_COUNT} essential shapes for guitar solos. They are the relative minor's patterns, so pattern 1 starts on the 6th (${NOTE_NAMES[relativeRoot(scale)]}).`}
        </span>
      </div>
      {patterns.map(({ positions, extras }, index) => (
        <Section key={index} title={`${name} ${longForm ? 'long form' : 'pattern'} #${index + 1}`}>
          <Fretboard notes={toNotes(positions, extras)} frets={fretsFor([...positions, ...extras], { full: true })} />
        </Section>
      ))}
    </div>
  );
}

function Legend({ scale, overlay, extraDegrees }: { scale: Scale; overlay: boolean; extraDegrees: string }) {
  return (
    <div className="theory-legend small">
      <span>
        <i className="legend-dot primary" /> Root ({NOTE_NAMES[scale.rootNote]})
      </span>
      <span>
        <i className="legend-dot" /> Scale note
      </span>
      {scale.type === 'blues' && (
        <span>
          <i className="legend-dot blue" /> Blue note
        </span>
      )}
      {overlay && (
        <span>
          <i className="legend-dot extra" /> Rest of the {scale.tonality} scale ({extraDegrees})
        </span>
      )}
    </div>
  );
}
