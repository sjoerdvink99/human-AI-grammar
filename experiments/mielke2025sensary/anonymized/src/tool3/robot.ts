// tool_3: the (simulated) robot. Executes r7 commands, producing new r1 (pose), r2 (camera view, see camera.ts)
// and r3 (raw sensor readings). Also executes the P7 safety retreat (r21 + r1 → r1_2).
import type { R1Pose, R3RawReading, R7Command, R21Safety } from '../state';
import { gaussian, isBlocked, mulberry32, trueConcentration, type World } from './world';

export const ROBOT_RADIUS = 0.6;
const TURN_RATE = Math.PI; // rad/s
const SAMPLE_PERIOD = 0.25; // s of simulated time between raw readings

export type RobotStatus = 'idle' | 'moving' | 'blocked' | 'retreating';

export class Robot {
  r1: R1Pose;
  /** r3: raw reading stream (all readings so far, newest last). */
  r3: R3RawReading[] = [];
  command: R7Command | null = null;
  status: RobotStatus = 'idle';
  private waypointIndex = 0;
  private time = 0;
  private sinceSample = SAMPLE_PERIOD;
  private rand: () => number;
  /** Poses at which the last raw reading was evaluated safe; used by retreat. */
  private safeTrail: R1Pose[] = [];

  constructor(
    private world: World,
    start: R1Pose = { x: 6, y: 6, heading: 0 },
    seed = 7,
  ) {
    this.r1 = { ...start };
    this.rand = mulberry32(seed);
    this.safeTrail.push({ ...start });
  }

  /** tool_3 execute: accept an r7 command. Replaces any active command. */
  execute(cmd: R7Command): void {
    this.command = cmd;
    this.waypointIndex = 0;
    this.status = cmd.waypoints.length ? 'moving' : 'idle';
  }

  stop(): void {
    this.command = null;
    this.status = 'idle';
  }

  /**
   * Advance simulated time by dt seconds. Returns the raw readings (r3 items) produced during this tick.
   */
  tick(dt: number): R3RawReading[] {
    this.time += dt;
    if (this.command && this.status !== 'blocked') this.advance(dt);
    const produced: R3RawReading[] = [];
    this.sinceSample += dt;
    while (this.sinceSample >= SAMPLE_PERIOD) {
      this.sinceSample -= SAMPLE_PERIOD;
      const reading = this.sense();
      this.r3.push(reading);
      produced.push(reading);
    }
    return produced;
  }

  private advance(dt: number): void {
    const cmd = this.command!;
    const target = cmd.waypoints[this.waypointIndex];
    if (!target) {
      this.command = null;
      this.status = 'idle';
      return;
    }
    const dx = target.x - this.r1.x;
    const dy = target.y - this.r1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.15) {
      this.waypointIndex++;
      if (this.waypointIndex >= cmd.waypoints.length) {
        this.command = null;
        this.status = 'idle';
      }
      return;
    }
    const desired = Math.atan2(dy, dx);
    let diff = normalizeAngle(desired - this.r1.heading);
    const maxTurn = TURN_RATE * dt;
    diff = Math.max(-maxTurn, Math.min(maxTurn, diff));
    this.r1 = { ...this.r1, heading: normalizeAngle(this.r1.heading + diff) };
    // drive only when roughly facing the waypoint
    if (Math.abs(normalizeAngle(desired - this.r1.heading)) < 0.5) {
      const step = Math.min(dist, cmd.speed * dt);
      const nx = this.r1.x + Math.cos(this.r1.heading) * step;
      const ny = this.r1.y + Math.sin(this.r1.heading) * step;
      if (isBlocked(this.world, nx, ny, ROBOT_RADIUS * 0.8)) {
        this.status = 'blocked';
        this.command = null;
        return;
      }
      this.r1 = { ...this.r1, x: nx, y: ny };
    }
  }

  /** Raw sensor model: counts = ppm / gain + offset + noise, with occasional spikes. */
  private sense(): R3RawReading {
    const ppm = trueConcentration(this.world, this.r1.x, this.r1.y);
    let raw = ppm / this.world.trueGain + this.world.trueOffset + gaussian(this.rand) * this.world.noiseCounts;
    if (this.rand() < this.world.spikeProbability) raw += (this.rand() < 0.5 ? -1 : 1) * (80 + this.rand() * 120);
    return { t: round(this.time, 3), x: this.r1.x, y: this.r1.y, raw: Math.round(raw) };
  }

  /** Record the outcome of a P7 safety evaluation at the current pose. */
  noteSafety(r21: R21Safety): void {
    if (r21 === 'safe') {
      const last = this.safeTrail[this.safeTrail.length - 1];
      if (!last || Math.hypot(last.x - this.r1.x, last.y - this.r1.y) > 0.5) this.safeTrail.push({ ...this.r1 });
      if (this.safeTrail.length > 200) this.safeTrail.shift();
    }
  }

  /**
   * P7 tool_3 execute: r21 + r1_1 → r1_2. On 'danger' the robot aborts its command and drives back along its
   * own trail to the last pose that was evaluated safe. Returns true if a retreat was started.
   */
  retreat(r21: R21Safety): boolean {
    if (r21 !== 'danger' || this.status === 'retreating') return false;
    // walk the safe trail backwards: the robot reached each of these, so the way back is free.
    const back = [...this.safeTrail].reverse().slice(0, 6).map((p) => ({ x: p.x, y: p.y }));
    if (!back.length) {
      this.stop();
      return true;
    }
    this.command = { id: -1, type: 'follow_path', mode: 'direct', waypoints: back, speed: 1.5 };
    this.waypointIndex = 0;
    this.status = 'retreating';
    return true;
  }

  /** Waypoints of the active command not yet reached. */
  get remaining(): { x: number; y: number }[] {
    return this.command ? this.command.waypoints.slice(this.waypointIndex) : [];
  }

  get elapsed(): number {
    return this.time;
  }
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function round(v: number, d: number): number {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}
