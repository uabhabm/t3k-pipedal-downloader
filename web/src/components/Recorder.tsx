import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api, backingThumbnailUrl, recordDryUrl } from '../api.ts';
import type { BackingTrack, RecordGuitar, RecordMidiAction, RecordMixTarget, RecordStatus } from '../types.ts';
import { formatTime } from './BackingTracks.tsx';
import { Knob } from './Knob.tsx';

const IDLE_POLL_MS = 3_000;
/** While the transport runs the position is advanced locally; polling picks up footswitch presses. */
const BUSY_POLL_MS = 500;
const MIDI_FLASH_MS = 1_200;

interface Props {
  visible: boolean;
  /** Opens Pedalboards to pick the one a guitar plays through ("play" is the Play rig). */
  onChangeBoard: (guitar: 1 | 2, currentId: string) => void;
}

/** "1:23.4". */
function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

const MIDI_ACTIONS: { action: RecordMidiAction; label: string; hint: string }[] = [
  { action: 'playPause', label: 'Play / Stop', hint: 'Plays from the cursor; stops and saves a take being recorded.' },
  { action: 'record', label: 'Record', hint: 'Starts recording the armed guitar; pressed again, ends the take and keeps playing.' },
  { action: 'guitar', label: 'Guitar 1 / 2', hint: 'Switches which guitar you play and record.' },
];

const NAM_KNOBS: { symbol: string; label: string; min: number; max: number; valueLabels?: Record<number, string> }[] = [
  { symbol: 'inputGain', label: 'Input Gain', min: -40, max: 40 },
  { symbol: 'outputGain', label: 'Output Gain', min: -40, max: 40 },
  { symbol: 'gate', label: 'Noise Gate', min: -120, max: 0, valueLabels: { [-120]: 'Off' } },
];

/**
 * Records two guitars over a backing track in PiPedal, with the three buttons of ToneGrid's RECORD page (Play/Stop
 * at the cursor, Record, Guitar 1/2), which MIDI footswitches can press too.
 */
export function Recorder({ visible, onChangeBoard }: Props) {
  const [status, setStatus] = useState<RecordStatus | null>(null);
  const [tracks, setTracks] = useState<BackingTrack[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.record());
    } catch (e) {
      setStatus((prev) => (prev ? { ...prev, reachable: false, error: (e as Error).message } : null));
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    void refresh();
    api
      .backing()
      .then((library) => setTracks(library.tracks.filter((t) => t.status === 'ready')))
      .catch(() => setTracks([]));
  }, [visible, refresh]);

  const fast = Boolean(status?.playing || status?.processing || status?.learning);
  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => void refresh(), fast ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [visible, fast, refresh]);

  const run = useCallback(
    async (key: string, action: () => Promise<RecordStatus | null>) => {
      setBusy(key);
      setError(null);
      try {
        const next = await action();
        if (next) setStatus(next);
      } catch (e) {
        setError((e as Error).message);
        void refresh();
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  const session = status?.session ?? null;
  const active = Boolean(status?.active);
  const ready = Boolean(session && active);
  const transportBusy = busy === 'play' || busy === 'record' || busy === 'guitar' || Boolean(status?.processing);

  const playPause = useCallback(() => void run('play', api.recordPlayPause), [run]);
  const record = useCallback(() => void run('record', api.recordToggle), [run]);
  const switchGuitar = useCallback((guitar?: 1 | 2) => void run('guitar', () => api.recordGuitar(guitar)), [run]);

  // Space plays or stops, R records, G switches guitar, Home moves the cursor to the start.
  useEffect(() => {
    if (!visible || !ready) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key === ' ') {
        e.preventDefault();
        playPause();
      } else if (e.key === 'r' || e.key === 'R') record();
      else if (e.key === 'g' || e.key === 'G') switchGuitar();
      else if (e.key === 'Home' && !status?.playing) void run('cursor', () => api.recordCursor(0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, ready, playPause, record, switchGuitar, run, status?.playing]);

  if (!status) {
    return (
      <section className="record" hidden={!visible} aria-label="Record">
        {error ? <div className="alert">{error}</div> : <div className="loading">Checking PiPedal…</div>}
      </section>
    );
  }

  return (
    <section className="record" hidden={!visible} aria-label="Record">
      {error && <div className="alert">{error}</div>}
      {!status.reachable && (
        <div className="alert">
          PiPedal isn't reachable from this server, so nothing can be recorded. Recording works when this app runs on the
          PiPedal machine.
        </div>
      )}

      <SessionBar status={status} tracks={tracks} busy={busy} run={run} />

      {session && (
        <>
          <div className={`record-deck ${status.recording ? 'recording' : status.playing ? 'playing' : ''}`}>
            <Timeline
              status={status}
              disabled={!ready || status.playing || busy !== null}
              onCursor={(at) => void run('cursor', () => api.recordCursor(at))}
              onDelete={(n) => void run(`clear${n}`, () => api.recordClear(n))}
            />
            <div className="record-transport">
              <Clock status={status} />
              <button
                className="btn primary big-button"
                disabled={!ready || transportBusy}
                onClick={playPause}
                title={status.playing ? 'Stop (Space); a take being recorded is saved' : 'Play from the cursor (Space)'}
              >
                {busy === 'play' ? '…' : status.playing ? '■ Stop' : '▶ Play'}
              </button>
              <button
                className={`btn big-button record-button ${status.recording ? 'on' : ''}`}
                disabled={!ready || transportBusy}
                onClick={record}
                title={
                  status.recording
                    ? 'End the take and keep playing (R)'
                    : status.playing
                      ? `Punch in: record Guitar ${session.armed + 1} from here (R)`
                      : `Record Guitar ${session.armed + 1} from the cursor (R)`
                }
              >
                {busy === 'record' ? '…' : status.recording ? '⏹ End take' : '⏺ Record'}
              </button>
              <div className="segmented record-guitars" role="radiogroup" aria-label="Armed guitar" title="The guitar you play and record (G)">
                {([1, 2] as const).map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={session.armed === n - 1}
                    className={session.armed === n - 1 ? 'active' : ''}
                    disabled={!ready || transportBusy}
                    onClick={() => switchGuitar(n)}
                  >
                    Guitar {n}
                  </button>
                ))}
              </div>
              <button
                className="btn"
                disabled={!ready || status.playing || busy !== null || session.cursor === 0}
                onClick={() => void run('cursor', () => api.recordCursor(0))}
                title="Cursor to the start (Home)"
              >
                ⏮
              </button>
            </div>
            <TransportNote status={status} />
          </div>

          <div className="record-mixer">
            {session.guitars.map((guitar, i) => (
              <GuitarRow
                key={i}
                index={i as 0 | 1}
                guitar={guitar}
                armed={session.armed === i}
                ready={ready}
                disabled={!ready || status.playing || busy !== null}
                busy={busy}
                run={run}
                onStatus={setStatus}
                boardDisabled={status.playing || busy !== null}
                onChangeBoard={onChangeBoard}
              />
            ))}
            <div className="record-row">
              <div className="record-row-name">
                <strong>Backing track</strong>
              </div>
              <LevelSlider target="backing" value={session.backingLevel} min={-40} max={30} disabled={!ready} onError={setError} onCommitted={setStatus} />
            </div>
          </div>

          {ready && status.namControls && (
            <div className="nam-controls">
              <span className="nam-controls-title">
                Guitar {session.armed + 1} amp<span className="muted"> in PiPedal</span>
              </span>
              <div className="nam-knobs">
                {NAM_KNOBS.map((knob) => (
                  <NamKnob key={`${session.armed}-${knob.symbol}`} knob={knob} value={status.namControls?.[knob.symbol] ?? knob.min} onError={setError} />
                ))}
              </div>
            </div>
          )}

          <Footswitches status={status} busy={busy} run={run} />
          <Settings status={status} busy={busy} run={run} />
        </>
      )}
    </section>
  );
}

type Run = (key: string, action: () => Promise<RecordStatus | null>) => Promise<void>;

/** The backing track recorded over, and switching PiPedal to (and from) the record preset. */
function SessionBar({ status, tracks, busy, run }: { status: RecordStatus; tracks: BackingTrack[] | null; busy: string | null; run: Run }) {
  const session = status.session;
  const [picking, setPicking] = useState(false);
  const [trackId, setTrackId] = useState('');
  const hasTakes = Boolean(session?.guitars.some((g) => g.takes.length > 0));

  const start = () => {
    if (!trackId) return;
    void run('session', () => api.startRecording(trackId)).then(() => setPicking(false));
  };
  const cancel = () => {
    setPicking(false);
    setTrackId('');
  };

  const picker = (
    <div className="record-picker">
      {tracks === null ? (
        <span className="muted small">Loading backing tracks…</span>
      ) : tracks.length === 0 ? (
        <span className="muted small">No backing tracks yet. Add one on the Backing tracks tab first.</span>
      ) : (
        <>
          <select value={trackId} onChange={(e) => setTrackId(e.target.value)} aria-label="Backing track">
            <option value="">Choose a backing track…</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <button className={`btn ${hasTakes ? 'danger' : 'primary'}`} disabled={!trackId || busy !== null || !status.reachable} onClick={start}>
            {busy === 'session' ? 'Preparing…' : hasTakes ? 'Delete takes and start' : 'Start recording'}
          </button>
          {session && (
            <button className="btn" disabled={busy === 'session'} onClick={cancel}>
              Cancel
            </button>
          )}
          {hasTakes && (
            <span className="muted small record-picker-note">
              A new recording deletes the takes of Guitar 1 and Guitar 2. Save their dry tracks first if you want to keep them;
              Cancel keeps this recording.
            </span>
          )}
        </>
      )}
    </div>
  );

  if (!session) {
    return (
      <div className="record-session">
        <h3>Record over a backing track</h3>
        <p className="muted small">
          Two guitar tracks, recorded dry and played back through their own amp in PiPedal, so you can change a tone after
          recording. PiPedal switches to its <strong>{status.recordPreset}</strong> preset: TooB Record Input → split
          (Guitar 1 player → amp | Guitar 2 player → amp) → backing-track player.
        </p>
        {picker}
      </div>
    );
  }

  return (
    <div className="record-session">
      <div className="record-session-head">
        <img className="record-thumb" src={backingThumbnailUrl(session.backingTrackId)} alt="" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        <div className="record-session-title">
          <strong>{session.backingTitle}</strong>
          <div className="muted small">
            {formatTime(session.duration)} ·{' '}
            {status.active ? (
              <>
                PiPedal preset <strong>{status.recordPreset}</strong>
              </>
            ) : (
              <>
                PiPedal is on <strong>{status.preset ?? '–'}</strong>
              </>
            )}
          </div>
        </div>
        <div className="record-session-actions">
          {!picking && (
            <button className="link small" disabled={status.playing} onClick={() => setPicking(true)}>
              New recording…
            </button>
          )}
          {status.active ? (
            <button className="btn small" disabled={busy !== null} onClick={() => void run('close', api.closeRecording)}>
              {status.returnPreset ? `Done: back to ${status.returnPreset}` : 'Done'}
            </button>
          ) : (
            <button className="btn primary small" disabled={busy !== null || !status.reachable} onClick={() => void run('open', api.openRecording)}>
              {busy === 'open' ? 'Opening…' : 'Open in PiPedal'}
            </button>
          )}
        </div>
      </div>
      {!status.active && status.reachable && (
        <p className="muted small">
          Open switches PiPedal to <strong>{status.recordPreset}</strong>; Done returns to the preset you had.
          {status.presetChanged && (
            <> Save the changes to <strong>{status.preset}</strong> in PiPedal first; switching presets would lose them.</>
          )}
        </p>
      )}
      {picking && picker}
    </div>
  );
}

/** Backing, Guitar 1 and Guitar 2 lanes with their takes, the cursor and the playhead; click to place the cursor. */
function Timeline({
  status,
  disabled,
  onCursor,
  onDelete,
}: {
  status: RecordStatus;
  disabled: boolean;
  onCursor: (at: number) => void;
  onDelete: (guitar: 1 | 2) => void;
}) {
  const session = status.session!;
  const duration = Math.max(session.duration, 0.001);
  const position = useLivePosition(status);
  const [dragAt, setDragAt] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<1 | 2 | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const pct = (seconds: number) => `${(Math.min(Math.max(seconds, 0), duration) / duration) * 100}%`;

  const timeAt = (e: ReactPointerEvent) => {
    const rect = area.current!.getBoundingClientRect();
    // Whole seconds, like the server's cursor.
    return Math.min(Math.floor(Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1) * duration), Math.max(0, Math.floor(duration) - 1));
  };

  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const maxTicks = Math.max(2, Math.floor(width / 48));
  const step = [5, 10, 15, 30, 60, 120, 300, 600, 1200].find((s) => duration / s <= maxTicks) ?? 1800;
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);
  const cursor = dragAt ?? session.cursor;

  return (
    <div className={`record-timeline ${disabled ? 'disabled' : ''}`}>
      <div className="record-lane-labels">
        <span className="record-ruler-label" />
        <span>Backing</span>
        {[0, 1].map((i) => (
          <span key={i} className={session.armed === i ? 'armed' : ''}>
            Guitar {i + 1}
          </span>
        ))}
      </div>
      <div
        className="record-lanes"
        ref={area}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragAt(timeAt(e));
        }}
        onPointerMove={(e) => dragAt !== null && setDragAt(timeAt(e))}
        onPointerUp={(e) => {
          if (dragAt === null) return;
          onCursor(timeAt(e));
          setDragAt(null);
        }}
        onPointerCancel={() => setDragAt(null)}
        title={disabled ? undefined : 'Click to place the cursor'}
      >
        <div className="record-ruler">
          {ticks.map((t) => (
            <span key={t} style={{ left: pct(t) }}>
              {formatTime(t)}
            </span>
          ))}
        </div>
        <div className="record-lane record-lane-backing">
          <div className="record-take" style={{ left: 0, width: '100%' }} />
        </div>
        {session.guitars.map((guitar, i) => (
          <div key={i} className={`record-lane ${session.armed === i ? 'armed' : ''} ${guitar.muted ? 'muted' : ''}`}>
            {guitar.takes.map((take) => (
              <div key={take.start} className="record-take" style={{ left: pct(take.start), width: pct(take.end - take.start) }} />
            ))}
            {status.recording && status.punchStart !== null && session.armed === i && (
              <div className="record-take live" style={{ left: pct(status.punchStart), width: pct(position - status.punchStart) }} />
            )}
          </div>
        ))}
        <div className="record-cursor" style={{ left: pct(cursor) }} />
        {status.playing && <div className="record-playhead" style={{ left: pct(position) }} />}
      </div>
      <div className="record-lane-actions">
        <span />
        <span />
        {session.guitars.map((guitar, i) => {
          const n = (i + 1) as 1 | 2;
          return (
            <button
              key={i}
              className="btn small record-delete"
              disabled={disabled || guitar.takes.length === 0}
              onClick={() => setConfirmDelete(n)}
              title={`Delete everything recorded on Guitar ${n}`}
              aria-label={`Delete Guitar ${n}'s recording`}
            >
              🗑
            </button>
          );
        })}
      </div>
      {confirmDelete !== null && (
        <div className="record-confirm">
          <span>Delete everything recorded on Guitar {confirmDelete}? Undo brings it back.</span>
          <button
            className="btn small danger"
            disabled={disabled}
            onClick={() => {
              setConfirmDelete(null);
              onDelete(confirmDelete);
            }}
          >
            Delete
          </button>
          <button className="link small" onClick={() => setConfirmDelete(null)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** The server's position, advanced locally between polls while playing. */
function useLivePosition(status: RecordStatus): number {
  const [reported, setReported] = useState({ position: status.position, at: performance.now() });
  const [now, setNow] = useState(performance.now());
  useEffect(() => setReported({ position: status.position, at: performance.now() }), [status.position, status.playing]);
  useEffect(() => {
    if (!status.playing) return;
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, [status.playing]);
  const duration = status.session?.duration ?? 0;
  return status.playing ? Math.min(duration, reported.position + Math.max(0, now - reported.at) / 1000) : status.position;
}

function Clock({ status }: { status: RecordStatus }) {
  const position = useLivePosition(status);
  return (
    <div className="record-clock">
      <span className={`dot ${status.recording ? 'rec' : status.playing ? 'on' : ''}`} />
      <span className="record-clock-time">{formatClock(position)}</span>
      <span className="muted small">/ {formatTime(status.session?.duration)}</span>
    </div>
  );
}

function TransportNote({ status }: { status: RecordStatus }) {
  const session = status.session!;
  const flash = status.lastMidi && Date.now() - status.lastMidi.at < MIDI_FLASH_MS ? status.lastMidi.action : null;
  let text;
  if (status.processing) text = 'Saving the take…';
  else if (status.recording) text = `Recording Guitar ${session.armed + 1} (dry) from ${formatClock(status.punchStart ?? 0)}. Record ends the take; Stop ends it and stops.`;
  else if (status.playing) text = `Playing. Record punches in on Guitar ${session.armed + 1}.`;
  else if (!status.active) text = 'Open in PiPedal to play and record.';
  else text = `Play and Record start at the cursor (${formatClock(session.cursor)}). You play through Guitar ${session.armed + 1}'s amp.`;
  return (
    <div className="muted small record-note">
      {text}
      {flash && <span className="chip tiny"> footswitch: {MIDI_ACTIONS.find((a) => a.action === flash)?.label}</span>}
    </div>
  );
}

function GuitarRow({
  index,
  guitar,
  armed,
  ready,
  disabled,
  busy,
  run,
  onStatus,
  boardDisabled,
  onChangeBoard,
}: {
  index: 0 | 1;
  guitar: RecordGuitar;
  armed: boolean;
  /** PiPedal is on the record preset, so levels can change, also while playing. */
  ready: boolean;
  /** Editing the track or the amp, which waits for the transport to stop. */
  disabled: boolean;
  busy: string | null;
  run: Run;
  onStatus: (status: RecordStatus) => void;
  /** Changing the pedalboard waits for the transport to stop, but not for the record preset. */
  boardDisabled: boolean;
  onChangeBoard: (guitar: 1 | 2, currentId: string) => void;
}) {
  const n = (index + 1) as 1 | 2;
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  // Fetched and saved from memory, so an installed app never navigates away to the file.
  const downloadDry = async () => {
    setDownloading(true);
    setError(null);
    try {
      const response = await fetch(recordDryUrl(n), { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Couldn't get Guitar ${n}'s dry track (${response.status}).`);
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `Guitar ${n} (dry).flac`;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <div className={`record-row ${armed ? 'armed' : ''}`}>
      <div className="record-row-name">
        <strong>Guitar {n}</strong>
        {armed && <span className="chip tiny">armed</span>}
      </div>
      <div className="record-row-amp">
        {guitar.board ? (
          <>
            <span className="record-board-thumb">{guitar.board.amp.image ? <img src={guitar.board.amp.image} alt="" /> : <span>NAM</span>}</span>
            <span title={[guitar.board.amp.title, ...guitar.board.stages].join(' · ')}>
              <strong>{guitar.board.name}</strong>
              <span className="muted"> · {guitar.board.amp.title}</span>
            </span>
          </>
        ) : (
          <span className="muted">Play rig not saved in PiPedal yet</span>
        )}
        <button className="link small" disabled={boardDisabled} onClick={() => onChangeBoard(n, guitar.board?.id ?? 'play')}>
          Change pedalboard
        </button>
      </div>
      <LevelSlider target={`guitar${n}`} value={guitar.level} min={-40} max={12} disabled={!ready} onError={setError} onCommitted={onStatus} />
      <button
        className={`btn small mute ${guitar.muted ? 'on' : ''}`}
        onClick={() => void run(`mute${n}`, () => api.recordMix(`guitar${n}`, { muted: !guitar.muted }, true))}
        disabled={!ready || busy !== null}
        title={guitar.muted ? 'Unmute' : 'Mute'}
      >
        M
      </button>
      <div className="record-row-actions">
        <button className="link small" disabled={disabled || !guitar.canUndo} onClick={() => void run(`undo${n}`, () => api.recordUndo(n))} title="Undo the last take or delete (press again to redo)">
          Undo
        </button>
        {guitar.takes.length > 0 && (
          <button className="link small" disabled={downloading} onClick={() => void downloadDry()} title="Save the dry (DI) track, for re-amping elsewhere">
            {downloading ? 'Saving…' : 'Dry track'}
          </button>
        )}
      </div>
      {error && <div className="alert small">{error}</div>}
    </div>
  );
}

/** A level fader: dragging previews the level in PiPedal, releasing saves it. */
function LevelSlider({
  target,
  value,
  min,
  max,
  disabled,
  onError,
  onCommitted,
}: {
  target: RecordMixTarget;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onError: (message: string) => void;
  onCommitted?: (status: RecordStatus) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const sending = useRef(false);
  const shown = dragging ?? value;
  const send = async (level: number, commit: boolean) => {
    if (!commit && sending.current) return;
    sending.current = true;
    try {
      const result = await api.recordMix(target, { level }, commit);
      if (result) onCommitted?.(result);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      sending.current = false;
    }
  };
  const commit = () => {
    if (dragging === null) return;
    void send(dragging, true);
    window.setTimeout(() => setDragging(null), 600);
  };
  return (
    <label className="record-level">
      <input
        type="range"
        min={min}
        max={max}
        step={0.5}
        value={shown}
        disabled={disabled}
        aria-label="Level"
        onChange={(e) => {
          const level = Number(e.target.value);
          setDragging(level);
          void send(level, false);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="small record-level-value">{shown <= min ? '-INF' : `${shown > 0 ? '+' : ''}${shown.toFixed(1)} dB`}</span>
    </label>
  );
}

function NamKnob({
  knob,
  value,
  onError,
}: {
  knob: (typeof NAM_KNOBS)[number];
  value: number;
  onError: (message: string) => void;
}) {
  const sending = useRef(false);
  const send = async (next: number, commit: boolean) => {
    if (!commit && sending.current) return;
    sending.current = true;
    try {
      await api.recordNam(knob.symbol, next, commit);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      sending.current = false;
    }
  };
  return (
    <Knob
      label={knob.label}
      min={knob.min}
      max={knob.max}
      units="dB"
      valueLabels={knob.valueLabels}
      value={value}
      onPreview={(next) => void send(next, false)}
      onCommit={(next) => void send(next, true)}
    />
  );
}

/** MIDI learn for the three buttons; the app listens to PiPedal's MIDI input itself. */
function Footswitches({ status, busy, run }: { status: RecordStatus; busy: string | null; run: Run }) {
  const [open, setOpen] = useState(() => !Object.values(status.midi).some(Boolean));
  return (
    <details className="midi-bindings record-midi" open={open || status.learning !== null} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>MIDI footswitches</summary>
      <p className="muted small">
        Press <strong>Learn</strong>, then a footswitch on your controller (such as an M-VAVE Chocolate). It must send CC or
        notes, and be selected under <em>Settings → MIDI Input</em> in PiPedal. The footswitches work while PiPedal is on the{' '}
        <strong>{status.recordPreset}</strong> preset, also with this page closed.
        {!status.midiConnected && <strong> Not connected to PiPedal's MIDI input right now.</strong>}
      </p>
      <ul>
        {MIDI_ACTIONS.map(({ action, label, hint }) => (
          <li key={action}>
            <span title={hint}>{label}</span>
            <span className={status.midi[action] ? 'chip' : 'muted small'}>
              {status.learning === action || busy === `midi:${action}` ? 'Press a footswitch…' : (status.midi[action] ?? 'Not set')}
            </span>
            <button className="btn small" disabled={busy !== null || !status.midiConnected} onClick={() => void run(`midi:${action}`, () => api.learnRecordMidi(action))}>
              {busy === `midi:${action}` ? 'Listening…' : 'Learn'}
            </button>
            {status.midi[action] && (
              <button className="link small" disabled={busy !== null} onClick={() => void run(`midi-clear:${action}`, () => api.clearRecordMidi(action))}>
                Clear
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Settings({ status, busy, run }: { status: RecordStatus; busy: string | null; run: Run }) {
  const session = status.session!;
  const [latency, setLatency] = useState(session.latencyMs === null ? '' : String(session.latencyMs));
  useEffect(() => setLatency(session.latencyMs === null ? '' : String(session.latencyMs)), [session.latencyMs]);
  const saveLatency = () => {
    const text = latency.trim();
    const value = text === '' ? null : Number(text);
    if (value !== null && !Number.isFinite(value)) return;
    if (value === session.latencyMs) return;
    void run('settings', () => api.recordSettings({ latencyMs: value }));
  };
  return (
    <details className="midi-bindings record-settings">
      <summary>Recording settings</summary>
      <label className="record-setting">
        <input
          type="checkbox"
          checked={session.returnToCursor}
          disabled={busy !== null}
          onChange={(e) => void run('settings', () => api.recordSettings({ returnToCursor: e.target.checked }))}
        />
        Stop returns to the cursor, so Play repeats the take you just recorded
      </label>
      <label className="record-setting">
        Latency compensation
        <input
          type="number"
          min={0}
          max={250}
          step={0.5}
          value={latency}
          placeholder={String(status.latencyDefaultMs)}
          onChange={(e) => setLatency(e.target.value)}
          onBlur={saveLatency}
          onKeyDown={(e) => e.key === 'Enter' && saveLatency()}
          aria-label="Latency compensation in milliseconds"
        />
        ms
        <span className="muted small">
          Empty uses {status.latencyDefaultMs} ms, from PiPedal's audio buffers. Raise it if takes play back late, lower it if
          they come early.
        </span>
      </label>
    </details>
  );
}
