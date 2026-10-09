// @ts-check
/**
 * Process 7 — force limit safety.
 *  (force_1 + max_force_1 + robot_pose_1)
 *  -> [tool_3 evaluate] evaluateForceLimit -> force_limit_check_1
 *  -> [tool_3 execute]  executeRetract     -> robot_pose_2
 * Uses the raw (unfiltered) force_1 so the check is not delayed by the filter.
 */
import { makeRobotPose } from './state.js';
import { probeAxis } from './sim/kinematics.js';

export const RETRACT_DISTANCE = 0.02; // m along the probe axis

/**
 * [tool_3 evaluate]
 * @param {number} force force_1 axial, N
 * @param {number} maxForce max_force_1, N
 * @returns {'ok'|'exceeded'}
 */
export function evaluateForceLimit(force, maxForce) {
  return force > maxForce ? 'exceeded' : 'ok';
}

/**
 * [tool_3 execute] force_limit_check_1 + robot_pose_1 -> robot_pose_2
 * When the limit is exceeded the probe is pulled back along its axis and a
 * latch keeps it there until the operator lifts the dummy probe above it.
 * @param {'ok'|'exceeded'} check
 * @param {import('./state.js').RobotPose} pose robot_pose_1
 * @param {{latched:boolean, ceilingZ:number, retracts:number}} safety mutated
 * @returns {import('./state.js').RobotPose} robot_pose_2 (same object when no action)
 */
export function executeRetract(check, pose, safety) {
  if (check !== 'exceeded') return pose;
  const a = probeAxis(pose.tip.theta);
  const tip = {
    x: pose.tip.x - RETRACT_DISTANCE * a.x,
    z: pose.tip.z - RETRACT_DISTANCE * a.z,
    theta: pose.tip.theta,
  };
  safety.latched = true;
  safety.ceilingZ = tip.z;
  safety.retracts += 1;
  return makeRobotPose(tip);
}
