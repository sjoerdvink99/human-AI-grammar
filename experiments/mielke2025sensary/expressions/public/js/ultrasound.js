// @ts-check
/**
 * ultrasound_image_1 — produced by [tool_3 execute] in process 1 as part of the
 * robot's sensed output. A linear-array B-mode image of the phantom plane below
 * the probe: speckle fixed in tissue coordinates, depth attenuation, acoustic
 * shadows under bone, and coupling that depends on contact force and tilt.
 */
import { echoAt, surfaceNormal } from './sim/phantom.js';
import { probeAxis } from './sim/kinematics.js';

export const US = { cols: 128, rows: 160, width: 0.045, depth: 0.07 };

/** Deterministic hash noise in [0,1) for integer lattice coordinates. @param {number} i @param {number} j */
function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Speckle at a world point: bilinear interpolation of 0.4 mm lattice noise. @param {number} x @param {number} z */
function speckle(x, z) {
  const gx = x / 0.0004, gz = z / 0.0004;
  const i = Math.floor(gx), j = Math.floor(gz);
  const fx = gx - i, fz = gz - j;
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + d * fx * fz;
}

/**
 * Coupling quality 0..1 from contact force and probe tilt relative to the skin normal.
 * @param {number} contactForce N
 * @param {import('./state.js').TipPose} tip
 */
export function couplingQuality(contactForce, tip) {
  const force = Math.max(0, Math.min(1, (contactForce - 0.3) / 5));
  const n = surfaceNormal(tip.x);
  const a = probeAxis(tip.theta);
  const cosT = -(a.x * n.x + a.z * n.z);
  const tilt = Math.max(0, Math.min(1, (cosT - 0.82) / 0.13));
  return force * tilt;
}

/**
 * Render the B-mode image.
 * @param {import('./state.js').TipPose} tip probe pose (robot_pose_1)
 * @param {number} contactForce true contact force at the probe, N
 * @param {ImageData} out image of US.cols × US.rows
 * @param {number} t seconds (for electronic noise)
 */
export function renderUltrasound(tip, contactForce, out, t) {
  const a = probeAxis(tip.theta);
  const lat = { x: -a.z, z: a.x }; // perpendicular to the axis, pointing to the probe's right
  const q = couplingQuality(contactForce, tip);
  const data = out.data;
  const frameSeed = Math.floor(t * 30);
  for (let c = 0; c < US.cols; c++) {
    const u = (c / (US.cols - 1) - 0.5) * US.width;
    let atten = 1;
    for (let r = 0; r < US.rows; r++) {
      const v = (r / (US.rows - 1)) * US.depth;
      const wx = tip.x + u * lat.x + v * a.x;
      const wz = tip.z + u * lat.z + v * a.z;
      const e = echoAt(wx, wz);
      let val = 0;
      if (e.inside) {
        const sp = speckle(wx, wz);
        val = e.echo * (0.35 + 1.1 * sp) * atten * q;
        val *= 1.15 - 0.55 * (v / US.depth); // time-gain compensation not perfect
        if (e.shadow) atten *= 0.86;
      }
      val += 0.04 * hash(c + frameSeed * 131, r + frameSeed * 71); // electronic noise
      const g = Math.max(0, Math.min(255, Math.round(val * 255)));
      const k = (r * US.cols + c) * 4;
      data[k] = g; data[k + 1] = g; data[k + 2] = g; data[k + 3] = 255;
    }
  }
  return q;
}
