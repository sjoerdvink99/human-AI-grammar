/**
 * The node canvas (canvas_N). Hosts node creation (1), spatial organization (12),
 * grouping and connecting (13), extraction drops (10), semantic dive (15),
 * and copy/paste between canvases (21).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  useStore as useFlowStore,
  type NodeTypes,
  type XYPosition,
} from '@xyflow/react';
import { useStore } from '../store';
import { CanvasIdContext } from '../canvasContext';
import { createNode, extractText, scheduleTopicUpdate, semanticDive } from '../actions';
import { levelForZoom } from '../semantic';
import { pathTo } from '../hierarchy';
import type { AppNode } from '../types';
import { TextNode } from './TextNode';
import { ResponseNode, EXTRACT_MIME } from './ResponseNode';
import { QuestionsNode } from './QuestionsNode';
import { GroupNode } from './GroupNode';
import { Spinner } from './common';

const nodeTypes: NodeTypes = { text: TextNode, response: ResponseNode, questions: QuestionsNode, group: GroupNode };

export function CanvasView() {
  const cid = useStore((s) => s.activeCanvasId);
  const canvas = useStore((s) => s.canvases[s.activeCanvasId]);
  const canvases = useStore((s) => s.canvases);
  const { onNodesChange, onEdgesChange, onConnect, groupNodes, copy, paste, setActive, clipboard } = useStore();
  const rf = useReactFlow<AppNode>();
  const mouse = useRef<XYPosition>({ x: 0, y: 0 });
  const [toast, setToast] = useState('');
  const zoom = useFlowStore((s) => s.transform[2]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 1800);
  };


  const selectedIds = canvas.nodes.filter((n) => n.selected).map((n) => n.id);
  const groupable = canvas.nodes.filter((n) => n.selected && n.type !== 'group' && !n.parentId);

  const doCopy = useCallback(() => {
    const k = copy(cid, useStore.getState().canvases[cid].nodes.filter((n) => n.selected).map((n) => n.id));
    if (k) flash(`Copied ${k} node${k > 1 ? 's' : ''} — open another canvas and paste`);
  }, [cid, copy]);

  const doPaste = useCallback(
    (at?: XYPosition) => {
      const ids = paste(cid, at ?? mouse.current);
      if (ids.length) {
        flash(`Pasted ${ids.length} node${ids.length > 1 ? 's' : ''}`);
        scheduleTopicUpdate(cid);
      }
    },
    [cid, paste],
  );

  // Process 21: Ctrl/⌘+C, Ctrl/⌘+V
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea')) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const textSelected = !!window.getSelection()?.toString();
      if (e.key === 'c' && !textSelected) doCopy();
      if (e.key === 'v') {
        e.preventDefault();
        doPaste();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doCopy, doPaste]);

  const path = pathTo(canvases, cid);

  return (
    <CanvasIdContext.Provider value={cid}>
      <div
        className="canvas-wrap"
        onMouseMove={(e) => (mouse.current = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }))}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(EXTRACT_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        // Process 10: drag a highlighted passage onto the canvas.
        onDrop={(e) => {
          const raw = e.dataTransfer.getData(EXTRACT_MIME);
          if (!raw) return;
          e.preventDefault();
          const { responseId, text } = JSON.parse(raw) as { responseId: string; text: string };
          extractText(cid, responseId, text, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
          window.getSelection()?.removeAllRanges();
        }}
      >
        <ReactFlow<AppNode>
          key={cid}
          nodes={canvas.nodes}
          edges={canvas.edges}
          nodeTypes={nodeTypes}
          onNodesChange={(ch) => onNodesChange(cid, ch)}
          onEdgesChange={(ch) => onEdgesChange(cid, ch)}
          onConnect={(c) => onConnect(cid, c)}
          // Remounted per canvas (key), so each canvas is fitted into view once its nodes are measured.
          fitView
          fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={2}
          selectionOnDrag={false}
          multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
          defaultEdgeOptions={{ type: 'default' }}
          // Process 1: double-click empty canvas to create a node.
          onDoubleClick={(e) => {
            if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return;
            createNode(cid, rf.screenToFlowPosition({ x: e.clientX - 120, y: e.clientY - 30 }));
          }}
          // Process 15: double-click a node to dive into it.
          onNodeDoubleClick={(e, node) => {
            const t = e.target as HTMLElement;
            if (node.type === 'group' || t.closest('.text-selectable, input, textarea, button')) return;
            if (node.type === 'text' && node.data.editing) return;
            void semanticDive(cid, node.id);
          }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable />
          <Panel position="top-left" className="canvas-header">
            <div className="breadcrumbs">
              {path.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && <span className="sep">›</span>}
                  <button className={c.id === cid ? 'current' : ''} onClick={() => setActive(c.id)}>
                    {c.topic}
                  </button>
                </span>
              ))}
              {canvas.topicStatus === 'loading' && <Spinner label="updating topic" />}
            </div>
          </Panel>
          <Panel position="top-right" className="canvas-actions">
            <button
              onClick={() => {
                const el = document.querySelector('.canvas-wrap')!.getBoundingClientRect();
                createNode(cid, rf.screenToFlowPosition({ x: el.left + el.width / 2 - 120, y: el.top + el.height / 3 }));
              }}
            >
              + Node
            </button>
            <button disabled={groupable.length < 2} onClick={() => groupNodes(cid, groupable.map((n) => n.id))} title="Group the selected nodes">
              Group
            </button>
            <button disabled={!selectedIds.length} onClick={doCopy} title="Copy selected nodes with their connections (⌘/Ctrl+C)">
              Copy
            </button>
            <button
              disabled={!clipboard}
              onClick={() => {
                const el = document.querySelector('.canvas-wrap')!.getBoundingClientRect();
                doPaste(rf.screenToFlowPosition({ x: el.left + el.width / 2, y: el.top + el.height / 2 }));
              }}
              title="Paste (⌘/Ctrl+V at the mouse position)"
            >
              Paste
            </button>
          </Panel>
          <Panel position="bottom-center" className="zoom-legend">
            Zoom {Math.round(zoom * 100)}% · responses show <b>{levelForZoom(zoom)}</b>
          </Panel>
          {!canvas.nodes.length && (
            <Panel position="top-center" className="empty-hint">
              Double-click anywhere to create a node with a topic, statement, or question.
            </Panel>
          )}
          {toast && (
            <Panel position="bottom-right" className="toast">
              {toast}
            </Panel>
          )}
        </ReactFlow>
      </div>
    </CanvasIdContext.Provider>
  );
}
