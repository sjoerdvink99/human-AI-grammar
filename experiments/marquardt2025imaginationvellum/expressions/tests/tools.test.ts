import { describe, expect, it } from 'vitest';
import { extractSvg, viewBoxOf, nestSvg } from '../src/svgutil.ts';
import { samplePath, tagWeightsAt, angularityAt } from '../src/geometry.ts';
import {
  composeGenerationRequest, composeStrokePrompts, extractTagWeights, translateStylePath, translateVariationPath,
  composeStampPrompt, composeEditedSketch,
} from '../src/compose.ts';
import { extractProvenance } from '../src/provenance.ts';
import type { Board, Sketch } from '../src/types.ts';

const board: Board = {
  strokes: [{ id: 's1', points: [{ x: 10, y: 10 }, { x: 90, y: 90 }], color: '#000', width: 2 }],
  sketches: [],
  localTags: [{ id: 'a', x: 0, y: 0, text: 'cat' }, { id: 'b', x: 400, y: 0, text: 'robot' }],
  globalTags: ['night'],
};

describe('svg validation', () => {
  it('extracts and sanitizes svg from model text', () => {
    const svg = extractSvg('Here:\n<svg width="100" height="50" onload="x()"><script>bad()</script><path d="M0 0L1 1"/><image href="http://x"/></svg> done');
    expect(svg).toContain('viewBox="0 0 100 50"');
    expect(svg).not.toMatch(/script|onload|<image/);
  });
  it('rejects outputs without svg or drawable content', () => {
    expect(() => extractSvg('no svg here')).toThrow();
    expect(() => extractSvg('<svg viewBox="0 0 10 10"></svg>')).toThrow();
  });
  it('nests with crop', () => {
    const n = nestSvg('<svg viewBox="0 0 200 100"><path d="M0 0"/></svg>', { x: 0, y: 0, w: 50, h: 50 }, { x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(n).toContain('viewBox="100 0 100 100"');
    expect(viewBoxOf(n)).toEqual([100, 0, 100, 100]);
  });
});

describe('geometry / tool steps', () => {
  it('samples a path evenly', () => {
    const s = samplePath([{ x: 0, y: 0 }, { x: 100, y: 0 }], 3);
    expect(s.map((x) => Math.round(x.p.x))).toEqual([0, 50, 100]);
    const skip = samplePath([{ x: 0, y: 0 }, { x: 100, y: 0 }], 2, true);
    expect(skip.map((x) => Math.round(x.p.x))).toEqual([50, 100]);
  });
  it('tag weights favour nearby tags and sum to 1', () => {
    const w = tagWeightsAt({ x: 50, y: 0 }, board.localTags);
    expect(w[0].tag).toBe('cat');
    expect(w.reduce((a, b) => a + b.weight, 0)).toBeCloseTo(1);
    const mid = tagWeightsAt({ x: 200, y: 0 }, board.localTags);
    expect(mid.length).toBe(2);
    expect(mid[0].weight).toBeCloseTo(0.5);
  });
  it('angularity: zig-zag > straight', () => {
    const straight = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 0 }));
    const zig = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: i % 2 ? 10 : -10 }));
    expect(angularityAt(zig, 10)).toBeGreaterThan(angularityAt(straight, 10));
    expect(angularityAt(straight, 10)).toBe(0);
  });
  it('composes generation request from strokes in region', () => {
    const r = composeGenerationRequest(board, { x: 0, y: 0, w: 100, h: 100 }, 'cartoon');
    expect(r.style).toBe('cartoon');
    expect(r.strokesSvg).toContain('<path');
    expect(() => composeGenerationRequest(board, { x: 500, y: 500, w: 10, h: 10 }, 'cartoon')).toThrow();
  });
  it('composes stroke prompts from tag weights', () => {
    const tw = extractTagWeights([{ x: 0, y: 0 }, { x: 400, y: 0 }], board.localTags, 3);
    const prompts = composeStrokePrompts(board.globalTags, tw);
    expect(prompts).toHaveLength(3);
    expect(prompts[0].prompt).toMatch(/: cat \d+%, robot/);
    expect(prompts[2].prompt).toMatch(/: robot \d+%, cat/);
    expect(prompts[1].prompt).toMatch(/night/);
  });
  it('translates variation and style paths', () => {
    const v = translateVariationPath('<svg/>', { x: 0, y: 0, w: 100, h: 100 }, [{ x: 50, y: 50 }, { x: 650, y: 50 }], 2);
    expect(v.requests[1].degree).toBe(1);
    const st = translateStylePath('<svg/>', [{ x: 0, y: 0 }, { x: 0, y: 600 }], 2);
    expect(st.requests[1].density).toBe(1);
    expect(st.requests[1].intensity).toBe(1);
  });
  it('stamp prompt needs tags', () => {
    expect(composeStampPrompt(board, { x: 10, y: 0 }).request.prompt).toMatch(/cat/);
    expect(() => composeStampPrompt({ ...board, localTags: [], globalTags: [] }, { x: 0, y: 0 })).toThrow();
  });
  it('edited sketch overlays blue strokes', () => {
    const e = composeEditedSketch('<svg viewBox="0 0 256 256"><path d="M0 0"/></svg>', [[{ x: 1, y: 1 }, { x: 5, y: 5 }]], [0, 0, 256, 256]);
    expect(e).toMatch(/#1e6bff.*<\/svg>$/);
  });
});

describe('provenance', () => {
  it('links ancestors and descendants', () => {
    const mk = (id: string, parents: string[]): Sketch => ({
      id, x: 0, y: 0, w: 1, h: 1, svgId: null, versions: [],
      provenance: { process: 'P', endpoint: 'generate', kind: 'semantic', request: { prompt: '' }, parents, inputs: ['x'], createdAt: 0 },
    });
    const a = mk('a', []), b = mk('b', ['a']), c = mk('c', ['b']);
    const g = extractProvenance('b', { a }, [b, c]);
    expect(g.nodes.find((n) => n.id === 'a')?.depth).toBe(1);
    expect(g.nodes.find((n) => n.id === 'c')?.depth).toBe(-1);
    expect(g.links).toContainEqual({ from: 'a', to: 'b' });
  });
});
