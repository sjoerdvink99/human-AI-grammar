import { describe, it, expect } from 'vitest';
import { createImage, type RGBAImage } from '../src/image';
import { processImage } from '../src/tools/process';
import { extractPieces } from '../src/tools/extract';
import { composeSegments } from '../src/tools/compose';
import { selectPalettes } from '../src/tools/palettes';
import { colorize } from '../src/tools/colorize';
import { decomposeLayers, selectLayer } from '../src/tools/layers';
import { buildProjection } from '../src/tools/projector';
import { validateSuggestions } from '../server/match';
import { validateVectors } from '../server/train';
import { parseJsonFromText } from '../server/model';
import { buildVocabulary, deltaE } from '../shared/color';
import type { ColorEmbedding } from '../shared/types';

/** Synthetic paper: concentric rings, two rings split into 8 cells; two cells red, one annulus blue. */
function syntheticPaper(S = 300): RGBAImage {
  const img = createImage(S, S, [252, 251, 247, 255]);
  const c = S / 2;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = x - c, dy = y - c, r = Math.hypot(dx, dy);
      const th = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
      const o = (y * S + x) * 4;
      const onCircle = [30, 60, 90, 120].some((R) => Math.abs(r - R) < 1.6);
      const cellRing = (r > 30 && r < 60) || (r > 90 && r < 120);
      const onSpoke = cellRing && [0, 1, 2, 3, 4, 5, 6, 7].some((k) => {
        const a = (k * Math.PI) / 4;
        return Math.abs(dx * Math.sin(a) - dy * Math.cos(a)) < 1.6 && dx * Math.cos(a) + dy * Math.sin(a) > 0;
      });
      if (onCircle || onSpoke) { img.data.set([20, 20, 20, 255], o); continue; }
      if (r > 30 && r < 60 && (th < Math.PI / 4 || (th > Math.PI && th < (5 * Math.PI) / 4))) img.data.set([214, 40, 40, 255], o);
      if (r > 60 && r < 90) img.data.set([40, 90, 200, 255], o);
    }
  return img;
}

/** Simulated camera: paper slightly rotated on a dark desk. */
function onDesk(paper: RGBAImage, W = 400, angle = 0.04): RGBAImage {
  const out = createImage(W, W, [90, 70, 54, 255]);
  const c = W / 2, pc = paper.width / 2, cos = Math.cos(angle), sin = Math.sin(angle);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const u = Math.round(cos * (x - c) + sin * (y - c) + pc), v = Math.round(-sin * (x - c) + cos * (y - c) + pc);
      if (u < 0 || v < 0 || u >= paper.width || v >= paper.height) continue;
      out.data.set(paper.data.subarray((v * paper.width + u) * 4, (v * paper.width + u) * 4 + 4), (y * W + x) * 4);
    }
  return out;
}

const vocab = buildVocabulary();
const emb: ColorEmbedding = {
  vocab, dims: 2, trainedAt: '', trainingPaletteCount: 0, quality: { coOccurringSimilarity: 0, randomSimilarity: 0 },
  vectors: vocab.map((_, i) => [Math.cos(i), Math.sin(i)]),
};

describe('process 2 tool pipeline', () => {
  const processed = processImage(onDesk(syntheticPaper()), 300);
  const ex = extractPieces(processed);
  const segments = composeSegments(ex.pieces, ex.center, ex.usedColors);

  it('rectifies the paper and finds the enclosed pieces', () => {
    expect(ex.pieces.length).toBe(18);
    expect(Math.abs(ex.center[0] - 150)).toBeLessThan(4);
  });
  it('extracts the used colours', () => {
    expect(ex.usedColors.length).toBe(2);
    expect(ex.usedColors.some((u) => deltaE(u.rgb, [214, 40, 40]) < 15)).toBe(true);
  });
  it('groups symmetric pieces into segments', () => {
    expect(segments.length).toBe(4);
    expect(segments.filter((s) => s.userColor).length).toBe(2);
  });
  it('completes, decomposes and projects', () => {
    const suggested = ['#f4a261', '#2a9d8f', '#e9c46a', '#264653', '#e76f51'].map((hex) => ({ hex, vocabId: '', harmony: 0, reason: '' }));
    const palettes = selectPalettes(suggested, 2);
    expect(palettes.length).toBeGreaterThan(1);
    const done = colorize(processed, ex, segments, palettes[0]);
    expect(done.assignments.length).toBe(4);
    // the uncoloured red-ring cells are completed with the user's red
    const redSeg = done.assignments.find((a) => a.fromUser && deltaE([214, 40, 40], [parseInt(a.hex.slice(1, 3), 16), parseInt(a.hex.slice(3, 5), 16), parseInt(a.hex.slice(5, 7), 16)]) < 15);
    expect(redSeg).toBeTruthy();
    const layers = decomposeLayers(done, ex);
    expect(layers.length).toBe(5);
    const view = buildProjection(done.image, done.added, selectLayer(layers, 4).mask, 'x');
    let lit = 0;
    for (let p = 0; p < view.image.width * view.image.height; p++) if (view.image.data[p * 4 + 3]) lit++;
    expect(lit).toBeGreaterThan(0);
  });
});

describe('model output validation', () => {
  it('parses JSON in fences', () => {
    expect(parseJsonFromText<{ a: number }>('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('rejects invalid hex, used colours and duplicates in suggestions', () => {
    const out = validateSuggestions({ suggestions: [{ hex: '#d62828' }, { hex: 'red' }, { hex: '#2a9d8f' }, { hex: '#2a9d90' }, { hex: '#e9c46a' }, { hex: '#264653' }] },
      { usedColors: [{ hex: '#d62828', area: 10 }], segmentsToFill: 3 }, emb);
    expect(out.map((s) => s.hex)).not.toContain('#d62828');
    expect(out.length).toBeLessThanOrEqual(3);
  });
  it('requires a vector for every vocabulary colour', () => {
    expect(() => validateVectors({ vectors: { a: [1, 0] } }, ['a', 'b'], 2)).toThrow();
    expect(validateVectors({ vectors: { a: [3, 4] } }, ['a'], 2)[0]).toEqual([0.6, 0.8]);
  });
});
