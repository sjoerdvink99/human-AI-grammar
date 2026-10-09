// r1: the concept map as a node-link tree. Clicking a node = [human select] (r3 / r13).
// The "+" handle on each node = [human expand] (P1).
import { hierarchy, tree } from "d3-hierarchy";
import { useMemo } from "react";
import type { ConceptMap, ConceptNode, Suggestion } from "../../shared/types";

interface Props {
  map: ConceptMap;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAddChild: (id: string) => void;
  /** pending suggestions previewed as ghost nodes */
  ghosts?: { parentId: string; items: Suggestion[] };
}

const NODE_W = 170;
const NODE_H = 46;
const ORIGIN_COLOR: Record<ConceptNode["origin"], string> = {
  seed: "#1f2937",
  human: "#2563eb",
  data: "#0d9488",
  knowledge: "#9333ea",
};

interface TNode {
  id: string;
  label: string;
  origin: ConceptNode["origin"] | "ghost";
  columns: number;
  children: TNode[];
}

export function ConceptMapView({ map, selectedId, onSelect, onAddChild, ghosts }: Props) {
  const layout = useMemo(() => {
    const build = (id: string): TNode => {
      const n = map.nodes[id];
      const kids = n.childIds.map(build);
      if (ghosts && ghosts.parentId === id) {
        ghosts.items.forEach((g, i) =>
          kids.push({ id: `ghost-${i}`, label: g.label, origin: "ghost", columns: g.columns.length, children: [] }),
        );
      }
      return { id, label: n.label, origin: n.origin, columns: n.columns.length, children: kids };
    };
    const root = hierarchy(build(map.rootId));
    tree<TNode>().nodeSize([NODE_H + 16, NODE_W + 60])(root);
    const nodes = root.descendants();
    const xs = nodes.map((d) => d.x!);
    const ys = nodes.map((d) => d.y!);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);
    return { root, nodes, links: root.links(), minX, width: maxY + NODE_W + 60, height: maxX - minX + NODE_H + 40 };
  }, [map, ghosts]);

  const ox = 20;
  const oy = -layout.minX + NODE_H / 2 + 20;

  return (
    <div className="map-scroll">
      <svg width={Math.max(layout.width, 400)} height={Math.max(layout.height, 200)}>
        <g transform={`translate(${ox},${oy})`}>
          {layout.links.map((l, i) => (
            <path
              key={i}
              className={l.target.data.origin === "ghost" ? "link ghost" : "link"}
              d={`M${l.source.y! + NODE_W},${l.source.x!} C${l.source.y! + NODE_W + 30},${l.source.x!} ${l.target.y! - 30},${l.target.x!} ${l.target.y!},${l.target.x!}`}
            />
          ))}
          {layout.nodes.map((d) => {
            const ghost = d.data.origin === "ghost";
            const color = ghost ? "#94a3b8" : ORIGIN_COLOR[d.data.origin as ConceptNode["origin"]];
            const sel = d.data.id === selectedId;
            return (
              <g
                key={d.data.id}
                transform={`translate(${d.y!},${d.x! - NODE_H / 2})`}
                className={`node ${ghost ? "ghost" : ""} ${sel ? "selected" : ""}`}
                onClick={() => !ghost && onSelect(d.data.id)}
              >
                <rect width={NODE_W} height={NODE_H} rx={8} style={{ stroke: color }} />
                <rect width={5} height={NODE_H} rx={2} style={{ fill: color, stroke: "none" }} />
                <foreignObject x={10} y={4} width={NODE_W - 34} height={NODE_H - 8}>
                  <div className="node-label" title={d.data.label}>
                    {d.data.label}
                  </div>
                </foreignObject>
                {d.data.columns > 0 && (
                  <text x={NODE_W - 8} y={NODE_H - 7} className="col-badge" textAnchor="end">
                    ▦{d.data.columns}
                  </text>
                )}
                {!ghost && (
                  <g
                    className="add-handle"
                    transform={`translate(${NODE_W + 2},${NODE_H / 2 - 9})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAddChild(d.data.id);
                    }}
                  >
                    <title>Add child concept</title>
                    <circle cx={9} cy={9} r={9} />
                    <text x={9} y={13} textAnchor="middle">
                      +
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="legend">
        {Object.entries(ORIGIN_COLOR).map(([k, c]) => (
          <span key={k}>
            <i style={{ background: c }} /> {k}
          </span>
        ))}
        <span>
          <i className="ghost-i" /> pending suggestion
        </span>
        <span>▦ linked columns</span>
      </div>
    </div>
  );
}
