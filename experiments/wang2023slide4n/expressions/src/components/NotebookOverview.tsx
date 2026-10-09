// [tool translate] cell_relevance_1 -> notebook_overview_1 (visual), and [human select] -> cell_selection_1
import { useState } from "react";
import type { CellFeatures, CellRelevance, Notebook } from "../types";
import { relatedCells } from "../pipeline/process1";

interface Props {
  notebook: Notebook;
  features: CellFeatures[];
  relevance: CellRelevance;
  selected: Set<string>;
  onToggle: (cellId: string, extend: boolean) => void;
}

const ROW = 26;

export function NotebookOverview({ notebook, features, relevance, selected, onToggle }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const related = hover ? relatedCells(relevance, hover) : new Set<string>();
  const y = new Map(relevance.nodes.map((id, i) => [id, i * ROW + ROW / 2 + 4]));
  const H = relevance.nodes.length * ROW + 8;
  const X = 70;
  const maxLines = Math.max(1, ...features.map((f) => f.lineCount));

  return (
    <div className="overview">
      <svg width="100%" height={H} viewBox={`0 0 260 ${H}`} preserveAspectRatio="xMinYMin meet">
        {relevance.edges.map((e, i) => {
          const y1 = y.get(e.from)!, y2 = y.get(e.to)!;
          const bend = Math.min(60, 8 + Math.abs(y2 - y1) / 4);
          const hot = hover && (e.from === hover || e.to === hover);
          return (
            <path key={i} d={`M ${X} ${y1} C ${X - bend} ${y1}, ${X - bend} ${y2}, ${X} ${y2}`} fill="none"
              stroke={e.kind === "describes" ? "#c9a227" : "#6b7fd7"} strokeDasharray={e.kind === "describes" ? "3 3" : undefined}
              strokeWidth={hot ? 2.5 : 1.2} opacity={hover && !hot ? 0.15 : 0.8}>
              <title>{e.kind === "data" ? `uses ${e.vars.join(", ")}` : "markdown describes code"}</title>
            </path>
          );
        })}
        {features.map((f) => {
          const cy = y.get(f.cellId)!;
          const isSel = selected.has(f.cellId);
          const cell = notebook.cells[f.index];
          const label = f.type === "markdown"
            ? (f.headings[0] ?? cell.source.split("\n")[0]).replace(/^#+\s*/, "")
            : cell.source.split("\n").find((l) => l.trim() && !l.trim().startsWith("#")) ?? "";
          const w = 20 + (f.lineCount / maxLines) * 30;
          return (
            <g key={f.cellId} className="ov-cell" onMouseEnter={() => setHover(f.cellId)} onMouseLeave={() => setHover(null)}
              onClick={(ev) => onToggle(f.cellId, ev.shiftKey)} style={{ cursor: "pointer" }}>
              <rect x={0} y={cy - ROW / 2 + 1} width={260} height={ROW - 2} fill={isSel ? "#dbe4ff" : related.has(f.cellId) ? "#f3f0ff" : "transparent"} rx={4} />
              <text x={4} y={cy + 4} fontSize={10} fill="#888">{f.index + 1}</text>
              <rect x={X} y={cy - 7} width={w} height={14} rx={3}
                fill={f.type === "markdown" ? "#f2d67b" : "#9fb0ef"} stroke={isSel ? "#2846c7" : "none"} strokeWidth={2} />
              {f.outputKinds.includes("image") && <circle cx={X + w + 8} cy={cy} r={4} fill="#e07a5f"><title>figure output</title></circle>}
              {f.outputKinds.includes("table") && <rect x={X + w + 14} y={cy - 4} width={8} height={8} fill="#81b29a"><title>table output</title></rect>}
              <text x={X + 80} y={cy + 4} fontSize={10.5} fill="#333">{label.slice(0, 26)}</text>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span><i style={{ background: "#9fb0ef" }} />code</span>
        <span><i style={{ background: "#f2d67b" }} />markdown</span>
        <span><i style={{ background: "#e07a5f", borderRadius: 5 }} />figure</span>
        <span><i style={{ background: "#81b29a" }} />table</span>
        <span>— data dependency</span>
      </div>
    </div>
  );
}
