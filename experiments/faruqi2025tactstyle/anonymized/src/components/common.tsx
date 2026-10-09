import { useEffect, useRef } from 'react';
import type { Controls, Weights } from '../shared';

/** A labelled representation panel; `id` is the design identifier shown as a chip. */
export function Rep({ id, title, children, actions }: { id: string; title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rep">
      <header>
        <span className="chip">{id}</span>
        <h3>{title}</h3>
        <span className="spacer" />
        {actions}
      </header>
      <div className="rep-body">{children}</div>
    </section>
  );
}

/** Marks a transformation between representations. */
export function Step({ actor, op, generative, children }: { actor: string; op: string; generative?: boolean; children?: React.ReactNode }) {
  return (
    <div className="step">
      <span className={`actor ${actor.split('_')[0]}`}>
        [{actor} {op}]{generative ? '~' : ''}
      </span>
      {children}
    </div>
  );
}

/** [human specify] numeric instruction (r9 / r18). */
export function ControlsPanel({ value, onChange, disabled }: { value: Controls; onChange: (c: Controls) => void; disabled?: boolean }) {
  const slider = (key: keyof Controls, label: string, min: number, max: number, step: number) => (
    <label className="slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value[key]}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
      />
      <output>{key === 'seed' ? value[key] : value[key].toFixed(2)}</output>
    </label>
  );
  return (
    <div className="controls">
      {slider('strength', 'Strength', 0, 1, 0.05)}
      {slider('heightScale', 'Height scale', 0.5, 1.5, 0.05)}
      {slider('detail', 'Detail', 0, 1, 0.05)}
      <label className="slider">
        <span>Seed</span>
        <input type="number" value={value.seed} disabled={disabled} onChange={(e) => onChange({ ...value, seed: Math.round(Number(e.target.value) || 0) })} />
        <button disabled={disabled} onClick={() => onChange({ ...value, seed: Math.floor(Math.random() * 10000) })}>🎲</button>
      </label>
    </div>
  );
}

/** r4 shown as bars rather than raw numbers. */
export function WeightBars({ weights, ranges }: { weights: Weights; ranges?: Record<string, [number, number]> }) {
  return (
    <div className="weights">
      {Object.entries(weights).map(([k, v]) => {
        const [lo, hi] = ranges?.[k] ?? [0, 1];
        const f = (v - lo) / (hi - lo || 1);
        return (
          <div key={k} className="weight">
            <span className="wname">{k}</span>
            <span className="bar">
              <span style={{ width: `${Math.max(0, Math.min(1, f)) * 100}%` }} />
            </span>
            <span className="wval">{v.toFixed(2)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** r1: formal code editor with lightweight JSON syntax highlighting. */
export function CodeEditor({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string | null }) {
  const preRef = useRef<HTMLPreElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const ta = taRef.current, pre = preRef.current;
    if (!ta || !pre) return;
    const sync = () => {
      pre.scrollTop = ta.scrollTop;
      pre.scrollLeft = ta.scrollLeft;
    };
    ta.addEventListener('scroll', sync);
    return () => ta.removeEventListener('scroll', sync);
  }, []);
  return (
    <div className="code">
      <pre ref={preRef} aria-hidden dangerouslySetInnerHTML={{ __html: highlightJson(value) + '\n' }} />
      <textarea ref={taRef} spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
      {error && <div className="error code-error">{error}</div>}
    </div>
  );
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function highlightJson(src: string): string {
  return esc(src).replace(
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (m, str, colon, kw, num) => {
      if (str) return colon ? `<span class="tk-key">${str}</span>${colon}` : `<span class="tk-str">${str}</span>`;
      if (kw) return `<span class="tk-kw">${kw}</span>`;
      if (num) return `<span class="tk-num">${num}</span>`;
      return m;
    },
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="spinner">
      <span className="dot" /> {label}
    </div>
  );
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
