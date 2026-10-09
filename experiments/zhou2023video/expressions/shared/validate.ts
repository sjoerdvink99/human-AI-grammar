// Validation of generative model outputs before they become application state.
import { getAction, isValidGrade, JOINTS, type JointName } from './cmas';
import {
  FEATURE_NAMES, type HeatRegion, type MaskPolygon, type MotionFeatures, type Point, type PoseFrame,
  type SceneSurface, type SurfaceKind,
} from './types';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, what: string): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${what} must be a number`);
  return n;
};
const point = (v: unknown, what: string): Point => {
  if (!Array.isArray(v) || v.length < 2) throw new Error(`${what} must be [x, y]`);
  return [clamp01(num(v[0], what)), clamp01(num(v[1], what))];
};
const frameIdx = (v: unknown, nFrames: number, what: string) => {
  const f = Math.round(num(v, what));
  if (f < 0 || f >= nFrames) throw new Error(`${what} out of range 0..${nFrames - 1}`);
  return f;
};

export function validateFeatures(raw: unknown): MotionFeatures {
  const src = isObj(raw) && isObj(raw.features) ? raw.features : raw;
  if (!isObj(src)) throw new Error('expected {"features": {...}}');
  const out = {} as MotionFeatures;
  for (const name of FEATURE_NAMES) out[name] = clamp01(num(src[name], `features.${name}`));
  return out;
}

export function validateGrade(actionId: string) {
  const action = getAction(actionId);
  return (raw: unknown): number => {
    if (!isObj(raw)) throw new Error('expected {"grade": n}');
    const g = Math.round(num(raw.grade, 'grade'));
    if (!isValidGrade(actionId, g)) throw new Error(`grade must be an integer 0..${action.maxGrade}`);
    return g;
  };
}

export function validateHeatmap(nFrames: number) {
  return (raw: unknown): HeatRegion[] => {
    if (!isObj(raw) || !Array.isArray(raw.regions)) throw new Error('expected {"regions": [...]}');
    const regions = raw.regions.map((r, i): HeatRegion => {
      if (!isObj(r) || !Array.isArray(r.box) || r.box.length !== 4) throw new Error(`regions[${i}] needs frame, box [x,y,w,h], weight`);
      const [x, y, w, h] = r.box.map((v, k) => clamp01(num(v, `regions[${i}].box[${k}]`)));
      return { frame: frameIdx(r.frame, nFrames, `regions[${i}].frame`), box: [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)], weight: clamp01(num(r.weight, `regions[${i}].weight`)) };
    }).filter((r) => r.box[2] > 0 && r.box[3] > 0);
    if (regions.length === 0) throw new Error('no regions');
    return regions;
  };
}

export function validateMask(nFrames: number) {
  return (raw: unknown): MaskPolygon[] => {
    if (!isObj(raw) || !Array.isArray(raw.masks)) throw new Error('expected {"masks": [...]}');
    const masks = raw.masks.map((m, i): MaskPolygon => {
      if (!isObj(m) || !Array.isArray(m.polygon)) throw new Error(`masks[${i}] needs frame and polygon`);
      const polygon = m.polygon.map((p, k) => point(p, `masks[${i}].polygon[${k}]`));
      if (polygon.length < 3) throw new Error(`masks[${i}].polygon needs at least 3 points`);
      return { frame: frameIdx(m.frame, nFrames, `masks[${i}].frame`), polygon };
    });
    if (masks.length === 0) throw new Error('no masks');
    return masks;
  };
}

const SURFACE_KINDS: SurfaceKind[] = ['floor', 'wall', 'table', 'bed', 'chair', 'other'];
export function validateSurfaces(raw: unknown): SceneSurface[] {
  if (!isObj(raw) || !Array.isArray(raw.surfaces)) throw new Error('expected {"surfaces": [...]}');
  const surfaces = raw.surfaces.map((s, i): SceneSurface => {
    if (!isObj(s) || !Array.isArray(s.polygon)) throw new Error(`surfaces[${i}] needs kind and polygon`);
    const kind = SURFACE_KINDS.includes(s.kind as SurfaceKind) ? (s.kind as SurfaceKind) : 'other';
    const polygon = s.polygon.map((p, k) => point(p, `surfaces[${i}].polygon[${k}]`));
    if (polygon.length < 3) throw new Error(`surfaces[${i}].polygon needs at least 3 points`);
    return { kind, polygon };
  });
  if (surfaces.length === 0) throw new Error('no surfaces');
  return surfaces;
}

export function validatePose(nFrames: number) {
  return (raw: unknown): PoseFrame[] => {
    if (!isObj(raw) || !Array.isArray(raw.poses)) throw new Error('expected {"poses": [...]}');
    const poses = raw.poses.map((p, i): PoseFrame => {
      if (!isObj(p) || !isObj(p.keypoints)) throw new Error(`poses[${i}] needs frame and keypoints`);
      const keypoints: PoseFrame['keypoints'] = {};
      for (const [k, v] of Object.entries(p.keypoints)) {
        if (JOINTS.includes(k as JointName) && v != null) keypoints[k as JointName] = point(v, `poses[${i}].keypoints.${k}`);
      }
      if (Object.keys(keypoints).length < 5) throw new Error(`poses[${i}] has fewer than 5 valid keypoints`);
      return { frame: frameIdx(p.frame, nFrames, `poses[${i}].frame`), keypoints };
    });
    if (poses.length === 0) throw new Error('no poses');
    return poses.sort((a, b) => a.frame - b.frame);
  };
}
