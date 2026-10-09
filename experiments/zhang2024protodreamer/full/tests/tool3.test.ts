import { describe, expect, it } from 'vitest';
import { dilate, finalize, rgbToHsv, segmentColor } from '../web/src/tools/segment';
import { composeStyledPrompt, extract, extractPromptText } from '../web/src/tools/prepare';

function img(w: number, h: number, paint: (x: number, y: number) => [number, number, number]) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = paint(x, y);
    a.set([r, g, b, 255], (y * w + x) * 4);
  }
  return a;
}

describe('tool_3 extract', () => {
  it('converts rgb to hsv', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual([0, 1, 1]);
    expect(rgbToHsv(0, 0, 255)[0]).toBe(240);
  });

  it('segments by hue and ignores gray', () => {
    const a = img(20, 10, (x) => (x < 5 ? [220, 30, 30] : x < 10 ? [30, 60, 220] : [128, 128, 128]));
    expect(segmentColor(a, 20, 10, 'red').area).toBe(50);
    expect(segmentColor(a, 20, 10, 'blue').bbox).toEqual({ x: 5, y: 0, w: 5, h: 10 });
    expect(segmentColor(a, 20, 10, 'green').area).toBe(0);
  });

  it('dilates a single pixel into a square', () => {
    const bits = new Uint8Array(81);
    bits[4 * 9 + 4] = 1;
    const d = dilate(finalize(bits, 9, 9), 2);
    expect(d.area).toBe(25);
    expect(d.bbox).toEqual({ x: 2, y: 2, w: 5, h: 5 });
  });

  it('splits requirements into global and local prompts', () => {
    const r = extractPromptText('A desk lamp. The red part is the shade, made of fabric. The blue base is heavy walnut.');
    expect(r.global_prompt).toBe('A desk lamp');
    expect(r.local_prompts).toEqual([
      { color: 'red', prompt: 'The red part is the shade, made of fabric' },
      { color: 'blue', prompt: 'The blue base is heavy walnut' },
    ]);
  });

  it('drops local prompts for colors absent from the photo', () => {
    const a = img(40, 40, (x) => (x < 20 ? [220, 30, 30] : [240, 240, 240]));
    const ex = extract('A speaker. Red is the grille. Green is a knob.', a, 40, 40);
    expect(ex.local_prompts.map((l) => l.color)).toEqual(['red']);
    expect(ex.color_masks[0].area).toBeGreaterThan(20 * 40);
    expect(ex.warnings).toHaveLength(1);
    expect(ex.global_prompt).toContain('Green is a knob');
  });
});

describe('tool_3 compose', () => {
  it('adds the style suffix', () => {
    expect(composeStyledPrompt('A lamp', 'none')).toBe('A lamp');
    expect(composeStyledPrompt('A lamp', 'retro')).toMatch(/^A lamp\. retro/);
  });
});
