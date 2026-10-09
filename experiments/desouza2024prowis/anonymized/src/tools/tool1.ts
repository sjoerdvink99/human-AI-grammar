// tool_1 — the application's deterministic core: compose, translate, extract, execute, modify.
// Every function is named after the design step it implements.
import type {
  ComparisonSet,
  JobRecord,
  Metric,
  Region,
  RunResult,
  RunTree,
  ScenarioSpec,
  SimParams,
  WorkflowGraph,
} from '../../shared/types.ts';
import { METRICS } from '../../shared/types.ts';

let idCounter = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(++idCounter).toString(36)}`;

// ---------------------------------------------------------------- r1 helpers

/** Convert an uploaded image (r1) into an N×N 0..1 height map (luminance). */
export function imageToHeights(img: CanvasImageSource, N: number): number[] {
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, N, N);
  const d = ctx.getImageData(0, 0, N, N).data;
  const out: number[] = [];
  for (let i = 0; i < N * N; i++) out.push((0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255);
  return out;
}

// ---------------------------------------------------------------- process 1 / 4

/** tool_1 compose: r2 params + r3* regions (drawn on r1) → r4 scenario spec. */
export function composeScenarioSpec(
  params: SimParams,
  regions: Region[],
  heights: number[],
  N: number,
  opts: { name: string; parentId: string | null; version: number; id?: string },
): ScenarioSpec {
  const clean = regions
    .map((r) => ({
      ...r,
      x0: clamp(Math.min(r.x0, r.x1), 0, N),
      x1: clamp(Math.max(r.x0, r.x1), 0, N),
      y0: clamp(Math.min(r.y0, r.y1), 0, N),
      y1: clamp(Math.max(r.y0, r.y1), 0, N),
    }))
    .filter((r) => r.x1 > r.x0 && r.y1 > r.y0);
  return {
    id: opts.id ?? newId('s'),
    name: opts.name,
    parentId: opts.parentId,
    version: opts.version,
    N,
    heights,
    params: { ...params },
    regions: clean,
  };
}

/** tool_1 translate: r4 spec → r5 workflow graph. */
export function translateSpecToWorkflow(spec: ScenarioSpec): WorkflowGraph {
  const src = spec.regions.filter((r) => r.kind === 'source').length;
  const bar = spec.regions.filter((r) => r.kind === 'barrier').length;
  const nodes: WorkflowGraph['nodes'] = [
    { id: 'terrain', label: `Prepare terrain ${spec.N}×${spec.N} (relief ${spec.params.relief} m)`, kind: 'prepare' },
    { id: 'regions', label: `Apply ${src} source(s), ${bar} barrier(s)`, kind: 'prepare' },
    { id: 'sample', label: `Sample ${spec.params.members} members (±${Math.round(spec.params.uncertainty * 100)}%)`, kind: 'sample' },
  ];
  const edges: [string, string][] = [
    ['terrain', 'regions'],
    ['regions', 'sample'],
  ];
  for (let m = 0; m < spec.params.members; m++) {
    nodes.push({ id: `member${m}`, label: m === 0 ? 'Control run' : `Member ${m}`, kind: 'member', member: m });
    edges.push(['sample', `member${m}`], [`member${m}`, 'collect']);
  }
  nodes.push({ id: 'collect', label: `Collect ${spec.params.steps}-step results`, kind: 'collect' });
  return { scenarioId: spec.id, nodes, edges };
}

/** tool_1 compose: r4 + r6* → r7 run tree (adds a root scenario with its member runs). */
export function composeRunTree(tree: RunTree, spec: ScenarioSpec, jobs: JobRecord[]): RunTree {
  return {
    version: tree.version + 1,
    scenarios: {
      ...tree.scenarios,
      [spec.id]: { id: spec.id, type: 'scenario', parentId: null, spec, runIds: jobs.map((j) => j.jobId), createdAt: Date.now() },
    },
    roots: [...tree.roots, spec.id],
    children: { ...tree.children, [spec.id]: [] },
  };
}

/** tool_1 modify: r7_1 + finished branch (r4_2, r8_2*) → r7_2 with the branch attached under its parent. */
export function modifyRunTreeAddBranch(tree: RunTree, spec: ScenarioSpec, jobs: JobRecord[]): RunTree {
  const parent = spec.parentId && tree.scenarios[spec.parentId] ? spec.parentId : null;
  if (!parent) return composeRunTree(tree, spec, jobs);
  return {
    version: tree.version + 1,
    scenarios: {
      ...tree.scenarios,
      [spec.id]: { id: spec.id, type: 'scenario', parentId: parent, spec, runIds: jobs.map((j) => j.jobId), createdAt: Date.now() },
    },
    roots: tree.roots,
    children: { ...tree.children, [parent]: [...(tree.children[parent] ?? []), spec.id], [spec.id]: [] },
  };
}

/** Depth-first order of scenarios with their depth in the tree. */
export function flattenTree(tree: RunTree): { id: string; depth: number }[] {
  const out: { id: string; depth: number }[] = [];
  const visit = (id: string, depth: number) => {
    out.push({ id, depth });
    for (const c of tree.children[id] ?? []) visit(c, depth + 1);
  };
  tree.roots.forEach((r) => visit(r, 0));
  return out;
}

/** The scenario that owns a node id (scenario id or run/job id). */
export function scenarioOfNode(tree: RunTree, nodeId: string): string | null {
  if (tree.scenarios[nodeId]) return nodeId;
  for (const s of Object.values(tree.scenarios)) if (s.runIds.includes(nodeId)) return s.id;
  return null;
}

// ---------------------------------------------------------------- process 2

export interface TableRow {
  scenarioId: string;
  runId: string;
  member: number;
  t: number;
  area: number;
  volume: number;
  maxDepth: number;
}

/** tool_1 extract: r8* → r9 table (one row per run × step). Also used for r25. */
export function extractTable(results: RunResult[]): TableRow[] {
  const rows: TableRow[] = [];
  for (const r of results)
    for (let t = 0; t < r.area.length; t++)
      rows.push({ scenarioId: r.scenarioId, runId: r.jobId, member: r.member, t, area: r.area[t], volume: r.volume[t], maxDepth: r.maxDepth[t] });
  return rows;
}

export interface StatRow {
  t: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  p10: number;
  p90: number;
  n: number;
}

/** tool_1 execute: r9 → r10 ensemble statistics per step for one metric. */
export function executeEnsembleStats(rows: TableRow[], metric: Metric): StatRow[] {
  const byT = groupBy(rows, (r) => r.t);
  return [...byT.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, rs]) => {
      const v = rs.map((r) => r[metric]).sort((a, b) => a - b);
      return { t, mean: mean(v), median: quantile(v, 0.5), min: v[0], max: v[v.length - 1], p10: quantile(v, 0.1), p90: quantile(v, 0.9), n: v.length };
    });
}

/** Mean water depth grid across runs at one saved frame (for the water map chart). */
export function meanFrame(results: RunResult[], frame: number): Float32Array | null {
  if (results.length === 0) return null;
  const size = results[0].N * results[0].N;
  const out = new Float32Array(size);
  for (const r of results) {
    const f = Math.min(frame, r.frameCount - 1);
    for (let i = 0; i < size; i++) out[i] += r.frames[f * size + i] / results.length;
  }
  return out;
}

/** Mean water depth inside a probe region (r14) for each saved frame of a run. */
export function probeSeries(r: RunResult, region: Region): number[] {
  const size = r.N * r.N;
  const out: number[] = [];
  for (let f = 0; f < r.frameCount; f++) {
    let s = 0;
    let n = 0;
    for (let y = region.y0; y < region.y1; y++)
      for (let x = region.x0; x < region.x1; x++) {
        s += r.frames[f * size + y * r.N + x];
        n++;
      }
    out.push(n ? s / n : 0);
  }
  return out;
}

// ---------------------------------------------------------------- process 5

export type BranchSeries = Record<string, { runId: string; area: number[]; volume: number[]; maxDepth: number[] }[]>;

/** tool_1 extract: r7_2 + r8_1* + r8_2* → r19 per-scenario run series. */
export function extractBranchSeries(tree: RunTree, results: Record<string, RunResult>): BranchSeries {
  const out: BranchSeries = {};
  for (const s of Object.values(tree.scenarios))
    out[s.id] = s.runIds.filter((id) => results[id]).map((id) => ({ runId: id, area: results[id].area, volume: results[id].volume, maxDepth: results[id].maxDepth }));
  return out;
}

export type ColorBy = Metric | 'spread';
export interface BranchProfile {
  scenarioId: string;
  raw: Record<ColorBy, number[]>; // per-step value (mean over members, or relative spread)
  norm: Record<ColorBy, number[]>; // normalized 0..1 across all scenarios
  runs: number;
}

/** tool_1 translate: r19 → r20 per-scenario mean profiles normalized across the whole tree. */
export function translateBranchProfiles(series: BranchSeries): BranchProfile[] {
  const profiles: BranchProfile[] = [];
  for (const [scenarioId, runs] of Object.entries(series)) {
    if (runs.length === 0) continue;
    const T = Math.min(...runs.map((r) => r.area.length));
    const raw = {} as Record<ColorBy, number[]>;
    for (const m of METRICS) raw[m] = range(T).map((t) => mean(runs.map((r) => r[m][t])));
    raw.spread = range(T).map((t) => {
      const v = runs.map((r) => r.volume[t]);
      const mu = mean(v);
      return mu > 0 ? std(v) / mu : 0;
    });
    profiles.push({ scenarioId, raw, norm: {} as Record<ColorBy, number[]>, runs: runs.length });
  }
  for (const key of [...METRICS, 'spread'] as ColorBy[]) {
    const all = profiles.flatMap((p) => p.raw[key]);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    for (const p of profiles) p.norm[key] = p.raw[key].map((v) => (hi > lo ? (v - lo) / (hi - lo) : 0));
  }
  return profiles;
}

// ---------------------------------------------------------------- process 6

/** tool_1 compose: r7_2 + r23* (checked nodes) → r24 comparison set. */
export function composeComparisonSet(tree: RunTree, nodeIds: string[], name: string): ComparisonSet {
  const scenarioIds = new Set<string>();
  const runIds = new Set<string>();
  for (const id of nodeIds) {
    const s = tree.scenarios[id];
    if (s) {
      scenarioIds.add(id);
      s.runIds.forEach((r) => runIds.add(r));
    } else {
      const owner = scenarioOfNode(tree, id);
      if (owner) {
        scenarioIds.add(owner);
        runIds.add(id);
      }
    }
  }
  return { id: newId('c'), name, scenarioIds: [...scenarioIds], runIds: [...runIds] };
}

// ---------------------------------------------------------------- process 7

export type Statistic = 'mean' | 'median' | 'min' | 'max' | 'p90';
export interface CompareSpec {
  metric: Metric;
  statistic: Statistic;
  groupBy: 'scenario' | 'run';
}
export interface CompareRow {
  group: string;
  t: number;
  value: number;
}

/** tool_1 extract: r24 + r8_1* + r8_2* → r25 comparison table. */
export function extractComparisonTable(set: ComparisonSet, results: Record<string, RunResult>): TableRow[] {
  return extractTable(set.runIds.map((id) => results[id]).filter(Boolean));
}

/** tool_1 execute: r25 + r26 → r27 grouped statistic over time. */
export function executeCompare(rows: TableRow[], spec: CompareSpec): CompareRow[] {
  const key = (r: TableRow) => (spec.groupBy === 'scenario' ? r.scenarioId : r.runId);
  const out: CompareRow[] = [];
  for (const [group, rs] of groupBy(rows, key)) {
    for (const [t, ts] of [...groupBy(rs, (r) => r.t)].sort((a, b) => a[0] - b[0])) {
      const v = ts.map((r) => r[spec.metric]).sort((a, b) => a - b);
      out.push({ group, t, value: statistic(v, spec.statistic) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- process 8

export interface ExceedSpec {
  metric: Metric;
  threshold: number;
}
export interface ExceedResult {
  probability: { scenarioId: string; t: number; p: number }[];
  peaks: { scenarioId: string; runId: string; member: number; peak: number }[];
}

/** tool_1 execute: r25 + r30 → r31 exceedance probability per scenario and step, plus run peaks. */
export function executeExceedance(rows: TableRow[], spec: ExceedSpec): ExceedResult {
  const probability: ExceedResult['probability'] = [];
  for (const [scenarioId, rs] of groupBy(rows, (r) => r.scenarioId))
    for (const [t, ts] of [...groupBy(rs, (r) => r.t)].sort((a, b) => a[0] - b[0]))
      probability.push({ scenarioId, t, p: ts.filter((r) => r[spec.metric] > spec.threshold).length / ts.length });
  const peaks: ExceedResult['peaks'] = [];
  for (const [runId, rs] of groupBy(rows, (r) => r.runId))
    peaks.push({ scenarioId: rs[0].scenarioId, runId, member: rs[0].member, peak: Math.max(...rs.map((r) => r[spec.metric])) });
  return { probability, peaks };
}

// ---------------------------------------------------------------- utilities

export function groupBy<T, K>(xs: T[], f: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of xs) {
    const k = f(x);
    const a = m.get(k);
    if (a) a.push(x);
    else m.set(k, [x]);
  }
  return m;
}
export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export const std = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2)));
};
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function statistic(sorted: number[], s: Statistic): number {
  switch (s) {
    case 'mean':
      return mean(sorted);
    case 'median':
      return quantile(sorted, 0.5);
    case 'min':
      return sorted[0];
    case 'max':
      return sorted[sorted.length - 1];
    case 'p90':
      return quantile(sorted, 0.9);
  }
}
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
