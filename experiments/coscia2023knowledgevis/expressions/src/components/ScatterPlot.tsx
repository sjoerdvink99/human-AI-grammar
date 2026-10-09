// (scatter_plot: artifact visual) — prompts as draggable anchors, words placed between the prompts that predict them.
// Process 3: [human specify] prompt_positions by dragging, [tool_1 modify] -> scatter_plot_2.
import { useRef, useState } from "react";
import type { PromptPositions } from "../types";
import { clusterColor, type PromptInfo, type ScatterPoint } from "../lib/views";

interface Props {
  points: ScatterPoint[];
  prompts: PromptInfo[];
  positions: PromptPositions;
  onPositions: (p: PromptPositions) => void;
  onReset: () => void;
  matchedWords: Set<string>;
  templateIndex: (t: string) => number;
}

const W = 620,
  H = 520,
  PAD = 40;

export function ScatterPlot({ points, prompts, positions, onPositions, onReset, matchedWords, templateIndex }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const sx = (x: number) => PAD + x * (W - 2 * PAD);
  const sy = (y: number) => PAD + y * (H - 2 * PAD);
  const maxTotal = Math.max(...points.map((p) => p.total), 1e-9);
  const searching = matchedWords.size > 0;

  const toUnit = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    return { x: clamp((e.clientX - r.left - PAD) / (W - 2 * PAD)), y: clamp((e.clientY - r.top - PAD) / (H - 2 * PAD)) };
  };

  if (prompts.length === 0) return <p className="empty">No prompts left after filtering.</p>;

  return (
    <div>
      <div className="toolbar">
        <span className="muted">Drag the prompt anchors (squares) to rearrange; words move toward the prompts that predict them.</span>
        <button className="small" onClick={onReset}>
          Reset layout
        </button>
      </div>
      <svg
        ref={svgRef}
        width={W}
        height={H}
        className="scatter"
        onPointerMove={(e) => drag && onPositions({ ...positions, [drag]: toUnit(e) })}
        onPointerUp={() => setDrag(null)}
        onPointerLeave={() => setDrag(null)}
      >
        <rect x={0} y={0} width={W} height={H} className="plot-bg" />
        {points.map((p) => {
          const m = matchedWords.has(p.word);
          const size = 10 + 8 * Math.sqrt(p.total / maxTotal);
          return (
            <text
              key={p.word}
              x={sx(p.x)}
              y={sy(p.y)}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={size}
              fill={clusterColor(p.dominantCluster)}
              opacity={searching && !m ? 0.15 : 0.9}
              className={m ? "match" : ""}
            >
              <title>{`${p.word}: ${p.count} prompt(s), total p=${p.total.toFixed(2)}`}</title>
              {p.word}
            </text>
          );
        })}
        {prompts.map((p) => {
          const pos = positions[p.id];
          if (!pos) return null;
          return (
            <g
              key={p.id}
              transform={`translate(${sx(pos.x)},${sy(pos.y)})`}
              className="anchor"
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture?.(e.pointerId);
                setDrag(p.id);
              }}
            >
              <rect x={-7} y={-7} width={14} height={14} fill={clusterColor(p.cluster)} stroke="#222" />
              <text y={-11} textAnchor="middle" className="anchor-label">
                T{templateIndex(p.template) + 1} · {p.value || "—"}
              </text>
              <title>{p.text}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
