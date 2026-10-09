/**
 * Process 6 [tool compose]: world_cloud_1, gaze_points_1*, object_positions_1*, gaze_heatmap_1
 * built from the session's depth, pose and gaze data; and [tool match] gaze_point -> frame.
 */
import type { InferenceResult, SensorSample, Session, Vec3 } from "../../../../shared/types.ts";
import { frameAt, predictionsAt } from "../sessionUtils.ts";

export interface CloudPoint {
  p: Vec3;
  color: string;
  heat: number; // 0..1 gaze density around the point
}
export interface GazePoint {
  t: number;
  p: Vec3;
}
export interface ObjectPosition {
  t: number;
  label: string;
  confidence: number;
  p: Vec3;
}
export interface SpatialData {
  worldCloud: CloudPoint[];
  gazePoints: GazePoint[];
  objectPositions: ObjectPosition[];
  /** voxel -> gaze count (gaze_heatmap_1) */
  heatmap: { voxel: number; cells: Map<string, number>; max: number };
}

const VOXEL = 0.03;
const HEAT_VOXEL = 0.08;
const key = (p: Vec3, s: number) => `${Math.floor(p[0] / s)},${Math.floor(p[1] / s)},${Math.floor(p[2] / s)}`;

export function composeSpatial(session: Session): SpatialData {
  // gaze_heatmap_1: density of gaze hits on a coarse voxel grid
  const gazePoints: GazePoint[] = session.samples.filter((s) => s.gaze.hit).map((s) => ({ t: s.t, p: s.gaze.hit! }));
  const cells = new Map<string, number>();
  for (const g of gazePoints) {
    const k = key(g.p, HEAT_VOXEL);
    cells.set(k, (cells.get(k) ?? 0) + 1);
  }
  const max = Math.max(1, ...cells.values());
  const heatAt = (p: Vec3) => {
    // 3x3x3 neighbourhood smoothing
    const [i, j, k] = [Math.floor(p[0] / HEAT_VOXEL), Math.floor(p[1] / HEAT_VOXEL), Math.floor(p[2] / HEAT_VOXEL)];
    let sum = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) sum += (cells.get(`${i + a},${j + b},${k + c}`) ?? 0) * (a === 0 && b === 0 && c === 0 ? 1 : 0.35);
    return Math.min(1, sum / max);
  };

  // world_cloud_1: depth samples are already in world coordinates (depth unprojected with head pose); de-duplicate by voxel
  const seen = new Map<string, CloudPoint>();
  for (const s of session.samples) for (const d of s.depth) {
    const k = key(d.world, VOXEL);
    if (!seen.has(k)) seen.set(k, { p: d.world, color: d.color, heat: 0 });
  }
  const worldCloud = [...seen.values()];
  for (const c of worldCloud) c.heat = heatAt(c.p);

  // object_positions_1: 3D localisations from model_1 cycles
  const objectPositions: ObjectPosition[] = session.inferences.flatMap((r) =>
    r.objects.filter((o) => o.position).map((o) => ({ t: r.t, label: o.label, confidence: o.confidence, p: o.position! })),
  );
  return { worldCloud, gazePoints, objectPositions, heatmap: { voxel: HEAT_VOXEL, cells, max } };
}

/** [tool match]: gaze_point_1 -> frame_2 + frame_predictions_1 */
export function matchGazePoint(session: Session, g: GazePoint): { frame: SensorSample | null; predictions: InferenceResult | null } {
  return { frame: frameAt(session, g.t), predictions: predictionsAt(session, g.t) };
}
