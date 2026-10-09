// The six predefined subtasks, their instructions and answer templates (answer_templates_1: instruction formal),
// and the validation tool_2 applies to eliminate invalid candidates.
import {
  AGG_OPS,
  CHART_TYPES,
  FILTER_OPS,
  TIME_UNITS,
  type Aggregation,
  type ChartType,
  type Encoding,
  type Filter,
  type Sort,
  type StepAnswers,
  type SubtaskId,
  type TableContext,
} from './types.ts';

export interface SubtaskDef {
  id: SubtaskId;
  label: string;
  /** instruction given to model_1 for this subtask */
  instruction: string;
  /** answer template (formal): the JSON shape model_1 must return */
  template: string;
}

export const SUBTASKS: SubtaskDef[] = [
  {
    id: 'columns',
    label: '1. Columns',
    instruction:
      'Select the table columns needed to answer the request (the dimension(s) and measure(s) to show). Do not include columns used only for filtering.',
    template: '["<column>", ...]   // 1 to 3 existing column names',
  },
  {
    id: 'filters',
    label: '2. Filters',
    instruction:
      'Specify row filters implied by the request. Return [] when the request implies no filtering. Use only values that plausibly exist in the column.',
    template: `[{"column": "<column>", "op": ${FILTER_OPS.map((o) => `"${o}"`).join(' | ')}, "value": <string | number | array for "in">}, ...]`,
  },
  {
    id: 'aggregation',
    label: '3. Aggregation',
    instruction:
      'Decide how the measure is aggregated per group. Use op "none" for raw values, "count" with field "*" to count rows. Optionally bin one temporal selected column with a time unit.',
    template: `{"op": ${AGG_OPS.map((o) => `"${o}"`).join(' | ')}, "field": "<selected quantitative column>" | "*" | null, "timeUnit": null | {"field": "<selected temporal column>", "unit": ${TIME_UNITS.map((u) => `"${u}"`).join(' | ')}}}`,
  },
  {
    id: 'chartType',
    label: '4. Chart type',
    instruction: 'Choose the chart type (mark) that best fits the request and the previous answers.',
    template: CHART_TYPES.map((c) => `"${c}"`).join(' | '),
  },
  {
    id: 'encoding',
    label: '5. Encoding',
    instruction:
      'Map selected columns to visual channels. x is the category/time/independent axis, y the measure (for "arc" x is the slice category and y the slice size). Use "*" for y when counting rows. color is an optional extra grouping column.',
    template: '{"x": "<selected column>", "y": "<selected column>" | "*", "color": "<selected column>" | null}',
  },
  {
    id: 'sort',
    label: '6. Sorting',
    instruction: 'Specify sorting of the x axis: by the x values, by the y values, or none.',
    template: '{"by": "none" | "x" | "y", "order": "ascending" | "descending"}',
  },
];

export const SUBTASK_BY_ID = Object.fromEntries(SUBTASKS.map((s) => [s.id, s])) as Record<SubtaskId, SubtaskDef>;

function findColumn(ctx: TableContext, name: unknown) {
  if (typeof name !== 'string') return undefined;
  const n = name.trim().toLowerCase();
  return ctx.columns.find((c) => c.name.toLowerCase() === n);
}

type Sanitizer = (raw: unknown, ctx: TableContext, prev: Partial<StepAnswers>) => unknown | null;

const sanitizeColumns: Sanitizer = (raw, ctx) => {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) return null;
  const out: string[] = [];
  for (const r of raw) {
    const c = findColumn(ctx, r);
    if (!c) return null;
    if (!out.includes(c.name)) out.push(c.name);
  }
  return out;
};

const sanitizeFilters: Sanitizer = (raw, ctx) => {
  if (!Array.isArray(raw)) return null;
  const out: Filter[] = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object') return null;
    const c = findColumn(ctx, (f as any).column);
    const op = (f as any).op;
    let value = (f as any).value;
    if (!c || !FILTER_OPS.includes(op)) return null;
    if (['>', '>=', '<', '<='].includes(op) && c.type === 'nominal') return null;
    const coerce = (v: unknown) => (c.type === 'quantitative' ? Number(v) : String(v));
    if (op === 'in') {
      if (!Array.isArray(value) || value.length === 0) return null;
      value = value.map(coerce);
    } else {
      if (Array.isArray(value) || value === null || value === undefined) return null;
      value = coerce(value);
    }
    if (c.type === 'quantitative' && [value].flat().some((v: unknown) => Number.isNaN(v))) return null;
    out.push({ column: c.name, op, value });
  }
  return out;
};

const sanitizeAggregation: Sanitizer = (raw, ctx, prev) => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as any;
  const cols = prev.columns ?? [];
  if (!AGG_OPS.includes(r.op)) return null;
  let field: string | null = null;
  if (r.op === 'count') field = '*';
  else if (r.op !== 'none') {
    const c = findColumn(ctx, r.field);
    if (!c || c.type !== 'quantitative' || !cols.includes(c.name)) return null;
    field = c.name;
  }
  let timeUnit: Aggregation['timeUnit'] = null;
  if (r.timeUnit && typeof r.timeUnit === 'object') {
    const c = findColumn(ctx, r.timeUnit.field);
    if (!c || c.type !== 'temporal' || !cols.includes(c.name) || !TIME_UNITS.includes(r.timeUnit.unit)) return null;
    timeUnit = { field: c.name, unit: r.timeUnit.unit };
  }
  return { op: r.op, field, timeUnit } satisfies Aggregation;
};

const sanitizeChartType: Sanitizer = (raw, _ctx, prev) => {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  const mapped = v === 'pie' ? 'arc' : v === 'scatter' ? 'point' : v;
  if (!CHART_TYPES.includes(mapped as ChartType)) return null;
  if (mapped === 'arc' && prev.aggregation && prev.aggregation.op === 'none') return null;
  return mapped;
};

const sanitizeEncoding: Sanitizer = (raw, ctx, prev) => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as any;
  const allowed = new Set([...(prev.columns ?? [])]);
  const agg = prev.aggregation;
  const resolve = (v: unknown): string | null | undefined => {
    if (v === null || v === undefined || v === '') return null;
    if (v === '*') return agg?.op === 'count' ? '*' : undefined;
    const c = findColumn(ctx, v);
    return c && allowed.has(c.name) ? c.name : undefined;
  };
  const x = resolve(r.x);
  const y = resolve(r.y);
  const color = resolve(r.color);
  if (x === undefined || y === undefined || color === undefined) return null;
  if (!x || !y) return null;
  if (x === y || color === x || color === y) return null;
  if (agg && agg.op !== 'none' && agg.field !== x && agg.field !== y) return null;
  if (agg?.timeUnit && ![x, color].includes(agg.timeUnit.field)) return null;
  if (prev.chartType === 'arc' && agg?.field !== y) return null;
  return { x, y, color } satisfies Encoding;
};

const sanitizeSort: Sanitizer = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as any;
  if (!['none', 'x', 'y'].includes(r.by)) return null;
  const order = r.order === 'descending' ? 'descending' : 'ascending';
  return { by: r.by, order } satisfies Sort;
};

export const SANITIZERS: Record<SubtaskId, Sanitizer> = {
  columns: sanitizeColumns,
  filters: sanitizeFilters,
  aggregation: sanitizeAggregation,
  chartType: sanitizeChartType,
  encoding: sanitizeEncoding,
  sort: sanitizeSort,
};

/** tool_2 validity check over a (partial) path: every answered step must be valid given the ones before it. */
export function validateAnswers(answers: Partial<StepAnswers>, ctx: TableContext): { valid: boolean; error?: string } {
  const prev: Partial<StepAnswers> = {};
  for (const s of SUBTASKS) {
    if (!(s.id in answers)) continue;
    const clean = SANITIZERS[s.id]((answers as any)[s.id], ctx, prev);
    if (clean === null) return { valid: false, error: `invalid answer for ${s.label}` };
    (prev as any)[s.id] = clean;
  }
  return { valid: true };
}

export function isComplete(a: Partial<StepAnswers>): a is StepAnswers {
  return SUBTASKS.every((s) => s.id in a);
}

export function formatAnswer(id: SubtaskId, value: unknown): string {
  if (value === undefined) return '—';
  switch (id) {
    case 'columns':
      return (value as string[]).join(', ');
    case 'filters': {
      const f = value as Filter[];
      return f.length ? f.map((x) => `${x.column} ${x.op} ${JSON.stringify(x.value)}`).join(' AND ') : 'no filter';
    }
    case 'aggregation': {
      const a = value as Aggregation;
      const base = a.op === 'none' ? 'no aggregation' : a.op === 'count' ? 'count of rows' : `${a.op}(${a.field})`;
      return a.timeUnit ? `${base}, ${a.timeUnit.field} by ${a.timeUnit.unit}` : base;
    }
    case 'chartType':
      return String(value);
    case 'encoding': {
      const e = value as Encoding;
      return `x=${e.x}, y=${e.y}${e.color ? `, color=${e.color}` : ''}`;
    }
    case 'sort': {
      const s = value as Sort;
      return s.by === 'none' ? 'unsorted' : `by ${s.by}, ${s.order}`;
    }
  }
}
