import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { clearWhiteBackground } from '../clearBackground.ts';
import { ListenSession, type ListenState } from '../listenWorklet.ts';
import type { GuitarInfoChange, PlayControl, PlayEffect, PlayGuitar, PlayRole, PlayStage, PlayStatus, ToneGridGearInfo } from '../types.ts';
import { Knob } from './Knob.tsx';
import { GUITAR_TRACKS_EVENT, SourcePicker, usePiPedalPreview } from './PiPedalPreview.tsx';
import { RichTextEditor } from './RichText.tsx';
import { VuMeter, type MeterFeed, type MeterLevel } from './VuMeter.tsx';

const POLL_MS = 5_000;
/** The server's limit, in characters of the text with its bold and italic markers. */
const MAX_GUITAR_DESCRIPTION = 50_000;
const RECORDING_POLL_MS = 1_000;

const guitarTracksChanged = () => window.dispatchEvent(new Event(GUITAR_TRACKS_EVENT));

const METER_RETRY_MS = 3_000;

function usePageVisible(): boolean {
  const [shown, setShown] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setShown(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return shown;
}

/**
 * The rig's input (block `input`'s output) and PiPedal's output levels over the server's meter socket; none when
 * `input` is null or the browser tab is in the background.
 */
function useMeters(input: number | null): MeterFeed | null {
  const [feed, setFeed] = useState<MeterFeed | null>(null);
  const shown = usePageVisible();
  useEffect(() => {
    if (input === null || !shown) return;
    const listeners = new Map<string, Set<(level: MeterLevel) => void>>();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/play/meters?input=${input}`;
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let closed = false;
    const connect = () => {
      socket = new WebSocket(url);
      socket.onmessage = (event) => {
        const { id, ...level } = JSON.parse(event.data as string) as MeterLevel & { id: string };
        listeners.get(id)?.forEach((listener) => listener(level));
      };
      socket.onclose = () => {
        if (!closed) retry = window.setTimeout(connect, METER_RETRY_MS);
      };
    };
    connect();
    setFeed({
      listen(id, listener) {
        const set = listeners.get(id) ?? new Set();
        listeners.set(id, set.add(listener));
        return () => set.delete(listener);
      },
    });
    return () => {
      closed = true;
      window.clearTimeout(retry);
      socket?.close();
      setFeed(null);
    };
  }, [input, shown]);
  return feed;
}

const LISTEN_VOLUME_KEY = 't3k-listen-volume';

/** Listen here in this browser: null while not listening. */
function useListen() {
  const [state, setState] = useState<ListenState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(() => {
    const saved = Number(localStorage.getItem(LISTEN_VOLUME_KEY));
    return Number.isFinite(saved) && saved > 0 && saved <= 1 ? saved : 0.8;
  });
  const session = useRef<ListenSession | null>(null);
  useEffect(() => () => session.current?.stop(), []);

  // Called from a click: browsers only start audio after a gesture.
  const start = () => {
    setProblem(null);
    setState({ playing: false, bufferedMs: 0, server: null, problem: null });
    let failed = false;
    const created = new ListenSession(volume, setState, (message) => {
      failed = true;
      session.current = null;
      setState(null);
      setProblem(message);
    });
    if (!failed) session.current = created;
  };
  const stop = () => {
    session.current?.stop();
    session.current = null;
    setState(null);
  };
  const setVolume = (value: number) => {
    setVolumeState(value);
    localStorage.setItem(LISTEN_VOLUME_KEY, String(value));
    session.current?.setVolume(value);
  };
  return { state, problem, volume, start, stop, setVolume };
}

interface Props {
  visible: boolean;
  /** Opens the Library's amps, whose Select replaces the Play preset's amp capture. */
  onChangeAmp?: () => void;
  /** Opens the Library's cabinets, whose Select loads an IR into the cabinet. */
  onChangeCabinet?: () => void;
  /** Opens the Library's presets, which load a whole rig. */
  onOpenLibrary?: () => void;
}

interface ControlChange {
  id: number;
  symbol: string;
  value: number;
  commit: boolean;
}

/**
 * The Play tab: PiPedal's "TONE3000 Play" preset as a rig — any number of pedals before the amp, the amp, any number
 * of effects after it and the cabinet. Each block is edited with its plugin's own controls, as in PiPedal.
 */
export function PlayRig({ visible, onChangeAmp, onChangeCabinet, onOpenLibrary }: Props) {
  const [status, setStatus] = useState<PlayStatus | null>(null);
  const [gear, setGear] = useState<ToneGridGearInfo | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [adding, setAdding] = useState<'pre' | 'post' | null>(null);
  const [guitarsOpen, setGuitarsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = usePiPedalPreview(null, visible);
  const meters = useMeters(visible && status?.active ? status.inputMeter : null);
  const listen = useListen();

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.play());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const recordingNow = Boolean(status?.guitarRecording);
  useEffect(() => {
    if (!visible) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), recordingNow ? RECORDING_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [visible, refresh, recordingNow]);

  useEffect(() => {
    if (visible && !gear) api.playGear().then(setGear).catch(() => undefined);
  }, [visible, gear]);

  const run = async (key: string, action: () => Promise<PlayStatus>) => {
    setBusy(key);
    setError(null);
    try {
      setStatus(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      void refresh();
      return false;
    } finally {
      setBusy(null);
    }
  };

  // One control request at a time; while one is under way, later positions of a dragged knob replace each other.
  const controls = useRef<{ busy: boolean; queue: ControlChange[] }>({ busy: false, queue: [] });
  const sendControls = useCallback(async () => {
    const pending = controls.current;
    if (pending.busy) return;
    const change = pending.queue.shift();
    if (!change) return;
    pending.busy = true;
    try {
      const result = await api.setPlayControl(change.id, change.symbol, change.value, change.commit);
      if (result) setStatus(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.busy = false;
      void sendControls();
    }
  }, []);
  const setControl = (id: number, symbol: string, value: number, commit: boolean) => {
    const queue = controls.current.queue;
    const last = queue.at(-1);
    const change = { id, symbol, value, commit };
    if (last && last.id === id && last.symbol === symbol && !last.commit) queue[queue.length - 1] = change;
    else queue.push(change);
    void sendControls();
  };

  // A recording that ended (stopped here or after its longest time) is a new sample track.
  const wasRecording = useRef(false);
  useEffect(() => {
    if (wasRecording.current && !recordingNow) guitarTracksChanged();
    wasRecording.current = recordingNow;
  }, [recordingNow]);

  const stages = status?.stages ?? [];
  const byRole = (role: PlayRole) => stages.filter((s) => s.role === role);
  const stage = stages.find((s) => s.instanceId === selected) ?? null;

  let header;
  if (!status) {
    header = <span className="muted">Checking PiPedal…</span>;
  } else if (!status.reachable) {
    header = (
      <span className="muted" title={status.error}>
        PiPedal isn't reachable from this server. The Play tab works when this app runs on the PiPedal machine.
      </span>
    );
  } else if (!status.active) {
    header = (
      <>
        <span>
          PiPedal is on <strong>{status.currentPreset ?? 'another preset'}</strong>. Open, or a choice in the Library,
          switches it to <strong>{status.presetName}</strong>.
          {status.presetChanged && (
            <> Save the changes to <strong>{status.currentPreset}</strong> in PiPedal first; switching presets would lose them.</>
          )}
        </span>
        <button className="btn primary small" disabled={busy !== null} onClick={() => void run('open', () => api.openPlay())}>
          {busy === 'open' ? 'Opening…' : `Open ${status.presetName}`}
        </button>
      </>
    );
  } else {
    header = (
      <>
        <span>
          Playing PiPedal's <strong>{status.presetName}</strong> preset.
        </span>
        <SaveAs busy={busy} suggestion={status.loaded?.name ?? ''} onSave={(name) => run('save', () => api.savePlayPreset(name))} />
        <button
          className={`btn small ${listen.state ? 'listen-on' : ''}`}
          disabled={!listen.state && !status.streamTap}
          title={
            listen.state
              ? 'Stop listening here and unmute the rig’s speaker'
              : status.streamTap
                ? 'Hear the rig in this browser, a little delayed; the rig’s speaker (USB out) is muted meanwhile'
                : 'Needs the T3K Stream tap plugin in PiPedal: run deploy/install.sh again'
          }
          onClick={() => (listen.state ? listen.stop() : listen.start())}
        >
          {listen.state ? 'Stop listening' : 'Listen here'}
        </button>
        <button
          className="btn small"
          disabled={preview.busy}
          onClick={() => {
            preview.stop();
            window.setTimeout(() => void refresh(), 1500);
          }}
        >
          {status.returnPreset ? `Stop and return to ${status.returnPreset}` : 'Stop'}
        </button>
      </>
    );
  }

  const card = (s: PlayStage) => (
    <StageCard
      key={s.instanceId}
      stage={s}
      selected={s.instanceId === selected}
      busy={busy !== null}
      onSelect={() => {
        setAdding(null);
        setGuitarsOpen(false);
        setSelected(s.instanceId === selected ? null : s.instanceId);
      }}
      onToggle={() => void run(`enable${s.instanceId}`, () => api.setPlayStageEnabled(s.instanceId, !s.enabled))}
      onControl={(symbol, value, commit) => setControl(s.instanceId, symbol, value, commit)}
    />
  );
  const addButton = (role: 'pre' | 'post') => (
      <button
        key={`add-${role}`}
        className={`play-add ${adding === role ? 'active' : ''}`}
        disabled={busy !== null}
        onClick={() => {
          setSelected(null);
          setGuitarsOpen(false);
          setAdding(adding === role ? null : role);
        }}
        title={role === 'pre' ? 'Add a pedal before the amp' : 'Add an effect after the amp'}
      >
        <span className="play-add-chip">
          +<span>{role === 'pre' ? 'Pedal' : 'Effect'}</span>
        </span>
      </button>
    );

  return (
    <section className="play" hidden={!visible} aria-label="Play">
      <div className={`pipedal-bar ${status?.active ? 'active' : ''}`}>
        <span className={`dot ${status?.active ? 'on' : ''}`} />
        <div className="pipedal-bar-body">{header}</div>
        {status?.reachable && <SourcePicker preview={preview} />}
      </div>
      {error && <div className="alert">{error}</div>}
      {listen.problem && <div className="alert">{listen.problem}</div>}
      {listen.state ? (
        <ListenBar state={listen.state} volume={listen.volume} onVolume={listen.setVolume} onStop={listen.stop} />
      ) : (
        status?.listen?.muted && (
          <div className="listen-bar">
            <span>
              USB out muted:{' '}
              {status.listen.listeners === 0
                ? 'a browser just stopped listening, so it unmutes in a few seconds.'
                : status.listen.listeners === 1
                  ? 'a browser is listening to the rig.'
                  : `${status.listen.listeners} browsers are listening to the rig.`}
            </span>
            <button className="btn small" onClick={() => void api.stopListening().then(() => refresh(), (e: Error) => setError(e.message))}>
              Unmute speaker
            </button>
          </div>
        )
      )}
      {status?.active && status.loaded && (
        <p className="muted small">
          Loaded from the Library: <strong>{status.loaded.name}</strong>.
          {status.loaded.skipped.length > 0 && <> Not available in PiPedal: {status.loaded.skipped.join(', ')}.</>}
        </p>
      )}

      {status?.active && (
        <>
          <div className="play-chain" role="list">
            {[
              <GuitarCard
                key="guitar"
                guitar={status.guitars.find((g) => g.selected) ?? null}
                open={guitarsOpen}
                onClick={() => {
                  setSelected(null);
                  setAdding(null);
                  setGuitarsOpen(!guitarsOpen);
                }}
              />,
              <VuMeter key="meter-in" id="in" label="IN" feed={meters} />,
              ...byRole('pre').map(card),
              addButton('pre'),
              ...byRole('amp').map(card),
              ...byRole('post').map(card),
              addButton('post'),
              <VuMeter key="meter-out" id="out" label="OUT" feed={meters} />,
              ...byRole('cab').map(card),
              ...(listen.state
                ? [
                    <div key="listen-out" className="play-listen-out" role="img" aria-label="Playing in this browser" title="Listening here: the rig plays in this browser">
                      <span className="play-listen-icons" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                          <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                        </svg>
                        /
                        <svg viewBox="0 0 24 24">
                          <path d="M11 5 6 9H2v6h4l5 4V5z" />
                          <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
                        </svg>
                      </span>
                      <span className="play-listen-arrow" aria-hidden="true" />
                    </div>,
                  ]
                : []),
            ].flatMap((node, i) => {
              // The wire passes straight through the add buttons, the meters and the turn up to Listen here; its arrow
              // points only at blocks.
              const through = ['add-', 'meter-', 'listen-'].some((prefix) => String(node.key).startsWith(prefix));
              return i === 0 ? [node] : [<span key={`wire${i}`} className={`play-wire ${through ? 'through' : ''}`} aria-hidden="true" />, node];
            })}
          </div>

          {guitarsOpen && (
            <GuitarPanel
              guitars={status.guitars}
              recording={status.guitarRecording}
              busy={busy !== null}
              onSaveInfo={(id, info) => run('guitar', () => api.setGuitarInfo(id, info)).then((ok) => (ok && guitarTracksChanged(), ok))}
              onRecord={(id, pickup) => {
                if (preview.status?.sample?.playing) preview.stopSample();
                void run('guitar', () => api.startGuitarRecording(id, pickup));
              }}
              onStopRecording={() => void run('guitar', () => api.stopGuitarRecording())}
              onRemoveRecording={(id, pickup) => void run('guitar', () => api.removeGuitarRecording(id, pickup)).then((ok) => ok && guitarTracksChanged())}
              onPlayTrack={(track) => {
                // Choosing another track while a sample plays starts it already.
                const switches = Boolean(preview.status?.sample?.playing) && preview.source !== track;
                preview.setSource(track);
                if (!switches) preview.runAction(`track${track}`, () => api.playPiPedalSample(track));
              }}
              onAdd={(files) =>
                void run('guitar', async () => {
                  let result!: PlayStatus;
                  for (const file of files) result = await api.addGuitar(await clearWhiteBackground(file));
                  return result;
                })
              }
              onSelect={(id) => void run('guitar', () => api.selectGuitar(id))}
              onRemove={(id) => void run('guitar', () => api.removeGuitar(id))}
              onClose={() => setGuitarsOpen(false)}
            />
          )}

          {adding && (
            <AddPanel
              role={adding}
              gear={gear}
              effects={status.effects}
              busy={busy}
              onAdd={(spec) =>
                void run(`add-${adding}`, () => api.addPlayStage(adding, spec)).then((ok) => ok && setAdding(null))
              }
              onClose={() => setAdding(null)}
            />
          )}

          {stage && (
            <StagePanel
              key={stage.instanceId}
              stage={stage}
              gear={gear}
              busy={busy}
              position={byRole(stage.role).indexOf(stage)}
              count={byRole(stage.role).length}
              onToggle={() => void run(`enable${stage.instanceId}`, () => api.setPlayStageEnabled(stage.instanceId, !stage.enabled))}
              onRemove={() => void run(`remove${stage.instanceId}`, () => api.removePlayStage(stage.instanceId)).then((ok) => ok && setSelected(null))}
              onMove={(by) => void run(`move${stage.instanceId}`, () => api.movePlayStage(stage.instanceId, by))}
              onCapture={(captureId) => void run(`capture${stage.instanceId}`, () => api.setPlayCapture(stage.instanceId, captureId))}
              onVariant={(value) => void run(`variant${stage.instanceId}`, () => api.setPlayVariant(stage.instanceId, value))}
              onFile={(property, value) => void run(`file${stage.instanceId}`, () => api.setPlayFile(stage.instanceId, property, value))}
              onControl={(symbol, value, commit) => setControl(stage.instanceId, symbol, value, commit)}
              onChangeAmp={onChangeAmp}
              onChangeCabinet={onChangeCabinet}
              onOpenLibrary={onOpenLibrary}
              cabinet={status.cabinet}
              onCabinet={(change) =>
                run('cabinet', async () => {
                  if (change.remove) return api.removeOwnCabinet();
                  let result = await api.setOwnCabinet(change.title, change.subtitle);
                  if (change.image) result = await api.setOwnCabinetImage(await clearWhiteBackground(change.image));
                  return result;
                })
              }
            />
          )}
          {!stage && !adding && !guitarsOpen && (
            <p className="muted small">
              Click a block to adjust it. In the{' '}
              {onOpenLibrary ? (
                <button className="link small" onClick={onOpenLibrary}>
                  Library
                </button>
              ) : (
                'Library'
              )}{' '}
              a preset replaces the whole rig, and pedals, amps and cabinets go into it.
            </p>
          )}
        </>
      )}
    </section>
  );
}

const ROLE_LABELS: Record<PlayRole, string> = { pre: 'Pedal', amp: 'Amp', post: 'Effect', cab: 'Cabinet' };
/** The cabinet choice for the player's own cabinet, as the server names it. */
const OWN_CABINET = 'own';

type CabinetChange = { remove: true } | { remove?: false; title: string; subtitle: string; image: File | null };

/** Names the player's own cabinet and its picture, the first choice for the cabinet. */
function OwnCabinetForm({
  cabinet,
  busy,
  onSave,
}: {
  cabinet: PlayStatus['cabinet'];
  busy: boolean;
  onSave: (change: CabinetChange) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [image, setImage] = useState<File | null>(null);
  if (!open) {
    return (
      <button
        className="link small"
        onClick={() => {
          setTitle(cabinet?.title ?? '');
          setSubtitle(cabinet?.subtitle ?? '');
          setImage(null);
          setOpen(true);
        }}
      >
        {cabinet ? `Edit ${cabinet.title}` : 'Add your own cabinet'}
      </button>
    );
  }
  return (
    <form
      className="play-cabinet-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ title, subtitle, image }).then((ok) => ok && setOpen(false));
      }}
    >
      <label className="play-field">
        <span>Name</span>
        <input value={title} maxLength={80} placeholder="Laney 1 x 12" onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="play-field">
        <span>Model</span>
        <input value={subtitle} maxLength={120} placeholder="Lionheart 1 x 12 Celestion G12H 70th Anniversary" onChange={(e) => setSubtitle(e.target.value)} />
      </label>
      <label className="play-field">
        <span>Picture</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
      </label>
      <div className="play-save">
        <button className="btn small primary" type="submit" disabled={busy || !title.trim()}>
          Save
        </button>
        <button className="link small" type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
        {cabinet && (
          <button className="link small danger" type="button" disabled={busy} onClick={() => void onSave({ remove: true }).then((ok) => ok && setOpen(false))}>
            Remove
          </button>
        )}
      </div>
    </form>
  );
}

/** The start of the chain: the selected guitar's picture, with its name, description and recorded pickups if any. */
function GuitarCard({ guitar, open, onClick }: { guitar: PlayGuitar | null; open: boolean; onClick: () => void }) {
  const recorded = guitar?.pickups.filter((p) => p.track) ?? [];
  return (
    <div className="play-guitar" role="listitem">
      <button className={`play-guitar-pick ${open ? 'selected' : ''}`} onClick={onClick} aria-pressed={open} title="Choose your guitar">
        {guitar ? <img src={guitar.url} alt="Your guitar" /> : <span className="play-guitar-empty">Add a picture of your guitar</span>}
      </button>
      <span className="play-card-role">Guitar</span>
      {guitar?.name && <span className="play-guitar-name">{guitar.name}</span>}
      {recorded.length > 0 && (
        <span className="play-guitar-pickups" title="Recorded pickups: under Sample in Rig input">
          {recorded.map((p) => (
            <span key={p.track}>{p.label}</span>
          ))}
        </span>
      )}
    </div>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The seconds of the guitar recording under way, counted on between status updates. */
function useRecordingSeconds(recording: PlayStatus['guitarRecording']): number {
  const [now, setNow] = useState(() => Date.now());
  const [base, setBase] = useState({ seconds: 0, at: Date.now() });
  useEffect(() => setBase({ seconds: recording?.seconds ?? 0, at: Date.now() }), [recording?.seconds]);
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [recording]);
  return recording ? Math.min(recording.maxSeconds, base.seconds + Math.max(0, now - base.at) / 1000) : 0;
}

interface GuitarActions {
  onSaveInfo: (id: string, info: GuitarInfoChange) => Promise<boolean>;
  onRecord: (id: string, pickup: string) => void;
  onStopRecording: () => void;
  onRemoveRecording: (id: string, pickup: string) => void;
  /** Plays a recording through the rig, as a sample track. */
  onPlayTrack: (track: string) => void;
}

function GuitarPanel({
  guitars,
  recording,
  busy,
  onAdd,
  onSelect,
  onRemove,
  onClose,
  ...actions
}: {
  guitars: PlayGuitar[];
  recording: PlayStatus['guitarRecording'];
  busy: boolean;
  onAdd: (files: File[]) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
} & GuitarActions) {
  const input = useRef<HTMLInputElement>(null);
  const shown = guitars.find((g) => g.id === recording?.guitarId) ?? guitars.find((g) => g.selected) ?? null;
  return (
    <div className="play-panel">
      <div className="play-panel-head">
        <strong>Your guitars</strong>
        <span className="muted small">The picture at the start of the chain. Click one to use and describe it. Saved on the PiPedal machine.</span>
        <span className="spacer" />
        <button className="link small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="play-guitar-grid">
        {guitars.map((g) => (
          <div key={g.id} className={`play-guitar-choice ${g.selected ? 'selected' : ''}`}>
            <button disabled={busy} onClick={() => onSelect(g.id)} aria-pressed={g.selected} title="Use and describe this guitar">
              <img src={g.url} alt="" loading="lazy" />
            </button>
            {g.name && <span className="play-guitar-choice-name">{g.name}</span>}
          </div>
        ))}
        <button className="play-add play-guitar-add" disabled={busy} onClick={() => input.current?.click()}>
          +<span>Add picture</span>
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onAdd(files);
        }}
      />
      {shown && <GuitarEditor key={shown.id} guitar={shown} recording={recording} busy={busy} onRemove={onRemove} {...actions} />}
    </div>
  );
}

/** What each position of a Stratocaster's 5-way switch sounds like, by position key. */
const FIVE_WAY_SOUND: Record<string, string> = {
  bridge: 'Bridge pickup alone: sharp, bright and cutting.',
  'bridge-middle': 'Bridge and middle together: the hollow, classic Stratocaster "quack".',
  middle: 'Middle pickup alone: balanced, clear mids.',
  'middle-neck': 'Middle and neck together: a "quack" with more warmth and low end than bridge + middle.',
  neck: 'Neck pickup alone: warm, full and round, for solos and chords.',
};

const positionSound = (positions: 3 | 5, key: string) =>
  positions === 5 ? FIVE_WAY_SOUND[key] : key === 'middle' ? 'On a guitar with two pickups: both together.' : undefined;

const pickupLabels = (guitar: PlayGuitar) => Object.fromEntries(guitar.pickups.map((p) => [p.key, p.label]));

/** A guitar's name, description and pickup switch, each position with a dry recording to play the rig with. */
function GuitarEditor({
  guitar,
  recording,
  busy,
  onSaveInfo,
  onRecord,
  onStopRecording,
  onRemoveRecording,
  onPlayTrack,
  onRemove,
}: { guitar: PlayGuitar; recording: PlayStatus['guitarRecording']; busy: boolean; onRemove: (id: string) => void } & GuitarActions) {
  const [name, setName] = useState(guitar.name);
  const [description, setDescription] = useState(guitar.description);
  const [labels, setLabels] = useState(() => pickupLabels(guitar));
  const seconds = useRecordingSeconds(recording);
  const savedLabels = JSON.stringify(pickupLabels(guitar));
  useEffect(() => setName(guitar.name), [guitar.name]);
  useEffect(() => setDescription(guitar.description), [guitar.description]);
  useEffect(() => setLabels(JSON.parse(savedLabels) as Record<string, string>), [savedLabels]);
  const changed = name !== guitar.name || description !== guitar.description || guitar.pickups.some((p) => (labels[p.key] ?? p.label) !== p.label);
  const recordingHere = recording?.guitarId === guitar.id;
  return (
    <form
      className="play-guitar-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void onSaveInfo(guitar.id, { name, description, labels: Object.fromEntries(guitar.pickups.map((p) => [p.key, labels[p.key] ?? p.label])) });
      }}
    >
      <label className="play-field">
        <span>Name</span>
        <input value={name} maxLength={60} placeholder="e.g. Fender Telecaster '72" onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="play-field">
        <span>Description</span>
        <RichTextEditor
          value={description}
          onChange={setDescription}
          maxLength={MAX_GUITAR_DESCRIPTION}
          label="Description"
          placeholder="Pickups, strings, tuning, its story…"
        />
      </div>
      <div className="play-guitar-tracks">
        <span className="muted small">
          Dry recordings: plug the guitar straight in, set the pickup switch and play. It's recorded before the pedals and
          amp while you hear the rig, and plays under Sample in Rig input. Up to {clock(recording?.maxSeconds ?? 180)}.
        </span>
        <label className="play-guitar-switch small">
          <input
            type="checkbox"
            checked={guitar.positions === 5}
            disabled={busy || recordingHere}
            onChange={(e) => void onSaveInfo(guitar.id, { positions: e.target.checked ? 5 : 3 })}
          />
          5-way pickup switch (Stratocaster)
        </label>
        {guitar.pickups.map((p, i) => {
          const here = recordingHere && recording.pickup === p.key;
          return (
            <div key={p.key} className={`play-guitar-track ${here ? 'recording' : ''}`} title={positionSound(guitar.positions, p.key)}>
              <span className="play-guitar-position muted small">{i + 1}</span>
              <input
                value={labels[p.key] ?? p.label}
                maxLength={30}
                aria-label={`Position ${i + 1}`}
                onChange={(e) => setLabels({ ...labels, [p.key]: e.target.value })}
              />
              <span className="muted small play-guitar-track-state">
                {here ? <strong className="rec-dot">● {clock(seconds)}</strong> : p.track ? `${clock(p.seconds ?? 0)} recorded` : 'Not recorded'}
              </span>
              {here ? (
                <button type="button" className="btn small" onClick={onStopRecording}>
                  ■ Stop
                </button>
              ) : (
                <button type="button" className="btn small" disabled={busy || recording !== null} onClick={() => onRecord(guitar.id, p.key)}>
                  {p.track ? '● Record again' : '● Record'}
                </button>
              )}
              {p.track && !here && (
                <>
                  <button type="button" className="btn small" disabled={recording !== null} onClick={() => onPlayTrack(p.track!)}>
                    ▶ Play through rig
                  </button>
                  <button type="button" className="link small danger" disabled={busy || recording !== null} onClick={() => onRemoveRecording(guitar.id, p.key)}>
                    Remove
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="play-guitar-editor-actions">
        <button className="btn small primary" type="submit" disabled={busy || !changed || description.length > MAX_GUITAR_DESCRIPTION}>
          Save
        </button>
        {changed && (
          <button
            type="button"
            className="link small"
            onClick={() => {
              setName(guitar.name);
              setDescription(guitar.description);
              setLabels(pickupLabels(guitar));
            }}
          >
            Undo changes
          </button>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="link small danger"
          disabled={busy || recordingHere}
          onClick={() => {
            const what = guitar.pickups.some((p) => p.track) ? `${guitar.name || 'this guitar'} and its recordings` : guitar.name || 'this guitar picture';
            if (window.confirm(`Remove ${what}?`)) onRemove(guitar.id);
          }}
        >
          🗑 Remove guitar
        </button>
      </div>
    </form>
  );
}

const NAM_CARD_SYMBOLS = ['inputGain', 'outputGain'];
const isNam = (stage: PlayStage) => stage.uri.endsWith('/toob-nam') || stage.uri.includes('neural-amp-modeler');

/**
 * The controls a block shows on the board; the rest are in its panel. NAM blocks show their levels (the gate and EQ
 * are in the panel), the parametric EQ its band levels, other effects all their controls if they fit, the cabinet none.
 */
function onCard(stage: PlayStage, control: PlayControl): boolean {
  if (stage.role === 'cab') return false;
  if (isNam(stage)) return NAM_CARD_SYMBOLS.includes(control.symbol);
  if (/\/toob-parametric-eq(-stereo)?$/.test(stage.uri)) return /^(lf|lmf|hmf|hf)Level$/.test(control.symbol);
  return stage.controls.length <= 6;
}

/** Splits a long capture name such as "Light Gain — Gain 10h30 · Tone 9h" into lines and unbreakable parts. */
function CardText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\s+—\s+/).map((line, i) => (
        <span key={i} className="play-card-line">
          {line.split(/\s+·\s+/).map((part, j, parts) => (
            <span key={j} className="play-card-part">
              {part}
              {j < parts.length - 1 && ' ·'}
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

function StageCard({
  stage,
  selected,
  busy,
  onSelect,
  onToggle,
  onControl,
}: {
  stage: PlayStage;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onControl: (symbol: string, value: number, commit: boolean) => void;
}) {
  const knobs = stage.controls.filter((c) => onCard(stage, c));
  // Only the selected block's (orange frame) knobs can be turned, so a stray drag over the board changes nothing. The
  // on/off switch works on any block: a click can't change it by accident the way a drag turns a knob.
  const locked = !selected;
  return (
    <div
      className={`play-card play-${stage.role} ${stage.enabled || stage.file?.value === OWN_CABINET ? '' : 'off'} ${selected ? 'selected' : ''}`}
      role="listitem"
    >
      <button className="play-card-main" onClick={onSelect} aria-pressed={selected} title={`${stage.plugin}: adjust`}>
        <span className="play-card-art">
          {stage.image ? (
            <img src={stage.image} alt="" loading="lazy" />
          ) : (
            <span className="play-card-icon" style={{ maskImage: `url("${stage.icon}")`, WebkitMaskImage: `url("${stage.icon}")` }} />
          )}
        </span>
        <span className="play-card-text">
          <span className="play-card-role">{ROLE_LABELS[stage.role]}</span>
          <span className="play-card-title">{stage.title}</span>
          {stage.subtitle && (
            <span className="play-card-subtitle">
              <CardText text={stage.subtitle} />
            </span>
          )}
        </span>
      </button>
      {knobs.length > 0 && (
        <div
          className={`play-card-knobs ${locked ? 'locked' : ''}`}
          style={{ gridTemplateColumns: `repeat(${Math.min(knobs.length, 3)}, auto)` }}
          onClick={locked ? onSelect : undefined}
          title={locked ? 'Locked: click to select the block and adjust it' : undefined}
        >
          {knobs.map((control) => (
            <PluginControl key={control.symbol} control={control} disabled={busy || locked} onChange={onControl} />
          ))}
        </div>
      )}
      <button
        className={`play-led ${stage.enabled ? 'on' : ''}`}
        disabled={busy}
        onClick={onToggle}
        title={stage.enabled ? 'On: click to bypass' : 'Bypassed: click to turn on'}
        aria-label={`${stage.title} ${stage.enabled ? 'on' : 'off'}`}
      />
    </div>
  );
}

/** This browser's Listen here: how far behind the rig it plays, its volume and Stop. */
function ListenBar({
  state,
  volume,
  onVolume,
  onStop,
}: {
  state: ListenState;
  volume: number;
  onVolume: (volume: number) => void;
  onStop: () => void;
}) {
  const problem = state.problem ?? state.server?.error ?? null;
  let text;
  if (problem) text = problem;
  else if (!state.playing) text = 'Listening here: waiting for the rig’s audio…';
  else text = `Listening here, about ${(state.bufferedMs / 1000).toFixed(1)} s behind the rig.`;
  return (
    <div className="listen-bar on">
      <span className={`dot ${state.playing && !problem ? 'on' : ''}`} />
      <span className="listen-text">
        {text}
        {state.server?.muted && <> USB out is muted.</>}
      </span>
      <label className="listen-volume">
        Volume
        <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => onVolume(Number(e.target.value))} />
      </label>
      <button className="btn small" onClick={onStop}>
        Stop listening
      </button>
    </div>
  );
}

function SaveAs({ busy, suggestion, onSave }: { busy: string | null; suggestion: string; onSave: (name: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  if (!open) {
    return (
      <>
        {saved && <span className="muted small">Saved as “{saved}” in PiPedal.</span>}
        <button
          className="btn small"
          onClick={() => {
            setName(suggestion.slice(0, 80));
            setOpen(true);
          }}
          title="Save this rig as a new PiPedal preset"
        >
          Save as preset…
        </button>
      </>
    );
  }
  return (
    <form
      className="play-save"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(name).then((ok) => {
          if (!ok) return;
          setSaved(name.trim());
          setOpen(false);
          setName('');
        });
      }}
    >
      <input
        autoFocus
        value={name}
        maxLength={80}
        placeholder="Preset name"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        aria-label="Preset name"
      />
      <button className="btn small primary" type="submit" disabled={!name.trim() || busy !== null}>
        {busy === 'save' ? 'Saving…' : 'Save'}
      </button>
      <button className="link small" type="button" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

function AddPanel({
  role,
  gear,
  effects,
  busy,
  onAdd,
  onClose,
}: {
  role: 'pre' | 'post';
  gear: ToneGridGearInfo | null;
  effects: PlayEffect[];
  busy: string | null;
  onAdd: (spec: { capture: string } | { uri: string }) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const q = query.trim().toLowerCase();
  const allowed = effects.filter((e) => e.roles.includes(role));
  const types = [...new Set(allowed.map((e) => e.type.replace(/ \(Stereo\)$/, '')))].sort();
  const plugins = allowed.filter(
    (e) => (!type || e.type.replace(/ \(Stereo\)$/, '') === type) && (!q || e.label.toLowerCase().includes(q) || e.type.toLowerCase().includes(q)),
  );
  const pictured = plugins.filter((e): e is PlayEffect & { image: string } => e.image !== null);
  const listed = plugins.filter((e) => !e.image);
  const pedals = role === 'pre' && !type ? (gear?.pedals ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.family?.toLowerCase().includes(q)) : [];
  return (
    <div className="play-panel">
      <div className="play-panel-head">
        <strong>{role === 'pre' ? 'Add a pedal before the amp' : 'Add an effect after the amp'}</strong>
        <button className="link small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="play-add-filters">
        <input type="search" autoFocus placeholder="Search plugins…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search plugins" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Plugin type">
          <option value="">All types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {pedals.length > 0 && (
        <>
          <div className="muted small">ToneGrid pedals (NAM captures)</div>
          <div className="play-pick-grid">
            {pedals.map((pedal) => {
              const capture = pedal.captures.find((c) => c.recommended) ?? pedal.captures[0];
              return (
                <button key={pedal.id} className="play-pick" disabled={busy !== null} onClick={() => onAdd({ capture: capture.id })} title={pedal.section ?? pedal.name}>
                  {pedal.hasImage ? <img src={`/api/play/pedals/${encodeURIComponent(pedal.id)}/image`} alt="" loading="lazy" /> : <span className="play-card-plate">{pedal.name}</span>}
                  <span>{pedal.name}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="muted small">
        PiPedal plugins ({plugins.length}){role === 'post' && ' · Neural Amp Modeler and Cab IR go before the amp'}
      </div>
      {plugins.length === 0 && <div className="muted small">No plugins match.</div>}
      {pictured.length > 0 && (
        <div className="play-pick-grid">
          {pictured.map((effect) => (
            <button key={effect.uri} className="play-pick" disabled={busy !== null} onClick={() => onAdd({ uri: effect.uri })} title={`${effect.type} · ${effect.uri}`}>
              <img src={effect.image} alt="" loading="lazy" />
              <span>{effect.label}</span>
            </button>
          ))}
        </div>
      )}
      {listed.length > 0 && (
        <div className="play-plugin-list">
          {listed.map((effect) => {
            const mask = `url(${effect.icon})`;
            return (
              <button key={effect.uri} className="play-plugin" disabled={busy !== null} onClick={() => onAdd({ uri: effect.uri })} title={effect.uri}>
                <span className="play-plugin-icon" style={{ maskImage: mask, WebkitMaskImage: mask }} aria-hidden="true" />
                <span className="play-plugin-text">
                  <strong>{effect.label}</strong>
                  <span className="muted small">{effect.type}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StagePanel({
  stage,
  gear,
  busy,
  position,
  count,
  onToggle,
  onRemove,
  onMove,
  onCapture,
  onVariant,
  onFile,
  onControl,
  onChangeAmp,
  onChangeCabinet,
  onOpenLibrary,
  cabinet,
  onCabinet,
}: {
  stage: PlayStage;
  gear: ToneGridGearInfo | null;
  busy: string | null;
  position: number;
  count: number;
  onToggle: () => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
  onCapture: (captureId: string) => void;
  onVariant: (value: string) => void;
  onFile: (property: string, value: string) => void;
  onControl: (symbol: string, value: number, commit: boolean) => void;
  onChangeAmp?: () => void;
  onChangeCabinet?: () => void;
  onOpenLibrary?: () => void;
  cabinet: PlayStatus['cabinet'];
  onCabinet?: (change: CabinetChange) => Promise<boolean>;
}) {
  const pedal = stage.pedal ? gear?.pedals.find((p) => p.id === stage.pedal!.id) : undefined;
  const movable = stage.role === 'pre' || stage.role === 'post';
  const groups = stage.file ? [...new Set(stage.file.choices.map((c) => c.group))] : [];
  return (
    <div className={`play-panel plugin-panel ${stage.enabled ? '' : 'off'}`}>
      <div className="play-panel-head">
        <label className="play-switch" title={stage.enabled ? 'On' : 'Bypassed'}>
          <input type="checkbox" checked={stage.enabled} disabled={busy !== null} onChange={onToggle} />
          <span />
        </label>
        <strong>{stage.title}</strong>
        {stage.plugin !== stage.title && <span className="muted small">{stage.plugin}</span>}
        <span className="spacer" />
        {movable && (
          <>
            <button className="btn small" disabled={busy !== null || position <= 0} onClick={() => onMove(-1)} title="Move earlier">
              ←
            </button>
            <button className="btn small" disabled={busy !== null || position >= count - 1} onClick={() => onMove(1)} title="Move later">
              →
            </button>
            <button className="btn small" disabled={busy !== null} onClick={onRemove}>
              Remove
            </button>
          </>
        )}
        {stage.role === 'amp' && onChangeAmp && (
          <button className="btn small" onClick={onChangeAmp}>
            Change amp
          </button>
        )}
        {stage.role === 'amp' && onOpenLibrary && (
          <button className="link small" onClick={onOpenLibrary}>
            Load a Library rig
          </button>
        )}
        {stage.role === 'cab' && onChangeCabinet && (
          <button className="btn small" onClick={onChangeCabinet}>
            Change cabinet
          </button>
        )}
      </div>

      {pedal && (
        <label className="play-field">
          <span>Capture</span>
          <select value={stage.pedal!.captureId} disabled={busy !== null} onChange={(e) => onCapture(e.target.value)}>
            {pedal.captures.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {c.recommended ? ' (recommended)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      {stage.variants && (
        <label className="play-field">
          <span>Variant ({stage.variants.choices.length})</span>
          <select value={stage.variants.value} disabled={busy !== null} onChange={(e) => onVariant(e.target.value)}>
            {stage.variants.choices.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {stage.file && stage.file.choices.length > 0 && (
        <label className="play-field">
          <span>{stage.role === 'cab' ? 'Cabinet IR' : stage.file.label}</span>
          <select value={stage.file.value ?? ''} disabled={busy !== null} onChange={(e) => onFile(stage.file!.property, e.target.value)}>
            {!stage.file.value && <option value="">Choose…</option>}
            {stage.file.value && !stage.file.choices.some((c) => c.value === stage.file!.value) && (
              <option value={stage.file.value}>{stage.file.value}</option>
            )}
            {groups.map((group) => (
              <optgroup key={group} label={group}>
                {stage.file!.choices
                  .filter((c) => c.group === group)
                  .map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {stage.role === 'cab' && (
        <p className="muted small">
          {cabinet
            ? `Choose ${cabinet.title} when you play through it: the Cab IR is then off, because your speaker is the cabinet. Choose an IR for headphones or a full-range speaker.`
            : "Playing through a guitar amp's speaker? That speaker is already the cabinet, so keep this off. Turn it on for headphones or a full-range speaker."}
        </p>
      )}
      {stage.role === 'cab' && onCabinet && <OwnCabinetForm cabinet={cabinet} busy={busy !== null} onSave={onCabinet} />}

      {stage.controls.some((c) => !onCard(stage, c)) && (
        <div className="nam-knobs plugin-controls">
          {stage.controls
            .filter((c) => !onCard(stage, c))
            .map((control) => (
              <PluginControl key={control.symbol} control={control} disabled={busy !== null} onChange={onControl} />
            ))}
        </div>
      )}
    </div>
  );
}

/** A plugin control drawn as PiPedal draws it: a dial, an on/off switch or a list. */
function PluginControl({
  control,
  disabled,
  onChange,
}: {
  control: PlayControl;
  disabled: boolean;
  onChange: (symbol: string, value: number, commit: boolean) => void;
}) {
  if (control.toggle) {
    const on = control.value >= (control.min + control.max) / 2;
    return (
      <div className="knob plugin-toggle">
        <span className="knob-label">{control.name}</span>
        <label className="play-switch">
          <input type="checkbox" checked={on} disabled={disabled} onChange={() => onChange(control.symbol, on ? control.min : control.max, true)} />
          <span />
        </label>
      </div>
    );
  }
  if (control.options) {
    return (
      <div className="knob plugin-select">
        <span className="knob-label">{control.name}</span>
        <select value={control.value} disabled={disabled} onChange={(e) => onChange(control.symbol, Number(e.target.value), true)}>
          {control.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    );
  }
  const valueLabels = Object.fromEntries(Object.entries(control.labels).map(([k, v]) => [Number(k), v]));
  return (
    <Knob
      label={control.name}
      value={control.value}
      min={control.min}
      max={control.max}
      units={control.units}
      log={control.log}
      integer={control.integer}
      valueLabels={valueLabels}
      disabled={disabled}
      onPreview={(value) => onChange(control.symbol, value, false)}
      onCommit={(value) => onChange(control.symbol, value, true)}
    />
  );
}
