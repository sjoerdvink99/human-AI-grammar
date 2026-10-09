import { describe, expect, it } from 'vitest';
import { matchDocuments, search } from '../server/docs';
import { executeSpec } from '../server/execute';
import { composeHistory } from '../server/history';
import { normalizeSpec } from '../server/model';

describe('tool_1 match', () => {
  it('retrieves relevant documentation passages', () => {
    expect(search('sort bars descending by value')[0].entry.id).toBe('sort');
    expect(search('parse date strings for temporal axis').map((r) => r.entry.id)).toContain('timeunit');
  });
  it('deduplicates across plans and records the matching plan', () => {
    const docs = matchDocuments(['sort bars descending', 'sort order of bars']);
    const ids = docs.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(docs[0].plan).toBeTruthy();
  });
});

describe('tool_2 execute', () => {
  it('renders a valid spec to SVG', async () => {
    const r = await executeSpec(
      JSON.stringify({ data: { values: [{ a: 'A', b: 1 }] }, mark: 'bar', encoding: { x: { field: 'a', type: 'nominal' }, y: { field: 'b', type: 'quantitative' } } }),
    );
    expect(r.ok).toBe(true);
    expect(r.svg).toContain('<svg');
  });
  it('returns compiler feedback for invalid specs', async () => {
    const bad = await executeSpec('{"mark": "bar", "encoding": {"x": {"field": "a", "type": "quantitativ"}}}');
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(' ')).toMatch(/type/i);
    const parse = await executeSpec('{ not json');
    expect(parse.errors[0]).toMatch(/JSON/);
  });
});

describe('tool_3 compose', () => {
  it('starts and then extends the historical context', () => {
    const h1 = composeHistory({ history: null, question: 'q', intent: 'i', spec: '{}', feedbackIntent: 'make bars red' });
    expect(h1.rounds).toHaveLength(1);
    const h2 = composeHistory({ history: h1, question: 'ignored', intent: 'ignored', spec: '{"a":1}', feedbackIntent: 'add title' });
    expect(h2.question).toBe('q');
    expect(h2.rounds.map((r) => r.round)).toEqual([1, 2]);
  });
});

describe('spec validation', () => {
  it('accepts JSON objects and strips fences', () => {
    expect(normalizeSpec('```json\n{"mark":"bar"}\n```')).toContain('"mark"');
    expect(normalizeSpec('[1,2]')).toBeNull();
    expect(normalizeSpec('nope')).toBeNull();
  });
});
