import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect } from 'react';
import { Palette } from './components/Palette';
import { Toolbar } from './components/Toolbar';
import { CategorizerNode } from './nodes/CategorizerNode';
import { CorpusNode } from './nodes/CorpusNode';
import { EncoderNode } from './nodes/EncoderNode';
import { ExplorerNode } from './nodes/ExplorerNode';
import { FlowNode } from './nodes/FlowNode';
import { MapperNode } from './nodes/MapperNode';
import { useStore } from './store';
import type { ComponentType } from './types';

const nodeTypes = { corpus: CorpusNode, encoder: EncoderNode, explorer: ExplorerNode, categorizer: CategorizerNode, mapper: MapperNode, flow: FlowNode };

function Canvas() {
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, isValidConnection, addNode, toast, notify } = useStore();
  const { screenToFlowPosition, fitView } = useReactFlow();

  const add = useCallback((t: ComponentType, pos?: { x: number; y: number }) => {
    if ((t as string) === '__starter') {
      const s = useStore.getState();
      const a = s.addNode('corpus', { x: 0, y: 0 });
      const b = s.addNode('encoder', { x: 360, y: 0 });
      const c = s.addNode('explorer', { x: 740, y: 0 });
      s.onConnect({ source: a, target: b, sourceHandle: null, targetHandle: null });
      s.onConnect({ source: b, target: c, sourceHandle: null, targetHandle: null });
      setTimeout(() => fitView({ padding: 0.2 }), 50);
      return;
    }
    addNode(t, pos ?? screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 3 }));
  }, [addNode, screenToFlowPosition, fitView]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(null), 5000);
    return () => clearTimeout(t);
  }, [toast, notify]);

  return (
    <div className="main">
      <Palette onAdd={add} />
      <div className="canvas" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
        onDrop={(e) => {
          e.preventDefault();
          const t = e.dataTransfer.getData('application/x-component') as ComponentType;
          if (t) add(t, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}>
        <ReactFlow
          nodes={nodes} edges={edges} nodeTypes={nodeTypes}
          onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          isValidConnection={isValidConnection} minZoom={0.2} maxZoom={1.5}
          defaultViewport={{ x: 40, y: 40, zoom: 0.9 }}
          deleteKeyCode={['Delete']}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
        {!nodes.length && (
          <div className="empty">
            <p>Drag components from the left onto the canvas and connect their ports.</p>
            <button className="btn" onClick={() => add('__starter' as ComponentType)}>Start with Corpus → Encoder → Explorer</button>
          </div>
        )}
      </div>
      {toast && <div className="toast" onClick={() => notify(null)}>{toast}</div>}
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Toolbar />
      <Canvas />
    </ReactFlowProvider>
  );
}
