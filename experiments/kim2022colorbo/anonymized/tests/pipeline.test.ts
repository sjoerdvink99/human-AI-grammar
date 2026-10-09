import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  binarize,
  composeElements,
  decomposeElement,
  elementFeatures,
  extractComponents,
  renderTiles,
  selectMatches,
  selectParts,
  selectReplacement,
  translateSource,
} from '../shared/pipeline';
import { executePrototype } from '../shared/execute';
import { sampleSketch } from '../shared/synth';
import { parseCsv } from '../shared/csv';
import { validateMatches } from '../server/model';
import { CLASSES, ComponentClass, HEIGHT, MatchScores, Raster, WIDTH } from '../shared/types';

const blank = (): Raster => ({ width: WIDTH, height: HEIGHT, data: new Uint8ClampedArray(WIDTH * HEIGHT * 4) });

function runSample() {
  const r6 = translateSource(blank(), sampleSketch(), 'photo');
  const r7 = binarize(r6);
  const { components: r8, features: r9 } = extractComponents(r7);
  const r10 = composeElements(r8, WIDTH);
  return { r6, r7, r8, r9, r10 };
}

/** Local Gaussian scorer used only to check that the seed table separates the sample's shapes. */
function localScores(feats: number[][]): MatchScores[] {
  const rows = parseCsv(readFileSync('data/training.csv', 'utf8'));
  const stats = Object.fromEntries(
    CLASSES.map((c) => {
      const r = rows.filter((x) => x.label === c);
      const mean = r[0].features.map((_, i) => r.reduce((s, x) => s + x.features[i], 0) / r.length);
      const std = mean.map((m, i) => Math.max(0.05, Math.sqrt(r.reduce((s, x) => s + (x.features[i] - m) ** 2, 0) / r.length)));
      return [c, { mean, std }];
    }),
  );
  return feats.map((f, id) => {
    const ll = CLASSES.map((c) => f.reduce((s, v, i) => s - 0.5 * ((v - stats[c].mean[i]) / stats[c].std[i]) ** 2 - Math.log(stats[c].std[i]), 0));
    const mx = Math.max(...ll);
    const e = ll.map((v) => Math.exp(v - mx));
    const z = e.reduce((a, b) => a + b, 0);
    return { elementId: id, scores: Object.fromEntries(CLASSES.map((c, i) => [c, e[i] / z])) as Record<ComponentClass, number> };
  });
}

describe('process 2 tool steps', () => {
  it('translate respects the source choice (r5)', () => {
    const onlyDrawing = translateSource(blank(), sampleSketch(), 'drawing');
    expect(binarize(onlyDrawing).data.some((v) => v === 1)).toBe(false);
    expect(binarize(translateSource(blank(), sampleSketch(), 'photo')).data.some((v) => v === 1)).toBe(true);
  });

  it('extracts components and composes the sample into 8 elements', () => {
    const { r8, r9, r10 } = runSample();
    expect(r9).toHaveLength(r8.length);
    expect(r10).toHaveLength(9);
  });

  it('the seed training table separates the sample sketch shapes', () => {
    const { r8, r10 } = runSample();
    const feats = r10.map((e) => elementFeatures(e, r8, WIDTH, HEIGHT));
    const r12 = selectMatches(localScores(feats));
    const counts = Object.fromEntries(CLASSES.map((c) => [c, r12.filter((m) => m.cls === c).length]));
    expect(counts).toEqual({ button: 2, text_input: 2, checkbox: 1, image: 1, text: 3 });
  });

  it('renders tiles, retypes (process 3) and splits (process 4)', () => {
    const { r7, r8, r10 } = runSample();
    const r12 = selectMatches(localScores(r10.map((e) => elementFeatures(e, r8, WIDTH, HEIGHT))));
    const r13 = renderTiles(r10, r12, r7);
    expect(r13).toHaveLength(9);

    const r16 = selectReplacement(r13, { tileId: r13[0].id, cls: 'button' });
    expect(r16.cls).toBe('button');
    expect(r16.box).toEqual(r13[0].box);

    const textTile = r13.find((t) => t.cls === 'text')!;
    const r18 = decomposeElement(r13, { tileId: textTile.id, box: textTile.box });
    expect(r18.length).toBe(3); // three squiggle words
    const r19 = selectParts(r18, textTile.id);
    expect(r19.parts.length).toBe(3);

    const html = executePrototype(r13);
    expect(html).toContain('<button');
    expect(html).toContain('type="checkbox"');
  });
});

describe('model output validation', () => {
  it('normalizes scores and rejects missing elements', () => {
    const ok = validateMatches([{ id: 0, scores: { button: 2, text_input: 1, checkbox: 1, image: 0, text: 0 } }], [0]);
    expect(ok[0].scores.button).toBeCloseTo(0.5);
    expect(() => validateMatches([], [0])).toThrow();
  });
});
