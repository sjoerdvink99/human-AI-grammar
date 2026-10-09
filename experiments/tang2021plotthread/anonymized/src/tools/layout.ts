// Pure layout of a Visual: element boxes and scales. Shared by the renderer and the translate tools
// so that pixel-space instructions (sketches, brushes) can be inverted into data space.
import { scaleBand, scaleLinear, scaleTime, type ScaleBand, type ScaleLinear, type ScaleTime } from "d3-scale";
import type { ChartElementId, ElementOverride, Visual } from "../types";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  width: number;
  height: number;
  boxes: Record<ChartElementId, Box>;
  plotInner: Box; // marks area in absolute svg coords
  x: ScaleLinear<number, number> | ScaleTime<number, number> | ScaleBand<string>;
  y: ScaleLinear<number, number>;
  xType: Visual["data"]["xType"];
  seriesKeys: string[];
}

const ZERO: ElementOverride = { dx: 0, dy: 0, dw: 0, dh: 0 };
export const PALETTE = ["#4269d0", "#efb118", "#ff725c", "#6cc5b0", "#3ca951", "#ff8ab7", "#a463f2", "#97bbf5", "#9c6b4e", "#9498a0"];

export function computeLayout(v: Visual, width = 640, height = 380, pending?: { element: ChartElementId; drag: ElementOverride }): Layout {
  const ov = (id: ChartElementId): ElementOverride => {
    const base = v.overrides[id] ?? ZERO;
    if (pending && pending.element === id)
      return { dx: base.dx + pending.drag.dx, dy: base.dy + pending.drag.dy, dw: base.dw + pending.drag.dw, dh: base.dh + pending.drag.dh };
    return base;
  };
  const hasLegend = v.data.series.length > 1 && width >= 360; // compact thumbnails omit the legend
  const legendW = hasLegend ? 130 : 0;
  const base: Record<ChartElementId, Box> = {
    title: { x: 12, y: 6, w: width - 24, h: 26 },
    plot: { x: 8, y: 36, w: width - 16 - legendW, h: height - 44 },
    legend: { x: width - legendW - 4, y: 40, w: legendW, h: Math.min(height - 50, 16 * v.data.series.length + 8) },
  };
  const boxes = {} as Record<ChartElementId, Box>;
  for (const id of Object.keys(base) as ChartElementId[]) {
    const o = ov(id);
    const b = base[id];
    boxes[id] = { x: b.x + o.dx, y: b.y + o.dy, w: Math.max(60, b.w + o.dw), h: Math.max(30, b.h + o.dh) };
  }
  const p = boxes.plot;
  const plotInner: Box = { x: p.x + 52, y: p.y + 6, w: Math.max(20, p.w - 60), h: Math.max(20, p.h - 34) };

  const allPts = v.data.series.flatMap((s) => s.points);
  const ys = allPts.map((q) => q.y).concat(v.overlay?.map((o) => o.y) ?? []);
  let y0 = Math.min(0, ...ys);
  let y1 = Math.max(...ys, 1);
  if (v.spec.mark === "line" || v.spec.mark === "point") {
    y0 = Math.min(...ys);
    const pad = (y1 - y0) * 0.05 || 1;
    y0 -= pad;
    y1 += pad;
  }
  if (!Number.isFinite(y0)) y0 = 0;
  if (!Number.isFinite(y1)) y1 = 1;
  const y = scaleLinear().domain([y0, y1]).nice().range([plotInner.y + plotInner.h, plotInner.y]);

  let x: Layout["x"];
  if (v.data.xType === "nominal") {
    const cats: string[] = [];
    for (const q of allPts) if (!cats.includes(String(q.x))) cats.push(String(q.x));
    x = scaleBand<string>().domain(cats).range([plotInner.x, plotInner.x + plotInner.w]).padding(0.15);
  } else {
    const xs = allPts.map((q) => q.x as number).concat(v.overlay?.map((o) => o.x) ?? []);
    const dom = [Math.min(...xs), Math.max(...xs)];
    if (!Number.isFinite(dom[0])) dom.splice(0, 2, 0, 1);
    if (dom[0] === dom[1]) dom[1] = dom[0] + 1;
    x =
      v.data.xType === "temporal"
        ? scaleTime().domain([new Date(dom[0]), new Date(dom[1])]).range([plotInner.x, plotInner.x + plotInner.w])
        : scaleLinear().domain(dom).range([plotInner.x, plotInner.x + plotInner.w]);
  }
  return { width, height, boxes, plotInner, x, y, xType: v.data.xType, seriesKeys: v.data.series.map((s) => s.key) };
}

export function xPos(l: Layout, xv: number | string): number {
  if (l.xType === "nominal") {
    const b = l.x as ScaleBand<string>;
    return (b(String(xv)) ?? 0) + b.bandwidth() / 2;
  }
  return (l.x as ScaleLinear<number, number>)(xv as number);
}

/** Invert a pixel x to a data value (continuous scales only). */
export function xInvert(l: Layout, px: number): number {
  if (l.xType === "nominal") throw new Error("Cannot invert a categorical axis");
  const s = l.x as ScaleLinear<number, number> | ScaleTime<number, number>;
  const v = s.invert(px);
  return v instanceof Date ? v.getTime() : v;
}
