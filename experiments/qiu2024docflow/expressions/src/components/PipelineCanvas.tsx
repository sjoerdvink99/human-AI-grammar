import { Background, Controls, ReactFlow, useReactFlow, type Node } from '@xyflow/react';
import { KIND_INFO, makeNode } from '../defaults';
import { isValidConnection, useApp } from '../store';
import type { NodeKind, PipelineNodeData } from '../types';
import { PipelineNode } from './PipelineNode';

const nodeTypes = { pipeline: PipelineNode };

/** P1 human compose: a palette of node kinds; drag them onto the canvas (or click) and connect the handles. */
export function Palette() {
  const addNode = useApp((s) => s.addNode);
  const nodes = useApp((s) => s.nodes);
  const add = (kind: NodeKind) => {
    if (kind === 'corpus' && nodes.some((n) => n.data.kind === 'corpus')) return alert('The pipeline has one corpus node.');
    addNode(makeNode(kind, 80 + nodes.length * 30, 60 + nodes.length * 30));
  };
  return (
    <aside className="palette">
      <h4>Add step</h4>
      {(Object.keys(KIND_INFO) as NodeKind[]).map((k) => (
        <div
          key={k}
          className="palette-item"
          draggable
          onDragStart={(e) => e.dataTransfer.setData('application/x-node-kind', k)}
          onClick={() => add(k)}
          style={{ borderLeftColor: KIND_INFO[k].color }}
          title={`Inputs: ${KIND_INFO[k].inputs.join(' or ') || 'none'}`}
        >
          <div>{KIND_INFO[k].title}</div>
          <small className="muted">{KIND_INFO[k].inputs.length ? `← ${KIND_INFO[k].inputs.join(' / ')}` : 'source'}</small>
        </div>
      ))}
      <p className="muted small-text">Drag or click to add. Connect a node's right handle to the next node's left handle. Select a node and press Backspace to delete it.</p>
    </aside>
  );
}

export function PipelineCanvas() {
  const { nodes, edges, onNodesChange, onEdgesChange, connect, select, addNode } = useApp();
  const rf = useReactFlow();
  return (
    <div
      className="canvas"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const kind = e.dataTransfer.getData('application/x-node-kind') as NodeKind;
        if (!kind) return;
        if (kind === 'corpus' && nodes.some((n) => n.data.kind === 'corpus')) return alert('The pipeline has one corpus node.');
        const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        addNode(makeNode(kind, p.x, p.y));
      }}
    >
      <ReactFlow<Node<PipelineNodeData>>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={connect}
        isValidConnection={(c) => isValidConnection(nodes, c)}
        onNodeClick={(_, n) => select(n.id)}
        onPaneClick={() => select(null)}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        deleteKeyCode={['Backspace', 'Delete']}
      >
        <Background gap={16} />
        <Controls showInteractive={false} />
      </ReactFlow>
      {nodes.length === 0 && (
        <div className="canvas-empty">Compose a pipeline: add steps from the palette, or click “Starter pipeline”.</div>
      )}
    </div>
  );
}
