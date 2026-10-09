import { describe, expect, it } from 'vitest';
import { parseTrainingSpec, validateSvg, validateWeights, buildGeneratePrompt } from '../server/operations';
import { extractJson } from '../server/model';
import { proceduralTerrain, createHeightmap } from '../src/lib/heightmap';
import {
  NORM_SIZE, WORK_SIZE, REGION_DIVS, regionFrame, simplifyStrokes, tool1Blend, tool1NormalizeResample,
  tool1PasteRegion, tool2Expand, tool3Condition, tool3CropRegion, tool3Decompose,
} from '../src/lib/tools';
import { tool1BuildMesh, meshToStl } from '../src/lib/mesh';
import { DEFAULT_CONTROLS, DEFAULT_TRAINING_SPEC } from '../src/state';

describe('process 1 validation', () => {
  it('parses the default training spec (r1)', () => {
    expect(parseTrainingSpec(DEFAULT_TRAINING_SPEC).parameters.length).toBe(8);
  });
  it('rejects invalid spec', () => {
    expect(() => parseTrainingSpec('{')).toThrow(/not valid JSON/);
    expect(() => parseTrainingSpec('{"parameters":[]}')).toThrow();
  });
  it('validates and clamps weights (r4)', () => {
    const spec = parseTrainingSpec(DEFAULT_TRAINING_SPEC);
    const raw = Object.fromEntries(spec.parameters.map((p) => [p.name, 0.5]));
    raw.ruggedness = 2;
    const { weights, warnings } = validateWeights(raw, spec);
    expect(weights.ruggedness).toBe(1);
    expect(warnings.length).toBe(1);
    delete raw.erosion;
    expect(() => validateWeights(raw, spec)).toThrow(/erosion/);
  });
  it('extracts JSON from fenced model output', () => {
    expect(extractJson('sure:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('generated SVG validation (r11/r20)', () => {
  it('accepts and normalises a clean svg', () => {
    const s = validateSvg('Here: <svg viewBox="0 0 256 256" width="10"><rect width="256" height="256" fill="#888"/></svg>');
    expect(s).toContain('xmlns=');
    expect(s).toContain('width="256" height="256"');
  });
  it('rejects scripts and external refs', () => {
    expect(() => validateSvg('<svg><script>alert(1)</script></svg>')).toThrow();
    expect(() => validateSvg('<svg><use href="http://x/y"/></svg>')).toThrow();
    expect(() => validateSvg('no svg')).toThrow();
  });
  it('builds a prompt containing grid, strokes and weights', () => {
    const p = buildGeneratePrompt({
      mode: 'global',
      conditioning: { grid: [[1, 2], [3, 4]], strokes: [{ kind: 'ridge', points: [[0, 0], [1, 1]] }] },
      controls: DEFAULT_CONTROLS,
      weights: { ruggedness: 0.3 },
    });
    expect(p).toContain('12\n34');
    expect(p).toContain('ridge: (0,0) (256,256)');
    expect(p).toContain('ruggedness: 0.300');
  });
});

describe('process 2-4 tools', () => {
  const r5 = proceduralTerrain(WORK_SIZE, 3);
  it('tool_1 modify / tool_2 expand produce r6, r7', () => {
    const r6 = tool1NormalizeResample(r5);
    expect(r6.w).toBe(NORM_SIZE);
    expect(Math.max(...r6.data)).toBeCloseTo(1, 1);
    const r7 = tool2Expand(r6);
    expect(r7.w).toBe(WORK_SIZE);
  });
  it('tool_3 modify builds conditioning r10', () => {
    const c = tool3Condition(r5, [{ kind: 'river', points: Array.from({ length: 40 }, (_, i) => [i / 40, 0.5] as [number, number]) }]);
    expect(c.payload.grid.length).toBe(16);
    expect(c.payload.strokes[0].points.length).toBe(12);
  });
  it('tool_1 blend r12 respects strength', () => {
    const gen = createHeightmap(WORK_SIZE, WORK_SIZE, 1);
    const r12 = tool1Blend(r5, gen, { ...DEFAULT_CONTROLS, strength: 1, heightScale: 1 });
    expect(r12.data.every((v) => Math.abs(v - 1) < 1e-6)).toBe(true);
  });
  it('decompose, crop and paste a region (process 3 loop)', () => {
    const r7 = tool2Expand(tool1NormalizeResample(r5));
    const r15 = tool3Decompose(r7);
    expect(r15.length).toBe(REGION_DIVS * REGION_DIVS);
    const r16 = r15[5];
    const r19 = tool3CropRegion(r7, r16, []);
    expect(r19.frame).toEqual(regionFrame(r7, r16));
    const patch = createHeightmap(r19.frame.w, r19.frame.h, 0.9);
    const next = tool1PasteRegion(r7, r19.frame, r16, patch, { ...DEFAULT_CONTROLS, strength: 1 });
    // far-away pixel unchanged
    expect(next.data[0]).toBe(r7.data[0]);
    // inside region changed and r7 itself not mutated
    const idx = (r16.y + 10) * r7.w + r16.x + 10;
    expect(next.data[idx]).not.toBe(r7.data[idx]);
    expect(simplifyStrokes([]).length).toBe(0);
  });
  it('tool_1 execute builds a closed mesh and STL', () => {
    const m = tool1BuildMesh(r5, 100, 20, 3, 4);
    expect(m.indices.length % 3).toBe(0);
    const stl = meshToStl(m);
    expect(stl.byteLength).toBe(84 + (m.indices.length / 3) * 50);
  });
});
