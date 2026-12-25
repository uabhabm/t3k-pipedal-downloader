import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, curatedThumbnailUrl } from '../api.ts';
import type {
  CuratedAmp,
  CuratedCategory,
  CuratedLibraryInfo,
  CuratedModel,
  MyTone,
  PlayStatus,
  ToneBankCollection,
  ToneBankLibraryInfo,
  ToneBankPresetDetail,
  ToneBankPresetSummary,
  ToneGridGearInfo,
} from '../types.ts';
import type { AmpPick } from './PiPedalPreview.tsx';
import { ToneBankGearList } from './ToneBankGearList.tsx';

const VIEW_KEY = 't3k.library.view';
const GENRE_KEY = 't3k.tonebank.genre';

export type LibrarySection = 'mine' | ToneBankCollection | 'pedals' | 'amps' | 'cabinets';

/** A section, and for Amps and Cabinets the group in it: a curated category id or a speaker layout ('' for all). */
interface View {
  section: LibrarySection;
  group: string;
}

type Pedal = ToneGridGearInfo['pedals'][number];
type Ir = ToneGridGearInfo['cabinets'][number];
type Effect = PlayStatus['effects'][number];

interface CabinetPack {
  name: string;
  layout: string;
  irs: Ir[];
}

const COLLECTION_LABELS: Record<ToneBankCollection, string> = { tonebank: 'Song Tones', classic: 'Classic Tones' };
const GEAR_TYPES: Record<string, string> = { amp: 'Head only', 'amp-cab': 'Amp and cab', 'full-rig': 'Full rig' };

const pedalImageUrl = (id: string) => `/api/play/pedals/${encodeURIComponent(id)}/image`;
const cabinetImageUrl = (id: string) => `/api/play/cabinets/${encodeURIComponent(id)}/image`;

function storedView(): View {
  try {
    const view = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '') as Partial<View>;
    if (view.section) return { section: view.section, group: view.group ?? '' };
  } catch {
    // Nothing stored yet.
  }
  return { section: 'tonebank', group: '' };
}

const matches = (query: string, ...texts: (string | null | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || texts.some((t) => t?.toLowerCase().includes(q));
};

interface Props {
  visible: boolean;
  /** Shows a section, as Change amp does with Amps; a new `at` repeats the request. */
  request: { section: LibrarySection; at: number } | null;
  onOpenTone: (toneId: number) => void;
  onOpenPlay: () => void;
  /** Set when Change amp in Backing tracks or Record led here: Select picks the amp and goes back. */
  onReturn?: () => void;
  /** Picks the amp for a recording's guitar instead of the Play rig's. */
  pickFor?: AmpPick;
}

/**
 * The Library: presets (saved Play rigs and ToneGrid's song and classic tones) that replace the Play rig, and the
 * pedals, amps and cabinets that go into it. Nothing plays here; Play is where the rig is heard.
 */
export function Library({ visible, request, onOpenTone, onOpenPlay, onReturn, pickFor }: Props) {
  const [view, setViewState] = useState<View>(storedView);
  const [tonebank, setTonebank] = useState<ToneBankLibraryInfo | null>(null);
  const [curated, setCurated] = useState<CuratedLibraryInfo | null>(null);
  const [gear, setGear] = useState<ToneGridGearInfo | null>(null);
  const [myTones, setMyTones] = useState<MyTone[] | null>(null);
  const [play, setPlay] = useState<PlayStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState(() => localStorage.getItem(GENRE_KEY) ?? '');
  const [family, setFamily] = useState('');
  const [ampId, setAmpId] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [packName, setPackName] = useState<string | null>(null);
  const [irId, setIrId] = useState<string | null>(null);
  const [pedalKey, setPedalKey] = useState<string | null>(null);
  const [captureId, setCaptureId] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ToneBankPresetDetail>>({});
  /** After Change amp: open the amp (or cabinet) the rig has once the data is in. */
  const [reveal, setReveal] = useState(false);

  const setView = useCallback((next: View) => {
    localStorage.setItem(VIEW_KEY, JSON.stringify(next));
    setViewState(next);
    setQuery('');
    setNotice(null);
    setAmpId(null);
    setPackName(null);
  }, []);

  useEffect(() => {
    if (!visible) return;
    api.play().then(setPlay).catch(() => undefined);
    api.myTones().then(setMyTones).catch(() => setMyTones([]));
    if (!tonebank) api.tonebank().then(setTonebank).catch(() => undefined);
    if (!curated) api.curated().then(setCurated).catch(() => undefined);
    if (!gear) api.playGear().then(setGear).catch(() => undefined);
  }, [visible]);

  useEffect(() => {
    if (!request) return;
    setView({ section: request.section, group: '' });
    setReveal(true);
  }, [request, setView]);

  const ampStage = play?.stages.find((s) => s.role === 'amp');
  const cabStage = play?.stages.find((s) => s.role === 'cab');
  const rigModelId = pickFor ? pickFor.currentModelId : (ampStage?.curatedModelId ?? null);
  const rigIrId = cabStage?.enabled && cabStage.file?.value?.startsWith('tg:') ? cabStage.file.value.slice(3) : null;
  const onBoard = useMemo(() => new Set(play?.stages.flatMap((s) => (s.pedal ? [s.pedal.id] : [`fx:${s.uri}`]))), [play]);

  const categories = curated?.available ? curated.categories : [];
  const allAmps = useMemo(() => {
    const seen = new Map<string, CuratedAmp>();
    for (const c of categories) for (const a of c.amps) if (!seen.has(a.id)) seen.set(a.id, a);
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [categories]);
  const categoryOf = (amp: CuratedAmp): CuratedCategory | undefined => categories.find((c) => c.amps.some((a) => a.id === amp.id));

  const packs = useMemo(() => {
    const byName = new Map<string, CabinetPack>();
    for (const ir of gear?.cabinets ?? []) {
      const pack = byName.get(ir.pack) ?? { name: ir.pack, layout: ir.category, irs: [] };
      pack.irs.push(ir);
      byName.set(ir.pack, pack);
    }
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [gear]);
  const layouts = useMemo(
    () => [...new Set(packs.map((p) => p.layout).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [packs],
  );

  useEffect(() => {
    if (!reveal) return;
    if (view.section === 'amps') {
      if (!curated || (!play && !pickFor)) return;
      const amp = rigModelId ? allAmps.find((a) => a.models.some((m) => m.id === rigModelId)) : undefined;
      if (amp) {
        setViewState({ section: 'amps', group: categoryOf(amp)?.id ?? '' });
        openAmp(amp);
      }
    } else if (view.section === 'cabinets') {
      if (!gear || !play) return;
      const ir = gear.cabinets.find((c) => c.id === rigIrId);
      if (ir) {
        setViewState({ section: 'cabinets', group: ir.category });
        setPackName(ir.pack);
        setIrId(ir.id);
      }
    }
    setReveal(false);
  }, [reveal, curated, gear, play]);

  const run = async (key: string, action: () => Promise<PlayStatus | void>, done?: string): Promise<boolean> => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (result) setPlay(result);
      if (done) setNotice(done);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const openAmp = (amp: CuratedAmp) => {
    setAmpId(amp.id);
    const current = amp.models.find((m) => m.id === rigModelId);
    setModelId((current ?? similarModel(amp, lastLabel.current) ?? amp.models[0])?.id ?? null);
  };

  const selectAmp = async (amp: CuratedAmp, model: CuratedModel) => {
    lastLabel.current = model.label;
    const ok = pickFor
      ? await run('amp', () => pickFor.pick(model.id))
      : await run('amp', () => api.setPlayAmp(model.id), onReturn ? undefined : `${amp.name} · ${model.label} is now the Play amp.`);
    if (ok && onReturn) onReturn();
  };

  const loadPreset = async (preset: ToneBankPresetSummary) => {
    if (await run(`tone:${preset.id}`, () => api.playToneBank(preset.id))) onOpenPlay();
  };

  const loadMine = async (tone: MyTone) => {
    if (await run(`mine:${tone.id}`, () => api.loadMyTone(tone.id))) onOpenPlay();
  };

  const removeMine = async (tone: MyTone) => {
    if (!window.confirm(`Remove "${tone.name}" from My Tones? The preset stays in PiPedal.`)) return;
    await run(`mine:${tone.id}`, async () => setMyTones(await api.removeMyTone(tone.id)));
  };

  const toggleGear = async (preset: ToneBankPresetSummary) => {
    if (expandedId === preset.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(preset.id);
    if (details[preset.id]) return;
    try {
      const detail = await api.tonebankPreset(preset.id);
      setDetails((prev) => ({ ...prev, [preset.id]: detail }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // ---- Sidebar ------------------------------------------------------------------------------------------------

  const sideItem = (section: LibrarySection, group: string, label: string, count?: number) => {
    const active = view.section === section && (section !== 'amps' && section !== 'cabinets' ? true : view.group === group);
    return (
      <button key={`${section}:${group}`} className={`lib-side-item ${active ? 'active' : ''}`} aria-current={active} onClick={() => setView({ section, group })}>
        <span>{label}</span>
        {count !== undefined && <span className="lib-count">{count}</span>}
      </button>
    );
  };

  const collections = tonebank?.available ? tonebank.collections : [];
  const sidebar = (
    <nav className="lib-side" aria-label="Library sections">
      {!pickFor && (
        <>
          <div className="lib-side-heading">Presets</div>
          {sideItem('mine', '', 'My Tones', myTones?.length)}
          {collections.map((c) => sideItem(c.id, '', COLLECTION_LABELS[c.id] ?? c.title, c.presetCount))}
          {gear && gear.pedals.length > 0 && (
            <>
              <div className="lib-side-heading">Pedals</div>
              {sideItem('pedals', '', 'All pedals', gear.pedals.length + (play?.effects.length ?? 0))}
            </>
          )}
        </>
      )}
      {categories.length > 0 && (
        <>
          <div className="lib-side-heading">Amps</div>
          {categories.map((c) => sideItem('amps', c.id, c.label, c.amps.length))}
          {sideItem('amps', '', 'All amps', allAmps.length)}
        </>
      )}
      {!pickFor && packs.length > 0 && (
        <>
          <div className="lib-side-heading">Cabinets</div>
          {layouts.map((l) => sideItem('cabinets', l, l, packs.filter((p) => p.layout === l).length))}
          {sideItem('cabinets', '', 'All cabinets', packs.length)}
        </>
      )}
    </nav>
  );

  // ---- Sections -----------------------------------------------------------------------------------------------

  const search = (placeholder: string) => (
    <input type="search" placeholder={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={placeholder} />
  );

  let main: ReactNode = null;
  let detail: ReactNode = null;

  if (view.section === 'mine') {
    const tones = (myTones ?? []).filter((t) => matches(query, t.name, t.amp.title, t.cabinet, ...t.stages));
    main = (
      <>
        <Breadcrumb parts={['Library', 'My Tones']} />
        <div className="lib-toolbar">{search('Search my tones…')}</div>
        {myTones && myTones.length === 0 && (
          <div className="empty">
            Your saved Play pedalboards show up here. Build a rig on{' '}
            <button className="link" onClick={onOpenPlay}>
              Play
            </button>{' '}
            and save it with <strong>Save as preset</strong>.
          </div>
        )}
        <ul className="lib-rows">
          {tones.map((tone) => (
            <li key={tone.id} className="lib-row">
              <Thumb src={tone.amp.image} />
              <span className="lib-row-text">
                <strong>{tone.name}</strong>
                <span className="muted small">
                  {[tone.amp.subtitle ? `${tone.amp.title} · ${tone.amp.subtitle}` : tone.amp.title, tone.cabinet].filter(Boolean).join(' → ')}
                </span>
                {tone.stages.length > 0 && <span className="muted small">{tone.stages.join(' · ')}</span>}
              </span>
              <span className="lib-row-actions">
                <button className="btn small primary" disabled={busy !== null} onClick={() => void loadMine(tone)} title="Replace the Play rig with this tone">
                  {busy === `mine:${tone.id}` ? '…' : 'Load in Play'}
                </button>
                <button className="link small" disabled={busy !== null} onClick={() => void removeMine(tone)} title="Remove from My Tones" aria-label={`Remove ${tone.name}`}>
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  } else if (view.section === 'tonebank' || view.section === 'classic') {
    const collection = view.section;
    const presets = (tonebank?.presets ?? []).filter(
      (p) => p.collection === collection && (!genre || p.genre === genre) && matches(query, p.artist, p.song, p.part, p.displayName),
    );
    const genres = [...new Set((tonebank?.presets ?? []).filter((p) => p.collection === collection).map((p) => p.genre).filter(Boolean))].sort();
    main = (
      <>
        <Breadcrumb parts={['Library', COLLECTION_LABELS[collection]]} />
        <div className="lib-toolbar">
          {search('Search artist or song…')}
          {genres.length > 1 && (
            <select
              value={genres.includes(genre) ? genre : ''}
              onChange={(e) => {
                setGenre(e.target.value);
                localStorage.setItem(GENRE_KEY, e.target.value);
              }}
              aria-label="Genre"
            >
              <option value="">All genres</option>
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
        </div>
        <p className="muted small">Load in Play replaces the Play rig with the preset's pedals, amp, effects and cabinet.</p>
        {tonebank && presets.length === 0 && <div className="empty">No presets match.</div>}
        <ul className="lib-rows">
          {presets.map((preset) => (
            <li key={preset.id} className="lib-row">
              <Thumb src={preset.curatedAmpId ? curatedThumbnailUrl(preset.curatedAmpId) : null} />
              <span className="lib-row-text">
                <strong>{preset.artist ? `${preset.artist} — ${preset.song}` : preset.displayName}</strong>
                <span className="muted small">
                  {[preset.part, preset.genre, preset.matchedAmpName].filter(Boolean).join(' · ')}
                </span>
                {preset.gearCount > 0 && (
                  <button className="link small lib-gear-toggle" aria-expanded={expandedId === preset.id} onClick={() => void toggleGear(preset)}>
                    {expandedId === preset.id ? 'Hide gear' : `Show gear (${preset.gearCount})`}
                  </button>
                )}
                {expandedId === preset.id &&
                  (details[preset.id] ? (
                    <ToneBankGearList gear={details[preset.id].gear} onOpenTone={onOpenTone} />
                  ) : (
                    <span className="muted small">Loading gear…</span>
                  ))}
              </span>
              <span className="lib-row-actions">
                <button
                  className="btn small primary"
                  disabled={!preset.playable || busy !== null}
                  title={preset.playable ? 'Replace the Play rig with this preset' : "The preset's amp isn't on this machine"}
                  onClick={() => void loadPreset(preset)}
                >
                  {busy === `tone:${preset.id}` ? '…' : 'Load in Play'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  } else if (view.section === 'pedals') {
    const pedals = (gear?.pedals ?? []).filter((p) => (!family || p.family === family) && matches(query, p.name, p.family, p.section));
    const effects = (play?.effects ?? []).filter(() => !family || family === 'Effects').filter((e) => matches(query, e.label));
    const families = [...new Set((gear?.pedals ?? []).map((p) => p.family).filter((f): f is string => Boolean(f)))].sort();
    const pedal = pedalKey && !pedalKey.startsWith('fx:') ? gear?.pedals.find((p) => p.id === pedalKey) : undefined;
    const effect = pedalKey?.startsWith('fx:') ? play?.effects.find((e) => `fx:${e.uri}` === pedalKey) : undefined;
    main = (
      <>
        <Breadcrumb parts={['Library', 'Pedals']} />
        <div className="lib-toolbar">
          {search('Search pedals…')}
          <select value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Pedal type">
            <option value="">All pedals</option>
            {families.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
            {(play?.effects.length ?? 0) > 0 && <option value="Effects">PiPedal effects</option>}
          </select>
        </div>
        <div className="lib-grid">
          {pedals.map((p) => (
            <button key={p.id} className={`lib-tile ${pedalKey === p.id ? 'selected' : ''}`} onClick={() => selectPedal(p.id, p)}>
              <span className="lib-tile-img">{p.hasImage ? <img src={pedalImageUrl(p.id)} alt="" loading="lazy" /> : <span>{p.name}</span>}</span>
              <span className="lib-tile-name">{p.name}</span>
              <span className="muted small">{p.family ?? 'Pedal'}</span>
              {onBoard.has(p.id) && <span className="lib-badge">On board</span>}
            </button>
          ))}
          {effects.map((e) => (
            <button key={e.uri} className={`lib-tile ${pedalKey === `fx:${e.uri}` ? 'selected' : ''}`} onClick={() => selectPedal(`fx:${e.uri}`)}>
              <span className="lib-tile-img">
                <EffectIcon effect={e} />
              </span>
              <span className="lib-tile-name">{e.label}</span>
              <span className="muted small">PiPedal effect</span>
              {onBoard.has(`fx:${e.uri}`) && <span className="lib-badge">On board</span>}
            </button>
          ))}
        </div>
      </>
    );
    if (pedal) {
      const capture = pedal.captures.find((c) => c.id === captureId) ?? pedal.captures.find((c) => c.recommended) ?? pedal.captures[0];
      detail = (
        <>
          <div className="lib-detail-img pedal">{pedal.hasImage && <img src={pedalImageUrl(pedal.id)} alt="" />}</div>
          <h3>{pedal.name}</h3>
          <div className="muted">{pedal.family ?? 'Pedal'}</div>
          {pedal.description && <p className="small">{pedal.description}</p>}
          <dl className="lib-facts">
            {pedal.section && (
              <>
                <dt>Captured from</dt>
                <dd>{pedal.section}</dd>
              </>
            )}
          </dl>
          <label className="lib-field">
            <span className="muted small">Capture</span>
            <select value={capture?.id ?? ''} onChange={(e) => setCaptureId(e.target.value)}>
              {pedal.captures.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.recommended ? ' (recommended)' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn primary"
            disabled={!capture || busy !== null}
            onClick={() => capture && void run('pedal', () => api.addPlayStage('pre', { capture: capture.id }), `${pedal.name} was added to the Play pedalboard, before the amp.`)}
          >
            {busy === 'pedal' ? 'Adding…' : 'Add to pedalboard'}
          </button>
        </>
      );
    } else if (effect) {
      detail = (
        <>
          <div className="lib-detail-img effect">
            <EffectIcon effect={effect} />
          </div>
          <h3>{effect.label}</h3>
          <div className="muted">PiPedal effect</div>
          <p className="small">A TooB effect from PiPedal. It goes after the amp, before the cabinet.</p>
          <button
            className="btn primary"
            disabled={busy !== null}
            onClick={() => void run('pedal', () => api.addPlayStage('post', { uri: effect.uri }), `${effect.label} was added to the Play pedalboard, after the amp.`)}
          >
            {busy === 'pedal' ? 'Adding…' : 'Add to pedalboard'}
          </button>
        </>
      );
    } else {
      detail = <p className="muted small">Choose a pedal to see it here and add it to the Play pedalboard.</p>;
    }
  } else if (view.section === 'amps') {
    const group = categories.find((c) => c.id === view.group);
    const groupLabel = group?.label ?? 'All amps';
    const amp = ampId ? allAmps.find((a) => a.id === ampId) : undefined;
    const back = () => setAmpId(null);
    if (!amp) {
      const amps = (group ? group.amps : allAmps).filter((a) => matches(query, a.name, a.creator, a.gearMake));
      main = (
        <>
          <Breadcrumb parts={['Library', groupLabel]} />
          <div className="lib-toolbar">{search('Search amps…')}</div>
          {!curated && <div className="loading">Loading amps…</div>}
          {curated && !curated.available && <div className="empty">No curated amps: install ToneGrid on the PiPedal machine.</div>}
          <ul className="lib-rows">
            {amps.map((a) => (
              <li key={a.id}>
                <button className="lib-row lib-row-button" onClick={() => openAmp(a)}>
                  <Thumb src={a.hasThumbnail ? curatedThumbnailUrl(a.id) : null} />
                  <span className="lib-row-text">
                    <strong>
                      {a.name}
                      {a.models.some((m) => m.id === rigModelId) && <span className="lib-badge">{pickFor ? 'Current' : 'In Play'}</span>}
                    </strong>
                    <span className="muted small">
                      {a.models.length} capture{a.models.length === 1 ? '' : 's'} · {GEAR_TYPES[a.gear] ?? a.gear}
                    </span>
                  </span>
                  <span className="lib-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      );
      detail = <p className="muted small">Choose an amp, then one of its captures, and Select puts it in the Play rig in place of the amp there.</p>;
    } else {
      const model = amp.models.find((m) => m.id === modelId) ?? amp.models[0];
      const inRig = model?.id === rigModelId;
      main = (
        <>
          <Breadcrumb parts={['Library', groupLabel, amp.name]} onBack={back} />
          <ul className="lib-rows" role="radiogroup" aria-label="Captures">
            {amp.models.map((m) => (
              <li key={m.id}>
                <button
                  className={`lib-row lib-row-button ${m.id === model?.id ? 'selected' : ''}`}
                  role="radio"
                  aria-checked={m.id === model?.id}
                  onClick={() => setModelId(m.id)}
                  onDoubleClick={() => void selectAmp(amp, m)}
                >
                  <span className="lib-row-text">
                    <strong>
                      {m.label}
                      {m.id === rigModelId && <span className="lib-badge">{pickFor ? 'Current' : 'In Play'}</span>}
                    </strong>
                  </span>
                  {m.gain !== null && <GainMeter gain={m.gain} />}
                </button>
              </li>
            ))}
          </ul>
        </>
      );
      detail = (
        <>
          <div className="lib-detail-img amp">{amp.hasThumbnail && <img src={curatedThumbnailUrl(amp.id)} alt="" />}</div>
          <h3>{amp.name}</h3>
          {amp.creator && <div className="muted">by {amp.creator}</div>}
          <dl className="lib-facts">
            <dt>Type</dt>
            <dd>{GEAR_TYPES[amp.gear] ?? amp.gear}</dd>
            {amp.gearMake && (
              <>
                <dt>Maker</dt>
                <dd>{amp.gearMake}</dd>
              </>
            )}
            <dt>Category</dt>
            <dd>{categoryOf(amp)?.label ?? '—'}</dd>
            {model && (
              <>
                <dt>Capture</dt>
                <dd>{model.label}</dd>
              </>
            )}
          </dl>
          {amp.url && (
            <a className="small" href={amp.url} target="_blank" rel="noreferrer">
              On TONE3000
            </a>
          )}
          <button className="btn primary" disabled={!model || inRig || busy !== null} onClick={() => model && void selectAmp(amp, model)}>
            {busy === 'amp' ? 'Selecting…' : inRig ? (pickFor ? '✓ Current amp' : '✓ In Play') : 'Select'}
          </button>
          <p className="muted small">
            {pickFor ? `Select makes it ${pickFor.label}'s amp and goes back to Record.` : 'Select replaces the amp in the Play rig; play it from Play.'}
          </p>
        </>
      );
    }
  } else if (view.section === 'cabinets') {
    const groupLabel = view.group || 'All cabinets';
    const pack = packName ? packs.find((p) => p.name === packName) : undefined;
    if (!pack) {
      const list = packs.filter((p) => (!view.group || p.layout === view.group) && matches(query, p.name, ...p.irs.map((i) => i.name)));
      main = (
        <>
          <Breadcrumb parts={['Library', groupLabel]} />
          <div className="lib-toolbar">{search('Search cabinets…')}</div>
          <ul className="lib-rows">
            {list.map((p) => {
              const image = p.irs.find((i) => i.hasImage);
              return (
                <li key={p.name}>
                  <button
                    className="lib-row lib-row-button"
                    onClick={() => {
                      setPackName(p.name);
                      setIrId((p.irs.find((i) => i.id === rigIrId) ?? p.irs[0]).id);
                    }}
                  >
                    <Thumb src={image ? cabinetImageUrl(image.id) : null} />
                    <span className="lib-row-text">
                      <strong>
                        {p.name.replace(/^ToneGrid\s+/, '')}
                        {p.irs.some((i) => i.id === rigIrId) && <span className="lib-badge">In Play</span>}
                      </strong>
                      <span className="muted small">
                        {p.irs.length} IR{p.irs.length === 1 ? '' : 's'} · {p.layout}
                      </span>
                    </span>
                    <span className="lib-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      );
      detail = <p className="muted small">Choose a cabinet, then one of its IRs, and Select loads it into the Play rig's cabinet.</p>;
    } else {
      const ir = pack.irs.find((i) => i.id === irId) ?? pack.irs[0];
      const inRig = ir.id === rigIrId;
      main = (
        <>
          <Breadcrumb parts={['Library', groupLabel, pack.name]} onBack={() => setPackName(null)} />
          <ul className="lib-rows" role="radiogroup" aria-label="Cabinet IRs">
            {pack.irs.map((i) => (
              <li key={i.id}>
                <button
                  className={`lib-row lib-row-button ${i.id === ir.id ? 'selected' : ''}`}
                  role="radio"
                  aria-checked={i.id === ir.id}
                  onClick={() => setIrId(i.id)}
                  onDoubleClick={() => void run('cab', () => api.setPlayCabinetIr(i.id), `${i.name} is now the Play cabinet.`)}
                >
                  <span className="lib-row-text">
                    <strong>
                      {i.name}
                      {i.id === rigIrId && <span className="lib-badge">In Play</span>}
                    </strong>
                    <span className="muted small">
                      {i.category} | {i.mic || 'ToneGrid'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      );
      detail = (
        <>
          <div className="lib-detail-img cab">{ir.hasImage && <img src={cabinetImageUrl(ir.id)} alt="" />}</div>
          <h3>{ir.name}</h3>
          <dl className="lib-facts">
            <dt>Cabinet</dt>
            <dd>{pack.name}</dd>
            <dt>Speakers</dt>
            <dd>{ir.category || '—'}</dd>
            {ir.mic && (
              <>
                <dt>Mic</dt>
                <dd>{ir.mic}</dd>
              </>
            )}
          </dl>
          <button
            className="btn primary"
            disabled={inRig || busy !== null}
            onClick={() => void run('cab', () => api.setPlayCabinetIr(ir.id), `${ir.name} is now the Play cabinet.`)}
          >
            {busy === 'cab' ? 'Selecting…' : inRig ? '✓ In Play' : 'Select'}
          </button>
          <p className="muted small">Select loads the IR into the Play rig's cabinet and switches it on.</p>
        </>
      );
    }
  }

  function selectPedal(key: string, pedal?: Pedal) {
    setPedalKey(key);
    setCaptureId(pedal ? ((pedal.captures.find((c) => c.recommended) ?? pedal.captures[0])?.id ?? '') : '');
  }

  return (
    <section className="lib" hidden={!visible} aria-label="Library">
      {onReturn && (
        <div className="info small lib-pick">
          <span>
            {pickFor
              ? `Select an amp capture for ${pickFor.label} of your recording.`
              : 'Select an amp for your backing track: it becomes the Play amp.'}
          </span>
          <button className="link small" onClick={onReturn}>
            Back
          </button>
        </div>
      )}
      {error && <div className="alert small">{error}</div>}
      {notice && (
        <div className="info small lib-notice">
          <span>{notice}</span>
          <button className="link small" onClick={onOpenPlay}>
            Open Play
          </button>
        </div>
      )}
      <div className="lib-layout">
        {sidebar}
        <div className="lib-main">{main}</div>
        {detail && <aside className="lib-detail">{detail}</aside>}
      </div>
    </section>
  );
}

function Breadcrumb({ parts, onBack }: { parts: string[]; onBack?: () => void }) {
  return (
    <div className="lib-crumbs">
      {onBack && (
        <button className="link lib-back" onClick={onBack} aria-label="Back">
          ‹
        </button>
      )}
      {parts.map((part, i) => (
        <span key={i} className={i === parts.length - 1 ? 'current' : ''}>
          {i === 1 && onBack ? (
            <button className="link" onClick={onBack}>
              {part}
            </button>
          ) : (
            part
          )}
        </span>
      ))}
    </div>
  );
}

function Thumb({ src }: { src: string | null }) {
  return <span className="lib-thumb">{src ? <img src={src} alt="" loading="lazy" /> : <span>NAM</span>}</span>;
}

function EffectIcon({ effect }: { effect: Effect }) {
  const mask = `url(${effect.icon})`;
  return <span className="lib-fx-icon" style={{ maskImage: mask, WebkitMaskImage: mask }} aria-hidden="true" />;
}

/** The setting picked last ("Clean Bright"), so the next amp opens on the same one when it has it. */
const lastLabel = { current: '' };

function similarModel(amp: CuratedAmp, label: string): CuratedModel | undefined {
  if (!label) return undefined;
  return amp.models.find((m) => m.label === label) ?? amp.models.find((m) => m.label.split(' ').at(-1) === label.split(' ').at(-1));
}

function GainMeter({ gain }: { gain: number }) {
  const level = Math.round(Math.max(0, Math.min(1, gain)) * 10);
  return (
    <span className="gain-meter" title={`Gain ${level} / 10`} aria-label={`Gain ${level} of 10`}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={i < level ? 'on' : ''} />
      ))}
    </span>
  );
}
