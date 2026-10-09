import { useCallback, useState, type ReactNode } from 'react';

export const CLUSTER_COLORS = ['#e4572e', '#17bebb', '#ffc914', '#76b041', '#8f5bd6', '#2e86ab'];
export const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/** Busy/error tracking for async operations, keyed by operation name. */
export function useRunner() {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (key: string, fn: () => Promise<unknown>) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setError(null);
    try { await fn(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy((b) => ({ ...b, [key]: false })); }
  }, []);
  return { busy, error, setError, run };
}
export type Runner = ReturnType<typeof useRunner>;

export function Section({ title, step, children, aside }: { title: string; step?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <header><h2>{step && <span className="step">{step}</span>}{title}</h2>{aside}</header>
      {children}
    </section>
  );
}

export function Spinner({ label }: { label?: string }) {
  return <span className="spinner-wrap"><span className="spinner" />{label}</span>;
}

export function Chip({ active, onClick, children, title, color }: { active?: boolean; onClick?: () => void; children: ReactNode; title?: string; color?: string }) {
  return (
    <button type="button" title={title} className={`chip${active ? ' active' : ''}`} onClick={onClick}
      style={color ? { borderColor: color } : undefined}>{children}</button>
  );
}

export const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
