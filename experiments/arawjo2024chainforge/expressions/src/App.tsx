import { useEffect, useMemo, useRef } from 'react';
import { Background, Controls, MiniMap, ReactFlow, useReactFlow, type Connection, type Edge } from '@xyflow/react';
import { NODE_TITLES, RESPONSE_PRODUCERS, getNode, responsesInto, useStore, type NodeType } from './store';
import { TextFieldsNode, TableNode } from './nodes/InputNodes';
import { ChatTurnNode, PromptNode } from './nodes/PromptNodes';
import { CodeEvalNode, GroundTruthNode, LLMExtractorNode, LLMScorerNode, SimpleEvalNode } from './nodes/EvalNodes';
import { VisNode } from './nodes/VisNode';
import { InspectorNode } from './nodes/InspectorNode';
import { InspectorModal } from './components/Inspector';
import { NODE_COLORS } from './nodes/Shell';
import { runAll } from './engine/run';
import { clearCache } from './api';
import { download } from './engine/export';
import { EXAMPLES } from './examples';

const nodeTypes = {
  textFields: TextFieldsNode,
  table: TableNode,
  prompt: PromptNode,
  chatTurn: ChatTurnNode,
  simpleEval: SimpleEvalNode,
  groundTruth: GroundTruthNode,
  codeEval: CodeEvalNode,
  llmScorer: LLMScorerNode,
  llmExtractor: LLMExtractorNode,
  vis: VisNode,
  inspector: InspectorNode,
};

const PALETTE_GROUPS: [string, NodeType[]][] = [
  ['Inputs', ['textFields', 'table']],
  ['Generate', ['prompt', 'chatTurn']],
  ['Evaluate', ['simpleEval', 'groundTruth', 'codeEval', 'llmScorer', 'llmExtractor']],
  ['View', ['vis', 'inspector']],
];

const STORAGE_KEY = 'system-x-flow';

function isValidConnection(c: Connection | Edge) {
  const source = getNode(c.source);
  if (!source || c.source === c.target) return false;
  if (c.targetHandle === 'responses') return RESPONSE_PRODUCERS.includes(source.type as NodeType);
  return true;
}

export function App() {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addNode, load, inspectorFor, setInspector, selectedConfiguration, setSelectedConfiguration } = useStore();
  const { screenToFlowPosition, fitView } = useReactFlow();
  const fileRef = useRef<HTMLInputElement>(null);

  // restore and autosave the flow
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        load(JSON.parse(saved));
        return;
      } catch {
        /* ignore */
      }
    }
    load(EXAMPLES['Compare prompts and models (evaluate + plot)']());
  }, [load]);
  useEffect(() => {
    const t = setTimeout(() => {
      const { nodes, edges, outputs } = useStore.getState();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ nodes, edges, outputs }));
      } catch {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ nodes, edges }));
      }
    }, 500);
    return () => clearTimeout(t);
  });

  const add = (type: NodeType) => {
    const pos = screenToFlowPosition({ x: window.innerWidth / 2 - 150, y: window.innerHeight / 2 - 100 });
    addNode(type, { x: pos.x + Math.random() * 40, y: pos.y + Math.random() * 40 });
  };

  const inspected = useMemo(() => {
    if (!inspectorFor) return null;
    const n = getNode(inspectorFor);
    const responses = n?.type === 'inspector' ? responsesInto(inspectorFor) : useStore.getState().outputs[inspectorFor]?.responses ?? [];
    return { title: `Responses — ${n ? NODE_TITLES[n.type as NodeType] : ''}`, responses };
  }, [inspectorFor]);

  return (
    <div className="app">
      <header className="toolbar">
        <strong className="brand">System X · Prompt Flow</strong>
        {PALETTE_GROUPS.map(([label, types]) => (
          <div key={label} className="tool-group">
            <span className="muted">{label}</span>
            {types.map((t) => (
              <button key={t} className="add-btn" style={{ borderColor: NODE_COLORS[t] }} onClick={() => add(t)}>
                + {NODE_TITLES[t]}
              </button>
            ))}
          </div>
        ))}
        <div className="spacer" />
        <button className="run-btn" onClick={() => runAll()} title="Run every prompt and evaluator">
          ▶ Run all
        </button>
        <select
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            load(EXAMPLES[e.target.value]());
            setTimeout(() => fitView(), 50);
          }}
        >
          <option value="">Load example…</option>
          {Object.keys(EXAMPLES).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button className="small-btn" onClick={() => download('flow.json', JSON.stringify({ nodes, edges, outputs: useStore.getState().outputs }, null, 2), 'application/json')}>
          Save flow
        </button>
        <button className="small-btn" onClick={() => fileRef.current?.click()}>
          Open flow
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) load(JSON.parse(await f.text()));
            e.target.value = '';
          }}
        />
        <button
          className="small-btn"
          title="Clear the canvas"
          onClick={() => confirm('Clear the canvas?') && load({ nodes: [], edges: [] })}
        >
          New
        </button>
        <button className="small-btn" title="Forget cached model responses on the server" onClick={() => clearCache()}>
          Clear cache
        </button>
      </header>
      <div className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          isValidConnection={isValidConnection}
          fitView
          minZoom={0.2}
          deleteKeyCode={['Delete']}
          defaultEdgeOptions={{ style: { strokeWidth: 2 } }}
        >
          <Background gap={20} />
          <Controls />
          <MiniMap pannable zoomable nodeColor={(n) => NODE_COLORS[n.type as NodeType] ?? '#999'} />
        </ReactFlow>
      </div>
      {selectedConfiguration && (
        <aside className="selected-config">
          <div className="preview-head">
            <strong>Selected configuration</strong>
            <button className="icon-btn" onClick={() => setSelectedConfiguration(null)}>
              ✕
            </button>
          </div>
          <table className="data-table">
            <tbody>
              {selectedConfiguration.model && (
                <tr>
                  <th>model</th>
                  <td>{selectedConfiguration.model}</td>
                </tr>
              )}
              {Object.entries(selectedConfiguration.vars).map(([k, v]) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{v}</td>
                </tr>
              ))}
              <tr>
                <th>score</th>
                <td>
                  {selectedConfiguration.evaluator}: {selectedConfiguration.summary} (n={selectedConfiguration.nResponses})
                </td>
              </tr>
            </tbody>
          </table>
          <button className="small-btn" onClick={() => navigator.clipboard.writeText(JSON.stringify(selectedConfiguration, null, 2))}>
            Copy as JSON
          </button>
        </aside>
      )}
      {inspected && <InspectorModal title={inspected.title} responses={inspected.responses} onClose={() => setInspector(null)} />}
    </div>
  );
}
