import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CAB_IRS,
  DEFAULT_INPUTS,
  DEFAULT_MODELS,
  NO_IR,
  T3kPlayer,
  type IR,
  type NonEmptyArray,
  type PlayerAssets,
  type PlayerEvent,
} from 'neural-amp-modeler-wasm';
import { api, installedIrUrl, modelFileUrl } from '../api.ts';
import { toneFormat, type Model, type Tone } from '../types.ts';
import { useLiveRigStatus } from './LiveRig.tsx';

interface Props {
  tone: Tone;
  models: Model[];
  onOpenRig: () => void;
}

let installedIrsPromise: Promise<IR[]> | null = null;

/** IRs installed on PiPedal (factory IRs and downloads), loaded once per page. */
function loadInstalledIrs(): Promise<IR[]> {
  installedIrsPromise ??= api
    .installedIrs()
    .then((irs) => irs.map((ir) => ({ name: `PiPedal: ${ir.name}`, url: installedIrUrl(ir.path), mix: 1 })))
    .catch(() => []);
  return installedIrsPromise;
}

/**
 * Cab choices for a NAM capture. An amp head needs a cab to sound right through speakers or
 * headphones, so a cab is selected by default; "None" stays available for playing into a real cab.
 * Captures that already include a cab (amp + cab, pedals into a rig, ...) default to no IR.
 */
function cabIrs(gear: string, installed: IR[]): NonEmptyArray<IR> {
  const cabs = DEFAULT_CAB_IRS.filter((ir) => ir.url !== null).map((ir) => ({ ...ir, default: false }));
  const all = [...cabs, ...installed];
  if (gear === 'amp' && all.length > 0) {
    all[0] = { ...all[0], default: true };
    return [{ ...NO_IR, name: 'None (real cab)' }, ...all];
  }
  return [{ ...NO_IR, default: true }, ...all];
}

export function Audition({ tone, models, onOpenRig }: Props) {
  const rig = useLiveRigStatus();
  const [installedIrs, setInstalledIrs] = useState<IR[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const format = toneFormat(tone);

  useEffect(() => {
    let cancelled = false;
    void loadInstalledIrs().then((irs) => !cancelled && setInstalledIrs(irs));
    return () => {
      cancelled = true;
    };
  }, []);

  const assets = useMemo<PlayerAssets | null>(() => {
    if (installedIrs === null || models.length === 0) return null;
    const files = models.map((m) => ({ name: m.name, url: modelFileUrl(m.id) }));
    if (format === 'ir') {
      return {
        previewMode: 'ir',
        irs: files.map((f, i) => ({ ...f, default: i === 0 })) as NonEmptyArray<IR>,
        models: DEFAULT_MODELS,
        inputs: DEFAULT_INPUTS,
        labels: { model: 'Amp' },
      };
    }
    return {
      models: files.map((f, i) => ({ ...f, default: i === 0 })) as PlayerAssets['models'],
      irs: cabIrs(tone.gear, installedIrs),
      inputs: DEFAULT_INPUTS,
      labels: { ir: 'Cab IR' },
    };
  }, [installedIrs, models, format, tone.gear]);

  if (!assets) return null;

  const onEvent = (event: PlayerEvent) => {
    if (event.type === 'error') setError(event.message);
    if (event.type === 'play' || event.type === 'selection_change') setError(null);
  };

  return (
    <div className="audition">
      <div className="rig-status">
        <span className={`dot ${rig.live ? 'on' : ''}`} />
        {rig.live ? (
          <span>
            Live input: <strong>{rig.deviceLabel}</strong>, input {rig.channel + 1}. Press play to hear your guitar
            through this capture.
          </span>
        ) : (
          <span className="muted">Playing sample tracks. Connect your guitar rig to test-play live.</span>
        )}
        <button className="link" onClick={onOpenRig}>
          Live rig settings
        </button>
      </div>
      <T3kPlayer
        key={`${tone.id}:${models.map((m) => m.id).join(',')}`}
        layout="compact"
        docked
        defaultExpanded
        tones={[{ id: String(tone.id), assets }]}
        attribution={{ href: tone.url }}
        onEvent={onEvent}
      />
      {error && <div className="alert small">{error}</div>}
      {!window.isSecureContext && (
        <div className="alert small">
          The browser blocks audio processing and guitar input on plain HTTP. Open this page on{' '}
          <code>localhost</code> or enable HTTPS on the server (see README) to test-play.
        </div>
      )}
    </div>
  );
}
