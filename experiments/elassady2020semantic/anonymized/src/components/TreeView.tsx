import { clusterColor } from '../lib/colors';
import { depthOf } from '../lib/tree';
import type { ClusterTree, DTNode } from '../lib/types';

interface Props {
  root: DTNode; // r10
  tree: ClusterTree; // r8 (for cluster names)
  selected: string | null; // r13
  onSelect: (id: string) => void; // [human select]
}

const NW = 118;
const NH = 50;
const GX = 12;
const GY = 46;

interface Placed {
  node: DTNode;
  x: number;
  y: number;
}

/** [tool_4 translate] r10 → r12: top-down decision-tree diagram. */
export function TreeView({ root, tree, selected, onSelect }: Props) {
  const placed: Placed[] = [];
  let leafX = 0;
  const place = (n: DTNode, depth: number): number => {
    let x: number;
    if (!n.split) x = leafX++ * (NW + GX);
    else x = (place(n.left!, depth + 1) + place(n.right!, depth + 1)) / 2;
    placed.push({ node: n, x, y: depth * (NH + GY) });
    return x;
  };
  place(root, 0);
  const width = Math.max(leafX * (NW + GX) - GX, NW) + 8;
  const height = (depthOf(root) + 1) * (NH + GY) - GY + 8;
  const at = new Map(placed.map((p) => [p.node.id, p]));
  const name = (id: number) => tree.clusters.find((c) => c.id === id)?.name ?? `cluster ${id}`;

  return (
    <div className="tree-wrap">
      {/* scales down to fit the panel; scrolls horizontally only when it would get unreadably small */}
      <svg viewBox={`-4 -4 ${width} ${height}`} className="tree"
        style={{ width: '100%', minWidth: Math.min(width, Math.max(440, width * 0.7)), maxWidth: width, height: 'auto', display: 'block', margin: '0 auto' }}>
        {placed.map(({ node, x, y }) =>
          node.split
            ? (['left', 'right'] as const).map((side) => {
                const c = at.get(node[side]!.id)!;
                return (
                  <g key={node.id + side}>
                    <path d={`M${x + NW / 2},${y + NH} C${x + NW / 2},${y + NH + GY / 2} ${c.x + NW / 2},${c.y - GY / 2} ${c.x + NW / 2},${c.y}`}
                      fill="none" stroke="#9ca3af" />
                    <text x={(x + c.x) / 2 + NW / 2} y={y + NH + GY / 2 + 4} textAnchor="middle" className="edge-label">
                      {side === 'left' ? `≤ ${node.split!.threshold}` : `> ${node.split!.threshold}`}
                    </text>
                  </g>
                );
              })
            : null,
        )}
        {placed.map(({ node, x, y }) => {
          const total = Object.values(node.counts).reduce((s, v) => s + v, 0);
          let off = 0;
          return (
            <g key={node.id} transform={`translate(${x},${y})`} className={'tnode' + (selected === node.id ? ' sel' : '')}
              onClick={() => onSelect(node.id)}>
              <title>{Object.entries(node.counts).map(([k, v]) => `${name(Number(k))}: ${v}`).join('\n')}</title>
              <rect width={NW} height={NH} rx={6} />
              <text x={8} y={17} className="tnode-title">
                {node.split ? clip(node.split.featureName, 16) : `→ ${clip(name(node.prediction), 14)}`}
              </text>
              <text x={8} y={31} className="tnode-sub">{total} docs{node.split ? '' : ` · ${Math.round(((node.counts[node.prediction] ?? 0) / Math.max(total, 1)) * 100)}% pure`}</text>
              {Object.entries(node.counts).map(([k, v]) => {
                const w = ((NW - 16) * v) / Math.max(total, 1);
                const r = <rect key={k} x={8 + off} y={38} width={w} height={6} fill={clusterColor(Number(k))} />;
                off += w;
                return r;
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function clip(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
