// @ts-check
/**
 * Process 2 — force estimation.
 *  (joint_torques_1 + target_force_1)
 *  -> [tool_3 translate] translateTorquesToForce   -> force_1
 *  -> [tool_2 modify]    modifyForceFilter          -> force_2
 *  -> [tool_2 translate] translateForceDeviation    -> force_deviation_1
 */
import { jacobian, probeAxis } from './sim/kinematics.js';
import { solveLinear, transpose } from './sim/math.js';

/** @typedef {import('./state.js').ForceEstimate} ForceEstimate */

/**
 * [tool_3 translate] joint_torques_1 -> force_1
 * Solves Jᵀ w = τ for the tip wrench w = (fx, fz, m) and reports the axial
 * contact force (component pushing back along the probe axis).
 * @param {number[]} tau joint torques, N·m
 * @param {number[]} q joint angles of robot_pose
 * @param {number} theta probe tilt of robot_pose
 * @returns {ForceEstimate}
 */
export function translateTorquesToForce(tau, q, theta) {
  const [fx, fz, m] = solveLinear(transpose(jacobian(q)), tau);
  const a = probeAxis(theta);
  return { fx, fz, m, axial: -(fx * a.x + fz * a.z) };
}

/**
 * [tool_2 modify] force_1 -> force_2: first-order low-pass filter.
 * @param {number} previous force_2 from the previous tick
 * @param {number} raw force_1 axial value
 * @param {number} dt seconds
 * @param {number} [cutoffHz]
 */
export function modifyForceFilter(previous, raw, dt, cutoffHz = 4) {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const alpha = dt / (dt + rc);
  return previous + alpha * (raw - previous);
}

/**
 * [tool_2 translate] force_2 + target_force_1 -> force_deviation_1
 * @param {number} force force_2, N
 * @param {number} target target_force_1, N
 */
export function translateForceDeviation(force, target) {
  return force - target;
}
