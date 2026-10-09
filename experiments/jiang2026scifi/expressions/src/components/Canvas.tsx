// canvas (artifact graph) as a node-link view.
// P1 [human expand]: add blocks, drag links between handles.
// P1 [human modify]: move, delete (Backspace), edit in the BlockEditor.
// P2/P3/P4 [human select]: clicking a block selects the target block for the active mode.
import { useCallback, useEffect, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  applyNodeChanges,
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  type NodeProps,
} from '@xyflow/react';
import type { BlockKind, StoryBlock } from '../../shared/types.ts';
import type { CanvasApi } from '../state/canvasStore.ts';

type BlockNodeData = { block: StoryBlock; isTarget: boolean; targetLabel: string };
type BlockNode = Node<BlockNodeData, 'block'>;

const KIND_LABEL: Record<BlockKind, string> = { plot: 'Plot', character: 'Character', setting: 'Setting' };

function BlockNodeView({ data, selected }: NodeProps<BlockNode>) {
  const { block, isTarget, targetLabel } = data;
  return (
    <div className={`block block-${block.kind} ${selected ? 'is-selected' : ''} ${isTarget ? 'is-target' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="block-head">
        <span className={`kind-chip kind-${block.kind}`}>{KIND_LABEL[block.kind]}</span>
        {isTarget && <span className="target-chip">{targetLabel}</span>}
      </div>
      <div className="block-title">{block.title || 'Untitled'}</div>
      <div className="block-text">{block.text || <em className="muted">Empty — write something in the editor</em>}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { block: BlockNodeView };

interface Props {
  api: CanvasApi;
  selectedId: string | null;
  targetId: string | null;
  targetLabel: string;
  onSelect: (id: string | null) => void;
}

export function Canvas({ api, selectedId, targetId, targetLabel, onSelect }: Props) {
  const { canvas } = api;
  const [nodes, setNodes] = useState<BlockNode[]>([]);

  // sync canvas → React Flow nodes, keeping measured sizes React Flow has recorded
  useEffect(() => {
    setNodes((prev) =>
      canvas.blocks.map((b) => {
        const old = prev.find((n) => n.id === b.id);
        return {
          ...(old ?? {}),
          id: b.id,
          type: 'block' as const,
          position: old?.dragging ? old.position : { x: b.x, y: b.y },
          selected: b.id === selectedId,
          data: { block: b, isTarget: b.id === targetId, targetLabel },
        };
      }),
    );
  }, [canvas.blocks, selectedId, targetId, targetLabel]);

  const edges: Edge[] = canvas.links.map((l) => {
    const s = canvas.blocks.find((b) => b.id === l.source);
    const t = canvas.blocks.find((b) => b.id === l.target);
    const story = s?.kind === 'plot' && t?.kind === 'plot';
    return {
      id: l.id,
      source: l.source,
      target: l.target,
      className: story ? 'edge-story' : 'edge-assoc',
      markerEnd: story ? { type: MarkerType.ArrowClosed } : undefined,
      animated: false,
    };
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<BlockNode>[]) => {
      // live drag, selection and measured sizes stay local; final positions are saved in onNodeDragStop
      setNodes((ns) => applyNodeChanges(changes, ns));
      const removed = changes.filter((c) => c.type === 'remove').map((c) => c.id);
      if (removed.length) {
        api.removeBlocks(removed);
        if (selectedId && removed.includes(selectedId)) onSelect(null);
      }
    },
    [api, onSelect, selectedId],
  );

  const onNodeDragStop = useCallback((_: unknown, node: BlockNode) => api.updateBlock(node.id, { x: node.position.x, y: node.position.y }), [api]);

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const removed = changes.filter((c) => c.type === 'remove').map((c) => c.id);
      if (removed.length) api.removeLinks(removed);
    },
    [api],
  );
  const onConnect = useCallback((c: Connection) => c.source && c.target && api.addLink(c.source, c.target), [api]);

  return (
    <div className="canvas-wrap">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={onNodeDragStop}
        onNodeClick={(_, n) => onSelect(n.id)}
        onPaneClick={() => onSelect(null)}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        minZoom={0.2}
      >
        <Background gap={20} />
        <Controls />
      </ReactFlow>
    </div>
  );
}
