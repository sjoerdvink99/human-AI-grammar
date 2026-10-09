// tool_1: the deterministic window manager.
import type { AppDecisions, OverlapWarning, Rect, SpatialEdit, WindowRect, Workspace, Zone } from "./types.js";

let winCounter = 0;
export const newWindowId = () => `w${++winCounter}-${Math.random().toString(36).slice(2, 6)}`;

/** [tool_1 translate] optimized_zones → suggested_workspace. */
export function zonesToWorkspace(optimizedZones: Zone[]): Workspace {
  return {
    windows: optimizedZones.map((z, i) => ({
      id: newWindowId(),
      appId: z.appId!,
      x: z.x, y: z.y, w: z.w, h: z.h,
      z: i + 1,
      status: "suggested",
    })),
  };
}

/** [tool_1 modify] suggested_workspace + app_decisions → confirmed_workspace. */
export function applyDecisions(suggested: Workspace, decisions: AppDecisions): Workspace {
  return {
    windows: suggested.windows
      .filter((w) => decisions[w.appId] !== "reject")
      .map((w) => ({ ...w, status: "live" as const })),
  };
}

const contains = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** [tool_1 modify] P4: snap the dragged window into the zone under the drop point. */
export function snapWindowToZone(windows: WindowRect[], zones: Zone[], edit: SpatialEdit, gap = 0.006): WindowRect[] {
  const zone = [...zones].reverse().find((z) => contains(z, edit.dropX, edit.dropY));
  const topZ = Math.max(0, ...windows.map((w) => w.z)) + 1;
  return windows.map((w) =>
    w.id !== edit.windowId
      ? w
      : zone
        ? { ...w, x: zone.x + gap / 2, y: zone.y + gap / 2, w: zone.w - gap, h: zone.h - gap, z: topZ }
        : { ...w, z: topZ },
  );
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 - x > 1e-4 && y2 - y > 1e-4 ? { x, y, w: x2 - x, h: y2 - y } : null;
}

/** [tool_1 evaluate] P5 → overlap_warning_1. */
export function detectOverlaps(zones: Zone[], windows: WindowRect[], occlusions: Zone[]): OverlapWarning {
  const regions: OverlapWarning["regions"] = [];
  for (const o of occlusions) {
    for (const z of zones) {
      const i = intersect(o, z);
      if (i) regions.push({ ...i, occlusionId: o.id, targetId: z.id, kind: "zone" });
    }
    for (const w of windows) {
      const i = intersect(o, w);
      if (i) regions.push({ ...i, occlusionId: o.id, targetId: w.id, kind: "window" });
    }
  }
  return { regions };
}

/** Largest sub-rectangle of `r` that does not intersect `o` (left/right/above/below). */
function carve(r: Rect, o: Rect): Rect {
  if (!intersect(r, o)) return r;
  const cands: Rect[] = [
    { x: r.x, y: r.y, w: o.x - r.x, h: r.h },
    { x: o.x + o.w, y: r.y, w: r.x + r.w - (o.x + o.w), h: r.h },
    { x: r.x, y: r.y, w: r.w, h: o.y - r.y },
    { x: r.x, y: o.y + o.h, w: r.w, h: r.y + r.h - (o.y + o.h) },
  ].filter((c) => c.w > 0.02 && c.h > 0.02);
  if (cands.length === 0) return r; // cannot avoid: fully covered
  return cands.reduce((best, c) => (c.w * c.h > best.w * best.h ? c : best));
}

function clearOf<T extends Rect>(r: T, occlusions: Rect[]): T {
  let cur: Rect = r;
  for (const o of occlusions) cur = carve(cur, o);
  return { ...r, x: cur.x, y: cur.y, w: cur.w, h: cur.h };
}

/** [tool_1 modify] P5 → arrangement_zones_2 + windows_2, shrinking each to avoid occlusion zones. */
export function avoidOcclusions(zones: Zone[], windows: WindowRect[], occlusions: Zone[]) {
  return {
    zones: zones.map((z) => clearOf(z, occlusions)),
    windows: windows.map((w) => clearOf(w, occlusions)),
  };
}
