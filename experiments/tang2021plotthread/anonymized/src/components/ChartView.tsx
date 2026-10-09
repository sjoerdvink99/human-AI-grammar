import { area as d3area, line as d3line } from "d3-shape";
import type { ScaleBand, ScaleLinear } from "d3-scale";
import { forwardRef, type PointerEvent, type ReactNode } from "react";
import type { ChartElementId, ElementOverride, Visual } from "../types";
import { PALETTE, computeLayout, xPos, type Layout } from "../tools/layout";

export interface ChartViewProps {
  visual: Visual;
  width?: number;
  height?: number;
  pending?: { element: ChartElementId; drag: ElementOverride };
  selected?: ChartElementId | null;
  onElementDown?: (id: ChartElementId, e: PointerEvent<SVGElement>, layout: Layout) => void;
  onHandleDown?: (id: ChartElementId, e: PointerEvent<SVGElement>) => void;
  overlay?: (layout: Layout) => ReactNode;
  highlight?: string | null;
}

const fmtNum = (v: number) => (Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(2)}`);
const fmtDate = (v: Date | number) => new Date(v).toISOString().slice(0, 7);

export const ChartView = forwardRef<SVGSVGElement, ChartViewProps>(function ChartView(
  { visual, width = 640, height = 380, pending, selected, onElementDown, onHandleDown, overlay, highlight },
  ref,
) {
  const l = computeLayout(visual, width, height, pending);
  const color = (k: string) => PALETTE[Math.max(0, l.seriesKeys.indexOf(k)) % PALETTE.length];
  const { plotInner: pi } = l;
  const editable = !!onElementDown;
  const down = (id: ChartElementId) => (e: PointerEvent<SVGElement>) => onElementDown?.(id, e, l);

  const yTicks = l.y.ticks(5);
  let xTicks: { pos: number; label: string }[];
  if (l.xType === "nominal") {
    const b = l.x as ScaleBand<string>;
    const dom = b.domain();
    const step = Math.ceil(dom.length / Math.max(1, Math.floor(pi.w / 50)));
    xTicks = dom.filter((_, i) => i % step === 0).map((c) => ({ pos: (b(c) ?? 0) + b.bandwidth() / 2, label: c.length > 10 ? c.slice(0, 9) + "…" : c }));
  } else {
    const s = l.x as ScaleLinear<number, number>;
    xTicks = s.ticks(Math.max(2, Math.floor(pi.w / 90))).map((t) => ({ pos: s(t), label: l.xType === "temporal" ? fmtDate(t) : fmtNum(+t) }));
  }

  const bottom = pi.y + pi.h;
  const y0px = l.y(Math.max(l.y.domain()[0], Math.min(0, l.y.domain()[1])));
  const nSeries = visual.data.series.length;
  const seriesAt = new Map<string, string[]>();
  if (visual.spec.mark === "bar")
    for (const s of visual.data.series)
      for (const p of s.points) {
        const k = String(p.x);
        if (!seriesAt.has(k)) seriesAt.set(k, []);
        seriesAt.get(k)!.push(s.key);
      }
  const marks = visual.data.series.map((s) => {
    const c = color(s.key);
    const dim = highlight && highlight !== s.key ? 0.15 : 1;
    const pts = s.points.map((p) => [xPos(l, p.x), l.y(p.y)] as [number, number]);
    if (visual.spec.mark === "line")
      return <path key={s.key} d={d3line()(pts) ?? ""} fill="none" stroke={c} strokeWidth={2} opacity={dim} />;
    if (visual.spec.mark === "area")
      return <path key={s.key} d={d3area().y0(y0px)(pts) ?? ""} fill={c} fillOpacity={0.25 * dim} stroke={c} strokeOpacity={dim} />;
    if (visual.spec.mark === "point")
      return (
        <g key={s.key} opacity={dim}>
          {pts.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={3} fill={c} fillOpacity={0.7} />
          ))}
        </g>
      );
    // bar
    const bw = l.xType === "nominal" ? (l.x as ScaleBand<string>).bandwidth() : Math.max(2, (pi.w / Math.max(1, s.points.length)) * 0.8);
    return (
      <g key={s.key} opacity={dim}>
        {pts.map(([x, y], i) => {
          // dodge only among the series that have a bar at this x
          const present = seriesAt.get(String(s.points[i].x)) ?? [s.key];
          const w = bw / present.length;
          const slot = Math.max(0, present.indexOf(s.key));
          return <rect key={i} x={x - bw / 2 + slot * w} y={Math.min(y, y0px)} width={Math.max(1, w - 1)} height={Math.abs(y0px - y)} fill={c} />;
        })}
      </g>
    );
  });

  const box = (id: ChartElementId) => l.boxes[id];
  const sel = selected ? box(selected) : null;

  return (
    <svg ref={ref} width={width} height={height} className="chart" style={{ touchAction: "none" }}>
      <rect width={width} height={height} fill="#fff" />
      {/* title */}
      <g className={editable ? "el editable" : "el"} onPointerDown={editable ? down("title") : undefined}>
        <rect {...rectOf(box("title"))} fill="transparent" />
        <text x={box("title").x + 4} y={box("title").y + 18} fontSize={15} fontWeight={600}>
          {visual.spec.title}
        </text>
      </g>
      {/* plot */}
      <g className={editable ? "el editable" : "el"} onPointerDown={editable ? down("plot") : undefined}>
        <rect {...rectOf(box("plot"))} fill="transparent" />
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={pi.x} x2={pi.x + pi.w} y1={l.y(t)} y2={l.y(t)} stroke="#eee" />
            <text x={pi.x - 6} y={l.y(t) + 4} fontSize={10} textAnchor="end" fill="#666">
              {fmtNum(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t.label + t.pos} x={t.pos} y={bottom + 14} fontSize={10} textAnchor="middle" fill="#666">
            {t.label}
          </text>
        ))}
        <line x1={pi.x} x2={pi.x + pi.w} y1={bottom} y2={bottom} stroke="#999" />
        <text x={pi.x + pi.w / 2} y={bottom + 28} fontSize={11} textAnchor="middle" fill="#444">
          {visual.spec.x}
        </text>
        <text transform={`translate(${pi.x - 40},${pi.y + pi.h / 2}) rotate(-90)`} fontSize={11} textAnchor="middle" fill="#444">
          {visual.spec.y ? `${visual.spec.aggregate === "none" ? "" : visual.spec.aggregate + " "}${visual.spec.y}` : "count"}
        </text>
        <g clipPath={undefined}>{marks}</g>
        {visual.overlay && (
          <path
            d={d3line()(visual.overlay.map((o) => [xPos(l, o.x), l.y(o.y)] as [number, number])) ?? ""}
            fill="none"
            stroke="#222"
            strokeDasharray="5 4"
            strokeWidth={2}
          />
        )}
      </g>
      {/* legend */}
      {nSeries > 1 && width >= 360 && (
        <g className={editable ? "el editable" : "el"} onPointerDown={editable ? down("legend") : undefined}>
          <rect {...rectOf(box("legend"))} fill="#fff" fillOpacity={0.85} />
          {visual.data.series.map((s, i) => {
            const y = box("legend").y + 12 + i * 16;
            if (y > box("legend").y + box("legend").h) return null;
            return (
              <g key={s.key}>
                <rect x={box("legend").x + 6} y={y - 8} width={10} height={10} fill={color(s.key)} />
                <text x={box("legend").x + 22} y={y + 1} fontSize={11}>
                  {s.key.length > 16 ? s.key.slice(0, 15) + "…" : s.key}
                </text>
              </g>
            );
          })}
        </g>
      )}
      {overlay?.(l)}
      {sel && selected && (
        <g pointerEvents={onHandleDown ? "all" : "none"}>
          <rect {...rectOf(sel)} fill="none" stroke="#4269d0" strokeDasharray="4 3" pointerEvents="none" />
          <rect
            x={sel.x + sel.w - 6}
            y={sel.y + sel.h - 6}
            width={12}
            height={12}
            fill="#4269d0"
            style={{ cursor: "nwse-resize" }}
            onPointerDown={(e) => onHandleDown?.(selected, e)}
          />
        </g>
      )}
    </svg>
  );
});

function rectOf(b: { x: number; y: number; w: number; h: number }) {
  return { x: b.x, y: b.y, width: b.w, height: b.h };
}
