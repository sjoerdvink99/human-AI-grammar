import { useCallback, useEffect, useRef, useState } from 'react';
import { Background, Controls, MiniMap, ReactFlow, useReactFlow, type XYPosition } from '@xyflow/react';
import { useStore } from '../store';
import { copySubgraph, NODE_W } from '../tools';
import { TextNode } from './TextNode';

const nodeTypes = { text: TextNode };

/** The main view: owns the active canvas (artifact graph). Processes 1, 12, 13, 21 happen here directly. */
export function CanvasView() {
  const cid = useStore((s) => s.activeId);
  const canvas = useStore((s) => s.canvases[s.activeId]);
  const st = useStore.getState;
  const { screenToFlowPosition, setViewport, fitView } = useReactFlow();
  const mouse = useRef<XYPosition>({ x: 0, y: 0 });
  const [menu, setMenu] = useState<{ x: number; y: number; flow: XYPosition } | null>(null);

  // restore per-canvas viewport on canvas switch
  useEffect(() => {
    const c = st().canvases[cid];
    if (c?.viewport) setViewport(c.viewport);
    else setTimeout(() => fitView({ maxZoom: 1, padding: 0.4 }), 30);
  }, [cid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Process 1: human specifies a new node
  const addNodeAt = useCallback((flow: XYPosition) => {
    st().addNode(cid, { x: flow.x - NODE_W / 2, y: flow.y - 30 }, { text: '' }, true);
  }, [cid, st]);

  // Process 21: copy selection (Cmd/Ctrl+C) and paste at the mouse location (Cmd/Ctrl+V)
  const copy = useCallback(() => {
    const c = st().canvases[cid];
    const clip = copySubgraph(c.nodes, c.edges, new Set(c.nodes.filter((n) => n.selected).map((n) => n.id)));
    if (clip) st().setClipboard(clip);
  }, [cid, st]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, [contenteditable]')) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'c') { if (window.getSelection()?.toString()) return; copy(); }
      if (e.key === 'v') { e.preventDefault(); st().paste(cid, mouse.current); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cid, copy, st]);

  if (!canvas) return null;

  return (
    <div
      className="canvas-wrap"
      onMouseMove={(e) => (mouse.current = screenToFlowPosition({ x: e.clientX, y: e.clientY }))}
      onClick={() => setMenu(null)}
    >
      <ReactFlow
        nodes={canvas.nodes}
        edges={canvas.edges}
        nodeTypes={nodeTypes}
        onNodesChange={(ch) => st().onNodesChange(cid, ch)}
        onEdgesChange={(ch) => st().onEdgesChange(cid, ch)}
        onConnect={(c) => st().onConnect(cid, c)}
        onMoveEnd={(_, v) => st().saveViewport(cid, v)}
        zoomOnDoubleClick={false}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).classList.contains('react-flow__pane')) addNodeAt(screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, flow: screenToFlowPosition({ x: e.clientX, y: e.clientY }) });
        }}
        minZoom={0.1}
        maxZoom={2}
        deleteKeyCode={['Delete', 'Backspace']}
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        selectionKeyCode="Shift"
        defaultEdgeOptions={{ style: { strokeWidth: 1.5 } }}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeStrokeWidth={3} />
      </ReactFlow>

      {menu && (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { addNodeAt(menu.flow); setMenu(null); }}>＋ New node here</button>
          <button disabled={!useStore.getState().clipboard} onClick={() => { st().paste(cid, menu.flow); setMenu(null); }}>
            📋 Paste {useStore.getState().clipboard ? `${useStore.getState().clipboard!.nodes.length} node(s) ` : ''}here
          </button>
        </div>
      )}
    </div>
  );
}

export function useCopySelection() {
  return () => {
    const s = useStore.getState();
    const c = s.canvases[s.activeId];
    const clip = copySubgraph(c.nodes, c.edges, new Set(c.nodes.filter((n) => n.selected).map((n) => n.id)));
    if (clip) s.setClipboard(clip);
    return clip;
  };
}
