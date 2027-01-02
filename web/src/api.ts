import type {
  Architecture,
  AudioSearchExample,
  BackingLibraryInfo,
  BackingMidiAction,
  BackingSearchResult,
  BackingTrack,
  BackingTransport,
  CuratedLibraryInfo,
  DeviceState,
  Format,
  GuitarInfoChange,
  GuitarTracks,
  Job,
  LibraryEntry,
  Model,
  MyTone,
  Paginated,
  PiPedalStatus,
  PipedalPreset,
  PlayListenStatus,
  PlayStatus,
  PublicUser,
  RecordMidiAction,
  RecordMixTarget,
  RecordStatus,
  SimilarModel,
  Status,
  Tone,
  ToneBankLibraryInfo,
  ToneBankPresetDetail,
  ToneGridGearInfo,
} from './types.ts';

const post = <T>(url: string, body?: unknown) => call<T>(url, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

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
  playCuratedOnPiPedal: (modelId: string, sample?: string) =>
    call<PiPedalStatus>('/api/pipedal/curated', { method: 'POST', body: JSON.stringify({ modelId, sample }) }),
  curated: () => call<CuratedLibraryInfo>('/api/curated'),
  tonebank: () => call<ToneBankLibraryInfo>('/api/tonebank'),
  tonebankPreset: (id: string) => call<ToneBankPresetDetail>(`/api/tonebank/${encodeURIComponent(id)}`),
  installCurated: (modelIds: string[]) =>
    call<{ folders: string[]; files: number }>('/api/curated/install', { method: 'POST', body: JSON.stringify({ modelIds }) }),
  backing: () => call<BackingLibraryInfo>('/api/backing'),
  addBacking: (url: string, start: string, end: string, song?: string) =>
    call<BackingTrack>('/api/backing', { method: 'POST', body: JSON.stringify({ url, start, end, song }) }),
  searchBacking: (query: string) => call<BackingSearchResult[]>(`/api/backing/search?q=${encodeURIComponent(query)}`),
  updateBacking: (id: string, changes: { title?: string; start?: string; end?: string; song?: string }) =>
    call<BackingTrack>(`/api/backing/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  deleteBacking: (id: string) => call<{ ok: true }>(`/api/backing/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  retryBacking: (id: string) => call<BackingTrack>(`/api/backing/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  playBackingOnPiPedal: (trackId: string) =>
    call<PiPedalStatus>('/api/pipedal/backing', { method: 'POST', body: JSON.stringify({ trackId }) }),
  backingTransport: (action: BackingTransport, position?: number) =>
    call<PiPedalStatus>('/api/pipedal/backing/transport', { method: 'POST', body: JSON.stringify({ action, position }) }),
  learnBackingMidi: (action: BackingMidiAction) => call<PiPedalStatus>(`/api/pipedal/backing/midi/${action}`, { method: 'POST' }),
  clearBackingMidi: (action: BackingMidiAction) => call<PiPedalStatus>(`/api/pipedal/backing/midi/${action}`, { method: 'DELETE' }),
  setPiPedalControl: async (symbol: string, value: number, commit: boolean, target: 'nam' | 'backing' = 'nam') => {
    const result = await call<PiPedalStatus | { ok: true }>('/api/pipedal/control', {
      method: 'POST',
      body: JSON.stringify({ target, symbol, value, commit }),
    });
    return 'reachable' in result ? result : null;
  },

  play: () => call<PlayStatus>('/api/play'),
  playGear: () => call<ToneGridGearInfo>('/api/play/gear'),
  openPlay: () => post<PlayStatus>('/api/play/open'),
  /** Stops every browser's Listen here and unmutes the rig's speaker. */
  stopListening: () => post<PlayListenStatus>('/api/play/listen/stop'),
  addPlayStage: (role: 'pre' | 'post', spec: { capture: string } | { uri: string }) => post<PlayStatus>('/api/play/stages', { role, ...spec }),
  removePlayStage: (id: number) => call<PlayStatus>(`/api/play/stages/${id}`, { method: 'DELETE' }),
  movePlayStage: (id: number, by: -1 | 1) => post<PlayStatus>(`/api/play/stages/${id}/move`, { by }),
  setPlayStageEnabled: (id: number, enabled: boolean) => post<PlayStatus>(`/api/play/stages/${id}/enabled`, { enabled }),
  /** Returns the Play status after a commit; previews return none. */
  setPlayControl: async (id: number, symbol: string, value: number, commit: boolean) => {
    const result = await post<PlayStatus | { ok: true }>(`/api/play/stages/${id}/control`, { symbol, value, commit });
    return 'reachable' in result ? result : null;
  },
  setPlayCapture: (id: number, captureId: string) => post<PlayStatus>(`/api/play/stages/${id}/capture`, { captureId }),
  setPlayVariant: (id: number, value: string) => post<PlayStatus>(`/api/play/stages/${id}/variant`, { value }),
  setPlayFile: (id: number, property: string, value: string) => post<PlayStatus>(`/api/play/stages/${id}/file`, { property, value }),
  playToneBank: (presetId: string, sample?: string) => post<PlayStatus>('/api/play/tonebank', { presetId, sample }),
  savePlayPreset: (name: string) => post<PlayStatus>('/api/play/save', { name }),
  setPlayAmp: (modelId: string) => post<PlayStatus>('/api/play/amp', { modelId }),
  setPlayCabinetIr: (irId: string) => post<PlayStatus>('/api/play/cab-ir', { irId }),
  /** An IR becomes the Play cabinet, a pedal capture the first pedal, any other capture the amp. */
  useInPlay: (modelId: number, toneId: number, toneTitle: string, gear: string) =>
    post<PlayStatus>('/api/play/tone-model', { modelId, toneId, toneTitle, gear }),
  myTones: () => call<MyTone[]>('/api/play/tones'),
  loadMyTone: (id: string) => post<PlayStatus>(`/api/play/tones/${encodeURIComponent(id)}/load`, {}),
  removeMyTone: (id: string) => call<MyTone[]>(`/api/play/tones/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  pipedalPresets: () => call<PipedalPreset[]>('/api/play/presets'),
  loadPipedalPreset: (instanceId: number) => post<PiPedalStatus>(`/api/play/presets/${instanceId}/load`, {}),
  addGuitar: (image: Blob) => call<PlayStatus>('/api/play/guitars', { method: 'POST', body: image, headers: { 'Content-Type': image.type } }),
  setOwnCabinet: (title: string, subtitle: string) =>
    call<PlayStatus>('/api/play/cabinet', { method: 'PUT', body: JSON.stringify({ title, subtitle }) }),
  setOwnCabinetImage: (image: Blob) =>
    call<PlayStatus>('/api/play/cabinet/image', { method: 'PUT', body: image, headers: { 'Content-Type': image.type } }),
  removeOwnCabinet: () => call<PlayStatus>('/api/play/cabinet', { method: 'DELETE' }),
  selectGuitar: (id: string) => post<PlayStatus>(`/api/play/guitars/${encodeURIComponent(id)}/select`, {}),
  removeGuitar: (id: string) => call<PlayStatus>(`/api/play/guitars/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setGuitarInfo: (id: string, info: GuitarInfoChange) =>
    call<PlayStatus>(`/api/play/guitars/${encodeURIComponent(id)}/info`, { method: 'PUT', body: JSON.stringify(info) }),
  removeGuitarRecording: (id: string, pickup: string) =>
    call<PlayStatus>(`/api/play/guitars/${encodeURIComponent(id)}/pickups/${encodeURIComponent(pickup)}`, { method: 'DELETE' }),
  startGuitarRecording: (guitarId: string, pickup: string) => post<PlayStatus>('/api/play/guitar-recording', { guitarId, pickup }),
  stopGuitarRecording: () => post<PlayStatus>('/api/play/guitar-recording/stop', {}),
  guitarTracks: () => call<GuitarTracks[]>('/api/play/guitar-tracks'),

  record: () => call<RecordStatus>('/api/record'),
  startRecording: (trackId: string) => call<RecordStatus>('/api/record/session', { method: 'POST', body: JSON.stringify({ trackId }) }),
  openRecording: () => call<RecordStatus>('/api/record/open', { method: 'POST' }),
  closeRecording: () => call<RecordStatus>('/api/record/close', { method: 'POST' }),
  recordPlayPause: () => call<RecordStatus>('/api/record/play', { method: 'POST' }),
  recordToggle: () => call<RecordStatus>('/api/record/record', { method: 'POST' }),
  /** Arms Guitar 1 or 2, or the other one without `guitar`. */
  recordGuitar: (guitar?: 1 | 2) => call<RecordStatus>('/api/record/guitar', { method: 'POST', body: JSON.stringify({ guitar }) }),
  recordCursor: (position: number) => call<RecordStatus>('/api/record/cursor', { method: 'POST', body: JSON.stringify({ position }) }),
  /** `boardId` is "play" for the Play rig, or a saved pedalboard's id. */
  recordBoard: (guitar: 1 | 2, boardId: string) =>
    call<RecordStatus>('/api/record/board', { method: 'POST', body: JSON.stringify({ guitar, boardId }) }),
  recordMix: async (target: RecordMixTarget, change: { level?: number; muted?: boolean }, commit: boolean) => {
    const result = await call<RecordStatus | { ok: true }>('/api/record/mix', {
      method: 'POST',
      body: JSON.stringify({ target, ...change, commit }),
    });
    return 'reachable' in result ? result : null;
  },
  recordNam: async (symbol: string, value: number, commit: boolean) => {
    const result = await call<RecordStatus | { ok: true }>('/api/record/nam', { method: 'POST', body: JSON.stringify({ symbol, value, commit }) });
    return 'reachable' in result ? result : null;
  },
  recordUndo: (guitar: 1 | 2) => call<RecordStatus>(`/api/record/guitars/${guitar}/undo`, { method: 'POST' }),
  recordClear: (guitar: 1 | 2) => call<RecordStatus>(`/api/record/guitars/${guitar}/clear`, { method: 'POST' }),
  recordSettings: (settings: { latencyMs?: number | null; returnToCursor?: boolean }) =>
    call<RecordStatus>('/api/record/settings', { method: 'POST', body: JSON.stringify(settings) }),
  learnRecordMidi: (action: RecordMidiAction) => call<RecordStatus>(`/api/record/midi/${action}`, { method: 'POST' }),
  clearRecordMidi: (action: RecordMidiAction) => call<RecordStatus>(`/api/record/midi/${action}`, { method: 'DELETE' }),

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
export const backingThumbnailUrl = (id: string) => `/api/backing/${encodeURIComponent(id)}/thumbnail`;
export const backingAudioUrl = (id: string) => `/api/backing/${encodeURIComponent(id)}/audio`;
export const recordDryUrl = (guitar: 1 | 2) => `/api/record/guitars/${guitar}/dry`;
export const curatedModelUrl = (modelId: string) => `/api/curated/models/${encodeURIComponent(modelId)}/file`;
export const curatedThumbnailUrl = (ampId: string) => `/api/curated/amps/${encodeURIComponent(ampId)}/thumbnail`;
export const installedIrUrl = (relativePath: string) => `/api/irs/file?path=${encodeURIComponent(relativePath)}`;
