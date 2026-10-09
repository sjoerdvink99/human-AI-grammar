// tool_2 compose / translate: step answers <-> configuration <-> Vega-Lite specification.
import type {
  ChannelConfig,
  ChartConfig,
  ChartType,
  ColumnType,
  Filter,
  Sort,
  StepAnswers,
  TableContext,
  TimeUnit,
  VegaLiteSpec,
} from './types.ts';

const SCHEMA = 'https://vega.github.io/schema/vega-lite/v5.json';

function columnType(ctx: TableContext, field: string): ColumnType {
  if (field === '*') return 'quantitative';
  return ctx.columns.find((c) => c.name === field)?.type ?? 'nominal';
}

/** step answers -> configuration */
export function answersToConfig(a: StepAnswers, ctx: TableContext): ChartConfig {
  const channel = (field: string | null): ChannelConfig | null => {
    if (!field) return null;
    const agg = a.aggregation;
    const aggregate = agg.op !== 'none' && agg.field === field ? agg.op : 'none';
    const timeUnit = agg.timeUnit?.field === field ? agg.timeUnit.unit : null;
    return { field, type: columnType(ctx, field), aggregate, timeUnit };
  };
  return {
    mark: a.chartType,
    x: channel(a.encoding.x),
    y: channel(a.encoding.y),
    color: channel(a.encoding.color),
    sort: a.sort,
    filters: a.filters,
  };
}

/** configuration -> step answers (used to parse chart configurations into subtask answers) */
export function configToAnswers(cfg: ChartConfig): StepAnswers {
  const chans = [cfg.x, cfg.y, cfg.color].filter((c): c is ChannelConfig => !!c);
  const columns = [...new Set(chans.map((c) => c.field).filter((f) => f !== '*'))];
  const aggCh = chans.find((c) => c.aggregate !== 'none');
  const tuCh = chans.find((c) => c.timeUnit);
  return {
    columns,
    filters: cfg.filters,
    aggregation: {
      op: aggCh ? aggCh.aggregate : 'none',
      field: aggCh ? (aggCh.aggregate === 'count' ? '*' : aggCh.field) : null,
      timeUnit: tuCh ? { field: tuCh.field, unit: tuCh.timeUnit as TimeUnit } : null,
    },
    chartType: cfg.mark,
    encoding: { x: cfg.x?.field ?? null, y: cfg.y?.field ?? null, color: cfg.color?.field ?? null },
    sort: cfg.sort,
  };
}

function filterToTransform(f: Filter, ctx: TableContext): Record<string, unknown> {
  const t = columnType(ctx, f.column);
  if (t === 'temporal' && ['>', '>=', '<', '<='].includes(f.op)) {
    return { filter: `toDate(datum[${JSON.stringify(f.column)}]) ${f.op} toDate(${JSON.stringify(String(f.value))})` };
  }
  switch (f.op) {
    case '==':
      return { filter: { field: f.column, equal: f.value } };
    case '!=':
      return { filter: { not: { field: f.column, equal: f.value } } };
    case '>':
      return { filter: { field: f.column, gt: f.value } };
    case '>=':
      return { filter: { field: f.column, gte: f.value } };
    case '<':
      return { filter: { field: f.column, lt: f.value } };
    case '<=':
      return { filter: { field: f.column, lte: f.value } };
    case 'in':
      return { filter: { field: f.column, oneOf: f.value } };
  }
}

const TEMPORAL_EXPR = /^toDate\(datum\[("(?:[^"\\]|\\.)*")\]\) (>=|<=|>|<) toDate\(("(?:[^"\\]|\\.)*")\)$/;

function transformToFilter(t: any): Filter | null {
  const f = t?.filter;
  if (typeof f === 'string') {
    const m = TEMPORAL_EXPR.exec(f);
    return m ? { column: JSON.parse(m[1]), op: m[2] as Filter['op'], value: JSON.parse(m[3]) } : null;
  }
  if (!f || typeof f !== 'object') return null;
  if (f.not && 'equal' in f.not) return { column: f.not.field, op: '!=', value: f.not.equal };
  const pairs: [string, Filter['op']][] = [
    ['equal', '=='],
    ['gt', '>'],
    ['gte', '>='],
    ['lt', '<'],
    ['lte', '<='],
    ['oneOf', 'in'],
  ];
  for (const [k, op] of pairs) if (k in f) return { column: f.field, op, value: f[k] };
  return null;
}

function channelToVL(ch: ChannelConfig): Record<string, unknown> {
  if (ch.field === '*' || (ch.aggregate === 'count' && ch.field === '*')) {
    return { aggregate: 'count', type: 'quantitative', title: 'Count' };
  }
  const out: Record<string, unknown> = { field: ch.field, type: ch.type };
  if (ch.aggregate !== 'none') {
    out.aggregate = ch.aggregate;
    out.type = 'quantitative';
  }
  if (ch.timeUnit) {
    out.timeUnit = ch.timeUnit;
    out.type = ch.timeUnit === 'month' ? 'ordinal' : 'temporal';
  }
  return out;
}

function vlToChannel(enc: any, ctx: TableContext): ChannelConfig | null {
  if (!enc) return null;
  if (enc.aggregate === 'count' && !enc.field) return { field: '*', type: 'quantitative', aggregate: 'count', timeUnit: null };
  if (!enc.field) return null;
  const type: ColumnType = enc.timeUnit ? 'temporal' : enc.type === 'ordinal' ? columnType(ctx, enc.field) : enc.aggregate ? columnType(ctx, enc.field) : enc.type;
  return { field: enc.field, type, aggregate: enc.aggregate ?? 'none', timeUnit: enc.timeUnit ?? null };
}

function sortToVL(sort: Sort, otherChannel: 'x' | 'y' | 'theta'): unknown {
  if (sort.by === 'none') return null;
  if (sort.by === 'x') return sort.order;
  return sort.order === 'descending' ? `-${otherChannel}` : otherChannel;
}

function vlToSort(s: unknown): Sort {
  if (typeof s !== 'string') return { by: 'none', order: 'ascending' };
  if (s === 'ascending' || s === 'descending') return { by: 'x', order: s };
  return { by: 'y', order: s.startsWith('-') ? 'descending' : 'ascending' };
}

/** tool_2 translate: configuration -> Vega-Lite specification */
export function configToSpec(cfg: ChartConfig, ctx: TableContext, title?: string): VegaLiteSpec {
  const encoding: Record<string, unknown> = {};
  if (cfg.mark === 'arc') {
    if (cfg.y) encoding.theta = channelToVL(cfg.y);
    if (cfg.x) {
      const c = channelToVL(cfg.x);
      const s = sortToVL(cfg.sort, 'theta');
      encoding.color = s ? { ...c, sort: s } : c;
    }
  } else {
    if (cfg.x) {
      const c = channelToVL(cfg.x);
      const s = sortToVL(cfg.sort, 'y');
      encoding.x = s ? { ...c, sort: s } : c;
    }
    if (cfg.y) encoding.y = channelToVL(cfg.y);
    if (cfg.color) encoding.color = channelToVL(cfg.color);
  }
  const spec: VegaLiteSpec = {
    $schema: SCHEMA,
    ...(title ? { title } : {}),
    data: { name: 'table' },
    ...(cfg.filters.length ? { transform: cfg.filters.map((f) => filterToTransform(f, ctx)) } : {}),
    mark: { type: cfg.mark, tooltip: true, ...(cfg.mark === 'line' ? { point: true } : {}) },
    encoding,
  };
  return spec;
}

/** tool_2 translate: Vega-Lite specification -> configuration */
export function specToConfig(spec: VegaLiteSpec, ctx: TableContext): ChartConfig {
  const mark = (typeof spec.mark === 'string' ? spec.mark : spec.mark?.type) as ChartType;
  const enc = spec.encoding ?? {};
  const filters = ((spec.transform ?? []) as unknown[]).map(transformToFilter).filter((f): f is Filter => !!f);
  if (mark === 'arc') {
    return {
      mark,
      x: vlToChannel(enc.color, ctx),
      y: vlToChannel(enc.theta, ctx),
      color: null,
      sort: vlToSort(enc.color?.sort),
      filters,
    };
  }
  return {
    mark,
    x: vlToChannel(enc.x, ctx),
    y: vlToChannel(enc.y, ctx),
    color: vlToChannel(enc.color, ctx),
    sort: vlToSort(enc.x?.sort),
    filters,
  };
}

/** tool_2 compose: step answers -> specification */
export function composeSpec(a: StepAnswers, ctx: TableContext): VegaLiteSpec {
  return configToSpec(answersToConfig(a, ctx), ctx);
}

/** tool_1 extract: parse a chart configuration (spec) into the six subtask answers */
export function specToAnswers(spec: VegaLiteSpec, ctx: TableContext): StepAnswers {
  return configToAnswers(specToConfig(spec, ctx));
}
