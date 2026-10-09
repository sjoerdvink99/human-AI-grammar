// P3 [tool_1 translate]: object_boxes* -> object_poses*  (box centres + IoU tracking across turns)
import type { ObjectBox, ObjectPose } from '../../shared/types.ts';

function iou(a: { cx: number; cy: number; w: number; h: number }, b: { cx: number; cy: number; w: number; h: number }) {
  const ix = Math.max(0, Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2));
  const iy = Math.max(0, Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2));
  const inter = ix * iy;
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

export function boxesToPoses(boxes: ObjectBox[], previous: ObjectPose[], nextId: () => string): ObjectPose[] {
  const cand = boxes.map((b) => ({ label: b.label, cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h }));
  const used = new Set<string>();
  // greedy association by best score (IoU, bonus for same label, fall back to near centre + same label)
  const pairs: { i: number; p: ObjectPose; s: number }[] = [];
  cand.forEach((c, i) =>
    previous.forEach((p) => {
      const sameLabel = p.label.toLowerCase() === c.label.toLowerCase();
      let s = iou(c, p) + (sameLabel ? 0.3 : 0);
      if (sameLabel && Math.hypot(c.cx - p.cx, c.cy - p.cy) < 0.25) s += 0.2;
      if (s > 0.35) pairs.push({ i, p, s });
    }),
  );
  pairs.sort((a, b) => b.s - a.s);
  const assigned = new Map<number, ObjectPose>();
  for (const { i, p } of pairs) {
    if (assigned.has(i) || used.has(p.trackId)) continue;
    assigned.set(i, p);
    used.add(p.trackId);
  }
  return cand.map((c, i) => {
    const prev = assigned.get(i);
    return {
      trackId: prev?.trackId ?? nextId(),
      ...c,
      dx: prev ? c.cx - prev.cx : 0,
      dy: prev ? c.cy - prev.cy : 0,
    };
  });
}

export function poseContains(p: ObjectPose, x: number, y: number) {
  return Math.abs(x - p.cx) <= p.w / 2 && Math.abs(y - p.cy) <= p.h / 2;
}
