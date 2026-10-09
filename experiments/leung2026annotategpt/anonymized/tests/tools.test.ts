import { describe, expect, it } from 'vitest';
import type { Purpose, Stroke, WordRecord } from '../src/types';
import { assignLabel, composeGroups, extractMarkedText, matchContext } from '../src/lib/ink';
import { anchorPassages, locateQuote } from '../src/lib/anchor';
import { buildFullText } from '../src/lib/translate';
import { validatePassages, validateSuggestions } from '../server/prompts';

// two lines of words, 20 units high, starting x=100
const text = 'Trees are cheap. Everyone knows shade saves lives. Budgets ignore this entirely.';
const words: WordRecord[] = text.split(' ').map((t, i) => ({
  i, text: t, page: 1, line: i < 6 ? 0 : 1, x: 100 + (i % 6) * 60, y: i < 6 ? 100 : 130, w: 50, h: 20,
}));
const stroke = (pts: [number, number][], extra: Partial<Stroke> = {}): Stroke => ({
  id: Math.random().toString(36), page: 1, tool: 'pen', points: pts.map(([x, y]) => ({ x, y })), t0: 0, t1: 10, ...extra,
});

describe('tool compose (r5 -> r6)', () => {
  it('groups strokes close in time and space, splits distant ones', () => {
    const a = stroke([[100, 122], [200, 122]], { t0: 0, t1: 100 });
    const b = stroke([[100, 125], [200, 125]], { t0: 300, t1: 400 });
    const c = stroke([[100, 600], [200, 600]], { t0: 500, t1: 600 });
    const g = composeGroups([a, b, c]);
    expect(g).toHaveLength(2);
    expect(g[0].strokeIds).toEqual([a.id, b.id]);
  });
});

describe('tool assign / extract / match (process 2)', () => {
  it('labels an underline and extracts the words above it', () => {
    const s = stroke([[100, 122], [160, 122], [220, 123]]);
    const label = assignLabel(s, words);
    expect(label).toBe('underline');
    expect(extractMarkedText([s], [label], words).text).toBe('Trees are');
  });
  it('labels a closed loop as a circle and extracts enclosed words', () => {
    const s = stroke([[155, 95], [275, 95], [275, 125], [155, 125], [156, 96]]);
    expect(assignLabel(s, words)).toBe('circle');
    expect(extractMarkedText([s], ['circle'], words).text).toBe('are cheap.');
  });
  it('labels margin marks', () => {
    expect(assignLabel(stroke([[60, 100], [60, 150]]), words)).toBe('margin');
  });
  it('labels highlighter strokes as highlight', () => {
    expect(assignLabel(stroke([[100, 110], [200, 110]], { tool: 'highlighter' }), words)).toBe('highlight');
  });
  it('finds the containing sentence as context', () => {
    expect(matchContext([4], words)).toEqual(['Everyone knows shade saves lives.']);
  });
});

describe('tool match (r15 -> r16)', () => {
  const purpose: Purpose = { id: 'p1', text: 'x', sourceGroupId: 'g', sourceQuote: '', markType: 'underline', findStatus: 'idle', unmatched: 0 };
  it('locates exact and near-exact quotes', () => {
    expect(locateQuote('shade saves lives', words)).toEqual([5, 6, 7]);
    expect(locateQuote('Budgets ignore this entirely', words)).toEqual([8, 9, 10, 11]);
    expect(locateQuote('nothing like this here', words)).toBeNull();
  });
  it('anchors passages, skips the source mark and counts unmatched', () => {
    const r = anchorPassages(
      [
        { quote: 'Trees are cheap.', page: 1, reason: 'source' },
        { quote: 'Everyone knows shade saves lives.', page: 1, reason: 'unsupported' },
        { quote: 'made up quote entirely', page: 1, reason: '?' },
      ],
      words, purpose, [], [0, 1, 2],
    );
    expect(r.anns.map((a) => a.quote)).toEqual(['Everyone knows shade saves lives.']);
    expect(r.anns[0].rects).toHaveLength(2);
    expect(r.unmatched).toBe(1);
  });
});

describe('r3 full text and model output validation', () => {
  it('builds text with page markers', () => {
    expect(buildFullText(words.slice(0, 7), 1)).toBe('[[page 1]]\nTrees are cheap. Everyone knows shade\nsaves');
  });
  it('validates model_1 and model_2 JSON', () => {
    expect(validateSuggestions({ suggestions: [{ purpose: ' A ', explanation: 'b' }, { foo: 1 }] })).toEqual([{ purpose: 'A', explanation: 'b' }]);
    expect(() => validateSuggestions({})).toThrow();
    expect(validatePassages({ passages: [{ quote: 'two words', page: '2', reason: 'r' }, { quote: 'one' }] })).toEqual([{ quote: 'two words', page: 2, reason: 'r' }]);
  });
});
