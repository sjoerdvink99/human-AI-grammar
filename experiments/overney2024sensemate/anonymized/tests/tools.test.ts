import { describe, expect, it } from 'vitest';
import {
  assignAppliedCode,
  composeExcerpt,
  composeRelatedPassages,
  composeSegment,
  composeSuggestions,
  extractCodeEntry,
  locateSpan,
  translatePhraseMap,
} from '../server/tools.ts';
import { seedCodebook, seedDocuments } from '../data/seed.ts';
import { splitSentences } from '../shared/types.ts';

const doc = seedDocuments[0];

describe('tools', () => {
  it('extractCodeEntry returns definition and example (process 2)', () => {
    const r = extractCodeEntry(seedCodebook, 'isolation');
    expect(r.codeDefinition).toMatch(/loneliness/);
    expect(r.codeExample).toMatch(/video calls/);
    expect(() => extractCodeEntry(seedCodebook, 'nope')).toThrow();
  });

  it('locateSpan tolerates whitespace and case', () => {
    const s = locateSpan(doc.text, 'i  barely know the people');
    expect(s).not.toBeNull();
    expect(doc.text.slice(s!.start, s!.end)).toBe('I barely know the people');
  });

  it('composeSuggestions validates spans, codes and confidences (process 3)', () => {
    const out = composeSuggestions(
      doc,
      seedCodebook,
      ['I barely know the people who joined after me', 'not in the document', 'I do sleep better', 'I do sleep better'],
      ['isolation', 'isolation', 'madeup', 'wellbeing'],
      [0.9, 0.5, 0.5, 85],
    );
    expect(out.map((s) => s.codeId)).toEqual(['isolation', 'wellbeing']);
    expect(out[1].confidence).toBeCloseTo(0.85);
    for (const s of out) expect(doc.text.slice(s.start, s.end)).toBe(s.text);
  });

  it('assignAppliedCode follows the verdict (process 5)', () => {
    const [s] = composeSuggestions(doc, seedCodebook, ['I do sleep better'], ['wellbeing'], [0.7]);
    expect(assignAppliedCode(s, 'accept')).toBe('wellbeing');
    expect(assignAppliedCode(s, 'reject')).toBe('none');
  });

  it('translatePhraseMap marks every occurrence (process 6)', () => {
    const start = doc.text.indexOf('the');
    const svg = translatePhraseMap(doc, { text: 'the', start, end: start + 3 });
    const count = doc.text.toLowerCase().split('the').length - 1;
    expect(svg.match(/<title>/g)!.length).toBe(count);
    expect(svg).toContain('#2f5fd0');
  });

  it('composeExcerpt takes text from the document (process 7)', () => {
    const e = composeExcerpt(doc, { text: 'ignored', start: 0, end: 10 });
    expect(e.text).toBe(doc.text.slice(0, 10));
  });

  it('composeRelatedPassages excludes the quote itself (process 8)', () => {
    const [s] = composeSuggestions(doc, seedCodebook, ['A quick question to another team can sit unanswered for a whole afternoon'], ['communication'], [0.8]);
    const rel = composeRelatedPassages(doc, seedCodebook, s, 'accept');
    expect(rel.length).toBeGreaterThan(0);
    for (const p of rel) expect(p.end <= s.start || p.start >= s.end).toBe(true);
  });

  it('composeSegment enforces the codebook (process 9)', () => {
    expect(() => composeSegment(doc, seedCodebook, 'bogus', { text: '', start: 0, end: 5 })).toThrow();
    const seg = composeSegment(doc, seedCodebook, 'autonomy', { text: '', start: 0, end: 5 });
    expect(seg.source).toBe('manual');
  });

  it('splitSentences offsets match text', () => {
    for (const s of splitSentences(doc.text)) expect(doc.text.slice(s.start, s.end)).toBe(s.text);
  });
});
