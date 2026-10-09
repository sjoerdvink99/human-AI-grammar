import { describe, expect, it } from 'vitest';
import type { PenStroke, WordPosition } from '../src/types';
import { clusterStrokes } from '../src/tools/clusterStrokes';
import { classifyStroke } from '../src/tools/classifyStrokes';
import { findSpan, locateAnnotations, norm } from '../src/tools/locateAnnotations';
import { extractAnnotatedText, sentenceAround } from '../src/tools/extractAnnotation';
import { applyRating, addReply, toHighlight } from '../src/tools/highlights';
import { buildScrollMarkers } from '../src/tools/scrollbar';
import { validateOptions } from '../server/model1InferPurpose';
import { validateSuggestions } from '../server/model2GenerateFeedback';
import { matchHistory } from '../server/annotationHistory';

const text = 'Students check their phones alot during class. Teachers spend alot of time on this. Phones are useful.';
const words: WordPosition[] = [];
{
  let x = 0.1, y = 0.1, c = 0;
  for (const t of text.split(' ')) {
    const w = t.length * 0.012;
    if (x + w > 0.9) { x = 0.1; y += 0.03; }
    words.push({ index: words.length, page: 0, text: t, x, y, w, h: 0.015, charStart: c, charEnd: c + t.length });
    x += w + 0.01; c += t.length + 1;
  }
}

const line = (id: string, x0: number, x1: number, y: number, t0: number): PenStroke => ({
  id, page: 0, points: Array.from({ length: 10 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 9, y, t: t0 + i * 10, p: 0.5 })),
});
const circle = (id: string, cx: number, cy: number, r: number, t0: number): PenStroke => ({
  id, page: 0, points: Array.from({ length: 30 }, (_, i) => ({ x: cx + r * Math.cos((i / 29) * 2 * Math.PI), y: cy + r * 0.5 * Math.sin((i / 29) * 2 * Math.PI), t: t0 + i * 10, p: 0.5 })),
});

describe('clusterStrokes (process 1 tool compose)', () => {
  it('groups nearby strokes and separates distant ones', () => {
    const cs = clusterStrokes([line('a', 0.1, 0.3, 0.12, 0), line('b', 0.1, 0.3, 0.125, 5000), line('c', 0.5, 0.7, 0.6, 10000)]);
    expect(cs).toHaveLength(2);
    expect(cs.find((c) => c.strokeIds.includes('a'))!.strokeIds.sort()).toEqual(['a', 'b']);
  });
  it('groups strokes drawn in quick succession within the temporal radius', () => {
    const cs = clusterStrokes([line('a', 0.1, 0.2, 0.2, 0), line('b', 0.25, 0.3, 0.28, 300)]);
    expect(cs).toHaveLength(1);
  });
});

describe('classifyStroke (process 2 tool assign)', () => {
  const alot = words.find((w) => w.text === 'alot')!;
  it('detects underline, strikethrough and circle', () => {
    expect(classifyStroke(line('u', alot.x, alot.x + 0.06, alot.y + alot.h * 1.05, 0), words, 1.41)).toBe('underline');
    expect(classifyStroke(line('s', alot.x, alot.x + 0.06, alot.y + alot.h * 0.5, 0), words, 1.41)).toBe('strikethrough');
    expect(classifyStroke(circle('o', alot.x + alot.w / 2, alot.y + alot.h / 2, 0.04, 0), words, 1.41)).toBe('circle');
  });
  it('detects a margin mark', () => {
    const s: PenStroke = { id: 'm', page: 0, points: [0, 1, 2, 3, 4, 5].map((i) => ({ x: 0.93 + (i % 2) * 0.02, y: 0.1 + i * 0.004, t: i, p: 0.5 })) };
    expect(classifyStroke(s, words, 1.41)).toBe('margin_mark');
  });
});

describe('extractAnnotatedText (process 2 tool extract)', () => {
  it('finds marked word and sentence', () => {
    const alot = words.find((w) => w.text === 'alot')!;
    const [cluster] = clusterStrokes([line('u', alot.x, alot.x + alot.w, alot.y + alot.h + 0.002, 0)]);
    const at = extractAnnotatedText(cluster, words, text);
    expect(at.marked).toContain('alot');
    expect(at.context).toBe('Students check their phones alot during class.');
  });
  it('sentenceAround', () => {
    const i = text.indexOf('spend');
    expect(sentenceAround(text, i, i + 5)).toBe('Teachers spend alot of time on this.');
  });
});

describe('locateAnnotations (process 3 tool match)', () => {
  it('exact match with target words', () => {
    const r = locateAnnotations([{ sentence: 'Teachers spend alot of time on this.', target_words: 'alot', feedback: 'a lot' }], words,
      { purpose: 'p', sourceClusterId: 'c', excludeWordIndices: [], idPrefix: 'j' });
    expect(r.located).toHaveLength(1);
    expect(r.located[0].match).toBe('exact');
    expect(r.located[0].highlightWordIndices.map((i) => words[i].text)).toEqual(['alot']);
  });
  it('fuzzy match tolerates small differences, rejects unrelated', () => {
    const doc = words.map((w) => norm(w.text));
    expect(findSpan(doc, 'Teachers spend a lot of time on this'.split(' ').map(norm))?.exact).toBe(false);
    const r = locateAnnotations([{ sentence: 'Cats are wonderful animals indeed.', feedback: 'x' }], words,
      { purpose: 'p', sourceClusterId: 'c', excludeWordIndices: [], idPrefix: 'j' });
    expect(r.notFound).toHaveLength(1);
  });
  it('skips the reviewer’s own passage', () => {
    const r = locateAnnotations([{ sentence: 'Students check their phones alot during class.', feedback: 'x' }], words,
      { purpose: 'p', sourceClusterId: 'c', excludeWordIndices: [4], idPrefix: 'j' });
    expect(r.located).toHaveLength(0);
  });
});

describe('highlights, rating, replies, scrollbar (processes 3–6)', () => {
  const { located } = locateAnnotations([{ sentence: 'Teachers spend alot of time on this.', feedback: 'f' }], words,
    { purpose: 'p', sourceClusterId: 'c', excludeWordIndices: [], idPrefix: 'j' });
  it('rating recolours or removes', () => {
    expect(toHighlight(applyRating(located, located[0].id, 'accept')[0], words).color).toBe('accept');
    expect(applyRating(located, located[0].id, 'reject')).toHaveLength(0);
  });
  it('reply composes a thread', () => {
    expect(addReply(located, located[0].id, 'thanks')[0].replies[0].text).toBe('thanks');
  });
  it('scroll markers', () => {
    const m = buildScrollMarkers([], located, [toHighlight(located[0], words)], 1);
    expect(m[0].kind).toBe('assistant');
  });
});

describe('validation of generative outputs', () => {
  it('purpose_options must be four distinct strings', () => {
    expect(validateOptions(['a', 'b', 'c', 'd'])).toHaveLength(4);
    expect(validateOptions(['a', 'a', 'c', 'd'])).toBeNull();
    expect(validateOptions('x')).toBeNull();
  });
  it('suggested_annotations are cleaned', () => {
    expect(validateSuggestions([{ sentence: 'Hello there.', feedback: 'x' }, { sentence: '', feedback: 'y' }, 3])).toHaveLength(1);
  });
  it('matchHistory ranks by stroke type and text', () => {
    const h = [
      { id: '1', strokeTypes: ['circle' as const], annotatedText: 'alot of time', purpose: 'Spelling', createdAt: '' },
      { id: '2', strokeTypes: ['bracket' as const], annotatedText: 'whole paragraph', purpose: 'Structure', createdAt: '' },
    ];
    expect(matchHistory(h, ['circle'], 'they use alot')[0].purpose).toBe('Spelling');
  });
});
