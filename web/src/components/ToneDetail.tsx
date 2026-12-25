import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { Audition } from './Audition.tsx';
import { PiPedalBar, RigPlayButton, usePiPedalPreview } from './PiPedalPreview.tsx';
import { playActionFor } from './PlaySelect.tsx';
import {
  FORMAT_LABELS,
  GEAR_LABELS,
  displayName,
  toneFormat,
  type Architecture,
  type LibraryEntry,
  type Model,
  type Tone,
} from '../types.ts';

interface Props {
  toneId: number;
  architecture: Architecture;
  installed: LibraryEntry | undefined;
  onClose: () => void;
  onQueued: () => void;
  onOpenRig: () => void;
  onShowCreator: (username: string) => void;
  onOpenPlay: () => void;
}

const SIZE_LABELS: Record<string, string> = {
  standard: 'Standard',
  lite: 'Lite',
  feather: 'Feather',
  nano: 'Nano',
  custom: 'Custom',
};

export function ToneDetail({
  toneId,
  architecture: defaultArchitecture,
  installed,
  onClose,
  onQueued,
  onOpenRig,
  onShowCreator,
  onOpenPlay,
}: Props) {
  const [playBusy, setPlayBusy] = useState<number | null>(null);
  const [playNotice, setPlayNotice] = useState<string | null>(null);
  const [architecture, setArchitecture] = useState<Architecture>(defaultArchitecture);
  const [tone, setTone] = useState<Tone | null>(null);
  const [models, setModels] = useState<Model[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const format = tone ? toneFormat(tone) : '';
  const isNam = format === 'nam';
  const rigPreview = usePiPedalPreview(tone, isNam);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setModels(null);
    (async () => {
      try {
        const t = await api.tone(toneId, architecture);
        if (cancelled) return;
        setTone(t);
        const list = await api.models(toneId, toneFormat(t) === 'nam' ? architecture : undefined);
        if (cancelled) return;
        setModels(list);
        setSelected(new Set(list.map((m) => m.id)));
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toneId, architecture]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.rig-panel') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const installedIds = useMemo(() => new Set(installed?.files.map((f) => f.modelId) ?? []), [installed]);
  const supported = format === 'nam' || format === 'ir';

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const install = async () => {
    if (!tone || !models) return;
    setBusy(true);
    setError(null);
    try {
      const all = selected.size === models.length;
      await api.download(tone.id, all ? undefined : [...selected], architecture);
      onQueued();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleFavorite = async () => {
    if (!tone) return;
    const next = !tone.is_favorite;
    try {
      await api.setFavorite(tone.id, next);
      setTone({ ...tone, is_favorite: next, favorites_count: tone.favorites_count + (next ? 1 : -1) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const playAction = playActionFor(format, tone?.gear);

  const useInPlay = async (m: Model) => {
    if (!tone) return;
    setPlayBusy(m.id);
    setPlayNotice(null);
    setError(null);
    try {
      await api.useInPlay(m.id, tone.id, tone.title, tone.gear);
      setPlayNotice(`${m.name} ${playAction.done}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPlayBusy(null);
    }
  };

  const description = tone?.description ?? '';
  const longDescription = description.length > 400;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {!tone && !error && <div className="loading">Loading…</div>}
        {tone && (
          <>
            <div className="detail-header">
              {tone.images?.[0] ? (
                <img className="detail-image" src={tone.images[0]} alt="" />
              ) : (
                <div className="detail-image tone-image-placeholder">T3K</div>
              )}
              <div className="detail-info">
                <h2>{tone.title}</h2>
                <div className="tone-meta">
                  <span className="chip">{GEAR_LABELS[tone.gear] ?? tone.gear}</span>
                  <span className="chip format">{FORMAT_LABELS[format] ?? format}</span>
                  {tone.license && <span className="chip">{tone.license.toUpperCase()}</span>}
                </div>
                <a className="creator" href={tone.user?.url} target="_blank" rel="noreferrer">
                  {tone.user?.avatar_url ? (
                    <img className="avatar" src={tone.user.avatar_url} alt="" />
                  ) : (
                    <span className="avatar placeholder" />
                  )}
                  <span>@{displayName(tone.user)}</span>
                </a>
                {tone.user?.username && (
                  <button className="link small more-from" onClick={() => onShowCreator(tone.user.username)}>
                    More from this creator
                  </button>
                )}
                <div className="muted small">
                  {tone.downloads_count} downloads · {tone.favorites_count} favorites
                </div>
                <div className="detail-actions">
                  <button className={`btn ${tone.is_favorite ? 'active' : ''}`} onClick={toggleFavorite}>
                    {tone.is_favorite ? '★ Favorited' : '☆ Favorite'}
                  </button>
                  <a className="btn" href={tone.url} target="_blank" rel="noreferrer">
                    Open on TONE3000
                  </a>
                </div>
              </div>
            </div>

            {supported && models && models.length > 0 && (
              <>
                <h4>Test play</h4>
                {isNam && <PiPedalBar preview={rigPreview} tone={tone} />}
                {isNam && architecture !== '2' ? (
                  <div className="muted small">
                    The browser player runs NAM A2 models. Switch to A2 to test-play in the browser; ▶ Rig plays A1 models
                    on PiPedal.
                  </div>
                ) : (
                  <Audition tone={tone} models={models} onOpenRig={onOpenRig} />
                )}
              </>
            )}

            {description && (
              <div className="description">
                <h4>Description</h4>
                <p className={expanded || !longDescription ? '' : 'clamped'}>{description}</p>
                {longDescription && (
                  <button className="link" onClick={() => setExpanded(!expanded)}>
                    {expanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </div>
            )}

            {installed && (
              <div className="info" title={installed.folder}>
                Installed on PiPedal in{' '}
                <code>
                  {installed.folder.split(/[\\/]/).slice(-2, -1)[0]} / {installed.title}
                </code>{' '}
                ({installed.files.length} files{installed.architecture ? `, A${installed.architecture}` : ''}). Installing
                again overwrites those files.
              </div>
            )}

            {!supported && (
              <div className="alert">PiPedal uses NAM models and IRs. This tone's format ({format}) isn't supported.</div>
            )}

            {supported && (
              <div className="models">
                <div className="models-header">
                  <h4>Models {models ? `(${models.length})` : ''}</h4>
                  {isNam && (
                    <div className="segmented small">
                      {(['2', '1'] as Architecture[]).map((a) => (
                        <button key={a} className={architecture === a ? 'active' : ''} onClick={() => setArchitecture(a)}>
                          A{a}
                          {a === '2' ? ` (${tone.a2_models_count ?? '?'})` : ` (${tone.a1_models_count ?? '?'})`}
                        </button>
                      ))}
                    </div>
                  )}
                  {models && models.length > 0 && (
                    <button
                      className="link"
                      onClick={() =>
                        setSelected(selected.size === models.length ? new Set() : new Set(models.map((m) => m.id)))
                      }
                    >
                      {selected.size === models.length ? 'Select none' : 'Select all'}
                    </button>
                  )}
                </div>
                {playNotice && (
                  <div className="info small lib-notice">
                    <span>{playNotice}</span>
                    <button className="link small" onClick={onOpenPlay}>
                      Open Play
                    </button>
                  </div>
                )}
                {!models && !error && <div className="loading">Loading models…</div>}
                {models && models.length === 0 && (
                  <div className="muted">
                    No {isNam ? `A${architecture} ` : ''}models available{isNam ? '. Try the other architecture.' : '.'}
                  </div>
                )}
                {models && models.length > 0 && (
                  <ul className="model-list">
                    {models.map((m) => (
                      <li key={m.id}>
                        <label>
                          <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} />
                          <span className="model-name">{m.name}</span>
                          {m.size && <span className="chip tiny">{SIZE_LABELS[m.size] ?? m.size}</span>}
                          {installedIds.has(m.id) && <span className="chip tiny installed">installed</span>}
                        </label>
                        {isNam && rigPreview.ready && (
                          <RigPlayButton preview={rigPreview} model={m} />
                        )}
                        <button
                          className="btn small"
                          disabled={playBusy !== null}
                          title={playAction.title}
                          onClick={() => void useInPlay(m)}
                        >
                          {playBusy === m.id ? '…' : playAction.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
        {error && <div className="alert">{error}</div>}
        {tone && supported && (
          <div className="modal-footer">
            <span className="muted small">
              Installs to PiPedal's {isNam ? 'NeuralAmpModels' : 'CabIR'} folder
              {isNam ? ` as NAM A${architecture}` : ''}.
            </span>
            <button className="btn primary" disabled={busy || !models || selected.size === 0} onClick={install}>
              Install {selected.size} {selected.size === 1 ? 'model' : 'models'} to PiPedal
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
