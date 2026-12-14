import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type UsersSort } from '../api.ts';
import { displayName, type PublicUser } from '../types.ts';

const SORTS: { id: UsersSort; label: string }[] = [
  { id: 'tones', label: 'Most tones' },
  { id: 'downloads', label: 'Most downloads' },
  { id: 'favorites', label: 'Most favorites' },
  { id: 'models', label: 'Most models' },
];
const SORT_KEY = 't3k.creatorSort';

interface Props {
  visible: boolean;
  onShowTones: (username: string) => void;
  onSearchBySound: (username: string) => void;
}

const count = (n: number) => n.toLocaleString('en', { notation: 'compact', maximumFractionDigits: 1 });

/** TONE3000 creators with public content, searchable by username, each a shortcut to their tones. */
export function Creators({ visible, onShowTones, onSearchBySound }: Props) {
  const [sort, setSort] = useState<UsersSort>(() => {
    const saved = localStorage.getItem(SORT_KEY);
    return SORTS.some((s) => s.id === saved) ? (saved as UsersSort) : 'tones';
  });
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (pageNumber: number) => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const result = await api.users({ query, sort, page: pageNumber });
        if (id !== requestId.current) return;
        setUsers((prev) => (pageNumber === 1 || !prev ? result.data : [...prev, ...result.data]));
        setPage(pageNumber);
        setTotalPages(result.total_pages);
      } catch (e) {
        if (id === requestId.current) setError((e as Error).message);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [query, sort],
  );

  const loaded = useRef('');
  useEffect(() => {
    const key = `${sort}|${query}`;
    if (!visible || loaded.current === key) return;
    loaded.current = key;
    setUsers(null);
    void load(1);
  }, [visible, sort, query, load]);

  return (
    <section className="creators" hidden={!visible} aria-label="Creators">
      <div className="creator-filters">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(searchText.trim());
          }}
        >
          <input
            type="search"
            placeholder="Search creators by username…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <button className="btn" type="submit">
            Search
          </button>
        </form>
        <select
          value={sort}
          onChange={(e) => {
            const next = e.target.value as UsersSort;
            localStorage.setItem(SORT_KEY, next);
            setSort(next);
          }}
          aria-label="Sort creators"
        >
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {error && <div className="alert">{error}</div>}
      {users?.length === 0 && !loading && !error && (
        <div className="empty">{query ? `No creators matching "${query}".` : 'No creators found.'}</div>
      )}

      <ul className="creator-list">
        {users?.map((user) => (
          <li key={user.id} className="creator-card">
            {user.avatar_url ? <img className="avatar big" src={user.avatar_url} alt="" loading="lazy" /> : <span className="avatar big placeholder" />}
            <div className="creator-card-body">
              <div className="creator-name">
                <a href={user.url} target="_blank" rel="noreferrer">
                  {displayName(user)}
                </a>
                {user.is_verified && (
                  <span className="verified" title="Verified creator">
                    ✔
                  </span>
                )}
                {user.display_name && <span className="muted small">@{user.username}</span>}
              </div>
              <div className="creator-stats muted small">
                <span className={sort === 'tones' ? 'sorted' : ''}>{count(user.tones_count)} tones</span>
                <span className={sort === 'models' ? 'sorted' : ''}>{count(user.models_count)} models</span>
                <span className={sort === 'downloads' ? 'sorted' : ''}>{count(user.downloads_count)} downloads</span>
                <span className={sort === 'favorites' ? 'sorted' : ''}>{count(user.favorites_count)} favorites</span>
              </div>
              {user.bio && <div className="creator-bio small">{user.bio}</div>}
            </div>
            <div className="creator-actions">
              <button className="btn small" onClick={() => onShowTones(user.username)}>
                Tones
              </button>
              <button
                className="btn small"
                onClick={() => onSearchBySound(user.username)}
                title="Search by sound among this creator's captures only"
              >
                Search by sound
              </button>
            </div>
          </li>
        ))}
      </ul>

      {loading && <div className="loading">Loading…</div>}
      {!loading && users && page < totalPages && (
        <div className="load-more">
          <button className="btn" onClick={() => void load(page + 1)}>
            Load more
          </button>
        </div>
      )}
    </section>
  );
}
