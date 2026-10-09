import { describe, it, expect } from 'vitest';
import { instantiate, sanitizeWidgets, placeholdersIn } from '../src/lib/widgets';
import { extractLiterals, applyLiterals } from '../src/lib/literals';
import { combineSpecs } from '../src/lib/combine';
import { validateSpec } from '../src/lib/spec';
import { extractJson } from '../server/model';

const scatter = JSON.stringify({
  $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
  data: { url: 'data/cars.json' },
  mark: { type: 'point', size: 40, color: '#ff0000' },
  encoding: { x: { field: 'Horsepower', type: 'quantitative' }, y: { field: 'Miles_per_Gallon', type: 'quantitative' } },
});
const bars = JSON.stringify({
  data: { url: 'data/cars.json' },
  mark: 'bar',
  encoding: { x: { field: 'Origin', type: 'nominal' }, y: { aggregate: 'count', type: 'quantitative' } },
});

describe('widgets (P4/P5)', () => {
  it('instantiates typed placeholders and inline placeholders', () => {
    const t = JSON.stringify({ mark: { type: 'point', size: '{{size}}' }, title: 'Cars by {{field}}', encoding: { x: { field: '{{field}}', type: 'quantitative' } } });
    expect(placeholdersIn(t).sort()).toEqual(['field', 'size']);
    const out = JSON.parse(instantiate(t, { size: 80, field: 'Horsepower' }));
    expect(out.mark.size).toBe(80);
    expect(out.title).toBe('Cars by Horsepower');
    expect(out.encoding.x.field).toBe('Horsepower');
  });
  it('validates model widget output', () => {
    const w = sanitizeWidgets({ widgets: [{ name: 'size', kind: 'slider', default: '50', min: 10, max: 200 }, { name: 'bad name', kind: 'slider' }, { name: 'f', kind: 'select', options: [] }] });
    expect(w).toHaveLength(1);
    expect(w[0].default).toBe(50);
    expect(() => sanitizeWidgets({ widgets: [] })).toThrow();
  });
});

describe('literals (P6/P7)', () => {
  it('extracts tweakable literals but not data or fields', () => {
    const lits = extractLiterals(scatter);
    const keys = lits.map((l) => l.key);
    expect(keys).toContain('mark.size');
    expect(keys).toContain('mark.color');
    expect(keys).toContain('mark.type');
    expect(keys).not.toContain('data.url');
    expect(keys).not.toContain('encoding.x.field');
    expect(lits.find((l) => l.key === 'mark.color')!.type).toBe('color');
    expect(lits.find((l) => l.key === 'encoding.x.type')!.type).toBe('enum');
  });
  it('applies overrides', () => {
    const out = JSON.parse(applyLiterals(scatter, { 'mark.size': 99, 'mark.type': 'circle' }));
    expect(out.mark.size).toBe(99);
    expect(out.mark.type).toBe('circle');
  });
});

describe('combine (P8)', () => {
  it('hconcat / vconcat / layer produce valid Vega-Lite', () => {
    for (const op of ['hconcat', 'vconcat'] as const) validateSpec(combineSpecs([scatter, bars], op));
    validateSpec(combineSpecs([scatter, scatter], 'layer'));
  });
  it('refuses to layer concatenated charts', () => {
    const cc = combineSpecs([scatter, bars], 'hconcat');
    expect(() => combineSpecs([cc, bars], 'layer')).toThrow(/hconcat or vconcat/);
  });
});

describe('model output parsing', () => {
  it('extracts JSON from fenced or chatty replies', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"suggestions":["x"]} hope that helps')).toEqual({ suggestions: ['x'] });
  });
});
