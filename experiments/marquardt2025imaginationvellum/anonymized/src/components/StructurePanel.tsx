// Process 12: [tool extract] r48 scene graph from the selected region → [tool translate] r49 tree diagram.
import type { GraphNode } from '../types.ts';
import { layoutTree } from '../tools.ts';

export function StructurePanel({ graph }: { graph: GraphNode }) {
  const nodes = layoutTree(graph);
  const width = Math.max(...nodes.map((n) => n.x)) + 200;
  const height = Math.max(...nodes.map((n) => n.y)) + 30;
  return (
    <div className="structure">
      <svg viewBox={`-10 -14 ${width} ${height}`} width={width} height={height}>
        {nodes.filter((n) => n.parent).map((n) => (
          <path key={`l${n.node.id}`} d={`M${n.parent!.x + 8},${n.parent!.y} C${n.parent!.x + 60},${n.parent!.y} ${n.x - 60},${n.y} ${n.x - 4},${n.y}`} fill="none" stroke="#cbd5e1" />
        ))}
        {nodes.map((n) => (
          <g key={n.node.id} transform={`translate(${n.x},${n.y})`}>
            <circle r={4} fill={n.node.children.length ? '#2563eb' : '#94a3b8'} />
            <text x={8} y={4} fontSize={12} fill="#1f2937">{n.node.label.length > 26 ? n.node.label.slice(0, 25) + '…' : n.node.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
