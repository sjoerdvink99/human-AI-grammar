import { describe, expect, it } from 'vitest';
import { parseStoryScript } from '../src/shared/script.ts';
import { INNER_GAP, optimizeLayout, orderAt } from '../src/shared/optimizer.ts';
import { gestureToConstraints } from '../src/shared/gestures.ts';
import { validateAction } from '../src/shared/action.ts';
import { reshapeLayout } from '../src/shared/sketch.ts';
import { SAMPLES } from '../src/samples.ts';

const script = parseStoryScript(SAMPLES[0].source);

describe('optimizer', () => {
  it('parses both sample formats', () => {
    expect(script.characters.length).toBe(5);
    expect(parseStoryScript(SAMPLES[1].source).scenes.length).toBe(12);
  });
  it('keeps scene groups tight and lines ordered', () => {
    const l = optimizeLayout(script, []);
    for (let t = 0; t < l.T; t++)
      for (const g of l.groups[t])
        for (let i = 1; i < g.length; i++) expect(l.y[g[i]][t]! - l.y[g[i - 1]][t]!).toBeCloseTo(INNER_GAP, 0);
    console.log('initial metrics', l.metrics);
  });
  it('honors order constraints', () => {
    const l0 = optimizeLayout(script, []);
    const t = 0;
    const [top, , bottom] = orderAt(l0, t);
    const l = optimizeLayout(script, [{ type: 'order', above: bottom, below: top, t0: 0, t1: 0 }]);
    expect(l.y[bottom][0]!).toBeLessThan(l.y[top][0]!);
  });
  it('translates a reorder drag into order constraints', () => {
    const l0 = optimizeLayout(script, []);
    const order = orderAt(l0, 2);
    const c = order[0];
    const cons = gestureToConstraints({ mode: 'reorder', character: c, t: 2, toT: 2, fromY: l0.y[c][2]!, toY: l0.y[order[order.length - 1]][2]! + 5 }, l0);
    expect(cons.length).toBeGreaterThan(0);
    const l1 = optimizeLayout(script, cons);
    expect(orderAt(l1, 2).at(-1)).toBe(c);
  });
  it('honors bends and straightening', () => {
    const l = optimizeLayout(script, [{ type: 'bend', character: 'tobin', t: 3, y: 300 }]);
    expect(Math.abs(l.y.tobin[3]! - 300)).toBeLessThan(40);
  });
  it('reshapes along a sketched path', () => {
    const l = optimizeLayout(script, []);
    const r = reshapeLayout(l, { region: { x0: 0, x1: 250, y0: -50, y1: 500 }, path: [{ x: 0, y: 200 }, { x: 250, y: 200 }], characters: ['mara'] });
    expect(r.y.mara[1]).toBeCloseTo(200, 0);
  });
  it('validates model actions', () => {
    expect(() => validateAction({ type: 'order', above: 'x', below: 'mara', t0: 0, t1: 1 }, script, 9)).toThrow();
    expect(validateAction({ type: 'straighten', character: 'mara', t0: 0, t1: 3 }, script, 9).type).toBe('straighten');
  });
});
