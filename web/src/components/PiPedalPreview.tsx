import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_INPUTS } from 'neural-amp-modeler-wasm';
import { api } from '../api.ts';
import type { Model, PiPedalStatus, Tone } from '../types.ts';
import { Knob } from './Knob.tsx';

const POLL_MS = 10_000;
const SAMPLE_POLL_MS = 2_000;
const SOURCE_KEY = 't3k.rigSource';

/** TONE3000's DI clips; the server fetches the same files for PiPedal's TooB File Player. */
export const SAMPLE_NAMES = DEFAULT_INPUTS.map((input) => input.name);
const DEFAULT_SAMPLE = DEFAULT_INPUTS.find((input) => input.default)?.name ?? SAMPLE_NAMES[0];

export interface PiPedalPreviewState {
  status: PiPedalStatus | null;
  /** True when PiPedal answers, so ▶ Rig can switch it to the preview preset. */
  ready: boolean;
  busyModelId: number | null;
  error: string | null;
  /** What plays through the capture: '' for the guitar, otherwise a sample track name. */
  source: string;
  setSource: (source: string) => void;
  /** True while a capture plays in the preview preset, whose TooB File Player plays the sample tracks. */
  sampleReady: boolean;
  sampleBusy: boolean;
  /** Plays a model of the hook's tone, or of forTone. */
  play: (model: Model, forTone?: Tone) => void;
  stop: () => void;
  playSample: () => void;
  stopSample: () => void;
  /** Sets a Neural Amp Modeler control in the preview preset; only a commit is saved. */
  setControl: (symbol: string, value: number, commit: boolean) => void;
}

interface ControlChange {
  symbol: string;
  value: number;
  commit: boolean;
}

function storedSource(): string {
  const value = localStorage.getItem(SOURCE_KEY);
  return value === null ? DEFAULT_SAMPLE : value === '' || SAMPLE_NAMES.includes(value) ? value : DEFAULT_SAMPLE;
}

export function usePiPedalPreview(tone: Tone | null, enabled: boolean): PiPedalPreviewState {
  const [status, setStatus] = useState<PiPedalStatus | null>(null);
  const [busyModelId, setBusyModelId] = useState<number | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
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
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), samplePlaying ? SAMPLE_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, refresh, samplePlaying]);

  const run = async (action: () => Promise<PiPedalStatus>, setBusy: (busy: boolean) => void) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await action());
    } catch (e) {
      setError((e as Error).message);
      void refresh();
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
      const result = await api.setPiPedalControl(change.symbol, change.value, change.commit);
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

  return {
    status,
    ready: Boolean(status?.reachable),
    busyModelId,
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
        () => api.playOnPiPedal(model.id, target.id, target.title, target.gear, sample),
        (busy) => setBusyModelId(busy ? model.id : null),
      );
    },
    stop: () => void run(() => api.stopPiPedalPreview(), (busy) => setBusyModelId(busy ? (status?.preview?.modelId ?? -1) : null)),
    playSample: () => sample && sampleReady && void run(() => api.playPiPedalSample(sample), setSampleBusy),
    stopSample: () => void run(() => api.stopPiPedalSample(), setSampleBusy),
    setControl: (symbol, value, commit) => {
      const queue = controls.current.queue;
      const last = queue.at(-1);
      if (last && last.symbol === symbol && !last.commit) queue[queue.length - 1] = { symbol, value, commit };
      else queue.push({ symbol, value, commit });
      void sendControls();
    },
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

function SourcePicker({ preview }: { preview: PiPedalPreviewState }) {
  const { status, source, sampleReady, sampleBusy } = preview;
  const playing = status?.sample?.playing ? status.sample.name : null;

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
            {SAMPLE_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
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
      disabled={preview.busyModelId !== null}
      onClick={() => (playing ? preview.stop() : preview.play(model, tone))}
      title={playing ? 'Stop and restore the preset' : 'Play this capture through PiPedal and your rig'}
    >
      {preview.busyModelId === model.id ? 'Loading…' : playing ? '■ Stop' : '▶ Rig'}
    </button>
  );
}

/** Status of playing captures through PiPedal's Neural Amp Modeler and the audio interface on the Pi. */
export function PiPedalBar({ preview, tone }: { preview: PiPedalPreviewState; tone?: Tone }) {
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
          {active.toneId !== tone?.id && <> from {active.toneTitle}</>}, in preset <strong>{active.preset}</strong>.
        </span>
        <button className="btn small" disabled={preview.busyModelId !== null} onClick={preview.stop}>
          {active.returnPreset ? `Stop and return to ${active.returnPreset}` : 'Stop'}
        </button>
      </>
    );
  } else {
    const previewPreset = status.previewPreset ?? 'TONE3000 Preview';
    body = (
      <span>
        Use <strong>▶ Rig</strong> next to a model to hear it through your amp. PiPedal switches to its{' '}
        <strong>{previewPreset}</strong> preset (File Player → Neural Amp Modeler) and returns to{' '}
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
      {status?.reachable && <SourcePicker preview={preview} />}
      {error && <div className="alert small">{error}</div>}
    </div>
  );
}
