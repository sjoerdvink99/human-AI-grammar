import { describe, expect, it } from 'vitest';
import { simulate } from '../shared/simulate.ts';
import { generateTerrain } from '../shared/terrain.ts';
import { DEFAULT_PARAMS, type RunResult } from '../shared/types.ts';
import {
  composeComparisonSet, composeRunTree, composeScenarioSpec, executeCompare, executeEnsembleStats,
  executeExceedance, extractBranchSeries, extractComparisonTable, extractTable, modifyRunTreeAddBranch,
  translateBranchProfiles, translateSpecToWorkflow,
} from '../src/tools/tool1.ts';

const N = 16;
const heights = generateTerrain(N);
const params = { ...DEFAULT_PARAMS, steps: 30, members: 3, pacingMs: 0 };
const src = { id: 'a', kind: 'source' as const, x0: 0, y0: 6, x1: 3, y1: 9 };

function run(spec: ReturnType<typeof composeScenarioSpec>, member: number, f = 1): RunResult {
  const out = simulate({ N, heights, regions: spec.regions, params: { ...spec.params, inflowRate: spec.params.inflowRate * f, seed: member } })!;
  return { jobId: `${spec.id}-${member}`, scenarioId: spec.id, member, N, saveEvery: spec.params.saveEvery, ...out };
}

describe('tool_3 simulate', () => {
  it('conserves non-negative depth and floods from a source', () => {
    const out = simulate({ N, heights, regions: [src], params: { ...params, rainRate: 0, seed: 1 } })!;
    expect(out.area).toHaveLength(30);
    expect(out.frameCount).toBe(10);
    expect(out.volume[29]).toBeGreaterThan(0);
    expect(Math.min(...out.frames)).toBeGreaterThanOrEqual(0);
  });
  it('can be aborted from the step hook', () => {
    expect(simulate({ N, heights, regions: [src], params: { ...params, seed: 1 } }, (s) => s < 5)).toBeNull();
  });
});

describe('tool_1 process chain', () => {
  const spec = composeScenarioSpec(params, [src, { id: 'z', kind: 'barrier', x0: 5, y0: 5, x1: 5, y1: 9 }], heights, N, { name: 'S', parentId: null, version: 1 });
  it('compose drops empty regions; translate yields one member node per member', () => {
    expect(spec.regions).toHaveLength(1);
    const wf = translateSpecToWorkflow(spec);
    expect(wf.nodes.filter((n) => n.kind === 'member')).toHaveLength(3);
  });
  const jobs = [0, 1, 2].map((m) => ({ jobId: `${spec.id}-${m}`, scenarioId: spec.id, member: m, params: { ...spec.params, seed: m } }));
  let tree = composeRunTree({ version: 0, scenarios: {}, roots: [], children: {} }, spec, jobs);
  const branch = composeScenarioSpec({ ...params, inflowRate: 0.2 }, [src], heights, N, { name: 'B', parentId: spec.id, version: 2 });
  const bjobs = [0, 1, 2].map((m) => ({ jobId: `${branch.id}-${m}`, scenarioId: branch.id, member: m, params: { ...branch.params, seed: m } }));
  tree = modifyRunTreeAddBranch(tree, branch, bjobs);
  const results: Record<string, RunResult> = {};
  [0, 1, 2].forEach((m) => {
    results[`${spec.id}-${m}`] = run(spec, m, 1 + m * 0.2);
    results[`${branch.id}-${m}`] = run(branch, m, 1 + m * 0.2);
  });

  it('modify attaches the branch under its parent', () => {
    expect(tree.version).toBe(2);
    expect(tree.children[spec.id]).toEqual([branch.id]);
    expect(tree.roots).toEqual([spec.id]);
  });
  it('extract + execute ensemble statistics', () => {
    const rows = extractTable([0, 1, 2].map((m) => results[`${spec.id}-${m}`]));
    expect(rows).toHaveLength(90);
    const stats = executeEnsembleStats(rows, 'volume');
    expect(stats).toHaveLength(30);
    expect(stats[29].min).toBeLessThanOrEqual(stats[29].mean);
    expect(stats[29].mean).toBeLessThanOrEqual(stats[29].max);
  });
  it('world-lines profiles are normalized 0..1 and the stronger branch is higher', () => {
    const prof = translateBranchProfiles(extractBranchSeries(tree, results));
    expect(prof).toHaveLength(2);
    for (const p of prof) for (const v of p.norm.volume) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1);
    const b = prof.find((p) => p.scenarioId === branch.id)!;
    const s = prof.find((p) => p.scenarioId === spec.id)!;
    expect(b.raw.volume[29]).toBeGreaterThan(s.raw.volume[29]);
  });
  it('comparison set, compare and exceedance', () => {
    const cs = composeComparisonSet(tree, [spec.id, `${branch.id}-1`], 'x');
    expect(cs.scenarioIds.sort()).toEqual([spec.id, branch.id].sort());
    expect(cs.runIds).toHaveLength(4);
    const table = extractComparisonTable(cs, results);
    const cmp = executeCompare(table, { metric: 'area', statistic: 'max', groupBy: 'scenario' });
    expect(new Set(cmp.map((r) => r.group)).size).toBe(2);
    const ex = executeExceedance(table, { metric: 'volume', threshold: 0 });
    expect(ex.peaks).toHaveLength(4);
    expect(ex.probability.every((p) => p.p >= 0 && p.p <= 1)).toBe(true);
  });
});
