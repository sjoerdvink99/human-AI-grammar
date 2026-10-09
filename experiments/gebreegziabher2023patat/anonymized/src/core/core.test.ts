import { describe, expect, it } from 'vitest';
import { applyLF, LFSyntaxError, parseLF, relabelLF } from './lf';
import { generateFromSpan } from './generate';
import { runPipeline } from './pipeline';
import { aggregateVotes, kmeans, rankRows, remapLabels, remapLFs } from './tools';
import { coveredRows, lfVotes, matchSpans } from './match';
import type { Row, Schema } from './types';

const rows: Row[] = [
  'I was charged twice, please refund my card',
  'Refund request: double charge on invoice',
  'My package never arrived, where is my order?',
  'Tracking says delivered but no package',
  'The app crashes when I log in',
  'App crashes on startup after the update',
  'Another refund needed for the wrong charge',
  'Package lost in transit again',
].map((text, i) => ({ id: `r${i}`, text, extra: {} }));
const schema: Schema = { name: 't', description: '', textColumn: 'text', labels: ['billing', 'shipping', 'tech'] };

describe('LF DSL', () => {
  it('parses and applies', () => {
    expect(parseLF('when word("refund") and not contains("thanks") -> billing').label).toBe('billing');
    expect(applyLF('when word("refund") -> billing', 'Refund please')?.spans).toEqual([[0, 6]]);
    expect(applyLF('when word("fun") -> x', 'refund')).toBeNull();
    expect(applyLF('when regex("crash(es)?") or word("bug") -> tech', 'it crashes')?.label).toBe('tech');
  });
  it('reports syntax errors', () => {
    expect(() => parseLF('word("x") -> a')).toThrow(LFSyntaxError);
    expect(() => parseLF('when word(x) -> a')).toThrow(LFSyntaxError);
    expect(() => parseLF('when word("x") ->')).toThrow(LFSyntaxError);
  });
  it('relabels', () => {
    expect(relabelLF('when word("a") -> b', 'my label')).toBe('when word("a") -> "my label"');
  });
});

describe('process 2 pipeline', () => {
  it('learns LFs from labels and predicts unlabeled rows', () => {
    const human = [
      { rowId: 'r0', label: 'billing' }, { rowId: 'r1', label: 'billing' },
      { rowId: 'r2', label: 'shipping' }, { rowId: 'r3', label: 'shipping' },
      { rowId: 'r4', label: 'tech' }, { rowId: 'r5', label: 'tech' },
    ];
    const res = runPipeline(rows, schema, human, []);
    expect(res.selected.some((l) => l.code.includes('package'))).toBe(true);
    const p6 = res.predictions.find((p) => p.rowId === 'r6')!;
    const p7 = res.predictions.find((p) => p.rowId === 'r7')!;
    expect(p6.label).toBe('billing');
    expect(p7.label).toBe('shipping');
    expect(res.evidence.some((s) => s.rowId === 'r7' && s.text.toLowerCase() === 'package')).toBe(true);
  });
});

describe('other tools', () => {
  it('span LFs, matches, votes, ranking, clustering, schema remap', () => {
    const lfs = generateFromSpan('crashes', rows, [{ rowId: 'r4', label: 'tech' }], [], schema.labels);
    expect(lfs).toHaveLength(1);
    expect(coveredRows(rows, lfs[0])).toEqual(['r4', 'r5']);
    expect(matchSpans(rows, lfs[0])[0]).toMatchObject({ rowId: 'r4', text: 'crashes' });
    const votes = lfVotes(rows, lfs);
    expect(aggregateVotes(votes, 'majority', lfs.map((l) => l.id))).toHaveLength(2);
    const ranked = rankRows(rows, [{ rowId: 'r3', label: 'x', confidence: 0.9, probs: [0.9, 0.1], abstain: false }], 'confident-first');
    expect(ranked[0].id).toBe('r3');
    const km = kmeans([{ rowId: 'a', vector: [0, 0] }, { rowId: 'b', vector: [0, 0.1] }, { rowId: 'c', vector: [5, 5] }], 2);
    expect(km.tags[0].label).toBe(km.tags[1].label);
    expect(km.tags[2].label).not.toBe(km.tags[0].label);
    const ns: Schema = { ...schema, labels: ['money', 'shipping'] };
    const map = { billing: 'money', tech: null };
    expect(remapLabels([{ rowId: 'r0', label: 'billing' }, { rowId: 'r4', label: 'tech' }], map, ns)).toEqual([{ rowId: 'r0', label: 'money' }]);
    expect(remapLFs([{ id: 'x', code: 'when word("refund") -> billing', source: 'user' }], map, ns)[0].code).toBe('when word("refund") -> money');
  });
});

describe('quoting', () => {
  it('round-trips generated regex LFs', () => {
    expect(applyLF('when regex("\\\\bcharg\\\\w*") -> billing', 'I was charged')?.spans).toEqual([[6, 13]]);
    expect(applyLF('when regex("\\bcharg\\w*") -> billing', 'I was charged')?.spans).toEqual([[6, 13]]);
  });
});

describe('generated LF display', () => {
  it('uses single backslashes', () => {
    const res = runPipeline(rows, schema, [{ rowId: 'r2', label: 'shipping' }, { rowId: 'r3', label: 'shipping' }], []);
    const lf = res.candidates.find((l) => l.code.includes('packag'))!;
    expect(lf.code).toBe('when regex("\\bpackage\\w*") -> shipping');
    expect(applyLF(lf.code, 'Packages lost')).not.toBeNull();
  });
});
