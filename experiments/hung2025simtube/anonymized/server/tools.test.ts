import { describe, expect, it } from 'vitest';
import {
  addChild,
  addRoot,
  composeGraph,
  composeSegments,
  cosine,
  extractTimes,
  matchComments,
  parseComments,
  parseSubtitles,
  selectComments,
  selectEvidence,
} from './tools.ts';
import { extractJson } from './model.ts';

describe('input parsing', () => {
  it('parses comments per line and as JSON', () => {
    expect(parseComments('a\n\n b \n').map((c) => c.text)).toEqual(['a', 'b']);
    const j = parseComments('[{"text":"hi","author":"x","likes":3},"yo"]');
    expect(j).toEqual([
      { id: 'c1', author: 'x', text: 'hi', likes: 3 },
      { id: 'c2', author: 'viewer', text: 'yo', likes: 0 },
    ]);
  });
  it('parses srt', () => {
    const s = parseSubtitles('1\n00:00:01,000 --> 00:00:02,500\nHello <b>there</b>\n\n2\n00:01:00,000 --> 00:01:02,000\nBye');
    expect(s).toEqual([
      { start: 1, end: 2.5, text: 'Hello there' },
      { start: 60, end: 62, text: 'Bye' },
    ]);
  });
});

describe('tool_1 compose', () => {
  it('aligns speech to frame windows', () => {
    const frames = [0, 10, 20].map((t, i) => ({ index: i, time: t + 2, file: `f${i}` }));
    const segs = composeSegments(frames, { source: 'whisper', language: 'en', segments: [{ start: 0, end: 3, text: 'one' }, { start: 13, end: 15, text: 'two' }] }, 30);
    expect(segs.map((s) => s.speech)).toEqual(['one', 'two', '']);
    expect(segs[2].end).toBe(30);
  });
});

describe('tool_2 match/select', () => {
  it('scores by cosine and keeps relevant comments', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([0, 0], [1, 0])).toBe(0);
    const r = matchComments([1, 1], { a: [1, 1], b: [0, 0], c: [1, 0] });
    expect(r.a).toBeCloseTo(1);
    expect(selectComments(r)).toEqual(['a', 'c']);
  });
});

describe('tool_3 select/compose', () => {
  it('selects evidence lexically', () => {
    const ev = selectEvidence(
      [{ question: 'Why does the bread dough rise?', sourceCommentIds: [] }],
      ['Mixing flour (0:00–1:00): combining', 'Proofing dough (1:00–3:00): yeast makes dough rise'],
      [
        { id: 'c1', author: 'x', text: 'my dough never rises', likes: 0 },
        { id: 'c2', author: 'y', text: 'nice kitchen', likes: 0 },
      ],
    );
    expect(ev[0].topics[0]).toContain('Proofing');
    expect(ev[0].commentIds).toEqual(['c1']);
  });
  it('composes and extends the graph', () => {
    const g = composeGraph({ title: 'T', channel: '', url: '', description: '', publishedAt: '' }, 'Sum [1:05]', ['t'], [
      { id: 'q1', question: 'Q?', topics: [], commentIds: [], answer: 'A at [0:30]' },
    ]);
    expect(g.nodes).toHaveLength(2);
    expect(g.nodes[1].times).toEqual([30]);
    const g2 = addChild(g, 'q1', 'more?', 'yes');
    expect(g2.version).toBe(2);
    expect(g2.nodes[2].parentId).toBe('q1');
    const g3 = addRoot(g2, 'new?', 'ok');
    expect(g3.nodes[3].parentId).toBe('root');
    expect(() => addChild(g, 'nope', 'x', 'y')).toThrow();
  });
  it('extracts timestamps', () => {
    expect(extractTimes('see [1:02:03] and [0:05]')).toEqual([5, 3723]);
  });
});

describe('model output parsing', () => {
  it('extracts JSON from fenced or wrapped replies', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here: [1,2] done')).toEqual([1, 2]);
  });
});
