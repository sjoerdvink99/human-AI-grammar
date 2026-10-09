// Process 1, [tool compose]: pen_strokes* -> annotation_clusters* (spatial and temporal proximity)
import type { AnnotationCluster, PenStroke } from '../types';
import { boxDistance, strokeBBox, union } from './geometry';

/** Strokes this close (normalized page units) always join the same annotation. */
export const SPATIAL_GAP = 0.025;
/** Strokes started this soon after the previous stroke join if within the wider temporal radius. */
export const TEMPORAL_GAP_MS = 1500;
export const TEMPORAL_RADIUS = 0.12;

const strokeStart = (s: PenStroke) => s.points[0]?.t ?? 0;
const strokeEnd = (s: PenStroke) => s.points[s.points.length - 1]?.t ?? 0;

/**
 * Add one finished stroke to the clusters. Clusters whose purpose has been confirmed are closed:
 * new ink next to them starts a new annotation.
 */
export function addStrokeToClusters(
  clusters: AnnotationCluster[],
  stroke: PenStroke,
  strokesById: Map<string, PenStroke>,
): AnnotationCluster[] {
  const sb = strokeBBox(stroke);
  const joined: AnnotationCluster[] = [];
  const rest: AnnotationCluster[] = [];

  for (const c of clusters) {
    if (c.page !== stroke.page || c.purpose) { rest.push(c); continue; }
    const dist = boxDistance(c.bbox, sb);
    const lastEnd = Math.max(...c.strokeIds.map((id) => strokeEnd(strokesById.get(id)!)));
    const dt = strokeStart(stroke) - lastEnd;
    const near = dist <= SPATIAL_GAP;
    const sameBurst = dt >= 0 && dt <= TEMPORAL_GAP_MS && dist <= TEMPORAL_RADIUS;
    (near || sameBurst ? joined : rest).push(c);
  }

  const merged: AnnotationCluster = joined.reduce<AnnotationCluster>(
    (acc, c) => ({ ...acc, strokeIds: [...c.strokeIds, ...acc.strokeIds], bbox: union(acc.bbox, c.bbox) }),
    { id: joined[0]?.id ?? `c_${stroke.id}`, page: stroke.page, strokeIds: [stroke.id], bbox: sb },
  );
  return [...rest, merged];
}

/** Recompute clusters from scratch in drawing order (used by tests and when reloading). */
export function clusterStrokes(strokes: PenStroke[]): AnnotationCluster[] {
  const byId = new Map(strokes.map((s) => [s.id, s]));
  return [...strokes]
    .sort((a, b) => strokeStart(a) - strokeStart(b))
    .reduce<AnnotationCluster[]>((cs, s) => addStrokeToClusters(cs, s, byId), []);
}
