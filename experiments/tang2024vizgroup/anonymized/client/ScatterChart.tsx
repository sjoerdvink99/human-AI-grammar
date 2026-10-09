// r11 / r13: scatter of the results table, coloured by the group-by encoding (r12).
// r14: a brush rectangle drawn directly on the chart (spatial selection).
import { useRef, useState } from "react";
import type { GroupField, NumericField, ResultRow } from "../shared/types";
import { colorFor } from "./colors";

export interface Brush {
  xRange: [number, number];
  yRange: [number, number];
}

const W = 640, H = 380, M = { l: 56, r: 16, t: 16, b: 44 };

export function ScatterChart(props: {
  rows: ResultRow[];
  xField: NumericField;
  yField: NumericField;
  groupBy: GroupField;
  domain: string[];
  brush: Brush | null;
  onBrush: (b: Brush | null) => void;
  activeGroup?: string | null;
}) {
  const { rows, xField, yField, groupBy, domain, brush, onBrush, activeGroup } = props;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const xs = rows.map((r) => r[xField]);
  const ys = rows.map((r) => r[yField]);
  const xMax = Math.max(1, ...xs) * 1.05, yMax = Math.max(1, ...ys) * 1.05;
  const sx = (v: number) => M.l + (v / xMax) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - (v / yMax) * (H - M.t - M.b);
  const ix = (px: number) => ((px - M.l) / (W - M.l - M.r)) * xMax;
  const iy = (py: number) => ((H - M.b - py) / (H - M.t - M.b)) * yMax;

  const pt = (e: React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const ticks = (max: number) => Array.from({ length: 5 }, (_, i) => (max / 5) * (i + 1));

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className="chart"
      onMouseDown={(e) => {
        const p = pt(e);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onMouseMove={(e) => drag && setDrag({ ...drag, ...((p) => ({ x1: p.x, y1: p.y }))(pt(e)) })}
      onMouseUp={() => {
        if (!drag) return;
        if (Math.abs(drag.x1 - drag.x0) < 4 && Math.abs(drag.y1 - drag.y0) < 4) onBrush(null);
        else {
          const xr = [ix(Math.min(drag.x0, drag.x1)), ix(Math.max(drag.x0, drag.x1))] as [number, number];
          const yr = [iy(Math.max(drag.y0, drag.y1)), iy(Math.min(drag.y0, drag.y1))] as [number, number];
          onBrush({ xRange: [Math.max(0, xr[0]), xr[1]], yRange: [Math.max(0, yr[0]), yr[1]] });
        }
        setDrag(null);
      }}
    >
      {ticks(xMax).map((t) => (
        <g key={`x${t}`}>
          <line x1={sx(t)} x2={sx(t)} y1={M.t} y2={H - M.b} className="gridline" />
          <text x={sx(t)} y={H - M.b + 16} textAnchor="middle" className="tick">{Math.round(t)}</text>
        </g>
      ))}
      {ticks(yMax).map((t) => (
        <g key={`y${t}`}>
          <line x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} className="gridline" />
          <text x={M.l - 6} y={sy(t) + 4} textAnchor="end" className="tick">{Math.round(t)}</text>
        </g>
      ))}
      <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} className="axis" />
      <line x1={M.l} x2={M.l} y1={M.t} y2={H - M.b} className="axis" />
      <text x={(W + M.l) / 2} y={H - 6} textAnchor="middle" className="label">{xField}</text>
      <text x={14} y={(H - M.b) / 2} textAnchor="middle" className="label" transform={`rotate(-90 14 ${(H - M.b) / 2})`}>{yField}</text>
      {rows.map((r) => {
        const g = String(r[groupBy] ?? "—");
        const dim = activeGroup && activeGroup !== g;
        return (
          <circle key={r.id} cx={sx(r[xField])} cy={sy(r[yField])} r={6} fill={colorFor(groupBy, g, domain)} opacity={dim ? 0.15 : 0.85} stroke="#fff">
            <title>{`${r.input}\n${r.configName} · ${r.verdict}${r.topic ? ` · ${r.topic}` : ""}\n${r.rationale}`}</title>
          </circle>
        );
      })}
      {brush && !drag && (
        <rect
          x={sx(brush.xRange[0])}
          y={sy(brush.yRange[1])}
          width={sx(brush.xRange[1]) - sx(brush.xRange[0])}
          height={sy(brush.yRange[0]) - sy(brush.yRange[1])}
          className="brush"
        />
      )}
      {drag && (
        <rect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} className="brush" />
      )}
    </svg>
  );
}

export function inBrush(r: ResultRow, b: Brush, x: NumericField, y: NumericField) {
  return r[x] >= b.xRange[0] && r[x] <= b.xRange[1] && r[y] >= b.yRange[0] && r[y] <= b.yRange[1];
}
