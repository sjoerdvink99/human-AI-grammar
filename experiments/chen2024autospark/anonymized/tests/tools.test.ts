import { describe, expect, it } from 'vitest';
import { composeConceptGraph, cosineScores, groupRawKeywords, matchConcepts, matchImages, projectPCA, scoresToHeatmap, selectKeywords } from '../server/src/tools';
import { sanitizeSvg } from '../server/src/steps';
import { addAttributes, addIdeas, addImages, createRoot, layout, pathTo, removeNode } from '../web/src/mindmap';
import type { LibraryItem } from '../shared/types';

const items: LibraryItem[] = ['a', 'b', 'c'].map((id) => ({ id, title: id, description: '', creator: '', year: 0, medium: '', image: `/images/${id}.svg` }));

describe('P1 tools', () => {
  it('select filters, lower-cases and merges', () => {
    const raw = groupRawKeywords([{ itemId: 'a', keywords: ['Warm Colors', 'poster', 'x'] }, { itemId: 'b', keywords: ['warm colors', 'circles'] }]);
    const sel = selectKeywords(raw);
    expect(sel.map((k) => k.keyword)).toEqual(['warm colors', 'circles']);
    expect(sel[0].itemIds.sort()).toEqual(['a', 'b']);
  });
  it('compose builds keyword-item and co-occurrence links', () => {
    const g = composeConceptGraph([{ keyword: 'warm', itemIds: ['a', 'b'], count: 2 }, { keyword: 'circles', itemIds: ['b'], count: 1 }], items);
    expect(g.links.filter((l) => l.kind === 'keyword-item')).toHaveLength(3);
    expect(g.links.filter((l) => l.kind === 'keyword-keyword')).toEqual([{ source: 'kw:warm', target: 'kw:circles', kind: 'keyword-keyword', weight: 1 }]);
  });
});

describe('P2/P3 matching', () => {
  const g = composeConceptGraph([{ keyword: 'warm', itemIds: ['a'], count: 1 }, { keyword: 'ocean waves', itemIds: ['b', 'c'], count: 2 }], items);
  it('matchConcepts ranks by score and drops low scores', () => {
    expect(matchConcepts(g, [0.1, 0.9])).toEqual(['ocean waves']);
  });
  it('matchImages uses node text and node concepts', () => {
    const res = matchImages(g, items, [{ id: 'n', parentId: null, kind: 'idea', text: 'stormy waves', concepts: ['warm'] }]);
    expect(res.map((r) => r.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('P6/P7 numeric tools', () => {
  it('PCA returns normalized 2D points', () => {
    const pts = projectPCA([[0, 0, 1], [1, 0, 0], [0, 1, 0], [1, 1, 1]]);
    expect(pts).toHaveLength(4);
    for (const p of pts) (expect(p.x).toBeGreaterThanOrEqual(0), expect(p.y).toBeLessThanOrEqual(1));
  });
  it('cosine + heatmap', () => {
    const s = cosineScores([[1, 0], [0, 1], [1, 1]], [1, 0]);
    expect(s[0]).toBeCloseTo(1);
    expect(s[1]).toBeCloseTo(0);
    expect(scoresToHeatmap(s)).toEqual([1, 0, expect.closeTo(Math.SQRT1_2, 5)]);
  });
});

describe('model_5 output validation', () => {
  it('strips scripts and handlers', () => {
    const s = sanitizeSvg('text <svg onload="x()"><script>alert(1)</script><rect/></svg> more');
    expect(s).not.toMatch(/script|onload/);
    expect(s).toMatch(/^<svg/);
    expect(s).toMatch(/xmlns/);
  });
});

describe('tool_2 compose (mind map)', () => {
  it('versions grow and layout covers all nodes', () => {
    let { map, rootId } = createRoot('brief');
    map = addIdeas(map, rootId, ['a', 'b'], ['warm']);
    const idea = map.nodes[1].id;
    map = addImages(map, idea, [{ url: '/images/a.svg', caption: 'a', source: 'library' }]);
    map = addAttributes(map, map.nodes[3].id, [{ aspect: 'color', value: 'warm orange' }]);
    expect(map.version).toBe(4);
    expect(pathTo(map, map.nodes[4].id).map((n) => n.kind)).toEqual(['brief', 'idea', 'image', 'attribute']);
    expect(layout(map).size).toBe(5);
    expect(removeNode(map, idea).nodes).toHaveLength(2);
  });
});

describe('validation helpers', async () => {
  const { unwrapField } = await import('../server/src/steps');
  const { patchPhraseScores } = await import('../server/src/tools');
  it('unwraps nested JSON in a string field', () => {
    expect(unwrapField('{"prompt": "a red sun"}', 'prompt')).toBe('a red sun');
    expect(unwrapField('a red sun', 'prompt')).toBe('a red sun');
  });
  it('centred patch scores favour the distinctive patch', () => {
    const s = patchPhraseScores([[0.9, 0.5], [0.1, 0.5], [0.1, 0.5]], [1, 0]);
    expect(s[0]).toBeGreaterThan(s[1]);
  });
});
