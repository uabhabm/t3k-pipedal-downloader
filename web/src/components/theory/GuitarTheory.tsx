import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_THEORY,
  THEORY_HASH,
  THEORY_VIEWS,
  parseTheoryHash,
  theoryHash,
  type TheoryState,
  type TheoryView,
} from '../../theory/routes.ts';
import { NOTE_NAMES, STRING_COUNT, noteAt, range, scaleName, triadName } from '../../theory/theory.ts';
import { CagedView } from './CagedView.tsx';
import { Section, Segmented } from './controls.tsx';
import { Fretboard, type FretNote } from './Fretboard.tsx';
import { ScalesView } from './ScalesView.tsx';
import { SongsView, learnedCount, type SongPlayer } from './SongsView.tsx';
import { TriadsView } from './TriadsView.tsx';

const STORAGE_KEY = 't3k.theory';

const VIEW_NAMES: Record<TheoryView, string> = {
  notes: 'Notes',
  scales: 'Scales',
  caged: 'CAGED',
  triads: 'Triads',
  songs: 'Songs',
};

function loadState(): TheoryState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      return {
        ...DEFAULT_THEORY,
        ...saved,
        scale: { ...DEFAULT_THEORY.scale, ...saved.scale },
        caged: { ...DEFAULT_THEORY.caged, ...saved.caged },
        triad: { ...DEFAULT_THEORY.triad, ...saved.triad },
      };
    }
  } catch {
    // Fall back to the defaults below.
  }
  return DEFAULT_THEORY;
}

function summary(state: TheoryState): string {
  switch (state.view) {
    case 'notes':
      return 'All notes on the fretboard';
    case 'scales':
      return scaleName(state.scale);
    case 'caged': {
      const { view, tonality, chord } = state.caged;
      const what = view === 'chord' ? 'chords' : 'arpeggios';
      return chord ? `CAGED template: ${chord.toUpperCase()} ${tonality} ${what}` : `CAGED ${tonality} ${what}`;
    }
    case 'triads':
      return `${NOTE_NAMES[state.triad.rootNote]} major scale: ${triadName(state.triad.index)}`;
    case 'songs': {
      const { learned, total } = learnedCount();
      return `Songs: ${learned} of ${total} learned`;
    }
  }
}

/**
 * Guitar theory views modelled on radzionc/guitar: every note, scales with their five patterns, CAGED chords and
 * arpeggios, triads within the major scale and a song list per topic. Each view has a link such as
 * #/scales/pentatonic/e/minor.
 */
export function GuitarTheory({ trackTitle, player }: { trackTitle: string | null; player?: SongPlayer }) {
  const [open, setOpen] = useState(() => THEORY_HASH.test(window.location.hash));
  const [state, setState] = useState<TheoryState>(() => parseTheoryHash(window.location.hash, loadState()) ?? loadState());
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    const show = () => requestAnimationFrame(() => card.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    if (THEORY_HASH.test(window.location.hash)) show();
    const onHash = () => {
      const hash = window.location.hash;
      if (!THEORY_HASH.test(hash)) return;
      setState((s) => parseTheoryHash(hash, s) ?? s);
      setOpen(true);
      show();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const { hash, pathname, search } = window.location;
    if (open) {
      const next = theoryHash(state);
      if (hash !== next && (hash.length <= 1 || THEORY_HASH.test(hash))) history.replaceState(null, '', next);
    } else if (THEORY_HASH.test(hash)) {
      history.replaceState(null, '', pathname + search);
    }
  }, [open, state]);

  const update = (patch: Partial<TheoryState>) => setState((s) => ({ ...s, ...patch }));
  const changeView = (patch: Partial<TheoryState>) => {
    update(patch);
    card.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section ref={card} className={`theory ${open ? 'open' : ''}`}>
      <button className="theory-header" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="theory-chevron">{open ? '▾' : '▸'}</span>
        <strong>Guitar theory</strong>
        <span className="muted small">{summary(state)}</span>
      </button>
      {open && (
        <div className="theory-body">
          <Segmented label="Guitar theory view" value={state.view} options={THEORY_VIEWS.map((v) => [v, VIEW_NAMES[v]] as const)} onChange={(view) => update({ view })} />
          {state.view === 'notes' && <NotesView />}
          {state.view === 'scales' && <ScalesView state={state} update={update} trackTitle={trackTitle} />}
          {state.view === 'caged' && <CagedView state={state} update={update} />}
          {state.view === 'triads' && <TriadsView state={state} update={update} />}
          {state.view === 'songs' && <SongsView state={state} update={changeView} player={player} />}
          <p className="muted small theory-credit">
            Views, patterns and song list from{' '}
            <a href="https://github.com/radzionc/guitar" target="_blank" rel="noreferrer">
              radzionc/guitar
            </a>{' '}
            (MIT). Copy the address bar to share the view you are on.
          </p>
        </div>
      )}
    </section>
  );
}

function NotesView() {
  const notes: FretNote[] = range(0, STRING_COUNT - 1).flatMap((string) =>
    range(-1, 14).map((fret) => ({ string, fret, kind: NOTE_NAMES[noteAt({ string, fret })].length > 1 ? 'extra' : 'regular' })),
  );
  return (
    <div className="theory-view">
      <Section title="Notes on the fretboard" subtitle="Standard tuning, open strings plus 15 frets. Sharps are drawn as rings; the pattern starts over at the 12th fret.">
        <Fretboard notes={notes} />
      </Section>
    </div>
  );
}
