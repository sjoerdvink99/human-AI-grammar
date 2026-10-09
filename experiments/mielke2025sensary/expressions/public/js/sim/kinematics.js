// @ts-check
/**
 * Planar 3-DoF robot arm holding the ultrasound probe.
 * World frame: x to the right, z up, metres. The probe angle `theta` is the tilt
 * of the probe axis from straight down (theta = 0 points along −z).
 */

export const ROBOT = {
  base: { x: -0.36, z: 0.14 },
  links: [0.3, 0.26, 0.12], // last link = flange + probe, ends at the probe tip
};

/** @typedef {{x:number, z:number, theta:number}} TipPose */

/** Probe pointing direction (into the tissue) for a tilt angle. @param {number} theta */
export const probeAxis = (theta) => ({ x: Math.sin(theta), z: -Math.cos(theta) });

/**
 * Forward kinematics.
 * @param {number[]} q absolute q1, relative q2, q3 (rad)
 * @returns {{joints:{x:number,z:number}[], tip:TipPose}}
 */
export function forwardKinematics(q) {
  const [l1, l2, l3] = ROBOT.links;
  const a1 = q[0], a12 = q[0] + q[1], a123 = a12 + q[2];
  const p0 = { ...ROBOT.base };
  const p1 = { x: p0.x + l1 * Math.cos(a1), z: p0.z + l1 * Math.sin(a1) };
  const p2 = { x: p1.x + l2 * Math.cos(a12), z: p1.z + l2 * Math.sin(a12) };
  const p3 = { x: p2.x + l3 * Math.cos(a123), z: p2.z + l3 * Math.sin(a123) };
  return { joints: [p0, p1, p2, p3], tip: { x: p3.x, z: p3.z, theta: a123 + Math.PI / 2 } };
}

/**
 * Inverse kinematics (elbow up). Unreachable wrist positions are clamped to the reach.
 * @param {TipPose} tip
 * @returns {number[]}
 */
export function inverseKinematics(tip) {
  const [l1, l2, l3] = ROBOT.links;
  const a = probeAxis(tip.theta);
  let wx = tip.x - l3 * a.x - ROBOT.base.x;
  let wz = tip.z - l3 * a.z - ROBOT.base.z;
  let d = Math.hypot(wx, wz);
  const dMax = l1 + l2 - 1e-4, dMin = Math.abs(l1 - l2) + 1e-4;
  if (d > dMax || d < dMin) {
    const s = (d > dMax ? dMax : dMin) / d;
    wx *= s; wz *= s; d = Math.hypot(wx, wz);
  }
  const c2 = (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2);
  const q2 = -Math.acos(Math.max(-1, Math.min(1, c2)));
  const q1 = Math.atan2(wz, wx) - Math.atan2(l2 * Math.sin(q2), l1 + l2 * Math.cos(q2));
  const phi = tip.theta - Math.PI / 2;
  return [q1, q2, phi - q1 - q2];
}

/**
 * Geometric Jacobian of the tip (x, z, phi) w.r.t. q.
 * @param {number[]} q
 * @returns {number[][]}
 */
export function jacobian(q) {
  const [l1, l2, l3] = ROBOT.links;
  const a1 = q[0], a12 = q[0] + q[1], a123 = a12 + q[2];
  const s1 = Math.sin(a1), c1 = Math.cos(a1);
  const s12 = Math.sin(a12), c12 = Math.cos(a12);
  const s123 = Math.sin(a123), c123 = Math.cos(a123);
  return [
    [-l1 * s1 - l2 * s12 - l3 * s123, -l2 * s12 - l3 * s123, -l3 * s123],
    [l1 * c1 + l2 * c12 + l3 * c123, l2 * c12 + l3 * c123, l3 * c123],
    [1, 1, 1],
  ];
}
