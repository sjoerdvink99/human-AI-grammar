import { describe, expect, it } from 'vitest';
import {
  buildStyleRequests,
  buildVariationRequests,
  composeStampPrompt,
  composeStrokePrompts,
  computeTagWeights,
  mapFidelity,
  mapVariation,
  samplePath,
  sampleCount,
} from '../src/pipeline.ts';
import { extractProvenance } from '../src/provenance.ts';
import { extractSvg } from '../server/svg.ts';
import type { CanvasItem, TagItem } from '../src/types.ts';

const tag = (id: string, text: string, x: number, y: number): TagItem => ({ id, kind: 'tag', text, x: x - 50, y: y - 15, w: 100, h: 30, createdAt: 0 });

describe('semantic path tool steps', () => {
  const path = Array.from({ length: 101 }, (_, i) => ({ x: i * 8, y: 0 }));
  it('samples evenly with first and last point', () => {
    const s = samplePath(path, 5);
    expect(s).toHaveLength(5);
    expect(s[0].x).toBeCloseTo(0);
    expect(s[4].x).toBeCloseTo(800);
    expect(s[2].x).toBeCloseTo(400);
    expect(sampleCount(path)).toBe(5);
  });
  it('weights nearby tags by distance and blends them', () => {
    const tags = [tag('a', 'cat', 0, 0), tag('b', 'dog', 800, 0)];
    const w = computeTagWeights(samplePath(path, 5), tags, [{ id: 'g', text: 'sketch' }]);
    expect(w[0].find((t) => t.text === 'cat')!.weight).toBeCloseTo(1);
    expect(w[0].find((t) => t.text === 'dog')).toBeUndefined();
    expect(w[0][0]).toMatchObject({ text: 'sketch', global: true, weight: 1 });
    const prompts = composeStrokePrompts(w);
    expect(prompts[0]).toBe('sketch, (cat:1.00)');
    expect(prompts[4]).toBe('sketch, (dog:1.00)');
  });
  it('splits evenly between equidistant tags', () => {
    const tags = [tag('a', 'cat', -100, 0), tag('b', 'dog', 100, 0)];
    const { weights } = composeStampPrompt({ x: 0, y: 0 }, tags, []);
    expect(weights.map((w) => w.weight)).toEqual([0.5, 0.5]);
  });
});

describe('distance mappings', () => {
  it('variation: near → lineart strong guidance, far → no control loose guidance', () => {
    expect(mapVariation(0).control.type).toBe('lineart');
    expect(mapVariation(0.5).control.type).toBe('scribble');
    expect(mapVariation(1)).toMatchObject({ control: { type: 'none', weight: 0 }, guidanceScale: 3 });
    const reqs = buildVariationRequests({ png: 'data:image/png;base64,x' }, { x: 0, y: 0, w: 100, h: 100 }, [
      { x: 50, y: 50 },
      { x: 1000, y: 50 },
    ]);
    expect(reqs[0].guidanceScale!).toBeGreaterThan(reqs[1].guidanceScale!);
  });
  it('style: fidelity decreases with distance', () => {
    expect([0, 0.5, 0.9].map(mapFidelity)).toEqual(['high', 'medium', 'low']);
    const r = buildStyleRequests({ png: 'ref' }, { x: 0, y: 0, w: 10, h: 10 }, [{ x: 5, y: 5 }], [null]);
    expect(r[0]).toMatchObject({ fidelity: 'high', styleImage: 'ref', sourceImage: 'ref' });
  });
});

describe('provenance', () => {
  it('walks ancestors and tags', () => {
    const items: CanvasItem[] = [
      tag('t', 'cat', 0, 0),
      { id: 's', kind: 'stroke', x: 0, y: 0, w: 10, h: 10, points: [], color: '#000', width: 2, createdAt: 0 },
      { id: 'a', kind: 'image', x: 0, y: 0, w: 10, h: 10, src: '', status: 'ready', createdAt: 0, provenance: { op: 'select-generate', sources: [{ itemId: 's', relation: 'source' }], tags: [] } },
      { id: 'b', kind: 'image', x: 0, y: 0, w: 10, h: 10, src: '', status: 'ready', createdAt: 0, provenance: { op: 'transform', sources: [{ itemId: 'a', relation: 'source' }], tags: [{ text: 'cat', weight: 1, global: false, tagId: 't' }, { text: 'sketch', weight: 1, global: true }] } },
    ];
    const g = extractProvenance('b', items);
    expect(g.nodes.map((n) => n.itemId).sort()).toEqual(['a', 'b', 's', 't']);
    expect(g.links).toHaveLength(3);
    expect(g.looseTags).toEqual([{ text: 'sketch', weight: 1, global: true, to: 'b' }]);
  });
});

describe('svg validation', () => {
  it('extracts and sanitizes', () => {
    const out = extractSvg('Here:\n```svg\n<svg width="100" onload="x()"><script>bad()</script><path d="M0 0"/><circle r="3"/><image href="http://x/y.png"/></svg>\n```');
    expect(out).not.toMatch(/script|onload|http:\/\/x/);
    expect(out).toMatch(/viewBox="0 0 512 512"/);
  });
  it('rejects non-svg', () => {
    expect(() => extractSvg('sorry')).toThrow();
  });
});
