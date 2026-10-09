import { sankey, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from "d3-sankey";

export interface SNode { id: string; label: string; color: string; column?: number; active?: boolean }
export interface SLink { source: string; target: string; value: number; color?: string }

export function Sankey({
  nodes, links, width = 380, height = 240, onNodeClick, nodeAlign,
}: {
  nodes: SNode[]; links: SLink[]; width?: number; height?: number;
  onNodeClick?: (n: SNode) => void; nodeAlign?: (n: SankeyNode<SNode, SLink>) => number;
}) {
  if (!links.length) return <p className="empty">No flow data yet.</p>;
  const used = new Set(links.flatMap((l) => [l.source, l.target]));
  const gen = sankey<SNode, SLink>()
    .nodeId((d) => d.id)
    .nodeWidth(10)
    .nodePadding(8)
    .extent([[4, 6], [width - 4, height - 6]]);
  if (nodeAlign) gen.nodeAlign((n) => nodeAlign(n));
  const graph = gen({ nodes: nodes.filter((n) => used.has(n.id)).map((n) => ({ ...n })), links: links.map((l) => ({ ...l })) });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart sankey">
      <g fill="none">
        {graph.links.map((l: SankeyLink<SNode, SLink>, i) => (
          <path key={i} d={sankeyLinkHorizontal()(l) ?? ""} stroke={l.color ?? (l.source as SNode).color} strokeOpacity={0.35} strokeWidth={Math.max(1, l.width ?? 1)}>
            <title>{`${(l.source as SNode).label} → ${(l.target as SNode).label}: ${l.value}`}</title>
          </path>
        ))}
      </g>
      {graph.nodes.map((n) => {
        const left = (n.x0 ?? 0) < width / 2;
        return (
          <g key={n.id} className={onNodeClick ? "clickable" : ""} onClick={() => onNodeClick?.(n)}>
            <rect x={n.x0} y={n.y0} width={(n.x1 ?? 0) - (n.x0 ?? 0)} height={Math.max(1, (n.y1 ?? 0) - (n.y0 ?? 0))} fill={n.color} stroke={n.active ? "#111" : "none"} strokeWidth={2} />
            <text x={left ? (n.x1 ?? 0) + 4 : (n.x0 ?? 0) - 4} y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2 + 3} textAnchor={left ? "start" : "end"} className="node-label">
              {n.label} ({n.value})
            </text>
            <title>{`${n.label}: ${n.value}`}</title>
          </g>
        );
      })}
    </svg>
  );
}
