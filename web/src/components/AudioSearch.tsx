import { useEffect, useMemo, useRef, useState } from 'react';
import { api, exampleAudioUrl } from '../api.ts';
import { MAX_SECONDS, MIN_SECONDS, toSearchWav } from '../searchWav.ts';
import { GEAR_LABELS, displayName, type AudioSearchExample, type LibraryEntry, type SimilarModel } from '../types.ts';
import { PiPedalBar, RigPlayButton, SAMPLE_NAMES, usePiPedalPreview } from './PiPedalPreview.tsx';

const GEARS = ['', 'amp', 'amp-cab', 'pedal', 'outboard', 'cab', 'space', 'experimental'];
const FILTERS_KEY = 't3k.soundSearchFilters';

interface Filters {
  gear: string;
  popularOnly: boolean;
}

function loadFilters(): Filters {
  try {
    const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}') as Partial<Filters>;
    return {
      gear: GEARS.includes(String(saved.gear)) ? String(saved.gear) : '',
      popularOnly: saved.popularOnly ?? true,
    };
  } catch {
    return { gear: '', popularOnly: true };
  }
}

type Phase = 'idle' | 'preparing' | 'uploading' | 'searching';
const PHASE_LABELS: Record<Phase, string> = {
  idle: '',
  preparing: 'Converting the recording…',
  uploading: 'Uploading to TONE3000 and listening…',
  searching: 'Finding the closest captures…',
};

type Query = { kind: 'example'; example: AudioSearchExample } | { kind: 'file'; name: string; url: string };

interface Props {
  visible: boolean;
  library: LibraryEntry[];
  /** Only captures by this username, or every creator. */
  creator: string;
  onClearCreator: () => void;
  onOpenTone: (toneId: number) => void;
  onQueued: () => void;
}

/** TONE3000 search by audio: a recording in, the closest NAM A2 captures out, each playable on PiPedal. */
export function AudioSearch({ visible, library, creator, onClearCreator, onOpenTone, onQueued }: Props) {
  const [examples, setExamples] = useState<AudioSearchExample[] | null>(null);
  const [examplesError, setExamplesError] = useState<string | null>(null);
  const [query, setQuery] = useState<Query | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [embedding, setEmbedding] = useState<number[] | null>(null);
  const [trimmed, setTrimmed] = useState(false);
  const [gear, setGear] = useState(() => loadFilters().gear);
  const [popularOnly, setPopularOnly] = useState(() => loadFilters().popularOnly);
  const [results, setResults] = useState<SimilarModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState<Set<number>>(new Set());
  // Each upload is stored by TONE3000, so a riff is only uploaded once per session.
  const embeddings = useRef(new Map<string, number[]>());
  const searchId = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const rig = usePiPedalPreview(null, visible && results !== null);

  useEffect(() => {
    if (!visible || examples !== null) return;
    api
      .audioSearchExamples()
      .then(setExamples)
      .catch((e) => {
        setExamples([]);
        setExamplesError((e as Error).message);
      });
  }, [visible, examples]);

  const installedModelIds = useMemo(() => new Set(library.flatMap((e) => e.files.map((f) => f.modelId))), [library]);

  const findSimilar = async (vector: number[], id: number, filters: Filters) => {
    setPhase('searching');
    const list = await api.similarModels(vector, { ...filters, creator });
    if (id === searchId.current) setResults(list);
  };

  /** Searches again with the vector already computed, so the recording isn't uploaded again. */
  const refine = (vector: number[], filters: Filters) => {
    const id = ++searchId.current;
    setError(null);
    findSimilar(vector, id, filters)
      .catch((e) => id === searchId.current && setError((e as Error).message))
      .finally(() => id === searchId.current && setPhase('idle'));
  };

  const searchedCreator = useRef(creator);
  useEffect(() => {
    if (searchedCreator.current === creator) return;
    searchedCreator.current = creator;
    if (embedding) refine(embedding, { gear, popularOnly });
  }, [creator]);

  const search = async (next: Query, cacheKey: string | null, load: () => Promise<ArrayBuffer>) => {
    const id = ++searchId.current;
    setQuery(next);
    setError(null);
    setResults(null);
    setEmbedding(null);
    setTrimmed(false);
    try {
      let vector = cacheKey ? embeddings.current.get(cacheKey) : undefined;
      if (!vector) {
        setPhase('preparing');
        const recording = await toSearchWav(await load());
        if (id !== searchId.current) return;
        setTrimmed(recording.trimmed);
        setPhase('uploading');
        vector = (await api.embedAudio(recording.wav)).embedding;
        if (cacheKey) embeddings.current.set(cacheKey, vector);
      }
      if (id !== searchId.current) return;
      setEmbedding(vector);
      await findSimilar(vector, id, { gear, popularOnly });
    } catch (e) {
      if (id === searchId.current) setError((e as Error).message);
    } finally {
      if (id === searchId.current) setPhase('idle');
    }
  };

  const changeFilters = (filters: Filters) => {
    localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
    setGear(filters.gear);
    setPopularOnly(filters.popularOnly);
    if (embedding) refine(embedding, filters);
  };

  const searchExample = (example: AudioSearchExample) =>
    void search({ kind: 'example', example }, `example:${example.key}`, async () => {
      const response = await fetch(exampleAudioUrl(example.key));
      if (!response.ok) throw new Error(`The riff's audio isn't available (HTTP ${response.status}).`);
      return response.arrayBuffer();
    });

  const searchFile = (file: File) => {
    if (query?.kind === 'file') URL.revokeObjectURL(query.url);
    void search({ kind: 'file', name: file.name, url: URL.createObjectURL(file) }, null, () => file.arrayBuffer());
  };

  const install = async ({ model, tone }: SimilarModel) => {
    setError(null);
    try {
      await api.download(tone.id, [model.id], '2');
      setQueued((prev) => new Set(prev).add(model.id));
      onQueued();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const busy = phase !== 'idle';
  const audioSrc = query?.kind === 'example' ? exampleAudioUrl(query.example.key) : query?.url;
  const riffInput = query?.kind === 'example' && SAMPLE_NAMES.includes(query.example.input) ? query.example.input : null;

  return (
    <section className="sound-search" hidden={!visible} aria-label="Search by sound">
      <p className="muted small">
        Pick a riff, or upload a recording of a guitar or bass on its own ({MIN_SECONDS} to {MAX_SECONDS} s, WAV or MP3).
        TONE3000's Tone2Vec finds the NAM A2 captures that sound closest. It listens to the tone, not the notes; amp, cab
        and effects in the recording count as part of the tone.
      </p>

      <div className="sound-sources">
        {examples === null && <span className="muted small">Loading riffs…</span>}
        {examples?.map((example) => (
          <button
            key={example.key}
            className={`btn small ${query?.kind === 'example' && query.example.key === example.key ? 'active' : ''}`}
            disabled={busy}
            onClick={() => searchExample(example)}
          >
            {example.title} <span className="muted">· {example.artist}</span>
          </button>
        ))}
        <button className="btn small" disabled={busy} onClick={() => fileInput.current?.click()}>
          Upload a recording…
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="audio/*,.wav,.mp3"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) searchFile(file);
          }}
        />
      </div>
      {examplesError && <div className="alert small">{examplesError}</div>}

      {query && (
        <div className="sound-query">
          <span className="small">
            {query.kind === 'example' ? (
              <>
                {query.example.title} by {query.example.artist}, {query.example.seconds} s
                {query.example.recordUrl && (
                  <>
                    {' · '}
                    <a href={query.example.recordUrl} target="_blank" rel="noreferrer">
                      The record
                    </a>
                  </>
                )}
              </>
            ) : (
              <>
                {query.name}
                {trimmed && <span className="muted"> (the first {MAX_SECONDS} s)</span>}
              </>
            )}
          </span>
          {audioSrc && <audio controls preload="none" src={audioSrc} />}
        </div>
      )}

      <div className="sound-filters">
        <select value={gear} onChange={(e) => changeFilters({ gear: e.target.value, popularOnly })} aria-label="Gear type">
          {GEARS.map((g) => (
            <option key={g} value={g}>
              {g ? GEAR_LABELS[g] : 'All gear'}
            </option>
          ))}
        </select>
        <label className="check" title="Only tones with a TONE3000 trending score of at least 0.5, like Related Tones">
          <input type="checkbox" checked={popularOnly} onChange={(e) => changeFilters({ gear, popularOnly: e.target.checked })} />
          Popular tones only
        </label>
        {creator && (
          <span className="chip filter-chip">
            Only @{creator}
            <button className="link" onClick={onClearCreator} aria-label="Search all creators" title="Search all creators">
              ✕
            </button>
          </span>
        )}
      </div>

      {busy && <div className="loading">{PHASE_LABELS[phase]}</div>}
      {error && <div className="alert">{error}</div>}

      {results && (
        <>
          <PiPedalBar preview={rig} />
          {riffInput && rig.ready && rig.source !== riffInput && (
            <div className="muted small">
              TONE3000's demo plays this riff's results through the <strong>{riffInput}</strong> DI.{' '}
              <button className="link" onClick={() => rig.setSource(riffInput)}>
                Use it as the rig sample
              </button>
            </div>
          )}
          {results.length === 0 ? (
            <div className="empty">
              No matching captures{creator ? ` from @${creator}` : ''}. Try All gear, or turn off Popular tones only.
            </div>
          ) : (
            <ul className="sound-results">
              {results.map((item) => {
                const { similarity, model, tone } = item;
                const installed = installedModelIds.has(model.id);
                return (
                  <li key={model.id} className="sound-result">
                    {tone.images?.[0] ? (
                      <img className="sound-thumb" src={tone.images[0]} alt="" loading="lazy" />
                    ) : (
                      <span className="sound-thumb" />
                    )}
                    <div className="sound-result-body">
                      <div className="tone-title" title={tone.title}>
                        {tone.title}
                      </div>
                      <div className="small">{model.name}</div>
                      <div className="tone-meta">
                        <span className="chip">{GEAR_LABELS[tone.gear] ?? tone.gear}</span>
                        <span className="muted small">@{displayName(tone.user)}</span>
                        {installed && <span className="chip tiny installed">installed</span>}
                      </div>
                    </div>
                    <span className="similarity" title="Cosine similarity to the recording: 1 is identical">
                      {similarity.toFixed(2)}
                    </span>
                    <div className="sound-result-actions">
                      {rig.ready && <RigPlayButton preview={rig} model={model} tone={tone} />}
                      <button
                        className="btn small"
                        disabled={queued.has(model.id)}
                        onClick={() => void install(item)}
                        title="Install this capture into PiPedal's NeuralAmpModels folder"
                      >
                        {queued.has(model.id) ? 'Queued' : installed ? 'Reinstall' : 'Install'}
                      </button>
                      <button className="btn small" onClick={() => onOpenTone(tone.id)}>
                        Details
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
