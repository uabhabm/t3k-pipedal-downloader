import { useState } from 'react';
import { api } from '../api.ts';
import { toneFormat, type Architecture, type Model, type Tone } from '../types.ts';

/** Like the Library: an IR replaces the Play cabinet's, a pedal goes first in the chain, anything else replaces the amp. */
export function playActionFor(format: string, gear: string | undefined) {
  return format === 'ir'
    ? { label: '→ Play cab', title: "Load this IR into the Play rig's cabinet", done: 'is now the Play cabinet' }
    : gear === 'pedal'
      ? { label: '+ Play pedal', title: 'Add this capture first in the Play pedalboard', done: 'was added first in the Play pedalboard' }
      : { label: '→ Play amp', title: "Replace the Play rig's amp with this capture", done: 'is now the Play amp' };
}

/** A tone card's Select: puts one of the tone's models into the Play rig, asking which when it has several. */
export function PlaySelect({ tone, architecture }: { tone: Tone; architecture: Architecture }) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | 'list' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const format = toneFormat(tone);
  if (format !== 'nam' && format !== 'ir') return null;
  const action = playActionFor(format, tone.gear);

  const apply = async (model: Model) => {
    setBusy(model.id);
    setError(null);
    try {
      await api.useInPlay(model.id, tone.id, tone.title, tone.gear);
      setNotice(`${model.name} ${action.done}.`);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const select = async () => {
    setNotice(null);
    setError(null);
    let list = models;
    if (!list) {
      setBusy('list');
      try {
        list = format === 'nam' ? await api.models(tone.id, architecture) : await api.models(tone.id, undefined);
        // Older tones have no A2 models; any version then.
        if (list.length === 0 && format === 'nam') list = await api.models(tone.id, undefined);
        setModels(list);
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setBusy(null);
      }
    }
    if (list.length === 0) setError('This tone has no models.');
    else if (list.length === 1) await apply(list[0]);
    else setOpen((o) => !o);
  };

  return (
    <div className="tone-select">
      <div className="tone-select-row">
        <button className="btn small primary" disabled={busy !== null} onClick={() => void select()} title={action.title} aria-expanded={open}>
          {busy !== null ? '…' : 'Select'}
        </button>
        <span className="muted small">{action.label}</span>
      </div>
      {open && models && (
        <ul className="tone-select-models" aria-label="Models">
          {models.map((m) => (
            <li key={m.id}>
              <button className="link small" disabled={busy !== null} onClick={() => void apply(m)} title={action.title}>
                {busy === m.id ? '…' : m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <span className="small ok-text">{notice}</span>}
      {error && <span className="small error-text">{error}</span>}
    </div>
  );
}
