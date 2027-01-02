import dgram from 'node:dgram';
import type { WebSocket } from 'ws';
import type { AppConfig } from './config.js';
import type { PiPedalPreview } from './pipedal.js';

/** Datagrams from the T3K Stream tap (lv2/t3k-stream-tap) start with this little-endian magic number. */
const TAP_MAGIC = 0x5433;
/** How long the rig's speaker stays muted after the last listener drops, in case it reconnects. */
const GRACE_MS = 10_000;
const CHECK_MS = 2_000;
/** Without audio for this long while someone listens, the tap is turned on again: a pedalboard reload turns it off. */
const SILENT_MS = 2_500;
/** About 1.3 s of audio queued for a slow browser; more is dropped, and its player fills the gap. */
const MAX_BUFFERED = 256 * 1024;

export interface ListenStatus {
  listeners: number;
  /** The Play rig's output (the USB speaker) is muted while browsers listen. */
  muted: boolean;
  error: string | null;
}

/**
 * Play's Listen here: relays the Stream tap's UDP audio to browsers over WebSockets, and turns the tap on (muting the
 * rig's speaker) while anyone listens.
 */
export class PlayListener {
  private readonly clients = new Set<WebSocket>();
  private udp: dgram.Socket | null = null;
  private lastPacket = 0;
  private lastApplied = 0;
  /** Whether the tap is on; unknown (null) at start, so a tap left on by a crash is turned off. */
  private on: boolean | null = null;
  private busy = false;
  private grace: NodeJS.Timeout | null = null;
  private error: string | null = null;
  private udpError: string | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly pipedal: PiPedalPreview,
  ) {}

  start(): void {
    const udp = dgram.createSocket('udp4');
    udp.on('message', (packet) => this.forward(packet));
    udp.on('error', (e) => {
      this.udp = null;
      udp.close();
      this.udpError = `Listen here can't receive on UDP port ${this.config.listenPort}: ${e.message}`;
      for (const ws of this.clients) ws.close(1011, this.udpError.slice(0, 120));
      this.clients.clear();
    });
    udp.bind(this.config.listenPort, '127.0.0.1');
    this.udp = udp;
    setInterval(() => void this.check(), CHECK_MS).unref();
  }

  status(): ListenStatus {
    return { listeners: this.clients.size, muted: this.on === true, error: this.udpError ?? (this.wanted ? this.error : null) };
  }

  add(ws: WebSocket): void {
    if (!this.udp) {
      ws.close(1011, (this.udpError ?? 'Listen here is unavailable.').slice(0, 120));
      return;
    }
    if (this.grace) clearTimeout(this.grace);
    this.grace = null;
    this.clients.add(ws);
    ws.on('close', (code) => this.remove(ws, code === 1000));
    ws.on('error', () => ws.terminate());
    this.send(ws);
    void this.check();
  }

  /** Stops every listener at once and unmutes the speaker. */
  async stop(): Promise<void> {
    for (const ws of this.clients) ws.close(1000, 'Stopped');
    this.clients.clear();
    if (this.grace) clearTimeout(this.grace);
    this.grace = null;
    await this.check();
  }

  private get wanted(): boolean {
    return this.clients.size > 0 || this.grace !== null;
  }

  /** A deliberate Stop unmutes at once; a dropped connection waits GRACE_MS for the browser to come back. */
  private remove(ws: WebSocket, deliberate: boolean): void {
    if (!this.clients.delete(ws) || this.clients.size > 0) return;
    if (!deliberate) {
      this.grace = setTimeout(() => {
        this.grace = null;
        void this.check();
      }, GRACE_MS);
    }
    this.broadcast();
    void this.check();
  }

  private forward(packet: Buffer): void {
    if (packet.length < 12 || packet.readUInt16LE(0) !== TAP_MAGIC) return;
    this.lastPacket = Date.now();
    for (const ws of this.clients) {
      if (ws.readyState === ws.OPEN && ws.bufferedAmount < MAX_BUFFERED) ws.send(packet);
    }
  }

  /** Brings the tap in line with whether anyone listens, and turns it on again when its audio stops arriving. */
  private async check(): Promise<void> {
    if (this.busy) return;
    const now = Date.now();
    const want = this.wanted;
    const silent = now - Math.max(this.lastPacket, this.lastApplied) > SILENT_MS;
    if (want === this.on && !(want && silent)) {
      if (!want) this.error = null;
      return;
    }
    this.busy = true;
    this.lastApplied = now;
    try {
      const result = await this.pipedal.setStreamTap(want, this.config.listenPort);
      this.on = result === 'on';
      this.error =
        result === 'no-play'
          ? want
            ? "PiPedal isn't on the Play preset. Press Open Play, and listening starts."
            : null
          : result === 'no-plugin'
            ? 'PiPedal has no T3K Stream tap plugin. Run deploy/install.sh again to build and install it.'
            : null;
    } catch (e) {
      this.error = `PiPedal: ${(e as Error).message}`;
    } finally {
      this.busy = false;
    }
    this.broadcast();
  }

  private broadcast(): void {
    for (const ws of this.clients) this.send(ws);
  }

  private send(ws: WebSocket): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(this.status()));
  }
}
