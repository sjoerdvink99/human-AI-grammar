import { describe, expect, it } from 'vitest';
import { sampleSeeds, splitAccepted, formatRecords, expandPoolWithHard, applyConfigEdit, parseTaskLines } from '../src/tools/data';
import { embedTexts } from '../src/tools/embed';
import { pca2d } from '../src/tools/project';
import { exportCheckpoint, retrieveDemos, trainAdapter } from '../src/tools/train';
import { errorAnalysis, evaluateRound } from '../src/tools/evaluate';
import { defaultConfig, seedPool } from '../src/seed';
import type { JudgeRow } from '../src/types';

const judged: JudgeRow[] = Array.from({ length: 20 }, (_, i) => ({
  taskId: `t${i}`,
  instruction: i % 2 ? `Write a short poem about topic ${i}` : `Compute ${i} plus ${i * 2} and explain`,
  category: i % 2 ? 'writing' : 'reasoning',
  response: i % 2 ? `A poem about topic ${i}, with rhyme` : `${i} plus ${i * 2} equals ${i * 3}`,
  score: i % 5 === 0 ? 2 : 5,
  pass: i % 5 !== 0,
  reason: '',
}));

describe('tool_1', () => {
  it('samples seeds deterministically and respects zero weights', () => {
    const cfg = { ...defaultConfig(), categories: [{ name: 'coding', weight: 0 }, { name: 'writing', weight: 1 }, { name: 'reasoning', weight: 1 }, { name: 'extraction', weight: 1 }] };
    const a = sampleSeeds(seedPool(), cfg, 1);
    expect(a).toEqual(sampleSeeds(seedPool(), cfg, 1));
    expect(a).toHaveLength(8);
    expect(a.some((t) => t.category === 'coding')).toBe(false);
  });
  it('splits only accepted pairs', () => {
    const s = splitAccepted(judged, defaultConfig(), 1);
    expect(s.train.length + s.val.length + s.test.length).toBe(16);
    expect(s.val.length).toBeGreaterThan(0);
    expect(s.test.length).toBeGreaterThan(0);
  });
  it('expands pool with C/D results only and applies config edits', () => {
    const pool = seedPool();
    const out = expandPoolWithHard(pool, [
      { taskId: 'x', category: 'c', instruction: 'i', reference: '', output: '', grade: 'D', points: 0, rationale: '' },
      { taskId: 'y', category: 'c', instruction: 'j', reference: '', output: '', grade: 'A', points: 3, rationale: '' },
    ], 1);
    expect(out.length).toBe(pool.length + 1);
    expect(applyConfigEdit(defaultConfig(), { categories: [{ name: ' a ', weight: -1 }], numGenerate: 3.4 })).toMatchObject({ numGenerate: 3, categories: [{ name: 'a', weight: 0 }] });
    expect(parseTaskLines('[x] hello\nplain')[0]).toMatchObject({ category: 'x', instruction: 'hello' });
  });
});

describe('tool_2 train', () => {
  it('reduces training loss and keeps checkpoints', () => {
    const s = splitAccepted(judged, defaultConfig(), 1);
    const recs = formatRecords(s.train, judged);
    const val = s.val.map((v) => judged.find((j) => j.taskId === v.taskId)!).map((j) => ({ prompt: j.instruction, completion: j.response }));
    const { lossCurve, adapter } = trainAdapter(recs, val, { epochs: 15, learningRate: 2 });
    expect(lossCurve.at(-1)!).toBeLessThan(lossCurve[0]);
    expect(adapter.checkpoints).toHaveLength(16);
    expect(exportCheckpoint(adapter, 5)).toHaveLength(recs.length);
    expect(retrieveDemos(adapter, 'Write a short poem about cats', 2)[0].instruction).toMatch(/poem/);
    const cont = trainAdapter([...recs, { id: 'fix', prompt: 'p', completion: 'c', category: 'writing' }], [], { epochs: 3, learningRate: 2 }, adapter);
    expect(cont.adapter.version).toBe(2);
    expect(cont.adapter.checkpoints.at(-1)!.epoch).toBe(18);
  });
});

describe('tool_3 / tool_4 / tool_5', () => {
  it('evaluates and projects', () => {
    const s = splitAccepted(judged, defaultConfig(), 1);
    const recs = formatRecords(s.train, judged);
    const { lossCurve, adapter } = trainAdapter(recs, [], { epochs: 2, learningRate: 1 });
    const testOutputs = s.test.map((t) => ({ taskId: t.taskId, response: 'x' }));
    const grades = s.test.map((t, i) => ({ taskId: t.taskId, grade: (i % 2 ? 'A' : 'D') as 'A' | 'D', rationale: '' }));
    const ev = evaluateRound({ testOutputs, grades, test: s.test, judged, lossCurve, adapter });
    expect(ev.results).toHaveLength(s.test.length);
    expect(ev.checkpoints).toHaveLength(3);
    expect(errorAnalysis(ev.results, adapter).reduce((a, r) => a + r.n, 0)).toBe(s.test.length);
    const pts = pca2d(embedTexts(judged.map((j) => j.instruction)));
    expect(pts).toHaveLength(20);
    expect(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});
