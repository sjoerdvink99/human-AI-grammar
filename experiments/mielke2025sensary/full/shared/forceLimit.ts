// Process 7, tool_3 evaluate: force_1 + max_force_1 → force_limit_check_1.
import { add, normalize, scale, type Vec3 } from './math';
import type { ForceLimitCheck, Pose } from './types';

export const DEFAULT_MAX_FORCE = 30; // N
export const RETRACT_MM = 10;

export function checkForceLimit(force: number, maxForce: number): ForceLimitCheck {
  return force > maxForce ? 'exceeded' : 'ok';
}

/**
 * tool_3 execute: retract target 10 mm opposite to the force the probe applies to the patient.
 * `appliedForce` is the force applied by the probe on the tissue (robot frame).
 */
export function retractPose(pose: Pose, appliedForce: Vec3, distanceMm = RETRACT_MM): Pose {
  const dir = normalize(scale(appliedForce, -1));
  return { position: add(pose.position, scale(dir, distanceMm)), orientation: { ...pose.orientation } };
}
