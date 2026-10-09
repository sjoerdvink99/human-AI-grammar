import { useMemo } from "react";
import * as d3 from "d3";
import type { InterpretivePath, KGNode } from "../../../shared/types.ts";

export const TYPE_COLOR: Record<string, string> = {
  gene: "#2f6fb0", pathway: "#2e9e6b", process: "#8a63c4", disease: "#c4513d", drug: "#c58a14",
};
export const REL_COLOR: Record<string, string> = {
  SL: "#d0342c", interacts: "#5a6b7d", in_pathway: "#2e9e6b", participates_in: "#8a63c4", associated_with: "#c4513d", targets: "#c58a14",
};

interface SimNode extends d3.SimulationNodeDatum { id: string; type: string; label: string; endpoint: number }
interface SimLink extends d3.SimulationLinkDatum<SimNode> { relation: string; importance: number; key: string }

/** Node-link view of interpretive paths (interpretation_view, metapath_summary, group_interpretation). */
export function GraphView({ paths, nodes, endpoints = [], width = 560, height = 360, highlight }: {
  paths: InterpretivePath[]; nodes: Map<string, KGNode>; endpoints?: string[]; width?: number; height?: number; highlight?: string;
}) {
  const layout = useMemo(() => {
    const nmap = new Map<string, SimNode>();
    const lmap = new Map<string, SimLink>();
    for (const p of paths) {
      p.nodes.forEach((id) => {
        if (!nmap.has(id)) {
          const n = nodes.get(id);
          nmap.set(id, { id, type: n?.type ?? "gene", label: n?.label ?? id, endpoint: endpoints.indexOf(id) });
        }
      });
      p.relations.forEach((rel, i) => {
        const [a, b] = [p.nodes[i], p.nodes[i + 1]].sort();
        const key = `${a}|${b}|${rel}`;
        const l = lmap.get(key) ?? { source: a, target: b, relation: rel, importance: 0, key };
        l.importance += Math.abs(p.importance);
        lmap.set(key, l);
      });
    }
    const simNodes = [...nmap.values()];
    simNodes.forEach((n) => {
      if (endpoints.length === 2 && n.endpoint >= 0) {
        n.fx = n.endpoint === 0 ? 70 : width - 70;
        n.fy = height / 2;
      }
    });
    const links = [...lmap.values()];
    const sim = d3.forceSimulation(simNodes)
      .force("link", d3.forceLink<SimNode, SimLink>(links).id((d) => d.id).distance(70))
      .force("charge", d3.forceManyBody().strength(-260))
      .force("x", d3.forceX(width / 2).strength(0.03))
      .force("y", d3.forceY(height / 2).strength(0.08))
      .force("collide", d3.forceCollide(26))
      .stop();
    for (let i = 0; i < 300; i++) sim.tick();
    simNodes.forEach((n) => {
      n.x = Math.max(40, Math.min(width - 40, n.x ?? 0));
      n.y = Math.max(18, Math.min(height - 18, n.y ?? 0));
    });
    const maxImp = d3.max(links, (l) => l.importance) || 1;
    return { simNodes, links, maxImp };
  }, [paths, nodes, endpoints.join(","), width, height]);

  if (!paths.length) return <div className="empty">No paths to show.</div>;
  return (
    <svg width={width} height={height} className="graph">
      {layout.links.map((l) => {
        const s = l.source as SimNode, t = l.target as SimNode;
        return (
          <g key={l.key}>
            <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke={REL_COLOR[l.relation] ?? "#999"} strokeWidth={1 + 5 * (l.importance / layout.maxImp)} strokeOpacity={0.75} />
            <text x={((s.x ?? 0) + (t.x ?? 0)) / 2} y={((s.y ?? 0) + (t.y ?? 0)) / 2 - 3} className="edge-label">{l.relation}</text>
          </g>
        );
      })}
      {layout.simNodes.map((n) => (
        <g key={n.id} transform={`translate(${n.x},${n.y})`}>
          {n.type === "gene"
            ? <circle r={n.endpoint >= 0 || n.id === highlight ? 13 : 9} fill={TYPE_COLOR[n.type]} stroke={n.endpoint >= 0 ? "#111" : "#fff"} strokeWidth={2} />
            : <rect x={-8} y={-8} width={16} height={16} rx={3} fill={TYPE_COLOR[n.type] ?? "#999"} stroke="#fff" strokeWidth={1.5} />}
          <text y={-14} textAnchor="middle" className="node-label">{n.label.length > 22 ? n.label.slice(0, 21) + "…" : n.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function Legend() {
  return (
    <div className="legend">
      {Object.entries(TYPE_COLOR).map(([t, c]) => <span key={t}><i style={{ background: c, borderRadius: t === "gene" ? "50%" : 2 }} />{t}</span>)}
      <span className="sep" />
      {Object.entries(REL_COLOR).map(([t, c]) => <span key={t}><i className="line" style={{ background: c }} />{t}</span>)}
    </div>
  );
}

/** A compact, readable rendering of one path: node —rel→ node … */
export function PathChips({ path, nodes }: { path: InterpretivePath; nodes: Map<string, KGNode> }) {
  return (
    <span className="path-chips">
      {path.nodes.map((id, i) => (
        <span key={i}>
          <span className="chip" style={{ borderColor: TYPE_COLOR[nodes.get(id)?.type ?? "gene"] }}>{nodes.get(id)?.label ?? id}</span>
          {i < path.relations.length && <span className="rel" style={{ color: REL_COLOR[path.relations[i]] }}> {path.relations[i]} → </span>}
        </span>
      ))}
    </span>
  );
}

export function MetapathLabel({ metapath }: { metapath: string }) {
  const parts = metapath.split("-");
  return (
    <span className="metapath">
      {parts.map((p, i) => i % 2 === 0
        ? <b key={i} style={{ color: TYPE_COLOR[p] }}>{p}</b>
        : <span key={i} style={{ color: REL_COLOR[p] }}> ·{p}· </span>)}
    </span>
  );
}

export function Bar({ value, max, color = "#2f6fb0", width = 120 }: { value: number; max: number; color?: string; width?: number }) {
  const w = max > 0 ? Math.max(0, (Math.abs(value) / max) * width) : 0;
  return <svg width={width} height={10} className="bar"><rect width={width} height={10} fill="#eef1f5" /><rect width={w} height={10} fill={value < 0 ? "#c4513d" : color} /></svg>;
}
