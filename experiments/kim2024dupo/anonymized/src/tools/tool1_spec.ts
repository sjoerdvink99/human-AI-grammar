// tool_1 — spec engine: data profiling, query composition and modification,
// multi-view composition, and translation of edit requests into edit scripts.
import type {
  ChartRequest,
  Composition,
  DataSchema,
  EditRequest,
  EditScope,
  ExecutedChart,
  FieldProfile,
  FieldType,
  ProfileOptions,
  Query,
  QueryEncoding,
  Row,
  Table,
} from '../types';

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ]\d{2}:\d{2}(:\d{2})?)?/;

function inferType(values: (string | number | Date | null)[]): FieldType {
  const present = values.filter((v) => v !== null && v !== '');
  if (!present.length) return 'nominal';
  if (present.every((v) => v instanceof Date || (typeof v === 'string' && DATE_RE.test(v) && !isNaN(Date.parse(v)))))
    return 'temporal';
  if (present.every((v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))))) {
    const nums = present.map(Number);
    const distinct = new Set(nums).size;
    if (nums.every(Number.isInteger) && distinct <= 10) return 'ordinal';
    return 'quantitative';
  }
  return 'nominal';
}

/** `[tool_1 execute]` (process 1): r1 + r2 → r3. */
export function profileTable(table: Table, opts: ProfileOptions): DataSchema {
  const cols = table.columns.filter((c) => opts.includedColumns.includes(c));
  const src = table.rows.slice(0, opts.rowLimit > 0 ? opts.rowLimit : undefined);
  const fields: FieldProfile[] = cols.map((name) => {
    const raw = src.map((r) => r[name] ?? null);
    const override = opts.typeOverrides[name];
    const type = override && override !== 'auto' ? override : inferType(raw);
    const present = raw.filter((v) => v !== null && v !== '');
    const counts = new Map<string, number>();
    for (const v of present) {
      const k = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const topValues = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([value, count]) => ({ value, count }));
    const p: FieldProfile = { name, type, cardinality: counts.size, missing: raw.length - present.length, topValues };
    if (type === 'quantitative' || type === 'ordinal') {
      const nums = present.map(Number).filter((n) => !isNaN(n));
      if (nums.length) {
        p.min = Math.min(...nums);
        p.max = Math.max(...nums);
        p.mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      }
    } else if (type === 'temporal') {
      const ds = [...counts.keys()].sort();
      p.min = ds[0];
      p.max = ds[ds.length - 1];
    }
    return p;
  });
  const rows: Row[] = src.map((r) => {
    const o: Row = {};
    for (const f of fields) {
      const v = r[f.name] ?? null;
      if (v === null || v === '') o[f.name] = null;
      else if (f.type === 'quantitative' || f.type === 'ordinal') o[f.name] = isNaN(Number(v)) ? null : Number(v);
      else if (f.type === 'temporal') o[f.name] = v instanceof Date ? v.toISOString() : String(v);
      else o[f.name] = String(v);
    }
    return o;
  });
  return { tableName: table.name, rowCount: rows.length, fields, rows };
}

/** `[tool_1 compose]` (process 2): r3 + r5 + r6 → r7 — the partial query. */
export function composeQuery(schema: DataSchema, req: ChartRequest): Query {
  const encodings: QueryEncoding[] = req.fields
    .filter((f) => schema.fields.some((sf) => sf.name === f))
    .map((f) => {
      const type = schema.fields.find((sf) => sf.name === f)!.type;
      const q = type === 'quantitative';
      return { field: f, channel: '?', aggregate: q ? '?' : 'none', bin: q ? '?' : false };
    });
  const extras = Math.max(req.maxExtraFields, encodings.length === 0 ? 1 : 0);
  for (let i = 0; i < extras; i++) {
    // With no requested fields the first wildcard slot is required.
    encodings.push({ field: '?', channel: '?', aggregate: '?', bin: '?', optional: !(encodings.length === 0 && i === 0) });
  }
  return { mark: req.marks.length === 1 ? req.marks[0] : '?', encodings };
}

export const isComplete = (q: Query) =>
  q.mark !== '?' && q.encodings.every((e) => e.field !== '?' && e.channel !== '?' && e.aggregate !== '?' && e.bin !== '?');

/** `[tool_1 modify]` (process 4): r7 + r23 → r7_2 — the chosen chart becomes the main specification. */
export function queryFromChart(chart: ExecutedChart): Query {
  return {
    mark: chart.solution.mark,
    encodings: chart.solution.encodings.map((e) => ({ field: e.field, channel: e.channel, aggregate: e.aggregate, bin: e.bin })),
  };
}

export function queryEncodingsTyped(q: Query, schema: DataSchema) {
  return q.encodings
    .filter((e) => e.field !== '?' && e.channel !== '?')
    .map((e) => ({
      field: e.field as string,
      type: e.field === '*' ? ('quantitative' as FieldType) : (schema.fields.find((f) => f.name === e.field)?.type ?? 'nominal'),
      channel: e.channel as Exclude<typeof e.channel, '?'>,
      aggregate: e.aggregate === '?' ? 'none' : e.aggregate,
      bin: e.bin === '?' ? false : e.bin,
    }));
}

/** `[tool_1 compose]` (process 5): r7 + r25 → r26 — main view and the chosen related chart side by side. */
export function composeViews(main: Query, related: ExecutedChart, schema: DataSchema, layout: Composition['layout'] = 'hconcat'): Composition {
  const views: Composition['views'] = [];
  if (isComplete(main)) views.push({ role: 'main', mark: main.mark as Exclude<Query['mark'], '?'>, encodings: queryEncodingsTyped(main, schema) });
  views.push({ role: 'related', mark: related.solution.mark, encodings: related.solution.encodings.map((e) => ({ ...e })) });
  return { layout, views };
}

const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;

/** `[tool_1 translate]` (process 6): r28 + r29 → r30 — an edit script. */
export function editRequestToScript(req: EditRequest, scope: EditScope): string {
  const lines = [`% r30 — edit script translated by tool_1`, `target ${scope.target}`, `layout ${scope.layout}`];
  switch (req.op) {
    case 'set_mark':
      lines.push(`set mark ${req.mark}`);
      break;
    case 'add_field':
      lines.push(`add field ${q(req.field!)} channel ${req.channel}`);
      break;
    case 'remove_field':
      lines.push(`remove field ${q(req.field!)}`);
      break;
    case 'set_channel':
      lines.push(`set channel ${q(req.field!)} ${req.channel}`);
      break;
    case 'set_aggregate':
      lines.push(`set aggregate ${q(req.field!)} ${req.aggregate}`);
      break;
    case 'toggle_bin':
      lines.push(`toggle bin ${q(req.field!)}`);
      break;
    case 'swap_xy':
      lines.push(`swap x y`);
      break;
  }
  return lines.join('\n');
}
