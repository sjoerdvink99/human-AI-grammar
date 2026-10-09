// Small shared UI helpers: error toasts and an async-action button with loading state.
import { useState, useSyncExternalStore, type ReactNode } from 'react';

let toasts: { id: number; text: string; kind: 'error' | 'info' }[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function toast(text: string, kind: 'error' | 'info' = 'info') {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, text, kind }];
  emit();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emit(); }, kind === 'error' ? 8000 : 4000);
}

/** Run an action, reporting thrown errors as a toast. */
export async function run<T>(fn: () => Promise<T> | T): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e: any) {
    toast(e?.message ?? String(e), 'error');
    return undefined;
  }
}

export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => toasts);
  return (
    <div className="toasts">
      {list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
    </div>
  );
}

/** Button for an async action: disables itself and shows a spinner while running. */
export function ActionButton({ onClick, children, disabled, title, className }: {
  onClick: () => Promise<unknown> | unknown; children: ReactNode; disabled?: boolean; title?: string; className?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`${className ?? ''} ${busy ? 'busy' : ''}`}
      title={title}
      disabled={disabled || busy}
      onClick={async () => { setBusy(true); await run(onClick); setBusy(false); }}
    >
      {busy && <span className="spinner" />}{children}
    </button>
  );
}

export function Svg({ svg, className, onClick, title }: { svg: string; className?: string; onClick?: () => void; title?: string }) {
  return <img className={className} title={title} onClick={onClick} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={title ?? ''} draggable={false} />;
}

export function Tag({ children }: { children: ReactNode }) {
  return <code className="tag">{children}</code>;
}
