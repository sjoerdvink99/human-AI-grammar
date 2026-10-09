import { describe, expect, it } from 'vitest';
import { sanitizeSvg, validateObjects, validatePromptDetails } from '../server/prompts';
import { composePrompt, constrainLayout, layoutPreset, slotW } from '../src/tools';

describe('model output validation', () => {
  it('sanitizes SVG and forces size', () => {
    const raw = 'Here you go:\n```svg\n<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="10" height="10" fill="red"/>' + '<g/>'.repeat(60) + '<image href="https://evil/x.png"/></svg>\n```';
    const svg = sanitizeSvg(raw, 1280, 720);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]*width="1280" height="720"/);
    expect(svg).not.toMatch(/script|onclick|evil/);
  });
  it('rejects non-SVG output', () => {
    expect(() => sanitizeSvg('sorry, I cannot draw', 10, 10)).toThrow();
  });
  it('validates prompt_details', () => {
    const d = validatePromptDetails({ setting: 'a cabin', objects: ['fireplace', 3, ''], mood: 'warm' });
    expect(d.objects).toEqual(['fireplace']);
    expect(d.lighting).toBeTruthy();
    expect(() => validatePromptDetails({ objects: [] })).toThrow();
  });
  it('normalises object polygons (fractions or pixels)', () => {
    const objs = validateObjects(
      [
        { label: 'table', polygon: [[0.1, 0.8], [0.9, 0.8], [0.9, 1.2]] },
        { label: 'desk', polygon: [[128, 360], [640, 360], [640, 720]] },
        { label: 'bad', polygon: [[0.1, 0.1]] },
      ],
      1280,
      720,
    );
    expect(objs).toHaveLength(2);
    expect(objs[0].polygon[2]).toEqual([0.9, 1]);
    expect(objs[1].polygon[0]).toEqual([0.1, 0.5]);
  });
});

describe('tool_1 operations', () => {
  it('layout presets place every participant inside the scene', () => {
    for (const kind of ['row', 'table', 'stage'] as const) {
      const l = layoutPreset(kind, ['a', 'b', 'c', 'd']);
      expect(l).toHaveLength(4);
      for (const s of l) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x + s.w).toBeLessThanOrEqual(1.0001);
        expect(s.y + s.h).toBeLessThanOrEqual(1.0001);
      }
    }
  });
  it('constrainLayout clamps, keeps aspect, and separates stacked slots', () => {
    const l = constrainLayout([
      { participantId: 'a', x: -0.3, y: 0.8, w: 0.2, h: 0.5 },
      { participantId: 'b', x: -0.3, y: 0.8, w: 0.2, h: 0.5 },
    ]);
    expect(l[0].x).toBe(0);
    expect(l[0].w).toBeCloseTo(slotW(0.5));
    expect(l[0].y + l[0].h).toBeLessThanOrEqual(1);
    expect(l[1].x).toBeGreaterThan(l[0].x);
  });
  it('composePrompt includes all prompt_details fields', () => {
    const p = composePrompt({ setting: 'S', objects: ['o1', 'o2'], lighting: 'L', colors: 'C', style: 'St', mood: 'M' }, 'Lead');
    for (const s of ['Lead', 'S', 'o1, o2', 'L', 'C', 'St', 'M']) expect(p).toContain(s);
  });
});
