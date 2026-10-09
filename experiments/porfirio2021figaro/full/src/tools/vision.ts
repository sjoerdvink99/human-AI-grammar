// [tool_2 extract]: computer-vision tracking of the figurines from tabletop camera frames.
// figurine_motions (what the camera sees) → tracked_motions (x, y, θ per figurine).
import type { Figurine, TrackedPose } from "../../shared/types.ts";
import { MARKERS, type RGB } from "./markers.ts";

export interface Frame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const TOL = 8;
const close = (d: Uint8ClampedArray, i: number, c: RGB) =>
  Math.abs(d[i] - c[0]) <= TOL && Math.abs(d[i + 1] - c[1]) <= TOL && Math.abs(d[i + 2] - c[2]) <= TOL;

/** Detects both figurines by colour-marker segmentation; returns one pose per figurine found. */
export function trackFigurines(frame: Frame, t: number, step = 2): TrackedPose[] {
  const acc: Record<Figurine, { bx: number; by: number; bn: number; hx: number; hy: number; hn: number }> = {
    human: { bx: 0, by: 0, bn: 0, hx: 0, hy: 0, hn: 0 },
    robot: { bx: 0, by: 0, bn: 0, hx: 0, hy: 0, hn: 0 },
  };
  const { data, width, height } = frame;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      for (const who of ["human", "robot"] as Figurine[]) {
        const m = MARKERS[who];
        const a = acc[who];
        if (close(data, i, m.body)) {
          a.bx += x;
          a.by += y;
          a.bn++;
        } else if (close(data, i, m.heading)) {
          a.hx += x;
          a.hy += y;
          a.hn++;
        }
      }
    }
  }
  const out: TrackedPose[] = [];
  for (const who of ["human", "robot"] as Figurine[]) {
    const a = acc[who];
    if (a.bn + a.hn < 4) continue; // not visible
    // The body centroid is biased away from the occluding heading dot; use the union of both blobs as centre.
    const cx = (a.bx + a.hx) / (a.bn + a.hn);
    const cy = (a.by + a.hy) / (a.bn + a.hn);
    let theta = 0;
    if (a.hn > 0) theta = Math.atan2(a.hy / a.hn - cy, a.hx / a.hn - cx);
    out.push({ t, figurine: who, x: Math.round(cx), y: Math.round(cy), theta: Math.round(theta * 100) / 100 });
  }
  return out;
}

/** Keeps a pose only if it moved or turned noticeably since the last kept pose of that figurine. */
export function appendIfMoved(track: TrackedPose[], poses: TrackedPose[], minDist = 3, minTurn = 0.15) {
  for (const p of poses) {
    let last: TrackedPose | undefined;
    for (let i = track.length - 1; i >= 0; i--) if (track[i].figurine === p.figurine) { last = track[i]; break; }
    if (!last) { track.push(p); continue; }
    let dTheta = Math.abs(p.theta - last.theta);
    if (dTheta > Math.PI) dTheta = 2 * Math.PI - dTheta;
    if (Math.hypot(p.x - last.x, p.y - last.y) >= minDist || dTheta >= minTurn) track.push(p);
  }
}
