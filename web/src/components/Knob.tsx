import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/** PiPedal's dial (vite/public/img/fx_dial.svg), so the knobs look like those in PiPedal's plugin panels. */
const DIAL_PATHS = [
  'M31.5,2.262v8.767C35.976,13.628,39,18.462,39,24c0,8.271-6.729,15-15,15c-8.271,0-15-6.729-15-15c0-5.538,3.024-10.372,7.5-12.971V2.262C7.49,5.38,1,13.943,1,24c0,12.682,10.318,23,23,23c12.683,0,23-10.318,23-23C47,13.943,40.51,5.379,31.5,2.262z',
  'M20,25.5h8V1.354C26.7,1.126,25.365,1,24,1s-2.7,0.126-4,0.354V25.5z',
];
const MIN_ANGLE = -135;
const MAX_ANGLE = 135;
/** Pixels of vertical drag from minimum to maximum, as in PiPedal; Shift drags ten times finer. */
const RANGE_SCALE = 120;
/** How long a committed value is shown before PiPedal's status confirms it. */
const HOLD_MS = 3000;

/** PiPedal's number format: two decimals, one from 10 and none from 100. */
function formatNumber(value: number): string {
  const size = Math.abs(value);
  return value.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2);
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  units?: string;
  /** Text shown for exact values, such as "Off" at a noise gate's minimum. */
  valueLabels?: Record<number, string>;
  /** Turns on a logarithmic scale, as PiPedal does for controls such as delay times. */
  log?: boolean;
  integer?: boolean;
  disabled?: boolean;
  /** Called while dragging; PiPedal changes the sound without saving. */
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
}

/** A PiPedal-style dial: drag up or down to turn it, or tap the value to type one. */
export function Knob({ label, value, min, max, units = '', valueLabels, log = false, integer = false, disabled, onPreview, onCommit }: Props) {
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ pointerId: number; lastY: number; range: number; value: number } | null>(null);

  useEffect(() => setHeld(null), [value]);
  useEffect(() => {
    if (held === null) return;
    const timer = window.setTimeout(() => setHeld(null), HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [held]);

  const shown = dragValue ?? held ?? value;
  const logScale = log && min > 0;
  const toRange = (v: number) =>
    logScale ? Math.log(clamp(v, min, max) / min) / Math.log(max / min) : (clamp(v, min, max) - min) / (max - min);
  const fromRange = (r: number) => {
    const v = logScale ? min * Math.pow(max / min, r) : min + r * (max - min);
    return integer ? Math.round(v) : v;
  };
  const angle = MIN_ANGLE + toRange(shown) * (MAX_ANGLE - MIN_ANGLE);
  const text = valueLabels?.[shown] ?? `${formatNumber(shown)}${units}`;

  const commit = (v: number) => {
    const next = clamp(integer ? Math.round(v) : v, min, max);
    setHeld(next);
    onCommit(next);
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (disabled || drag.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, lastY: e.clientY, range: toRange(shown), value: shown };
    setDragValue(shown);
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    d.range = clamp(d.range + (d.lastY - e.clientY) / (e.shiftKey ? RANGE_SCALE * 10 : RANGE_SCALE), 0, 1);
    d.lastY = e.clientY;
    const next = fromRange(d.range);
    if (next === d.value) return;
    d.value = next;
    setDragValue(next);
    onPreview(next);
  };

  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragValue(null);
    if (d.value !== value) commit(d.value);
  };

  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const step = (1 / 80) * (e.shiftKey ? 0.1 : 1);
    const keys: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step };
    if (disabled || !(e.key in keys)) return;
    e.preventDefault();
    commit(fromRange(clamp(toRange(shown) + keys[e.key], 0, 1)));
  };

  const onEdited = (input: HTMLInputElement) => {
    setEditing(false);
    if (input.dataset.cancelled) return;
    const typed = Number.parseFloat(input.value);
    if (Number.isFinite(typed) && typed !== value) commit(typed);
  };

  return (
    <div className={`knob ${disabled ? 'disabled' : ''}`}>
      <span className="knob-label">{label}</span>
      <svg
        className={`knob-dial ${dragValue !== null ? 'dragging' : ''}`}
        viewBox="0 0 48 48"
        style={{ transform: `rotate(${angle}deg)${dragValue !== null ? ' scale(1.5)' : ''}` }}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={text}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {DIAL_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      {editing ? (
        <input
          className="knob-value"
          type="text"
          inputMode="decimal"
          autoFocus
          defaultValue={formatNumber(shown)}
          aria-label={`${label} value`}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => onEdited(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.dataset.cancelled = 'true';
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <button className="knob-value" disabled={disabled} onClick={() => setEditing(true)} title="Type a value">
          {text}
        </button>
      )}
    </div>
  );
}
