// Camera / ground-plane geometry shared by tool_1 (tracking) and tool_3 (placement).
// Conventions: metres, y up; a device pose looks toward -Z when yaw = 0; pitch < 0 looks down.
// Same rotation order as THREE.Euler 'YXZ' (yaw, then pitch).

/**
 * @typedef {{x:number,z:number,yaw:number,height:number,pitch:number,fovY:number,aspect:number}} DevicePose
 */

/** Ray through a normalized screen point (u,v ∈ [0,1], v = 0 at the top). */
export function screenToRay(u, v, pose) {
  const t = Math.tan(((pose.fovY ?? 60) * Math.PI) / 360);
  let x = (2 * u - 1) * t * (pose.aspect ?? 4 / 3);
  let y = (1 - 2 * v) * t;
  let z = -1;
  // pitch about X
  const cp = Math.cos(pose.pitch), sp = Math.sin(pose.pitch);
  [y, z] = [y * cp - z * sp, y * sp + z * cp];
  // yaw about Y
  const cy = Math.cos(pose.yaw), sy = Math.sin(pose.yaw);
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  const len = Math.hypot(x, y, z);
  return { origin: { x: pose.x, y: pose.height, z: pose.z }, dir: { x: x / len, y: y / len, z: z / len } };
}

/** Intersect a ray with the horizontal plane y = h; null when parallel or behind. */
export function intersectHorizontal(ray, h = 0) {
  if (Math.abs(ray.dir.y) < 1e-6) return null;
  const t = (h - ray.origin.y) / ray.dir.y;
  if (t <= 0 || t > 50) return null;
  return { x: ray.origin.x + ray.dir.x * t, y: h, z: ray.origin.z + ray.dir.z * t, distance: t };
}

/**
 * tool_1 translate: object_boxes_1 -> object_poses_1.
 * A detected object stands on the floor, so the bottom-centre of its box is projected onto y = 0
 * from the current device pose (monocular ground-plane estimate).
 */
export function boxesToPoses(boxes, pose) {
  const poses = [];
  for (const b of boxes) {
    const u = b.x + b.w / 2;
    const v = Math.min(1, b.y + b.h);
    const hit = intersectHorizontal(screenToRay(u, v, pose), 0);
    if (!hit) continue;
    poses.push({ label: b.label, confidence: b.confidence, position: { x: hit.x, y: 0, z: hit.z }, distance: hit.distance });
  }
  return poses;
}

export function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
