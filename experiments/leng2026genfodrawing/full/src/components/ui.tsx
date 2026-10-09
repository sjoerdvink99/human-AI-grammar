import { useEffect, useState, type ReactNode } from 'react';

/** Tracks one generative/async task: loading label, elapsed time and error. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run, setBusy, clearError: () => setError(null) };
}

export function Busy({ label }: { label: string | null }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!label) return;
    const start = Date.now();
    setT(0);
    const id = setInterval(() => setT(Math.round((Date.now() - start) / 1000)), 500);
    return () => clearInterval(id);
  }, [label]);
  if (!label) return null;
  return (
    <div className="busy" role="status">
      <span className="spinner" /> {label} <span className="muted">{t}s</span>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="error">
      {error} {onRetry && <button onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Toggle<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="toggle">
      {options.map((o) => (
        <button key={o} className={o === value ? 'on' : ''} onClick={() => onChange(o)} disabled={disabled}>
          {o}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}
