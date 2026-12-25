import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, backingAudioUrl, backingThumbnailUrl } from '../api.ts';
import type { BackingLibraryInfo, BackingMidiAction, BackingTrack, BackingTransport } from '../types.ts';
import { Knob } from './Knob.tsx';
import { PiPedalBar, usePiPedalPreview, type PiPedalPreviewState } from './PiPedalPreview.tsx';
import { GuitarTheory } from './theory/GuitarTheory.tsx';
import type { SongPlayer } from './theory/SongsView.tsx';

const BUSY_POLL_MS = 1_500;

interface Props {
  visible: boolean;
  /** Opens a tab to pick another capture for the Neural Amp Modeler. */
  onChangeAmp?: () => void;
}

/** "1:35" for 95 seconds; "1:02:03" past an hour. */
export function formatTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '–:––';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** The `t=` start of a pasted YouTube link (95, 95s, 1m35s), as 1:35 for the Start field. */
function linkStart(url: string): string {
  try {
    const t = new URL(url.trim()).searchParams.get('t');
    if (!t) return '';
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
    if (!m) return '';
    return formatTime(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
  } catch {
    return '';
  }
}

function segmentLabel(track: BackingTrack): string {
  if (track.start === 0 && track.end === null) return 'Whole video';
  return `${formatTime(track.start)} – ${track.end === null ? 'end' : formatTime(track.end)}`;
}

function segmentLength(track: BackingTrack): number | null {
  const end = track.end ?? track.videoDuration;
  return end === null ? null : end - track.start;
}

/** A backing track played in this browser, for when PiPedal isn't reachable. */
function useBrowserPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    el.addEventListener('play', () => setPlaying(true));
    el.addEventListener('pause', () => setPlaying(false));
    el.addEventListener('timeupdate', () => setPosition(el.currentTime));
    el.addEventListener('durationchange', () => setDuration(Number.isFinite(el.duration) ? el.duration : null));
    audio.current = el;
    return () => {
      el.pause();
      audio.current = null;
    };
  }, []);

  return {
    trackId,
    playing,
    position,
    duration,
    play: (track: BackingTrack) => {
      const el = audio.current;
      if (!el) return;
      if (trackId !== track.id) {
        el.src = backingAudioUrl(track.id);
        setTrackId(track.id);
        setPosition(0);
      } else {
        el.currentTime = 0;
      }
      void el.play();
    },
    transport: (action: BackingTransport, at?: number) => {
      const el = audio.current;
      if (!el || !trackId) return;
      if (action === 'play') void el.play();
      else if (action === 'pause') el.pause();
      else if (action === 'stop') {
        el.pause();
        el.currentTime = 0;
      } else if (action === 'restart') {
        el.currentTime = 0;
        void el.play();
      } else if (action === 'seek' && at !== undefined) el.currentTime = at;
    },
    close: () => {
      audio.current?.pause();
      setTrackId(null);
    },
  };
}

/** YouTube backing tracks, played through PiPedal after the Neural Amp Modeler so the guitar and the track mix. */
export function BackingTracks({ visible, onChangeAmp }: Props) {
  const [library, setLibrary] = useState<BackingLibraryInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = usePiPedalPreview(null, visible);
  const browser = useBrowserPlayer();

  const load = useCallback(async () => {
    try {
      setLibrary(await api.backing());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const preparing = library?.tracks.some((t) => t.status === 'queued' || t.status === 'downloading' || t.status === 'converting');
  useEffect(() => {
    if (!visible || !preparing) return;
    const timer = window.setInterval(() => void load(), BUSY_POLL_MS);
    return () => window.clearInterval(timer);
  }, [visible, preparing, load]);

  const rig = preview.status?.backing;
  const rigTrack = rig?.file ? (library?.tracks.find((t) => t.file === rig.file) ?? null) : null;
  const onRig = Boolean(preview.ready);
  const browserTrack = library?.tracks.find((t) => t.id === browser.trackId) ?? null;

  const play = (track: BackingTrack) => {
    if (onRig) {
      browser.close();
      preview.runAction(`play:${track.id}`, () => api.playBackingOnPiPedal(track.id));
    } else {
      browser.play(track);
    }
  };

  const transport = useCallback(
    (action: BackingTransport, position?: number) => {
      if (onRig && rig?.file) preview.runAction(action, () => api.backingTransport(action, position));
      else browser.transport(action, position);
    },
    [onRig, rig?.file, preview, browser],
  );

  // Space plays or pauses, R restarts and S goes back to the start, unless a text field has the focus.
  const playing = onRig && rig?.file ? rig.playing : browser.playing;
  const busy = preview.busy || preview.busyAction !== null;

  // A track added from the Guitar theory song list plays as soon as it has downloaded.
  const [autoPlay, setAutoPlay] = useState<string | null>(null);
  useEffect(() => {
    if (!autoPlay || !library) return;
    const track = library.tracks.find((t) => t.id === autoPlay);
    if (!track || track.status === 'error') setAutoPlay(null);
    else if (track.status === 'ready' && !busy) {
      setAutoPlay(null);
      play(track);
    }
  }, [autoPlay, library, busy]);

  const songPlayer: SongPlayer = {
    tracks: library?.tracks ?? null,
    where: onRig ? 'PiPedal' : 'browser',
    currentId: (onRig ? rigTrack?.id : browser.trackId) ?? null,
    playing,
    busy,
    play,
    add: async (videoId, songId) => {
      const tracks = library?.tracks ?? [];
      const existing = tracks.find((t) => t.videoId === videoId && t.start === 0 && t.end === null);
      const track = existing
        ? await api.updateBacking(existing.id, { song: songId })
        : await api.addBacking(`https://www.youtube.com/watch?v=${videoId}`, '', '', songId);
      await Promise.all(tracks.filter((t) => t.song === songId && t.id !== track.id).map((t) => api.updateBacking(t.id, { song: '' })));
      setAutoPlay(track.id);
      await load();
    },
    retry: async (track) => {
      await api.retryBacking(track.id);
      setAutoPlay(track.id);
      await load();
    },
  };
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        transport(playing ? 'pause' : 'play');
      } else if (e.key === 'r' || e.key === 'R') transport('restart');
      else if (e.key === 's' || e.key === 'S') transport('stop');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, playing, transport]);

  return (
    <section className="backing" hidden={!visible} aria-label="Backing tracks">
      {error && <div className="alert">{error}</div>}
      {library && <ToolsWarning library={library} />}

      {onRig && rig?.file ? (
        <NowPlaying
          title={rigTrack?.title ?? rig.file.split(/[\\/]/).pop() ?? ''}
          channel={rigTrack?.channel ?? null}
          thumbnail={rigTrack ? backingThumbnailUrl(rigTrack.id) : null}
          where="PiPedal"
          playing={rig.playing}
          position={rig.position}
          duration={rig.duration}
          busy={preview.busyAction}
          onTransport={transport}
          amp={<AmpLine preview={preview} onChangeAmp={onChangeAmp} />}
        >
          <BackingLevels preview={preview} />
          <MidiBindings preview={preview} />
        </NowPlaying>
      ) : browserTrack ? (
        <NowPlaying
          title={browserTrack.title}
          channel={browserTrack.channel}
          thumbnail={backingThumbnailUrl(browserTrack.id)}
          where="this browser"
          playing={browser.playing}
          position={browser.position}
          duration={browser.duration}
          busy={null}
          onTransport={transport}
        >
          <p className="muted small">
            PiPedal isn't reachable, so the track plays here. To play along, open a capture's Test play with{' '}
            <strong>Plug in and play</strong> in another tab of this app; both play through this device.
          </p>
        </NowPlaying>
      ) : null}

      <GuitarTheory trackTitle={(onRig ? rigTrack?.title : browserTrack?.title) ?? null} player={songPlayer} />

      <PiPedalBar
        preview={preview}
        sourcePicker={false}
        idle="Press ▶ on a track to play it through PiPedal, mixed with your guitar through the Neural Amp Modeler."
      />

      <AddTrack onAdded={load} />

      {library && library.tracks.length === 0 && (
        <div className="empty">No backing tracks yet. Paste a YouTube link above to add your first.</div>
      )}
      {library && library.tracks.length > 0 && (
        <div className="backing-grid">
          {library.tracks.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              current={track.id === (onRig ? rigTrack?.id : browser.trackId)}
              playing={track.id === (onRig ? rigTrack?.id : browser.trackId) && playing}
              busy={preview.busyAction === `play:${track.id}`}
              disabled={preview.busy || preview.busyAction !== null}
              where={onRig ? 'PiPedal' : 'browser'}
              onPlay={() => play(track)}
              onChanged={load}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ToolsWarning({ library }: { library: BackingLibraryInfo }) {
  if (library.tools.ytDlp && library.tools.ffmpeg) return null;
  return (
    <div className="alert">
      {!library.tools.ytDlp && (
        <p>
          <strong>yt-dlp</strong> isn't installed on the server, so new tracks can't be downloaded from YouTube. On the
          PiPedal machine:
          <code className="block">
            sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
            <br />
            sudo chmod a+rx /usr/local/bin/yt-dlp
          </code>
        </p>
      )}
      {!library.tools.ffmpeg && (
        <p>
          <strong>ffmpeg</strong> isn't installed on the server, so tracks can't be cut: <code>sudo apt install ffmpeg</code>
        </p>
      )}
    </div>
  );
}

function NowPlaying({
  title,
  channel,
  thumbnail,
  where,
  playing,
  position,
  duration,
  busy,
  onTransport,
  amp,
  children,
}: {
  title: string;
  channel: string | null;
  thumbnail: string | null;
  where: string;
  playing: boolean;
  position: number | null;
  duration: number | null;
  busy: string | null;
  onTransport: (action: BackingTransport, position?: number) => void;
  amp?: ReactNode;
  children?: ReactNode;
}) {
  // PiPedal reports the position about once a second; in between it is advanced here so the bar moves smoothly.
  const [reported, setReported] = useState({ position: position ?? 0, at: performance.now() });
  const [now, setNow] = useState(performance.now());
  const [dragging, setDragging] = useState<number | null>(null);
  useEffect(() => setReported({ position: position ?? 0, at: performance.now() }), [position]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [playing]);
  const live = playing ? reported.position + Math.max(0, now - reported.at) / 1000 : reported.position;
  const shown = dragging ?? Math.min(live, duration ?? live);

  const commitSeek = () => {
    if (dragging === null) return;
    onTransport('seek', dragging);
    setReported({ position: dragging, at: performance.now() });
    setDragging(null);
  };

  return (
    <div className={`now-playing ${playing ? 'playing' : ''}`}>
      <div className="now-playing-art">
        {thumbnail ? <img src={thumbnail} alt="" /> : <span className="t3k-mark big">♪</span>}
      </div>
      <div className="now-playing-main">
        <div className="now-playing-title">
          <span className={`dot ${playing ? 'on' : ''}`} />
          <div>
            <strong>{title}</strong>
            <div className="muted small">
              {channel && <>{channel} · </>}
              playing on {where}
            </div>
          </div>
        </div>
        {amp}
        <div className="seek">
          <span className="small">{formatTime(shown)}</span>
          <input
            type="range"
            min={0}
            max={duration ?? 0}
            step={0.1}
            value={shown}
            disabled={!duration}
            aria-label="Position"
            onChange={(e) => setDragging(Number(e.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            onBlur={commitSeek}
          />
          <span className="small muted">{formatTime(duration)}</span>
        </div>
        <div className="transport">
          <button className="btn" onClick={() => onTransport('restart')} disabled={busy !== null} title="Restart from the beginning (R)">
            ⏮ Restart
          </button>
          {playing ? (
            <button className="btn primary big-button" onClick={() => onTransport('pause')} disabled={busy !== null} title="Pause (Space)">
              ⏸ Pause
            </button>
          ) : (
            <button className="btn primary big-button" onClick={() => onTransport('play')} disabled={busy !== null} title="Play or resume (Space)">
              ▶ Play
            </button>
          )}
          <button className="btn" onClick={() => onTransport('stop')} disabled={busy !== null} title="Back to the start, paused (S)">
            ■ Stop
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The capture in the preview preset's Neural Amp Modeler, which the guitar plays through under the track. */
function AmpLine({ preview, onChangeAmp }: { preview: PiPedalPreviewState; onChangeAmp?: () => void }) {
  const active = preview.status?.preview;
  if (!active) return null;
  const nam = preview.status?.namPlugin;
  const empty = active.modelName === 'no capture loaded yet';
  let name: ReactNode;
  if (empty) name = <span className="muted">No capture loaded yet</span>;
  else if (active.curatedModelId) {
    name = (
      <>
        <strong>{active.toneTitle}</strong> · {active.modelName}
      </>
    );
  } else {
    name = (
      <>
        <strong>{active.modelName}</strong>
        {active.toneTitle && active.toneTitle !== active.modelName && <span className="muted"> from {active.toneTitle}</span>}
      </>
    );
  }
  return (
    <div className="now-playing-amp" title="The capture in PiPedal's Neural Amp Modeler, which your guitar plays through">
      <span className="now-playing-amp-label">Amp</span>
      <span className="now-playing-amp-name">{name}</span>
      {nam && !nam.enabled && <span className="chip">bypassed</span>}
      {onChangeAmp && (
        <button className="link small" onClick={onChangeAmp}>
          {empty ? 'Pick an amp' : 'Change amp'}
        </button>
      )}
    </div>
  );
}

/** The backing-track File Player's levels: the track, and the guitar (the capture's output) passing through it. */
function BackingLevels({ preview }: { preview: PiPedalPreviewState }) {
  const levels = preview.status?.backing?.levels;
  if (!levels) return null;
  const knobs = [
    { symbol: 'volFile', label: 'Track' },
    { symbol: 'volIn', label: 'Guitar' },
  ];
  return (
    <div className="nam-knobs backing-levels">
      {knobs.map((knob) => (
        <Knob
          key={knob.symbol}
          label={knob.label}
          min={-40}
          max={30}
          units="dB"
          valueLabels={{ [-40]: '-INF' }}
          value={levels[knob.symbol] ?? 0}
          onPreview={(value) => preview.setControl(knob.symbol, value, false, 'backing')}
          onCommit={(value) => preview.setControl(knob.symbol, value, true, 'backing')}
        />
      ))}
    </div>
  );
}

const MIDI_ACTIONS: { action: BackingMidiAction; label: string; hint: string }[] = [
  { action: 'play', label: 'Play / Pause', hint: 'Starts, pauses and resumes the track.' },
  { action: 'stop', label: 'Back to start', hint: 'Rewinds to the start, paused; then Play / Pause restarts it.' },
  { action: 'pause', label: 'Pause', hint: 'Only pauses.' },
];

/**
 * MIDI learn for the backing-track player: the binding is saved in PiPedal's preview preset, so a footswitch
 * works even when this app isn't open.
 */
function MidiBindings({ preview }: { preview: PiPedalPreviewState }) {
  const midi = preview.status?.backing?.midi;
  if (!midi) return null;
  const learning = preview.busyAction?.startsWith('midi:') ? preview.busyAction.slice(5) : null;
  return (
    <details className="midi-bindings" open={Object.values(midi).some(Boolean) || learning !== null}>
      <summary>MIDI footswitches</summary>
      <p className="muted small">
        Press <strong>Learn</strong>, then the pedal or button on your MIDI controller. PiPedal needs the controller selected
        under <em>Settings → MIDI Input</em>.
      </p>
      <ul>
        {MIDI_ACTIONS.map(({ action, label, hint }) => (
          <li key={action}>
            <span title={hint}>{label}</span>
            <span className={midi[action] ? 'chip' : 'muted small'}>{learning === action ? 'Press a pedal…' : (midi[action] ?? 'Not set')}</span>
            <button
              className="btn small"
              disabled={preview.busyAction !== null}
              onClick={() => preview.runAction(`midi:${action}`, () => api.learnBackingMidi(action))}
            >
              {learning === action ? 'Listening…' : 'Learn'}
            </button>
            {midi[action] && (
              <button
                className="link small"
                disabled={preview.busyAction !== null}
                onClick={() => preview.runAction(`midi-clear:${action}`, () => api.clearBackingMidi(action))}
              >
                Clear
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function AddTrack({ onAdded }: { onAdded: () => void }) {
  const [url, setUrl] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.addBacking(url, start, end);
      setUrl('');
      setStart('');
      setEnd('');
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="add-backing" onSubmit={submit}>
      <h4>Add a backing track</h4>
      <div className="add-backing-fields">
        <input
          type="url"
          required
          placeholder="YouTube link, e.g. https://youtu.be/…"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (!start) setStart(linkStart(e.target.value));
          }}
          aria-label="YouTube link"
        />
        <label>
          Start
          <input value={start} onChange={(e) => setStart(e.target.value)} placeholder="0:00" inputMode="numeric" size={6} />
        </label>
        <label>
          End
          <input value={end} onChange={(e) => setEnd(e.target.value)} placeholder="end" inputMode="numeric" size={6} />
        </label>
        <button className="btn primary" type="submit" disabled={busy || !url.trim()}>
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>
      <p className="muted small">
        Start and End pick a part of the video, such as <strong>1:35</strong> to skip a long intro. A link with{' '}
        <code>t=95</code> fills in Start.
      </p>
      {error && <div className="alert small">{error}</div>}
    </form>
  );
}

function TrackCard({
  track,
  current,
  playing,
  busy,
  disabled,
  where,
  onPlay,
  onChanged,
}: {
  track: BackingTrack;
  current: boolean;
  playing: boolean;
  busy: boolean;
  disabled: boolean;
  where: 'PiPedal' | 'browser';
  onPlay: () => void;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(track.title);
  const [start, setStart] = useState(formatTime(track.start));
  const [end, setEnd] = useState(track.end === null ? '' : formatTime(track.end));
  const [error, setError] = useState<string | null>(null);
  const length = segmentLength(track);

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(() => api.updateBacking(track.id, { title, start, end }))) setEditing(false);
  };

  let status = null;
  if (track.status === 'queued') status = 'Waiting…';
  else if (track.status === 'downloading') status = `Downloading ${Math.round((track.progress ?? 0) * 100)}%`;
  else if (track.status === 'converting') status = 'Cutting…';

  return (
    <div className={`backing-card ${current ? 'current' : ''}`}>
      <button
        className="backing-thumb"
        onClick={onPlay}
        disabled={track.status !== 'ready' || disabled}
        title={track.status === 'ready' ? `Play on ${where}` : undefined}
      >
        <img src={backingThumbnailUrl(track.id)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        {length !== null && <span className="backing-length">{formatTime(length)}</span>}
        {track.status === 'ready' && <span className="backing-play">{busy ? '…' : playing ? '♪' : '▶'}</span>}
        {status && (
          <span className="backing-status">
            {status}
            {track.status === 'downloading' && (
              <span className="backing-progress" style={{ width: `${Math.round((track.progress ?? 0) * 100)}%` }} />
            )}
          </span>
        )}
      </button>
      {editing ? (
        <form className="backing-edit" onSubmit={save}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
          <div className="backing-edit-times">
            <label>
              Start <input value={start} onChange={(e) => setStart(e.target.value)} size={6} />
            </label>
            <label>
              End <input value={end} onChange={(e) => setEnd(e.target.value)} placeholder="end" size={6} />
            </label>
          </div>
          <div className="backing-actions">
            <button className="btn small primary" type="submit">
              Save
            </button>
            <button className="btn small" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="backing-body">
          <div className="backing-title" title={track.title}>
            {track.title}
          </div>
          <div className="muted small">
            {track.channel && <>{track.channel} · </>}
            {segmentLabel(track)}
          </div>
          <div className="backing-actions">
            <a className="link small" href={`https://www.youtube.com/watch?v=${track.videoId}&t=${Math.floor(track.start)}s`} target="_blank" rel="noreferrer">
              YouTube
            </a>
            <button
              className="link small"
              onClick={() => {
                setTitle(track.title);
                setStart(formatTime(track.start));
                setEnd(track.end === null ? '' : formatTime(track.end));
                setEditing(true);
              }}
            >
              Edit
            </button>
            {track.status === 'error' && (
              <button className="link small" onClick={() => void act(() => api.retryBacking(track.id))}>
                Retry
              </button>
            )}
            <button
              className="link small danger"
              onClick={() => window.confirm(`Remove "${track.title}" from your backing tracks?`) && void act(() => api.deleteBacking(track.id))}
            >
              Remove
            </button>
          </div>
        </div>
      )}
      {track.error && <div className="alert small">{track.error}</div>}
      {error && <div className="alert small">{error}</div>}
    </div>
  );
}
