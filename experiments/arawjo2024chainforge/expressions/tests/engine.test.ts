import { describe, expect, it } from 'vitest';
import { combine, fillInnerTemplates, fillTemplate, templateVars } from '../src/engine/templates';
import { buildPromptRequests, responsesAsItems, toResponseRecord } from '../src/engine/combine';
import { applyRule, attachEval, matchGroundTruth } from '../src/engine/evaluate';
import { extractChatHistory } from '../src/engine/chat';
import { toTable } from '../src/engine/export';
import { plotRows } from '../src/engine/plot';
import { executeEvaluationCode } from '../server/execute';
import { parseNumberJson } from '../server/prompts';
import type { FlowItem } from '../src/types';

const items = (...xs: string[]): FlowItem[] => xs.map((text) => ({ text, vars: {}, metavars: {} }));
const settings = { models: ['haiku' as const, 'sonnet' as const], n: 2, systemPrompt: '' };

describe('templates', () => {
  it('finds vars but not metavars', () => {
    expect(templateVars('Hi {a} {b} {#c} {a}')).toEqual(['a', 'b']);
    expect(fillTemplate('{a} / {#m}', { a: 'x' }, { m: 'y' })).toBe('x / y');
  });
  it('crosses independent inputs', () => {
    expect(combine(['a', 'b'], { a: items('1', '2'), b: items('x', 'y', 'z') })).toHaveLength(6);
  });
  it('zips variables from the same table row', () => {
    const row = (t: string, i: number) => ({ text: t, vars: {}, metavars: { q: `q${i}`, a: `a${i}` }, row: { table: 'T', index: i } });
    const c = combine(['q', 'a'], { q: [row('q0', 0), row('q1', 1)], a: [row('a0', 0), row('a1', 1)] });
    expect(c.map((x) => x.vars)).toEqual([{ q: 'q0', a: 'a0' }, { q: 'q1', a: 'a1' }]);
  });
  it('instantiates nested inner templates (process 3)', () => {
    const out = fillInnerTemplates(['About {x}', 'plain'], { x: items('cats', 'dogs') });
    expect(out.map((o) => o.text)).toEqual(['About cats', 'About dogs', 'plain']);
    expect(out[0].vars).toEqual({ x: 'cats' });
  });
});

describe('requests and responses', () => {
  it('builds prompts × models × samples', () => {
    const reqs = buildPromptRequests('Say {w}', { w: items('a', 'b') }, settings);
    expect(reqs).toHaveLength(8);
    expect(reqs[0].prompt).toBe('Say a');
  });
  it('errors on a missing input', () => {
    expect(() => buildPromptRequests('{x}', {}, settings)).toThrow(/x/);
  });
  it('chained responses carry variables (process 11)', () => {
    const [req] = buildPromptRequests('Say {w}', { w: items('a') }, { ...settings, models: ['haiku'], n: 1 });
    const r = toResponseRecord('p', req, 'A!');
    const [item] = responsesAsItems([r]);
    const [down] = buildPromptRequests('Summarise {t}', { t: [item] }, { ...settings, models: ['haiku'], n: 1 });
    expect(down.vars).toEqual({ w: 'a', t: 'A!' });
    expect(extractChatHistory(r)).toEqual([{ role: 'user', content: 'Say a' }, { role: 'assistant', content: 'A!' }]);
  });
});

describe('evaluation', () => {
  const [req] = buildPromptRequests('{q}', { q: [{ text: 'Q', vars: {}, metavars: { answer: 'Canberra' } }] }, { ...settings, models: ['haiku'], n: 1 });
  const r = toResponseRecord('p', req, 'It is canberra.');
  it('rules', () => {
    expect(applyRule({ operator: 'contains', value: '{#answer}', caseSensitive: false }, r)).toBe(true);
    expect(applyRule({ operator: 'contains', value: '{#answer}', caseSensitive: true }, r)).toBe(false);
    expect(applyRule({ operator: 'regex', value: '^it', caseSensitive: false }, r)).toBe(true);
  });
  it('ground truth', () => {
    expect(matchGroundTruth({ column: 'answer', operator: 'contains', normalize: true }, r)).toBe(true);
    expect(matchGroundTruth({ column: 'nope', operator: 'contains', normalize: true }, r)).toBe(null);
  });
  it('attaches, plots and exports', () => {
    const ev = attachEval([r, { ...r, id: 'x', model: 'sonnet', text: 'Sydney' }], 'e1', 'Rule', 'categorical', [true, false]);
    const rows = plotRows(ev, 'e1', 'model', '');
    expect(rows.map((x) => [x.group, x.values])).toEqual([['haiku', [1]], ['sonnet', [0]]]);
    const t = toTable(ev);
    expect(t.columns).toContain('eval:Rule');
    expect(t.rows[1]).toContain('false');
  });
  it('executes code in a sandbox (process 5)', () => {
    const res = executeEvaluationCode('function evaluate(r){ return r.text.length }', [{ text: 'abc', prompt: '', model: 'haiku', vars: {}, metavars: {} }]);
    expect(res.scores).toEqual([3]);
    const bad = executeEvaluationCode('function evaluate(r){ while(true){} }', [{ text: 'a', prompt: '', model: 'haiku', vars: {}, metavars: {} }]);
    expect(bad.scores).toEqual([null]);
  });
  it('validates scorer output', () => {
    expect(parseNumberJson('{"score": 7, "reason": "ok"}', 'score', 1, 10)).toBe(7);
    expect(parseNumberJson('{"score": 70}', 'score', 1, 10)).toBe(null);
    expect(parseNumberJson('Value: 12.5 euros', 'value')).toBe(12.5);
  });
});
