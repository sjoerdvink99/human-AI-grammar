import { describe, expect, it } from 'vitest';
import { branchIds, copySubgraph, displayedText, levelForZoom, pasteSubgraph, placeChildren, rootOf, splitParagraphs } from './tools';
import type { Canvas, CanvasNode, Exchange } from './types';
// @ts-expect-error plain JS module
import { OPERATIONS } from '../server/operations.mjs';

const node = (id: string, x = 0, y = 0, extra: Partial<CanvasNode['data']> = {}): CanvasNode => ({
  id, type: 'text', position: { x, y }, data: { text: id, origin: 'user', thread: [], ...extra },
});
const canvas = (id: string, parentId: string | null): Canvas => ({ id, topic: id, topicSource: 'user', parentId, nodes: [], edges: [], createdAt: 0 });

describe('semantic zoom (processes 8, 9)', () => {
  it('maps zoom to levels', () => {
    expect(levelForZoom(1)).toBe('full');
    expect(levelForZoom(0.6)).toBe('lines');
    expect(levelForZoom(0.4)).toBe('summary');
    expect(levelForZoom(0.2)).toBe('keywords');
  });
  it('extracts displayed text and falls back to full text', () => {
    const ex: Exchange = { id: 'x', prompt: 'q', answer: 'A one.\n\nA two.', status: 'ready' };
    expect(displayedText(ex, 'summary')).toEqual({ level: 'full', lines: ['A one.', 'A two.'] });
    ex.abstractions = { status: 'ready', lineSummaries: ['one', 'two'], summary: 'S', keywords: ['k1', 'k2'] };
    expect(displayedText(ex, 'lines').lines).toEqual(['one', 'two']);
    expect(displayedText(ex, 'summary').lines).toEqual(['S']);
    expect(displayedText(ex, 'keywords').lines).toEqual(['k1', 'k2']);
  });
  it('splits paragraphs', () => {
    expect(splitParagraphs('a\n\nb\n\nc')).toEqual(['a', 'b', 'c']);
    expect(splitParagraphs('single')).toEqual(['single']);
  });
});

describe('copy/paste between canvases (process 21)', () => {
  it('copies selected nodes with internal edges and pastes with fresh ids', () => {
    const nodes = [node('a', 100, 100), node('b', 300, 200), node('c', 0, 0)];
    const edges = [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'c', target: 'a' }];
    const clip = copySubgraph(nodes, edges, new Set(['a', 'b']))!;
    expect(clip.nodes.map((n) => n.position)).toEqual([{ x: 0, y: 0 }, { x: 200, y: 100 }]);
    expect(clip.edges).toHaveLength(1);
    const pasted = pasteSubgraph(clip, { x: 10, y: 20 });
    expect(pasted.nodes[0].id).not.toBe('a');
    expect(pasted.nodes[1].position).toEqual({ x: 210, y: 120 });
    expect(pasted.edges[0].source).toBe(pasted.nodes[0].id);
    expect(pasted.edges[0].target).toBe(pasted.nodes[1].id);
  });
});

describe('hierarchy (processes 15–22)', () => {
  const cs = { r: canvas('r', null), a: canvas('a', 'r'), b: canvas('b', 'a'), z: canvas('z', null) };
  it('finds branches and roots', () => {
    expect(branchIds(cs, 'a').sort()).toEqual(['a', 'b']);
    expect(rootOf(cs, 'b')).toBe('r');
  });
});

describe('placement', () => {
  it('places children to the right of the parent without overlap', () => {
    const p = node('p');
    const pos = placeChildren(p, [p], 3, 60);
    expect(pos).toHaveLength(3);
    expect(pos.every((q) => q.x > 320)).toBe(true);
  });
});

describe('output validation of model steps', () => {
  it('cleans generated lists', () => {
    const r = OPERATIONS.subtopics.validate({ data: { subtopics: ['1. Roasting', '- roasting', 'Brewing', ''] } });
    expect(r.subtopics).toEqual(['Roasting', 'Brewing']);
  });
  it('forces one line summary per paragraph', () => {
    const r = OPERATIONS.lineSummaries.validate({ data: { lines: ['x'] } }, { lines: ['P one. More.', 'P two.'] });
    expect(r.lineSummaries).toEqual(['x', 'P two.']);
  });
  it('adds question marks to questions', () => {
    expect(OPERATIONS.questions.validate({ data: { questions: ['Why'] } }).questions).toEqual(['Why?']);
  });
  it('rejects empty responses', () => {
    expect(() => OPERATIONS.answer.validate({ text: '  ' })).toThrow();
  });
});
