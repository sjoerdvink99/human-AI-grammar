import { describe, expect, it } from 'vitest';
import { composeCombos, composeWithModifiers, composeWithStyles, composeWithCompositions } from '../src/lib/compose.ts';
import { matchStyles, cosine } from '../src/lib/match.ts';
import { layoutBoard, type BoardItem } from '../src/lib/layout.ts';
import { sanitizeSvg } from '../server/models.ts';
import { composeStyleInstructions, composeStyleRecords } from '../server/styles.ts';

describe('tool_1 compose', () => {
  it('crosses keywords with active modifiers (P4–7, P14)', () => {
    expect(composeWithModifiers(['tree', 'rail'], ['watercolor'])).toEqual(['tree, watercolor', 'rail, watercolor']);
    expect(composeWithModifiers(['tree'], [])).toEqual(['tree']);
  });
  it('composes combos from the four selections (P17)', () => {
    expect(composeCombos(['tree'], ['hopeful'], ['orchard'], [])).toEqual(['tree, hopeful', 'orchard, hopeful']);
    expect(composeCombos([], ['calm'], [], ['serene'])).toEqual(['calm', 'serene']);
    expect(composeCombos([], [], [], [])).toEqual([]);
  });
  it('composes style and composition prompts (P11–13)', () => {
    expect(composeWithStyles('tree, calm', [{ name: 'Pop Art', description: 'bold' }])[0]).toContain('in the style of Pop Art');
    expect(composeWithCompositions('tree', ['close-up'])).toEqual(['tree, close-up']);
  });
  it('builds style instructions and records (P8)', () => {
    expect(composeStyleInstructions(['Bauhaus'])[0]).toContain('"Bauhaus"');
    expect(composeStyleRecords(['A'], ['d'])).toEqual([{ name: 'A', description: 'd' }]);
  });
});

describe('tool_2 match', () => {
  it('ranks by centred cosine similarity', () => {
    const lib = {
      styles: [{ name: 'warm', description: '' }, { name: 'cool', description: '' }],
      vectors: [[1, 0.5], [0, 0.5]],
      builtAt: '',
    };
    expect(matchStyles(lib, [0.9, 0.5])[0].name).toBe('warm');
    expect(cosine([1, 1], [1, 1])).toBeCloseTo(1);
  });
});

describe('tool_1 translate (board layout)', () => {
  const item = (id: string, source: string): BoardItem => ({ id, prompt: id, status: 'done', source, mode: 'prompt', createdAt: Number(id) });
  it('puts pinned first and hides removed items', () => {
    const items = [item('1', 'A'), item('2', 'A'), item('3', 'B')];
    const l = layoutBoard(items, { removed: ['2'], pinned: ['3'] }, 500);
    expect(l.tiles.map((t) => t.id)).toEqual(['3', '1']);
    expect(l.headers[0].label).toContain('Pinned');
  });
});

describe('SVG validation', () => {
  it('extracts the svg and strips active content', () => {
    const s = sanitizeSvg('here: <svg viewBox="0 0 1 1" onload="x()"><script>bad()</script><a href="http://x">.</a></svg> done');
    expect(s.startsWith('<svg')).toBe(true);
    expect(s).not.toMatch(/script|onload|http:\/\/x/);
    expect(() => sanitizeSvg('no image')).toThrow();
  });
});
