import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, type ListKind } from './api.ts';
import { AudioSearch } from './components/AudioSearch.tsx';
import { BackingTracks } from './components/BackingTracks.tsx';
import { Creators } from './components/Creators.tsx';
import { Library, type LibrarySection } from './components/Library.tsx';
import { Pedalboards, type BoardPick } from './components/Pedalboards.tsx';
import { PlayRig } from './components/PlayRig.tsx';
import { PlaySelect } from './components/PlaySelect.tsx';
import { Recorder } from './components/Recorder.tsx';
import { JobsPanel } from './components/JobsPanel.tsx';
import { LiveRigButton, LiveRigPanel } from './components/LiveRig.tsx';
import { OPEN_TAB_EVENT } from './components/PiPedalPreview.tsx';
import { SignIn } from './components/SignIn.tsx';
import { ToneCard } from './components/ToneCard.tsx';
import { ToneDetail } from './components/ToneDetail.tsx';
import { openTone3000Popup, type PopupResult } from './popup.ts';
import { THEORY_HASH } from './theory/routes.ts';
import {
  FORMAT_LABELS,
  GEAR_LABELS,
  displayName,
  type Architecture,
  type Format,
  type Job,
  type LibraryEntry,
  type Status,
  type Tone,
} from './types.ts';

type Tab = Exclude<ListKind, 'created'> | 'play' | 'pedalboards' | 'library' | 'backing' | 'record' | 'sound' | 'creators' | 'installed' | 'system';
/** Tabs with their own content instead of a TONE3000 tone list. */
const OWN_TABS: Tab[] = ['play', 'pedalboards', 'library', 'backing', 'record', 'sound', 'creators', 'system'];
/** Backing tracks opened the Library's amps with Change amp: selecting a capture goes back there. */
type AmpReturn = { to: 'backing' };
/** A recording's guitar opened Pedalboards to pick one: picking goes back to Record. */
type BoardReturn = { guitar: 1 | 2; currentId: string };

const TABS: { id: Tab; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'trending', label: 'Trending' },
  { id: 'latest', label: 'Latest' },
  { id: 'favorited', label: 'Favorites' },
  { id: 'downloaded', label: 'Downloaded' },
  { id: 'pedalboards', label: 'Pedalboards' },
  { id: 'search', label: 'Search' },
  { id: 'library', label: 'Library' },
  { id: 'backing', label: 'Backing tracks' },
  { id: 'record', label: 'Record' },
  { id: 'sound', label: 'Search by sound' },
  { id: 'creators', label: 'Creators' },
  { id: 'installed', label: 'On PiPedal' },
  { id: 'system', label: 'System' },
];

const GEARS = ['', 'amp', 'amp-cab', 'pedal', 'outboard', 'cab', 'space', 'experimental'];
const SORTS = [
  { id: '', label: 'Best match / trending' },
  { id: 'newest', label: 'Newest' },
  { id: 'downloads-all-time', label: 'Most downloaded' },
  { id: 'trending', label: 'Trending' },
];

function toneIdFromHash(): number | null {
  const match = /^#\/tone\/(\d+)/.exec(window.location.hash);
  return match ? Number(match[1]) : null;
}

function usePersistentState<T extends string>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? initial);
  const set = useCallback(
    (next: T) => {
      localStorage.setItem(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, set];
}

export function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [storedTab, setTab] = usePersistentState<Tab>('t3k.tab', 'trending');
  const tab: Tab = (storedTab as string) === 'amps' ? 'library' : (storedTab as string) === 'created' ? 'pedalboards' : storedTab;
  const [libraryRequest, setLibraryRequest] = useState<{ section: LibrarySection; at: number } | null>(null);
  const openLibrary = (section: LibrarySection) => {
    setLibraryRequest({ section, at: Date.now() });
    setTab('library');
  };
  const [format, setFormat] = usePersistentState<Format>('t3k.format', 'nam');
  const [architecture, setArchitecture] = usePersistentState<Architecture>('t3k.architecture', '2');
  const [gear, setGear] = useState('');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('');
  /** A username that Search and Search by sound are limited to. */
  const [creator, setCreator] = useState('');

  const [tones, setTones] = useState<Tone[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [openToneId, setOpenToneId] = useState<number | null>(toneIdFromHash());
  const [rigOpen, setRigOpen] = useState(false);
  const [ampReturn, setAmpReturn] = useState<AmpReturn | null>(null);
  const ampPickReturn = ampReturn
    ? () => {
        setAmpReturn(null);
        setTab(ampReturn.to);
      }
    : undefined;
  const [boardReturn, setBoardReturn] = useState<BoardReturn | null>(null);
  const boardPick: BoardPick | undefined = boardReturn
    ? {
        label: `Guitar ${boardReturn.guitar}`,
        currentId: boardReturn.currentId,
        pick: (id) => api.recordBoard(boardReturn.guitar, id).then(() => undefined),
      }
    : undefined;
  const requestId = useRef(0);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.status());
      setStatusError(null);
    } catch (e) {
      setStatusError((e as Error).message);
    }
  }, []);

  const refreshLibrary = useCallback(() => {
    api.library().then(setLibrary).catch(() => undefined);
  }, []);

  const refreshJobs = useCallback(() => {
    api.jobs().then(setJobs).catch(() => undefined);
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // An installed app's sign-in window can open as a separate browser tab without window.opener,
  // so the callback page also broadcasts its result, and sign-in done elsewhere shows up on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshStatus();
    };
    document.addEventListener('visibilitychange', onVisible);
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('t3k_callback') : null;
    if (channel) {
      channel.onmessage = (event: MessageEvent<PopupResult>) => {
        if (!event.data?.ok) return;
        void refreshStatus();
        if (event.data.toneId) window.location.hash = `#/tone/${event.data.toneId}`;
      };
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      channel?.close();
    };
  }, [refreshStatus]);

  useEffect(() => {
    const onHash = () => {
      setOpenToneId(toneIdFromHash());
      if (THEORY_HASH.test(window.location.hash)) setTab('backing');
    };
    if (THEORY_HASH.test(window.location.hash)) setTab('backing');
    window.addEventListener('hashchange', onHash);
    const onOpenTab = (e: Event) => {
      const id = (e as CustomEvent<Tab>).detail;
      if (TABS.some((t) => t.id === id)) setTab(id);
    };
    window.addEventListener(OPEN_TAB_EVENT, onOpenTab);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener(OPEN_TAB_EVENT, onOpenTab);
    };
  }, []);

  const signedIn = status?.signedIn ?? false;
  /** The Library's amps need ToneGrid's amp library on the server, its presets ToneGrid's ToneBank. */
  const curatedAvailable = status?.curatedAvailable ?? false;
  const libraryAvailable = curatedAvailable || (status?.tonebankAvailable ?? false);

  useEffect(() => {
    if (status && !libraryAvailable && tab === 'library') setTab('backing');
  }, [status, libraryAvailable, tab, setTab]);

  useEffect(() => {
    if (!signedIn) return;
    refreshLibrary();
    refreshJobs();
  }, [signedIn, refreshLibrary, refreshJobs]);

  const activeJobs = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  const wasActive = useRef(false);
  useEffect(() => {
    if (!signedIn) return;
    const timer = setInterval(refreshJobs, activeJobs ? 1000 : 10000);
    if (wasActive.current && !activeJobs) refreshLibrary();
    wasActive.current = activeJobs;
    return () => clearInterval(timer);
  }, [signedIn, activeJobs, refreshJobs, refreshLibrary]);

  const loadPage = useCallback(
    async (pageNumber: number) => {
      if (
        tab === 'installed' ||
        tab === 'play' ||
        tab === 'pedalboards' ||
        tab === 'library' ||
        tab === 'backing' ||
        tab === 'record' ||
        tab === 'sound' ||
        tab === 'creators' ||
        tab === 'system'
      )
        return;
      if (tab === 'search' && !query && !gear && !sort && !creator) {
        setTones([]);
        setTotalPages(1);
        return;
      }
      const id = ++requestId.current;
      setLoading(true);
      setListError(null);
      try {
        const result = await api.listTones(tab, {
          page: pageNumber,
          format,
          architecture,
          gear,
          query,
          sort,
          creator: tab === 'search' ? creator : undefined,
        });
        if (id !== requestId.current) return;
        setTones((prev) => (pageNumber === 1 ? result.data : [...prev, ...result.data]));
        setPage(pageNumber);
        setTotalPages(result.total_pages);
      } catch (e) {
        if (id !== requestId.current) return;
        if (e instanceof ApiError && e.status === 401) void refreshStatus();
        setListError((e as Error).message);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [tab, format, architecture, gear, query, sort, creator, refreshStatus],
  );

  useEffect(() => {
    if (!signedIn) return;
    setTones([]);
    void loadPage(1);
  }, [signedIn, loadPage]);

  const installedByTone = useMemo(() => new Map(library.map((e) => [e.toneId, e])), [library]);

  const openTone = (toneId: number) => {
    window.location.hash = `#/tone/${toneId}`;
  };
  const closeTone = () => {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setOpenToneId(null);
  };

  const showCreatorTones = (username: string) => {
    setCreator(username);
    setSearchText('');
    setQuery('');
    setTab('search');
  };
  const searchCreatorBySound = (username: string) => {
    setCreator(username);
    setTab('sound');
  };

  const browseTone3000 = async () => {
    try {
      const result = await openTone3000Popup({ selectTone: true, format, architecture });
      if (result.ok) {
        await refreshStatus();
        if (result.toneId) openTone(result.toneId);
      } else if (result.error) {
        setListError(result.error);
      }
    } catch (e) {
      setListError((e as Error).message);
    }
  };

  const logout = async () => {
    await api.logout();
    await refreshStatus();
  };

  if (statusError) {
    return <div className="center alert">Cannot reach the downloader server: {statusError}</div>;
  }
  if (!status) {
    return <div className="center loading">Loading…</div>;
  }
  if (!status.signedIn) {
    return (
      <SignIn
        configured={status.configured}
        onSignedIn={(toneId) => {
          void refreshStatus();
          if (toneId) openTone(toneId);
        }}
      />
    );
  }

  const installedList = library.filter((e) => e.format === format);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand-lockup small">
          <span className="wordmark">TONE3000</span>
          <span className="brand-x">×</span>
          <span className="pipedal-mark">PiPedal</span>
        </div>
        <button className="btn primary t3k-browse" onClick={browseTone3000} title="Browse the full TONE3000 catalog">
          <span className="t3k-mark">T3K</span> Browse TONE3000
        </button>
        <div className="spacer" />
        <LiveRigButton onClick={() => setRigOpen(true)} />
        <div className="user">
          {status.user?.avatar_url ? (
            <img className="avatar" src={status.user.avatar_url} alt="" />
          ) : (
            <span className="avatar placeholder" />
          )}
          <span>{displayName(status.user) || 'Signed in'}</span>
          <button className="link" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>

      {!status.uploadsWritable && (
        <div className="alert banner">
          The server can't write to <code>{status.uploadsDir}</code>. Run it as the <code>pipedal_d</code> user (see
          README) so downloads land in PiPedal's folders.
        </div>
      )}

      <nav className="tabs">
        {TABS.filter((t) => t.id !== 'library' || libraryAvailable).map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => {
              setAmpReturn(null);
              setBoardReturn(null);
              setTab(t.id);
            }}
          >
            {t.label}
            {t.id === 'installed' && library.length > 0 && <span className="count">{library.length}</span>}
          </button>
        ))}
      </nav>

      <div className="filters" hidden={OWN_TABS.includes(tab)}>
        {tab !== 'downloaded' && (
          <div className="segmented">
            {(['nam', 'ir'] as Format[]).map((f) => (
              <button key={f} className={format === f ? 'active' : ''} onClick={() => setFormat(f)}>
                {FORMAT_LABELS[f]}
              </button>
            ))}
          </div>
        )}
        {format === 'nam' && tab !== 'downloaded' && (
          <div className="segmented" title="NAM architecture. PiPedal 2.0+ supports A2, which sounds better and uses less CPU.">
            {(['2', '1'] as Architecture[]).map((a) => (
              <button key={a} className={architecture === a ? 'active' : ''} onClick={() => setArchitecture(a)}>
                A{a}
              </button>
            ))}
          </div>
        )}
        {tab !== 'latest' && tab !== 'installed' && (
          <select value={gear} onChange={(e) => setGear(e.target.value)}>
            {GEARS.map((g) => (
              <option key={g} value={g}>
                {g ? GEAR_LABELS[g] : 'All gear'}
              </option>
            ))}
          </select>
        )}
        {(tab === 'search' || tab === 'favorited' || tab === 'downloaded') && (
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(searchText.trim());
            }}
          >
            <input
              type="search"
              placeholder={tab === 'search' ? 'Search TONE3000…' : 'Filter by title…'}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <button className="btn" type="submit">
              Search
            </button>
          </form>
        )}
        {tab === 'search' && (
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        )}
        {tab === 'search' && creator && (
          <span className="chip filter-chip">
            Only @{creator}
            <button className="link" onClick={() => setCreator('')} aria-label="Search all creators" title="Search all creators">
              ✕
            </button>
          </span>
        )}
      </div>

      {tab === 'search' && (
        <p className="muted small hint">
          TONE3000 heavily rate-limits search. For full catalog browsing, use <strong>Browse TONE3000</strong>.
        </p>
      )}

      {listError && !OWN_TABS.includes(tab) && <div className="alert">{listError}</div>}

      <main>
        <AudioSearch
          visible={tab === 'sound'}
          library={library}
          creator={creator}
          onClearCreator={() => setCreator('')}
          onOpenTone={openTone}
          onQueued={refreshJobs}
        />
        <Creators visible={tab === 'creators'} onShowTones={showCreatorTones} onSearchBySound={searchCreatorBySound} />
        <PlayRig
          visible={tab === 'play'}
          onChangeAmp={curatedAvailable ? () => openLibrary('amps') : undefined}
          onChangeCabinet={libraryAvailable ? () => openLibrary('cabinets') : undefined}
          onOpenLibrary={libraryAvailable ? () => openLibrary('tonebank') : undefined}
        />
        <Pedalboards
          visible={tab === 'pedalboards'}
          onOpenPlay={() => setTab('play')}
          pickFor={boardPick}
          onReturn={
            boardReturn
              ? () => {
                  setBoardReturn(null);
                  setTab('record');
                }
              : undefined
          }
        />
        {libraryAvailable && (
          <Library
            visible={tab === 'library'}
            request={libraryRequest}
            onOpenTone={openTone}
            onOpenPlay={() => setTab('play')}
            onReturn={ampPickReturn}
          />
        )}
        <BackingTracks
          visible={tab === 'backing'}
          onChangeAmp={
            curatedAvailable
              ? () => {
                  setAmpReturn({ to: 'backing' });
                  openLibrary('amps');
                }
              : undefined
          }
        />
        <Recorder
          visible={tab === 'record'}
          onChangeBoard={(guitar, currentId) => {
            setBoardReturn({ guitar, currentId });
            setTab('pedalboards');
          }}
        />
        {tab === 'system' && (
          <iframe
            className="system-docs-frame"
            src="/docs/system/index.html"
            title="Systembeskrivning"
          />
        )}
        {OWN_TABS.includes(tab) ? null : tab === 'installed' ? (
          installedList.length === 0 ? (
            <div className="empty">No {FORMAT_LABELS[format]} tones installed with this downloader yet.</div>
          ) : (
            <div className="grid">
              {installedList.map((entry) => (
                <button key={entry.toneId} className="tone-card" onClick={() => openTone(entry.toneId)}>
                  <div className="tone-image">
                    {entry.image ? <img src={entry.image} alt="" loading="lazy" /> : <div className="tone-image-placeholder">T3K</div>}
                  </div>
                  <div className="tone-body">
                    <div className="tone-title">{entry.title}</div>
                    <div className="tone-meta">
                      <span className="chip">{GEAR_LABELS[entry.gear] ?? entry.gear}</span>
                      <span className="chip format">
                        {FORMAT_LABELS[entry.format] ?? entry.format}
                        {entry.architecture ? ` A${entry.architecture}` : ''}
                      </span>
                      <span className="muted small">{entry.files.length} files</span>
                    </div>
                    <div className="creator">@{entry.username}</div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <>
            {tones.length === 0 && !loading && !listError && (
              <div className="empty">
                {tab === 'search' && !query && !gear && !sort && !creator ? 'Enter a search term.' : 'No tones found.'}
              </div>
            )}
            <div className="grid">
              {tones.map((tone) => (
                <ToneCard
                  key={tone.id}
                  tone={tone}
                  installed={installedByTone.has(tone.id)}
                  onOpen={(t) => openTone(t.id)}
                  footer={tab === 'downloaded' ? <PlaySelect tone={tone} architecture={architecture} /> : undefined}
                />
              ))}
              {(tab === 'trending' || tab === 'latest') && tones.length > 0 && (
                <button className="tone-card discover" onClick={browseTone3000}>
                  <span className="t3k-mark big">T3K</span>
                  <span>Discover more on TONE3000</span>
                </button>
              )}
            </div>
            {loading && <div className="loading">Loading…</div>}
            {!loading && page < totalPages && (
              <div className="load-more">
                <button className="btn" onClick={() => loadPage(page + 1)}>
                  Load more
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {openToneId !== null && (
        <ToneDetail
          key={openToneId}
          toneId={openToneId}
          architecture={architecture}
          installed={installedByTone.get(openToneId)}
          onClose={closeTone}
          onQueued={refreshJobs}
          onOpenRig={() => setRigOpen(true)}
          onOpenPlay={() => {
            closeTone();
            setTab('play');
          }}
          onShowCreator={(username) => {
            closeTone();
            showCreatorTones(username);
          }}
        />
      )}

      <JobsPanel jobs={jobs} onChanged={refreshJobs} />
      <LiveRigPanel open={rigOpen} onClose={() => setRigOpen(false)} />
    </div>
  );
}
