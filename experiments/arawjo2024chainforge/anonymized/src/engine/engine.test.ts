import { describe, expect, it } from 'vitest';
import { extractVars, fillTemplate } from './template';
import { expandChatNode, expandPromptNode, requestText, toRecords } from './expand';
import { simpleEvaluate, attachEval } from './evaluate';
import { splitText } from './split';
import { parseCsv, recordsToTable, tableToCsv } from './table';
import { stats } from './group';
import type { GraphState } from './graph';
import { runJavaScript } from '../../server/execute';
import { validateExtract, validateScore } from '../../server/prompts';

const settings = { models: ['haiku', 'sonnet'], n: 2, system: '' };

function g(extra: Partial<GraphState> = {}): GraphState {
  return {
    nodes: [
      { id: 'tf', type: 'textfields', data: { fields: ['cat', 'dog', ''] } },
      { id: 'tab', type: 'tabular', data: { columns: ['q', 'expected'], rows: [['2+2', '4'], ['3+3', '6']] } },
      { id: 'p', type: 'prompt', data: { template: 'About {animal}: {q}', settings } },
    ],
    edges: [
      { source: 'tf', target: 'p', targetHandle: 'animal' },
      { source: 'tab', target: 'p', targetHandle: 'q' },
    ],
    records: {},
    evalRuns: {},
    ...extra,
  };
}

describe('template', () => {
  it('extracts and fills vars and metavars', () => {
    expect(extractVars('a {x} {y} {x} {#m} \\{z}')).toEqual(['x', 'y']);
    expect(fillTemplate('{x} {#m} \\{x}', { x: '1' }, { m: '2' })).toBe('1 2 {x}');
  });
});

describe('tool compose: graph → requests (r4 → r5)', () => {
  it('takes the cartesian product of sources × models × samples', () => {
    const e = expandPromptNode(g(), 'p');
    expect(e.errors).toEqual([]);
    expect(e.filled.length).toBe(4); // 2 animals × 2 rows
    expect(e.requests.length).toBe(16); // × 2 models × 2 samples
    const r = e.requests[0];
    expect(r.prompt).toBe('About cat: 2+2');
    expect(r.metavars.expected).toBe('4');
  });
  it('reports unconnected variables', () => {
    const gs = g();
    gs.edges = [];
    expect(expandPromptNode(gs, 'p').errors[0]).toMatch(/not connected/);
  });
  it('chains prompts on upstream responses (P11)', () => {
    const gs = g();
    gs.nodes.push({ id: 'p2', type: 'prompt', data: { template: 'Summarise: {prev}', settings: { models: ['haiku'], n: 1, system: '' } } });
    gs.edges.push({ source: 'p', target: 'p2', targetHandle: 'prev' });
    gs.records.p = toRecords('p', expandPromptNode(gs, 'p').requests.slice(0, 2), [{ text: 'A' }, { error: 'x' }]);
    const e = expandPromptNode(gs, 'p2');
    expect(e.requests.map((r) => r.prompt)).toEqual(['Summarise: A']);
    expect(e.requests[0].vars.animal).toBe('cat');
  });
  it('splits responses before prompting (P12)', () => {
    const gs = g();
    gs.nodes.push({ id: 's', type: 'split', data: { spec: { mode: 'list_items', pattern: '' } } });
    gs.nodes.push({ id: 'p3', type: 'prompt', data: { template: 'Explain {item}', settings: { models: ['haiku'], n: 1, system: '' } } });
    gs.edges.push({ source: 'p', target: 's', targetHandle: 'in' }, { source: 's', target: 'p3', targetHandle: 'item' });
    gs.records.p = toRecords('p', expandPromptNode(gs, 'p').requests.slice(0, 1), [{ text: 'List:\n- one\n- two' }]);
    expect(expandPromptNode(gs, 'p3').requests.map((r) => r.prompt)).toEqual(['Explain one', 'Explain two']);
  });
  it('chat turn attaches history (P3)', () => {
    const gs = g();
    gs.nodes.push({
      id: 'c',
      type: 'chat',
      data: { template: 'And {animal}?', history: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }], settings: { models: ['haiku'], n: 1, system: '' } },
    });
    gs.edges.push({ source: 'tf', target: 'c', targetHandle: 'animal' });
    const e = expandChatNode(gs, 'c');
    expect(e.filled).toEqual(['And cat?', 'And dog?']);
    expect(requestText(e.requests[0])).toContain('User: Hi');
    expect(requestText(e.requests[0])).toMatch(/User: And cat\?$/);
  });
});

describe('tool evaluate (r17/r34 → r22/r35)', () => {
  const rec = toRecords('p', expandPromptNode(g(), 'p').requests.slice(0, 1), [{ text: 'The answer is 4.' }])[0];
  it('compares against a metavariable column', () => {
    expect(simpleEvaluate({ operator: 'contains', value: '{#expected}', caseSensitive: false, negate: false }, rec).value).toBe('pass');
    expect(simpleEvaluate({ operator: 'contains', value: '{#expected}', caseSensitive: false, negate: true }, rec).value).toBe('fail');
    expect(simpleEvaluate({ operator: 'regex', value: '\\d+\\.$', caseSensitive: false, negate: false }, rec).value).toBe('pass');
    expect(simpleEvaluate({ operator: 'starts_with', value: 'the', caseSensitive: true, negate: false }, rec).value).toBe('fail');
  });
  it('computes group stats', () => {
    const ev = attachEval([rec, { ...rec, id: 'b' }], [{ value: 'pass' }, { value: 'fail' }], 'categorical', 'e');
    expect(stats(ev, '$model')[0].passRate).toBe(0.5);
  });
});

describe('tool execute (r25 → r26)', () => {
  it('runs JS evaluate() and coerces booleans', () => {
    const items = [{ text: 'a b c', prompt: '', vars: {}, metavars: {}, model: 'haiku' }];
    expect(runJavaScript('function evaluate(r){return r.text.split(" ").length}', items)[0].value).toBe(3);
    expect(runJavaScript('function evaluate(r){return true}', items)[0].value).toBe(1);
    expect(runJavaScript('function evaluate(r){return "x"}', items)[0].error).toMatch(/not a number/);
    expect(runJavaScript('while(true){}', items)[0].error).toBeTruthy();
  });
});

describe('model_2 output validation', () => {
  it('rejects out-of-range scores and non-numbers', () => {
    expect(validateScore({ score: 7, explanation: 'ok' }, 1, 10).score).toBe(7);
    expect(validateScore({ score: 11 }, 1, 10).score).toBeNull();
    expect(validateExtract({ value: '3' }).value).toBe(3);
    expect(validateExtract({ value: 'many' }).value).toBeNull();
  });
});

describe('split, table, csv', () => {
  it('splits text', () => {
    expect(splitText('1. a\n2) b\nnope\n* c', { mode: 'list_items', pattern: '' })).toEqual(['a', 'b', 'c']);
    expect(splitText('x\n```js\ncode\n```', { mode: 'code_blocks', pattern: '' })).toEqual(['code']);
  });
  it('round-trips CSV and builds the response table (r71)', () => {
    const t = parseCsv('a,b\n"x, y","he said ""hi"""\n');
    expect(t).toEqual({ columns: ['a', 'b'], rows: [['x, y', 'he said "hi"']] });
    expect(parseCsv(tableToCsv(t))).toEqual(t);
    const rec = toRecords('p', expandPromptNode(g(), 'p').requests.slice(0, 1), [{ text: 'R' }]);
    const table = recordsToTable(rec);
    expect(table.columns).toContain('response');
    expect(table.columns).toContain('#expected');
  });
});
