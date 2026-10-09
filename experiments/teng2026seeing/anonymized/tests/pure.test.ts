import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { selectReferent, clampBox } from '../shared/geometry.ts';
import { buildVocabulary, matchKnowledge } from '../shared/retrieval.ts';
import { extractJson } from '../server/provider.ts';
import { normalisePlan } from '../server/steps.ts';
import type { DetectedObject, KnowledgeRecord } from '../shared/types.ts';

const objects: DetectedObject[] = [
  { id: 'obj1', label: 'machine', description: '', box: { x: 0, y: 0, w: 1, h: 1 } },
  { id: 'obj2', label: 'button', description: '', box: { x: 0.4, y: 0.4, w: 0.1, h: 0.1 } },
  { id: 'obj3', label: 'cup', description: '', box: { x: 0.8, y: 0.8, w: 0.1, h: 0.1 } },
];

describe('tool_2 select (selectReferent)', () => {
  it('picks the smallest enclosing box under the latest point', () => {
    const r = selectReferent([{ x: 0.9, y: 0.1, t: 1 }, { x: 0.45, y: 0.45, t: 2 }], objects);
    expect(r).toMatchObject({ objectId: 'obj2', method: 'inside-box', pointIndex: 1 });
  });
  it('falls back to nearest centre', () => {
    const r = selectReferent([{ x: 0.75, y: 0.75, t: 1 }], objects.slice(1));
    expect(r.objectId).toBe('obj3');
    expect(r.method).toBe('nearest-centre');
  });
  it('returns none without points', () => {
    expect(selectReferent([], objects).method).toBe('none');
  });
  it('clamps boxes into the frame', () => {
    expect(clampBox({ x: -0.1, y: 0.9, w: 0.5, h: 0.5 })).toEqual({ x: 0, y: 0.9, w: 0.5, h: 0.09999999999999998 });
  });
});

describe('tool_3 match (matchKnowledge)', () => {
  const kb: KnowledgeRecord[] = JSON.parse(readFileSync('data/knowledge.json', 'utf8'));
  const vocab = buildVocabulary(kb);
  it('builds a fixed vocabulary', () => {
    expect(vocab.length).toBeGreaterThan(20);
    expect(vocab).toContain('tyre');
  });
  it('ranks the bike record first for a tyre query', () => {
    const values = vocab.map((t) => (['tyre', 'tube', 'puncture'].includes(t) ? 1 : 0));
    const r = matchKnowledge({ vocabulary: vocab, values }, kb);
    expect(r.matches[0].id).toBe('kb-bike-flat');
    expect(r.records[0].id).toBe('kb-bike-flat');
  });
  it('returns nothing for an empty query', () => {
    expect(matchKnowledge({ vocabulary: vocab, values: vocab.map(() => 0) }, kb).matches).toEqual([]);
  });
});

describe('model output handling', () => {
  it('extracts JSON from fenced replies', () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('dedupes step ids and drops unknown sources', () => {
    const p = normalisePlan(
      {
        goal: 'g',
        sources: ['kb-x', 'kb-real'],
        steps: [
          { id: 's1', instruction: 'a', targetLabel: null, expectedOutcome: '', status: 'todo' },
          { id: 's1', instruction: 'b', targetLabel: null, expectedOutcome: '', status: 'todo' },
        ],
      },
      [{ id: 'kb-real', title: 't', kind: 'fact', text: '', steps: [] }],
    );
    expect(p.steps.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(p.sources).toEqual(['kb-real']);
  });
});
