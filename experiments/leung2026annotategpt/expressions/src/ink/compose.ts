// P1 tool compose: pen_strokes_1* -> annotation_clusters_1*
import type { Cluster, Stroke } from '../types';
import { rectDistance, strokeBBox, unionRect } from './geometry';

/** A stroke joins the most recent cluster when drawn soon after it and close to it. */
export const CLUSTER_TIME_MS = 2500;
export const CLUSTER_DISTANCE_PX = 60;

export function addStrokeToClusters(clusters: Cluster[], stroke: Stroke, newId: () => string): Cluster[] {
  const sb = strokeBBox(stroke);
  // candidates: clusters on the same page, recently touched, and close enough
  let best: Cluster | null = null;
  let bestD = Infinity;
  for (const c of clusters) {
    if (c.page !== stroke.page) continue;
    if (stroke.t0 - c.lastT > CLUSTER_TIME_MS) continue;
    const d = rectDistance(c.bbox, sb);
    if (d <= CLUSTER_DISTANCE_PX && d < bestD) { best = c; bestD = d; }
  }
  if (best) {
    const b = best;
    return clusters.map((c) =>
      c.id === b.id ? { ...c, strokeIds: [...c.strokeIds, stroke.id], bbox: unionRect(c.bbox, sb), lastT: stroke.t1 } : c,
    );
  }
  return [...clusters, { id: newId(), page: stroke.page, strokeIds: [stroke.id], bbox: sb, lastT: stroke.t1 }];
}

/** Recompute clusters from scratch (used after erasing strokes). */
export function composeClusters(strokes: Stroke[], newId: () => string): Cluster[] {
  return [...strokes].sort((a, b) => a.t0 - b.t0).reduce<Cluster[]>((cs, s) => addStrokeToClusters(cs, s, newId), []);
}
