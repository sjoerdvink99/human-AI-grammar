import { describe, expect, it } from 'vitest';
import { advanceAfterAnswer, assignPlan, planIsStale, selectNextSlot } from '../src/plan';
import { validateQuestion } from '../server/operations';
import { extractJson } from '../server/llm';
import { BOOKS } from '../server/data/books';
import type { Question } from '../src/types';

const qs: Question[] = [
  { id: 'b', page: 3, type: 'feeling', question: 'Q2?', choices: ['x', 'y', 'z'], answer: 'x' },
  { id: 'a', page: 1, type: 'action', question: 'Q1?', choices: ['x', 'y', 'z'], answer: 'y' },
];

describe('plan tools', () => {
  it('assigns slots in page order', () => {
    const p = assignPlan('ai_led', qs);
    expect(p.slots.map((s) => s.questionId)).toEqual(['a', 'b']);
  });
  it('selects next enabled slot and loops on answers', () => {
    const p = assignPlan('ai_led', qs);
    p.slots[0].enabled = false;
    expect(selectNextSlot(p, qs, 0)).toBe(1);
    expect(advanceAfterAnswer(p, qs, 1, { kind: 'again' })).toBe(1);
    expect(advanceAfterAnswer(p, qs, 1, { kind: 'choice' })).toBeNull();
  });
  it('detects stale plans', () => {
    const p = assignPlan('parent_led', qs);
    expect(planIsStale(p, qs)).toBe(false);
    expect(planIsStale(p, [qs[0]])).toBe(true);
  });
});

describe('validation', () => {
  const book = BOOKS[0];
  it('accepts a valid question', () => {
    const q = validateQuestion({ page: 1, type: 'feeling', question: 'How?', choices: ['a', 'b', 'c'], answer: 'a' }, book, ['feeling']);
    expect(q.id).toBeTruthy();
  });
  it('rejects disallowed type, bad page, answer outside choices', () => {
    const base = { page: 1, type: 'feeling', question: 'How?', choices: ['a', 'b', 'c'], answer: 'a' };
    expect(() => validateQuestion({ ...base, type: 'setting' }, book, ['feeling'])).toThrow();
    expect(() => validateQuestion({ ...base, page: 99 }, book, ['feeling'])).toThrow();
    expect(() => validateQuestion({ ...base, answer: 'd' }, book, ['feeling'])).toThrow();
    expect(() => validateQuestion({ ...base, choices: ['a', 'b'] }, book, ['feeling'])).toThrow();
  });
  it('extracts JSON from fenced output', () => {
    expect(extractJson('here:\n```json\n{"types":["a"]}\n```')).toEqual({ types: ['a'] });
  });
});
