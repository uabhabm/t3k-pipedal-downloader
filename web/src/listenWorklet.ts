/**
 * Play's Listen here: plays the T3K Stream tap's audio, relayed by the server over a WebSocket, in this browser.
 *
 * Each binary message is one tap datagram: a 12-byte little-endian header (u16 magic 0x5433, u8 channels, u8 0,
 * u32 sequence, u32 sample rate) and interleaved int16 frames. Text messages are the server's status.
 */

import type { PlayListenStatus } from './types.ts';

export interface ListenState {
  /** Connecting and filling the buffer, or playing. */
  playing: boolean;
  /** Audio waiting in the buffer: roughly how far this browser is behind the rig, plus the network. */
  bufferedMs: number;
  server: PlayListenStatus | null;
  /** Why the connection dropped; it reconnects by itself. */
  problem: string | null;
}

const RECONNECT_MS = 2_000;

// The AudioWorklet runs in its own scope, so its source is a string loaded from a Blob URL.
const WORKLET_SOURCE = /* js */ `
const START_S = 0.25;   // buffer this much before playing, and again after running dry
const MAX_S = 0.6;      // above this, skip ahead to START_S
const CAPACITY_S = 4;

class T3kListen extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rate = 0;
    this.ring = null;
    this.size = 0;
    this.write = 0;     // frames written, absolute
    this.read = 0;      // frames read, absolute and fractional
    this.playing = false;
    this.reported = 0;
    this.port.onmessage = (e) => this.receive(e.data);
  }

  receive(buffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 12 || view.getUint16(0, true) !== 0x5433) return;
    const channels = view.getUint8(2);
    const rate = view.getUint32(8, true);
    if (rate !== this.rate) {
      this.rate = rate;
      this.size = Math.ceil(rate * CAPACITY_S);
      this.ring = [new Float32Array(this.size), new Float32Array(this.size)];
      this.write = 0;
      this.read = 0;
      this.playing = false;
    }
    const samples = new Int16Array(buffer, 12, ((buffer.byteLength - 12) >> 1) - (((buffer.byteLength - 12) >> 1) % channels));
    const frames = samples.length / channels;
    if (this.write - this.read + frames > this.size) return;
    const [l, r] = this.ring;
    for (let i = 0; i < frames; i++) {
      const at = (this.write + i) % this.size;
      l[at] = samples[i * channels] / 32768;
      r[at] = samples[i * channels + (channels > 1 ? 1 : 0)] / 32768;
    }
    this.write += frames;
  }

  process(_inputs, outputs) {
    const [outL, outR] = outputs[0];
    const n = outL.length;
    const buffered = this.write - this.read;
    if (this.rate) {
      if (!this.playing && buffered >= START_S * this.rate) this.playing = true;
      if (buffered > MAX_S * this.rate) this.read = this.write - START_S * this.rate;
    }
    if (!this.playing) {
      outL.fill(0);
      outR.fill(0);
    } else {
      // Stream frames per output frame, nudged by up to 0.3 % towards START_S: the rig's and this device's clocks drift.
      const error = (this.write - this.read) / (START_S * this.rate) - 1;
      const step = (this.rate / sampleRate) * (1 + Math.max(-0.003, Math.min(0.003, error * 0.003)));
      const [l, r] = this.ring;
      for (let i = 0; i < n; i++) {
        if (this.read + 1 >= this.write) {
          // Ran dry: silence, and buffer again before playing.
          outL.fill(0, i);
          outR.fill(0, i);
          this.playing = false;
          break;
        }
        const whole = Math.floor(this.read);
        const frac = this.read - whole;
        const a = whole % this.size;
        const b = (whole + 1) % this.size;
        outL[i] = l[a] + (l[b] - l[a]) * frac;
        outR[i] = r[a] + (r[b] - r[a]) * frac;
        this.read += step;
      }
    }
    if (currentTime - this.reported > 0.5) {
      this.reported = currentTime;
      this.port.postMessage({ playing: this.playing, bufferedMs: this.rate ? ((this.write - this.read) / this.rate) * 1000 : 0 });
    }
    return true;
  }
}

registerProcessor('t3k-listen', T3kListen);
`;

/** A browser listening to the Play rig. Create it in a click handler: browsers only start audio after a gesture. */
export class ListenSession {
  private readonly context: AudioContext;
  private readonly gain: GainNode;
  private node: AudioWorkletNode | null = null;
  private socket: WebSocket | null = null;
  private retry: number | undefined;
  private closed = false;
  private state: ListenState = { playing: false, bufferedMs: 0, server: null, problem: null };

  constructor(
    volume: number,
    private readonly onState: (state: ListenState) => void,
    private readonly onFail: (message: string) => void,
  ) {
    this.context = new AudioContext({ latencyHint: 'playback' });
    this.gain = this.context.createGain();
    this.gain.gain.value = volume;
    this.gain.connect(this.context.destination);
    void this.context.resume();
    void this.start();
  }

  setVolume(volume: number): void {
    this.gain.gain.setTargetAtTime(volume, this.context.currentTime, 0.02);
  }

  stop(): void {
    this.closed = true;
    window.clearTimeout(this.retry);
    // 1000 tells the server this was deliberate, so it unmutes the rig's speaker at once.
    this.socket?.close(1000);
    this.node?.disconnect();
    void this.context.close();
  }

  private async start(): Promise<void> {
    if (!this.context.audioWorklet) {
      this.onFail('Listen here needs the app over HTTPS (or on localhost): browsers only play streamed audio in a secure page.');
      this.stop();
      return;
    }
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
    try {
      await this.context.audioWorklet.addModule(url);
    } catch (e) {
      this.onFail(`This browser can't play the stream: ${(e as Error).message}`);
      this.stop();
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    if (this.closed) return;
    this.node = new AudioWorkletNode(this.context, 't3k-listen', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.onmessage = (e: MessageEvent<{ playing: boolean; bufferedMs: number }>) => this.update(e.data);
    this.node.connect(this.gain);
    this.connect();
  }

  private connect(): void {
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/play/listen`);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => this.update({ problem: null });
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') this.update({ server: JSON.parse(event.data) as PlayListenStatus });
      else this.node?.port.postMessage(event.data, [event.data as ArrayBuffer]);
    };
    socket.onclose = (event) => {
      if (this.closed) return;
      this.update({ playing: false, problem: event.reason || 'Lost the connection to the server; reconnecting…' });
      this.retry = window.setTimeout(() => this.connect(), RECONNECT_MS);
    };
    this.socket = socket;
  }

  private update(change: Partial<ListenState>): void {
    this.state = { ...this.state, ...change };
    if (!this.closed) this.onState(this.state);
  }
}
