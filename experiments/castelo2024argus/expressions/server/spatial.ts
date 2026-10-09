// Process 6 tool steps.
//   session -> [tool compose] -> world_cloud + gaze_points* + object_positions* + gaze_heatmap
//   spatial_view + gaze_point -> [tool match] -> frame_2 + frame_predictions
import type { SessionStore } from "./recorder.ts";
import { selectAtTimestamp } from "./temporal.ts";
import { TABLE_Y, pixelRay, rayPlaneY } from "../shared/geometry.ts";
import { FRAME_HEIGHT, FRAME_WIDTH, type MatchedFrame, type Session, type SpatialData, type Vec3 } from "../shared/types.ts";

const VOXEL = 0.02;
const HEAT_CELL = 0.05;

export function composeSpatial(store: SessionStore, s: Session): SpatialData {
  // world_cloud: union of all depth samples, voxel-downsampled
  const vox = new Map<string, { p: Vec3; c: [number, number, number]; n: number }>();
  for (const pts of store.depth(s.id)) {
    for (const q of pts) {
      const key = q.p.map((v) => Math.round(v / VOXEL)).join(",");
      const cur = vox.get(key);
      if (cur) {
        cur.n++;
        for (let k = 0; k < 3; k++) cur.p[k] += (q.p[k] - cur.p[k]) / cur.n;
      } else vox.set(key, { p: [...q.p] as Vec3, c: q.c, n: 1 });
    }
  }
  const positions: number[] = [];
  const colors: number[] = [];
  for (const v of vox.values()) {
    positions.push(...v.p);
    colors.push(v.c[0] / 255, v.c[1] / 255, v.c[2] / 255);
  }

  // gaze_points: gaze ray hit with the work surface (or 1 m along the ray if it misses)
  const gazePoints = s.frames.map((f) => {
    const g = f.gaze;
    const hit = rayPlaneY(g.origin, g.direction, TABLE_Y) ?? ([g.origin[0] + g.direction[0], g.origin[1] + g.direction[1], g.origin[2] + g.direction[2]] as Vec3);
    return { t: f.t, p: hit.map(r3) as Vec3 };
  });

  // object_positions: bottom-centre of each detection box projected onto the work surface
  const objectPositions: SpatialData["objectPositions"] = [];
  for (const e of s.perception) {
    const fr = s.frames[e.frameSeq];
    if (!fr) continue;
    for (const o of e.objects) {
      if (o.label === "hand") continue;
      const [x, y, w, h] = o.bbox;
      const u = (x + w / 2) * FRAME_WIDTH;
      const v = (y + h) * FRAME_HEIGHT;
      const dir = pixelRay(fr.pose, u, v);
      const hit = rayPlaneY(fr.pose.position, dir, TABLE_Y);
      if (hit) objectPositions.push({ label: o.label, t: e.t, p: hit.map(r3) as Vec3, confidence: o.confidence });
    }
  }

  // gaze_heatmap: gaze-point density on a 5 cm grid
  const heat = new Map<string, { p: Vec3; count: number }>();
  for (const g of gazePoints) {
    const idx = g.p.map((v) => Math.round(v / HEAT_CELL));
    const key = idx.join(",");
    const cell = heat.get(key) ?? { p: idx.map((i) => r3(i * HEAT_CELL)) as Vec3, count: 0 };
    cell.count++;
    heat.set(key, cell);
  }
  const cells = [...heat.values()];
  return {
    worldCloud: { positions, colors },
    gazePoints,
    objectPositions,
    gazeHeatmap: { cellSize: HEAT_CELL, cells, max: Math.max(1, ...cells.map((c) => c.count)) },
  };
}

/** [tool match]: gaze point (by its timestamp) -> the frame and predictions at that moment */
export function matchGazePoint(s: Session, t: number): MatchedFrame {
  const sel = selectAtTimestamp(s, t);
  return { t: sel.t, frameIndex: sel.frameIndex, frameUrl: `/api/sessions/${s.id}/frames/${sel.frameIndex}.png`, gaze: s.frames[sel.frameIndex].gaze.pixel, predictions: sel.predictions };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
