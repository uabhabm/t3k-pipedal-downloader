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
  const files = useMemo(() => models.map((m) => ({ name: m.name, url: modelFileUrl(m.id) })), [models]);
  return (
    <AuditionPlayer
      id={`${tone.id}:${models.map((m) => m.id).join(',')}`}
      files={files}
      gear={tone.gear}
      ir={toneFormat(tone) === 'ir'}
      href={tone.url}
      onOpenRig={onOpenRig}
    />
  );
}

interface PlayerProps {
  /** Changes when the files change, so the player starts over. */
  id: string;
  files: { name: string; url: string }[];
  /** TONE3000 gear type; an amp head gets a cab IR by default. */
  gear: string;
  /** The files are IRs, played after the stock amp models. */
  ir?: boolean;
  /** Where the TONE3000 logo links to. */
  href?: string;
  onOpenRig: () => void;
}

/** The in-browser NAM player for any capture files, with sample tracks or live guitar input. */
export function AuditionPlayer({ id, files, gear, ir = false, href, onOpenRig }: PlayerProps) {
  const rig = useLiveRigStatus();
  const [installedIrs, setInstalledIrs] = useState<IR[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadInstalledIrs().then((irs) => !cancelled && setInstalledIrs(irs));
    return () => {
      cancelled = true;
    };
  }, []);

  const assets = useMemo<PlayerAssets | null>(() => {
    if (installedIrs === null || files.length === 0) return null;
    if (ir) {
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
      irs: cabIrs(gear, installedIrs),
      inputs: DEFAULT_INPUTS,
      labels: { ir: 'Cab IR' },
    };
  }, [installedIrs, files, ir, gear]);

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
        key={id}
        layout="compact"
        docked
        defaultExpanded
        tones={[{ id, assets }]}
        attribution={href ? { href } : true}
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
