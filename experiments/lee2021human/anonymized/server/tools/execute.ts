// tool_2 execute — run the Vega-Lite spec (r5) against the data and measure it → r13 (evaluation numeric).
import * as vega from 'vega';
import { compile } from 'vega-lite';
import { CHECK_IDS, type CheckId } from '../../shared/checks';
import type { Row, Scores, VegaLiteSpec } from '../../shared/types';
import { loadSpecRows } from '../datasets';
import { cardinality, dims, fieldType, markType, zeroBaselineOk } from './extract';

/** Compile and run a spec headlessly; returns the view (for SVG) and the number of rendered marks. */
export async function runSpec(spec: VegaLiteSpec, rows: Row[]) {
  const s = structuredClone(spec);
  s.data = { values: rows };
  const vg = compile(s as any).spec;
  const view = new vega.View(vega.parse(vg), { renderer: 'none' });
  await view.runAsync();
  let markCount = 0;
  const walk = (node: any) => {
    if (!node) return;
    if (node.marktype && node.role === 'mark' && Array.isArray(node.items)) markCount += node.items.length;
    for (const it of node.items ?? []) walk(it);
  };
  walk((view.scenegraph() as any).root);
  return { view, markCount, width: view.width(), height: view.height() };
}

const clamp = (x: number) => Math.max(0, Math.min(1, Math.round(x * 1000) / 1000));
/** 1 when x ≤ good, falling linearly to 0 at bad. */
const falloff = (x: number, good: number, bad: number) => clamp(1 - (x - good) / (bad - good));

export interface ExecuteResult {
  scores: Scores; // r13
  markCount: number;
  error?: string;
}

/** r5 is self-contained (its data.url points into the dataset store), so execution needs only r5. */
export async function executeSpec(spec: VegaLiteSpec): Promise<ExecuteResult> {
  let markCount = 0;
  let plot = dims(spec);
  let rows: Row[] = [];
  try {
    rows = await loadSpecRows(spec);
    const r = await runSpec(spec, rows);
    markCount = r.markCount;
    plot = { w: r.width || plot.w, h: r.height || plot.h };
  } catch (e: any) {
    const perCheck = Object.fromEntries(CHECK_IDS.map((c) => [c, 0])) as Record<CheckId, number>;
    return { scores: { perCheck, overall: 0 }, markCount: 0, error: String(e?.message ?? e) };
  }
  const enc = spec.encoding ?? {};
  const mark = markType(spec);
  const xType = fieldType(spec, 'x');
  const colorType = fieldType(spec, 'color');
  const colorCard = enc.color?.field && colorType !== 'quantitative' ? cardinality(rows, enc.color.field) : 0;
  const xCard = enc.x?.field && xType !== 'quantitative' ? cardinality(rows, enc.x.field) : 0;
  const yCard = enc.y?.field && fieldType(spec, 'y') !== 'quantitative' ? cardinality(rows, enc.y.field) : 0;
  const thetaCard = mark === 'arc' ? cardinality(rows, enc.color?.field ?? enc.theta?.field) : 0;
  const scheme = String(enc.color?.scale?.scheme ?? '').toLowerCase();
  const maxLabel = enc.x?.field && xType !== 'quantitative'
    ? Math.max(0, ...rows.map((r) => String(r[enc.x.field] ?? '').length)) : 0;
  const rotated = typeof enc.x?.axis?.labelAngle === 'number' && Math.abs(enc.x.axis.labelAngle) >= 30;
  // Estimated label width (≈6px per char) per category slot.
  const labelPressure = xCard ? (maxLabel * 6) / (plot.w / xCard) : 0;
  const density = markCount / ((plot.w * plot.h) / 1000);
  const ar = plot.w / plot.h;
  const titledAxes = ['x', 'y'].filter((c) => enc[c]).every((c) => !!enc[c].title);

  const perCheck: Record<CheckId, number> = {
    color_cardinality: falloff(colorCard, 8, 20),
    overplotting: ['point', 'circle', 'square', 'tick'].includes(mark)
      ? falloff(density * (1 - 0.6 * +((spec.mark?.opacity ?? 1) < 0.6)), 2, 10) : 1,
    zero_baseline: zeroBaselineOk(spec) ? 1 : 0,
    mark_type_fit: mark === 'line' && (xType === 'nominal') ? 0.1
      : mark === 'bar' && xType === 'quantitative' && !enc.x?.bin ? 0.4
      : mark === 'arc' && !enc.theta ? 0.2 : 1,
    label_readability: rotated ? falloff(labelPressure, 2.5, 6) : falloff(labelPressure, 1, 3),
    titling: (spec.title ? 0.6 : 0) + (titledAxes ? 0.4 : 0),
    aspect_ratio: ar < 1 / 3 ? clamp(ar * 3) : ar > 4 ? clamp(4 / ar) : 1,
    category_overload: falloff(Math.max(xCard, yCard), 30, 80),
    pie_slices: mark === 'arc' ? falloff(thetaCard, 5, 12) : 1,
    color_scheme: colorType === 'quantitative' && ['rainbow', 'sinebow', 'turbo', 'spectral'].includes(scheme) ? 0.1
      : colorType === 'quantitative' && ['category10', 'tableau10', 'tableau20'].includes(scheme) ? 0.2 : 1,
  };
  for (const k of CHECK_IDS) perCheck[k] = clamp(perCheck[k]);
  const vals = Object.values(perCheck);
  return { scores: { perCheck, overall: clamp(vals.reduce((a, b) => a + b, 0) / vals.length) }, markCount };
}
