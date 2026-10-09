import { useState, type ReactNode } from 'react';

export type Status = 'idle' | 'running' | 'done' | 'error';

export function StepCard(props: {
  n: number | string;
  actor: string; // e.g. "model_1 generate~"
  title: string;
  ids: string; // design identifiers produced
  status: Status;
  error?: string;
  onRun?: () => void;
  runLabel?: string;
  disabled?: boolean;
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const kind = props.actor.split(/[_ ]/)[0];
  return (
    <section className={`step step-${props.status}`}>
      <header>
        <span className="step-n">{props.n}</span>
        <span className={`actor actor-${kind}`}>[{props.actor}]</span>
        <strong>{props.title}</strong>
        <code className="ids">→ {props.ids}</code>
        <span className="grow" />
        {props.status === 'running' && <span className="spinner" aria-label="running" />}
        {props.onRun && (
          <button disabled={props.disabled || props.status === 'running'} onClick={props.onRun}>
            {props.runLabel ?? (props.status === 'done' ? 'Re-run' : 'Run')}
          </button>
        )}
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? 'hide' : 'show'}
        </button>
      </header>
      {props.error && <div className="error">{props.error}</div>}
      {open && props.children && <div className="step-body">{props.children}</div>}
    </section>
  );
}

export function Table<T>(props: {
  rows: T[];
  cols: { key: string; label: string; render: (r: T) => ReactNode; width?: string }[];
  max?: number;
  onRowClick?: (r: T) => void;
  rowClass?: (r: T) => string;
}) {
  const [all, setAll] = useState(false);
  const max = props.max ?? 12;
  const rows = all ? props.rows : props.rows.slice(0, max);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {props.cols.map((c) => (
              <th key={c.key} style={{ width: c.width }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} onClick={() => props.onRowClick?.(r)} className={props.rowClass?.(r)} style={{ cursor: props.onRowClick ? 'pointer' : undefined }}>
              {props.cols.map((c) => (
                <td key={c.key}>{c.render(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {props.rows.length > max && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? 'show fewer' : `show all ${props.rows.length}`}
        </button>
      )}
    </div>
  );
}

export const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
export const num = (v: number | null | undefined, d = 3) => (v == null || !Number.isFinite(v) ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(d));

export function Badge({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span className="badge" style={{ background: color ?? '#eef' }}>
      {children}
    </span>
  );
}
