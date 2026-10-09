import { describe, expect, it } from 'vitest';
import * as T from './tools';
import type { HNode } from './types';

describe('graph tools', () => {
  it('P1 adds a text node', () => {
    const { canvas, id } = T.addTextNode(T.emptyCanvas('x'), 'What is entropy?');
    expect(canvas.nodes).toHaveLength(1);
    expect(T.extractPrompt(canvas, id)).toBe('What is entropy?');
  });

  it('attaches children and expands list placeholders', () => {
    let { canvas, id } = T.addTextNode(T.emptyCanvas('x'), 'Topic');
    const r = T.addChildNodes(canvas, id, [{ kind: 'subtopic', text: '', status: 'pending' }], 'subtopic');
    canvas = T.expandPlaceholder(r.canvas, r.ids[0], 'subtopic', ['a', 'b', 'c'], 'subtopic');
    expect(canvas.nodes.filter((n) => n.kind === 'subtopic').map((n) => n.text)).toEqual(['a', 'b', 'c']);
    expect(canvas.edges.filter((e) => e.source === id)).toHaveLength(3);
    expect(T.ancestorContext(canvas, canvas.nodes[1].id)).toEqual(['Topic']);
  });

  it('P8/P9 levels', () => {
    const n = { id: 'a', kind: 'response' as const, text: 'full', levels: { keywords: ['k1', 'k2'], summary: 's', points: ['p'] } };
    expect(T.levelFromNumber(0)).toBe('keywords');
    expect(T.levelFromNumber(9)).toBe('full');
    expect(T.textAtLevel(n, 'keywords')).toBe('k1 · k2');
    expect(T.textAtLevel(n, 'points')).toBe('• p');
    const c = { ...T.emptyCanvas('x'), detail: 2 };
    expect(T.effectiveLevel(n, c)).toBe('summary');
    expect(T.effectiveLevel({ ...n, levelOverride: 'full' }, c)).toBe('full');
  });

  it('P10 extracts a concept node linked to its source', () => {
    const { canvas, id } = T.addTextNode(T.emptyCanvas('x'), 'answer');
    const r = T.addConceptNode(canvas, id, '  heat   death ');
    expect(r.canvas.nodes.find((n) => n.id === r.id)?.text).toBe('heat death');
    expect(r.canvas.edges[0]).toMatchObject({ source: id, target: r.id });
  });

  it('P21 copies a subgraph to a position', () => {
    let c = T.emptyCanvas('p');
    const a = T.addTextNode(c, 'a', 'note', { x: 100, y: 100 });
    const b = T.addTextNode(a.canvas, 'b', 'note', { x: 200, y: 300 });
    c = T.connect(b.canvas, a.id, b.id);
    const sub = T.extractSubgraph(c, [a.id, b.id]);
    const target = T.composeSubgraph(T.emptyCanvas('child'), sub, { x: 0, y: 0 });
    expect(target.nodes).toHaveLength(2);
    expect(target.edges).toHaveLength(1);
    expect(Object.values(target.positions)).toContainEqual({ x: 100, y: 200 });
  });

  it('hierarchy tools', () => {
    let h: HNode[] = [{ id: 'a', parentId: null }];
    h = T.addChildCanvas(h, 'a', 'b');
    h = T.insertParent(h, 'b', 'm');
    expect(h.find((x) => x.id === 'b')?.parentId).toBe('m');
    expect(h.find((x) => x.id === 'm')?.parentId).toBe('a');
    h = T.wrapRoots(h, 'top');
    expect(h.find((x) => x.id === 'a')?.parentId).toBe('top');
    const r = T.removeCanvas(h, 'a');
    expect(r.removed.sort()).toEqual(['a', 'b', 'm']);
    expect(r.hierarchy).toEqual([{ id: 'top', parentId: null }]);
  });
});
