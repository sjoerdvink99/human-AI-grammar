// @ts-check
/**
 * Process 3 — visual anchoring in the operator's headset view.
 *  (robot_pose_1 + screen_markers_1 + head_pose_1 + placement_1)
 *  -> [tool_1 translate] translateVisualAnchor
 *  -> (visual_anchor_1)
 * The headset sees the operator's monitor. Four fiducial markers on the monitor
 * corners are detected in the headset image (detectScreenMarkers); a homography
 * from monitor content pixels to headset pixels places feedback on the monitor.
 */
import { solveLinear } from './sim/math.js';
import { probeAxis } from './sim/kinematics.js';

/** @typedef {import('./state.js').HeadPose} HeadPose */
/** @typedef {import('./state.js').Marker} Marker */
/** @typedef {import('./state.js').Placement} Placement */
/** @typedef {import('./state.js').VisualAnchor} VisualAnchor */
/** @typedef {{x:number, y:number}} Pt */

/** Headset view (pixels) and its pinhole focal length. */
export const VIEW = { w: 960, h: 600, f: 820 };
/** Monitor in the operator's room, metres, in the frame of the neutral head pose (y up, z forward). */
export const MONITOR = { cx: 0, cy: -0.02, cz: 0.92, width: 0.8, height: 0.45 };
/** Monitor content layout, in content pixels. */
export const CONTENT = { w: 1280, h: 720 };
export const MARKER_SIZE = 56;
/** Marker centres (ids 0..3, clockwise from top-left). */
export const MARKERS = [
  { id: 0, x: 40, y: 40 },
  { id: 1, x: 1240, y: 40 },
  { id: 2, x: 1240, y: 680 },
  { id: 3, x: 40, y: 680 },
];
/** Regions on the monitor: remote camera view of the robot, and the ultrasound image. */
export const SCENE_REGION = { x: 90, y: 70, w: 580, h: 580 };
export const US_REGION = { x: 770, y: 90, w: 400, h: 500 };
/** World window shown in the robot scene view (metres). */
export const SCENE_WORLD = { xMin: -0.42, xMax: 0.24, zMin: -0.04 };

/** World (robot frame, metres) -> scene canvas pixels (SCENE_REGION.w × h). @param {number} x @param {number} z */
export function worldToScene(x, z) {
  const s = SCENE_REGION.w / (SCENE_WORLD.xMax - SCENE_WORLD.xMin);
  return { x: (x - SCENE_WORLD.xMin) * s, y: SCENE_REGION.h - (z - SCENE_WORLD.zMin) * s };
}

/** @param {number} x @param {number} z */
const worldToContent = (x, z) => {
  const p = worldToScene(x, z);
  return { x: SCENE_REGION.x + p.x, y: SCENE_REGION.y + p.y };
};

/**
 * Pinhole projection of a room point (metres) into the headset view.
 * @param {HeadPose} head
 * @param {{x:number,y:number,z:number}} P
 * @returns {{x:number, y:number, depth:number}}
 */
export function projectPoint(head, P) {
  const dx = P.x - head.x, dy = P.y - head.y, dz = P.z - head.z;
  const cy = Math.cos(head.yaw), sy = Math.sin(head.yaw);
  const x1 = cy * dx - sy * dz;
  const z1 = sy * dx + cy * dz;
  const cp = Math.cos(head.pitch), sp = Math.sin(head.pitch);
  const y2 = cp * dy - sp * z1;
  const z2 = sp * dy + cp * z1;
  return { x: VIEW.w / 2 + (VIEW.f * x1) / z2, y: VIEW.h / 2 - (VIEW.f * y2) / z2, depth: z2 };
}

/** Monitor content pixel -> room point. @param {Pt} c */
export function contentToRoom(c) {
  return {
    x: MONITOR.cx + (c.x / CONTENT.w - 0.5) * MONITOR.width,
    y: MONITOR.cy - (c.y / CONTENT.h - 0.5) * MONITOR.height,
    z: MONITOR.cz,
  };
}

/**
 * Detect the fiducial markers in the headset image. Simulated: the true
 * marker projections plus detection jitter; markers outside the view or behind
 * the camera are not detected.
 * @param {HeadPose} head
 * @param {() => number} [rand]
 * @returns {Marker[]}
 */
export function detectScreenMarkers(head, rand = Math.random) {
  /** @type {Marker[]} */
  const found = [];
  const half = MARKER_SIZE / 2;
  for (const m of MARKERS) {
    const corners = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([ox, oy]) =>
      projectPoint(head, contentToRoom({ x: m.x + ox, y: m.y + oy })),
    );
    const visible = corners.every((p) => p.depth > 0.05 && p.x >= 0 && p.x <= VIEW.w && p.y >= 0 && p.y <= VIEW.h);
    if (!visible) continue;
    const c = projectPoint(head, contentToRoom(m));
    found.push({ id: m.id, x: c.x + (rand() - 0.5) * 0.6, y: c.y + (rand() - 0.5) * 0.6 });
  }
  return found;
}

/**
 * 4-point homography (DLT with h33 = 1) mapping src -> dst.
 * @param {Pt[]} src @param {Pt[]} dst
 * @returns {number[]} row-major 3×3
 */
export function computeHomography(src, dst) {
  /** @type {number[][]} */
  const A = [];
  /** @type {number[]} */
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return [...solveLinear(A, b), 1];
}

/** @param {number[]} H @param {Pt} p @returns {Pt} */
export function applyHomography(H, p) {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** Noise-free content -> view homography used to draw the monitor itself. @param {HeadPose} head */
export function monitorHomography(head) {
  const corners = [{ x: 0, y: 0 }, { x: CONTENT.w, y: 0 }, { x: CONTENT.w, y: CONTENT.h }, { x: 0, y: CONTENT.h }];
  return computeHomography(corners, corners.map((c) => projectPoint(head, contentToRoom(c))));
}

/** View pixels per content pixel at the neutral head pose; anchor scale is relative to this. */
const NOMINAL_SCALE = (() => {
  const H = monitorHomography({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
  const c = { x: CONTENT.w / 2, y: CONTENT.h / 2 };
  const a = applyHomography(H, c), b = applyHomography(H, { x: c.x + 100, y: c.y });
  return Math.hypot(b.x - a.x, b.y - a.y) / 100;
})();

export const HEAD_LOCKED = { x: VIEW.w * 0.86, y: VIEW.h * 0.5 };

/**
 * [tool_1 translate] robot_pose_1 + screen_markers_1 + head_pose_1 + placement_1 -> visual_anchor_1
 * @param {import('./state.js').RobotPose} robotPose
 * @param {Marker[]} markers detected markers
 * @param {HeadPose} head head_pose_1 (used for the head-locked placement)
 * @param {Placement} placement
 * @returns {VisualAnchor}
 */
export function translateVisualAnchor(robotPose, markers, head, placement) {
  void head; // head-locked anchors are fixed in the view frame, which already moves with head_pose
  const headLocked = { ...HEAD_LOCKED, scale: 1, axis: { x: 0, y: 1 } };
  if (placement === 'head') return { ...headLocked, placement, tracked: true };
  if (markers.length < 4) return { ...headLocked, placement, tracked: false };
  const byId = [...markers].sort((a, b) => a.id - b.id);
  const H = computeHomography(MARKERS, byId);
  /** @type {Pt} */
  let p;
  /** @type {Pt} */
  let axis = { x: 0, y: 1 };
  if (placement === 'probe') {
    const t = robotPose.tip;
    const a = probeAxis(t.theta);
    const tipC = worldToContent(t.x, t.z);
    const upC = worldToContent(t.x - 0.05 * a.x, t.z - 0.05 * a.z);
    // place the feedback beside the probe handle, to the right
    p = { x: upC.x + 70, y: upC.y };
    const v0 = applyHomography(H, upC), v1 = applyHomography(H, tipC);
    const n = Math.hypot(v1.x - v0.x, v1.y - v0.y) || 1;
    axis = { x: (v1.x - v0.x) / n, y: (v1.y - v0.y) / n };
  } else {
    p = { x: US_REGION.x - 50, y: US_REGION.y + US_REGION.h / 2 };
  }
  const v = applyHomography(H, p);
  const v2 = applyHomography(H, { x: p.x + 100, y: p.y });
  const scale = Math.hypot(v2.x - v.x, v2.y - v.y) / 100 / NOMINAL_SCALE;
  return { x: v.x, y: v.y, scale, axis, placement, tracked: true };
}
