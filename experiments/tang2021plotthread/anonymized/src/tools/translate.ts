// [tool translate] — deterministic conversion of spatial instructions into instruction records.
import type { ScaleBand } from "d3-scale";
import type { Brush, Filter, FilterQuery, PatternQuery, PatternSketch, Visual } from "../types";
import { SHAPE_LEN, resample, znorm } from "./execute";
import { xInvert, type Layout } from "./layout";

/** r3 (pixel polyline drawn over r2) → r4 (pattern query in data space). */
export function translateSketch(sketch: PatternSketch, chart: Visual, layout: Layout, topK = 3): PatternQuery {
  if (layout.xType === "nominal") throw new Error("Sketch search needs a time or numeric x axis.");
  if (!chart.spec.y) throw new Error("Sketch search needs a numeric y field.");
  const inner = layout.plotInner;
  const pts = sketch
    .map((p) => ({ px: Math.min(inner.x + inner.w, Math.max(inner.x, p.px)), py: p.py }))
    .sort((a, b) => a.px - b.px);
  // keep strictly increasing x
  const mono: typeof pts = [];
  for (const p of pts) if (!mono.length || p.px > mono[mono.length - 1].px) mono.push(p);
  if (mono.length < 3 || mono[mono.length - 1].px - mono[0].px < 20) throw new Error("Draw a longer stroke from left to right.");
  const xs = mono.map((p) => xInvert(layout, p.px));
  const ys = mono.map((p) => layout.y.invert(p.py));
  const xMin = xs[0];
  const xMax = xs[xs.length - 1];
  return {
    x: chart.spec.x,
    y: chart.spec.y,
    group: chart.spec.color,
    xMin,
    xMax,
    shape: znorm(resample(xs, ys, xMin, xMax, SHAPE_LEN)).map((v) => +v.toFixed(4)),
    topK,
  };
}

/** r13 (rectangle brush on r12) → r14 (filter record). */
export function translateBrush(brush: Brush, chart: Visual, layout: Layout): FilterQuery {
  const x0 = Math.min(brush.x0, brush.x1), x1 = Math.max(brush.x0, brush.x1);
  const y0 = Math.min(brush.y0, brush.y1), y1 = Math.max(brush.y0, brush.y1);
  const filters: Filter[] = [];
  if (layout.xType === "nominal") {
    const band = layout.x as ScaleBand<string>;
    const cats = band.domain().filter((c) => {
      const cx = (band(c) ?? 0) + band.bandwidth() / 2;
      return cx >= x0 && cx <= x1;
    });
    if (!cats.length) throw new Error("The brush does not cover any category.");
    filters.push({ field: chart.spec.x, in: cats });
  } else {
    filters.push({ field: chart.spec.x, min: xInvert(layout, x0), max: xInvert(layout, x1) });
  }
  // y range only maps to rows when values are not aggregated
  if (chart.spec.aggregate === "none" && chart.spec.y && y1 - y0 > 4) {
    filters.push({ field: chart.spec.y, min: layout.y.invert(y1), max: layout.y.invert(y0) });
  }
  return { filters };
}
