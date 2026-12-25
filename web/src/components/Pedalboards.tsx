import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { MyTone, PlayRole, ToneBlock } from '../types.ts';

/** Picking a pedalboard for a recording's guitar instead of loading it into Play. */
export interface BoardPick {
  label: string;
  currentId: string;
  pick: (id: string) => Promise<void>;
}

interface Props {
  visible: boolean;
  onOpenPlay: () => void;
  pickFor?: BoardPick;
  onReturn?: () => void;
}

const PLAY_BOARD_ID = 'play';

const ROLE_LABELS: Record<PlayRole, string> = { pre: 'Pedal', amp: 'Amp', post: 'Effect', cab: 'Cabinet' };

function matches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  return !q || texts.some((t) => t?.toLowerCase().includes(q));
}

/** The Play rig as a pedalboard, for picking it for a recording. */
async function playBoard(): Promise<MyTone | null> {
  const play = await api.play();
  if (!play.reachable || play.stages.length === 0) return null;
  const amp = play.stages.find((s) => s.role === 'amp');
  return {
    id: PLAY_BOARD_ID,
    name: 'Play rig',
    savedAt: 0,
    amp: { title: amp?.title ?? 'Amp', subtitle: amp?.subtitle ?? null, image: amp?.image ?? null },
    cabinet: play.stages.find((s) => s.role === 'cab')?.title ?? null,
    stages: play.stages.filter((s) => s.role === 'pre' || s.role === 'post').map((s) => s.title),
    blocks: play.stages.map(({ role, title, subtitle, image, icon, enabled }) => ({ role, title, subtitle, image, icon, enabled })),
  };
}

export function Pedalboards({ visible, onOpenPlay, pickFor, onReturn }: Props) {
  const [boards, setBoards] = useState<MyTone[] | null>(null);
  const [play, setPlay] = useState<MyTone | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picking = pickFor !== undefined;

  useEffect(() => {
    if (!visible) return;
    setError(null);
    api.myTones().then(setBoards).catch((e: Error) => {
      setBoards([]);
      setError(e.message);
    });
    if (picking) playBoard().then(setPlay).catch(() => setPlay(null));
  }, [visible, picking]);

  if (!visible) return null;

  const run = async (key: string, fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const load = async (board: MyTone) => {
    if (await run(board.id, () => api.loadMyTone(board.id))) onOpenPlay();
  };

  const use = async (board: MyTone) => {
    if (pickFor && (await run(board.id, () => pickFor.pick(board.id)))) onReturn?.();
  };

  const remove = async (board: MyTone) => {
    if (!window.confirm(`Remove the pedalboard "${board.name}"? The preset stays in PiPedal.`)) return;
    await run(board.id, async () => setBoards(await api.removeMyTone(board.id)));
  };

  const saved = (boards ?? []).filter((b) => matches(query, b.name, b.amp.title, b.amp.subtitle, b.cabinet, ...b.stages));
  const shown = pickFor && play ? [play, ...saved] : saved;

  return (
    <section className="pedalboards">
      <div className="pb-header">
        {onReturn && (
          <button className="btn small" onClick={onReturn}>
            ‹ Back
          </button>
        )}
        <div>
          <h2>{pickFor ? `Pedalboard for ${pickFor.label}` : 'Pedalboards'}</h2>
          <p className="muted small">
            {pickFor
              ? `${pickFor.label} plays through the pedalboard you pick. The Play rig follows Play as PiPedal last saved it.`
              : 'Every pedalboard you save on Play with Save as preset. Load in Play replaces the whole Play rig.'}
          </p>
        </div>
        <input type="search" placeholder="Search pedalboards…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search pedalboards" />
      </div>

      {error && <div className="alert">{error}</div>}
      {boards === null && <div className="loading">Loading…</div>}
      {boards && boards.length === 0 && !pickFor && (
        <div className="empty">
          No pedalboards yet. Build a rig on{' '}
          <button className="link" onClick={onOpenPlay}>
            Play
          </button>{' '}
          and save it with <strong>Save as preset</strong>.
        </div>
      )}
      {boards && boards.length > 0 && saved.length === 0 && <div className="empty">No pedalboards match.</div>}

      <div className="pb-grid">
        {shown.map((board) => {
          const open = openId === board.id;
          const current = pickFor?.currentId === board.id;
          return (
            <article key={board.id} className={`pb-card ${open ? 'open' : ''} ${current ? 'current' : ''}`}>
              <button className="pb-face" aria-expanded={open} onClick={() => setOpenId(open ? null : board.id)} title={open ? 'Hide details' : 'Show details'}>
                <span className="pb-amp">{board.amp.image ? <img src={board.amp.image} alt="" loading="lazy" /> : <span>NAM</span>}</span>
                <span className="pb-text">
                  <strong>{board.name}</strong>
                  <span className="muted small">{board.amp.subtitle ? `${board.amp.title} · ${board.amp.subtitle}` : board.amp.title}</span>
                  {board.savedAt > 0 && <span className="muted small">Saved {new Date(board.savedAt).toLocaleDateString()}</span>}
                  {current && <span className="chip">In use</span>}
                </span>
                <span className="pb-strip" aria-hidden="true">
                  {board.blocks.map((block, i) => (
                    <BlockThumb key={i} block={block} />
                  ))}
                </span>
              </button>
              {open && (
                <ol className="pb-blocks">
                  {board.blocks.map((block, i) => (
                    <li key={i} className={block.enabled ? '' : 'off'}>
                      <BlockThumb block={block} />
                      <span className="pb-block-text">
                        <span className="muted small">{ROLE_LABELS[block.role]}</span>
                        <strong>{block.title}</strong>
                        {block.subtitle && <span className="muted small">{block.subtitle}</span>}
                      </span>
                      {!block.enabled && <span className="chip">Off</span>}
                    </li>
                  ))}
                </ol>
              )}
              <div className="pb-actions">
                {pickFor ? (
                  <button className="btn small primary" disabled={busy !== null || current} onClick={() => void use(board)}>
                    {busy === board.id ? '…' : current ? 'In use' : `Use for ${pickFor.label}`}
                  </button>
                ) : (
                  <button className="btn small primary" disabled={busy !== null} onClick={() => void load(board)} title="Replace the Play rig with this pedalboard">
                    {busy === board.id ? '…' : 'Load in Play'}
                  </button>
                )}
                <button className="link small" onClick={() => setOpenId(open ? null : board.id)}>
                  {open ? 'Hide details' : `Details (${board.blocks.length})`}
                </button>
                {!pickFor && (
                  <button className="link small pb-remove" disabled={busy !== null} onClick={() => void remove(board)} aria-label={`Remove ${board.name}`} title="Remove pedalboard">
                    ✕
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function BlockThumb({ block }: { block: ToneBlock }) {
  if (block.image) {
    return (
      <span className={`pb-thumb ${block.role}`} title={block.title}>
        <img src={block.image} alt="" loading="lazy" />
      </span>
    );
  }
  const mask = `url(${block.icon})`;
  return (
    <span className={`pb-thumb ${block.role}`} title={block.title}>
      <span className="pb-icon" style={{ maskImage: mask, WebkitMaskImage: mask }} />
    </span>
  );
}
