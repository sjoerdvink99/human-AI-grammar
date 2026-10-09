// tool_2 compose (step answers -> Vega-Lite spec) and tool_2 translate (spec <-> configuration).
import type { Channel, ChartConfig, Filter, Mark, Spec, StepAnswers, TableContext } from './types.ts';
import { availableFields } from './steps.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const lit = (v: unknown) => (typeof v === 'number' ? String(v) : `'${esc(String(v))}'`);

function filterTransform(f: Filter, ctx: TableContext) {
  const isNum = ctx.columns.find((c) => c.name === f.field)?.type === 'quantitative';
  const val = (v: unknown) => (isNum && v !== '' && !isNaN(Number(v)) ? Number(v) : v);
  const d = `datum['${esc(f.field)}']`;
  switch (f.op) {
    case '=':
      return { filter: { field: f.field, equal: val(f.value) } };
    case '!=':
      return { filter: { not: { field: f.field, equal: val(f.value) } } };
    case '>':
      return { filter: { field: f.field, gt: val(f.value) } };
    case '<':
      return { filter: { field: f.field, lt: val(f.value) } };
    case '>=':
      return { filter: { field: f.field, gte: val(f.value) } };
    case '<=':
      return { filter: { field: f.field, lte: val(f.value) } };
    case 'in':
      return { filter: { field: f.field, oneOf: (f.value as unknown[]).map(val) } };
    case 'contains':
      return { filter: `indexOf(lower(${d} + ''), lower(${lit(f.value)})) >= 0` };
  }
}

const vlOp = (op: string) => (op === 'distinct' ? 'distinct' : op === 'count' ? 'count' : op);

/** tool_2 compose: step answers -> specification */
export function composeSpec(stepAnswers: StepAnswers, ctx: TableContext, title = ''): Spec {
  const get = <K extends StepAnswers[number]['step']>(k: K) =>
    stepAnswers.find((s) => s.step === k) as Extract<StepAnswers[number], { step: K }> | undefined;
  const transform: any[] = [];
  for (const f of get('filter')?.filters ?? []) transform.push(filterTransform(f, ctx));
  const agg = get('aggregate');
  if (agg?.aggregate) {
    transform.push({
      aggregate: [{ op: vlOp(agg.aggregate.op), ...(agg.aggregate.field ? { field: agg.aggregate.field } : {}), as: agg.aggregate.as }],
      groupby: agg.groupby,
    });
  }
  const sort = get('sort');
  if (sort?.sort && sort.limit) {
    transform.push({ window: [{ op: 'row_number', as: '__rank' }], sort: [{ field: sort.sort.field, order: sort.sort.order }] });
    transform.push({ filter: `datum.__rank <= ${sort.limit}` });
  }
  const mark = get('mark')?.mark ?? 'bar';
  const enc = get('encoding');
  const fields = availableFields(ctx, stepAnswers);
  const encoding: Record<string, any> = {};
  for (const k of ['x', 'y', 'color', 'theta'] as const) {
    const c = enc?.[k];
    if (c && fields.has(c.field)) encoding[k] = { field: c.field, type: c.type };
  }
  // sort the discrete positional axis by the sort step
  if (sort?.sort) {
    for (const k of ['x', 'y'] as const) {
      const c = encoding[k];
      if (c && (c.type === 'nominal' || c.type === 'ordinal')) {
        c.sort = c.field === sort.sort.field ? sort.sort.order : { field: sort.sort.field, order: sort.sort.order };
      }
    }
  }
  const spec: Spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    ...(title ? { title } : {}),
    data: { name: 'table' },
    ...(transform.length ? { transform } : {}),
    mark: mark === 'point' ? { type: 'point', filled: true } : { type: mark, tooltip: true },
    encoding,
  };
  return spec;
}

/** Fields of the spec's data after its transforms, used to fill the configuration form. */
export function fieldsAfterTransform(ctx: TableContext, transform: any[]): { name: string; type: Channel['type'] }[] {
  let fields: { name: string; type: Channel['type'] }[] = ctx.columns.map((c) => ({ name: c.name, type: c.type }));
  for (const t of transform) {
    if (t.aggregate) {
      const gb: string[] = t.groupby ?? [];
      fields = [
        ...fields.filter((f) => gb.includes(f.name)),
        ...t.aggregate.map((a: any) => ({ name: a.as, type: 'quantitative' as const })),
      ];
    }
  }
  return fields;
}

const markType = (m: any): Mark => (typeof m === 'string' ? m : m?.type) as Mark;
const toChannel = (c: any): Channel | null => (c?.field ? { field: c.field, type: c.type ?? 'nominal' } : null);

/** tool_2 translate: specification -> configuration */
export function specToConfig(spec: Spec): ChartConfig {
  const e = spec.encoding ?? {};
  let sortX: ChartConfig['sortX'] = 'none';
  const s = e.x?.sort;
  if (s === 'ascending' || s === 'descending') sortX = s;
  else if (s === 'y' || (s?.field && s.field === e.y?.field && s.order === 'ascending')) sortX = 'by-y-ascending';
  else if (s === '-y' || s?.field) sortX = s?.order === 'ascending' ? 'by-y-ascending' : 'by-y-descending';
  return {
    title: typeof spec.title === 'string' ? spec.title : spec.title?.text ?? '',
    mark: markType(spec.mark),
    x: toChannel(e.x),
    y: toChannel(e.y),
    color: toChannel(e.color),
    theta: toChannel(e.theta),
    sortX,
    colorScheme: e.color?.scale?.scheme ?? 'tableau10',
    width: typeof spec.width === 'number' ? spec.width : 360,
    height: typeof spec.height === 'number' ? spec.height : 240,
    transform: spec.transform ?? [],
  };
}

/** tool_2 translate: configuration -> specification */
export function configToSpec(cfg: ChartConfig): Spec {
  const encoding: Record<string, any> = {};
  for (const k of ['x', 'y', 'color', 'theta'] as const) {
    const c = cfg[k];
    if (c?.field) encoding[k] = { field: c.field, type: c.type };
  }
  if (encoding.x && cfg.sortX !== 'none') {
    encoding.x.sort =
      cfg.sortX === 'ascending' || cfg.sortX === 'descending'
        ? cfg.sortX
        : cfg.sortX === 'by-y-ascending'
          ? 'y'
          : '-y';
  }
  if (encoding.color) encoding.color.scale = { scheme: cfg.colorScheme };
  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    ...(cfg.title ? { title: cfg.title } : {}),
    width: cfg.width,
    height: cfg.height,
    data: { name: 'table' },
    ...(cfg.transform.length ? { transform: cfg.transform } : {}),
    mark: cfg.mark === 'point' ? { type: 'point', filled: true, tooltip: true } : { type: cfg.mark, tooltip: true },
    encoding,
  };
}
