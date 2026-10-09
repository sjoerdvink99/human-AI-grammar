import * as d3 from 'd3';
import { sankey, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey';
import type { CategoryFlow } from '../types';
import { categoryColor } from './CategoryList';

const W = 640;
const H = 380;

type N = { id: string; label: string; level: number };
type L = { source: string; target: string; value: number; key: string };

/** flow_diagram_1: Sankey rendering of category_flow_1; click a node or band to select (flow_selection_1). */
export function Sankey({
  flow,
  selection,
  onSelect,
}: {
  flow: CategoryFlow;
  selection: { type: 'node' | 'link'; id: string } | null;
  onSelect: (s: { type: 'node' | 'link'; id: string } | null) => void;
}) {
  if (!flow.links.length) return <div className="muted pad">Nothing to show with the current flow extent.</div>;
  const nested = d3.scaleOrdinal<string, string>(d3.schemeSet2);
  const layout = sankey<N, L>()
    .nodeId((d) => d.id)
    .nodeAlign((n) => (n as SankeyNode<N, L>).level)
    .nodeWidth(14)
    .nodePadding(12)
    .extent([
      [8, 8],
      [W - 8, H - 8],
    ]);
  const graph = layout({
    nodes: flow.nodes.map((n) => ({ ...n })),
    links: flow.links.map((l) => ({ source: l.source, target: l.target, value: l.rows.length, key: `${l.source}→${l.target}` })),
  });
  const maxLevel = d3.max(flow.nodes, (n) => n.level) ?? 1;
  const nodeColor = (n: SankeyNode<N, L>) => (n.id.startsWith('x:') ? '#cbd5e1' : n.id === 'root' ? '#64748b' : n.id.startsWith('c') ? categoryColor(Number(n.id.slice(1))) : nested(n.id));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart sankey" onClick={(e) => e.target === e.currentTarget && onSelect(null)}>
      {graph.links.map((l: SankeyLink<N, L>) => {
        const active = selection?.type === 'link' && selection.id === l.key;
        const src = l.source as SankeyNode<N, L>;
        return (
          <path
            key={l.key}
            d={sankeyLinkHorizontal()(l) ?? ''}
            fill="none"
            stroke={nodeColor(src)}
            strokeOpacity={active ? 0.75 : selection ? 0.2 : 0.4}
            strokeWidth={Math.max(1, l.width ?? 1)}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelect({ type: 'link', id: l.key })}
          >
            <title>
              {(l.source as N).label} → {(l.target as N).label}: {l.value} documents
            </title>
          </path>
        );
      })}
      {graph.nodes.map((n) => {
        const active = selection?.type === 'node' && selection.id === n.id;
        const right = n.level === maxLevel;
        return (
          <g key={n.id} style={{ cursor: 'pointer' }} onClick={() => onSelect({ type: 'node', id: n.id })}>
            <rect x={n.x0} y={n.y0} width={(n.x1 ?? 0) - (n.x0 ?? 0)} height={Math.max(1, (n.y1 ?? 0) - (n.y0 ?? 0))} fill={nodeColor(n)} stroke={active ? '#111' : 'none'} strokeWidth={2} />
            <text
              x={right ? (n.x0 ?? 0) - 6 : (n.x1 ?? 0) + 6}
              y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2}
              dy="0.35em"
              textAnchor={right ? 'end' : 'start'}
              className="sankey-label"
              fontWeight={active ? 700 : 400}
            >
              {n.label} ({n.value})
            </text>
          </g>
        );
      })}
    </svg>
  );
}
