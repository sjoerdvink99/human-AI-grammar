// tool_5 compose / modify / select on the data pipeline (r27*, r29, r32*, r34*) and
// tool_4 execute: running transforms on r1 with the Vega runtime -> r30.
import { compile } from 'vega-lite';
import { parse, View } from 'vega';
import type { Dataset, Pipeline, PipelineStep, Transform } from '../../../shared/types';

let counter = 0;
const stepsFor = (transforms: Transform[], sourceWidget: string): PipelineStep[] =>
  transforms.map((transform) => ({ id: `step_${++counter}`, sourceWidget, transform, enabled: true }));

/** Process 10 — tool_5 compose: r27_1* -> r29_1 */
export function composePipeline(transforms: Transform[], sourceWidget: string): Pipeline {
  return { steps: stepsFor(transforms, sourceWidget) };
}

/**
 * Process 11 — tool_5 modify: r29_1 + r27_2* -> r29_2.
 * The steps contributed by the changed widget are replaced in place (keeping position);
 * steps from other widgets are kept.
 */
export function mergeIntoPipeline(pipeline: Pipeline, transforms: Transform[], sourceWidget: string): Pipeline {
  const fresh = stepsFor(transforms, sourceWidget);
  const idx = pipeline.steps.findIndex((s) => s.sourceWidget === sourceWidget);
  if (idx < 0) return { steps: [...pipeline.steps, ...fresh] };
  const before = pipeline.steps.slice(0, idx).filter((s) => s.sourceWidget !== sourceWidget);
  const after = pipeline.steps.slice(idx).filter((s) => s.sourceWidget !== sourceWidget);
  return { steps: [...before, ...fresh, ...after] };
}

/** Process 11 — tool_5 compose: r29_2 -> r32* (all enabled transforms in order) */
export function composeTransforms(pipeline: Pipeline): Transform[] {
  return pipeline.steps.filter((s) => s.enabled).map((s) => s.transform);
}

/** Process 12 — r33 (toggle) applied to r29 */
export function toggleStep(pipeline: Pipeline, stepId: string): Pipeline {
  return { steps: pipeline.steps.map((s) => (s.id === stepId ? { ...s, enabled: !s.enabled } : s)) };
}

/** Process 12 — tool_5 select: r29 -> r34* (active subset) */
export const selectActive = composeTransforms;

/** tool_4 execute: r1 + transforms -> r30 */
export async function executeTransforms(data: Dataset, transforms: Transform[]): Promise<Dataset> {
  if (!transforms.length) return data;
  const rows = data.rows.map((r) => ({ ...r }));
  const vl = { data: { name: 'source', values: rows }, transform: transforms, mark: 'point' };
  const vg = compile(vl as never).spec as { marks?: { from?: { data?: string } }[] };
  const name = vg.marks?.[0]?.from?.data;
  if (!name) throw new Error('Could not locate transformed dataset');
  const view = new View(parse(vg as never), { renderer: 'none' });
  await view.runAsync();
  const out = view.data(name) as Record<string, unknown>[];
  const columns: string[] = [];
  const clean = out.map((r) => {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(r)) {
      if (!columns.includes(k)) columns.push(k);
      o[k] = r[k];
    }
    return o;
  });
  view.finalize();
  return { name: `${data.name} (transformed)`, columns: columns.length ? columns : data.columns, rows: clean };
}

export function describeTransform(t: Transform): string {
  if ('filter' in t) return `filter ${typeof t.filter === 'string' ? t.filter : JSON.stringify(t.filter)}`;
  if ('aggregate' in t) return `aggregate ${JSON.stringify(t.aggregate)} by ${JSON.stringify(t.groupby ?? [])}`;
  if ('calculate' in t) return `calculate ${t.as} = ${t.calculate}`;
  if ('window' in t) return `window ${JSON.stringify(t.window)}`;
  if ('bin' in t) return `bin ${t.field} as ${JSON.stringify(t.as)}`;
  if ('sort' in t) return `sort ${JSON.stringify(t.sort)}`;
  return JSON.stringify(t);
}
