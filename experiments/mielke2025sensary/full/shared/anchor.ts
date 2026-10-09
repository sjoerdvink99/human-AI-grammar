// Process 3, tool_1 translate:
// robot_pose_1 + screen_markers_1 + head_pose_1 + placement_1 → visual_anchor_1
//   screen → screen-marker tracking (display beside the ultrasound image)
//   probe  → registered robot positioning (display over the physical probe)
//   head   → head-relative positioning (display in the operator's field of view)
import { add, cross, normalize, qRotate, scale, sub, v, type Quat, type Vec3 } from './math';
import type { Placement, Pose, VisualAnchor } from './types';

/** Registration robot base frame (mm, z up) → AR world (m, y up). Calibrated once. */
export const REGISTRATION = { origin: v(0, 0.8, 0) };

export function robotToWorld(p: Vec3): Vec3 {
  return v(p.x / 1000 + REGISTRATION.origin.x, p.z / 1000 + REGISTRATION.origin.y, -p.y / 1000 + REGISTRATION.origin.z);
}
export function worldToRobot(p: Vec3): Vec3 {
  return v((p.x - REGISTRATION.origin.x) * 1000, -(p.z - REGISTRATION.origin.z) * 1000, (p.y - REGISTRATION.origin.y) * 1000);
}
/** Direction (not point) robot → world. */
export function robotDirToWorld(d: Vec3): Vec3 {
  return v(d.x, d.z, -d.y);
}
export function worldDirToRobot(d: Vec3): Vec3 {
  return v(d.x, -d.z, d.y);
}

/** Head pose in world coordinates (the AR headset / camera). */
export interface HeadPose { position: Vec3; orientation: Quat }

/** Detected screen markers (world positions of the four corner markers TL, TR, BR, BL) or null if not visible. */
export type ScreenMarkers = [Vec3, Vec3, Vec3, Vec3] | null;

export function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const m00 = x.x, m01 = y.x, m02 = z.x;
  const m10 = x.y, m11 = y.y, m12 = z.y;
  const m20 = x.z, m21 = y.z, m22 = z.z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return { w: 0.25 / s, x: (m21 - m12) * s, y: (m02 - m20) * s, z: (m10 - m01) * s };
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return { w: (m21 - m12) / s, x: 0.25 * s, y: (m01 + m10) / s, z: (m02 + m20) / s };
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return { w: (m02 - m20) / s, x: (m01 + m10) / s, y: 0.25 * s, z: (m12 + m21) / s };
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: 0.25 * s };
}

/** Yaw-only orientation facing from `from` towards `to` (for billboarding at a world point). */
function facing(from: Vec3, to: Vec3): Quat {
  const d = sub(to, from);
  const z = normalize(v(d.x, 0, d.z));
  const y = v(0, 1, 0);
  const x = normalize(cross(y, z));
  return quatFromBasis(x, y, z);
}

export const ANCHOR_OFFSETS = {
  screenSide: 0.16,     // m to the right of the screen edge
  aboveProbe: 0.11,     // m above the probe tip
  head: v(0.24, -0.1, -0.75), // in the head frame (x right, y up, -z forward)
};

export function computeAnchor(
  robotPose: Pose,
  markers: ScreenMarkers,
  head: HeadPose,
  placement: Placement,
  previous?: VisualAnchor,
): VisualAnchor {
  if (placement === 'screen') {
    if (!markers) {
      // tracking lost: keep the last screen anchor if any
      if (previous && previous.placement === 'screen') return { ...previous, tracked: false };
      return { placement, position: v(0, 1.2, -0.5), orientation: { x: 0, y: 0, z: 0, w: 1 }, tracked: false };
    }
    const [tl, tr, br, bl] = markers;
    const right = normalize(sub(tr, tl));
    const up = normalize(sub(tl, bl));
    const normal = normalize(cross(right, up));
    const edgeMid = scale(add(tr, br), 0.5);
    const position = add(add(edgeMid, scale(right, ANCHOR_OFFSETS.screenSide)), scale(normal, 0.02));
    return { placement, position, orientation: quatFromBasis(right, up, normal), tracked: true };
  }
  if (placement === 'probe') {
    const tip = robotToWorld(robotPose.position);
    const position = add(tip, v(0, ANCHOR_OFFSETS.aboveProbe, 0));
    return { placement, position, orientation: facing(position, head.position), tracked: true };
  }
  const position = add(head.position, qRotate(head.orientation, ANCHOR_OFFSETS.head));
  return { placement, position, orientation: { ...head.orientation }, tracked: true };
}
