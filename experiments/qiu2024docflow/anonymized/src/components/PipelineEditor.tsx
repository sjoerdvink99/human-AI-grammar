import { useState } from "react";
import type { PipelineGraph } from "../lib/types";

/** Process 1, [human compose]: r1 -> r2. Click a column, then an output, to add or remove a link. */
export function PipelineEditor({ graph, onChange }: { graph: PipelineGraph; onChange: (g: PipelineGraph) => void }) {
  const [armed, setArmed] = useState<string | null>(null);
  const cols = graph.nodes.filter((n) => n.kind === "column");
  const outs = graph.nodes.filter((n) => n.kind === "output");
  const rowH = 30, W = 300, H = Math.max(cols.length, outs.length * 2) * rowH + 10;
  const pos = new Map<string, { x: number; y: number }>();
  cols.forEach((n, i) => pos.set(n.id, { x: 8, y: 8 + i * rowH }));
  outs.forEach((n, i) => pos.set(n.id, { x: 190, y: 8 + (i * (H - 20)) / Math.max(1, outs.length) + (H - 20) / (2 * outs.length) - 12 }));

  const toggle = (from: string, to: string) => {
    const has = graph.edges.some((e) => e.from === from && e.to === to);
    onChange({ ...graph, edges: has ? graph.edges.filter((e) => !(e.from === from && e.to === to)) : [...graph.edges, { from, to }] });
  };

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="pipeline">
        {graph.edges.map((e) => {
          const a = pos.get(e.from), b = pos.get(e.to);
          if (!a || !b) return null;
          const x1 = a.x + 110, y1 = a.y + 11, x2 = b.x, y2 = b.y + 11;
          return (
            <path
              key={e.from + e.to}
              d={`M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`}
              className="edge"
              onClick={() => toggle(e.from, e.to)}
            >
              <title>Click to remove</title>
            </path>
          );
        })}
        {cols.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} className={`node col ${armed === n.id ? "armed" : ""}`} onClick={() => setArmed(armed === n.id ? null : n.id)}>
              <rect width={110} height={22} rx={4} />
              <text x={6} y={15}>{n.label.length > 15 ? n.label.slice(0, 14) + "…" : n.label}</text>
            </g>
          );
        })}
        {outs.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <g
              key={n.id}
              transform={`translate(${p.x},${p.y})`}
              className={`node out ${n.output} ${armed ? "target" : ""}`}
              onClick={() => {
                if (armed) toggle(armed, n.id);
                setArmed(null);
              }}
            >
              <rect width={104} height={22} rx={11} />
              <text x={52} y={15} textAnchor="middle">{n.label}</text>
            </g>
          );
        })}
      </svg>
      <p className="hint">{armed ? "Now click an output node to link or unlink it." : "Click a column, then an output. Click a link to remove it."}</p>
      <label className="small">
        Separator between text columns{" "}
        <input value={graph.separator} onChange={(e) => onChange({ ...graph, separator: e.target.value })} style={{ width: 60 }} />
      </label>
    </div>
  );
}
