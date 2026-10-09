// tool_2 — the recommender's knowledge base.
//   compose  : r7 + r5 + r6 → r8 (constraint program); r15 + r6 → r16 (anchored program)
//   evaluate : r11* → r12* / r19* → r20* (costs)
//   select   : → r13* / r21* (top-k)
//   match    : r7_2 + r30 + r5 → r32* (adjustment scripts that satisfy r5)
//   extract  : r34 + r13* → r35* (feature facts of a preference pair)
//   modify   : r6 + r35* → r6_2 (learned weights)
import {
  CHANNELS,
  DATA_SOFT,
  HARD_CONSTRAINTS,
  MARKS,
  SOFT_CONSTRAINTS,
  type ChartRequest,
  type DataSchema,
  type ExecutedChart,
  type HardConstraint,
  type PreferencePair,
  type Query,
  type SoftConstraint,
  type Weights,
} from '../types';
import { checkHard, staticViolations, weightedCost } from './constraints';
import { applyOps, parseEditScript, typedEncodings } from './tool4_vegalite';

export const DEFAULT_WEIGHTS: Weights = {
  aggregate: 1,
  bin: 2,
  count: 1,
  color_used: 3,
  size_used: 4,
  shape_used: 4,
  facet_used: 6,
  continuous_on_color: 5,
  high_cardinality_color: 8,
  discrete_on_y: 1,
  temporal_not_on_x: 4,
  line_without_order: 6,
  mark_tick: 3,
  mark_rect: 3,
  mark_area: 2,
  point_on_aggregate: 3,
  bar_unaggregated: 5,
  extra_field: 4,
  overplotting: 3,
  too_many_categories: 6,
  anchor_edit: 3,
};

export const ALL_HARD = Object.fromEntries(Object.keys(HARD_CONSTRAINTS).map((k) => [k, true])) as Record<HardConstraint, boolean>;

const qs = (s: string) => `"${s.replace(/"/g, '\\"')}"`;

function header(schema: DataSchema, title: string) {
  const lines = [`% ${title}`, `% data: ${schema.tableName}, ${schema.rowCount} rows`];
  for (const f of schema.fields) lines.push(`field ${qs(f.name)} ${f.type} card ${f.cardinality}`);
  return lines;
}

function softLines(w: Partial<Weights>, skip: SoftConstraint[] = []) {
  return (Object.keys(SOFT_CONSTRAINTS) as SoftConstraint[])
    .filter((k) => !skip.includes(k))
    .map((k) => `soft ${k} ${w[k] ?? 0}`);
}

/** `[tool_2 compose]` (process 2): r7 + r5 + r6 (+ r3) → r8. */
export function composeProgram(schema: DataSchema, query: Query, req: ChartRequest, weights: Weights): string {
  const lines = header(schema, 'r8 — constraint program composed by tool_2 from query r7, request r5 and weights r6');
  lines.push('', '% domain');
  lines.push(`mark ${(query.mark === '?' ? req.marks : [query.mark]).join(' | ')}`);
  lines.push(`channel ${req.channels.join(' | ')}`);
  lines.push('', '% query slots');
  query.encodings.forEach((e, i) => {
    const flags = e.optional ? ' optional extra' : '';
    const f = e.field === '?' ? '?' : qs(e.field);
    lines.push(`slot e${i}${flags} field ${f} channel ${e.channel} aggregate ${e.aggregate} bin ${e.bin}`);
  });
  lines.push('', '% hard constraints (from r5)');
  for (const [k, on] of Object.entries(req.hard)) if (on) lines.push(`hard ${k}`);
  lines.push('', '% soft constraints and weights (from r6)');
  lines.push(...softLines(weights, ['anchor_edit']));
  lines.push('', `optimize top ${Math.max(req.topK * 3, 30)}`);
  return lines.join('\n');
}

/** `[tool_2 compose]` (process 3): r15 + r6 (+ r3) → r16 — programs for charts near an anchor chart. */
export function composeAnchoredProgram(schema: DataSchema, anchor: ExecutedChart, weights: Weights, maxEdits = 2): string {
  const s = anchor.solution;
  const lines = header(schema, `r16 — anchored program composed by tool_2 around chart ${anchor.id}`);
  lines.push('', '% domain');
  lines.push(`mark ${MARKS.join(' | ')}`);
  lines.push(`channel ${CHANNELS.join(' | ')}`);
  lines.push('', '% slots: one per anchor encoding, plus one extra');
  s.encodings.forEach((_, i) => lines.push(`slot a${i} optional field ? channel ? aggregate ? bin ?`));
  lines.push(`slot x0 optional extra field ? channel ? aggregate ? bin ?`);
  lines.push('', '% anchor');
  lines.push(`anchor mark ${s.mark}`);
  s.encodings.forEach((e, i) => lines.push(`anchor slot a${i} ${qs(e.field)} ${e.channel} ${e.aggregate} ${e.bin}`));
  lines.push(`maxedits ${maxEdits}`);
  lines.push('', '% hard constraints (knowledge base defaults)');
  for (const k of Object.keys(HARD_CONSTRAINTS)) lines.push(`hard ${k}`);
  lines.push('', '% soft constraints and weights (from r6)');
  lines.push(...softLines(weights, ['extra_field']));
  lines.push('soft extra_field 0', '', 'optimize top 40');
  return lines.join('\n');
}

/** `[tool_2 evaluate]`: total cost = static cost from the solver + weighted execution-time violations. */
export function evaluate(charts: ExecutedChart[]): number[] {
  return charts.map((c) => {
    let cost = c.solution.staticCost;
    for (const k of DATA_SOFT) cost += (c.solution.dataWeights[k] ?? 0) * (c.violations[k] ?? 0);
    return cost;
  });
}

/** `[tool_2 select]`: keep the k cheapest charts, with their cost attached. */
export function selectTop(charts: ExecutedChart[], costs: number[], k: number): ExecutedChart[] {
  return charts
    .map((c, i) => ({ ...c, cost: costs[i] }))
    .sort((a, b) => a.cost! - b.cost! || a.id.localeCompare(b.id, undefined, { numeric: true }))
    .slice(0, k);
}

/** Quote the field argument of an edit operation. */
export const formatOp = (t: string[]) =>
  t.map((x, i) => (i === 2 && !(t[0] === 'set' && t[1] === 'mark') && t[0] !== 'swap' ? qs(x) : x)).join(' ');

export interface Adjustment {
  script: string;
  summary: string;
  relevant: boolean;
}

/** `[tool_2 match]` (process 7): adjustment scripts that, applied to r7_2, satisfy the hard constraints of r5. */
export function matchAdjustments(query: Query, editScript: string, req: ChartRequest, schema: DataSchema, limit = 8) {
  const cards = Object.fromEntries(schema.fields.map((f) => [f.name, f.cardinality]));
  const valid = (q: Query) => {
    if (q.mark === '?') return 'mark not specified';
    return checkHard(q.mark, typedEncodings(q.encodings, schema), cards, req.hard);
  };
  const currentProblem = valid(query);
  const ed = parseEditScript(editScript);
  const touched = new Set(ed.ops.map((t) => (t[0] === 'set' && t[1] === 'mark' ? '' : t[2])).filter(Boolean));
  const fields = query.encodings.map((e) => e.field).filter((f): f is string => f !== '?');
  const cands: string[][][] = [];
  for (const m of req.marks) if (m !== query.mark) cands.push([['set', 'mark', m]]);
  for (const f of fields) {
    for (const c of req.channels) cands.push([['set', 'channel', f, c]]);
    if (f !== '*') {
      for (const a of ['none', 'mean', 'sum', 'median']) cands.push([['set', 'aggregate', f, a]]);
      cands.push([['toggle', 'bin', f]]);
    }
    if (fields.length > 1) cands.push([['remove', 'field', f]]);
  }
  for (const c of req.channels) if (!query.encodings.some((e) => e.channel === c)) cands.push([['add', 'field', '*', 'channel', c]]);
  cands.push([['swap', 'x', 'y']]);

  const out: (Adjustment & { cost: number })[] = [];
  const seen = new Set<string>();
  for (const ops of cands) {
    let next: Query;
    try {
      next = applyOps(query, ops) as Query;
    } catch {
      continue;
    }
    if (valid(next)) continue;
    const key = JSON.stringify(next);
    if (seen.has(key) || key === JSON.stringify(query)) continue;
    seen.add(key);
    const encs = typedEncodings(next.encodings, schema);
    const cost = weightedCost(staticViolations(next.mark as never, encs, cards, 0), DEFAULT_WEIGHTS);
    const summary = ops.map((t) => t.join(' ')).join('; ');
    const relevant = ops.some((t) => touched.has(t[2]));
    const script = [`% r32 — adjustment matched by tool_2`, `target main`, ...ops.map(formatOp)].join('\n');
    out.push({ script, summary, relevant, cost });
  }
  out.sort((a, b) => +b.relevant - +a.relevant || a.cost - b.cost);
  return { problem: currentProblem, adjustments: out.slice(0, limit) };
}

/** `[tool_2 extract]` (process 8): feature facts of the preferred and the less preferred chart. */
export function extractFeatures(pair: PreferencePair, charts: ExecutedChart[]): string[] {
  return [pair.better, pair.worse].map((id) => {
    const c = charts.find((x) => x.id === id);
    if (!c) throw new Error(`chart ${id} not found`);
    const role = id === pair.better ? 'preferred' : 'dispreferred';
    const lines = [`${role}(${id}).`];
    for (const k of Object.keys(SOFT_CONSTRAINTS) as SoftConstraint[])
      if (c.violations[k]) lines.push(`feature(${id},${k},${c.violations[k]}).`);
    return lines.join('\n');
  });
}

export function parseFeatureFacts(text: string): Partial<Record<SoftConstraint, number>> {
  const v: Partial<Record<SoftConstraint, number>> = {};
  for (const m of text.matchAll(/feature\([^,]+,(\w+),(\d+)\)/g)) v[m[1] as SoftConstraint] = Number(m[2]);
  return v;
}

/**
 * `[tool_2 modify]` (process 8): r6 + r35* → r6_2. A pairwise perceptron step:
 * if the preferred chart does not cost at least 1 less than the other, move weights by the feature difference.
 */
export function updateWeights(weights: Weights, features: string[], rate = 1): { weights: Weights; changed: SoftConstraint[] } {
  const fb = parseFeatureFacts(features[0]);
  const fw = parseFeatureFacts(features[1]);
  const cb = weightedCost(fb, weights);
  const cw = weightedCost(fw, weights);
  const next = { ...weights };
  const changed: SoftConstraint[] = [];
  if (cb + 1 > cw) {
    for (const k of Object.keys(SOFT_CONSTRAINTS) as SoftConstraint[]) {
      const d = (fw[k] ?? 0) - (fb[k] ?? 0);
      if (d !== 0) {
        next[k] = Math.max(0, next[k] + rate * d);
        if (next[k] !== weights[k]) changed.push(k);
      }
    }
  }
  return { weights: next, changed };
}
