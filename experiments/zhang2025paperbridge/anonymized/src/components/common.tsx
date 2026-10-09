import { useState, type ReactNode } from 'react';
import { svgToDataUrl } from '../api.ts';

/** Loading/error handling for generative (~) and tool calls. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run, setBusy, setError };
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy)
    return (
      <div className="status busy">
        <span className="spinner" /> {busy}
      </div>
    );
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly T[];
  value: T | undefined;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="choice" role="radiogroup">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={o === value}
          className={o === value ? 'on' : ''}
          disabled={disabled}
          onClick={() => onChange(o)}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function SvgView({ svg, alt, className }: { svg: string; alt: string; className?: string }) {
  return <img className={className ?? 'svgview'} src={svgToDataUrl(svg)} alt={alt} />;
}

export function Panel({ title, tag, children }: { title: string; tag?: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h3>
        {title} {tag && <span className="tag">{tag}</span>}
      </h3>
      {children}
    </section>
  );
}

export function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div className="bar" title={`${label}: ${value.toFixed(2)}`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
    </div>
  );
}
