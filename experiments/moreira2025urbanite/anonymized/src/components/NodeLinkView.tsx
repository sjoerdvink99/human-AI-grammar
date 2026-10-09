// Generic left-to-right node-link view for graph representations (r5, r8, r10, r29).
import type { Edge } from '../../shared/types.ts';
import { layout } from '../lib/graph.ts';

export interface ViewNode {
  id: string;
  label: string;
  sub?: string;
  tone?: 'default' | 'muted' | 'accent' | 'done';
}

interface Props {
  nodes: ViewNode[];
  edges: Edge[];
  selected?: string | null;
  checked?: Set<string>;
  onClick?: (id: string) => void;
  onToggle?: (id: string) => void;
  positions?: Map<string, { x: number; y: number }>;
  nodeWidth?: number;
}

const H = 54;
const GAP_X = 46;
const GAP_Y = 18;

export function NodeLinkView({ nodes, edges, selected, checked, onClick, onToggle, positions, nodeWidth = 170 }: Props) {
  const pos = positions ?? layout(nodes.map((n) => ({ id: n.id, title: n.label })), edges);
  const W = nodeWidth;
  const px = (id: string) => (pos.get(id)?.x ?? 0) * (W + GAP_X) + 10;
  const py = (id: string) => (pos.get(id)?.y ?? 0) * (H + GAP_Y) + 10;
  const width = Math.max(...nodes.map((n) => px(n.id) + W + 10), 200);
  const height = Math.max(...nodes.map((n) => py(n.id) + H + 10), 80);
  if (nodes.length === 0) return <div className="empty">No nodes</div>;
  return (
    <div className="graph-scroll">
      <svg width={width} height={height} className="nodelink">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a94a6" />
          </marker>
        </defs>
        {edges
          .filter((e) => pos.has(e.from) && pos.has(e.to))
          .map((e) => {
            const x1 = px(e.from) + W, y1 = py(e.from) + H / 2, x2 = px(e.to), y2 = py(e.to) + H / 2;
            const mx = (x1 + x2) / 2;
            return <path key={`${e.from}-${e.to}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`} className="edge" markerEnd="url(#arrow)" />;
          })}
        {nodes.map((n) => {
          const isChecked = checked ? checked.has(n.id) : true;
          return (
            <g key={n.id} transform={`translate(${px(n.id)},${py(n.id)})`} className={`node tone-${n.tone ?? 'default'} ${selected === n.id ? 'selected' : ''} ${isChecked ? '' : 'unchecked'}`} onClick={() => (onToggle ? onToggle(n.id) : onClick?.(n.id))}>
              <rect width={W} height={H} rx={8} />
              {checked && (
                <g transform="translate(8,8)">
                  <rect width={14} height={14} rx={3} className="cb" />
                  {isChecked && <path d="M3 7 L6 10 L11 4" className="cb-mark" />}
                </g>
              )}
              <foreignObject x={checked ? 26 : 8} y={4} width={W - (checked ? 32 : 14)} height={H - 8}>
                <div className="node-label">
                  <div className="node-title">{n.label}</div>
                  {n.sub && <div className="node-sub">{n.sub}</div>}
                </div>
              </foreignObject>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
