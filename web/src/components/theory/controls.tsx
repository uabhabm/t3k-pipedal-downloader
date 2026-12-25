import type { ReactNode } from 'react';
import { NOTE_NAMES } from '../../theory/theory.ts';

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<readonly [T, ReactNode]>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="segmented small" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} className={v === value ? 'active' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function RootPicker({ value, onChange, label = 'Root note' }: { value: number; onChange: (note: number) => void; label?: string }) {
  return (
    <div className="theory-field">
      <span className="muted small">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}>
        {NOTE_NAMES.map((name, note) => ({ name, note }))
          .sort((a, b) => (a.note - 3 + 12) % 12 - ((b.note - 3 + 12) % 12))
          .map(({ name, note }) => (
            <option key={note} value={note}>
              {name}
            </option>
          ))}
      </select>
    </div>
  );
}

export function Section({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <section className="theory-section">
      <h5>{title}</h5>
      {subtitle && <div className="muted small">{subtitle}</div>}
      {children}
    </section>
  );
}
