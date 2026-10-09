import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useRef } from 'react';
import { resetToExample, useStore } from './store';
import { NODE_LABELS } from './defaults';
import type { NodeKind } from './types';
import { TabularNode, TextFieldsNode } from './components/nodes/InputNodes';
import { ChatTurnNode, PromptNode, SplitNode } from './components/nodes/PromptNodes';
import { CodeEvalNode, LLMExtractNode, LLMScorerNode, SimpleEvalNode } from './components/nodes/EvalNodes';
import { InspectNode, VisNode } from './components/nodes/ViewNodes';
import { InspectorPanel, TableModal } from './components/Inspector';
import { Drilldown, SelectionCard } from './components/Drilldown';

const nodeTypes = {
  textfields: TextFieldsNode,
  tabular: TabularNode,
  prompt: PromptNode,
  chat: ChatTurnNode,
  split: SplitNode,
  simpleeval: SimpleEvalNode,
  codeeval: CodeEvalNode,
  llmscorer: LLMScorerNode,
  llmextract: LLMExtractNode,
  inspect: InspectNode,
  vis: VisNode,
};

const MENU: [string, NodeKind[]][] = [
  ['Inputs', ['textfields', 'tabular']],
  ['Prompts', ['prompt', 'chat', 'split']],
  ['Evaluators', ['simpleeval', 'codeeval', 'llmscorer', 'llmextract']],
  ['Views', ['inspect', 'vis']],
];

function Toolbar() {
  const addNode = useStore((s) => s.addNode);
  const loadFlow = useStore((s) => s.loadFlow);
  const rf = useReactFlow();
  const file = useRef<HTMLInputElement>(null);
  const add = (k: NodeKind) => {
    const p = rf.screenToFlowPosition({ x: window.innerWidth / 2 - 150 + Math.random() * 60, y: window.innerHeight / 2 - 100 + Math.random() * 60 });
    addNode(k, p);
  };
  const exportFlow = () => {
    const { nodes, edges, records, evalRuns } = useStore.getState();
    const blob = new Blob([JSON.stringify({ nodes, edges, records, evalRuns }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'flow.json';
    a.click();
  };
  return (
    <header className="toolbar">
      <span className="brand">System X</span>
      {MENU.map(([group, kinds]) => (
        <div key={group} className="menu">
          <span className="menu-title">{group}</span>
          {kinds.map((k) => (
            <button key={k} onClick={() => add(k)} className={`add add-${k}`}>
              + {NODE_LABELS[k]}
            </button>
          ))}
        </div>
      ))}
      <div className="spacer" />
      <button onClick={exportFlow}>Export</button>
      <button onClick={() => file.current?.click()}>Import</button>
      <input
        ref={file}
        type="file"
        accept=".json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const j = JSON.parse(await f.text());
            if (!Array.isArray(j.nodes) || !Array.isArray(j.edges)) throw new Error('not a flow file');
            loadFlow(j);
            setTimeout(() => rf.fitView(), 50);
          } catch (err: any) {
            alert(`Could not import: ${err.message}`);
          }
          e.target.value = '';
        }}
      />
      <button
        onClick={() => {
          if (confirm('Replace the current flow with the example flow?')) {
            resetToExample();
            setTimeout(() => rf.fitView(), 50);
          }
        }}
      >
        Example
      </button>
    </header>
  );
}

function Canvas() {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect } = useStore();
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      fitView
      minZoom={0.2}
      deleteKeyCode={['Backspace', 'Delete']}
      defaultEdgeOptions={{ animated: false, style: { strokeWidth: 2 } }}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} />
      <MiniMap pannable zoomable />
      <Controls />
    </ReactFlow>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <div className="app">
        <Toolbar />
        <main className="main">
          <div className="canvas">
            <Canvas />
            <SelectionCard />
          </div>
          <InspectorPanel />
        </main>
        <TableModal />
        <Drilldown />
      </div>
    </ReactFlowProvider>
  );
}
