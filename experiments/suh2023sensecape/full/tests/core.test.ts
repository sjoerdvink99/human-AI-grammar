import { describe, expect, it } from 'vitest';
import * as V from '../server/validate';
import * as P from '../server/prompts';
import { displayedText, effectiveLevel, levelForZoom } from '../src/semantic';
import { descendants, rootOf, roots } from '../src/hierarchy';
import { useStore } from '../src/store';
import type { Turn } from '../src/types';

describe('validation of generative outputs', () => {
  it('requires exactly 25 questions', () => {
    const qs = Array.from({ length: 27 }, (_, i) => `Question ${i}`);
    expect(V.validateQuestions({ questions: qs })).toHaveLength(25);
    expect(V.validateQuestions({ questions: qs })[0]).toBe('Question 0?');
    expect(() => V.validateQuestions({ questions: qs.slice(0, 10) })).toThrow(V.ValidationError);
  });
  it('keeps subtopics short and distinct', () => {
    const out = V.validateSubtopics({
      subtopics: ['1. Dark matter', 'dark matter', 'Cosmic inflation', 'This is a whole long sentence that is not a term at all', 'Exoplanets'],
    });
    expect(out).toEqual(['Dark matter', 'Cosmic inflation', 'Exoplanets']);
  });
  it('requires one line summary per paragraph', () => {
    expect(() => V.validateLineSummaries({ line_summaries: ['a'] }, 2)).toThrow();
    expect(V.validateLineSummaries({ line_summaries: ['a', 'b'] }, 2)).toEqual(['a', 'b']);
  });
});

describe('prompt composition', () => {
  it('uses node text directly as prompt and prefixes explanation', () => {
    expect(P.composePrompt('  What is entropy? ')).toBe('What is entropy?');
    expect(P.composeExplanationPrompt('entropy')).toBe('Explain the following:\n\nentropy');
  });
  it('numbers paragraphs for line summaries', () => {
    const a = P.composeAbstractionPrompts('One.\n\nTwo.');
    expect(a.paragraphs).toEqual(['One.', 'Two.']);
    expect(a.lineSummaries).toContain('exactly 2 summaries');
  });
});

describe('semantic zoom', () => {
  const turn: Turn = {
    prompt: 'p',
    response: 'A.\n\nB.',
    status: 'done',
    abstractions: { paragraphs: ['A.', 'B.'], lineSummaries: ['a', 'b'], summary: 'S', keywords: ['k'] },
  };
  it('maps zoom to levels', () => {
    expect(levelForZoom(1)).toBe('full');
    expect(levelForZoom(0.7)).toBe('lines');
    expect(levelForZoom(0.5)).toBe('summary');
    expect(levelForZoom(0.2)).toBe('keywords');
  });
  it('manual level overrides zoom', () => {
    expect(effectiveLevel('summary', 1.5)).toBe('summary');
    expect(effectiveLevel('auto', 0.2)).toBe('keywords');
  });
  it('extracts displayed text', () => {
    expect(displayedText(turn, 'keywords')).toMatchObject({ keywords: ['k'] });
    expect(displayedText({ ...turn, abstractions: undefined }, 'summary')).toMatchObject({ level: 'full', fallback: true });
  });
});

describe('hierarchy operations', () => {
  it('creates, connects, copies/pastes and prunes', () => {
    const s = useStore.getState();
    const rootId = s.activeCanvasId;
    const child = s.createChildCanvas(rootId, 'Child', true);
    const grand = useStore.getState().createChildCanvas(child, 'Grandchild', true);
    expect(descendants(useStore.getState().canvases, rootId)).toEqual(expect.arrayContaining([rootId, child, grand]));
    const broad = useStore.getState().createBroadTopic(grand, 'Broad');
    expect(rootOf(useStore.getState().canvases, grand)).toBe(broad);
    const indep = useStore.getState().createIndependent('Other');
    expect(roots(useStore.getState().canvases).map((c) => c.id)).toEqual([broad, indep]);
    const common = useStore.getState().connectHierarchies([broad, indep], 'Common');
    expect(roots(useStore.getState().canvases).map((c) => c.id)).toEqual([common]);

    // copy/paste preserves edges
    useStore.getState().addNodes(
      child,
      [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { text: 'A', origin: 'user' } },
        { id: 'b', type: 'text', position: { x: 0, y: 100 }, data: { text: 'B', origin: 'user' } },
      ],
      [{ id: 'e1', source: 'a', target: 'b' }],
    );
    expect(useStore.getState().copy(child, ['a', 'b'])).toBe(2);
    const pasted = useStore.getState().paste(grand, { x: 500, y: 500 });
    const g = useStore.getState().canvases[grand];
    expect(pasted).toHaveLength(2);
    expect(g.edges.some((e) => e.source === pasted[0] && e.target === pasted[1])).toBe(true);

    useStore.getState().deleteBranch(child);
    expect(useStore.getState().canvases[child]).toBeUndefined();
    expect(useStore.getState().canvases[grand]).toBeUndefined();
    expect(useStore.getState().canvases[rootId]).toBeDefined();
  });
});
