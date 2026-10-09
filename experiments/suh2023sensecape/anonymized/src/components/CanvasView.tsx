import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeChangeset,
  type NodeChangeset,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import type { XY } from '../types';
import { NodeCard, type CardNode } from './NodeCard';

const nodeTypes = { card: NodeCard };

interface Props {
  canvasId: string;
  /** called with ids of selected nodes (used by the split view, P21) */
  onSelectionIds?: (ids: string[]) => void;
  /** when set, a click on the empty pane reports a flow position (P21 drop target r54) */
  onPanePick?: (at: XY) => void;
  /** double-click on empty pane adds a note there (P1) */
  allowPaneAdd?: boolean;
}

function Inner({ canvasId, onSelectionIds, onPanePick, allowPaneAdd }: Props) {
  const canvas = useStore((s) => s.canvases[canvasId]);
  const { moveNodes, deleteNodes, connect, patchCanvas, addText } = useStore.getState();
  const rf = useReactFlow();
  const [nodes, setNodes] = useState<CardNode[]>([]);

  // sync store graph (r1) + layout (r30) into local React Flow state, keeping measurement/selection
  useEffect(() => {
    if (!canvas) return;
    setNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]));
      return canvas.nodes.map((n) => {
        const p = byId.get(n.id);
        return {
          ...(p ?? {}),
          id: n.id,
          type: 'card' as const,
          position: p?.dragging ? p.position : canvas.positions[n.id] ?? { x: 0, y: 0 },
          data: { node: n, canvasId },
          selected: p?.selected ?? false,
        };
      });
    });
  }, [canvas, canvasId]);

  const edges: Edge[] = useMemo(
    () =>
      (canvas?.edges ?? []).map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: canvas.nodes.find((n) => n.id === e.target)?.status === 'pending',
      })),
    [canvas],
  );

  const onNodesChange = useCallback(
    (changeset: NodeChangeset<CardNode>) => {
      const changes = changeset.toArray();
      const selChanged = changes.some((c) => c.type === 'select');
      setNodes((nds) => {
        const next = changeset.applyTo(nds);
        if (selChanged) queueMicrotask(() => onSelectionIds?.(next.filter((n) => n.selected).map((n) => n.id)));
        return next;
      });
      // P12: drag end commits positions (r30_1 -> r30_2)
      const moved: Record<string, XY> = {};
      for (const c of changes) if (c.type === 'position' && c.position && !c.dragging) moved[c.id] = c.position;
      if (Object.keys(moved).length) moveNodes(canvasId, moved);
      // P13: delete
      const removed = changes.filter((c) => c.type === 'remove').map((c) => c.id);
      if (removed.length) deleteNodes(canvasId, removed);
    },
    [canvasId, moveNodes, deleteNodes, onSelectionIds],
  );

  const onEdgesChange = useCallback(
    (changeset: EdgeChangeset<Edge>) => {
      const changes = changeset.toArray();
      const removed = new Set(changes.filter((c) => c.type === 'remove').map((c) => c.id));
      if (removed.size) patchCanvas(canvasId, (c) => ({ ...c, edges: c.edges.filter((e) => !removed.has(e.id)) }));
    },
    [canvasId, patchCanvas],
  );

  if (!canvas) return null;

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={(c) => c.source && c.target && connect(canvasId, c.source, c.target)}
      onPaneClick={(e) => onPanePick?.(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }))}
      onDoubleClick={(e) => {
        if (!allowPaneAdd) return;
        const target = e.target as HTMLElement;
        if (!target.classList.contains('react-flow__pane')) return;
        const text = window.prompt('New note');
        if (text) addText(text, 'note', rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
      }}
      zoomOnDoubleClick={false}
      elevateEdgesOnSelect={false}
      deleteKeyCode={['Backspace', 'Delete']}
      minZoom={0.15}
      fitView
      fitViewOptions={{ maxZoom: 1 }}
      className={onPanePick ? 'picking' : ''}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={24} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={3} />
    </ReactFlow>
  );
}

export function CanvasView(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}
