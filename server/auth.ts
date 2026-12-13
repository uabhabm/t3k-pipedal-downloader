import crypto from 'node:crypto';
import { T3kClient, T3kError } from './t3kClient.js';

export type DeviceFlowState =
  | { status: 'idle' }
  | {
      status: 'pending';
      userCode: string;
      verificationUri: string;
      verificationUriComplete: string;
      expiresAt: number;
    }
  | { status: 'approved' }
  | { status: 'error'; error: string };

interface PendingPkce {
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

const PKCE_TTL_MS = 15 * 60_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function base64url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class AuthManager {
  private device: DeviceFlowState = { status: 'idle' };
  private deviceGeneration = 0;
  private pendingPkce = new Map<string, PendingPkce>();

  constructor(private readonly client: T3kClient) {}

  get deviceState(): DeviceFlowState {
    if (this.device.status === 'pending' && Date.now() > this.device.expiresAt) {
      this.device = { status: 'error', error: 'The sign-in code expired. Start again.' };
    }
    return this.device;
  }

  /** OAuth 2.0 Device Authorization Grant (RFC 8628): the user enters a code at tone3000.com/activate. */
  async startDeviceFlow(): Promise<DeviceFlowState> {
    const generation = ++this.deviceGeneration;
    await this.client.limiter.acquire();
    const response = await fetch(this.client.url('oauth/device_authorization'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.client.config.publishableKey }),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new T3kError(
        `Device authorization failed: ${String(body.error_description ?? body.error ?? response.status)}`,
        response.status,
      );
    }
    const deviceCode = String(body.device_code);
    const interval = Number(body.interval ?? 5);
    this.device = {
      status: 'pending',
      userCode: String(body.user_code),
      verificationUri: String(body.verification_uri),
      verificationUriComplete: String(body.verification_uri_complete ?? body.verification_uri),
      expiresAt: Date.now() + Number(body.expires_in ?? 600) * 1000,
    };
    void this.pollDeviceToken(generation, deviceCode, interval);
    return this.device;
  }

  cancelDeviceFlow(): void {
    this.deviceGeneration++;
    this.device = { status: 'idle' };
  }

  private async pollDeviceToken(generation: number, deviceCode: string, intervalSeconds: number): Promise<void> {
    let wait = intervalSeconds;
    while (generation === this.deviceGeneration && this.deviceState.status === 'pending') {
      await sleep(wait * 1000);
      if (generation !== this.deviceGeneration) {
        return;
      }
      try {
        const tokens = await this.client.tokenRequest({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code: deviceCode,
        });
        await this.client.setTokens(tokens);
        this.device = { status: 'approved' };
        return;
      } catch (e) {
        const code = e instanceof T3kError ? e.message : String(e);
        switch (code) {
          case 'authorization_pending':
            continue;
          case 'slow_down':
            wait += 5;
            continue;
          case 'access_denied':
            this.device = { status: 'error', error: 'Sign-in was declined.' };
            return;
          case 'expired_token':
            this.device = { status: 'error', error: 'The sign-in code expired. Start again.' };
            return;
          default:
            this.device = { status: 'error', error: `Sign-in failed: ${code}` };
            return;
        }
      }
    }
  }

  /**
   * Builds a TONE3000 authorize URL for the redirect flow. With prompt=select_tone the user browses
   * the full TONE3000 catalog and the callback returns the selected tone_id.
   */
  createAuthorizeUrl(redirectUri: string, options: { selectTone: boolean; format?: string; architecture?: string }): string {
    this.prunePkce();
    const codeVerifier = base64url(crypto.randomBytes(48));
    const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = base64url(crypto.randomBytes(24));
    this.pendingPkce.set(state, { codeVerifier, redirectUri, createdAt: Date.now() });

    const params = new URLSearchParams({
      client_id: this.client.config.publishableKey,
      redirect_uri: redirectUri,
      response_type: 'code',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      menubar: 'true',
    });
    if (options.selectTone) {
      params.set('prompt', 'select_tone');
      params.set('preview', 'true');
      if (options.format) params.set('format', options.format);
      if (options.architecture && options.format === 'nam') params.set('architecture', options.architecture);
    }
    return `${this.client.url('oauth/authorize')}?${params}`;
  }

  /** Completes the redirect flow. Returns the selected tone id, if any. */
  async handleCallback(query: Record<string, unknown>): Promise<{ toneId?: number; canceled: boolean }> {
    const state = typeof query.state === 'string' ? query.state : '';
    const pending = this.pendingPkce.get(state);
    if (!pending) {
      throw new Error('Unknown or expired sign-in request (state mismatch). Please try again.');
    }
    this.pendingPkce.delete(state);
    if (typeof query.error === 'string') {
      throw new Error(`TONE3000 returned an error: ${query.error}`);
    }
    const canceled = query.canceled === 'true';
    if (typeof query.code === 'string') {
      const tokens = await this.client.tokenRequest({
        grant_type: 'authorization_code',
        code: query.code,
        code_verifier: pending.codeVerifier,
        redirect_uri: pending.redirectUri,
      });
      await this.client.setTokens(tokens);
    } else if (!canceled) {
      throw new Error('TONE3000 did not return an authorization code.');
    }
    const toneId = typeof query.tone_id === 'string' ? Number(query.tone_id) : undefined;
    return { toneId: toneId !== undefined && Number.isFinite(toneId) ? toneId : undefined, canceled };
  }

  private prunePkce(): void {
    const now = Date.now();
    for (const [state, pending] of this.pendingPkce) {
      if (now - pending.createdAt > PKCE_TTL_MS) {
        this.pendingPkce.delete(state);
      }
    }
  }
}
