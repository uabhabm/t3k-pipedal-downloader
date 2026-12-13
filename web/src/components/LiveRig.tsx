import { useCallback, useEffect, useRef, useState } from 'react';
import { useT3kPlayerContext } from 'neural-amp-modeler-wasm';

/** Owner id for the page-wide source switch; players pick up the shared live input. */
const RIG_ID = 'live-rig';
const STORAGE_KEY = 't3k.liveRig';

interface SavedRig {
  inputDeviceId?: string;
  channel?: number;
  gainDb?: number;
  outputDeviceId?: string | null;
}

function loadSaved(): SavedRig {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as SavedRig;
  } catch {
    return {};
  }
}

function save(patch: SavedRig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadSaved(), ...patch }));
}

export function useLiveRigStatus() {
  const ctx = useT3kPlayerContext();
  const config = ctx.audioState.liveInputConfig;
  const live = ctx.source.mode === 'live' && config !== null;
  const device = config ? ctx.audioInputDevices.devices.find((d) => d.deviceId === config.deviceId) : undefined;
  return { live, deviceLabel: device?.label ?? (config ? 'Audio interface' : null), channel: config?.channel ?? 0 };
}

export function LiveRigButton({ onClick }: { onClick: () => void }) {
  const status = useLiveRigStatus();
  return (
    <button className={`btn rig-button ${status.live ? 'on' : ''}`} onClick={onClick} title="Live guitar input and output routing">
      <span className={`dot ${status.live ? 'on' : ''}`} />
      {status.live ? `Live: ${status.deviceLabel} · In ${status.channel + 1}` : 'Live rig'}
    </button>
  );
}

function useInputLevel(active: boolean): number {
  const ctx = useT3kPlayerContext();
  const [peakDb, setPeakDb] = useState(-Infinity);
  const getGraph = ctx.getGraph;

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let buffer: Float32Array<ArrayBuffer> | null = null;
    let held = -Infinity;
    const tick = () => {
      const meter = getGraph()?.inputMeter;
      if (meter) {
        if (!buffer || buffer.length !== meter.fftSize) buffer = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(buffer);
        let peak = 0;
        for (const v of buffer) peak = Math.max(peak, Math.abs(v));
        const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
        held = db > held ? db : held - 0.6;
        setPeakDb(held);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, getGraph]);

  return peakDb;
}

interface PanelProps {
  open: boolean;
  onClose: () => void;
}

export function LiveRigPanel({ open, onClose }: PanelProps) {
  const ctx = useT3kPlayerContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const config = ctx.audioState.liveInputConfig;
  const live = ctx.source.mode === 'live' && config !== null;
  const inputs = ctx.audioInputDevices.devices;
  const outputs = ctx.audioOutputDevices.devices;
  const permission = ctx.microphonePermission.status;
  const peakDb = useInputLevel(open && config !== null);
  const restoredRef = useRef(false);

  const applySaved = useCallback(async () => {
    const saved = loadSaved();
    const graphLive = ctx.getGraph()?.live;
    if (graphLive && saved.channel !== undefined && saved.channel < graphLive.channelCount) {
      ctx.selectLiveInputChannel(saved.channel);
    }
    if (saved.gainDb !== undefined) ctx.setLiveInputGain(saved.gainDb);
    if (saved.outputDeviceId !== undefined) await ctx.setOutputDevice(saved.outputDeviceId).catch(() => undefined);
  }, [ctx]);

  const connect = async (deviceId?: string) => {
    setBusy(true);
    setError(null);
    try {
      if (!window.isSecureContext) {
        throw new Error('Live input needs HTTPS or localhost. See the README for enabling HTTPS on the server.');
      }
      await ctx.init();
      let preferred: string | null = null;
      if (ctx.microphonePermission.status !== 'granted') {
        try {
          preferred = await ctx.requestMicrophonePermission();
        } catch {
          throw new Error(
            ctx.microphonePermission.error ??
              'Audio input access was blocked. Allow microphone access for this site in the browser settings.',
          );
        }
      }
      const [{ inputDevices }] = await Promise.all([ctx.refreshAudioInputDevices(), ctx.refreshAudioOutputDevices()]);
      if (inputDevices.length === 0) {
        throw new Error('No audio input found. Plug in your USB audio interface and press Refresh.');
      }
      const saved = loadSaved();
      const known = (id: string | null | undefined) => (id && inputDevices.some((d) => d.deviceId === id) ? id : null);
      const id = known(deviceId) ?? known(saved.inputDeviceId) ?? known(preferred) ?? inputDevices[0].deviceId;
      await ctx.startLiveInput(id);
      if (id === saved.inputDeviceId || deviceId === undefined) await applySaved();
      ctx.setSourceMode('live', RIG_ID);
      save({ inputDeviceId: id });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () => {
    ctx.stopLiveInput();
    ctx.setSourceMode('demo', RIG_ID);
  };

  const selectOutput = async (deviceId: string | null) => {
    setError(null);
    try {
      await ctx.init();
      await ctx.setOutputDevice(deviceId);
      save({ outputDeviceId: deviceId });
    } catch (e) {
      setError(`Could not switch output: ${(e as Error).message}`);
    }
  };

  // Device labels are only visible once permission is granted; refresh them when the panel opens.
  useEffect(() => {
    if (!open || permission !== 'granted' || restoredRef.current) return;
    restoredRef.current = true;
    void Promise.all([ctx.refreshAudioInputDevices(), ctx.refreshAudioOutputDevices()]).catch(() => undefined);
  }, [open, permission, ctx]);

  if (!open) return null;

  const gainDb = config ? (config.gainsDb[config.channel] ?? 0) : (loadSaved().gainDb ?? 0);
  const meterPercent = Number.isFinite(peakDb) ? Math.max(0, Math.min(100, ((peakDb + 60) / 60) * 100)) : 0;
  const clipping = peakDb > -0.5;

  return (
    <div className="rig-backdrop" onClick={onClose}>
      <aside className="rig-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Live rig">
        <div className="rig-header">
          <h3>Live rig</h3>
          <button className="modal-close static" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <p className="muted small">
          Route your guitar from the audio interface through any capture before you download it, and send the result
          to your speakers or to the interface output that feeds your amp rig.
        </p>

        <section>
          <h4>Input</h4>
          {config ? (
            <>
              <label className="field">
                <span>Interface</span>
                <select value={config.deviceId} disabled={busy} onChange={(e) => void connect(e.target.value)}>
                  {inputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || 'Audio input'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Input channel</span>
                <select
                  value={config.channel}
                  onChange={(e) => {
                    const channel = Number(e.target.value);
                    ctx.selectLiveInputChannel(channel);
                    save({ channel });
                  }}
                >
                  {Array.from({ length: config.channelCount }, (_, i) => (
                    <option key={i} value={i}>
                      Input {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Input gain {gainDb > 0 ? '+' : ''}{gainDb.toFixed(1)} dB</span>
                <input
                  type="range"
                  min={-24}
                  max={24}
                  step={0.5}
                  value={gainDb}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    ctx.setLiveInputGain(value);
                    save({ gainDb: value });
                  }}
                />
              </label>
              <div className="meter" title="Input level">
                <div className={`meter-fill ${clipping ? 'clip' : ''}`} style={{ width: `${meterPercent}%` }} />
              </div>
              <div className="muted tiny">
                {Number.isFinite(peakDb) ? `${peakDb.toFixed(1)} dBFS` : 'No signal'}
                {clipping && ' · clipping, lower the gain'}
              </div>
            </>
          ) : (
            <div className="muted small">
              {permission === 'denied' || permission === 'blocked'
                ? 'Audio input is blocked for this site. Allow microphone access in the browser settings, then connect.'
                : 'Not connected. The browser asks for microphone permission; choose your USB interface.'}
            </div>
          )}
        </section>

        <section>
          <h4>Output</h4>
          <label className="field">
            <span>Play through</span>
            <select
              value={ctx.audioOutputDevices.selectedDeviceId ?? ''}
              onChange={(e) => void selectOutput(e.target.value || null)}
            >
              <option value="">System default (speakers)</option>
              {outputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Audio output'}
                </option>
              ))}
            </select>
          </label>
          {outputs.length === 0 && (
            <div className="muted tiny">Output devices are listed after you connect an input (browser permission).</div>
          )}
        </section>

        {error && <div className="alert small">{error}</div>}

        <div className="rig-actions">
          {live ? (
            <button className="btn" onClick={disconnect}>
              Turn live input off
            </button>
          ) : (
            <button className="btn primary" disabled={busy} onClick={() => void connect()}>
              {busy ? 'Connecting…' : config ? 'Use live input' : 'Connect audio interface'}
            </button>
          )}
          <button
            className="btn"
            disabled={busy}
            onClick={() => void Promise.all([ctx.refreshAudioInputDevices(), ctx.refreshAudioOutputDevices()])}
          >
            Refresh devices
          </button>
        </div>

        <p className="muted tiny">
          {live
            ? 'Live input is on. Open any NAM tone and press play in Test play to hear your guitar through it. The player stays silent until you press play, and its "Tone on" switch bypasses the capture.'
            : 'With live input off, Test play uses the sample guitar tracks.'}{' '}
          Use headphones or turn speakers down when the input is a microphone, to avoid feedback.
        </p>
      </aside>
    </div>
  );
}
