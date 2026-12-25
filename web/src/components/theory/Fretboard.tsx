import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import {
  DEFAULT_FRETS,
  NOTE_NAMES,
  STRING_COUNT,
  fretMarkers,
  fretSpan,
  noteAt,
  range,
  type NotePosition,
} from '../../theory/theory.ts';

/** regular: a note of the shape; primary: the root; blue: the blues scale's blue note; extra: a note shown for
 * context, such as the full scale around a pentatonic pattern; faded: a note outside the current shape. */
export type NoteKind = 'regular' | 'primary' | 'blue' | 'extra' | 'faded';

export interface FretNote extends NotePosition {
  kind?: NoteKind;
  label?: ReactNode;
}

interface Frets {
  start: number;
  end: number;
}

const STRINGS_OFFSET = 0.06;
const STRING_THICKNESS = [0.1, 0.15, 0.25, 0.4, 0.7, 1];
const stringTop = (string: number) => `${((string / (STRING_COUNT - 1)) * (1 - STRINGS_OFFSET * 2) + STRINGS_OFFSET) * 100}%`;
const percent = (value: number) => `${value * 100}%`;

/** The frets a shape needs: at least `min` frets from its lowest one, or the default board when it starts low. */
export function fretsFor(positions: NotePosition[], { min = 4, full = false } = {}): Frets {
  const lo = Math.min(...positions.map((p) => p.fret));
  const hi = Math.max(...positions.map((p) => p.fret));
  if (full) return { start: DEFAULT_FRETS.start, end: Math.max(DEFAULT_FRETS.end, hi) };
  return { start: lo, end: Math.max(hi, lo + min) };
}

/**
 * A guitar neck with notes on it, high E string at the top. Fret spacing, markers and note placement follow
 * radzionc/guitar's fretboard.
 */
export function Fretboard({ notes, frets = DEFAULT_FRETS, compact = false }: { notes: FretNote[]; frets?: Frets; compact?: boolean }) {
  const showOpen = frets.start < 0;
  const showNut = frets.start < 1;
  const visible = range(Math.max(frets.start, 0), frets.end);
  const style = { '--fb-frets': visible.length } as CSSProperties;
  const board = useRef<HTMLDivElement>(null);
  const shape = notes
    .filter((n) => n.kind !== 'extra')
    .map((n) => n.fret)
    .sort((a, b) => a - b);
  const shapeKey = `${frets.start}:${frets.end}:${shape[0]}:${shape[shape.length - 1]}`;

  // On a narrow screen the neck scrolls sideways; start with the shape in view rather than the nut.
  useLayoutEffect(() => {
    const el = board.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const dots = [...el.querySelectorAll<HTMLElement>('.fb-note:not(.extra)')];
    if (dots.length === 0) return;
    const origin = el.getBoundingClientRect().left - el.scrollLeft;
    const lefts = dots.map((d) => d.getBoundingClientRect().left - origin);
    const rights = dots.map((d) => d.getBoundingClientRect().right - origin);
    const [from, to] = [Math.min(...lefts), Math.max(...rights)];
    el.scrollLeft = to - from > el.clientWidth ? 0 : Math.max(0, (from + to) / 2 - el.clientWidth / 2);
  }, [shapeKey]);

  const left = (fret: number) =>
    fret === -1 ? 'calc(-1 * var(--fb-nut) - var(--fb-note) / 2 - 2px)' : `calc(${percent(fretSpan(fret, frets).end)} - var(--fb-note) / 2 - 2px)`;

  return (
    <div ref={board} className={`fretboard ${compact ? 'compact' : ''}`} style={style}>
      <div className="fb-inner">
        <div className="fb-neck">
          {showOpen && <div className="fb-open" />}
          {showNut && <div className="fb-nut" />}
          <div className="fb-frets">
            {visible.map((index) => (
              <div key={index} className="fb-fret" style={{ left: percent(fretSpan(index, frets).end) }} />
            ))}
            {fretMarkers(frets).map(({ index, double }) => {
              const { start, end } = fretSpan(index, frets);
              return (
                <div key={index} className={`fb-marker ${double ? 'double' : ''}`} style={{ left: percent((start + end) / 2) }}>
                  <i />
                  {double && <i />}
                </div>
              );
            })}
            {range(0, STRING_COUNT - 1).map((string) => (
              <div
                key={string}
                className={`fb-string ${string > 2 ? 'wound' : ''} ${showNut ? 'to-nut' : ''}`}
                style={{ top: stringTop(string), height: `calc(var(--fb-thickest) * ${STRING_THICKNESS[string]})` }}
              />
            ))}
            {notes
              .filter((n) => n.fret >= frets.start && n.fret <= frets.end)
              .map((n) => (
                <span
                  key={`${n.string}:${n.fret}`}
                  className={`fb-note ${n.kind ?? 'regular'}`}
                  style={{ top: stringTop(n.string), left: left(n.fret) }}
                >
                  {n.label ?? NOTE_NAMES[noteAt(n)]}
                </span>
              ))}
          </div>
        </div>
        <div className="fb-numbers">
          {showOpen && <div className="fb-open" />}
          {showNut && <div className="fb-nut-space" />}
          <div className="fb-frets">
            {visible.map((index) => {
              const { start, end } = fretSpan(index, frets);
              return (
                <span key={index} style={{ left: percent((start + end) / 2) }} className={(index + 1) % 12 === 0 ? 'octave' : ''}>
                  {index + 1}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
