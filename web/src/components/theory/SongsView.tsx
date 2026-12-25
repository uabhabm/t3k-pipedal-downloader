import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../api.ts';
import type { TheoryState } from '../../theory/routes.ts';
import { getGuitarTheorySongId, guitarTheoryTopicNames, guitarTheoryTopics, songs, type GuitarTheoryTopic, type Song } from '../../theory/songs.ts';
import { NOTE_NAMES } from '../../theory/theory.ts';
import type { BackingSearchResult, BackingTrack } from '../../types.ts';

/** The Backing tracks tab's collection and player, so songs can be found, added and played from the list. */
export interface SongPlayer {
  tracks: BackingTrack[] | null;
  where: 'PiPedal' | 'browser';
  currentId: string | null;
  playing: boolean;
  busy: boolean;
  play: (track: BackingTrack) => void;
  /** Adds the video for a song, or links the whole video if it is already there; it plays once it has downloaded. */
  add: (videoId: string, songId: string) => Promise<void>;
  retry: (track: BackingTrack) => Promise<void>;
}

const CHECKED_KEY = 't3k.theory.songs';
const EXPANDED_KEY = 't3k.theory.topics';

function useStoredList(key: string): [string[], (change: (list: string[]) => string[]) => void] {
  const [value, setValue] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const update = (change: (list: string[]) => string[]) =>
    setValue((list) => {
      const next = change(list);
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  return [value, update];
}

export function learnedCount(): { learned: number; total: number } {
  let saved: string[] = [];
  try {
    saved = JSON.parse(localStorage.getItem(CHECKED_KEY) ?? '[]');
  } catch {
    // An unreadable list counts as empty.
  }
  const total = guitarTheoryTopics.reduce((n, topic) => n + songs[topic].length, 0);
  return { learned: Array.isArray(saved) ? saved.length : 0, total };
}

const E = NOTE_NAMES.indexOf('E');
const G = NOTE_NAMES.indexOf('G');

/** Where a topic is shown on the fretboard, for the topics that have a view. */
function topicView(topic: GuitarTheoryTopic, state: TheoryState): Partial<TheoryState> | null {
  const scale = (type: 'full' | 'pentatonic' | 'blues', rootNote: number, tonality: 'major' | 'minor') => ({
    view: 'scales' as const,
    scale: { type, rootNote, tonality },
  });
  switch (topic) {
    case 'e-minor-pentatonic':
      return scale('pentatonic', E, 'minor');
    case 'g-major-pentatonic':
      return scale('pentatonic', G, 'major');
    case 'g-minor-pentatonic':
      return scale('pentatonic', G, 'minor');
    case 'pentatonic':
    case 'changing-pentatonic-scales':
      return scale('pentatonic', state.scale.rootNote, state.scale.tonality);
    case 'blues-scale':
    case 'blues':
      return scale('blues', state.scale.rootNote, 'minor');
    case 'major-scale':
    case 'major-scale-not-all-seven-degrees':
    case 'major-scale-chromatic-passing-tones':
    case 'ionian-mode':
      return scale('full', state.scale.rootNote, 'major');
    case 'aeolian-mode':
      return scale('full', state.scale.rootNote, 'minor');
    case 'c-form':
    case 'a-form':
    case 'g-form':
    case 'e-form':
    case 'd-form':
      return { view: 'caged', caged: { view: 'chord', tonality: 'major', chord: topic.charAt(0) as 'c' | 'a' | 'g' | 'e' | 'd' } };
    case 'minor-forms':
      return { view: 'caged', caged: { view: 'chord', tonality: 'minor', chord: null } };
    case 'triads':
    case 'major-chords-1-4-5':
    case 'minor-chords-2-3-6':
    case 'major-chords-1-4-5-string-5':
    case 'minor-chords-2-3-6-string-5':
      return { view: 'triads' };
    default:
      return null;
  }
}

export function SongsView({
  state,
  update,
  player,
}: {
  state: TheoryState;
  update: (patch: Partial<TheoryState>) => void;
  player?: SongPlayer;
}) {
  const [checked, setChecked] = useStoredList(CHECKED_KEY);
  const [expanded, setExpanded] = useStoredList(EXPANDED_KEY);
  const [searching, setSearching] = useState<string | null>(null);
  const total = guitarTheoryTopics.reduce((n, topic) => n + songs[topic].length, 0);

  return (
    <div className="theory-view">
      <div className="theory-heading">
        <h5>Songs by guitar theory topic</h5>
        <span className="muted small">
          {checked.length} of {total} learned. Tick a song when you can play it; the list is kept on this device.
          {player &&
            ` Find backing track searches YouTube and adds the one you pick to your backing tracks, then plays it on ${player.where === 'PiPedal' ? 'PiPedal, mixed with your guitar' : 'this browser'} once it has downloaded.`}
        </span>
      </div>
      <ul className="song-topics">
        {guitarTheoryTopics.map((topic) => {
          const items = songs[topic];
          const ids = items.map((song) => getGuitarTheorySongId(topic, song));
          const done = ids.filter((id) => checked.includes(id)).length;
          const open = expanded.includes(topic);
          const view = topicView(topic, state);
          return (
            <li key={topic}>
              <button
                className="song-topic"
                aria-expanded={open}
                onClick={() => setExpanded((list) => (list.includes(topic) ? list.filter((t) => t !== topic) : [...list, topic]))}
              >
                <i className={`song-dot ${done > 0 ? 'done' : ''}`} />
                <strong>{guitarTheoryTopicNames[topic]}</strong>
                <span className="muted small">
                  {done}/{items.length}
                </span>
                <span className="song-chevron">{open ? '▾' : '▸'}</span>
              </button>
              {open && (
                <div className="song-list">
                  {view && (
                    <button className="link small" onClick={() => update(view)}>
                      Show on the fretboard
                    </button>
                  )}
                  <ul>
                    {items.map((song, i) => {
                      const id = ids[i];
                      const track = player?.tracks?.find((t) => t.song === id) ?? null;
                      return (
                        <li key={id}>
                          <div className="song-row">
                            <label>
                              <input
                                type="checkbox"
                                checked={checked.includes(id)}
                                onChange={(e) => {
                                  const on = e.target.checked;
                                  setChecked((list) => (on ? [...list.filter((c) => c !== id), id] : list.filter((c) => c !== id)));
                                }}
                              />
                              <span>
                                "{song.name}" by {song.artist}
                                {song.details && <span className="muted"> ({song.details.charAt(0).toUpperCase() + song.details.slice(1)})</span>}
                              </span>
                            </label>
                            <span className="song-actions">
                              {track && player && <SongTrackButton track={track} player={player} />}
                              {player ? (
                                <button className="link small" onClick={() => setSearching(searching === id ? null : id)}>
                                  {searching === id ? 'Close' : track ? 'Other versions' : 'Find backing track'}
                                </button>
                              ) : (
                                <a className="link small" href={youTubeSearchUrl(song)} target="_blank" rel="noreferrer">
                                  Backing track
                                </a>
                              )}
                            </span>
                          </div>
                          {player && searching === id && (
                            <BackingSearch
                              song={song}
                              player={player}
                              onAdd={async (videoId) => {
                                await player.add(videoId, id);
                                setSearching(null);
                              }}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const searchText = (song: Song) => `${song.name} ${song.artist} backing track`;
const youTubeSearchUrl = (song: Song) => `https://www.youtube.com/results?search_query=${encodeURIComponent(searchText(song))}`;

function duration(seconds: number | null): string {
  if (seconds === null) return '';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The song's backing track: play it when it is ready, or how far its download has come. */
function SongTrackButton({ track, player }: { track: BackingTrack; player: SongPlayer }) {
  if (track.status === 'error') {
    return (
      <button className="link small danger" title={track.error ?? undefined} onClick={() => void player.retry(track)}>
        Download failed, retry
      </button>
    );
  }
  if (track.status !== 'ready') {
    const progress = track.status === 'downloading' ? `Downloading ${Math.round((track.progress ?? 0) * 100)}%` : track.status === 'converting' ? 'Cutting…' : 'Waiting…';
    return <span className="muted small">{progress}</span>;
  }
  const current = player.currentId === track.id;
  return (
    <button
      className={`btn small ${current && player.playing ? 'active' : ''}`}
      disabled={player.busy}
      title={`${track.title}: play on ${player.where === 'PiPedal' ? 'PiPedal, mixed with your guitar' : 'this browser'}`}
      onClick={() => player.play(track)}
    >
      {current && player.playing ? '♪ Playing' : '▶ Play'}
    </button>
  );
}

/** YouTube results for a song, found on the server with yt-dlp; picking one adds it to the backing tracks. */
function BackingSearch({ song, player, onAdd }: { song: Song; player: SongPlayer; onAdd: (videoId: string) => Promise<void> }) {
  const [query, setQuery] = useState(searchText(song));
  const [results, setResults] = useState<BackingSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async (text: string) => {
    setSearching(true);
    setError(null);
    try {
      setResults(await api.searchBacking(text));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void search(searchText(song));
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) void search(query);
  };

  const add = async (videoId: string) => {
    setAdding(videoId);
    setError(null);
    try {
      await onAdd(videoId);
    } catch (e) {
      setError((e as Error).message);
      setAdding(null);
    }
  };

  const inCollection = (videoId: string) => player.tracks?.some((t) => t.videoId === videoId && t.start === 0 && t.end === null) ?? false;

  return (
    <div className="song-search">
      <form onSubmit={submit}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search YouTube" />
        <button className="btn small" type="submit" disabled={searching || !query.trim()}>
          {searching ? 'Searching…' : 'Search'}
        </button>
        <a className="link small" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer">
          Open on YouTube
        </a>
      </form>
      {error && <div className="alert small">{error}</div>}
      {results && results.length === 0 && !searching && <div className="muted small">No videos found. Try other words.</div>}
      {results && results.length > 0 && (
        <ul>
          {results.map((result) => (
            <li key={result.videoId}>
              <img src={`https://i.ytimg.com/vi/${result.videoId}/mqdefault.jpg`} alt="" loading="lazy" />
              <div>
                <div className="song-search-title" title={result.title}>
                  {result.title}
                </div>
                <div className="muted small">
                  {[result.channel, duration(result.duration)].filter(Boolean).map((part) => `${part} · `)}
                  <a className="link" href={`https://www.youtube.com/watch?v=${result.videoId}`} target="_blank" rel="noreferrer">
                    Watch
                  </a>
                </div>
              </div>
              <button
                className="btn small primary"
                disabled={adding !== null}
                title={inCollection(result.videoId) ? 'Already in your backing tracks; plays that one' : undefined}
                onClick={() => void add(result.videoId)}
              >
                {adding === result.videoId ? 'Adding…' : inCollection(result.videoId) ? 'Play' : 'Add and play'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
