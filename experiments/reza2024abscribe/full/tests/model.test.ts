import { describe, expect, it } from 'vitest';
import {
  acceptDraft, activeVariation, addDraftCandidate, addModifier, addVariation, chooseVariation, cloneVariation,
  contextAround, createVariationSet, discardDraft, editVariation, plainText, startDraft, textRange, updateModifier,
  type AppState,
} from '../src/model';
import { cleanLabel, cleanText } from '../server/prompts';

const fresh = (text = 'The cat sat on the mat.'): AppState => ({
  doc: [{ kind: 'text', text }], sets: {}, drafts: {}, modifiers: [],
});

describe('process 1 & 2: draft and insert', () => {
  it('replaces the @ai instruction with a draft, keeps rounds, inserts on accept', () => {
    const s = fresh('Intro. @ai write a closing line');
    const d = startDraft(s, 0, 7, s.doc[0].kind === 'text' ? s.doc[0].text.length : 0, 'write a closing line');
    expect(s.doc.map((x) => x.kind)).toEqual(['text', 'draft']);
    addDraftCandidate(d, d.prompt, 'First.');
    d.prompt = 'write a funny closing line';
    addDraftCandidate(d, d.prompt, 'Second!');
    expect(d.candidates).toHaveLength(2);
    d.index = 0;
    acceptDraft(s, d.id);
    expect(plainText(s)).toBe('Intro. First.');
    expect(s.drafts).toEqual({});
  });

  it('discard leaves the document unchanged', () => {
    const s = fresh('A @ai x B');
    const d = startDraft(s, 0, 2, 7, 'x');
    discardDraft(s, d.id);
    expect(plainText(s)).toBe('A  B');
  });
});

describe('process 3 & 4: variations', () => {
  it('creates a set preserving the original, clones, edits independently, and chooses', () => {
    const s = fresh();
    const r = textRange(s.doc, 4, 7)!;
    expect(r.text).toBe('cat');
    const set = createVariationSet(s, r.index, r.start, r.end);
    expect(set.variations[0]).toMatchObject({ text: 'cat', source: 'original' });
    const c = cloneVariation(s, set.id);
    editVariation(s, set.id, c.id, 'dog');
    expect(set.variations.map((v) => v.text)).toEqual(['cat', 'dog']);
    expect(plainText(s)).toBe('The cat sat on the mat.');
    chooseVariation(s, set.id, c.id);
    expect(plainText(s)).toBe('The dog sat on the mat.');
    expect(contextAround(s, (x) => x.kind === 'var')).toEqual({ before: 'The ', after: ' sat on the mat.' });
  });

  it('rejects ranges that cross a variation segment', () => {
    const s = fresh();
    createVariationSet(s, 0, 4, 7);
    expect(textRange(s.doc, 0, 6)).toBeNull();
  });
});

describe('process 5, 6, 7: commands', () => {
  it('adds AI alternatives without replacing or activating them, and edits modifiers', () => {
    const s = fresh();
    const set = createVariationSet(s, 0, 4, 7);
    addVariation(s, set.id, 'feline', 'more formal');
    expect(set.variations).toHaveLength(2);
    expect(activeVariation(set).text).toBe('cat');
    const m = addModifier(s, 'More Formal', 'more formal');
    updateModifier(s, m.id, { label: 'Formal', instruction: 'make it formal' });
    expect(s.modifiers[0]).toMatchObject({ label: 'Formal', instruction: 'make it formal' });
    expect(() => updateModifier(s, m.id, { label: ' ' })).toThrow();
  });
});

describe('output validation', () => {
  it('cleans text and labels', () => {
    expect(cleanText('"Hello there."')).toBe('Hello there.');
    expect(() => cleanText('  ')).toThrow();
    expect(cleanLabel('"make it much more formal and polite please".', 'x')).toBe('Make it much more');
    expect(cleanLabel('', 'shorten the sentence a lot')).toBe('Shorten the sentence');
  });
});
