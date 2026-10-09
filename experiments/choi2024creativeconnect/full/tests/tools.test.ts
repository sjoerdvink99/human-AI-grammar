import { describe, it, expect } from 'vitest';
import { tool2Extract, tool3Expand, tool3Select, iou } from '../server/tools.ts';
import { balanceTags, cleanKeywords, sanitizeSvg } from '../server/validate.ts';
import { reducer, initialState, keywordItems } from '../client/src/state.ts';

const arrangement = {
  referenceId: 'r',
  aspect: 1,
  boxes: [
    { x: 0.1, y: 0.1, w: 0.3, h: 0.3, sourceLabel: 'sun' },
    { x: 0.5, y: 0.5, w: 0.4, h: 0.4, sourceLabel: 'house' },
  ],
};

describe('tool_2 extract', () => {
  it('filters tiny boxes, dedupes overlaps and caps at 5', () => {
    const segs = [
      { label: 'a', box: { x: 0, y: 0, w: 0.5, h: 0.5 }, prominence: 1 },
      { label: 'a-dup', box: { x: 0.01, y: 0.01, w: 0.5, h: 0.5 }, prominence: 0.9 },
      { label: 'tiny', box: { x: 0.9, y: 0.9, w: 0.05, h: 0.05 }, prominence: 1 },
      ...Array.from({ length: 6 }, (_, i) => ({ label: `o${i}`, box: { x: i * 0.15, y: 0.6, w: 0.14, h: 0.3 }, prominence: 0.5 })),
    ];
    const arr = tool2Extract(segs, 'r', 1);
    expect(arr.boxes.length).toBe(5);
    expect(arr.boxes.map((b) => b.sourceLabel)).not.toContain('a-dup');
    expect(arr.boxes.map((b) => b.sourceLabel)).not.toContain('tiny');
  });
});

describe('tool_3', () => {
  it('expands into ranked, in-bounds, non-identical variants', () => {
    const v = tool3Expand(arrangement);
    expect(v.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < v.length; i++) expect(v[i - 1].similarity).toBeGreaterThanOrEqual(v[i].similarity);
    for (const l of v) {
      expect(l.boxes.length).toBe(2);
      expect(l.similarity).toBeLessThanOrEqual(0.95);
      for (const b of l.boxes) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(1.0001);
      }
    }
  });
  it('selects unused alternates', () => {
    const v = tool3Expand(arrangement);
    const s = tool3Select(v, [0, 1, 2], 5);
    expect(s.length).toBe(5);
    expect(s.map((l) => l.index)).not.toContain(0);
  });
  it('iou is 1 for identical boxes', () => expect(iou(arrangement.boxes[0], arrangement.boxes[0])).toBeCloseTo(1));
});

describe('validation', () => {
  it('cleans keywords', () => {
    expect(cleanKeywords(['1. Sun', 'sun', ' Retro Poster.', 'a very long phrase of many words'], ['house'])).toEqual(['sun', 'retro poster']);
  });
  it('sanitizes svg', () => {
    const s = sanitizeSvg('here: <svg width="10"><script>alert(1)</script><rect onclick="x()" width="5" height="5"/><image href="http://x"/>' + ' '.repeat(80) + '</svg>', 512, 512);
    expect(s).not.toMatch(/script|onclick|<image/);
    expect(s).toMatch(/viewBox/);
    expect(() => sanitizeSvg('no svg', 1, 1)).toThrow();
  });
});

describe('tool_4 compose', () => {
  it('composes imported keywords and dedupes manual keywords', () => {
    const analysis = {
      reference: { id: 'r', url: '/x.png', name: 'x', width: 100, height: 100 },
      patches: [], captions: [], keywords: ['sun', 'house'], segments: [], arrangement,
    };
    let s = reducer(initialState, { type: 'composeImport', analysis, keywords: ['sun'] });
    expect(keywordItems(s).map((k) => k.text)).toEqual(['sun']);
    s = reducer(s, { type: 'composeKeywords', texts: ['Sun', 'moon'], source: 'manual', refId: 'r' });
    expect(keywordItems(s).map((k) => k.text)).toEqual(['sun', 'moon']);
  });
});

describe('balanceTags', () => {
  it('drops stray closers and closes open groups', () => {
    expect(balanceTags('<svg><g><rect rx="1" rx="2"/></g></g><g><circle/></svg>')).toBe('<svg><g><rect rx="1"/></g><g><circle/></g></svg>');
  });
});
