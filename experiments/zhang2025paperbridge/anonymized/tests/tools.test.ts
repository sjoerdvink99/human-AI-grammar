import { describe, expect, it } from 'vitest';
import { evaluateIdeas, searchOffline, selectDiverse } from '../server/tools.ts';
import { composeBoard, composeCard, composeCopyCard } from '../server/compose.ts';
import { prefixIds, sanitizeSvg, wrapText } from '../server/svg.ts';
import { extractJson } from '../server/provider.ts';

const vec = (id: string, values: number[]) => ({ ideaId: id, values });

describe('tool_2 evaluate / select', () => {
  const vectors = [
    vec('a', [0.9, 0, 0, 0, 0, 0, 0, 0]),
    vec('b', [0.9, 0.05, 0, 0, 0, 0, 0, 0]), // near-duplicate of a
    vec('c', [0.2, 1, 1, 0, 0, 0, 0, 0]),
    vec('d', [0.5, 0, 0, 1, 1, 1, 0, 0]),
  ];
  it('scores diversity in 0..1 with the most distant idea at 1', () => {
    const scores = evaluateIdeas(vectors);
    expect(scores).toHaveLength(4);
    for (const s of scores) expect(s.diversity).toBeGreaterThanOrEqual(0);
    expect(Math.max(...scores.map((s) => s.diversity))).toBeCloseTo(1);
  });
  it('does not shortlist near-duplicates together', () => {
    const scores = evaluateIdeas(vectors);
    const picked = selectDiverse(vectors, scores, 3);
    expect(picked).toHaveLength(3);
    expect(picked.includes('a') && picked.includes('b')).toBe(false);
  });
});

describe('tool_1 offline search', () => {
  it('ranks matching documents first', () => {
    const res = searchOffline('repair', 3);
    expect(res[0].title).toMatch(/Repair/);
    expect(res[0].origin).toBe('offline');
  });
});

describe('svg helpers', () => {
  it('strips scripts, handlers and external refs', () => {
    const out = sanitizeSvg('junk <svg><script>alert(1)</script><rect onclick="x()" href="http://e.com"/><use href="#a"/></svg> trailing');
    expect(out).not.toMatch(/script|onclick|http:\/\/e\.com/);
    expect(out).toContain('href="#a"');
    expect(out).toContain('xmlns=');
    expect(out.startsWith('<svg')).toBe(true);
  });
  it('rejects non-svg output', () => {
    expect(() => sanitizeSvg('no image here')).toThrow();
  });
  it('prefixes ids and references', () => {
    expect(prefixIds('<svg><linearGradient id="g"/><rect fill="url(#g)"/></svg>', 'p_')).toBe(
      '<svg><linearGradient id="p_g"/><rect fill="url(#p_g)"/></svg>',
    );
  });
  it('wraps and truncates text', () => {
    const lines = wrapText('one two three four five six seven', 10, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
  });
});

describe('tool_3 compose', () => {
  const ill = '<svg viewBox="0 0 400 300"><rect width="400" height="300" fill="red"/></svg>';
  it('composes a card, a copy card and a board', () => {
    const card = composeCard(ill, 'Title & more', 'Sub', 'x_');
    expect(card).toContain('Title &amp; more');
    const copy = composeCopyCard('Fix it, flaunt it.', 'quote');
    expect(copy).toContain('Fix it, flaunt it.');
    const board = composeBoard([card, copy], 'My board');
    expect(board).toContain('My board');
    expect((board.match(/<svg/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});

describe('provider JSON fallback', () => {
  it('extracts fenced JSON', () => {
    expect(extractJson('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('composed SVG is well-formed', () => {
  it('has no duplicate attributes in any layout', () => {
    for (const layout of ['bold', 'minimal', 'quote', 'banner'] as const) {
      const svg = composeCopyCard("Your floor broke it. Your floor fixes it.", layout);
      for (const tag of svg.match(/<[a-z][^>]*>/g) ?? []) {
        const names = [...tag.matchAll(/\s([a-zA-Z:-]+)=/g)].map((m) => m[1]);
        expect(new Set(names).size, `${layout}: ${tag}`).toBe(names.length);
      }
    }
  });
});
