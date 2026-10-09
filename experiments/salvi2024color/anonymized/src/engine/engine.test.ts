import { DEFAULT_CONSTRAINTS, DEFAULT_SPEC } from '../state';
import { applyConstraints, applyRegion, editsToConstraints, generatePatternCandidates, patternToConstraint, PATTERNS } from './constraints';
import { evaluate } from './evaluate';
import { exportTable, parseCSV, serialize, toCSV } from './exportData';
import { generateDataset, generateVariants } from './generate';
import { columnCorrelation, ksStatistic, mean, numericValues } from './stats';
import type { RegionConstraint } from './types';

const spec = DEFAULT_SPEC;

describe('P1/P2 generate', () => {
  it('is deterministic and respects schema, bounds and correlation', () => {
    const a = generateDataset(spec, DEFAULT_CONSTRAINTS);
    const b = generateDataset(spec, DEFAULT_CONSTRAINTS);
    expect(a).toEqual(b);
    expect(a.rows).toHaveLength(spec.rowCount);
    expect(a.columns).toEqual(['age', 'income', 'spend', 'segment']);
    for (const r of a.rows) {
      expect(r.age as number).toBeGreaterThanOrEqual(18);
      expect(r.age as number).toBeLessThanOrEqual(80);
      expect(['basic', 'plus', 'premium']).toContain(r.segment);
    }
    expect(columnCorrelation(a, 'income', 'spend')).toBeGreaterThan(0.4);
    expect(Math.abs(columnCorrelation(a, 'age', 'spend'))).toBeLessThan(0.2);
    const basic = a.rows.filter((r) => r.segment === 'basic').length;
    const premium = a.rows.filter((r) => r.segment === 'premium').length;
    expect(basic).toBeGreaterThan(premium * 2);
  });

  it('follows distribution mean', () => {
    const t = generateDataset(spec, [{ id: 'd', source: 'user', kind: 'distribution', column: 'age', shape: 'normal', mean: 30, sd: 4 }]);
    expect(Math.abs(mean(numericValues(t, 'age')) - 30)).toBeLessThan(1.5);
  });

  it('modified constraints change the output (loop)', () => {
    const a = generateDataset(spec, DEFAULT_CONSTRAINTS);
    const cs = DEFAULT_CONSTRAINTS.map((c) => (c.kind === 'correlation' ? { ...c, r: -0.6 } : c));
    const b = generateDataset(spec, cs);
    expect(columnCorrelation(b, 'income', 'spend')).toBeLessThan(-0.3);
    expect(a).not.toEqual(b);
  });
});

describe('P3 variants', () => {
  it('generates k distinct tables from the spec alone', () => {
    const vs = generateVariants(spec, 4);
    expect(vs).toHaveLength(4);
    expect(new Set(vs.map((v) => JSON.stringify(v.table.rows[0]))).size).toBe(4);
  });
});

describe('P4 region patterns', () => {
  const base = generateDataset(spec, []);
  const sel = { x: 'income', y: 'spend', bounds: { x0: 100, x1: 140, y0: 70, y1: 95 } };
  const inside = (t: typeof base) => t.rows.filter((r) => (r.income as number) >= 100 && (r.income as number) <= 140 && (r.spend as number) >= 70 && (r.spend as number) <= 95).length;

  it('offers one candidate per pattern', () => {
    const cands = generatePatternCandidates(base, sel, spec, 1);
    expect(cands.map((c) => c.pattern)).toEqual(PATTERNS.map((p) => p.pattern));
  });

  it('cluster moves rows into the region and empty clears it', () => {
    const cands = generatePatternCandidates(base, sel, spec, 1);
    const cluster = patternToConstraint(sel, cands.find((c) => c.pattern === 'cluster')!, 1);
    const clustered = applyRegion(base, cluster, spec);
    expect(inside(clustered)).toBeGreaterThanOrEqual(Math.round(0.15 * base.rows.length));
    const empty: RegionConstraint = { ...cluster, pattern: 'empty' };
    expect(inside(applyRegion(clustered, empty, spec))).toBe(0);
  });
});

describe('P5 edits', () => {
  it('turns edits into pins and enforces them with bounds', () => {
    const t = generateDataset(spec, []);
    const edited = { columns: t.columns, rows: t.rows.map((r) => ({ ...r })) };
    edited.rows[3].age = 500;
    edited.rows[4].segment = 'premium';
    const cs = editsToConstraints(t, edited, [], spec);
    expect(cs.filter((c) => c.kind === 'pin')).toHaveLength(t.rows[4].segment === 'premium' ? 1 : 2);
    const out = applyConstraints(edited, cs, spec);
    expect(out.rows[3].age).toBe(80);
    expect(out.rows[4].segment).toBe('premium');
    // editing the same cell again replaces the pin
    const again = { columns: out.columns, rows: out.rows.map((r) => ({ ...r })) };
    again.rows[3].age = 50;
    const cs2 = editsToConstraints(out, again, cs, spec);
    expect(cs2.filter((c) => c.kind === 'pin' && c.row === 3)).toHaveLength(1);
  });
});

describe('P6 evaluate and export', () => {
  it('scores identical tables as perfect and different ones lower', () => {
    const a = generateDataset(spec, DEFAULT_CONSTRAINTS);
    expect(evaluate(a, a).overall).toBeCloseTo(1, 5);
    const b = generateDataset({ ...spec, seed: 7 }, [{ id: 'd', source: 'user', kind: 'distribution', column: 'age', shape: 'normal', mean: 25, sd: 3 }]);
    const m = evaluate(a, b);
    expect(m.overall).toBeLessThan(0.9);
    expect(m.columns.find((c) => c.column === 'age')!.distance).toBeGreaterThan(0.5);
    expect(m.numericColumns).toEqual(['age', 'income', 'spend']);
  });

  it('ks statistic basics', () => {
    expect(ksStatistic([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(ksStatistic([1, 2], [5, 6])).toBe(1);
  });

  it('exports selected columns with rounding and round-trips CSV', () => {
    const a = generateDataset(spec, DEFAULT_CONSTRAINTS);
    const e = exportTable(a, { format: 'csv', columns: ['segment', 'income'], rowLimit: 5, decimals: 0, includeIndex: true });
    expect(e.columns).toEqual(['index', 'income', 'segment']);
    expect(e.rows).toHaveLength(5);
    expect(Number.isInteger(e.rows[0].income)).toBe(true);
    const back = parseCSV(toCSV(e));
    expect(back).toEqual(e);
    expect(JSON.parse(serialize(e, 'json'))).toHaveLength(5);
    expect(parseCSV('a,b\n"x, y",2\n').rows[0]).toEqual({ a: 'x, y', b: 2 });
  });
});
