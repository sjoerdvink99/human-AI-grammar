import { describe, expect, it } from 'vitest';
import { assignClusters, composeJoint, cosine, extractKeywords, kmeans, layout, linkKeywords, promptPhrases } from '../server/analysis';
import { sanitizeSvg } from '../server/generate';
import { parseJsonReply } from '../server/model';
import { composeEvaluationTexts } from '../server/evaluate';
import * as client from '../web/src/lib/details';
import type { ImageItem } from '../shared/types';

const item = (id: string, prompt: string, similarity = 0.5, cfg = 7): ImageItem => ({
  id, prompt, similarity, cfg, source: 'retrieved', svg: '<svg/>', steps: 50, sampler: 'ddim', seed: 1,
});

describe('keyword extraction and matching', () => {
  it('splits prompts into comma phrases, dropping long subject phrases', () => {
    expect(promptPhrases('a red fox sitting quietly in a snowy forest, Highly Detailed, 4k, digital art'))
      .toEqual(['highly detailed', '4k', 'digital art']);
  });
  it('client and server phrase splitters agree', () => {
    const p = 'castle, trending on artstation; matte painting (by nobody), 8k.';
    expect(client.promptPhrases(p)).toEqual(promptPhrases(p));
  });
  it('excludes phrases already in the prompt and needs count >= 2', () => {
    const r = [item('a', 'x, digital art, 4k'), item('b', 'y, digital art, octane render'), item('c', 'z, 4k')];
    const k = extractKeywords('a cat, 4k', r);
    expect(k.map((x) => x.text)).toEqual(['digital art']);
  });
  it('links keywords to clusters', () => {
    const r = [item('a', 's, neon'), item('b', 's, neon'), item('c', 's, watercolor'), item('d', 's, watercolor')];
    const cands = extractKeywords('cat', r);
    const clusters = [
      { id: 0, imageIds: ['a', 'b'], centroid: { x: 0, y: 0 }, keywords: [] },
      { id: 1, imageIds: ['c', 'd'], centroid: { x: 1, y: 1 }, keywords: [] },
    ];
    const { recommended } = linkKeywords(cands, clusters, r);
    expect(recommended.find((k) => k.text === 'neon')!.clusterIds).toEqual([0]);
    expect(clusters[1].keywords).toEqual(['watercolor']);
  });
  it('matches prompt spans for context keywords', () => {
    expect(client.matchSpans('Cat, Digital Art, 4k', ['digital art'])).toEqual([[5, 16]]);
  });
});

describe('embedding tools', () => {
  it('joint embeddings are unit-norm concatenations', () => {
    const j = composeJoint([1, 0, 0], [0, 1, 0], []);
    expect(j.length).toBe(6);
    expect(Math.hypot(...j)).toBeCloseTo(1);
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1);
  });
  it('k-means separates two obvious groups', () => {
    const v = [[0, 0], [0.1, 0], [10, 10], [10, 10.1]];
    const l = kmeans(v, 2);
    expect(l[0]).toBe(l[1]);
    expect(l[2]).toBe(l[3]);
    expect(l[0]).not.toBe(l[2]);
  });
  it('layout normalizes to [0,1] and clusters cover all ids', () => {
    const ids = Array.from({ length: 20 }, (_, i) => 'i' + i);
    const vs = ids.map((_, i) => [i % 2 ? 5 : 0, (i * 37) % 7, 1]);
    const pts = layout(ids, vs);
    pts.forEach((p) => { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1); });
    const cl = assignClusters(ids, vs, pts, 3);
    expect(cl.flatMap((c) => c.imageIds).sort()).toEqual([...ids].sort());
  });
});

describe('generative output validation', () => {
  it('sanitizes SVG', () => {
    const s = sanitizeSvg('Here:\n```<svg width="1"><script>alert(1)</script><rect onclick="x()" href="http://e.com"/></svg>```');
    expect(s).not.toMatch(/script|onclick|e\.com/);
    expect(s).toMatch(/viewBox/);
    expect(() => sanitizeSvg('no image')).toThrow();
  });
  it('parses JSON from fenced replies', () => {
    expect(parseJsonReply<{ a: number }>('sure ```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('composes evaluation texts', () => {
    expect(composeEvaluationTexts(['beautiful', ' '])).toEqual(['an image that is beautiful']);
  });
});

import { validate, DIM } from '../server/embed';
describe('encoder output validation', () => {
  it('accepts sparse maps and exact arrays, rejects others', () => {
    const v = validate({ '0': 8, '11': 12, '99': 3 })!;
    expect(v.length).toBe(DIM);
    expect(v[0]).toBe(8);
    expect(v[11]).toBe(10);
    expect(validate([1, 2, 3])).toBeNull();
    expect(validate({})).toBeNull();
  });
});
