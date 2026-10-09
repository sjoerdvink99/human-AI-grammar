import { Fragment, type ReactNode } from 'react';

export function Panel({ title, tag, children, actions }: { title: string; tag?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel">
      <header>
        <h2>{title}{tag && <span className="tag" title="design identifier / process">{tag}</span>}</h2>
        <div className="actions">{actions}</div>
      </header>
      {children}
    </section>
  );
}

export function Spinner({ label }: { label: string }) {
  return <div className="spinner"><span className="dot" />{label}</div>;
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="error">{error}</div> : null;
}

export function DataTable({ columns, rows, rowCount, max = 50 }: { columns: string[]; rows: Record<string, unknown>[]; rowCount?: number; max?: number }) {
  const shown = rows.slice(0, max);
  const total = rowCount ?? rows.length;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>{columns.map((c) => <td key={c} className={r[c] === null || r[c] === '' ? 'null' : ''}>{r[c] === null ? 'NaN' : String(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">{total} rows × {columns.length} columns{total > shown.length ? ` · showing ${shown.length}` : ''}</div>
    </div>
  );
}

// Minimal Python highlighter for the formal-medium artifacts (r10, r14).
const KW = /\b(def|return|if|elif|else|for|in|while|import|from|as|and|or|not|None|True|False|lambda|with|try|except|is)\b/;
const TOKEN = /(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g;
export function Code({ code, highlightLines = [] }: { code: string; highlightLines?: number[] }) {
  return (
    <pre className="code">
      {code.split('\n').map((line, li) => {
        const parts: ReactNode[] = [];
        let last = 0;
        for (const m of line.matchAll(TOKEN)) {
          if (m.index! > last) parts.push(line.slice(last, m.index));
          const cls = m[1] ? (/#\s*Step\s+\d+/.test(m[1]) ? 'c-step' : 'c-com') : m[2] ? 'c-str' : m[3] ? 'c-num' : KW.test(m[0]) && m[4] ? 'c-kw' : '';
          parts.push(cls ? <span key={m.index} className={cls}>{m[0]}</span> : m[0]);
          last = m.index! + m[0].length;
        }
        parts.push(line.slice(last));
        return (
          <div key={li} className={highlightLines.includes(li + 1) ? 'line hl' : 'line'}>
            <span className="ln">{li + 1}</span><span>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</span>
          </div>
        );
      })}
    </pre>
  );
}
