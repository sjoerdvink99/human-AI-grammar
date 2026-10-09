import { describe, expect, it } from 'vitest';
import { profileDataset } from '../server/tools/profile';
import { validateSpec, extractEditContext } from '../server/tools/validate';
import { sanitizeWidgets } from '../server/tools/sanitize';
import { runHandler } from '../server/tools/sandbox';

const data = {
  name: 't',
  columns: ['region', 'units', 'date'],
  rows: [
    { region: 'N', units: 5, date: '2024-01-01' },
    { region: 'S', units: 10, date: '2024-02-01' },
  ],
};

describe('tool_1 profile', () => {
  it('detects types', () => {
    const p = profileDataset(data);
    expect(p.fields.map((f) => f.type)).toEqual(['nominal', 'quantitative', 'temporal']);
  });
});

describe('tool_2 validate', () => {
  it('accepts a valid spec', () => {
    const v = validateSpec({ mark: 'bar', encoding: { x: { field: 'region', type: 'nominal' }, y: { field: 'units', type: 'quantitative' } } }, data.columns);
    expect(v).toMatchObject({ valid: true });
  });
  it('rejects unknown fields and bad marks', () => {
    const v = validateSpec({ mark: 'bars', encoding: { x: { field: 'nope', type: 'nominal' } } }, data.columns);
    expect(v.valid).toBe(false);
    expect(v.errors.join(' ')).toMatch(/nope/);
  });
  it('allows fields derived by transforms', () => {
    const v = validateSpec({ transform: [{ calculate: 'datum.units*2', as: 'double' }], mark: 'bar', encoding: { y: { field: 'double', type: 'quantitative' } } }, data.columns);
    expect(v.valid).toBe(true);
  });
  it('extracts edit context', () => {
    const summary = { ...profileDataset(data), enriched: true };
    const c = extractEditContext('color by region', { mark: 'bar', encoding: { y: { field: 'units', type: 'quantitative' } } }, summary);
    expect(c.referencedFields).toEqual(['region', 'units']);
  });
});

describe('tool_3 sanitize + tool_5 execute', () => {
  it('normalizes widgets and runs handler', () => {
    const b = sanitizeWidgets(
      [{ id: 'Bar Color', type: 'color', label: 'Color', default: '#ff0000' }, { id: 'min', type: 'slider', min: 0, max: 20, default: 50 }, { type: 'weird' }],
      '```js\nfunction handler(spec, values, data, changed) { spec.mark = {type:"bar", color: values.bar_color}; return { spec, transforms: changed === "min" ? [{filter: "datum.units >= " + values.min}] : undefined }; }\n```',
    );
    expect(b.widgets.map((w) => w.id)).toEqual(['bar_color', 'min']);
    expect((b.widgets[1] as { default: number }).default).toBe(20);
    const r = runHandler(b.handler, { mark: 'bar' }, { widgetId: 'min', value: 7, values: { bar_color: '#00ff00', min: 7 } }, data);
    expect(r.spec).toEqual({ mark: { type: 'bar', color: '#00ff00' } });
    expect(r.transforms).toEqual([{ filter: 'datum.units >= 7' }]);
  });
  it('blocks forbidden code and survives infinite loops', () => {
    const b = sanitizeWidgets([], 'function handler(spec){ return require("fs"); }');
    expect(b.handler).toMatch(/return \{ spec \}/);
    const r = runHandler('function handler(spec){ for(;;){} }', { mark: 'bar' }, { widgetId: 'x', value: 1, values: {} }, data);
    expect(r.error).toMatch(/Handler failed/);
  });
});
