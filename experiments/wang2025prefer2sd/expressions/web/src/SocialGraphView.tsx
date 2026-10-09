// social_graphs_1 — node-link view of one player's ego network.
import * as d3 from "d3";
import { useMemo } from "react";
import type { SocialGraph } from "../../shared/types.ts";

type N = d3.SimulationNodeDatum & { id: string };
type L = d3.SimulationLinkDatum<N> & { weight: number; kinds: string[] };

export default function SocialGraphView({ graph, highlight, size = 220 }: { graph?: SocialGraph; highlight: Set<string>; size?: number }) {
  const layout = useMemo(() => {
    if (!graph) return null;
    const nodes: N[] = graph.nodes.map((id) => ({ id, x: id === graph.player_id ? 0 : undefined, y: id === graph.player_id ? 0 : undefined, fx: id === graph.player_id ? 0 : undefined, fy: id === graph.player_id ? 0 : undefined }));
    const links: L[] = graph.links.map((l) => ({ source: l.source, target: l.target, weight: l.weight, kinds: l.kinds }));
    d3.forceSimulation(nodes)
      .force("link", d3.forceLink<N, L>(links).id((d) => d.id).distance(40))
      .force("charge", d3.forceManyBody().strength(-60))
      .stop()
      .tick(200);
    const ext = Math.max(1, ...nodes.map((n) => Math.max(Math.abs(n.x!), Math.abs(n.y!))));
    const s = (size / 2 - 14) / ext;
    return { nodes: nodes.map((n) => ({ ...n, x: n.x! * s + size / 2, y: n.y! * s + size / 2 })), links, s };
  }, [graph, size]);
  if (!graph || !layout) return <div className="muted">Hover or select a player to see their social graph.</div>;
  const pos = new Map(layout.nodes.map((n) => [n.id, n]));
  const ego = graph.player_id;
  return (
    <svg width={size} height={size} className="graph">
      {layout.links.map((l, i) => {
        const a = pos.get(typeof l.source === "object" ? (l.source as N).id : String(l.source))!;
        const b = pos.get(typeof l.target === "object" ? (l.target as N).id : String(l.target))!;
        const isEgo = a.id === ego || b.id === ego;
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={l.kinds.includes("gift") ? "#e15759" : "#999"} strokeOpacity={isEgo ? 0.8 : 0.2} strokeWidth={isEgo ? Math.min(4, 0.5 + l.weight / 3) : 0.7} />;
      })}
      {layout.nodes.map((n) => (
        <g key={n.id}>
          <circle cx={n.x} cy={n.y} r={n.id === ego ? 7 : 4} fill={n.id === ego ? "#111" : highlight.has(n.id) ? "#3a7bd5" : "#bbb"}>
            <title>{n.id}</title>
          </circle>
          {n.id === ego && <text x={n.x + 9} y={n.y + 4} fontSize={11}>{n.id}</text>}
        </g>
      ))}
    </svg>
  );
}
