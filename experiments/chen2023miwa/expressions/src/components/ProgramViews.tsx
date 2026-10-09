import type { ReactNode } from 'react';
import type { Entity, Explanation, Script, TraceRow, TraceKind, InputData } from '../types';
import { scriptLines } from '../tools/scriptText';

/** script: artifact formal — syntax-highlighted DSL */
function highlight(text: string) {
  const out: ReactNode[] = [];
  const re = /("(?:[^"\\]|\\.)*")|(#.*$)|\b(for each|in|go to|enter|into|click|submit|scrape|text|link|of|as|row|page|next|max|element)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(<span key={k++}>{text.slice(last, m.index)}</span>);
    const cls = m[1] ? 'tok-str' : m[2] ? 'tok-com' : 'tok-kw';
    out.push(
      <span key={k++} className={cls}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(<span key={k++}>{text.slice(last)}</span>);
  return out;
}

export function ScriptView({ script, currentStmt, title = 'Program' }: { script: Script; currentStmt?: string | null; title?: string }) {
  const lines = scriptLines(script);
  return (
    <section className="card">
      <header className="card-head">
        <h3>{title}</h3>
      </header>
      {lines.length === 0 ? (
        <p className="muted">No program yet.</p>
      ) : (
        <pre className="script">
          {lines.map((l, i) => (
            <div key={l.stmtId + i} className={`script-line ${l.stmtId === currentStmt ? 'current' : ''}`}>
              <span className="ln">{i + 1}</span>
              <span style={{ paddingLeft: l.depth * 16 }}>{highlight(l.text)}</span>
            </div>
          ))}
        </pre>
      )}
    </section>
  );
}

/** explanation: artifact language — entities are clickable (process 2 [human select]) */
export function ExplanationView({
  explanation,
  onSelectEntity,
  activeSelector,
  currentStmt,
  title = 'Explanation',
}: {
  explanation: Explanation;
  onSelectEntity?: (e: Entity) => void;
  activeSelector?: string | null;
  currentStmt?: string | null;
  title?: string;
}) {
  return (
    <section className="card">
      <header className="card-head">
        <h3>{title}</h3>
        {onSelectEntity && <span className="muted">click an underlined phrase to find it on the page</span>}
      </header>
      <ol className="explanation">
        {explanation.map((l, i) => (
          <li key={l.stmtId + i} style={{ marginLeft: l.depth * 18 }} className={l.stmtId === currentStmt ? 'current' : ''}>
            {l.parts.map((p, j) =>
              typeof p === 'string' ? (
                <span key={j}>{p}</span>
              ) : onSelectEntity ? (
                <button
                  key={j}
                  className={`entity ${activeSelector === p.selector ? 'active' : ''}`}
                  title={p.selector}
                  onClick={() => onSelectEntity(p)}
                >
                  {p.text}
                </button>
              ) : (
                <span key={j} className="entity-static" title={p.selector}>
                  {p.text}
                </span>
              ),
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const KIND_LABEL: Record<TraceKind, string> = {
  goto: 'go to',
  enter: 'enter',
  click: 'click',
  submit: 'submit',
  scrape_text: 'scrape text',
  scrape_link: 'scrape link',
};

/** trace: artifact tabular — editable in process 4 ([human modify]) */
export function TraceTable({
  trace,
  onChange,
  inputData,
  readOnly,
}: {
  trace: TraceRow[];
  onChange?: (t: TraceRow[]) => void;
  inputData: InputData;
  readOnly?: boolean;
}) {
  const set = (i: number, patch: Partial<TraceRow>) => onChange?.(trace.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= trace.length) return;
    const t = [...trace];
    [t[i], t[j]] = [t[j], t[i]];
    onChange?.(t);
  };
  if (!trace.length) return <p className="muted">No steps recorded yet.</p>;
  return (
    <div className="table-wrap">
      <table className={`trace ${readOnly ? '' : 'editable'}`}>
        <thead>
          <tr>
            <th>#</th>
            <th>action</th>
            <th>selector / URL</th>
            <th>value</th>
            <th>column / field</th>
            {!readOnly && <th />}
          </tr>
        </thead>
        <tbody>
          {trace.map((r, i) => (
            <tr key={r.id}>
              <td className="muted">{i + 1}</td>
              <td>
                <span className={`kind kind-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
                {r.navigates && r.kind !== 'goto' && <span className="muted"> ↪</span>}
              </td>
              <td>
                {readOnly ? (
                  <code>{r.kind === 'goto' ? r.value : r.selector}</code>
                ) : r.kind === 'goto' ? (
                  <input value={r.value} onChange={(e) => set(i, { value: e.target.value })} />
                ) : (
                  <input value={r.selector} onChange={(e) => set(i, { selector: e.target.value })} />
                )}
              </td>
              <td>
                {r.kind === 'goto' ? (
                  ''
                ) : readOnly || r.kind !== 'enter' ? (
                  <span className="value">{r.value}</span>
                ) : (
                  <input value={r.value} disabled={!!r.column} onChange={(e) => set(i, { value: e.target.value })} />
                )}
              </td>
              <td>
                {r.kind === 'enter' ? (
                  readOnly ? (
                    r.column ? `row[“${r.column}”]` : 'literal'
                  ) : (
                    <select value={r.column} onChange={(e) => set(i, { column: e.target.value })}>
                      <option value="">(literal value)</option>
                      {inputData.columns.map((c) => (
                        <option key={c} value={c}>
                          input: {c}
                        </option>
                      ))}
                    </select>
                  )
                ) : r.kind.startsWith('scrape') ? (
                  readOnly ? (
                    r.field
                  ) : (
                    <input value={r.field} onChange={(e) => set(i, { field: e.target.value.replace(/\s+/g, '_') })} />
                  )
                ) : (
                  ''
                )}
              </td>
              {!readOnly && (
                <td className="row-actions">
                  <button className="icon" title="Move up" onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button className="icon" title="Move down" onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button className="icon" title="Delete step" onClick={() => onChange?.(trace.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
