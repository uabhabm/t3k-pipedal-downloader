import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_INPUTS } from 'neural-amp-modeler-wasm';
import { api } from '../api.ts';
import type { GuitarTracks, Model, PiPedalStatus, Tone } from '../types.ts';
import { Knob } from './Knob.tsx';

const POLL_MS = 10_000;
const SAMPLE_POLL_MS = 2_000;
/** Backing tracks show their play position, and footswitches can change their state at any time. */
const BACKING_POLL_MS = 1_000;
const SOURCE_KEY = 't3k.rigSource';

/** TONE3000's DI clips; the server fetches the same files for PiPedal's TooB File Player. */
export const SAMPLE_NAMES = DEFAULT_INPUTS.map((input) => input.name);
const DEFAULT_SAMPLE = DEFAULT_INPUTS.find((input) => input.default)?.name ?? SAMPLE_NAMES[0];

/** Recordings of the player's guitars, which play like sample tracks. */
const GUITAR_TRACK = /^di-[a-z0-9]{1,20}-(neck|middle|bridge|bridge-middle|middle-neck)$/;

/** Opens an app tab given as the event's detail, e.g. 'play'. */
export const OPEN_TAB_EVENT = 't3k:open-tab';
/** Sent when a guitar recording is made, renamed or removed, so sample track lists fetch them again. */
export const GUITAR_TRACKS_EVENT = 't3k:guitar-tracks';

export interface PiPedalPreviewState {
  status: PiPedalStatus | null;
  /** True when PiPedal answers, so ▶ Rig can switch it to the preview preset. */
  ready: boolean;
  busyModelId: number | null;
  busyCuratedId: string | null;
  /** True while a capture loads or the preview stops. */
  busy: boolean;
  error: string | null;
  /** What plays through the capture: '' for the guitar, otherwise a sample track name. */
  source: string;
  setSource: (source: string) => void;
  /** True while a capture plays in the preview preset, whose TooB File Player plays the sample tracks. */
  sampleReady: boolean;
  sampleBusy: boolean;
  /** Plays a model of the hook's tone, or of forTone. */
  play: (model: Model, forTone?: Tone) => void;
  /** Plays a capture from the curated amp library; resolves to whether PiPedal loaded it. */
  playCurated: (modelId: string) => Promise<boolean>;
  stop: () => void;
  playSample: () => void;
  stopSample: () => void;
  /** Sets a Neural Amp Modeler (or backing-track player) control in the preview preset; only a commit is saved. */
  setControl: (symbol: string, value: number, commit: boolean, target?: ControlTarget) => void;
  /** Runs another PiPedal request (backing-track transport, MIDI learn, ...); `busyAction` is `key` meanwhile. */
  runAction: (key: string, action: () => Promise<PiPedalStatus>) => void;
  busyAction: string | null;
}

type ControlTarget = 'nam' | 'backing';

interface ControlChange {
  target: ControlTarget;
  symbol: string;
  value: number;
  commit: boolean;
}

function storedSource(): string {
  const value = localStorage.getItem(SOURCE_KEY);
  return value === null ? DEFAULT_SAMPLE : value === '' || SAMPLE_NAMES.includes(value) || GUITAR_TRACK.test(value) ? value : DEFAULT_SAMPLE;
}

/** Choosing a curated capture for one of the Record tab's guitars. */
export interface AmpPick {
  label: string;
  currentModelId: string | null;
  pick: (modelId: string) => Promise<void>;
}

/** The PiPedal preview, or with `pickFor`, a stand-in whose ▶ Rig loads the capture into that guitar's amp instead. */
export function usePickablePreview(visible: boolean, pickFor?: AmpPick): { preview: PiPedalPreviewState; pickError: string | null } {
  const [pickBusy, setPickBusy] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const livePreview = usePiPedalPreview(null, visible && !pickFor);
  if (!pickFor) return { preview: livePreview, pickError: null };
  return {
    pickError,
    preview: {
      ...livePreview,
      ready: true,
      busy: pickBusy !== null,
      busyCuratedId: pickBusy,
      status: {
        reachable: true,
        preview: pickFor.currentModelId
          ? { toneId: 0, toneTitle: '', gear: '', modelId: 0, modelName: '', curatedModelId: pickFor.currentModelId, preset: '', returnPreset: null }
          : null,
      },
      playCurated: async (modelId) => {
        setPickBusy(modelId);
        setPickError(null);
        try {
          await pickFor.pick(modelId);
          return true;
        } catch (e) {
          setPickError((e as Error).message);
          return false;
        } finally {
          setPickBusy(null);
        }
      },
    },
  };
}

/** The banner while a tab picks an amp for the backing track or a recording's guitar, with a way to the other amp tab. */
export function AmpPickBanner({
  pickFor,
  onReturn,
  other,
}: {
  pickFor?: AmpPick;
  onReturn: () => void;
  other?: { label: string; go: () => void };
}) {
  return (
    <div className="info small curated-return">
      <span>
        {pickFor ? `Pick a capture with ▶ Rig for ${pickFor.label} of your recording.` : 'Pick a capture with ▶ Rig to play your backing track through it.'}
        {other && (
          <>
            {' '}
            Or choose from{' '}
            <button className="link small" onClick={other.go}>
              {other.label}
            </button>
            .
          </>
        )}
      </span>
      <button className="link small" onClick={onReturn}>
        {pickFor ? '← Back to recording' : '← Back to backing track'}
      </button>
    </div>
  );
}

export function usePiPedalPreview(tone: Tone | null, enabled: boolean): PiPedalPreviewState {
  const [status, setStatus] = useState<PiPedalStatus | null>(null);
  const [busyModelId, setBusyModelId] = useState<number | null>(null);
  const [busyCuratedId, setBusyCuratedId] = useState<string | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSourceState] = useState(storedSource);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.pipedal());
    } catch (e) {
      setStatus({ reachable: false, error: (e as Error).message, preview: null });
    }
  }, []);

  const samplePlaying = Boolean(status?.sample?.playing);
  const backingPlaying = Boolean(status?.backing?.playing);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const ms = backingPlaying ? BACKING_POLL_MS : samplePlaying ? SAMPLE_POLL_MS : POLL_MS;
    const timer = window.setInterval(() => void refresh(), ms);
    return () => window.clearInterval(timer);
  }, [enabled, refresh, samplePlaying, backingPlaying]);

  const run = async (action: () => Promise<PiPedalStatus>, setBusy: (busy: boolean) => void): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      void refresh();
      return false;
    } finally {
      setBusy(false);
    }
  };

  // One control request at a time; while one is under way, later drag positions of a knob replace each other.
  const controls = useRef<{ busy: boolean; queue: ControlChange[] }>({ busy: false, queue: [] });
  const sendControls = useCallback(async () => {
    const pending = controls.current;
    if (pending.busy) return;
    const change = pending.queue.shift();
    if (!change) return;
    pending.busy = true;
    try {
      const result = await api.setPiPedalControl(change.symbol, change.value, change.commit, change.target);
      if (result) setStatus(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.busy = false;
      void sendControls();
    }
  }, []);

  const sampleReady = Boolean(status?.preview && status.player);
  const sample = source || undefined;
  // With a backing track playing the guitar plays along live, so a new capture doesn't start the sample track.
  const captureSample = backingPlaying ? undefined : sample;

  return {
    status,
    ready: Boolean(status?.reachable),
    busyModelId,
    busyCuratedId,
    busy: busyModelId !== null || busyCuratedId !== null,
    error,
    source,
    setSource: (value) => {
      localStorage.setItem(SOURCE_KEY, value);
      setSourceState(value);
      if (!samplePlaying || value === source) return;
      if (!value) void run(() => api.stopPiPedalSample(), setSampleBusy);
      else if (sampleReady) void run(() => api.playPiPedalSample(value), setSampleBusy);
    },
    sampleReady,
    sampleBusy,
    play: (model, forTone) => {
      const target = forTone ?? tone;
      if (!target) return;
      void run(
        () => api.playOnPiPedal(model.id, target.id, target.title, target.gear, captureSample),
        (busy) => setBusyModelId(busy ? model.id : null),
      );
    },
    playCurated: (modelId) =>
      run(
        () => api.playCuratedOnPiPedal(modelId, captureSample),
        (busy) => setBusyCuratedId(busy ? modelId : null),
      ),
    stop: () => {
      const activeCurated = status?.preview?.curatedModelId;
      const activeModel = status?.preview?.modelId;
      void run(
        () => api.stopPiPedalPreview(),
        (busy) => {
          if (!busy) {
            setBusyCuratedId(null);
            setBusyModelId(null);
            return;
          }
          if (activeCurated) setBusyCuratedId(activeCurated);
          else setBusyModelId(activeModel ?? -1);
        },
      );
    },
    playSample: () => sample && sampleReady && void run(() => api.playPiPedalSample(sample), setSampleBusy),
    stopSample: () => void run(() => api.stopPiPedalSample(), setSampleBusy),
    setControl: (symbol, value, commit, target = 'nam') => {
      const queue = controls.current.queue;
      const last = queue.at(-1);
      const change = { target, symbol, value, commit };
      if (last && last.target === target && last.symbol === symbol && !last.commit) queue[queue.length - 1] = change;
      else queue.push(change);
      void sendControls();
    },
    runAction: (key, action) => void run(action, (busy) => setBusyAction(busy ? key : null)),
    busyAction,
  };
}

const NAM_KNOBS: { symbol: string; label: string; min: number; max: number; valueLabels?: Record<number, string> }[] = [
  { symbol: 'inputGain', label: 'Input Gain', min: -40, max: 40 },
  { symbol: 'outputGain', label: 'Output Gain', min: -40, max: 40 },
  { symbol: 'gate', label: 'Noise Gate', min: -120, max: 0, valueLabels: { [-120]: 'Off' } },
];

/** The preview preset's Neural Amp Modeler levels, adjusted live in PiPedal and kept for the next capture. */
function NamControls({ preview }: { preview: PiPedalPreviewState }) {
  const values = preview.status?.namControls;
  if (!values) return null;
  return (
    <div className="nam-controls">
      <span className="nam-controls-title">
        {preview.status?.namPlugin?.title ?? 'Neural Amp Modeler'}
        <span className="muted"> in PiPedal</span>
      </span>
      <div className="nam-knobs">
        {NAM_KNOBS.map((knob) => (
          <Knob
            key={knob.symbol}
            label={knob.label}
            min={knob.min}
            max={knob.max}
            units="dB"
            valueLabels={knob.valueLabels}
            value={values[knob.symbol] ?? knob.min}
            onPreview={(value) => preview.setControl(knob.symbol, value, false)}
            onCommit={(value) => preview.setControl(knob.symbol, value, true)}
          />
        ))}
      </div>
    </div>
  );
}

/** The player's guitar recordings, fetched again when one is made, renamed or removed. */
function useGuitarTracks(): GuitarTracks[] | null {
  const [tracks, setTracks] = useState<GuitarTracks[] | null>(null);
  useEffect(() => {
    const load = () => void api.guitarTracks().then(setTracks, () => setTracks((t) => t ?? []));
    load();
    window.addEventListener(GUITAR_TRACKS_EVENT, load);
    return () => window.removeEventListener(GUITAR_TRACKS_EVENT, load);
  }, []);
  return tracks;
}

export function SourcePicker({ preview }: { preview: PiPedalPreviewState }) {
  const { status, source, sampleReady, sampleBusy } = preview;
  const guitars = useGuitarTracks();
  const trackLabel = (name: string) => {
    for (const g of guitars ?? []) {
      const track = g.tracks.find((t) => t.name === name);
      if (track) return `${g.guitar}: ${track.label}`;
    }
    return name;
  };
  const playing = status?.sample?.playing ? trackLabel(status.sample.name) : null;
  const unlisted = GUITAR_TRACK.test(source) && !guitars?.some((g) => g.tracks.some((t) => t.name === source));

  let note = null;
  if (source && !status?.preview) {
    note = <span className="muted small">Press ▶ Rig next to a model to play this sample track through it.</span>;
  } else if (playing) {
    note = (
      <span className="small">
        Playing sample <strong>{playing}</strong> through PiPedal.
      </span>
    );
  }

  return (
    <div className="pipedal-source">
      <span className="muted small">Rig input</span>
      <div className="segmented small">
        <button className={source === '' ? 'active' : ''} onClick={() => preview.setSource('')}>
          Guitar
        </button>
        <button className={source !== '' ? 'active' : ''} onClick={() => preview.setSource(source || DEFAULT_SAMPLE)}>
          Sample
        </button>
      </div>
      {source !== '' && (
        <>
          <select value={source} onChange={(e) => preview.setSource(e.target.value)} aria-label="Sample track">
            {guitars?.length ? (
              <>
                <optgroup label="TONE3000 samples">
                  {SAMPLE_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
                {guitars.map((g, i) => (
                  <optgroup key={i} label={`${g.guitar} (your recordings)`}>
                    {g.tracks.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </>
            ) : (
              SAMPLE_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))
            )}
            {unlisted && <option value={source}>{guitars === null ? 'Your recording' : 'Removed recording'}</option>}
          </select>
          {sampleReady && (
            <>
              <button className="btn small" disabled={sampleBusy} onClick={preview.playSample}>
                {sampleBusy ? 'Loading…' : '▶ Play sample'}
              </button>
              {playing && (
                <button className="btn small" disabled={sampleBusy} onClick={preview.stopSample}>
                  ■ Stop sample
                </button>
              )}
            </>
          )}
        </>
      )}
      {note && <div className="pipedal-source-note">{note}</div>}
    </div>
  );
}

/**
 * Cabinet advice for a rig that ends in a guitar amp and speaker: the speaker is the cabinet, so captures and
 * preset blocks that add another one are flagged.
 */
function CabNote({ gear, cab }: { gear: string; cab: PiPedalStatus['cab'] }) {
  const activeCab = cab && cab.enabled && cab.afterNam ? cab : null;
  const extraCab = activeCab && (
    <>
      {' '}The preset's <strong>{activeCab.title}</strong> adds another cabinet; bypass it in PiPedal.
    </>
  );
  let text;
  if (gear === 'amp') {
    text = <>Amp-only capture: your guitar speaker is the cabinet.{extraCab}</>;
  } else if (gear === 'amp-cab' || gear === 'full-rig') {
    text = (
      <>
        Amp + cab capture: it already includes a cabinet, so through your guitar speaker you hear two. Amp-only
        captures suit your rig best.{extraCab}
      </>
    );
  } else if (extraCab) {
    text = extraCab;
  } else {
    return null;
  }
  return <div className="pipedal-source-note muted small">{text}</div>;
}

export function RigPlayButton({ preview, model, tone }: { preview: PiPedalPreviewState; model: Model; tone?: Tone }) {
  const playing = preview.status?.preview?.modelId === model.id;
  return (
    <button
      className={`btn small rig-play ${playing ? 'on' : ''}`}
      disabled={preview.busy}
      onClick={() => (playing ? preview.stop() : preview.play(model, tone))}
      title={playing ? 'Stop and restore the preset' : 'Play this capture through PiPedal and your rig'}
    >
      {preview.busyModelId === model.id ? 'Loading…' : playing ? '■ Stop' : '▶ Rig'}
    </button>
  );
}

/** Status of playing captures through PiPedal's Neural Amp Modeler and the audio interface on the Pi. */
export function PiPedalBar({
  preview,
  tone,
  idle = 'Use ▶ Rig next to a model to hear it through your amp.',
  sourcePicker = true,
}: {
  preview: PiPedalPreviewState;
  tone?: Tone;
  idle?: string;
  sourcePicker?: boolean;
}) {
  const { status, error } = preview;
  const active = status?.preview;

  let body;
  if (!status) {
    body = <span className="muted">Checking PiPedal…</span>;
  } else if (!status.reachable) {
    body = (
      <span className="muted" title={status.error}>
        PiPedal isn't reachable from this server. Playing through your rig works when this app runs on the PiPedal Pi.
      </span>
    );
  } else if (active) {
    body = (
      <>
        <span>
          Playing on PiPedal: <strong>{active.modelName}</strong>
          {active.toneTitle && active.toneId !== tone?.id && <> from {active.toneTitle}</>}, in preset{' '}
          <strong>{active.preset}</strong>.
        </span>
        <button className="link small" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_TAB_EVENT, { detail: 'play' }))}>
          Edit the rig in Play
        </button>
        <button className="btn small" disabled={preview.busy} onClick={preview.stop}>
          {active.returnPreset ? `Stop and return to ${active.returnPreset}` : 'Stop'}
        </button>
      </>
    );
  } else {
    const previewPreset = status.previewPreset ?? 'TONE3000 Play';
    body = (
      <span>
        {idle} PiPedal switches to its{' '}
        <strong>{previewPreset}</strong> preset (the rig on the Play tab) and returns to{' '}
        <strong>{status.preset}</strong> when you stop.
        {status.presetChanged && status.preset !== previewPreset && (
          <> Save the changes to <strong>{status.preset}</strong> in PiPedal first; switching presets would lose them.</>
        )}
      </span>
    );
  }

  return (
    <div className={`pipedal-bar ${active ? 'active' : ''}`}>
      <span className={`dot ${active ? 'on' : ''}`} />
      <div className="pipedal-bar-body">{body}</div>
      {active && <CabNote gear={active.gear} cab={status?.cab} />}
      {active && <NamControls preview={preview} />}
      {status?.reachable && sourcePicker && <SourcePicker preview={preview} />}
      {error && <div className="alert small">{error}</div>}
    </div>
  );
}
