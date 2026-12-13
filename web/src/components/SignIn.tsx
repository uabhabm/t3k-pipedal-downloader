import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { DeviceState } from '../types.ts';
import { openTone3000Popup } from '../popup.ts';

interface Props {
  configured: boolean;
  onSignedIn: (toneId?: number) => void;
}

export function SignIn({ configured, onSignedIn }: Props) {
  const [device, setDevice] = useState<DeviceState>({ status: 'idle' });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (device.status !== 'pending') return;
    const timer = setInterval(async () => {
      try {
        const state = await api.deviceSignInState();
        setDevice(state);
        if (state.status === 'approved') onSignedIn();
      } catch (e) {
        setError((e as Error).message);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [device.status, onSignedIn]);

  const startDevice = async () => {
    setError(null);
    try {
      setDevice(await api.startDeviceSignIn());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const startPopup = async () => {
    setError(null);
    try {
      const result = await openTone3000Popup({ selectTone: false });
      if (result.ok) onSignedIn(result.toneId);
      else if (result.error) setError(result.error);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="splash">
      <div className="splash-card">
        <div className="brand-lockup">
          <span className="wordmark">TONE3000</span>
          <span className="brand-x">×</span>
          <span className="pipedal-mark">PiPedal</span>
        </div>
        <p className="splash-copy">
          This PiPedal downloader has partnered with TONE3000 to give you access to a massive library of Neural Amp
          Modeler (NAM) captures and IRs of real analog gear, created by a global community of musicians.
        </p>

        {!configured && (
          <div className="alert">
            No TONE3000 publishable key is configured on the server. Generate one in your{' '}
            <a href="https://www.tone3000.com/settings" target="_blank" rel="noreferrer">
              TONE3000 settings
            </a>{' '}
            and set <code>T3K_PUBLISHABLE_KEY</code> (or <code>publishableKey</code> in <code>config.json</code>).
          </div>
        )}

        {device.status === 'pending' ? (
          <div className="device-code">
            <p>
              On your phone or computer, open{' '}
              <a href={device.verificationUriComplete} target="_blank" rel="noreferrer">
                {device.verificationUri.replace(/^https?:\/\//, '')}
              </a>{' '}
              and enter:
            </p>
            <div className="user-code">{device.userCode}</div>
            <p className="muted">Waiting for approval…</p>
            <button
              className="btn"
              onClick={() => {
                void api.cancelDeviceSignIn();
                setDevice({ status: 'idle' });
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="splash-actions">
            <button className="btn primary" disabled={!configured} onClick={startDevice}>
              Continue with a sign-in code
            </button>
            <button className="btn" disabled={!configured} onClick={startPopup}>
              Sign in with a TONE3000 popup
            </button>
            <p className="muted small">
              The sign-in code works from any device, so it suits a headless PiPedal box. The popup needs this
              server's <code>/callback</code> URL registered as a redirect URI in your TONE3000 settings.
            </p>
          </div>
        )}
        {device.status === 'error' && <div className="alert">{device.error}</div>}
        {error && <div className="alert">{error}</div>}
      </div>
    </div>
  );
}
