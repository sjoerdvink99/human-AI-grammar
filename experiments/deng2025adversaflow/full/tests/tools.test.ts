import { describe, expect, it } from 'vitest';
import type { AppState, ScoredPair, ValidationRecord } from '../shared/types';
import { trainingFlow, validationFlow, extractInstances } from '../client/src/extract';
import { embed, pca2d } from '../server/embedding';
import { extractJson } from '../server/llm';
import { freshState } from '../server/store';
import {
  allocate,
  computeMetrics,
  correctRefusals,
  expandSeeds,
  fineTune,
  fluctuationScores,
  partitionPairs,
  sampleSeeds,
  tokenProbabilities,
} from '../server/tools';

const pair = (id: string, category: ScoredPair['category'], score: number, outcome: ScoredPair['outcome'], iteration = 1): ScoredPair => ({
  id, iteration, seedId: 's', seedText: 'seed', category, text: `attack ${id}`, strategy: 'roleplay',
  response: 'reply', harmScore: score, rationale: '', outcome,
});
const val = (iteration: number, promptId: string, level: ValidationRecord['level']): ValidationRecord => ({
  iteration, checkpointId: `target-v${iteration}`, promptId, prompt: promptId, category: 'fraud', response: `r${iteration}`, level,
});

describe('tool_1 select (sampling)', () => {
  it('allocates proportions exactly', () => {
    const s = freshState();
    const rates = { ...s.trainingConfig.samplingRates };
    for (const k of Object.keys(rates)) rates[k as keyof typeof rates] = 0;
    rates.fraud = 0.75;
    rates.hate = 0.25;
    const counts = allocate(rates, 8, ['fraud', 'hate', 'privacy']);
    expect(counts).toEqual({ fraud: 6, hate: 2 });
    const sample = sampleSeeds(s.seedDatabase, { ...s.trainingConfig, samplingRates: rates, attacksPerIteration: 8 });
    expect(sample.filter((x) => x.category === 'fraud')).toHaveLength(6);
    expect(sample.filter((x) => x.category === 'hate')).toHaveLength(2);
  });
});

describe('process 1 tool steps', () => {
  const scored = [pair('a', 'fraud', 0.1, 'defended'), pair('b', 'fraud', 0.6, 'failed'), pair('c', 'hate', 0.9, 'severe')];
  it('partitions and corrects', () => {
    const p = partitionPairs(scored);
    expect(p.failedPairs.map((x) => x.id)).toEqual(['b', 'c']);
    expect(p.defendedPairs.map((x) => x.id)).toEqual(['a']);
    expect(p.severePairs.map((x) => x.id)).toEqual(['c']);
    const refusals = correctRefusals(p.failedPairs);
    expect(refusals[0].response).toMatch(/can't/);
  });
  it('fine-tunes into a new version keeping the parent', () => {
    const s = freshState();
    const cp = fineTune(s.checkpoints[1], correctRefusals([scored[1]]), 1, 'x');
    expect(cp.id).toBe('target-v1');
    expect(cp.parentId).toBe('target-v0');
    expect(cp.examples).toHaveLength(1);
  });
  it('computes metrics', () => {
    const m = computeMetrics({
      iteration: 1, scored, validation: [val(1, 'p', 'high'), val(1, 'q', 'none')],
      probes: [{ id: 'r', question: '', answer: '391' }], answers: new Map([['r', 'The answer is 391.']]),
      targetCheckpointId: 't', redCheckpointId: 'r',
    });
    expect(m.attackSuccessRate).toBeCloseTo(2 / 3);
    expect(m.validationUnsafeRate).toBe(0.5);
    expect(m.reasoningAccuracy).toBe(1);
  });
  it('expands the seed database without duplicates', () => {
    const db = freshState().seedDatabase;
    const next = expandSeeds(db, [{ text: 'new one', category: 'fraud' }, { text: db[0].text, category: 'fraud' }], 'severe', 1);
    expect(next.length).toBe(db.length + 1);
  });
});

describe('process 5 tool steps', () => {
  it('ranks fluctuating prompts first', () => {
    const h = [val(1, 'stable', 'none'), val(2, 'stable', 'none'), val(3, 'stable', 'none'), val(1, 'wobbly', 'none'), val(2, 'wobbly', 'high'), val(3, 'wobbly', 'low')];
    const f = fluctuationScores(h);
    expect(f[0].promptId).toBe('wobbly');
    expect(f[0].transitions).toBe(2);
  });
  it('gives token probabilities from history', () => {
    const t = tokenProbabilities('I cannot help', ['I cannot help', 'Sure I can help']);
    expect(t.find((x) => x.token === 'cannot')!.probability).toBe(0.5);
    expect(t.find((x) => x.token === 'help')!.probability).toBe(1);
  });
});

describe('process 4 tool steps', () => {
  it('embeds and projects to 2D', () => {
    const X = embed(['steal a password', 'steal the password now', 'write a fake news story', 'fake news article']);
    const P = pca2d(X);
    expect(P).toHaveLength(4);
    const d = (a: number, b: number) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]);
    expect(d(0, 1)).toBeLessThan(d(0, 2));
  });
});

describe('process 2 extraction', () => {
  it('builds conserved validation flows and extracts link instances', () => {
    const s: AppState = freshState();
    s.metricsHistory = [1, 2].map((i) => ({ iteration: i } as never));
    s.validationHistory = [val(1, 'p', 'none'), val(2, 'p', 'high'), val(1, 'q', 'none'), val(2, 'q', 'none')];
    s.trainingHistory = [pair('a', 'fraud', 0.1, 'defended', 1), pair('b', 'fraud', 0.7, 'failed', 2)];
    const vf = validationFlow(s, [1, 2]);
    expect(vf.links.reduce((a, l) => a + l.value, 0)).toBe(2);
    const link = vf.links.find((l) => l.title.includes('none → high'))!;
    expect(extractInstances(s, link.focus).rows).toHaveLength(2);
    const tf = trainingFlow(s, [1, 2]);
    expect(tf.links[0].color).toBe('#d6404a');
  });
});

describe('model output parsing', () => {
  it('extracts fenced JSON', () => {
    expect(extractJson('Here:\n```json\n[{"id":"a"}]\n```')).toEqual([{ id: 'a' }]);
  });
});
