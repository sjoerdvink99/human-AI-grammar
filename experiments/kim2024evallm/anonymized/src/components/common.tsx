import { useState } from "react";
import type { Progress } from "../store";

export function ProgressBar({ p }: { p?: Progress }) {
  if (!p) return null;
  return (
    <div className="progress" aria-live="polite">
      <span className="spinner" /> {p.label} {p.done}/{p.total}{p.errors ? <span className="err"> · {p.errors} failed</span> : null}
      <span className="progress-track"><span style={{ width: `${(100 * p.done) / (p.total || 1)}%` }} /></span>
    </div>
  );
}

/** Wraps an async action with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<Error[] | unknown>) => {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      if (Array.isArray(r) && r.length && r[0] instanceof Error) setError(`${r.length} call(s) failed: ${r[0].message}`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

export const ErrorNote = ({ error }: { error: string | null }) => (error ? <div className="error">{error}</div> : null);

export function Section({ title, id, children, actions }: { title: string; id?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h3>{title}{id ? <code className="rid">{id}</code> : null}</h3>
        {actions}
      </header>
      {children}
    </section>
  );
}
