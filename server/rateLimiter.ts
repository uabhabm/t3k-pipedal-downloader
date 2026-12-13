const WINDOW_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sliding-window limiter shared by every request this server makes to TONE3000. */
export class RateLimiter {
  private timestamps: number[] = [];

  constructor(private readonly maxPerWindow: number) {}

  async acquire(): Promise<void> {
    for (;;) {
      const now = Date.now();
      while (this.timestamps.length > 0 && this.timestamps[0] + WINDOW_MS <= now) {
        this.timestamps.shift();
      }
      if (this.timestamps.length < this.maxPerWindow) {
        this.timestamps.push(now);
        return;
      }
      await sleep(this.timestamps[0] + WINDOW_MS - now + 10);
    }
  }
}
