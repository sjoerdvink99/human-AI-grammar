import type { ReactNode } from 'react';
import { runNode } from '../run';
import { useApp } from '../store';

export function RunBar({ id, label = 'Run', disabled }: { id: string; label?: string; disabled?: boolean }) {
  const status = useApp((s) => s.status[id]);
  return (
    <div className="run-bar">
      <button className="primary" disabled={status?.running || disabled} onClick={() => runNode(id)}>
        {status?.running ? 'Running…' : label}
      </button>
      {status?.running && (
        <span className="step">
          <span className="spinner" /> {status.step}
        </span>
      )}
      {status?.error && <span className="error">{status.error}</span>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

/** numeric representations shown as bars, not raw arrays */
export function VectorBars({ labels, values, top = 8 }: { labels: string[]; values: number[]; top?: number }) {
  const max = Math.max(...values, 1e-9);
  const items = labels.map((l, i) => ({ l, v: values[i] })).sort((a, b) => b.v - a.v).slice(0, top);
  return (
    <div className="bars">
      {items.map(({ l, v }) => (
        <div key={l} className="bar-row">
          <span className="bar-label">{l}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(v / max) * 100}%` }} />
          </span>
          <span className="mono small-text">{v.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

export function ScoreBar({ v }: { v: number }) {
  return (
    <span className="score">
      <span className="bar-track mini">
        <span className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} />
      </span>
      {v.toFixed(2)}
    </span>
  );
}

export function KSelect({ value, onChange }: { value: number | 'auto'; onChange: (v: number | 'auto') => void }) {
  return (
    <select value={String(value)} onChange={(e) => onChange(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
      <option value="auto">auto (silhouette)</option>
      {[2, 3, 4, 5, 6, 7, 8].map((k) => (
        <option key={k} value={k}>
          {k}
        </option>
      ))}
    </select>
  );
}
