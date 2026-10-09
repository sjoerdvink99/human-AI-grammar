import { describe, expect, it } from 'vitest';
import { boundingBox, normalizeMesh, subdivideMesh, triangleCount, vertexCount, weldMesh } from './mesh';
import { colorMesh, displaceMesh, segmentMask, segmentMesh } from './stylize';
import { DEFAULT_WEIGHTS, NEUTRAL_ADJUST, decodeHeightfield, heightLoss, trainingLoss, trainingStats, validateAdjust, validateWeights } from './decoder';
import { TRAINING_KINDS, generatePair } from './samples';

// two disconnected cubes, the second one offset
function cubes(): ReturnType<typeof weldMesh> {
  const q = (o: number[]) => {
    const v = [
      [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
    ].map((p) => p.map((x, i) => x + o[i]));
    const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]];
    return f.flatMap((t) => t.flatMap((i) => v[i]));
  };
  return weldMesh([...q([0, 0, 0]), ...q([3, 0, 0])]);
}

describe('mesh preparation', () => {
  it('normalizes to unit size centred at the origin', () => {
    const n = normalizeMesh(cubes());
    const bb = boundingBox(n.positions);
    expect(Math.max(...bb.size)).toBeCloseTo(1);
    bb.min.forEach((m, k) => expect(m + bb.max[k]).toBeCloseTo(0));
  });
  it('subdivides within the triangle budget and keeps the mesh closed', () => {
    const m = normalizeMesh(cubes());
    const s = subdivideMesh(m, 5000);
    expect(triangleCount(s)).toBe(24 * 4 ** 3);
    expect(triangleCount(s)).toBeLessThanOrEqual(5000);
    // closed manifold: V - E + F = 2 per component
    const V = vertexCount(s), F = triangleCount(s), E = (3 * F) / 2;
    expect(V - E + F).toBe(4);
  });
});

describe('heightfield decoder', () => {
  const pairs = TRAINING_KINDS.map((k, i) => generatePair(k, i + 1, 128)).map((p) => ({ texture: p.texture.gray, height: p.height }));
  it('decodes into [0,1] at 128²', () => {
    const h = decodeHeightfield(pairs[0].texture, DEFAULT_WEIGHTS);
    expect(h.w).toBe(128);
    expect(Math.min(...h.data)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...h.data)).toBeLessThanOrEqual(1);
  });
  it('the linear probe reduces training loss compared with the default', () => {
    const st = trainingStats(pairs);
    const probe = { ...DEFAULT_WEIGHTS, weights: st.probeWeights };
    expect(trainingLoss(pairs, probe)).toBeLessThan(trainingLoss(pairs, DEFAULT_WEIGHTS));
  });
  it('inversion flips the relation for bricks (light mortar is recessed)', () => {
    const bricks = pairs[0];
    const plain = heightLoss(decodeHeightfield(bricks.texture, DEFAULT_WEIGHTS), bricks.height);
    const inv = heightLoss(decodeHeightfield(bricks.texture, DEFAULT_WEIGHTS, { ...NEUTRAL_ADJUST, invert: true }), bricks.height);
    expect(inv).toBeLessThan(plain);
  });
  it('validates model outputs', () => {
    expect(() => validateWeights({ weights: [1, 2] })).toThrow();
    expect(validateWeights({ weights: [9, 0, 0, 0, 0, 0, 0], gamma: 100 }).weights[0]).toBe(3);
    expect(validateAdjust({ invert: true, gains: [1], contrast: 'x' }).gains).toHaveLength(7);
  });
});

describe('stylization', () => {
  const prepared = subdivideMesh(normalizeMesh(cubes()), 8000);
  const tex = generatePair('bricks', 3, 64);
  it('colours every vertex and displaces outward only', () => {
    const c = colorMesh(prepared, tex.texture, 1);
    expect(c.colors).not.toBeNull();
    const s = displaceMesh(c, tex.height, 1);
    let moved = 0;
    for (let i = 0; i < s.positions.length; i += 3) {
      const d = [0, 1, 2].map((k) => s.positions[i + k] - prepared.positions[i + k]);
      const dot = d[0] * prepared.normals[i] + d[1] * prepared.normals[i + 1] + d[2] * prepared.normals[i + 2];
      expect(dot).toBeGreaterThanOrEqual(-1e-6);
      if (Math.hypot(...d) > 1e-6) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });
  it('segments disconnected parts separately and masks only the selected part', () => {
    const seg = segmentMesh(prepared, 2);
    expect(seg.count).toBeGreaterThanOrEqual(2);
    const left = seg.labels[0];
    const mask = segmentMask(prepared, seg, left);
    const s = displaceMesh(prepared, tex.height, 1, mask);
    for (let v = 0; v < vertexCount(prepared); v++) {
      if (seg.labels[v] !== left) {
        expect(s.positions[3 * v]).toBe(prepared.positions[3 * v]);
      }
    }
  });
});
