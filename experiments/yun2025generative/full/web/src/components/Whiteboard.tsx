// tool_2 (interactive whiteboard library): renders insights_whiteboard with @xyflow/react.
import { useEffect, useMemo, useState } from 'react';
import { Background, Controls, MiniMap, ReactFlow, useNodesState, type Node, type NodeProps } from '@xyflow/react';
import type { InsightsWidget, StickyNote } from '../api';

const COLORS = ['#fff3a3', '#c9f2d3', '#cfe3ff', '#ffd6e0', '#e6d9ff', '#ffe0b8'];

type StickyData = { note: StickyNote; color: string; selected: boolean };
type ThemeData = { theme: string; count: number; color: string };

function StickyNode({ data }: NodeProps<Node<StickyData>>) {
  return (
    <div className={`sticky ${data.selected ? 'sel' : ''}`} style={{ background: data.color }}>
      <div className="sticky-text">{data.note.text}</div>
      {data.note.sourcePageTitle && <div className="sticky-src">— {data.note.sourcePageTitle}</div>}
    </div>
  );
}

function ThemeNode({ data }: NodeProps<Node<ThemeData>>) {
  return (
    <div className="theme-group" style={{ borderColor: data.color }}>
      <div className="theme-head" style={{ background: data.color }}>{data.theme} <span className="muted">· {data.count}</span></div>
    </div>
  );
}

const nodeTypes = { sticky: StickyNode, theme: ThemeNode };

export default function Whiteboard({ widget, selectedNote, onSelectNote, onMoved }: {
  widget: InsightsWidget;
  selectedNote: string | null;
  onSelectNote: (id: string | null) => void;
  onMoved: (notes: { id: string; x: number; y: number }[], groups: { theme: string; x: number; y: number }[]) => void;
}) {
  const initial = useMemo(() => buildNodes(widget, selectedNote), [widget.id, widget.status, widget.stickyNotes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initial);
  const [ready, setReady] = useState(false);

  useEffect(() => setNodes(initial), [initial, setNodes]);
  useEffect(() => {
    setNodes((ns) => ns.map((n) => (n.type === 'sticky' ? { ...n, data: { ...n.data, selected: n.id === selectedNote } } : n)));
  }, [selectedNote, setNodes]);

  return (
    <div className="whiteboard">
      <ReactFlow
        nodes={nodes}
        edges={[]}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onInit={() => setReady(true)}
        fitView
        minZoom={0.2}
        onNodeClick={(_, n) => n.type === 'sticky' && onSelectNote(n.id === selectedNote ? null : n.id)}
        onPaneClick={() => onSelectNote(null)}
        onNodeDragStop={(_, node) => {
          if (!ready) return;
          if (node.type === 'sticky') onMoved([{ id: node.id, x: node.position.x, y: node.position.y }], []);
          else onMoved([], [{ theme: (node.data as ThemeData).theme, x: node.position.x, y: node.position.y }]);
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable />
      </ReactFlow>
    </div>
  );
}

function buildNodes(w: InsightsWidget, selectedNote: string | null): Node[] {
  const nodes: Node[] = [];
  w.groups.forEach((g, gi) => {
    const color = COLORS[gi % COLORS.length];
    const gid = `group-${gi}`;
    nodes.push({
      id: gid, type: 'theme', position: { x: g.x, y: g.y },
      data: { theme: g.theme, count: w.stickyNotes.filter((n) => n.theme === g.theme).length, color },
      style: { width: g.width, height: g.height }, dragHandle: '.theme-head',
    });
    for (const n of w.stickyNotes.filter((s) => s.theme === g.theme)) {
      nodes.push({
        id: n.id, type: 'sticky', parentId: gid, extent: 'parent', position: { x: n.x, y: n.y },
        data: { note: n, color, selected: n.id === selectedNote },
      });
    }
  });
  return nodes;
}
