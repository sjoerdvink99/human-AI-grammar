// r3 (artifact graph) as a node-link view. Clicking is `[human select]`: click = single selection,
// Shift/⌘/Ctrl-click = add to a multi-selection (used by P8, P10, P12).
import { useMemo } from 'react';
import { ReactFlow, Background, Controls, Handle, Position, type Node, type Edge, type NodeProps } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { useSession } from '../store';
import { svgDataUri } from '../lib/execute';
import type { ChartNode } from '../lib/types';

const W = 200;
const H = 170;

export const ORIGIN_LABEL: Record<ChartNode['origin'], string> = {
  root: 'start',
  modify: 'AI edit',
  widgets: 'widgets',
  combine: 'combine',
  blend: 'AI blend',
  extract: 'AI extract',
  'compare-followup': 'from comparison',
};

type ChartNodeData = { node: ChartNode; selected: boolean; primary: boolean; order: number };

function ChartNodeCard({ data }: NodeProps<Node<ChartNodeData>>) {
  const { node, selected, primary, order } = data;
  return (
    <div className={`gnode ${selected ? 'selected' : ''} ${primary ? 'primary' : ''} ${node.error ? 'error' : ''}`}>
      <Handle type="target" position={Position.Top} />
      <div className="gnode-head">
        <span className="gnode-id">{node.id}</span>
        <span className={`badge origin-${node.origin}`}>{ORIGIN_LABEL[node.origin]}</span>
        {selected && order > 0 && <span className="gnode-order">{order}</span>}
      </div>
      <div className="gnode-thumb">
        {node.svg ? <img src={svgDataUri(node.svg)} alt={node.label} draggable={false} /> : <div className="gnode-err">⚠ {node.error ?? 'not rendered'}</div>}
      </div>
      <div className="gnode-label" title={node.instruction ?? node.label}>{node.label}</div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { chart: ChartNodeCard };

export function GraphView() {
  const { state, dispatch } = useSession();
  const { graph, selection } = state;

  const { nodes, edges } = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'TB', nodesep: 30, ranksep: 50 });
    g.setDefaultEdgeLabel(() => ({}));
    graph.nodes.forEach((n) => g.setNode(n.id, { width: W, height: H }));
    graph.edges.forEach((e) => g.setEdge(e.source, e.target));
    dagre.layout(g);
    const primary = selection[selection.length - 1];
    const nodes: Node<ChartNodeData>[] = graph.nodes.map((n) => {
      const p = g.node(n.id);
      return {
        id: n.id,
        type: 'chart',
        position: { x: p.x - W / 2, y: p.y - H / 2 },
        data: { node: n, selected: selection.includes(n.id), primary: n.id === primary, order: selection.length > 1 ? selection.indexOf(n.id) + 1 : 0 },
        draggable: false,
      };
    });
    const edges: Edge[] = graph.edges.map((e) => ({ id: `${e.source}-${e.target}`, source: e.source, target: e.target, animated: false }));
    return { nodes, edges };
  }, [graph, selection]);

  return (
    <div className="graph-view">
      <ReactFlow
        key={graph.nodes.length /* refit the view whenever charts are added or removed */}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ maxZoom: 1 }}
        minZoom={0.2}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(ev, n) => {
          const multi = ev.shiftKey || ev.metaKey || ev.ctrlKey;
          if (multi) {
            const has = selection.includes(n.id);
            dispatch({ type: 'select', ids: has ? selection.filter((id) => id !== n.id) : [...selection, n.id] });
          } else dispatch({ type: 'select', ids: [n.id] });
        }}
        onPaneClick={() => dispatch({ type: 'select', ids: [] })}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} />
        <Controls showInteractive={false} />
      </ReactFlow>
      {graph.nodes.length === 0 && <div className="graph-empty">The exploration graph is empty. Start with a chart →</div>}
    </div>
  );
}
