import { describe, expect, it } from 'vitest';
import { autoLayout, participantRect, preservedRect, seatBehind } from '../shared/geometry';
import { normalizeSvg, validatePromptDetails, validateSegments } from '../server/prompts';
import type { SegmentPolygon } from '../shared/types';

const table: SegmentPolygon = { label: 'table', points: [[0.2, 0.7], [0.8, 0.7], [0.8, 0.95], [0.2, 0.95]] };

describe('tool_1 geometry', () => {
  it('anchors participant frames bottom-centre', () => {
    const r = participantRect({ x: 0.5, y: 0.9, scale: 0.5 });
    expect(r.y + r.h).toBeCloseTo(0.9);
    expect(r.x + r.w / 2).toBeCloseTo(0.5);
  });
  it('preserves nothing at 0 and a centred subset otherwise', () => {
    const p = { x: 0.5, y: 0.9, scale: 0.5 };
    expect(preservedRect(p, 0)).toBeNull();
    const k = preservedRect(p, 0.5)!;
    const s = participantRect(p);
    expect(k.w).toBeCloseTo(s.w / 2);
    expect(k.x + k.w / 2).toBeCloseTo(0.5);
  });
  it('seats a participant behind a table', () => {
    const p = seatBehind({ x: 0.5, y: 0.6, scale: 0.4 }, [table]);
    const r = participantRect(p);
    // Table top cuts through the participant frame and the frame bottom stays above the table bottom.
    expect(r.y).toBeLessThan(0.7);
    expect(r.y + r.h).toBeGreaterThan(0.7);
    expect(r.y + r.h).toBeLessThanOrEqual(0.95 + 1e-9);
  });
  it('leaves far-away participants unsnapped', () => {
    const p = seatBehind({ x: 0.02, y: 0.6, scale: 0.4 }, [{ ...table, points: [[0.6, 0.7], [0.9, 0.7], [0.9, 0.9], [0.6, 0.9]] }]);
    expect(p.x).toBe(0.02);
    expect(p.y).toBe(0.6);
  });
  it('spreads people sharing a table', () => {
    const l = autoLayout({ a: { x: 0.5, y: 0.6, scale: 0.4 }, b: { x: 0.51, y: 0.6, scale: 0.4 } }, [table]);
    expect(Math.abs(l.a.x - l.b.x)).toBeGreaterThan(0.15);
  });
});

describe('model output validation', () => {
  it('requires objects and style in prompt_details', () => {
    expect(() => validatePromptDetails({ objects: [], style: ['x'] })).toThrow();
    expect(validatePromptDetails({ objects: ['desk'], style: ['warm'], palette: ['red', 3] }).palette).toEqual(['red']);
  });
  it('normalises segmentation polygons to 0..1 and drops degenerate ones', () => {
    const segs = validateSegments({ objects: [{ label: 'desk', points: [[0, 0], [1024, 0], [1024, 576]] }, { label: 'bad', points: [[1, 1]] }] });
    expect(segs).toHaveLength(1);
    expect(segs[0].points[2]).toEqual([1, 1]);
  });
  it('sanitises generated SVG', () => {
    const svg = normalizeSvg(`here <svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="10" height="10" fill="red"/>${' '.repeat(200)}<image href="http://evil"/></svg>`, 10, 10);
    expect(svg).not.toMatch(/script|onclick|evil/);
    expect(svg).toMatch(/width="10" height="10"/);
  });
});

describe('foreground validation and thin furniture', () => {
  it('drops objects that would cover a face', async () => {
    const { plausibleForeground } = await import('../shared/geometry');
    const layout = { a: { x: 0.5, y: 0.9, scale: 0.5 } };
    const sofa: SegmentPolygon = { label: 'sofa', points: [[0.4, 0.42], [0.6, 0.42], [0.6, 0.6], [0.4, 0.6]] };
    expect(plausibleForeground([sofa, table], layout).map((o) => o.label)).toEqual(['table']);
  });
  it('keeps people a readable size behind a thin counter', () => {
    const counter: SegmentPolygon = { label: 'counter', points: [[0, 0.86], [1, 0.86], [1, 0.92], [0, 0.92]] };
    const p = seatBehind({ x: 0.3, y: 0.9, scale: 0.4 }, [counter]);
    expect(p.scale).toBeGreaterThanOrEqual(0.3);
    expect(p.y).toBeLessThanOrEqual(0.92 + 1e-9);
  });
});
