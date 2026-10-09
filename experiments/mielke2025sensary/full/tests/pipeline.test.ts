import { describe, expect, it } from 'vitest';
import { Kalman1D } from '../shared/kalman';
import { vibrationPattern, forceBand } from '../shared/vibration';
import { checkForceLimit, retractPose } from '../shared/forceLimit';
import { computeAnchor, robotToWorld, worldToRobot, type ScreenMarkers } from '../shared/anchor';
import { surfaceHeight } from '../shared/phantom';
import { renderUltrasound, US_HEIGHT, US_WIDTH } from '../shared/ultrasoundSim';
import { len, probeAxis, sub, v, qFromAxisAngle } from '../shared/math';
import {
  RobotController, estimateAxialForce, torquesFromForce, jacobianT, forceFromTorques,
} from '../server/robotController';
import { ForceBridge, forceDeviation } from '../server/forceBridge';
import { applyHandMotion } from '../client/dummyProbe';
import { toRobotCommand } from '../client/commandMapper';
import type { Pose } from '../shared/types';

function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const pose = (x: number, y: number, z: number): Pose => ({ position: v(x, y, z), orientation: { x: 0, y: 0, z: 0, w: 1 } });

describe('process 1 — touchless probe manipulation', () => {
  it('ignores hand motion when no pedal is pressed', () => {
    const p = pose(0, 0, 50);
    expect(applyHandMotion(p, { dx: 5, dy: 5, dz: 5, drx: 0.1, dry: 0, drz: 0, t: 0 }, 'idle')).toBe(p);
  });
  it('translates and rotates the dummy probe by mode', () => {
    const p = pose(0, 0, 50);
    const t = applyHandMotion(p, { dx: 5, dy: -2, dz: -10, drx: 0, dry: 0, drz: 0, t: 0 }, 'translate');
    expect(t.position).toEqual(v(5, -2, 40));
    const r = applyHandMotion(p, { dx: 0, dy: 0, dz: 0, drx: 0.2, dry: 0, drz: 0, t: 0 }, 'rotate');
    expect(r.position).toEqual(p.position);
    expect(probeAxis(r.orientation).z).toBeCloseTo(-Math.cos(0.2));
  });
  it('maps the dummy pose to a robot command the robot executes', () => {
    const robot = new RobotController(seeded());
    const cmd = toRobotCommand(pose(30, 10, 60), 1);
    expect(robot.execute(cmd)).toBe(true);
    for (let i = 0; i < 200; i++) robot.step(0.01);
    expect(len(sub(robot.pose.position, v(30, 10, 60)))).toBeLessThan(0.01);
    expect(robot.status).toBe('ready');
  });
});

describe('process 2 — estimate contact force', () => {
  it('recovers the external force from joint torques', () => {
    const jt = jacobianT(v(10, 20, 5));
    const f = forceFromTorques(jt, torquesFromForce(jt, v(1, -2, 12)));
    expect(f.x).toBeCloseTo(1); expect(f.y).toBeCloseTo(-2); expect(f.z).toBeCloseTo(12);
    const p = pose(10, 20, 5);
    expect(estimateAxialForce(torquesFromForce(jt, v(0, 0, 12)), p).axial).toBeCloseTo(12);
  });
  it('Kalman filter reduces noise of force_1', () => {
    const robot = new RobotController(seeded(7));
    robot.pose = pose(0, 0, surfaceHeight(0, 0) - 15);
    const bridge = new ForceBridge();
    const raw: number[] = [], filt: number[] = [];
    for (let i = 0; i < 400; i++) {
      robot.step(0.01); bridge.process(robot.force1);
      if (i > 100) { raw.push(robot.force1); filt.push(bridge.force2); }
    }
    const sd = (a: number[]) => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
    const mean = filt.reduce((s, x) => s + x, 0) / filt.length;
    expect(mean).toBeCloseTo(0.6 * 15 + 0.01 * 225, 0);
    expect(sd(filt)).toBeLessThan(sd(raw) / 2);
    expect(forceDeviation(12, 10)).toBe(2);
  });
  it('Kalman starts from the first measurement', () => {
    const k = new Kalman1D();
    expect(k.update(5)).toBe(5);
  });
});

describe('process 3 — AR anchor placement', () => {
  const head = { position: v(0, 1.6, 1), orientation: { x: 0, y: 0, z: 0, w: 1 } };
  it('uses robot registration over the probe', () => {
    const a = computeAnchor(pose(0, 0, 10), null, head, 'probe');
    expect(a.position.y).toBeGreaterThan(robotToWorld(v(0, 0, 10)).y);
    expect(worldToRobot(robotToWorld(v(1, 2, 3))).y).toBeCloseTo(2);
  });
  it('uses screen markers and falls back when they are lost', () => {
    const m: ScreenMarkers = [v(-0.2, 1.5, 0), v(0.2, 1.5, 0), v(0.2, 1.2, 0), v(-0.2, 1.2, 0)];
    const a = computeAnchor(pose(0, 0, 10), m, head, 'screen');
    expect(a.tracked).toBe(true);
    expect(a.position.x).toBeGreaterThan(0.2);
    const lost = computeAnchor(pose(0, 0, 10), null, head, 'screen', a);
    expect(lost.tracked).toBe(false);
    expect(lost.position).toEqual(a.position);
  });
  it('is head-relative in head mode', () => {
    const a = computeAnchor(pose(0, 0, 10), null, head, 'head');
    expect(a.position.z).toBeLessThan(head.position.z);
  });
});

describe('process 6 — vibrotactile pattern', () => {
  it('double pulses below target, single above, none near', () => {
    expect(vibrationPattern(5, -5).kind).toBe('double');
    expect(vibrationPattern(15, 5).kind).toBe('single');
    expect(vibrationPattern(10, 0.3).kind).toBe('none');
    expect(forceBand(-3)).toBe('below');
  });
  it('pause shortens as the deviation grows', () => {
    expect(vibrationPattern(8, -2).pauseMs).toBeGreaterThan(vibrationPattern(2, -8).pauseMs);
  });
});

describe('process 7 — force-limit protection', () => {
  it('evaluates force_1 against max_force', () => {
    expect(checkForceLimit(31, 30)).toBe('exceeded');
    expect(checkForceLimit(29, 30)).toBe('ok');
  });
  it('retracts 10 mm opposite to the applied force', () => {
    const r = retractPose(pose(0, 0, 0), v(0, 0, -20));
    expect(r.position.z).toBeCloseTo(10);
  });
  it('stops, retracts and latches until the dummy probe is re-synced', () => {
    const robot = new RobotController(seeded(3));
    robot.pose = pose(0, 0, 0);
    robot.execute(toRobotCommand(pose(0, 0, -40), 1));
    let minZ = Infinity;
    for (let i = 0; i < 400; i++) { robot.step(0.01); minZ = Math.min(minZ, robot.pose.position.z); }
    expect(robot.stopCount).toBe(1);
    expect(robot.status).toBe('stopped');
    expect(robot.pose.position.z - minZ).toBeGreaterThan(9);
    expect(robot.execute(toRobotCommand(pose(0, 0, -40), 2))).toBe(false);
    expect(robot.execute(toRobotCommand(structuredClone(robot.pose), 3))).toBe(true);
    expect(robot.status).toBe('ready');
  });
});

describe('ultrasound simulator', () => {
  it('is dark without contact and shows tissue in contact', () => {
    const buf = new Uint8ClampedArray(US_WIDTH * US_HEIGHT * 4);
    const mean = () => { let s = 0; for (let i = 0; i < buf.length; i += 4) s += buf[i]; return s / (buf.length / 4); };
    renderUltrasound(pose(0, 0, 60), 0, buf);
    const off = mean();
    renderUltrasound({ position: v(0, 0, surfaceHeight(0, 0) - 5), orientation: qFromAxisAngle(v(0, 0, 1), 0) }, 8, buf);
    expect(mean()).toBeGreaterThan(off * 3);
  });
});
