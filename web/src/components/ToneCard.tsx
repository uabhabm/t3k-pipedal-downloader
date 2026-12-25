import type { ReactNode } from 'react';
import { FORMAT_LABELS, GEAR_LABELS, displayName, toneFormat, type Tone } from '../types.ts';

interface Props {
  tone: Tone;
  installed: boolean;
  onOpen: (tone: Tone) => void;
  /** Actions under the card, such as Downloaded's Select. */
  footer?: ReactNode;
}

export function ToneCard({ tone, installed, onOpen, footer }: Props) {
  const image = tone.images?.[0];
  const format = toneFormat(tone);
  const content = (
    <>
      <div className="tone-image">
        {image ? <img src={image} alt="" loading="lazy" /> : <div className="tone-image-placeholder">T3K</div>}
        {installed && <span className="badge installed">Installed</span>}
      </div>
      <div className="tone-body">
        <div className="tone-title">{tone.title}</div>
        <div className="tone-meta">
          <span className="chip">{GEAR_LABELS[tone.gear] ?? tone.gear}</span>
          <span className="chip format">{FORMAT_LABELS[format] ?? format}</span>
          <span className="muted small">{tone.models_count} models</span>
        </div>
        <div className="creator">
          {tone.user?.avatar_url ? (
            <img className="avatar" src={tone.user.avatar_url} alt="" />
          ) : (
            <span className="avatar placeholder" />
          )}
          <span>@{displayName(tone.user)}</span>
          {tone.user?.is_verified && <span className="verified" title="Verified creator">✔</span>}
        </div>
      </div>
    </>
  );
  if (!footer) {
    return (
      <button className="tone-card" onClick={() => onOpen(tone)} title={tone.title}>
        {content}
      </button>
    );
  }
  return (
    <div className="tone-card with-footer">
      <button className="tone-card-open" onClick={() => onOpen(tone)} title={tone.title}>
        {content}
      </button>
      {footer}
    </div>
  );
}
