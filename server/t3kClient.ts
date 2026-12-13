import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { RateLimiter } from './rateLimiter.js';
import type { EmbeddedUser, TokenResponse } from './t3kTypes.js';

interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user?: EmbeddedUser;
}

export class T3kError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

export class NotSignedInError extends T3kError {
  constructor() {
    super('Not signed in to TONE3000.', 401);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const REFRESH_MARGIN_MS = 60_000;

/** Holds the device's TONE3000 session and performs all authenticated requests on its behalf. */
export class T3kClient {
  readonly limiter: RateLimiter;
  private tokens: StoredTokens | null = null;
  private refreshing: Promise<void> | null = null;
  private readonly tokenFile: string;

  constructor(readonly config: AppConfig) {
    this.limiter = new RateLimiter(config.requestsPerMinute);
    this.tokenFile = path.join(config.dataDir, 'tokens.json');
    this.loadTokens();
  }

  get signedIn(): boolean {
    return this.tokens !== null;
  }

  get user(): EmbeddedUser | undefined {
    return this.tokens?.user;
  }

  url(apiPath: string): string {
    return `${this.config.t3kBaseUrl}/api/v1/${apiPath.replace(/^\/+/, '')}`;
  }

  private loadTokens(): void {
    try {
      if (fs.existsSync(this.tokenFile)) {
        this.tokens = JSON.parse(fs.readFileSync(this.tokenFile, 'utf8')) as StoredTokens;
      }
    } catch {
      this.tokens = null;
    }
  }

  private saveTokens(): void {
    if (this.tokens === null) {
      fs.rmSync(this.tokenFile, { force: true });
      return;
    }
    fs.writeFileSync(this.tokenFile, JSON.stringify(this.tokens, null, 2), { mode: 0o600 });
  }

  async setTokens(response: TokenResponse): Promise<void> {
    this.tokens = {
      accessToken: response.access_token,
      refreshToken: response.refresh_token,
      expiresAt: Date.now() + response.expires_in * 1000,
    };
    this.saveTokens();
    try {
      const user = await this.getJson<EmbeddedUser>('user');
      if (this.tokens) {
        this.tokens.user = user;
        this.saveTokens();
      }
    } catch (e) {
      console.warn('Unable to fetch TONE3000 user:', (e as Error).message);
    }
  }

  signOut(): void {
    this.tokens = null;
    this.saveTokens();
  }

  /** POST to the OAuth token endpoint. Returns the parsed body; throws T3kError with the OAuth error code on failure. */
  async tokenRequest(fields: Record<string, string>): Promise<TokenResponse> {
    await this.limiter.acquire();
    const response = await fetch(this.url('oauth/token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.config.publishableKey, ...fields }),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const code = typeof body.error === 'string' ? body.error : `HTTP ${response.status}`;
      throw new T3kError(code, response.status, body);
    }
    return body as unknown as TokenResponse;
  }

  private async refresh(): Promise<void> {
    if (!this.tokens) {
      throw new NotSignedInError();
    }
    try {
      const response = await this.tokenRequest({
        grant_type: 'refresh_token',
        refresh_token: this.tokens.refreshToken,
      });
      const user = this.tokens.user;
      this.tokens = {
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        expiresAt: Date.now() + response.expires_in * 1000,
        user,
      };
      this.saveTokens();
    } catch (e) {
      if (e instanceof T3kError && (e.message === 'invalid_grant' || e.status === 401)) {
        this.signOut();
        throw new NotSignedInError();
      }
      throw e;
    }
  }

  async getAccessToken(): Promise<string> {
    if (!this.tokens) {
      throw new NotSignedInError();
    }
    if (Date.now() > this.tokens.expiresAt - REFRESH_MARGIN_MS) {
      this.refreshing ??= this.refresh().finally(() => {
        this.refreshing = null;
      });
      await this.refreshing;
    }
    return this.tokens!.accessToken;
  }

  /**
   * Authenticated, rate-limited fetch against TONE3000. Retries once after a 401 (token refresh)
   * and backs off on 429 using Retry-After.
   */
  async fetch(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
    let refreshedAfter401 = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      const token = await this.getAccessToken();
      await this.limiter.acquire();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const response = await fetch(url, { ...init, headers, signal });

      if (response.status === 401 && !refreshedAfter401 && this.tokens) {
        refreshedAfter401 = true;
        this.tokens.expiresAt = 0;
        continue;
      }
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        await sleep((Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 10) * 1000);
        continue;
      }
      return response;
    }
    throw new T3kError('TONE3000 rate limit exceeded. Try again in a minute.', 429);
  }

  async request(apiPath: string, init: RequestInit = {}): Promise<Response> {
    return this.fetch(this.url(apiPath), init);
  }

  async getJson<T>(apiPath: string): Promise<T> {
    const response = await this.request(apiPath, { headers: { 'Content-Type': 'application/json' } });
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      const message =
        (body as { error?: string; message?: string } | undefined)?.message ??
        (body as { error?: string } | undefined)?.error ??
        `TONE3000 request failed: HTTP ${response.status}`;
      throw new T3kError(message, response.status, body);
    }
    return body as T;
  }
}
