import { useMemo, useState } from "react";
import type { Dataset, Themes } from "../lib/types";
import { composeThemeGraph, type GraphConfig } from "../lib/themeGraph";
import { ResultsTable } from "./ResultsTable";

const PALETTE = ["#3b6fd8", "#d8703b", "#3ba86b", "#a33bd8", "#d83b6f", "#8a7a2a", "#2a8a8a", "#666"];

/** Process 8: r9 + r21 + r31 + r38 -> r39 graph -> r40 drawing -> r41 selection -> r42 docs -> r43 table. */
export function ThemeGraphPanel({ dataset, themes, sub, metaColumns }: { dataset: Dataset; themes: Themes; sub: Themes | null; metaColumns: string[] }) {
  const [cfg, setCfg] = useState<GraphConfig>({ minShared: 1, showUnlinked: true }); // r38
  const graph = useMemo(() => composeThemeGraph(themes, sub, cfg), [themes, sub, cfg]); // r39
  const [sel, setSel] = useState<{ kind: "node" | "edge"; id: string } | null>(null); // r41

  const W = 760, colX = [290, 470];
  const l1 = graph.nodes.filter((n) => n.level === 1), l2 = graph.nodes.filter((n) => n.level === 2);
  const H = Math.max(160, Math.max(l1.length, l2.length) * 56 + 30);
  const pos = new Map<string, { x: number; y: number }>();
  [l1, l2].forEach((col, c) => col.forEach((n, i) => pos.set(n.id, { x: colX[c], y: 30 + ((i + 0.5) * (H - 40)) / col.length })));
  const maxRows = Math.max(1, ...graph.nodes.map((n) => n.rowIds.length));
  const maxEdge = Math.max(1, ...graph.edges.map((e) => e.rowIds.length));

  const selRowIds = sel
    ? sel.kind === "node"
      ? graph.nodes.find((n) => n.id === sel.id)?.rowIds ?? []
      : graph.edges.find((e) => `${e.from}>${e.to}` === sel.id)?.rowIds ?? []
    : [];
  const textOf = new Map([...themes.docs, ...(sub?.docs ?? [])].map((d) => [d.rowId, d.text]));
  const items = selRowIds.map((id) => ({ rowId: id, text: textOf.get(id) ?? "" })); // r42
  const selLabel = sel
    ? sel.kind === "node"
      ? graph.nodes.find((n) => n.id === sel.id)?.label
      : (() => {
          const e = graph.edges.find((e) => `${e.from}>${e.to}` === sel.id);
          return e ? `${graph.nodes.find((n) => n.id === e.from)?.label} → ${graph.nodes.find((n) => n.id === e.to)?.label}` : "";
        })()
    : "";

  return (
    <section className="card">
      <h3>Theme graph</h3>
      <div className="row">
        <label>
          Min shared documents per link (r38){" "}
          <input type="number" min={1} value={cfg.minShared} onChange={(e) => setCfg({ ...cfg, minShared: Number(e.target.value) })} style={{ width: 60 }} />
        </label>
        <label>
          <input type="checkbox" checked={cfg.showUnlinked} onChange={(e) => setCfg({ ...cfg, showUnlinked: e.target.checked })} /> show unlinked themes
        </label>
      </div>
      {!sub && <p className="hint">Drill down into themes to add sub-themes and links. Click a node or link to list its documents.</p>}
      <svg viewBox={`0 0 ${W} ${H}`} className="graph">
        <text x={colX[0]} y={14} textAnchor="middle" className="tick strong">themes</text>
        {sub && <text x={colX[1]} y={14} textAnchor="middle" className="tick strong">sub-themes</text>}
        {graph.edges.map((e) => {
          const a = pos.get(e.from), b = pos.get(e.to);
          if (!a || !b) return null;
          const id = `${e.from}>${e.to}`;
          return (
            <path
              key={id}
              d={`M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`}
              strokeWidth={2 + (e.rowIds.length / maxEdge) * 12}
              className={`glink ${sel?.id === id ? "sel" : ""}`}
              onClick={() => setSel({ kind: "edge", id })}
            >
              <title>{e.rowIds.length} shared documents</title>
            </path>
          );
        })}
        {graph.nodes.map((n) => {
          const p = pos.get(n.id)!;
          const r = 8 + (n.rowIds.length / maxRows) * 14;
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} className={`gnode ${sel?.id === n.id ? "sel" : ""}`} onClick={() => setSel({ kind: "node", id: n.id })}>
              <circle r={r} fill={PALETTE[n.cluster % PALETTE.length]} opacity={n.level === 2 ? 0.7 : 1} />
              <text x={n.level === 1 ? -r - 6 : r + 6} y={4} textAnchor={n.level === 1 ? "end" : "start"}>
                {n.label} ({n.rowIds.length})
              </text>
            </g>
          );
        })}
      </svg>
      {sel && <ResultsTable title={`Documents: ${selLabel} (r43)`} items={items} dataset={dataset} metaColumns={metaColumns} csvName="graph-selection.csv" />}
    </section>
  );
}
