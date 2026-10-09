import { describe, expect, it } from 'vitest';
import { assignErrorTags, executeCondition, parseCsv } from '../src/tools';
import { validateOutputs } from '../server/evaluate';
import { extractJson } from '../server/provider';
import type { ModelData, Prototype, Table } from '../src/types';

const data: ModelData = {
  version: 1, modelId: 'sentiment', columns: ['id', 'name', 'sentiment', 'confidence'], outputColumns: ['sentiment', 'confidence'],
  rows: [
    { id: 'a', name: 'A', sentiment: 'positive', confidence: 0.9 },
    { id: 'b', name: 'B', sentiment: 'neutral', confidence: 0.4 },
  ],
  rowErrors: {},
};
const proto: Prototype = {
  width: 320, height: 480,
  components: [{ id: 'c', kind: 'badge', x: 0, y: 0, w: 40, h: 20, fontSize: 12, color: '#000', background: '#fff', binding: { type: 'field', field: 'sentiment' }, hideWhenEmpty: false }],
};
const desired: Table = { columns: ['id', 'name', 'sentiment'], rows: [{ id: 'a', name: 'A', sentiment: 'positive' }, { id: 'b', name: 'B', sentiment: 'negative' }] };

describe('tool assign (error_tags)', () => {
  it('tags mismatches, low confidence and overflow', () => {
    const tags = assignErrorTags(data, proto, desired);
    expect(tags.filter((t) => t.tag === 'mismatch').map((t) => t.rowId)).toEqual(['b']);
    expect(tags.filter((t) => t.tag === 'low_confidence').map((t) => t.rowId)).toEqual(['b']);
    expect(tags.some((t) => t.tag === 'overflow')).toBe(true);
  });
});

describe('tool execute (condition -> model_data_2)', () => {
  it('creates a new version without mutating the old one', () => {
    const { data: d2, affected } = executeCondition(data, { field: 'confidence', op: '<', value: '0.6', action: 'set', target: 'notice', newValue: 'Not sure' }, []);
    expect(affected).toEqual(['b']);
    expect(d2.version).toBe(2);
    expect(d2.rows[1].notice).toBe('Not sure');
    expect(d2.rows[0].notice).toBe('');
    expect(data.rows[1].notice).toBeUndefined();
    expect(d2.outputColumns).toContain('notice');
  });
  it('supports has-tag conditions and clear', () => {
    const tags = assignErrorTags(data, proto, desired);
    const { data: d2 } = executeCondition(data, { field: '', op: 'has tag', value: 'mismatch', action: 'clear', target: 'sentiment', newValue: '' }, tags);
    expect(d2.rows.map((r) => r.sentiment)).toEqual(['positive', '']);
  });
});

describe('model output validation', () => {
  it('enforces enum values and clamps numbers', () => {
    const { outputs, problems } = validateOutputs(
      [{ name: 'sentiment', type: 'enum', values: ['positive', 'negative'], description: '' }, { name: 'confidence', type: 'number', description: '' }],
      { sentiment: 'Mixed', confidence: 1.7 },
    );
    expect(outputs).toEqual({ sentiment: '', confidence: 1 });
    expect(problems.length).toBe(1);
  });
  it('extracts JSON from fenced text', () => {
    expect(extractJson('here:\n```json\n[{"id":"a"}]\n```')).toEqual([{ id: 'a' }]);
  });
});

describe('csv', () => {
  it('parses quoted fields and assigns ids', () => {
    const t = parseCsv('name,review\nAna,"Good, really"\n');
    expect(t.columns).toEqual(['id', 'name', 'review']);
    expect(t.rows[0]).toEqual({ id: 'p1', name: 'Ana', review: 'Good, really' });
  });
});
