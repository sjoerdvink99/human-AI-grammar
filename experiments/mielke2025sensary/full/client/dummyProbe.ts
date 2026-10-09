// Process 1, tool_1 translate: hand_motion_1 + control_mode_1 (+ robot_pose_1) → dummy_probe_pose_1
import { add, dot, probeAxis, qFromAxisAngle, qMul, qNormalize, v, len } from '../shared/math';
import type { ControlMode, HandMotion, Pose } from '../shared/types';

export const MAX_TILT_RAD = (50 * Math.PI) / 180;

export function applyHandMotion(pose: Pose, motion: HandMotion, mode: ControlMode): Pose {
  if (mode === 'idle') return pose;
  if (mode === 'translate') {
    return { position: add(pose.position, v(motion.dx, motion.dy, motion.dz)), orientation: pose.orientation };
  }
  // rotate about the probe tip: tilt about horizontal robot-frame axes, twist about the probe axis
  let q = pose.orientation;
  const tilt = v(motion.drx, motion.dry, 0);
  const tiltAngle = len(tilt);
  if (tiltAngle > 1e-9) q = qMul(qFromAxisAngle(tilt, tiltAngle), q);
  if (Math.abs(motion.drz) > 1e-9) q = qMul(q, qFromAxisAngle(v(0, 0, 1), motion.drz));
  q = qNormalize(q);
  // keep the probe pointing downwards within the tilt limit
  const axis = probeAxis(q);
  if (Math.acos(Math.max(-1, Math.min(1, -dot(axis, v(0, 0, 1))))) > MAX_TILT_RAD) {
    q = pose.orientation;
    if (Math.abs(motion.drz) > 1e-9) q = qNormalize(qMul(q, qFromAxisAngle(v(0, 0, 1), motion.drz)));
  }
  return { position: pose.position, orientation: q };
}
