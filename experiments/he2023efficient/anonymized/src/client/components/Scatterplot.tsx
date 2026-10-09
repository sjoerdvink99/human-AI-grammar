// Renders one view (r4 / r7, artifact visual). When interactive, supports
// human select: drag = draw a region (r8), click on a point = pick it (r9).
import { useRef, useState } from "react";
import type { Dataset, PointPick, Predictions, Region, View } from "../../shared/types.ts";
import { argmax, entropy, predictedClass } from "../../shared/tools.ts";
import { classColor } from "../colors.ts";

interface Props {
  dataset: Dataset;
  predictions: Predictions;
  view: View;
  width: number;
  height: number;
  interactive?: boolean;
  regions?: Region[];
  picks?: PointPick[];
  selectedIds?: Set<string>;
  onAddRegion?: (r: Omit<Region, "id">) => void;
  onRemoveRegion?: (id: string) => void;
  onTogglePick?: (p: PointPick) => void;
}

const PAD = { l: 42, r: 10, t: 10, b: 32 };

export function Scatterplot(p: Props) {
  const { dataset, predictions, view, width, height } = p;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const xs = dataset.rows.map((r) => r.values[view.x]);
  const ys = dataset.rows.map((r) => r.values[view.y]);
  const pad = (lo: number, hi: number): [number, number] => {
    const d = hi - lo || 1;
    return [lo - d * 0.04, hi + d * 0.04];
  };
  const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
  const [y0, y1] = pad(Math.min(...ys), Math.max(...ys));
  const iw = width - PAD.l - PAD.r, ih = height - PAD.t - PAD.b;
  const sx = (v: number) => PAD.l + ((v - x0) / (x1 - x0)) * iw;
  const sy = (v: number) => PAD.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const ix = (px: number) => x0 + ((px - PAD.l) / iw) * (x1 - x0);
  const iy = (py: number) => y0 + ((PAD.t + ih - py) / ih) * (y1 - y0);
  const small = width < 260;
  const r = small ? 2.2 : 4;

  const local = (e: React.MouseEvent) => {
    const b = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };

  const onDown = (e: React.MouseEvent) => {
    if (!p.interactive) return;
    const { x, y } = local(e);
    setDrag({ x0: x, y0: y, x1: x, y1: y });
  };
  const onMove = (e: React.MouseEvent) => {
    if (!drag) return;
    const { x, y } = local(e);
    setDrag({ ...drag, x1: x, y1: y });
  };
  const onUp = () => {
    if (!drag) return;
    const moved = Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0);
    if (moved > 6) {
      p.onAddRegion?.({ viewId: view.id, x0: ix(drag.x0), x1: ix(drag.x1), y0: iy(drag.y0), y1: iy(drag.y1) });
    } else {
      // click: pick the nearest point within 8px
      let best: string | null = null, bd = 8;
      for (const row of dataset.rows) {
        const d = Math.hypot(sx(row.values[view.x]) - drag.x0, sy(row.values[view.y]) - drag.y0);
        if (d < bd) { bd = d; best = row.id; }
      }
      if (best) p.onTogglePick?.({ viewId: view.id, rowId: best });
    }
    setDrag(null);
  };

  const pickedIds = new Set((p.picks ?? []).map((x) => x.rowId));
  const ticks = (lo: number, hi: number) => [0, 0.25, 0.5, 0.75, 1].map((t) => lo + t * (hi - lo));
  const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      className={p.interactive ? "plot interactive" : "plot"}
      onMouseDown={onDown}
      onMouseMove={onMove}
      onMouseUp={onUp}
      onMouseLeave={() => setDrag(null)}
    >
      <rect x={PAD.l} y={PAD.t} width={iw} height={ih} className="plot-bg" />
      {!small &&
        ticks(x0, x1).map((t) => (
          <text key={"x" + t} x={sx(t)} y={height - 18} className="tick" textAnchor="middle">{fmt(t)}</text>
        ))}
      {!small &&
        ticks(y0, y1).map((t) => (
          <text key={"y" + t} x={PAD.l - 4} y={sy(t) + 3} className="tick" textAnchor="end">{fmt(t)}</text>
        ))}
      <text x={PAD.l + iw / 2} y={height - 3} className="axis-label" textAnchor="middle">{view.x}</text>
      <text transform={`translate(11 ${PAD.t + ih / 2}) rotate(-90)`} className="axis-label" textAnchor="middle">{view.y}</text>

      {dataset.rows.map((row) => {
        const pr = predictions.probs[row.id] ?? [];
        const cls = row.label ?? predictedClass(pr, predictions.classes);
        const conf = pr.length ? 1 - entropy(pr) : 0;
        const selected = p.selectedIds?.has(row.id);
        return (
          <circle
            key={row.id}
            cx={sx(row.values[view.x])}
            cy={sy(row.values[view.y])}
            r={row.label ? r + 0.8 : r}
            fill={cls ? classColor(cls, predictions.classes) : "#9aa0a6"}
            fillOpacity={row.label ? 1 : 0.2 + 0.6 * conf}
            stroke={selected ? "#111" : row.label ? "#222" : "none"}
            strokeWidth={selected ? (pickedIds.has(row.id) ? 2.2 : 1.4) : row.label ? 1 : 0}
          >
            <title>{`${row.id} — ${row.label ? "label: " + row.label : "unlabelled"}${predictedClass(pr, predictions.classes) ? `\npredicted: ${predictions.classes[argmax(pr)]} (${(Math.max(...pr) * 100).toFixed(0)}%)` : ""}`}</title>
          </circle>
        );
      })}

      {(p.regions ?? []).filter((g) => g.viewId === view.id).map((g) => {
        const rx = Math.min(sx(g.x0), sx(g.x1)), ry = Math.min(sy(g.y0), sy(g.y1));
        const rw = Math.abs(sx(g.x1) - sx(g.x0)), rh = Math.abs(sy(g.y1) - sy(g.y0));
        return (
          <g key={g.id}>
            <rect x={rx} y={ry} width={rw} height={rh} className="region" />
            {p.interactive && (
              <text
                x={rx + rw - 4}
                y={ry + 12}
                className="region-x"
                textAnchor="end"
                onMouseDown={(e) => e.stopPropagation()}
                onMouseUp={(e) => { e.stopPropagation(); p.onRemoveRegion?.(g.id); }}
              >
                ✕
              </text>
            )}
          </g>
        );
      })}
      {drag && (
        <rect
          x={Math.min(drag.x0, drag.x1)}
          y={Math.min(drag.y0, drag.y1)}
          width={Math.abs(drag.x1 - drag.x0)}
          height={Math.abs(drag.y1 - drag.y0)}
          className="region drawing"
        />
      )}
    </svg>
  );
}
