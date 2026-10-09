import dagre from "dagre";
import { useMemo } from "react";
import type { Graph } from "../shared/types";

interface Props {
  graph: Graph;
  highlightNodes?: string[];
  highlightEdges?: string[];
  onNodeClick?: (id: string, ev: React.MouseEvent) => void;
  onEdgeClick?: (id: string, ev: React.MouseEvent) => void;
  selectable?: boolean;
  checkedNodes?: string[];
  maxHeight?: number;
}

const FONT = 12;
const charW = 6.6;

/** Node-link view for graph-medium representations (r8, r17, r58, r60, r65 …). Layout: dagre, left-to-right. */
export function GraphView({ graph, highlightNodes = [], highlightEdges = [], onNodeClick, onEdgeClick, maxHeight = 360 }: Props) {
  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: "LR", nodesep: 18, ranksep: 70, marginx: 10, marginy: 10 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of graph.nodes) {
      const label = truncate(n.label, 28);
      g.setNode(n.id, { width: Math.max(50, label.length * charW + 20), height: 28, label });
    }
    for (const e of graph.edges) {
      const label = truncate(e.label, 24);
      g.setEdge(e.source, e.target, { label, width: label.length * 5.8, height: 14, labelpos: "c" }, e.id);
    }
    dagre.layout(g);
    const info = g.graph() as { width?: number; height?: number };
    return { g, width: info.width ?? 100, height: info.height ?? 60 };
  }, [graph]);

  if (graph.nodes.length === 0) return <div className="graph-empty">No entities to draw.</div>;
  const anyHl = highlightNodes.length > 0 || highlightEdges.length > 0;
  const { g, width, height } = layout;
  const markerId = `arrow-${graph.key}`;

  return (
    <div className="graph-wrap" style={{ maxHeight }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="graph">
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a93a6" />
          </marker>
        </defs>
        {graph.edges.map((e) => {
          const ed = g.edge({ v: e.source, w: e.target, name: e.id }) as { points: { x: number; y: number }[]; x: number; y: number; label: string } | undefined;
          if (!ed) return null;
          const hl = highlightEdges.includes(e.id) || (highlightNodes.includes(e.source) && highlightNodes.includes(e.target) && highlightEdges.length === 0);
          const d = ed.points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
          return (
            <g key={e.id} className={`edge ${hl ? "hl" : ""} ${anyHl && !hl ? "dim" : ""}`}
               onClick={(ev) => { ev.stopPropagation(); onEdgeClick?.(e.id, ev); }}>
              <path d={d} fill="none" markerEnd={`url(#${markerId})`} />
              <path d={d} className="edge-hit" fill="none" />
              <text x={ed.x} y={ed.y + 4} textAnchor="middle" fontSize={FONT - 1}>{ed.label}</text>
            </g>
          );
        })}
        {graph.nodes.map((n) => {
          const nd = g.node(n.id) as { x: number; y: number; width: number; height: number; label: string };
          const hl = highlightNodes.includes(n.id);
          return (
            <g key={n.id} className={`node ${hl ? "hl" : ""} ${anyHl && !hl ? "dim" : ""}`}
               transform={`translate(${nd.x - nd.width / 2},${nd.y - nd.height / 2})`}
               onClick={(ev) => { ev.stopPropagation(); onNodeClick?.(n.id, ev); }}>
              <title>{n.label}{n.paragraphs.length > 1 ? ` — in paragraphs ${n.paragraphs.map((p) => p + 1).join(", ")}` : ""}</title>
              <rect width={nd.width} height={nd.height} rx={6} />
              <text x={nd.width / 2} y={nd.height / 2 + 4} textAnchor="middle" fontSize={FONT}>{nd.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
