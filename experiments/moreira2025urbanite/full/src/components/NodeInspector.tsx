// Right-hand inspector for the selected node: subtask ⇄ code (P3, P6, P7, P8), parameters (P9),
// output (P10) and explanations (P11).
import { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { post } from '../api';
import { NODE_TYPES, NODE_TYPE_LABEL, logicLanguage, type FlowNode, type InspectionFocus, type Param, type TableData } from '../types';
import type { Workspace } from '../state';
import { VegaView } from './VegaView';
import { UrbanMap, type UrbanMapSpec } from './UrbanMap';
import { TYPE_COLOR } from './FlowCanvas';

type Tab = 'implementation' | 'parameters' | 'output' | 'explain';

export function NodeInspector({ ws, node }: { ws: Workspace; node: FlowNode }) {
  const [tab, setTab] = useState<Tab>('implementation');
  const result = ws.results[node.id];
  // code draft lives here so ▶ Run can commit unsaved edits before executing
  const [logicDraft, setLogicDraft] = useState(node.logic);
  useEffect(() => {
    setLogicDraft(node.logic);
  }, [node.logic, node.id]);
  const run = async () => {
    if (logicDraft !== node.logic) ws.saveLogic(node.id, logicDraft);
    await ws.runNode(node.id);
    setTab('output');
  };
  return (
    <section className="panel inspector">
      <div className="inspector-head" style={{ borderColor: TYPE_COLOR[node.type] }}>
        <input className="label-input" value={node.label} onChange={(e) => ws.updateNode(node.id, { label: e.target.value })} onBlur={() => ws.snapshot(`Renamed ${node.id}`)} />
        <div className="row">
          <select
            value={node.type}
            onChange={(e) => {
              const next = ws.updateNode(node.id, { type: e.target.value as FlowNode['type'] });
              ws.snapshot(`Changed type of ${node.id}`, next);
            }}
          >
            {NODE_TYPES.map((t) => <option key={t} value={t}>{NODE_TYPE_LABEL[t]}</option>)}
          </select>
          <span className="muted small">{node.id}</span>
          <span className="spacer" />
          <button className="primary" disabled={ws.running[node.id] || !logicDraft.trim()} onClick={run}>
            {ws.running[node.id] ? 'Running…' : '▶ Run'}
          </button>
          <button className="danger" title="Delete node" onClick={() => ws.removeNodes([node.id])}>✕</button>
        </div>
      </div>
      <nav className="tabs">
        {(['implementation', 'parameters', 'output', 'explain'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t}
            {t === 'output' && result && <span className={`status-dot ${result.ok ? 'ok' : 'error'}`} />}
          </button>
        ))}
      </nav>
      <div className="tab-body">
        {tab === 'implementation' && <Implementation ws={ws} node={node} logic={logicDraft} setLogic={setLogicDraft} />}
        {tab === 'parameters' && <Parameters ws={ws} node={node} />}
        {tab === 'output' && <Output ws={ws} node={node} />}
        {tab === 'explain' && <Explain ws={ws} nodeId={node.id} />}
      </div>
    </section>
  );
}

function Implementation({ ws, node, logic, setLogic }: { ws: Workspace; node: FlowNode; logic: string; setLogic: (s: string) => void }) {
  const [subtask, setSubtask] = useState(node.subtask);
  useEffect(() => {
    setSubtask(node.subtask);
  }, [node.subtask, node.id]);
  const subtaskDirty = subtask.trim() !== node.subtask.trim();
  const logicDirty = logic !== node.logic;
  const logicBusy = ws.busy[`logic:${node.id}`];
  const subtaskBusy = ws.busy[`subtask:${node.id}`];
  const lang = logicLanguage(node.type);
  const extensions = useMemo(() => [lang === 'python' ? python() : json()], [lang]);

  return (
    <div className="impl">
      <label>
        Subtask <span className="muted small">— what this node should do, in natural language</span>
        {subtaskBusy && <span className="pill busy">{subtaskBusy}</span>}
      </label>
      <textarea className="subtask-text" value={subtask} onChange={(e) => setSubtask(e.target.value)} placeholder="Describe what this node should do…" />
      {subtaskDirty && (
        <div className="row">
          <button onClick={() => ws.saveSubtask(node.id, subtask.trim(), false)}>Save subtask</button>
          <button className="primary" disabled={!!logicBusy} onClick={() => ws.saveSubtask(node.id, subtask.trim(), true)}>Save & update code</button>
          <button className="link" onClick={() => setSubtask(node.subtask)}>cancel</button>
        </div>
      )}

      <div className="row code-head">
        <label>{lang === 'python' ? 'Python code' : node.type === 'vis_vega' ? 'Vega-Lite specification' : '3D urban map specification'}</label>
        <span className="spacer" />
        {logicBusy ? (
          <span className="pill busy"><span className="spinner" /> {logicBusy}</span>
        ) : (
          <button className={node.logic.trim() ? '' : 'primary'} disabled={!node.subtask.trim() && !node.label} onClick={() => ws.generateLogic(node.id)}>
            {node.logic.trim() ? '↻ Regenerate implementation' : '✦ Generate implementation'}
          </button>
        )}
      </div>
      <CodeMirror value={logic} height="300px" extensions={extensions} onChange={setLogic} basicSetup={{ lineNumbers: true, foldGutter: false }} />
      {logicDirty && (
        <div className="row">
          <button className="primary" onClick={() => ws.saveLogic(node.id, logic)}>Save code (and update subtask)</button>
          <button className="link" onClick={() => setLogic(node.logic)}>revert</button>
        </div>
      )}
      <p className="muted small">
        {lang === 'python'
          ? 'Use `input` / `inputs` (pandas DataFrames from upstream nodes) or load_data("name.csv"), and assign a DataFrame to `output`. Annotate tunable values with  # @param {"min":0,"max":10}.'
          : 'The upstream table is bound as data when the node runs.'}
      </p>
    </div>
  );
}

function Parameters({ ws, node }: { ws: Workspace; node: FlowNode }) {
  const [params, setParams] = useState<Param[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // P9 [tool_1 extract]: parameters are re-extracted whenever the code changes
  useEffect(() => {
    let live = true;
    post<Param[]>('/api/p9/extract', { logic: node.logic })
      .then((p) => live && setParams(p))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [node.logic]);
  if (error) return <div className="error-box">{error}</div>;
  if (!params) return <div className="muted"><span className="spinner" /> reading parameters…</div>;
  if (!params.length)
    return (
      <div className="muted">
        No adjustable parameters. In Python code, annotate a top-level assignment with <code># @param</code>, e.g. <code>threshold = 50  # @param {'{"min": 0, "max": 100}'}</code>.
      </div>
    );
  const subtaskBusy = ws.busy[`subtask:${node.id}`];
  return (
    <div className="params">
      {params.map((p) => (
        <ParamControl key={`${node.id}:${p.name}`} p={p} onCommit={(v) => ws.applyParam(node.id, p.name, v)} />
      ))}
      <div className="muted small">
        Changing a value rewrites only its annotated line, re-runs the node if it was run before, and updates the subtask.
        {subtaskBusy && <span className="pill busy">{subtaskBusy}</span>}
      </div>
      <div className="subtask-preview"><b>Subtask:</b> {node.subtask || '—'}</div>
    </div>
  );
}

function ParamControl({ p, onCommit }: { p: Param; onCommit: (v: number | string | boolean) => void }) {
  const [v, setV] = useState(p.value);
  useEffect(() => {
    setV(p.value);
  }, [p.value]);
  const label = <span className="param-name">{p.label ?? p.name}</span>;
  if (p.kind === 'boolean')
    return (
      <label className="param">
        {label}
        <input type="checkbox" checked={!!v} onChange={(e) => { setV(e.target.checked); onCommit(e.target.checked); }} />
      </label>
    );
  if (p.kind === 'string')
    return (
      <label className="param">
        {label}
        {p.options ? (
          <select value={String(v)} onChange={(e) => { setV(e.target.value); onCommit(e.target.value); }}>
            {p.options.map((o) => <option key={o}>{o}</option>)}
          </select>
        ) : (
          <input value={String(v)} onChange={(e) => setV(e.target.value)} onBlur={() => v !== p.value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        )}
      </label>
    );
  const hasRange = p.min !== undefined && p.max !== undefined;
  return (
    <label className="param">
      {label}
      {hasRange && (
        <input type="range" min={p.min} max={p.max} step={p.step} value={Number(v)} onChange={(e) => setV(Number(e.target.value))} onPointerUp={() => v !== p.value && onCommit(v)} onKeyUp={() => v !== p.value && onCommit(v)} />
      )}
      <input
        type="number"
        className="num"
        step={p.step}
        value={Number(v)}
        onChange={(e) => setV(Number(e.target.value))}
        onBlur={() => v !== p.value && onCommit(v)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

function Output({ ws, node }: { ws: Workspace; node: FlowNode }) {
  const result = ws.results[node.id];
  if (ws.running[node.id]) return <div className="muted"><span className="spinner" /> running…</div>;
  if (!result) return <div className="muted">Not run yet. Press ▶ Run to execute this node (upstream nodes run as needed).</div>;
  return (
    <div className="output">
      <div className="muted small">{result.ok ? `ran in ${result.duration_ms} ms` : 'failed'}</div>
      {!result.ok && (
        <>
          <pre className="error-box">{result.error}</pre>
          <button onClick={() => ws.askExplanation(node.id, 'This node fails. Why, and how do I fix it?')}>Ask for debugging help</button>
        </>
      )}
      {result.stdout && <pre className="stdout">{result.stdout}</pre>}
      {result.ok && node.type === 'vis_vega' && result.rendered_spec != null && <VegaView spec={result.rendered_spec} height={260} />}
      {result.ok && node.type === 'vis_map' && result.rendered_spec != null && <UrbanMap spec={result.rendered_spec as UrbanMapSpec} />}
      {result.ok && result.output && (
        <>
          {node.type.startsWith('vis_') && <h4>Input data</h4>}
          <Preview table={result.output} />
          <DataTable table={result.output} />
        </>
      )}
    </div>
  );
}

/** P10: [human select] inspection_focus → [tool_1 translate] → output_view */
function Preview({ table }: { table: TableData }) {
  const hasGeo = table.columns.some((c) => /^(lat|latitude)$/i.test(c)) && table.columns.some((c) => /^(lon|lng|long|longitude)$/i.test(c));
  const [focus, setFocus] = useState<InspectionFocus | null>(null);
  const [view, setView] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    setError(null);
    if (!focus) return;
    post('/api/p10/view', { table, focus }).then(setView).catch((e) => setError(e.message));
  }, [focus, table]);
  return (
    <div className="preview">
      <div className="row">
        <b>Preview</b>
        <select value={focus?.column ?? ''} onChange={(e) => setFocus(e.target.value ? { column: e.target.value, view: focus?.view ?? 'distribution' } : null)}>
          <option value="">column…</option>
          {table.columns.map((c) => <option key={c}>{c}</option>)}
        </select>
        {(['distribution', 'map', 'timeline'] as const).map((v) => (
          <button
            key={v}
            className={`small ${focus?.view === v ? 'active' : ''}`}
            disabled={(v === 'map' && !hasGeo) || (!focus && v !== 'map')}
            onClick={() => setFocus({ column: focus?.column ?? table.columns[0], view: v })}
          >
            {v}
          </button>
        ))}
      </div>
      {error && <div className="error-box">{error}</div>}
      {view != null && <VegaView spec={view} />}
    </div>
  );
}

function DataTable({ table }: { table: TableData }) {
  const rows = table.rows.slice(0, 100);
  return (
    <div className="data-table">
      <div className="muted small">
        {table.total_rows} rows × {table.columns.length} columns{table.total_rows > rows.length ? ` (showing ${rows.length})` : ''}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>{table.columns.map((c) => <th key={c} title={table.dtypes[c]}>{c}<div className="dtype">{table.dtypes[c]}</div></th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>{table.columns.map((c) => <td key={c}>{fmt(r[c])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
const fmt = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(4)) : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** P11: explanation_request → [model generate] → explanation */
export function Explain({ ws, nodeId }: { ws: Workspace; nodeId: string | null }) {
  const [q, setQ] = useState('');
  const items = ws.explanations.filter((e) => e.nodeId === nodeId);
  const err = nodeId ? ws.results[nodeId]?.error : undefined;
  return (
    <div className="explain">
      <div className="row wrap">
        {nodeId ? (
          <>
            <button className="small" onClick={() => ws.askExplanation(nodeId, 'Explain what this node does: its purpose, logic and expected behavior.')}>Explain this node</button>
            <button className="small" disabled={!err} onClick={() => ws.askExplanation(nodeId, 'This node fails. Why, and how do I fix it?')}>Debug error</button>
          </>
        ) : null}
        <button className="small" onClick={() => ws.askExplanation(null, 'Explain the whole dataflow: what it computes step by step and what the result shows.')}>Explain the dataflow</button>
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) ws.askExplanation(nodeId, q.trim());
          setQ('');
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={nodeId ? 'Ask about this node…' : 'Ask about the dataflow…'} />
        <button disabled={!q.trim() || !!ws.busy.p11}>Ask</button>
      </form>
      {ws.busy.p11 && <div className="muted"><span className="spinner" /> {ws.busy.p11}</div>}
      {[...items].reverse().map((e, i) => (
        <div key={i} className="explanation">
          <div className="q">{e.request}</div>
          <div className="a">{e.text}</div>
        </div>
      ))}
    </div>
  );
}
