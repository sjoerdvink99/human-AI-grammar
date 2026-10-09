// tool_4 — Vega-Lite compiler and executor.
//   `[tool_4 translate]`: answer sets (r9*/r17*) → Vega-Lite specs (r10*/r18*)
//   `[tool_4 execute]`:   Vega-Lite specs → executed chart records (r11*/r19*)
//   `[tool_4 execute]`:   edit scripts (r30/r33) → updated main spec r7 and composition r26
import { compile } from 'vega-lite';
import type {
  Aggregate,
  Channel,
  Composition,
  DataSchema,
  Encoding,
  ExecutedChart,
  Mark,
  Query,
  QueryEncoding,
  Row,
  SoftConstraint,
  Solution,
} from '../types';
import { AGGREGATES, CHANNELS, MARKS } from '../types';
import { isDiscrete } from './constraints';

export function encodingToVl(e: Encoding) {
  if (e.field === '*') return { aggregate: 'count', type: 'quantitative', title: 'Count of records' };
  const o: Record<string, unknown> = { field: e.field, type: e.type };
  if (e.aggregate !== 'none') o.aggregate = e.aggregate;
  if (e.bin) o.bin = true;
  return o;
}

export function chartToVl(mark: Mark, encs: Encoding[], meta?: Record<string, unknown>) {
  const encoding: Record<string, unknown> = {};
  for (const e of encs) encoding[e.channel] = encodingToVl(e);
  const spec: Record<string, unknown> = {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    data: { name: 'table' },
    mark: { type: mark, tooltip: true },
    encoding,
  };
  if (meta) spec.usermeta = meta;
  return spec;
}

/** `[tool_4 translate]`: one answer set → one Vega-Lite spec (formal JSON text). */
export function solutionToVegaLite(s: Solution): string {
  return JSON.stringify(
    chartToVl(s.mark, s.encodings, { solution: s.id, violations: s.violations, staticCost: s.staticCost, dataWeights: s.dataWeights }),
    null,
    2,
  );
}

function binIndex(v: number, min: number, max: number) {
  if (max === min) return 0;
  return Math.min(9, Math.floor(((v - min) / (max - min)) * 10));
}

/** `[tool_4 execute]`: compile the spec and run its grouping on the data to get execution statistics. */
export function executeSpec(vlText: string, solution: Solution, rows: Row[]): ExecutedChart {
  const spec = JSON.parse(vlText) as Record<string, unknown>;
  compile({ ...spec, data: { values: [] } } as never); // throws on an invalid spec
  const encs = solution.encodings;
  const ranges = new Map<string, [number, number]>();
  for (const e of encs)
    if (e.bin) {
      const nums = rows.map((r) => r[e.field]).filter((v): v is number => typeof v === 'number');
      ranges.set(e.field, [Math.min(...nums), Math.max(...nums)]);
    }
  const keyOf = (e: Encoding, r: Row) => {
    const v = r[e.field];
    if (e.bin && typeof v === 'number') return String(binIndex(v, ...ranges.get(e.field)!));
    return String(v);
  };
  const real = encs.filter((e) => e.field !== '*');
  const valid = rows.filter((r) => real.every((e) => r[e.field] !== null && r[e.field] !== undefined));
  const aggregated = encs.some((e) => e.aggregate !== 'none');
  const groupEncs = encs.filter((e) => e.aggregate === 'none' && (isDiscrete(e) || e.type === 'temporal'));
  const markCount = aggregated ? new Set(valid.map((r) => groupEncs.map((e) => keyOf(e, r)).join('|'))).size : valid.length;
  const discreteCardinality: Partial<Record<Channel, number>> = {};
  for (const e of encs) if (isDiscrete(e)) discreteCardinality[e.channel] = new Set(valid.map((r) => keyOf(e, r))).size;
  const facetCells = (discreteCardinality.row ?? 1) * (discreteCardinality.column ?? 1);

  const violations: Partial<Record<SoftConstraint, number>> = { ...solution.violations };
  if ((solution.mark === 'point' || solution.mark === 'tick') && markCount / facetCells > 400) violations.overplotting = 1;
  const many = (['x', 'y', 'color'] as Channel[]).filter((c) => (discreteCardinality[c] ?? 0) > 20).length;
  if (many) violations.too_many_categories = many;
  return {
    id: solution.id,
    solution,
    vlText,
    spec,
    stats: { markCount, discreteCardinality, groups: groupEncs.length },
    violations,
  };
}

// ---------- edit scripts ----------

type View = { mark: Query['mark']; encodings: QueryEncoding[] };

function tok(line: string) {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? m[1].replace(/\\"/g, '"') : m[2]);
  return out;
}

export interface ParsedEdit {
  target: 'main' | 'all_views';
  layout?: 'hconcat' | 'vconcat';
  ops: string[][];
}

export function parseEditScript(script: string): ParsedEdit {
  const out: ParsedEdit = { target: 'main', ops: [] };
  for (const raw of script.split('\n')) {
    const line = raw.replace(/%.*$/, '').trim();
    if (!line) continue;
    const t = tok(line);
    if (t[0] === 'target') out.target = t[1] as ParsedEdit['target'];
    else if (t[0] === 'layout') out.layout = t[1] as 'hconcat' | 'vconcat';
    else out.ops.push(t);
  }
  return out;
}

export function applyOps(view: View, ops: string[][]): View {
  const v: View = { mark: view.mark, encodings: view.encodings.map((e) => ({ ...e })) };
  for (const t of ops) {
    const key = t.slice(0, 2).join(' ');
    const find = (f: string) => v.encodings.find((e) => e.field === f);
    if (key === 'set mark') {
      if (!MARKS.includes(t[2] as Mark)) throw new Error(`unknown mark ${t[2]}`);
      v.mark = t[2] as Mark;
    } else if (key === 'add field') {
      const ch = t[4] as Channel;
      if (!CHANNELS.includes(ch)) throw new Error(`unknown channel ${ch}`);
      v.encodings = v.encodings.filter((e) => e.channel !== ch && e.field !== t[2]);
      v.encodings.push({ field: t[2], channel: ch, aggregate: t[2] === '*' ? 'count' : 'none', bin: false });
    } else if (key === 'remove field') {
      v.encodings = v.encodings.filter((e) => e.field !== t[2]);
    } else if (key === 'set channel') {
      const e = find(t[2]);
      const ch = t[3] as Channel;
      if (e) {
        const other = v.encodings.find((o) => o !== e && o.channel === ch);
        if (other) other.channel = e.channel; // swap occupants
        e.channel = ch;
      }
    } else if (key === 'set aggregate') {
      const e = find(t[2]);
      if (!AGGREGATES.includes(t[3] as Aggregate)) throw new Error(`unknown aggregate ${t[3]}`);
      if (e) {
        e.aggregate = t[3] as Aggregate;
        if (e.aggregate !== 'none') e.bin = false;
      }
    } else if (key === 'toggle bin') {
      const e = find(t[2]);
      if (e) {
        e.bin = !(e.bin === true);
        if (e.bin) e.aggregate = 'none';
      }
    } else if (key === 'swap x') {
      for (const e of v.encodings) if (e.channel === 'x') e.channel = 'y';
      else if (e.channel === 'y') e.channel = 'x';
    } else throw new Error(`unknown edit: ${t.join(' ')}`);
  }
  return v;
}

const typed = (encs: QueryEncoding[], schema: DataSchema): Encoding[] =>
  encs
    .filter((e) => e.field !== '?' && e.channel !== '?')
    .map((e) => ({
      field: e.field as string,
      type: e.field === '*' ? 'quantitative' : (schema.fields.find((f) => f.name === e.field)?.type ?? 'nominal'),
      channel: e.channel as Channel,
      aggregate: e.aggregate === '?' ? 'none' : e.aggregate,
      bin: e.bin === '?' ? false : e.bin,
    }));

/** `[tool_4 execute]` on an edit script: r7 (+ r26) → r7_next (+ r26_next). */
export function runEditScript(
  script: string,
  query: Query,
  composition: Composition | null,
  schema: DataSchema,
): { query: Query; composition: Composition | null } {
  const ed = parseEditScript(script);
  const nextQuery = applyOps(query, ed.ops) as Query;
  let next: Composition | null = null;
  if (composition) {
    next = {
      layout: ed.layout ?? composition.layout,
      views: composition.views.map((view) => {
        if (view.role === 'main') {
          return { role: 'main', mark: (nextQuery.mark === '?' ? view.mark : nextQuery.mark) as Mark, encodings: typed(nextQuery.encodings, schema) };
        }
        if (ed.target !== 'all_views') return view;
        const applied = applyOps({ mark: view.mark, encodings: view.encodings }, ed.ops);
        return { role: view.role, mark: applied.mark as Mark, encodings: typed(applied.encodings, schema) };
      }),
    };
  }
  return { query: nextQuery, composition: next };
}

export { typed as typedEncodings };
