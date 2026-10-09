import { describe, it, expect } from 'vitest';
import { pca2d, normalizeLayout, spreadLayout } from '../web/tools/layout';
import { assignClusters } from '../web/tools/kmeans';
import { composeRecords, extractClusterTerms, composeSuggestions } from '../web/tools/clusters';
import { topK, restrictToVocabulary, sanitizeSvg, composePromptRequests } from '../server/tools';
import { extractJson } from '../server/model';
import { parseCsv, loadTable, selectPromptColumn } from '../server/dataset';

describe('layout tools', () => {
  it('projects and normalizes into the unit square', () => {
    const vecs = [[0, 0, 1], [1, 0, 0], [0, 1, 0], [1, 1, 1]];
    const pts = pca2d(vecs);
    expect(pts).toHaveLength(4);
    const layout = normalizeLayout(['a', 'b', 'c', 'd'], pts);
    for (const p of Object.values(layout)) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1); }
  });
  it('spreads overlapping points apart', () => {
    const l = spreadLayout({ a: { x: 0.5, y: 0.5 }, b: { x: 0.5, y: 0.5 } }, 1);
    expect(Math.hypot(l.a.x - l.b.x, l.a.y - l.b.y)).toBeGreaterThan(0.09);
  });
});

describe('clustering', () => {
  it('separates two obvious groups', () => {
    const v = [[0, 0], [0.05, 0], [0, 0.05], [1, 1], [0.95, 1], [1, 0.95]];
    const l = assignClusters(v);
    expect(l[0]).toBe(l[1]); expect(l[0]).toBe(l[2]); expect(l[3]).toBe(l[4]); expect(l[0]).not.toBe(l[3]);
  });
  it('extracts per-cluster terms', () => {
    const recs = composeRecords(['a', 'b'], { a: 0, b: 1 }, { a: 'a red fox', b: 'blue whale' }, { a: ['animal'], b: ['sea'] });
    const { keywordTerms, captionTerms } = extractClusterTerms(recs);
    expect(keywordTerms[0].terms[0].term).toBe('animal');
    expect(captionTerms[1].terms.map((t) => t.term)).toContain('whale');
  });
  it('suggests only terms missing from the prompt', () => {
    expect(composeSuggestions('a red fox', ['animal', 'red'], 'a fox in snow')).toEqual(['animal', 'snow']);
  });
});

describe('server tools', () => {
  it('ranks by cosine', () => {
    const r = topK([1, 0], [{ text: 'x', vec: [0, 1] }, { text: 'y', vec: [1, 0.1] }], 1);
    expect(r[0].text).toBe('y');
  });
  it('enforces the vocabulary', () => {
    expect(restrictToVocabulary(['Night', 'banana', 'sea', 'sea'], ['night', 'sea'])).toEqual(['night', 'sea']);
  });
  it('sanitizes svg', () => {
    const s = sanitizeSvg('<svg onload="x()"><script>alert(1)</script><image href="http://e/x.png"/></svg>');
    expect(s).not.toMatch(/script|onload|http/);
    expect(s).toMatch(/viewBox/);
    expect(() => sanitizeSvg('nope')).toThrow();
  });
  it('composes one request per reference', () => {
    expect(composePromptRequests('fox', 'cozy', ['a', 'b'])).toHaveLength(2);
  });
  it('extracts json from fenced output', () => {
    expect(extractJson('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('sure {"a":[1]} ok')).toEqual({ a: [1] });
  });
  it('reads the dataset', () => {
    expect(parseCsv('id,prompt\n1,"a, b"\n')[0].prompt).toBe('a, b');
    expect(selectPromptColumn(loadTable()).length).toBe(60);
  });
});
