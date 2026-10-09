import { describe, expect, it } from 'vitest';
import { applyKeyword, splitKeywords, weightedPromptText } from '../src/lib/prompt';
import { categorize, extractModifierTable, matchModifiers, searchDatabase, selectTopModifiers } from '../server/tools';
import { checkSvg, sanitizeSvg } from '../server/svg';
import { alignmentScore, coverageFromRgba, GRID, heatColor, matchOverlapping } from '../src/lib/attention';
import { expandHistory, wrapText } from '../src/lib/compose';
import { extractJson } from '../server/llm';

describe('prompt helpers (r2, tool_1 modify)', () => {
  it('splits and joins keywords', () => {
    expect(splitKeywords(' a cat ,  watercolor,, soft light ')).toEqual(['a cat', 'watercolor', 'soft light']);
  });
  it('replaces a target keyword or appends', () => {
    expect(applyKeyword('a cat, watercolor', 'oil painting', 'watercolor')).toBe('a cat, oil painting');
    expect(applyKeyword('a cat, watercolor', 'moody')).toBe('a cat, watercolor, moody');
    expect(applyKeyword('a cat, watercolor', 'Watercolor')).toBe('a cat, watercolor');
  });
  it('writes weights', () => {
    expect(weightedPromptText([{ text: 'a', weight: 1 }, { text: 'b', weight: 1.5 }])).toBe('a, (b:1.5)');
  });
});

describe('process 2 tools', () => {
  const db = [
    { id: '1', prompt: 'a fox, watercolor painting, golden hour' },
    { id: '2', prompt: 'a cat, watercolor painting, moody' },
    { id: '3', prompt: 'a city, neon lights, wide angle' },
  ];
  it('tool_2 extract builds the modifier table without subjects', () => {
    const t = extractModifierTable(db);
    expect(t[0]).toEqual({ modifier: 'watercolor painting', category: 'medium', frequency: 2 });
    expect(t.find((r) => r.modifier === 'a fox')).toBeUndefined();
  });
  it('categorises modifiers', () => {
    expect(categorize('golden hour')).toBe('lighting');
    expect(categorize('wide angle')).toBe('composition');
    expect(categorize('synthwave')).toBe('style');
  });
  it('tool_1 select limits per category', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ modifier: `oil ${i}`, category: 'medium' as const, frequency: 1 }));
    expect(selectTopModifiers(rows, 36).length).toBe(6);
  });
  it('tool_1 match searches the database', () => {
    expect(searchDatabase(db, ['watercolor']).map((r) => r.id)).toEqual(['1', '2']);
    expect(searchDatabase(db, ['nothing'])).toEqual([]);
  });
});

describe('process 3 match', () => {
  it('splits into similar and contrasting', () => {
    const r = matchModifiers('x', [1, 0], { a: [1, 0.1], b: [0, 1], c: [0.7, 0.7], x: [1, 0] }, 1);
    expect(r.similar[0].term).toBe('a');
    expect(r.contrasting[0].term).toBe('b');
  });
});

describe('svg validation', () => {
  it('strips active content and fixes size', () => {
    const s = sanitizeSvg('here: <svg viewBox="0 0 512 512" width="10"><script>x</script><rect onclick="x" data-k="0" href="http://e"/></svg> done');
    expect(s).not.toMatch(/script|onclick|http:\/\/e/);
    expect(s).toMatch(/width="512" height="512"/);
    expect(s).toMatch(/xmlns=/);
  });
  it('checks keyword tags', () => {
    expect(checkSvg('<svg><rect data-k="0,1"/></svg>', 2)).toBeNull();
    expect(checkSvg('<svg><rect data-k="1"/></svg>', 2)).toMatch(/subject/);
    expect(checkSvg('<svg><rect data-k="0,5"/></svg>', 2)).toMatch(/out of range/);
    expect(checkSvg('<svg><rect/></svg>', 2)).toMatch(/data-k/);
  });
  it('extracts JSON from fenced replies', () => {
    expect(extractJson('sure\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('attention tools (tool_3, tool_4)', () => {
  it('reads coverage from alpha', () => {
    const rgba = new Uint8ClampedArray(GRID * GRID * 4);
    rgba[3] = 255;
    const m = coverageFromRgba(rgba);
    expect(m[0]).toBe(1);
    expect(m[1]).toBe(0);
  });
  it('alignment counts visible keywords', () => {
    const full = new Array(GRID * GRID).fill(1);
    const empty = new Array(GRID * GRID).fill(0);
    expect(alignmentScore([full, empty])).toBe(0.5);
  });
  it('matches overlapping maps', () => {
    const a = [1, 1, 0, 0];
    const b = [1, 0, 0, 0];
    const c = [0, 0, 1, 1];
    expect(matchOverlapping([a, b, c], 0).map((m) => m.index)).toEqual([1]);
  });
  it('colour ramp endpoints', () => {
    expect(heatColor(0)).toEqual([20, 11, 52]);
    expect(heatColor(1)).toEqual([252, 255, 164]);
  });
});

describe('history', () => {
  it('expand keeps earlier versions', () => {
    const h = expandHistory([{ id: 'a' } as any], { id: 'b' } as any);
    expect(h.map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('wraps text', () => {
    expect(wrapText('aaa bbb ccc', 7)).toEqual(['aaa bbb', 'ccc']);
  });
});
