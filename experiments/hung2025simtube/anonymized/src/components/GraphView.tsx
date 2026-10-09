// r20 — artifact graph, shown as a left-to-right node-link tree.
// Clicking a node is the process-2 `human select` step (r21).
import { useMemo } from 'react';
import type { GraphNode, QAGraph } from '../../shared/types.ts';

const W = 240;
const H = 64;
const GAP_X = 70;
const GAP_Y = 18;

interface Placed {
  node: GraphNode;
  x: number;
  y: number;
}

export function layoutTree(graph: QAGraph): { placed: Placed[]; width: number; height: number } {
  const children = new Map<string | null, GraphNode[]>();
  for (const n of graph.nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const placed: Placed[] = [];
  let leaf = 0;
  let maxDepth = 0;
  const visit = (n: GraphNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = children.get(n.id) ?? [];
    let y: number;
    if (!kids.length) {
      y = leaf++ * (H + GAP_Y);
    } else {
      const ys = kids.map((k) => visit(k, depth + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    placed.push({ node: n, x: depth * (W + GAP_X), y });
    return y;
  };
  for (const r of children.get(null) ?? []) visit(r, 0);
  return { placed, width: (maxDepth + 1) * (W + GAP_X), height: Math.max(1, leaf) * (H + GAP_Y) };
}

function clip(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

export function GraphView({ graph, selectedId, onSelect, pendingParent }: { graph: QAGraph; selectedId: string | null; onSelect: (id: string) => void; pendingParent: string | null }) {
  const { placed, width, height } = useMemo(() => layoutTree(graph), [graph]);
  const pos = new Map(placed.map((p) => [p.node.id, p]));
  return (
    <div className="graph-scroll">
      <svg width={width + 20} height={height + 20} className="graph">
        <g transform="translate(10,10)">
          {placed
            .filter((p) => p.node.parentId)
            .map((p) => {
              const parent = pos.get(p.node.parentId!);
              if (!parent) return null;
              const x1 = parent.x + W;
              const y1 = parent.y + H / 2;
              const x2 = p.x;
              const y2 = p.y + H / 2;
              const mx = (x1 + x2) / 2;
              return <path key={`e-${p.node.id}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className="edge" />;
            })}
          {placed.map(({ node, x, y }) => (
            <g
              key={node.id}
              transform={`translate(${x},${y})`}
              className={`node ${node.kind} ${node.origin} ${selectedId === node.id ? 'selected' : ''} ${pendingParent === node.id ? 'pending' : ''}`}
              onClick={() => onSelect(node.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(node.id)}
            >
              <rect width={W} height={H} rx={10} />
              <foreignObject x={10} y={6} width={W - 20} height={H - 12}>
                <div className="node-text">
                  <div className="node-label">{clip(node.label, 80)}</div>
                  <div className="node-body">{clip(node.body.replace(/\s+/g, ' '), 70)}</div>
                </div>
              </foreignObject>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
