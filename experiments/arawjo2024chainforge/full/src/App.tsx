// prompt_flow / evaluation_flow: the dataflow canvas the user composes (human compose / modify)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection, type Edge, type Node,
} from '@xyflow/react';
import { AppContext, type AppCtx } from './context';
import { TextFieldsNode, TabularNode } from './nodes/InputNodes';
import { PromptNode } from './nodes/PromptNode';
import { SimpleEvalNode, CodeEvalNode, LLMScorerNode, LLMExtractNode } from './nodes/EvalNodes';
import { VisNode, InspectNode } from './nodes/ViewNodes';
import { EXAMPLES, NODE_LABELS, makeNode } from './nodeDefaults';
import { runNode, runPipeline, type FlowApi } from './lib/runner';
import { nodeResponses } from './lib/flow';
import { ResponseInspector, defaultInspection } from './components/ResponseInspector';
import type { InspectionSettings, SelectedConfiguration } from './types';

const nodeTypes = {
  textfields: TextFieldsNode, tabular: TabularNode, prompt: PromptNode, chat: PromptNode,
  simpleEval: SimpleEvalNode, codeEval: CodeEvalNode, llmScorer: LLMScorerNode, llmExtract: LLMExtractNode,
  vis: VisNode, inspect: InspectNode,
};

const PALETTE: { group: string; types: string[] }[] = [
  { group: 'Inputs', types: ['textfields', 'tabular'] },
  { group: 'Generators', types: ['prompt', 'chat'] },
  { group: 'Evaluators', types: ['simpleEval', 'codeEval', 'llmScorer', 'llmExtract'] },
  { group: 'Visualizers', types: ['vis', 'inspect'] },
];

const STORAGE_KEY = 'system-x-flow';

function loadInitial(): { nodes: Node[]; edges: Edge[] } {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    if (s) return JSON.parse(s);
  } catch { /* ignore */ }
  return EXAMPLES['Basic comparison']();
}

function Flow() {
  const initial = useMemo(loadInitial, []);
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const rf = useReactFlow();
  const [models, setModels] = useState<string[]>(['haiku', 'sonnet', 'opus']);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [inspection, setInspection] = useState<InspectionSettings>(defaultInspection);
  const [selected, setSelected] = useState<SelectedConfiguration | null>(null);
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/models').then((r) => r.json()).then((j) => setModels(j.models)).catch(() => {});
  }, []);

  // autosave
  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(STORAGE_KEY, JSON.stringify({ nodes, edges })), 400);
    return () => clearTimeout(t);
  }, [nodes, edges]);

  // Patches written by runs are also kept here so a pipeline sees them before React re-renders.
  const overlay = useRef(new Map<string, Record<string, unknown>>());
  const api: FlowApi = useMemo(() => ({
    getGraph: () => ({
      nodes: rf.getNodes().map((n) => (overlay.current.has(n.id) ? { ...n, data: { ...n.data, ...overlay.current.get(n.id) } } : n)) as any,
      edges: rf.getEdges() as any,
    }),
    update: (id, patch) => {
      overlay.current.set(id, { ...overlay.current.get(id), ...patch });
      rf.updateNodeData(id, patch);
    },
  }), [rf]);

  const ctx: AppCtx = useMemo(() => ({
    run: (id) => runNode(api, id),
    inspect: (id) => setInspecting(id),
    selectConfiguration: (c) => setSelected(c),
    models,
  }), [api, models]);

  const onConnect = useCallback((c: Connection) => setEdges((es) => addEdge({ ...c, animated: false }, es)), [setEdges]);

  const addNode = (type: string) => {
    const center = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const jitter = () => Math.round(Math.random() * 80 - 40);
    setNodes((ns) => [...ns, makeNode(type, { x: center.x - 150 + jitter(), y: center.y - 100 + jitter() }, ns)]);
  };

  const loadFlow = (f: { nodes: Node[]; edges: Edge[] }) => {
    overlay.current.clear();
    setNodes(f.nodes);
    setEdges(f.edges);
    setTimeout(() => rf.fitView({ padding: 0.15 }), 50);
  };

  const saveFile = () => {
    const blob = new Blob([JSON.stringify({ nodes, edges }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'flow.json';
    a.click();
  };

  const inspectNode = inspecting ? nodes.find((n) => n.id === inspecting) : undefined;
  const inspectResponses = inspecting ? nodeResponses({ nodes: nodes as any, edges: edges as any }, inspecting) : [];

  return (
    <AppContext.Provider value={ctx}>
      <div className="app">
        <header className="topbar">
          <strong className="brand">System X</strong>
          <button className="primary" disabled={pipelineRunning} onClick={async () => {
            setPipelineRunning(true);
            try { await runPipeline(api); } catch { /* error shown on node */ } finally { setPipelineRunning(false); }
          }}>{pipelineRunning ? 'Running…' : '▶ Run pipeline'}</button>
          <select value="" onChange={(e) => e.target.value && loadFlow(EXAMPLES[e.target.value]())}>
            <option value="">Examples…</option>
            {Object.keys(EXAMPLES).map((k) => <option key={k}>{k}</option>)}
          </select>
          <button onClick={saveFile}>Save flow</button>
          <button onClick={() => fileRef.current?.click()}>Load flow</button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) loadFlow(JSON.parse(await f.text()));
            e.target.value = '';
          }} />
          <button onClick={() => { if (confirm('Clear the canvas?')) loadFlow({ nodes: [], edges: [] }); }}>Clear</button>
          <div className="spacer" />
          {selected && (
            <div className="selected-config" title={JSON.stringify(selected, null, 2)}>
              <span>★ Selected configuration:</span>
              {Object.entries(selected.config).map(([k, v]) => <span key={k} className="var-tag">{k} = {v.length > 30 ? v.slice(0, 29) + '…' : v}</span>)}
              {Object.entries(selected.summary).map(([k, v]) => <span key={k} className="summary">{k}: {v}</span>)}
              <button className="link-btn" onClick={() => navigator.clipboard?.writeText(JSON.stringify(selected, null, 2))}>copy</button>
              <button className="link-btn" onClick={() => setSelected(null)}>✕</button>
            </div>
          )}
        </header>
        <div className="main">
          <aside className="palette">
            {PALETTE.map((g) => (
              <div key={g.group}>
                <div className="palette-group">{g.group}</div>
                {g.types.map((t) => <button key={t} onClick={() => addNode(t)}>+ {NODE_LABELS[t]}</button>)}
              </div>
            ))}
            <div className="muted tiny help">
              Connect outputs (right) to inputs (left). Prompt variables are written as {'{name}'}. Select a node or edge and press Backspace to delete.
            </div>
          </aside>
          <div className="canvas">
            <ReactFlow
              nodes={nodes} edges={edges} nodeTypes={nodeTypes}
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
              fitView minZoom={0.2} deleteKeyCode={['Backspace', 'Delete']}
            >
              <Background gap={20} />
              <Controls />
              <MiniMap pannable zoomable />
            </ReactFlow>
          </div>
        </div>
        {inspectNode && (
          <div className="modal-bg" onClick={() => setInspecting(null)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-head">
                <strong>Responses — {String(inspectNode.data.name)}</strong>
                <button onClick={() => setInspecting(null)}>Close</button>
              </div>
              <ResponseInspector responses={inspectResponses} settings={inspection} onSettings={setInspection} source={String(inspectNode.data.name)} />
            </div>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
