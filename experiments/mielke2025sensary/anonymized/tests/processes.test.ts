import { describe, expect, it } from 'vitest';
import { createWorld, isBlocked } from '../src/tool3/world';
import { Robot } from '../src/tool3/robot';
import { calibrate } from '../src/tool3/calibrate';
import { evaluateSafety } from '../src/tool3/safety';
import { planPath, segmentFree } from '../src/tool1/planner';
import { pathToCommand } from '../src/tool1/command';
import { computeViewport, screenToWorld, worldToScreen } from '../src/tool1/viewport';
import { filterSamples, rejectOutliers } from '../src/tool2/filter';
import { interpolateField } from '../src/tool2/interpolate';
import { sonificationMapping, toAudio } from '../src/tool2/sonify';
import { audioToHaptic } from '../src/tool4/haptic';
import type { R8Params, R9Sample } from '../src/state';

const world = createWorld();
const r8: R8Params = { gain: 0.5, offset: 100, smoothingWindow: 5, outlierZ: 3.5 };

describe('P1: specify → plan (r6) → command (r7) → execute', () => {
  it('plans an obstacle-free path through the doorway', () => {
    const r6 = planPath(world, { x: 6, y: 6, heading: 0 }, { x: 30, y: 18 }, 'planned');
    expect(r6.length).toBeGreaterThan(1);
    let prev = { x: 6, y: 6 };
    for (const p of r6) {
      expect(segmentFree(world, prev, p)).toBe(true);
      prev = p;
    }
  });

  it('direct mode is a single waypoint; survey sweeps several legs', () => {
    expect(planPath(world, { x: 6, y: 6, heading: 0 }, { x: 10, y: 10 }, 'direct')).toEqual([{ x: 10, y: 10 }]);
    expect(planPath(world, { x: 2, y: 2, heading: 0 }, { x: 14, y: 14 }, 'survey').length).toBeGreaterThan(6);
  });

  it('the robot executes the command and produces r1 and r3 updates (loop)', () => {
    const robot = new Robot(world);
    const r6 = planPath(world, robot.r1, { x: 30, y: 18 }, 'planned');
    robot.execute(pathToCommand(r6, 'planned'));
    for (let i = 0; i < 2000 && robot.status === 'moving'; i++) robot.tick(0.05);
    expect(robot.status).toBe('idle');
    expect(Math.hypot(robot.r1.x - 30, robot.r1.y - 18)).toBeLessThan(0.3);
    expect(robot.r3.length).toBeGreaterThan(20);
    expect(isBlocked(world, robot.r1.x, robot.r1.y)).toBe(false);
  });
});

describe('P2: r3 + r8 → r9_1 → r9_2 → r10', () => {
  it('calibrates raw counts with gain and offset', () => {
    expect(calibrate([{ t: 0, x: 0, y: 0, raw: 300 }], r8)[0].value).toBe(100);
  });

  it('rejects spikes and smooths', () => {
    const s: R9Sample[] = Array.from({ length: 20 }, (_, i) => ({ t: i, x: i, y: 0, value: 10 + (i % 2) }));
    s[10] = { ...s[10], value: 500 };
    expect(rejectOutliers(s, 3.5).some((x) => x.value === 500)).toBe(false);
    expect(Math.max(...filterSamples(s, r8).map((x) => x.value))).toBeLessThan(12);
  });

  it('interpolates a grid with stats, NaN away from samples', () => {
    const s: R9Sample[] = [
      { t: 0, x: 5, y: 5, value: 10 },
      { t: 1, x: 6, y: 5, value: 30 },
    ];
    const f = interpolateField(s, { width: 20, height: 10, cellSize: 1, radius: 3, power: 2 });
    expect(f.max).toBe(30);
    expect(f.peak).toEqual({ x: 6, y: 5, value: 30 });
    expect(f.values[5 * f.cols + 5]).toBeGreaterThan(10);
    expect(Number.isNaN(f.values[9 * f.cols + 19])).toBe(true);
  });
});

describe('P3: r1 + r11 + r12 + r13 → r14', () => {
  const r11 = { image: null as unknown as CanvasImageSource, widthPx: 720, heightPx: 480, pxPerMetre: 12 };
  const r12 = { minX: 0, minY: 0, maxX: 60, maxY: 40 };
  it('round-trips world ↔ screen in both orientations', () => {
    for (const o of ['north-up', 'heading-up'] as const) {
      const v = computeViewport({ x: 20, y: 10, heading: 1 }, r11, r12, o, 800, 500);
      const s = worldToScreen(v, 12, 34);
      const w = screenToWorld(v, s.x, s.y);
      expect(w.x).toBeCloseTo(12);
      expect(w.y).toBeCloseTo(34);
    }
  });
  it('heading-up puts the robot heading at the top of the screen', () => {
    const v = computeViewport({ x: 20, y: 10, heading: 0 }, r11, r12, 'heading-up', 800, 500);
    const ahead = worldToScreen(v, 25, 10);
    expect(ahead.x).toBeCloseTo(400);
    expect(ahead.y).toBeLessThan(250);
  });
});

describe('P6: r9_2 + r10 → r17 → r18 → r19', () => {
  it('maps higher values to higher pitch and faster pulses', () => {
    const f = { cols: 0, rows: 0, cellSize: 1, values: new Float32Array(), min: 0, max: 100, mean: 50, peak: null };
    const lo = sonificationMapping([{ t: 0, x: 0, y: 0, value: 10 }], f)!;
    const hi = sonificationMapping([{ t: 0, x: 0, y: 0, value: 90 }], f)!;
    expect(hi.frequency).toBeGreaterThan(lo.frequency);
    expect(hi.pulseRate).toBeGreaterThan(lo.pulseRate);
    const a = toAudio(hi);
    expect(a.pulseMs + a.gapMs).toBeCloseTo(1000 / hi.pulseRate, -1);
    expect(audioToHaptic(a)[0]).toBeGreaterThanOrEqual(20);
  });
});

describe('P7: r9_1 + r20 → r21 → r1_2', () => {
  const at = (v: number): R9Sample => ({ t: 0, x: 0, y: 0, value: v });
  it('evaluates safe / caution / danger, ignoring a single spike', () => {
    expect(evaluateSafety([at(10)], 90)).toBe('safe');
    expect(evaluateSafety([at(70)], 90)).toBe('caution');
    expect(evaluateSafety([at(10), at(200)], 90)).toBe('caution');
    expect(evaluateSafety([at(95), at(100)], 90)).toBe('danger');
  });
  it('retreats to an earlier safe pose on danger', () => {
    const robot = new Robot(world);
    robot.execute(pathToCommand([{ x: 14, y: 6 }], 'direct'));
    for (let i = 0; i < 300; i++) {
      robot.tick(0.05);
      robot.noteSafety('safe');
    }
    const before = { ...robot.r1 };
    expect(robot.retreat('danger')).toBe(true);
    expect(robot.status).toBe('retreating');
    for (let i = 0; i < 400 && robot.status === 'retreating'; i++) robot.tick(0.05);
    expect(robot.r1.x).toBeLessThan(before.x - 1);
  });
});
