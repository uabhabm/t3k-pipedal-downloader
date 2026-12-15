import type {
  Architecture,
  AudioSearchExample,
  DeviceState,
  Format,
  Job,
  LibraryEntry,
  Model,
  Paginated,
  PiPedalStatus,
  PublicUser,
  SimilarModel,
  Status,
  Tone,
} from './types.ts';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  if (response.status === 204) {
    return undefined as T;
  }
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = (body as { error?: string; message?: string } | undefined)?.error ?? `HTTP ${response.status}`;
    throw new ApiError(message, response.status);
  }
  return body as T;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export type ListKind = 'trending' | 'latest' | 'favorited' | 'downloaded' | 'created' | 'search';

export interface ListOptions {
  page: number;
  format: Format;
  architecture: Architecture;
  gear?: string;
  query?: string;
  sort?: string;
  /** A username; only search uses it. */
  creator?: string;
}

export type UsersSort = 'tones' | 'downloads' | 'favorites' | 'models';

export const api = {
  status: () => call<Status>('/api/status'),

  startDeviceSignIn: () => call<DeviceState>('/api/auth/device', { method: 'POST' }),
  deviceSignInState: () => call<DeviceState>('/api/auth/device'),
  cancelDeviceSignIn: () => call<void>('/api/auth/device', { method: 'DELETE' }),
  authorizeUrl: (options: { selectTone: boolean; format?: Format; architecture?: Architecture }) =>
    call<{ url: string; redirectUri: string }>('/api/auth/authorize-url', { method: 'POST', body: JSON.stringify(options) }),
  logout: () => call<void>('/api/auth/logout', { method: 'POST' }),

  async listTones(kind: ListKind, options: ListOptions): Promise<Paginated<Tone>> {
    if (kind === 'trending' || kind === 'latest') {
      const result = await call<{ data: Tone[] }>(
        `/api/t3k/tones/${kind}${query({ gear: kind === 'trending' ? options.gear : undefined })}`,
      );
      const data = result.data.filter((t) => (t.format ?? t.platform) === options.format);
      return { data, page: 1, page_size: data.length, total: data.length, total_pages: 1 };
    }
    if (kind === 'search') {
      return call<Paginated<Tone>>(
        `/api/t3k/tones/search${query({
          query: options.query,
          page: options.page,
          page_size: 24,
          sort: options.sort,
          gears: options.gear,
          creators: options.creator,
          format: options.format,
          architecture: options.format === 'nam' ? options.architecture : undefined,
        })}`,
      );
    }
    return call<Paginated<Tone>>(
      `/api/t3k/tones/${kind}${query({ page: options.page, page_size: 24, gear: options.gear, query: options.query })}`,
    );
  },

  /** TONE3000 returns at most 10 creators per page. */
  users: (options: { query?: string; sort: UsersSort; page: number }) =>
    call<Paginated<PublicUser>>(`/api/t3k/users${query({ query: options.query, sort: options.sort, page: options.page, page_size: 10 })}`),

  tone: (id: number, architecture: Architecture) => call<Tone>(`/api/t3k/tones/${id}${query({ architecture })}`),

  async models(toneId: number, architecture: Architecture | undefined): Promise<Model[]> {
    const models: Model[] = [];
    for (let page = 1; ; page++) {
      const result = await call<Paginated<Model>>(
        `/api/t3k/models${query({ tone_id: toneId, page, page_size: 300, architecture })}`,
      );
      models.push(...result.data);
      if (page >= result.total_pages || result.data.length === 0) return models;
    }
  },

  setFavorite: (toneId: number, favorite: boolean) =>
    call<unknown>(`/api/t3k/tones/${toneId}/favorite`, { method: favorite ? 'PUT' : 'DELETE' }),

  jobs: () => call<Job[]>('/api/jobs'),
  download: (toneId: number, modelIds: number[] | undefined, architecture: Architecture) =>
    call<Job>('/api/jobs', { method: 'POST', body: JSON.stringify({ toneId, modelIds, architecture }) }),
  cancelJob: (id: string) => call<void>(`/api/jobs/${id}`, { method: 'DELETE' }),
  clearJobs: () => call<void>('/api/jobs', { method: 'DELETE' }),
  library: () => call<LibraryEntry[]>('/api/library'),
  installedIrs: () => call<{ name: string; path: string }[]>('/api/irs'),
  pipedal: () => call<PiPedalStatus>('/api/pipedal'),
  playOnPiPedal: (modelId: number, toneId: number, toneTitle: string, gear: string, sample?: string) =>
    call<PiPedalStatus>('/api/pipedal/preview', {
      method: 'POST',
      body: JSON.stringify({ modelId, toneId, toneTitle, gear, sample }),
    }),
  stopPiPedalPreview: () => call<PiPedalStatus>('/api/pipedal/preview', { method: 'DELETE' }),
  playPiPedalSample: (sample: string) =>
    call<PiPedalStatus>('/api/pipedal/sample', { method: 'POST', body: JSON.stringify({ sample }) }),
  stopPiPedalSample: () => call<PiPedalStatus>('/api/pipedal/sample', { method: 'DELETE' }),
  /** Returns PiPedal's status after a commit; previews return none. */
  setPiPedalControl: async (symbol: string, value: number, commit: boolean) => {
    const result = await call<PiPedalStatus | { ok: true }>('/api/pipedal/control', {
      method: 'POST',
      body: JSON.stringify({ symbol, value, commit }),
    });
    return 'reachable' in result ? result : null;
  },

  audioSearchExamples: () => call<AudioSearchExample[]>('/api/audio-search/examples'),
  embedAudio: (wav: Blob) =>
    call<{ embedding: number[]; seconds: number }>('/api/audio-search/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wav,
    }),
  similarModels: (embedding: number[], options: { gear?: string; popularOnly: boolean; creator?: string }) =>
    call<SimilarModel[]>('/api/audio-search/similar', {
      method: 'POST',
      body: JSON.stringify({
        embedding,
        gear: options.gear ? [options.gear] : undefined,
        creators: options.creator ? [options.creator] : undefined,
        popularOnly: options.popularOnly,
        limit: 25,
      }),
    }),
};

export const exampleAudioUrl = (key: string) => `/api/audio-search/examples/${encodeURIComponent(key)}/audio`;

export const modelFileUrl = (modelId: number) => `/api/models/${modelId}/file`;
export const installedIrUrl = (relativePath: string) => `/api/irs/file?path=${encodeURIComponent(relativePath)}`;
