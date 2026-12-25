import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import type { MyTone, PipedalPreset, PlayRole, ToneBlock } from '../types.ts';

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
  const [presets, setPresets] = useState<PipedalPreset[]>([]);
  const [loadedPreset, setLoadedPreset] = useState<number | null>(null);
  const picking = pickFor !== undefined;

  useEffect(() => {
    if (!visible) return;
    setError(null);
    api.myTones().then(setBoards).catch((e: Error) => {
      setBoards([]);
      setError(e.message);
    });
    if (picking) playBoard().then(setPlay).catch(() => setPlay(null));
    else api.pipedalPresets().then(setPresets).catch(() => setPresets([]));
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

  const loadPreset = async (preset: PipedalPreset) => {
    if (await run(`pp-${preset.instanceId}`, () => api.loadPipedalPreset(preset.instanceId))) setLoadedPreset(preset.instanceId);
  };

  const saved = (boards ?? []).filter((b) => matches(query, b.name, b.amp.title, b.amp.subtitle, b.cabinet, ...b.stages));
  const shownPresets = presets.filter((p) => matches(query, p.name, ...p.blocks.flatMap((b) => [b.title, b.subtitle])));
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
            <BoardCard
              key={board.id}
              name={board.name}
              amp={board.amp}
              note={board.savedAt > 0 ? `Saved ${new Date(board.savedAt).toLocaleDateString()}` : null}
              chip={current ? 'In use' : null}
              blocks={board.blocks}
              open={open}
              current={current}
              onToggle={() => setOpenId(open ? null : board.id)}
              action={
                pickFor ? (
                  <button className="btn small primary" disabled={busy !== null || current} onClick={() => void use(board)}>
                    {busy === board.id ? '…' : current ? 'In use' : `Use for ${pickFor.label}`}
                  </button>
                ) : (
                  <button className="btn small primary" disabled={busy !== null} onClick={() => void load(board)} title="Replace the Play rig with this pedalboard">
                    {busy === board.id ? '…' : 'Load in Play'}
                  </button>
                )
              }
            >
              {!pickFor && (
                <button className="link small pb-remove" disabled={busy !== null} onClick={() => void remove(board)} aria-label={`Remove ${board.name}`} title="Remove pedalboard">
                  ✕
                </button>
              )}
            </BoardCard>
          );
        })}
      </div>

      {!pickFor && shownPresets.length > 0 && (
        <>
          <div className="pb-section">
            <h3>PiPedal presets</h3>
            <p className="muted small">The other presets in PiPedal&apos;s current bank. Load in PiPedal switches PiPedal to the preset as it is; the Play rig doesn&apos;t change.</p>
          </div>
          <div className="pb-grid">
            {shownPresets.map((preset) => {
              const key = `pp-${preset.instanceId}`;
              const open = openId === key;
              const loaded = loadedPreset === preset.instanceId;
              return (
                <BoardCard
                  key={key}
                  name={preset.name}
                  amp={preset.amp}
                  note={null}
                  chip={loaded ? 'Loaded in PiPedal' : null}
                  blocks={preset.blocks}
                  open={open}
                  current={loaded}
                  onToggle={() => setOpenId(open ? null : key)}
                  action={
                    <button className="btn small primary" disabled={busy !== null} onClick={() => void loadPreset(preset)} title="Switch PiPedal to this preset">
                      {busy === key ? '…' : 'Load in PiPedal'}
                    </button>
                  }
                />
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function BoardCard({
  name,
  amp,
  note,
  chip,
  blocks,
  open,
  current,
  onToggle,
  action,
  children,
}: {
  name: string;
  amp: MyTone['amp'] | null;
  note: string | null;
  chip: string | null;
  blocks: ToneBlock[];
  open: boolean;
  current: boolean;
  onToggle: () => void;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article className={`pb-card ${open ? 'open' : ''} ${current ? 'current' : ''}`}>
      <button className="pb-face" aria-expanded={open} onClick={onToggle} title={open ? 'Hide details' : 'Show details'}>
        <span className="pb-amp">{amp?.image ? <img src={amp.image} alt="" loading="lazy" /> : <span>{amp ? 'NAM' : '—'}</span>}</span>
        <span className="pb-text">
          <strong>{name}</strong>
          {amp && <span className="muted small">{amp.subtitle ? `${amp.title} · ${amp.subtitle}` : amp.title}</span>}
          {note && <span className="muted small">{note}</span>}
          {chip && <span className="chip">{chip}</span>}
        </span>
        <span className="pb-strip" aria-hidden="true">
          {blocks.map((block, i) => (
            <BlockThumb key={i} block={block} />
          ))}
        </span>
      </button>
      {open && (
        <ol className="pb-blocks">
          {blocks.map((block, i) => (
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
        {action}
        <button className="link small" onClick={onToggle}>
          {open ? 'Hide details' : `Details (${blocks.length})`}
        </button>
        {children}
      </div>
    </article>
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
