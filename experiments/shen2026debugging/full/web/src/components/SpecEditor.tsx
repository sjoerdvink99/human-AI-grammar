// Process 5 (Direct Code Editing): embedded Vega-Lite editor.
// [tool_2 execute] -> compiler_feedback; [human modify] -> selected_spec_2; [tool_2 execute] again on every edit (loop).
import { useEffect, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { ChartView } from './ChartView.tsx';
import type { CompilerFeedback } from '../vega.ts';

export function SpecEditor({ initial, title, onApply, onClose }: {
  initial: string; title: string; onApply: (spec: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const [rendered, setRendered] = useState(initial); // debounced spec that is executed
  const [feedback, setFeedback] = useState<CompilerFeedback>({ logs: [], dataflow: [] });
  const [tab, setTab] = useState<'logs' | 'data'>('logs');

  useEffect(() => { const t = setTimeout(() => setRendered(text), 400); return () => clearTimeout(t); }, [text]);

  return (
    <div className="modal-backdrop">
      <div className="modal editor">
        <header>
          <h2>Vega-Lite editor — {title}</h2>
          <div className="row">
            <button onClick={() => setText(initial)} disabled={text === initial}>Revert</button>
            <button className="primary" onClick={() => onApply(text)} disabled={text === initial}>Use this spec</button>
            <button onClick={onClose}>Close</button>
          </div>
        </header>
        <div className="editor-body">
          <div className="editor-code">
            <CodeMirror value={text} height="100%" extensions={[json()]} onChange={setText} />
          </div>
          <div className="editor-side">
            <div className="editor-chart"><ChartView spec={rendered} onRendered={(_, f) => setFeedback(f)} /></div>
            <div className="tabs">
              <button className={tab === 'logs' ? 'on' : ''} onClick={() => setTab('logs')}>
                Compiler logs ({feedback.logs.length})
              </button>
              <button className={tab === 'data' ? 'on' : ''} onClick={() => setTab('data')}>Dataflow ({feedback.dataflow.length})</button>
            </div>
            <div className="editor-panel">
              {tab === 'logs' && (feedback.logs.length === 0
                ? <div className="muted">No warnings or errors.</div>
                : <ul className="logs">{feedback.logs.map((l, i) => <li key={i} className={`log-${l.level}`}><b>{l.level.toUpperCase()}</b> {l.message}</li>)}</ul>)}
              {tab === 'data' && feedback.dataflow.map((d) => (
                <details key={d.name} open={feedback.dataflow.length <= 3}>
                  <summary><code>{d.name}</code> — {d.rows} rows · {d.columns.length} columns</summary>
                  {d.sample.length > 0 && (
                    <table className="data-table">
                      <thead><tr>{d.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                      <tbody>{d.sample.map((r, i) => <tr key={i}>{d.columns.map((c) => <td key={c}>{fmt(r[c])}</td>)}</tr>)}</tbody>
                    </table>
                  )}
                </details>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function fmt(v: unknown) {
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object') return JSON.stringify(v);
  return String(v ?? '');
}
