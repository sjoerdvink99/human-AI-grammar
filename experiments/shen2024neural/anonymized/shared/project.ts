// Process 7 tool steps: decompose the scene into object footprints (r21*) and project them
// into the generated image's coordinate frame (r22*); then match against segments (r24*).
import type { Camera, ObjectFootprint, ProjectedObject, Rect, Scene, Segment, SegmentMatch } from './types';
import { cameraBasis, objectCorners, project, VIEW } from './render';
import { iou, rectArea, rectIntersection } from './svg';

/** [tool decompose] r1_3 + r2_2 -> r21* */
export function decomposeScene(scene: Scene): ObjectFootprint[] {
  return scene.objects.map((o) => ({ objectId: o.id, name: o.name, corners: objectCorners(o) }));
}

/** [tool translate] r21* (+ camera, frame) -> r22*: bounding boxes in image coordinates (size×size). */
export function projectFootprints(fps: ObjectFootprint[], camera: Camera, frame: Rect | undefined, size = 512): ProjectedObject[] {
  const b = cameraBasis(camera);
  const fr = frame ?? { x: 0, y: 0, w: VIEW, h: VIEW };
  const sx = size / fr.w, sy = size / fr.h;
  const out: ProjectedObject[] = [];
  for (const fp of fps) {
    const pts = fp.corners.map((c) => project(b, c));
    if (pts.every((p) => p[2] <= 0.1)) continue;
    const xs = pts.map((p) => (p[0] - fr.x) * sx), ys = pts.map((p) => (p[1] - fr.y) * sy);
    const bbox = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const vis = rectIntersection(bbox, { x: 0, y: 0, w: size, h: size });
    if (rectArea(vis) < 4) continue;
    out.push({ objectId: fp.objectId, name: fp.name, bbox: vis, depth: pts.reduce((a, p) => a + p[2], 0) / pts.length });
  }
  return out;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));

/**
 * [tool match] r22* + r23* -> r24*. Greedy one-to-one assignment on IoU plus a small bonus when
 * the segment label shares a word with the object name. Pairs below `minScore` are dropped.
 */
export function matchSegments(objects: ProjectedObject[], segments: Segment[], minScore = 0.12): SegmentMatch[] {
  const pairs: SegmentMatch[] = [];
  for (const o of objects) {
    const ow = words(o.name);
    for (const s of segments) {
      const shared = [...words(s.label)].some((w) => ow.has(w));
      pairs.push({ objectId: o.objectId, segment: s, score: iou(o.bbox, s.bbox) + (shared ? 0.2 : 0) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const usedO = new Set<string>(), usedS = new Set<Segment>();
  const out: SegmentMatch[] = [];
  for (const p of pairs) {
    if (p.score < minScore || usedO.has(p.objectId) || usedS.has(p.segment)) continue;
    usedO.add(p.objectId);
    usedS.add(p.segment);
    out.push(p);
  }
  return out;
}

/**
 * [tool select] r23* + r25 -> r27* (process 8) / r28 sources (process 9): segments that lie mostly
 * inside the selected region. Falls back to the segment overlapping the region most.
 */
export function selectSegmentsInRegion(segments: Segment[], region: Rect, minInside = 0.7): Segment[] {
  const scored = segments.map((s) => ({ s, inside: rectArea(rectIntersection(s.bbox, region)) / Math.max(1, rectArea(s.bbox)), ov: rectArea(rectIntersection(s.bbox, region)) }));
  const inside = scored.filter((x) => x.inside >= minInside && rectArea(x.s.bbox) < rectArea(region) * 4).map((x) => x.s);
  if (inside.length) return inside;
  const best = scored.filter((x) => x.ov > 0).sort((a, b) => b.ov - a.ov)[0];
  return best ? [best.s] : [];
}

/**
 * Process 17 [tool assign]: r37 (depth per element, 0 = near, 1 = far) + r36 (k) -> k layers
 * of element ids, ordered far to near. Value bins first; if a bin is empty, split by rank.
 */
export function assignLayers(depth: Record<string, number>, k: number): string[][] {
  const ids = Object.keys(depth);
  k = Math.max(1, Math.min(Math.round(k), ids.length || 1));
  const bins: string[][] = Array.from({ length: k }, () => []);
  for (const id of ids) {
    const far = 1 - Math.max(0, Math.min(1, depth[id]));
    bins[Math.min(k - 1, Math.floor(far * k))].push(id);
  }
  if (bins.every((b) => b.length)) return bins;
  const sorted = [...ids].sort((a, b) => depth[b] - depth[a]);
  const out: string[][] = Array.from({ length: k }, () => []);
  sorted.forEach((id, i) => out[Math.min(k - 1, Math.floor((i * k) / sorted.length))].push(id));
  return out;
}
