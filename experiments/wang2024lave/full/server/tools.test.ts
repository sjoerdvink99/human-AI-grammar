import { describe, expect, it } from 'vitest';
import { VectorStore } from './vectorStore';
import { TimelineStore, clampBounds } from './timeline';
import { validateOrder } from './functions';
import { parseTrimResponse, composeTrimmingPrompt } from './trim';
import { validateFunctionCall, composePlanningPrompt, historyText } from './agent';
import { hashedEmbedding, EMBEDDING_DIM, extractJson } from './llm';
import { PLANNING_PREAMBLE } from './prompts';

describe('embedding (model_4 default) + vector store (tool_2)', () => {
  it('produces 1536-dim unit vectors and ranks related text first', () => {
    const v = hashedEmbedding('A dog running on the beach at sunset');
    expect(v).toHaveLength(EMBEDDING_DIM);
    expect(Math.hypot(...v)).toBeCloseTo(1, 5);
    const store = new VectorStore();
    store.upsert(1, hashedEmbedding('City traffic at night. Cars drive through neon-lit streets.'));
    store.upsert(2, hashedEmbedding('Dog at the beach. A golden retriever runs along the beach chasing waves.'));
    store.upsert(3, hashedEmbedding('Cooking pasta. Hands stir a pot of boiling noodles in a kitchen.'));
    const ranked = store.match(hashedEmbedding('dogs on a beach'));
    expect(ranked[0].id).toBe(2);
    expect(ranked).toHaveLength(3);
    expect(ranked[0].distance).toBeLessThan(ranked[1].distance);
  });
});

describe('timeline (tool_1 modify) and undo', () => {
  it('adds, skips duplicates, reorders, trims, removes, clears and undoes', () => {
    const t = new TimelineStore();
    t.add([{ id: 1, frameCount: 10 }, { id: 2, frameCount: 5 }]);
    t.add([{ id: 2, frameCount: 5 }, { id: 3, frameCount: 8 }]);
    expect(t.current.clips.map((c) => c.videoId)).toEqual([1, 2, 3]);
    t.reorder([3, 1]);
    expect(t.current.clips.map((c) => c.videoId)).toEqual([3, 1, 2]);
    t.setTrim(1, 7, 2, 10);
    expect(t.current.clips.find((c) => c.videoId === 1)).toMatchObject({ startFrame: 2, endFrame: 7 });
    t.remove([3]);
    expect(t.current.clips.map((c) => c.videoId)).toEqual([1, 2]);
    t.undo();
    expect(t.current.clips.map((c) => c.videoId)).toEqual([3, 1, 2]);
    t.clear();
    expect(t.current.clips).toEqual([]);
    t.undo();
    expect(t.current.clips).toHaveLength(3);
  });
  it('clamps bounds', () => {
    expect(clampBounds(-3, 99, 10)).toEqual({ startFrame: 0, endFrame: 9 });
  });
});

describe('storyboard order validation', () => {
  it('drops unknown/duplicate IDs and appends missing ones', () => {
    expect(validateOrder([3, 9, 3, 1], [1, 2, 3])).toEqual([3, 1, 2]);
  });
});

describe('trim response parsing', () => {
  it('validates against the clip frame range', () => {
    expect(parseTrimResponse({ startFrame: 12, endFrame: 4, rationale: ' x ' }, 10)).toEqual({ startFrame: 4, endFrame: 9, rationale: 'x' });
    expect(() => parseTrimResponse({ startFrame: 'a' }, 10)).toThrow();
    expect(composeTrimmingPrompt(['a dog', 'a cat'], 'keep the cat')).toContain('frame 1: a cat');
  });
});

describe('function call validation (model_3 output)', () => {
  it('accepts valid calls and rejects others', () => {
    expect(validateFunctionCall({ name: 'retrieve', arguments: { query: ' beach ' } })).toEqual({ name: 'retrieve', arguments: { query: 'beach' } });
    expect(validateFunctionCall({ name: 'storyboard', arguments: { guidance: '' } })).toEqual({ name: 'storyboard', arguments: {} });
    expect(() => validateFunctionCall({ name: 'retrieve', arguments: {} })).toThrow();
    expect(() => validateFunctionCall({ name: 'delete_all', arguments: {} })).toThrow();
  });
});

describe('planning prompt (tool_1 compose)', () => {
  it('combines preamble, history and command or revision', () => {
    const history = [{ id: 1, kind: 'user' as const, text: 'hello' }];
    const p = composePlanningPrompt(history, { editingCommand: 'make a vlog' });
    expect(p.startsWith(PLANNING_PREAMBLE)).toBe(true);
    expect(p).toContain('User: hello');
    expect(p).toContain('Latest user command: make a vlog');
    const r = composePlanningPrompt(history, { goal: 'g', actionPlan: [{ action: 'a1', context: 'c' }], planRevision: 'shorter' });
    expect(r).toContain('1. a1 (context: c)');
    expect(r).toContain('revision: shorter');
    expect(historyText(history)).toBe('User: hello');
  });
});

describe('extractJson', () => {
  it('reads fenced JSON', () => expect(extractJson('x ```json\n{"a":1}\n``` y')).toEqual({ a: 1 }));
});
