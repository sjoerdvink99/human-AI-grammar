// tool_3 — robot motion control software (simulated).
// Executes robot_command records (process 1), measures joint_torques, estimates the axial
// contact force force_1 from them (process 2, first step) and enforces the force limit (process 7).
import {
  add, dot, len, normalize, probeAxis, qAngleBetween, qNormalize, qSlerp, scale, sub, v, clamp,
  type Vec3,
} from '../shared/math';
import { surfaceHeight, surfaceNormal, tissueForce } from '../shared/phantom';
import { checkForceLimit, retractPose, DEFAULT_MAX_FORCE } from '../shared/forceLimit';
import type { ForceLimitCheck, JointTorques, Pose, RobotCommand, RobotStatus } from '../shared/types';

export const WORKSPACE = { x: [-200, 200], y: [-150, 150], z: [-60, 260] } as const;
export const RETRACT_SPEED = 25; // mm/s
export const TORQUE_NOISE = 0.25; // Nm (std dev)

/** Gaussian noise (Box–Muller) with an injectable RNG for tests. */
export function gaussian(rng: () => number = Math.random): number {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Transposed Jacobian (7×3, metres) of the simulated arm at a given tip position. */
export function jacobianT(p: Vec3): number[][] {
  const xm = p.x / 1000, ym = p.y / 1000, zm = p.z / 1000;
  return [
    [-ym, 0.45 + xm, 0],
    [0.35 + zm, 0, -0.45 - xm],
    [0.05 - ym * 0.5, 0.30 + zm, ym],
    [0, -0.32 - zm, 0.40 + xm * 0.5],
    [0.2 + zm * 0.5, 0.05, -0.10],
    [0.02, 0.18, 0.25 + zm * 0.2],
    [0.08, -0.04, 0.03],
  ];
}

function solve3(a: number[][], b: number[]): number[] {
  const det = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(a);
  if (Math.abs(d) < 1e-12) return [0, 0, 0];
  return [0, 1, 2].map((c) => det(a.map((row, r) => row.map((val, k) => (k === c ? b[r] : val)))) / d);
}

/** τ = Jᵀ F_ext */
export function torquesFromForce(jt: number[][], f: Vec3): number[] {
  return jt.map((row) => row[0] * f.x + row[1] * f.y + row[2] * f.z);
}

/** Least-squares external force from joint torques: F = (J Jᵀ)⁻¹ J τ. */
export function forceFromTorques(jt: number[][], tau: number[]): Vec3 {
  const jjt = [0, 1, 2].map((i) => [0, 1, 2].map((j) => jt.reduce((s, row) => s + row[i] * row[j], 0)));
  const jtau = [0, 1, 2].map((i) => jt.reduce((s, row, k) => s + row[i] * tau[k], 0));
  const [x, y, z] = solve3(jjt, jtau);
  return v(x, y, z);
}

/**
 * Process 2, tool_3 translate: joint_torques_1 → force_1.
 * Axial force = external force projected on the probe axis (positive when pressing into tissue).
 */
export function estimateAxialForce(tau: JointTorques, pose: Pose): { axial: number; vector: Vec3 } {
  const vector = forceFromTorques(jacobianT(pose.position), tau);
  const axial = -dot(vector, probeAxis(pose.orientation));
  return { axial, vector };
}

export interface ContactState { depth: number; externalForce: Vec3; inContact: boolean }

/** Simulated physics: tissue reaction force on the probe tip. */
export function contactAt(pose: Pose): ContactState {
  const { x, y, z } = pose.position;
  const depth = surfaceHeight(x, y) - z;
  if (depth <= 0) return { depth: 0, externalForce: v(0, 0, 0), inContact: false };
  return { depth, externalForce: scale(surfaceNormal(x, y), tissueForce(depth)), inContact: true };
}

export function clampToWorkspace(p: Vec3): Vec3 {
  return v(clamp(p.x, WORKSPACE.x[0], WORKSPACE.x[1]), clamp(p.y, WORKSPACE.y[0], WORKSPACE.y[1]), clamp(p.z, WORKSPACE.z[0], WORKSPACE.z[1]));
}

export const HOME_POSE: Pose = { position: v(0, 0, 80), orientation: { x: 0, y: 0, z: 0, w: 1 } };

export class RobotController {
  pose: Pose = structuredClone(HOME_POSE);
  status: RobotStatus = 'ready';
  maxForce = DEFAULT_MAX_FORCE;
  lastSeq = 0;
  stopCount = 0;
  jointTorques: JointTorques = new Array(7).fill(0);
  force1 = 0;
  forceVector: Vec3 = v(0, 0, 0);
  forceLimitCheck: ForceLimitCheck = 'ok';
  contact: ContactState = { depth: 0, externalForce: v(0, 0, 0), inContact: false };

  private command: RobotCommand | null = null;
  private retractTarget: Pose | null = null;

  constructor(private rng: () => number = Math.random) {}

  /** Process 1, tool_3 execute: accept a robot_command (ignored while the protective stop is latched). */
  execute(cmd: RobotCommand): boolean {
    if (this.status === 'retracting') return false;
    if (this.status === 'stopped') {
      // Latch is released once the AR app has re-synchronised its dummy probe with the robot.
      const dp = len(sub(cmd.target.position, this.pose.position));
      const da = qAngleBetween(cmd.target.orientation, this.pose.orientation);
      if (dp > 1 || da > 0.02) return false;
      this.status = 'ready';
    }
    this.lastSeq = cmd.seq;
    this.command = {
      ...cmd,
      target: { position: clampToWorkspace(cmd.target.position), orientation: qNormalize(cmd.target.orientation) },
    };
    return true;
  }

  /** Advance the simulation by dt seconds. */
  step(dt: number): void {
    // --- motion ---
    if (this.status === 'retracting' && this.retractTarget) {
      if (this.moveToward(this.retractTarget, RETRACT_SPEED, 1, dt)) {
        this.status = 'stopped';
        this.retractTarget = null;
      }
    } else if (this.status !== 'stopped' && this.command) {
      const arrived = this.moveToward(this.command.target, this.command.maxLinVel, this.command.maxAngVel, dt);
      this.status = arrived ? 'ready' : 'moving';
    }

    // --- sensing: joint torques from the (simulated) tissue reaction ---
    this.contact = contactAt(this.pose);
    const jt = jacobianT(this.pose.position);
    this.jointTorques = torquesFromForce(jt, this.contact.externalForce).map((t) => t + gaussian(this.rng) * TORQUE_NOISE);

    // --- process 2, tool_3 translate: joint_torques_1 → force_1 ---
    const est = estimateAxialForce(this.jointTorques, this.pose);
    this.force1 = est.axial;
    this.forceVector = est.vector;

    // --- process 7: tool_3 evaluate, then tool_3 execute ---
    this.forceLimitCheck = checkForceLimit(this.force1, this.maxForce);
    if (this.forceLimitCheck === 'exceeded' && this.status !== 'retracting') this.protectiveRetract();
  }

  /** Process 7, tool_3 execute: stop the interaction and retract 10 mm opposite to the applied force. */
  protectiveRetract(): void {
    // Force applied by the probe on the patient = −(external force on the probe).
    const applied = scale(this.forceVector, -1);
    const dir = len(applied) > 1e-6 ? applied : scale(probeAxis(this.pose.orientation), 1);
    this.retractTarget = retractPose(this.pose, dir);
    this.retractTarget.position = clampToWorkspace(this.retractTarget.position);
    this.command = null;
    this.status = 'retracting';
    this.stopCount++;
  }

  private moveToward(target: Pose, maxLinVel: number, maxAngVel: number, dt: number): boolean {
    const d = sub(target.position, this.pose.position);
    const dist = len(d);
    const maxStep = maxLinVel * dt;
    this.pose.position = dist <= maxStep ? { ...target.position } : add(this.pose.position, scale(normalize(d), maxStep));
    const ang = qAngleBetween(this.pose.orientation, target.orientation);
    const maxRot = maxAngVel * dt;
    this.pose.orientation = ang <= maxRot ? { ...target.orientation } : qSlerp(this.pose.orientation, target.orientation, maxRot / ang);
    return dist <= maxStep && ang <= maxRot;
  }
}
