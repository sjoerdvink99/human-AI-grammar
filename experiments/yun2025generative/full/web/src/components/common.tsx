import type { ReactNode } from 'react';
import type { Status } from '../api';

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  return <span className={`badge ${status}`}>{status === 'running' || status === 'pending' ? <span className="spinner" /> : null}{label ?? status}</span>;
}

/** Minimal Markdown-ish rendering: paragraphs, bullets, **bold**, and [n] citation chips. */
export function Prose({ text, onCite }: { text: string; onCite?: (n: number) => void }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="prose">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l)))
          return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''), onCite)}</li>)}</ul>;
        return <p key={i}>{lines.map((l, j) => <span key={j}>{inline(l, onCite)}{j < lines.length - 1 && <br />}</span>)}</p>;
      })}
    </div>
  );
}

function inline(s: string, onCite?: (n: number) => void): ReactNode[] {
  const parts = s.split(/(\*\*[^*]+\*\*|\[\d+(?:,\s*\d+)*\]|^#+\s.*)/g);
  return parts.map((p, i) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (/^#+\s/.test(p)) return <strong key={i}>{p.replace(/^#+\s/, '')}</strong>;
    const m = p.match(/^\[(\d+(?:,\s*\d+)*)\]$/);
    if (m && onCite)
      return <span key={i}>{m[1].split(/,\s*/).map((n) => (
        <button key={n} className="cite" onClick={() => onCite(Number(n))}>{n}</button>
      ))}</span>;
    return <span key={i}>{p}</span>;
  });
}

/** Editable list of short strings (focus areas, categories). */
export function ListEditor({ items, onChange, placeholder }: { items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  return (
    <div className="list-editor">
      {items.map((it, i) => (
        <div key={i} className="list-row">
          <input
            value={it}
            placeholder={placeholder}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onChange([...items, '']); } }}
          />
          <button className="ghost small" onClick={() => onChange(items.filter((_, j) => j !== i))} disabled={items.length === 1}>✕</button>
        </div>
      ))}
      <button className="ghost small" onClick={() => onChange([...items, ''])}>+ Add</button>
    </div>
  );
}

export function WidgetFrame({ title, subtitle, status, progress, error, actions, children }: {
  title: string; subtitle?: string; status: Status; progress?: string; error?: string; actions?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className="widget">
      <div className="widget-head">
        <div>
          <div className="widget-title">{title}</div>
          {subtitle && <div className="muted small">{subtitle}</div>}
        </div>
        <div className="row">
          <StatusBadge status={status} label={status === 'running' ? progress ?? 'running' : undefined} />
          {actions}
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {children}
    </div>
  );
}
