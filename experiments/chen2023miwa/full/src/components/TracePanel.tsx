// trace_1 and process 4's human modify: undo, redo, edit or delete demonstrated actions
// (adding actions = continue demonstrating on the page).
import { useState } from 'react';
import type { EnterSource, InputData, Step, TraceRow } from '../lib/types.ts';
import { stepsToXPath } from '../lib/xpath.ts';

interface Props {
  trace: TraceRow[];
  input: InputData | null;
  canUndo: boolean;
  canRedo: boolean;
  focusIds: Set<string>;
  stmtOf(id: string): string | undefined;
  onUndo(): void;
  onRedo(): void;
  onReplace(next: TraceRow[], what: string): void;
}

const short = (u: string) => u.replace(/^https?:\/\/[^/]+/, '');

/** Parse an edited path back into steps, keeping the labels of unchanged positions. */
function parsePath(text: string, old: Step[]): Step[] | null {
  const parts = text.trim().replace(/^\//, '').split('/');
  const steps: Step[] = [];
  for (const [i, p] of parts.entries()) {
    const m = /^([a-zA-Z][\w-]*)(?:\[(\d+)\])?$/.exec(p);
    if (!m) return null;
    const tag = m[1]!.toLowerCase();
    steps.push({ tag, index: m[2] ? Number(m[2]) : 1, label: old[i]?.tag === tag ? old[i]!.label : tag });
  }
  return steps;
}

function describe(r: TraceRow): string {
  if (r.type === 'enter' && r.source) {
    return r.source.type === 'literal' ? `“${r.source.text}”` : `${r.source.column}[row ${(r.source.row ?? 0) + 1}] = “${r.value ?? ''}”`;
  }
  return r.value ?? '';
}

export function TracePanel(p: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ path: string; label: string; source?: EnterSource }>({ path: '', label: '' });
  const [error, setError] = useState('');

  const startEdit = (r: TraceRow) => {
    setEditing(r.id);
    setError('');
    setDraft({ path: r.steps ? stepsToXPath(r.steps) : '', label: r.steps?.at(-1)?.label ?? '', source: r.source });
  };

  const saveEdit = (r: TraceRow) => {
    let steps = r.steps;
    if (r.steps) {
      const parsed = parsePath(draft.path, r.steps);
      if (!parsed || parsed.length === 0) return setError('Not a valid element path, e.g. /html[1]/body[1]/main[1]/ul[1]/li[2]');
      steps = parsed.map((s, i) => (i === parsed.length - 1 ? { ...s, label: draft.label.trim() || s.label } : s));
    }
    let value = r.value;
    if (r.type === 'enter' && draft.source) {
      value = draft.source.type === 'literal' ? draft.source.text : p.input?.rows[draft.source.row ?? 0]?.[draft.source.column] ?? '';
    }
    p.onReplace(p.trace.map((x) => (x.id === r.id ? { ...x, steps, source: draft.source, value } : x)), `edited action ${p.trace.indexOf(r) + 1}`);
    setEditing(null);
  };

  return (
    <div className="trace">
      <div className="toolbar">
        <button onClick={p.onUndo} disabled={!p.canUndo} title="Remove the last demonstrated action">↶ Undo</button>
        <button onClick={p.onRedo} disabled={!p.canRedo}>↷ Redo</button>
        <button onClick={() => p.onReplace([], 'cleared the trace')} disabled={!p.trace.length}>Clear</button>
        <span className="sub">{p.trace.length} actions · demonstrate on the page to add more</span>
      </div>
      {p.trace.length === 0 ? (
        <p className="empty">No actions yet. Pick Scrape, Click or Type above the page and start demonstrating.</p>
      ) : (
        <table className="grid">
          <thead>
            <tr><th>#</th><th>Action</th><th>Target</th><th>Value</th><th>Page</th><th>Stmt</th><th /></tr>
          </thead>
          <tbody>
            {p.trace.map((r, i) =>
              editing === r.id ? (
                <tr key={r.id} className="editing">
                  <td>{i + 1}</td>
                  <td>{r.type}</td>
                  <td colSpan={3}>
                    {r.steps && (
                      <>
                        <label>Element path <input className="mono" value={draft.path} onChange={(e) => setDraft({ ...draft, path: e.target.value })} /></label>
                        <label>Label / column <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></label>
                      </>
                    )}
                    {r.type === 'enter' && draft.source && (
                      <SourceEditor source={draft.source} input={p.input} onChange={(source) => setDraft({ ...draft, source })} />
                    )}
                    {error && <div className="error">{error}</div>}
                  </td>
                  <td />
                  <td className="actions">
                    <button onClick={() => saveEdit(r)}>Save</button>
                    <button onClick={() => setEditing(null)}>Cancel</button>
                  </td>
                </tr>
              ) : (
                <tr key={r.id} className={p.focusIds.has(r.id) ? 'focus' : ''}>
                  <td>{i + 1}</td>
                  <td><span className={`badge ${r.type}`}>{r.type}</span></td>
                  <td title={r.steps ? stepsToXPath(r.steps) : r.url}>
                    {r.steps ? <><b>{r.steps.at(-1)?.label}</b> <span className="mono dim">{stepsToXPath(r.steps.slice(-3)).replace(/^\//, '…/')}</span></> : r.type === 'goto' ? short(r.url) : ''}
                  </td>
                  <td className="value">{describe(r)}</td>
                  <td className="dim">{short(r.url)}</td>
                  <td className="mono dim">{p.stmtOf(r.id) ?? ''}</td>
                  <td className="actions">
                    {r.type !== 'goBack' && <button onClick={() => startEdit(r)} title="Edit">✎</button>}
                    <button onClick={() => p.onReplace(p.trace.filter((x) => x.id !== r.id), `deleted action ${i + 1}`)} title="Delete">✕</button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function SourceEditor({ source, input, onChange }: { source: EnterSource; input: InputData | null; onChange(s: EnterSource): void }) {
  return (
    <div className="source-editor">
      <label>
        <input type="radio" checked={source.type === 'column'} disabled={!input} onChange={() => input && onChange({ type: 'column', column: input.columns[0]!, row: 0 })} />
        From input data
      </label>
      {source.type === 'column' && input && (
        <>
          <select value={source.column} onChange={(e) => onChange({ ...source, column: e.target.value })}>
            {input.columns.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={source.row ?? 0} onChange={(e) => onChange({ ...source, row: Number(e.target.value) })}>
            {input.rows.map((r, i) => <option key={i} value={i}>row {i + 1}: {r[source.column]}</option>)}
          </select>
        </>
      )}
      <label>
        <input type="radio" checked={source.type === 'literal'} onChange={() => onChange({ type: 'literal', text: '' })} />
        Literal text
      </label>
      {source.type === 'literal' && <input value={source.text} onChange={(e) => onChange({ type: 'literal', text: e.target.value })} />}
    </div>
  );
}
