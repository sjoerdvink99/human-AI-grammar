// Pure geometry used by tool_1 (layout, masking, automatic placement). Unit-tested in tests/.
import { STAGE_H, STAGE_W, type ForegroundObject, type Placement, type Rect, type SegmentPolygon, type VideoLayout } from './types.ts';

export const FEED_ASPECT = 4 / 3;

/** The rectangle a participant's video frame occupies on the stage (normalised). Placement anchors bottom-centre. */
export function participantRect(p: Placement): Rect {
  const h = p.scale;
  const w = (h * FEED_ASPECT * STAGE_H) / STAGE_W;
  return { x: p.x - w / 2, y: p.y - h, w, h };
}

export function clipRect(r: Rect): Rect | null {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const x1 = Math.min(1, r.x + r.w), y1 = Math.min(1, r.y + r.h);
  if (x1 - x0 < 0.005 || y1 - y0 < 0.005) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The part of a participant's background slot that composition_settings preserves (centred shrink by `preserve`). */
export function preservedRect(p: Placement, preserve: number): Rect | null {
  if (preserve <= 0) return null;
  const s = participantRect(p);
  const k = Math.min(1, preserve);
  return clipRect({ x: s.x + (s.w * (1 - k)) / 2, y: s.y + (s.h * (1 - k)) / 2, w: s.w * k, h: s.h * k });
}

export function polygonBounds(poly: SegmentPolygon | ForegroundObject): Rect {
  const xs = poly.points.map((p) => p[0]), ys = poly.points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Fraction of the participant frame (from the top) at which the furniture's top edge should sit. */
const SEAT_LINE = 0.62;
const MIN_SEATED = 0.3;

/** Scale from vertical position: lower on the stage = closer = larger (simple perspective). */
export function perspectiveScale(y: number): number {
  return clamp(0.25 + (y - 0.5) * 0.9, 0.22, 0.8);
}

/**
 * tool_1 modify (process 6): places one participant relative to the foreground objects so they appear
 * seated behind furniture. Picks the object horizontally under the participant (or the nearest one
 * within `snapDistance`), sets the frame so the object's top edge cuts the frame at SEAT_LINE,
 * and scales the participant to the object's depth.
 */
export function seatBehind(p: Placement, objects: SegmentPolygon[], snapDistance = 0.12): Placement {
  let best: { r: Rect; d: number } | null = null;
  for (const o of objects) {
    const r = polygonBounds(o);
    if (r.w < 0.04) continue;
    const d = p.x < r.x ? r.x - p.x : p.x > r.x + r.w ? p.x - (r.x + r.w) : 0;
    if (d <= snapDistance && (!best || d < best.d || (d === best.d && Math.abs(r.y - (p.y - p.scale * (1 - SEAT_LINE))) < Math.abs(best.r.y - (p.y - p.scale * (1 - SEAT_LINE)))))) best = { r, d };
  }
  if (!best) {
    // No furniture nearby: keep position, adjust scale for depth.
    return { ...p, scale: perspectiveScale(p.y) };
  }
  const { r } = best;
  // Depth from the furniture's top edge. Prefer a size where the frame bottom stays hidden behind the
  // object; for thin objects (counters) keep a readable size and pin the frame bottom to the object's bottom.
  const depth = clamp(perspectiveScale(r.y + 0.25), MIN_SEATED, 0.85);
  const fits = r.h / (1 - SEAT_LINE);
  const scale = fits >= MIN_SEATED ? Math.min(depth, fits) : depth;
  const x = clamp(p.x, r.x + 0.02, r.x + r.w - 0.02);
  const y = Math.min(r.y + scale * (1 - SEAT_LINE), r.y + r.h);
  return { x, y: clamp(y, 0.05, 1), scale };
}

/** tool_1 modify for all participants: spreads people sharing one piece of furniture across its width. */
export function autoLayout(layout: VideoLayout, objects: SegmentPolygon[]): VideoLayout {
  const ids = Object.keys(layout).sort((a, b) => layout[a].x - layout[b].x);
  const seated: VideoLayout = {};
  for (const id of ids) seated[id] = seatBehind(layout[id], objects, 1);
  // Group participants that snapped to the same object and distribute them evenly along it.
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const obj = objects.find((o) => { const r = polygonBounds(o); return seated[id].x >= r.x && seated[id].x <= r.x + r.w && seated[id].y > r.y && seated[id].y <= r.y + r.h + 1e-6; });
    if (!obj) continue;
    const key = obj.label + JSON.stringify(obj.points[0]);
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  for (const [key, members] of groups) {
    if (members.length < 2) continue;
    const obj = objects.find((o) => o.label + JSON.stringify(o.points[0]) === key)!;
    const r = polygonBounds(obj);
    members.forEach((id, i) => { seated[id] = { ...seated[id], x: r.x + (r.w * (i + 1)) / (members.length + 1) }; });
  }
  return seated;
}

/**
 * Validation of model_5 output: a "foreground object" that would cover a participant's face (its top edge
 * lies in the upper part of a participant frame it overlaps) or most of the stage is not furniture to sit behind.
 */
export function plausibleForeground<T extends SegmentPolygon>(objects: T[], layout: VideoLayout): T[] {
  return objects.filter((o) => {
    const b = polygonBounds(o);
    if (b.w * b.h > 0.45) return false;
    for (const p of Object.values(layout)) {
      const r = participantRect(p);
      const overlapX = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x);
      if (overlapX > r.w * 0.25 && b.y < r.y + r.h * 0.4 && b.y + b.h > r.y + r.h * 0.2) return false;
    }
    return true;
  });
}

export const toPixels = (r: Rect) => ({ x: r.x * STAGE_W, y: r.y * STAGE_H, w: r.w * STAGE_W, h: r.h * STAGE_H });
