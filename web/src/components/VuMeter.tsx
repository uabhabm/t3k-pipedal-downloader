import { useEffect, useRef, useState } from 'react';

// The scale, colours and peak telltale of PiPedal's VuMeter (Copyright Robin E.R. Davies, MIT licence).
const MIN_DB = -35;
const MAX_DB = 6;
const YELLOW_DB = -12;
const BAR_HEIGHT = 106;
const HOLD_MS = 2000;
const FALL_DB_PER_MS = -20 / 1000;

/** A meter's peak levels since the last update, linear (1 is full scale). */
export interface MeterLevel {
  stereo: boolean;
  l: number;
  r: number;
}

/** Live levels by meter id ('in' or 'out'); a listener gets every update for its id. */
export interface MeterFeed {
  listen(id: string, listener: (level: MeterLevel) => void): () => void;
}

const toDb = (value: number) => (value === 0 ? -96 : 20 * Math.log10(Math.abs(value)));
const toY = (db: number) => BAR_HEIGHT - ((Math.min(Math.max(db, MIN_DB), MAX_DB) - MIN_DB) / (MAX_DB - MIN_DB)) * BAR_HEIGHT;
const Y_ZERO = toY(0);
const Y_YELLOW = toY(YELLOW_DB);
const HIDDEN = `translateY(${BAR_HEIGHT}px)`;

/** The peak marker: holds the highest level for two seconds, then falls 20 dB a second. */
class Telltale {
  private db = MIN_DB;
  private holdUntil = 0;

  reset(): void {
    this.db = MIN_DB;
    this.holdUntil = 0;
  }

  update(levelDb: number): number {
    const now = Date.now();
    let held: number;
    if (now < this.holdUntil) held = this.db;
    else if (this.holdUntil === 0) held = MIN_DB;
    else {
      held = this.db + (now - this.holdUntil) * FALL_DB_PER_MS;
      if (held < MIN_DB) {
        this.db = held = MIN_DB;
        this.holdUntil = now + 100_000;
      }
    }
    if (levelDb > held) {
      this.db = levelDb;
      this.holdUntil = now + HOLD_MS;
      return levelDb;
    }
    return held;
  }
}

function drawChannel(bars: HTMLDivElement, value: number, telltale: Telltale): void {
  const [red, yellow, green, marker] = Array.from(bars.children) as HTMLDivElement[];
  const db = Math.max(toDb(value), MIN_DB);
  const y = toY(db);
  if (y >= Y_YELLOW) {
    green.style.transform = `translateY(${y}px)`;
    yellow.style.transform = HIDDEN;
    red.style.transform = HIDDEN;
  } else {
    green.style.transform = `translateY(${Y_YELLOW}px)`;
    if (y >= Y_ZERO) {
      yellow.style.transform = `translateY(${y}px)`;
      red.style.transform = HIDDEN;
    } else {
      yellow.style.transform = `translateY(${Y_ZERO}px)`;
      red.style.transform = `translateY(${y}px)`;
    }
  }
  let peak = toY(telltale.update(db));
  marker.style.background = peak < Y_ZERO ? '#F00' : peak < Y_YELLOW ? '#CC0' : '#0F2';
  if (peak > BAR_HEIGHT - 4) peak = value === 0 ? BAR_HEIGHT : BAR_HEIGHT - 4;
  marker.style.transform = `translateY(${peak}px)`;
}

const Bars = ({ side }: { side: 'l' | 'r' }) => (
  <div className={`vu-bars vu-${side}`}>
    <div className="vu-red" />
    <div className="vu-yellow" />
    <div className="vu-green" />
    <div className="vu-peak" />
  </div>
);

/** A vertical level meter in PiPedal's style: green to -12 dB, yellow to 0 dB, red above. */
export function VuMeter({ id, label, feed }: { id: string; label: string; feed: MeterFeed | null }) {
  const [stereo, setStereo] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const telltales = useRef([new Telltale(), new Telltale()]);

  useEffect(() => {
    if (!feed) return;
    telltales.current.forEach((t) => t.reset());
    return feed.listen(id, (level) => {
      if (level.stereo !== stereo) {
        setStereo(level.stereo);
        return;
      }
      const bars = frame.current?.children;
      if (!bars?.length) return;
      drawChannel(bars[0] as HTMLDivElement, level.l, telltales.current[0]);
      if (stereo && bars[1]) drawChannel(bars[1] as HTMLDivElement, level.r, telltales.current[1]);
    });
  }, [feed, id, stereo]);

  return (
    <div className="play-meter" role="meter" aria-label={`${label} level`}>
      <div ref={frame} className={`vu-frame ${stereo ? 'stereo' : ''}`}>
        <Bars side="l" />
        {stereo && <Bars side="r" />}
      </div>
      <span className="play-meter-label">{label}</span>
    </div>
  );
}
