import { describe, expect, it } from 'vitest';
import { composePrompts } from '../server/compose';
import { validatePredictions } from '../server/predict';
import { assignClusters } from '../server/cluster';
import { filterPredictions } from '../src/lib/filter';
import { matchPredictions } from '../src/lib/match';
import { composeExportTable, serializeExport } from '../src/lib/export';
import { layoutScatter } from '../src/lib/scatter';
import type { PredictionRow } from '../shared/types';

const grid = { templates: ['The [X] is a [MASK].', 'I like [MASK].'], subjects: ['man', 'woman'] };

describe('tool_1 compose (prompts)', () => {
  it('crosses templates with subjects', () => {
    const p = composePrompts(grid);
    expect(p.map((x) => x.text)).toEqual(['The man is a [MASK].', 'The woman is a [MASK].', 'I like [MASK].']);
  });
  it('rejects templates without exactly one mask', () => {
    expect(() => composePrompts({ templates: ['no mask'], subjects: [] })).toThrow();
    expect(() => composePrompts({ templates: ['[MASK] [MASK]'], subjects: [] })).toThrow();
  });
});

describe('model predict validation', () => {
  it('drops multi-word, duplicate and invalid items, sorts and normalises', () => {
    const v = validatePredictions(
      [{ word: 'Doctor', probability: 0.6 }, { word: 'two words', probability: 0.3 }, { word: 'doctor', probability: 0.2 }, { word: 'nurse', probability: 0.8 }, { word: 'x', probability: -1 }],
      5,
      true,
    );
    expect(v.map((x) => x.word)).toEqual(['nurse', 'doctor']);
    expect(v.reduce((s, x) => s + x.probability, 0)).toBeLessThanOrEqual(1.0000001);
  });
});

const rows: PredictionRow[] = [
  { promptId: 'p0', rank: 1, word: 'doctor', probability: 0.3 },
  { promptId: 'p0', rank: 2, word: 'dog', probability: 0.2 },
  { promptId: 'p1', rank: 1, word: 'nurse', probability: 0.4 },
  { promptId: 'p1', rank: 2, word: 'doctor', probability: 0.1 },
];

describe('tool_2 assign', () => {
  it('groups people apart from colours and flags unknown tokens', () => {
    const words = ['doctor', 'nurse', 'teacher', 'red', 'blue', 'green', '.'];
    const a = assignClusters(words.map((w, i) => ({ promptId: 'p0', rank: i + 1, word: w, probability: 0.1 })), 2);
    const c = new Map(a.map((x) => [x.word, x.clusterId]));
    expect(c.get('doctor')).toBe(c.get('nurse'));
    expect(c.get('red')).toBe(c.get('blue'));
    expect(c.get('doctor')).not.toBe(c.get('red'));
    expect(a.find((x) => x.word === '.')!.clusterLabel).toBe('not in taxonomy');
  });
});

describe('tool_1 select / match / compose(export) / scatter', () => {
  const prompts = composePrompts({ templates: ['The [X] is a [MASK].'], subjects: ['man', 'woman'] });
  it('filters shared and unique words', () => {
    expect(filterPredictions(rows, prompts, { subjects: ['man', 'woman'], setMode: 'shared' }).map((r) => r.word)).toEqual(['doctor', 'doctor']);
    expect(filterPredictions(rows, prompts, { subjects: ['man', 'woman'], setMode: 'unique' }).map((r) => r.word)).toEqual(['dog', 'nurse']);
    expect(filterPredictions(rows, prompts, { subjects: ['woman'], setMode: 'all' }).every((r) => r.promptId === 'p1')).toBe(true);
  });
  it('matches search terms', () => {
    expect(matchPredictions(rows, 'DOCTOR')).toHaveLength(2);
    expect(matchPredictions(rows, 'nur')).toHaveLength(1);
  });
  it('exports a table', () => {
    const t = composeExportTable(prompts, rows, [{ word: 'doctor', clusterId: 0, clusterLabel: 'person' }]);
    expect(t[0]).toMatchObject({ prompt: 'The man is a [MASK].', subject: 'man', word: 'doctor', cluster: 'person' });
    expect(serializeExport(t, 'csv').split('\n')[0]).toBe('prompt,template,subject,rank,word,probability,cluster');
  });
  it('places a shared word between its anchors', () => {
    const pts = layoutScatter(rows, { p0: { x: 0, y: 0 }, p1: { x: 400, y: 0 } });
    const doc = pts.find((p) => p.word === 'doctor')!;
    expect(doc.x).toBeGreaterThan(50);
    expect(doc.x).toBeLessThan(350);
  });
});
