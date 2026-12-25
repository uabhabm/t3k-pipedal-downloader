import { useEffect, useState } from 'react';
import { api, curatedThumbnailUrl } from '../api.ts';
import { GEAR_LABELS, type Architecture, type Tone, type ToneBankGearItem } from '../types.ts';

interface Props {
  gear: ToneBankGearItem[];
  onOpenTone: (toneId: number) => void;
}

/** Expandable gear rows with TONE3000 titles, type chips, and thumbnails when available. */
export function ToneBankGearList({ gear, onOpenTone }: Props) {
  const [tones, setTones] = useState<Map<number, Tone>>(new Map());
  const [loading, setLoading] = useState(false);

  const toneIds = [...new Set(gear.map((g) => g.toneId).filter((id): id is number => id !== null))];

  useEffect(() => {
    if (toneIds.length === 0) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const architecture: Architecture = '1';
      const next = new Map<number, Tone>();
      await Promise.all(
        toneIds.map(async (id) => {
          try {
            next.set(id, await api.tone(id, architecture));
          } catch {
            /* signed out or rate limit — slug title still shown */
          }
        }),
      );
      if (!cancelled) {
        setTones(next);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toneIds.join(',')]);

  return (
    <ul className="tonebank-gear">
      {gear.map((item, index) => {
        const tone = item.toneId !== null ? tones.get(item.toneId) : undefined;
        const title = tone?.title ?? item.title;
        const kindLabel = tone?.gear ? (GEAR_LABELS[tone.gear] ?? tone.gear) : item.kindLabel;
        const thumb =
          tone?.images?.[0] ?? (item.curatedAmpId ? curatedThumbnailUrl(item.curatedAmpId) : null);
        return (
          <li key={`${item.kind}-${item.title}-${index}`}>
            <div className="tonebank-gear-thumb" aria-hidden>
              {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="t3k-mark">{kindLabel.charAt(0)}</span>}
            </div>
            <div className="tonebank-gear-text">
              <div className="tonebank-gear-title">
                <span className="chip small">{kindLabel}</span>
                <strong>{title}</strong>
              </div>
              {item.subtitle && <div className="muted small">{item.subtitle}</div>}
              {item.toneId !== null && (
                <button type="button" className="link small" onClick={() => onOpenTone(item.toneId!)}>
                  Open on TONE3000
                </button>
              )}
            </div>
          </li>
        );
      })}
      {loading && toneIds.length > 0 && <li className="muted small tonebank-gear-loading">Loading gear photos…</li>}
    </ul>
  );
}