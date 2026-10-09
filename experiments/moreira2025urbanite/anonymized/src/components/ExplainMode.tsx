// Process 2: r9 → human compose r10 + r11 → tool_2 execute r12 → model translate r13* → model compose r14.
import { useState } from 'react';
import type { Dataset, Edge, PipelineNode, TableResult } from '../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { CodeEditor } from './CodeEditor.tsx';
import { DataTable } from './Chart.tsx';
import { NodeLinkView } from './NodeLinkView.tsx';

const STARTER: PipelineNode[] = [
  { id: 'online_orders', sql: "SELECT * FROM data WHERE channel = 'Online'" },
  { id: 'monthly', sql: "SELECT substr(order_date, 1, 7) AS month, product, SUM(revenue) AS revenue\nFROM online_orders GROUP BY month, product" },
];

/** Edges are derived from which earlier node names a node's SQL reads from. */
function deriveEdges(nodes: PipelineNode[]): Edge[] {
  const edges: Edge[] = [];
  for (const n of nodes)
    for (const m of nodes)
      if (m.id !== n.id && new RegExp(`\\b${m.id}\\b`).test(n.sql.replace(/--[^\n]*/g, ''))) edges.push({ from: m.id, to: n.id });
  return edges;
}

export function ExplainMode({ dataset }: { dataset: Dataset | null }) {
  const { busy, error, run } = useAction();
  const [nodes, setNodes] = useState<PipelineNode[]>(dataset?.name === 'sample_sales.csv' ? STARTER : [{ id: 'step_1', sql: 'SELECT * FROM data LIMIT 100' }]);
  const [selected, setSelected] = useState<string>(nodes[0]?.id ?? '');
  const [r12, setR12] = useState<{ output: TableResult; outputNode: string } | null>(null);
  const [r13, setR13] = useState<Record<string, string> | null>(null);
  const [r14, setR14] = useState<string | null>(null);
  const r10 = { nodes: nodes.map((n) => ({ id: n.id })), edges: deriveEdges(nodes) };
  const current = nodes.find((n) => n.id === selected);
  const invalidate = () => { setR12(null); setR13(null); setR14(null); };

  const setNode = (id: string, patch: Partial<PipelineNode>) => {
    setNodes(nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)));
    if (patch.id) setSelected(patch.id);
    invalidate();
  };
  const addNode = () => {
    let i = nodes.length + 1;
    while (nodes.some((n) => n.id === `step_${i}`)) i++;
    const prev = nodes[nodes.length - 1]?.id ?? 'data';
    setNodes([...nodes, { id: `step_${i}`, sql: `SELECT * FROM ${prev}` }]);
    setSelected(`step_${i}`);
    invalidate();
  };
  const removeNode = (id: string) => {
    const rest = nodes.filter((n) => n.id !== id);
    setNodes(rest);
    setSelected(rest[0]?.id ?? '');
    invalidate();
  };

  const explain = () =>
    run('Running pipeline', async () => {
      invalidate();
      const exec = await api<{ output: TableResult; outputNode: string }>('execute-pipeline', { nodes, edges: r10.edges, dataset });
      setR12(exec);
      const descriptions = await api<Record<string, string>>('describe-pipeline', { nodes, edges: r10.edges, output: exec.output });
      setR13(descriptions);
      setR14(await api<string>('summarize-pipeline', { nodes: r10.nodes, edges: r10.edges, descriptions }));
    });

  return (
    <div className="explain-grid">
      <section className="panel">
        <h2>Pipeline <span className="id">r10 + r11</span> over <code>{dataset?.name ?? 'no dataset'}</code> <span className="id">r9</span></h2>
        <p className="muted small">Each node is a SQL view. Read the dataset as <code>data</code> and earlier nodes by their name; links are derived from those references. The last node in dependency order is the output.</p>
        <NodeLinkView nodes={nodes.map((n) => ({ id: n.id, label: n.id, sub: r13?.[n.id]?.slice(0, 60) }))} edges={r10.edges} selected={selected} onClick={setSelected} />
        <div className="row">
          <button onClick={addNode}>+ Add node</button>
        </div>
        {current && (
          <div className="node-editor">
            <div className="row">
              <label>Name <input value={current.id} onChange={(e) => setNode(current.id, { id: e.target.value.replace(/[^A-Za-z0-9_]/g, '_') })} /></label>
              <button className="link" onClick={() => removeNode(current.id)} disabled={nodes.length < 2}>remove node</button>
            </div>
            <CodeEditor value={current.sql} onChange={(sql) => setNode(current.id, { sql })} rows={7} />
          </div>
        )}
        <div className="row">
          <button className="primary" disabled={!dataset || nodes.length === 0 || !!busy} onClick={explain}>Run &amp; explain</button>
        </div>
        {busy && <div className="loading">{busy}…</div>}
        {error && <div className="error">{error}</div>}
      </section>
      <section className="panel">
        {r14 && (
          <>
            <h2>Inferred goal <span className="id">r14</span></h2>
            <p className="goal">{r14}</p>
          </>
        )}
        {r13 && (
          <>
            <h2>Step descriptions <span className="id">r13*</span></h2>
            <ol className="steps">{nodes.map((n) => <li key={n.id}><b>{n.id}</b> — {r13[n.id]}</li>)}</ol>
          </>
        )}
        {r12 && (
          <>
            <h2>Output of <code>{r12.outputNode}</code> <span className="id">r12</span></h2>
            <DataTable t={r12.output} max={50} />
          </>
        )}
        {!r12 && !busy && <div className="empty">Build a pipeline and press “Run &amp; explain”.</div>}
      </section>
    </div>
  );
}
