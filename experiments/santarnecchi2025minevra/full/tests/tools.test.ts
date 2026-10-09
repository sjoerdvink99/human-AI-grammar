import { describe, expect, it } from 'vitest';
import { composeAugmentedPrompt, composeSearchQuery } from '../server/tool1_compose.ts';
import { removeBackground, sanitizeSvg } from '../server/svg.ts';
import { scoreAsset } from '../server/tool4_library.ts';
import { PrimitiveModelSchema } from '../shared/types.ts';

const req = { prompt: 'Please make two wooden chairs', environment: 'forest' as const, vrScene: { objects: [{ name: 'oak table', origin: 'genai' as const }] } };

describe('tool_1 compose', () => {
  it('augments the prompt with environment and scene context', () => {
    const p = composeAugmentedPrompt(req);
    expect(p).toContain('two wooden chairs');
    expect(p).toContain('forest');
    expect(p).toContain('oak table');
  });
  it('builds a search query of stemmed content words plus environment boosts', () => {
    const q = composeSearchQuery(req);
    expect(q.terms).toEqual(['two', 'wooden', 'chair']);
    expect(q.boosts).toContain('nature');
  });
});

describe('tool_2 background removal', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <g id="background"><rect width="512" height="512" fill="#eee"/><g><circle r="3"/></g></g>
    <g id="object"><rect x="100" y="100" width="300" height="300" fill="red"/></g></svg>`;
  it('removes the background layer and keeps the object', () => {
    const out = removeBackground(svg);
    expect(out.removed).toBe(1);
    expect(out.svg).not.toContain('#eee');
    expect(out.svg).toContain('fill="red"');
    expect(out.svg).toMatch(/<\/svg>$/);
  });
  it('falls back to dropping full-canvas rects', () => {
    const out = removeBackground('<svg viewBox="0 0 100 100"><rect width="100%" height="100%" fill="blue"/><circle r="5"/></svg>');
    expect(out.svg).not.toContain('blue');
    expect(out.svg).toContain('circle');
  });
});

describe('svg sanitising', () => {
  it('strips scripts, handlers and external links', () => {
    const s = sanitizeSvg('junk <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><image href="http://evil/x.png"/></svg> tail');
    expect(s).not.toMatch(/script|onload|evil/);
    expect(s.startsWith('<svg')).toBe(true);
  });
});

describe('tool_4 search scoring', () => {
  const q = { text: '', terms: ['chair'], boosts: ['wood'] };
  it('requires a match on the request; environment only re-ranks', () => {
    expect(scoreAsset('rock_01', { name: 'Rock 01', tags: ['wood'] }, q)).toBe(0);
    const plain = scoreAsset('ArmChair_01', { name: 'Arm Chair 01', tags: ['chair'] }, q);
    const boosted = scoreAsset('ArmChair_01', { name: 'Arm Chair 01', tags: ['chair', 'wood'] }, q);
    expect(plain).toBeGreaterThan(0);
    expect(boosted).toBeGreaterThan(plain);
  });
});

describe('generated_model validation', () => {
  it('accepts a primitive model and normalises short colours', () => {
    const m = PrimitiveModelSchema.parse({ name: 'lamp', heightMeters: 1.5, parts: [{ shape: 'cylinder', position: [0, 0.5, 0], size: [0.1, 1, 0.1], color: '#abc' }] });
    expect(m.parts[0].color).toBe('#aabbcc');
    expect(m.parts[0].rotation).toEqual([0, 0, 0]);
  });
  it('rejects unknown shapes', () => {
    expect(() => PrimitiveModelSchema.parse({ name: 'x', heightMeters: 1, parts: [{ shape: 'blob', position: [0, 0, 0], size: [1, 1, 1], color: '#ffffff' }] })).toThrow();
  });
});
