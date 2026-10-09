// Process 2: uploaded_data -> [human compose] manual_dataflow + manual_node_logic -> [tool_2 execute]
// processed_data -> [model translate]~ manual_subtasks -> [model compose]~ manual_task.
import { useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { api } from '../api';
import { step, useStore } from '../store';
import { layout, uid } from '../../shared/tool1';
import type { Dataflow, FlowNode, InspectionFocus, Table } from '../../shared/types';
import { FlowCanvas } from './FlowCanvas';
import { Busy } from './ui';
import { FocusTabs, OutputView } from './OutputView';

const TEMPLATE = `const PARAMS = {};

function run(inputs, params) {
  const [rows] = inputs;
  return rows;
}`;

export function ManualMode() {
  const s = useStore();
  const flow = s.manualDataflow;
  const setFlow = (f: Dataflow) => s.set({ manualDataflow: f, manualResults: {} });
  const selected = flow.nodes.find((n) => n.id === s.manualSelectedId);
  const busy = s.busy.p2;

  const addSource = (name: string) => {
    const node: FlowNode = { id: uid('src'), kind: 'source', title: name, dataset: name, subtask: `Load ${name}`, code: '' };
    setFlow(layout({ ...flow, nodes: [...flow.nodes, node] }));
  };
  const addTransform = () => {
    const node: FlowNode = { id: uid('n'), kind: 'transform', title: `step ${flow.nodes.filter((n) => n.kind === 'transform').length + 1}`, subtask: '', code: TEMPLATE };
    const edges = selected ? [...flow.edges, { source: selected.id, target: node.id }] : flow.edges;
    setFlow(layout({ nodes: [...flow.nodes, node], edges }));
    s.set({ manualSelectedId: node.id });
  };
  const patchNode = (id: string, patch: Partial<FlowNode>) => setFlow({ ...flow, nodes: flow.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const removeNode = (id: string) => {
    setFlow({ nodes: flow.nodes.filter((n) => n.id !== id), edges: flow.edges.filter((e) => e.source !== id && e.target !== id) });
    s.set({ manualSelectedId: null });
  };

  // [tool_2 execute], then [model translate]~ and [model compose]~ (no human step in between)
  const runAndDescribe = async () => {
    const st = useStore.getState();
    const results = await step('p2', 'Executing dataflow…', () => api.execute(flow, st.datasets));
    if (!results) return;
    useStore.getState().set({ manualResults: results });
    const failed = Object.entries(results).filter(([, r]) => !r.ok);
    if (failed.length) { useStore.getState().setError('p2', `${failed.length} node(s) failed; fix them before describing.`); return; }
    const outputs: Record<string, Table | undefined> = Object.fromEntries(Object.entries(results).map(([k, r]) => [k, r.table && { ...r.table, rows: r.table.rows.slice(0, 5) }]));
    const subtasks = await step('p2', 'Describing each node…', () => api.describeNodes(flow, outputs, st.datasets));
    if (!subtasks) return;
    const described = { ...flow, nodes: flow.nodes.map((n) => (subtasks[n.id] ? { ...n, subtask: subtasks[n.id] } : n)) };
    useStore.getState().set({ manualDataflow: described });
    const task = await step('p2', 'Composing an overall task description…', () => api.composeManualTask(described, st.datasets));
    if (task) useStore.getState().set({ manualTask: task });
  };

  return (
    <div className="layout">
      <aside className="left">
        <section className="panel">
          <h3>Build a dataflow by hand</h3>
          <p className="muted small">Add dataset sources and transform nodes, drag from a node's right handle to another node's left handle to connect them, and write each node's code. Then run it and let the model describe what you built.</p>
          <div className="row wrap">
            {s.datasets.map((d) => <button key={d.name} className="small" onClick={() => addSource(d.name)}>+ {d.name}</button>)}
          </div>
          <div className="row">
            <button className="small" onClick={addTransform}>+ Transform node{selected ? ' (after selected)' : ''}</button>
          </div>
          <div className="row">
            <button className="primary" disabled={!flow.nodes.some((n) => n.kind === 'transform') || !!busy} onClick={runAndDescribe}>Run & describe flow</button>
            <button className="link small" onClick={() => s.set({ manualDataflow: { nodes: [], edges: [] }, manualResults: {}, manualTask: '', manualSelectedId: null })}>clear</button>
          </div>
          <Busy k="p2" />
        </section>
        {s.manualTask && (
          <section className="panel">
            <h3>Task <span className="muted small">derived from your flow</span></h3>
            <div className="prose">{s.manualTask}</div>
          </section>
        )}
        {flow.nodes.some((n) => n.kind === 'transform' && n.subtask) && (
          <section className="panel">
            <h3>Subtasks</h3>
            <ol className="subtasks">
              {flow.nodes.filter((n) => n.kind === 'transform').map((n) => (
                <li key={n.id}><button className="subtask" onClick={() => s.set({ manualSelectedId: n.id })}><strong>{n.title}</strong><div className="small">{n.subtask || <em>not described yet</em>}</div></button></li>
              ))}
            </ol>
          </section>
        )}
      </aside>
      <main className="center">
        {flow.nodes.length ? (
          <FlowCanvas
            flow={flow}
            selectedId={s.manualSelectedId}
            results={s.manualResults}
            onSelect={(id) => s.set({ manualSelectedId: id })}
            onConnect={(c) => !flow.edges.some((e) => e.source === c.source && e.target === c.target) && setFlow({ ...flow, edges: [...flow.edges, c] })}
            onDeleteEdge={(c) => setFlow({ ...flow, edges: flow.edges.filter((e) => !(e.source === c.source && e.target === c.target)) })}
            onMove={(id, position) => s.set({ manualDataflow: { ...flow, nodes: flow.nodes.map((n) => (n.id === id ? { ...n, position } : n)) } })}
          />
        ) : (
          <div className="empty muted">Add a dataset source to start.</div>
        )}
      </main>
      <aside className="right">
        {selected ? <ManualInspector key={selected.id} node={selected} onPatch={(p) => patchNode(selected.id, p)} onRemove={() => removeNode(selected.id)} /> : <div className="empty muted">Select a node to edit it.</div>}
      </aside>
    </div>
  );
}

function ManualInspector({ node, onPatch, onRemove }: { node: FlowNode; onPatch: (p: Partial<FlowNode>) => void; onRemove: () => void }) {
  const res = useStore((s) => s.manualResults[node.id]);
  const [focus, setFocus] = useState<InspectionFocus>('table');
  return (
    <div className="inspector">
      <div className="row between">
        {node.kind === 'source' ? <h2>▤ {node.dataset}</h2> : <input className="title-input" value={node.title} onChange={(e) => onPatch({ title: e.target.value })} />}
        <button className="link small" onClick={onRemove}>delete node</button>
      </div>
      {node.kind === 'transform' && (
        <section className="panel">
          <h3>Code</h3>
          <p className="muted small">inputs = one array of rows per incoming edge, in the order edges were connected. Return an array of row objects.</p>
          <CodeMirror value={node.code} extensions={[javascript()]} onChange={(code) => onPatch({ code })} basicSetup={{ lineNumbers: true, foldGutter: false }} />
          {node.subtask && <p className="small"><span className="muted">Description: </span>{node.subtask}</p>}
        </section>
      )}
      {res && !res.ok && <div className="err">⚠ {res.error}</div>}
      {res?.ok && res.table && (
        <section className="panel">
          <h3>Processed data</h3>
          <FocusTabs focus={focus} onChange={setFocus} />
          <OutputView table={res.table} focus={focus} />
        </section>
      )}
    </div>
  );
}
