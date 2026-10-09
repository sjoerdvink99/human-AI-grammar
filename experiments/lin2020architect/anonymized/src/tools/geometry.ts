// tool_1: the geometry engine.
//   [tool_1 extract]   r2 layout + r3 sprites -> r4 footprints       (processes 1 and 2)
//   [tool_1 translate] r12 screen targets -> r13 floor targets       (process 3)
import type { Asset, Camera, FloorTarget, Footprint, Layout, PlacedItem, Point, ScreenTarget } from '../types';

export const FOV_DEG = 70; // vertical field of view of the walkthrough camera
export const PITCH = -0.28; // radians, camera looks slightly down

export function itemCorners(item: PlacedItem, asset: Pick<Asset, 'width' | 'depth'>): Point[] {
  const a = (item.rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const hw = asset.width / 2, hd = asset.depth / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([dx, dy]) => ({
    x: item.x + dx * c - dy * s,
    y: item.y + dx * s + dy * c,
  }));
}

export function bboxOf(pts: Point[]) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** [tool_1 extract]: one footprint per placed item (r4). */
export function extractFootprints(layout: Layout, assets: Asset[]): Footprint[] {
  const byId = new Map(assets.map((a) => [a.id, a]));
  return layout.items.flatMap((item) => {
    const asset = byId.get(item.assetId);
    if (!asset) return [];
    const corners = itemCorners(item, asset);
    return [{ itemId: item.id, assetId: asset.id, category: asset.category, corners, bbox: bboxOf(corners) }];
  });
}

type Box = { x: number; y: number; w: number; h: number };
export const overlaps = (a: Box, b: Box, margin = 0) =>
  a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;

export function hitTest(footprints: Footprint[], p: Point): Footprint | undefined {
  // topmost first; rugs are hit last so pieces on a rug stay selectable
  const ordered = [...footprints].reverse().sort((a, b) => (a.category === 'rug' ? 1 : 0) - (b.category === 'rug' ? 1 : 0));
  return ordered.find((f) => pointInPolygon(p, f.corners));
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Bounding box of an asset placed at (x, y) with a rotation. */
export function boxAt(asset: Pick<Asset, 'width' | 'depth'>, x: number, y: number, rotation: number): Box {
  return bboxOf(itemCorners({ id: '', assetId: '', x, y, rotation }, asset));
}

/** First spot, in the order of `candidates`, where the asset fits inside the room without overlapping. */
export function findFreeSpot(
  asset: Asset, rotation: number, layout: Layout, footprints: Footprint[], candidates?: Point[],
): Point | null {
  const { width, depth } = layout.room;
  const pts = candidates ?? gridPoints(width, depth, 10);
  const blockers = asset.category === 'rug' ? [] : footprints.filter((f) => f.category !== 'rug');
  for (const p of pts) {
    const b = boxAt(asset, p.x, p.y, rotation);
    if (b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > depth) continue;
    if (blockers.some((f) => overlaps(b, f.bbox, 2))) continue;
    return p;
  }
  return null;
}

export function gridPoints(width: number, depth: number, step: number, near?: Point): Point[] {
  const pts: Point[] = [];
  for (let y = 0; y <= depth; y += step) for (let x = 0; x <= width; x += step) pts.push({ x, y });
  if (near) pts.sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y));
  return pts;
}

export function clampToRoom(asset: Asset, x: number, y: number, rotation: number, layout: Layout): Point {
  const b = boxAt(asset, x, y, rotation);
  const dx = b.x < 0 ? -b.x : b.x + b.w > layout.room.width ? layout.room.width - (b.x + b.w) : 0;
  const dy = b.y < 0 ? -b.y : b.y + b.h > layout.room.depth ? layout.room.depth - (b.y + b.h) : 0;
  return { x: Math.round(x + dx), y: Math.round(y + dy) };
}

// ---------- camera projection (shared by tool_1 translate and tool_4 translate) ----------

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

/** World axes: X = plan x, Y = up, Z = plan y. Units cm. */
export function cameraBasis(cam: Camera) {
  const f = norm([Math.cos(PITCH) * Math.cos(cam.yaw), Math.sin(PITCH), Math.cos(PITCH) * Math.sin(cam.yaw)]);
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  return { f, r, u, pos: [cam.x, cam.eye, cam.y] as V3 };
}

export function projectPoint(cam: Camera, view: { width: number; height: number }, p: V3): Point | null {
  const { f, r, u, pos } = cameraBasis(cam);
  const v = sub(p, pos);
  const z = dot(v, f);
  if (z <= 1) return null;
  const t = Math.tan(((FOV_DEG / 2) * Math.PI) / 180);
  const aspect = view.width / view.height;
  const sx = dot(v, r) / (z * t * aspect), sy = dot(v, u) / (z * t);
  return { x: ((sx + 1) / 2) * view.width, y: ((1 - sy) / 2) * view.height };
}

/** Ray-cast a screen pixel onto the floor plane (Y = 0). Returns plan coordinates in cm. */
export function screenToFloor(cam: Camera, view: { width: number; height: number }, px: number, py: number): Point | null {
  const { f, r, u, pos } = cameraBasis(cam);
  const t = Math.tan(((FOV_DEG / 2) * Math.PI) / 180);
  const nx = (px / view.width) * 2 - 1, ny = 1 - (py / view.height) * 2;
  const k1 = nx * t * (view.width / view.height), k2 = ny * t;
  const dir: V3 = [f[0] + k1 * r[0] + k2 * u[0], f[1] + k1 * r[1] + k2 * u[1], f[2] + k1 * r[2] + k2 * u[2]];
  if (dir[1] >= -1e-6) return null;
  const s = -pos[1] / dir[1];
  return { x: pos[0] + s * dir[0], y: pos[2] + s * dir[2] };
}

/** [tool_1 translate]: r12 screen targets -> r13 floor targets, clamped inside the room. */
export function translateTargets(
  targets: ScreenTarget[], cam: Camera, view: { width: number; height: number }, layout: Layout,
  objectCentres: Record<string, Point> = {},
): FloorTarget[] {
  const out: FloorTarget[] = [];
  const m = 30; // keep the camera 30 cm from walls
  for (const t of targets) {
    let p: Point | null = t.objectId && objectCentres[t.objectId] ? objectCentres[t.objectId] : null;
    if (!p) p = screenToFloor(cam, view, t.x, t.y);
    if (!p) {
      // above the horizon: project far along the view ray's horizontal direction
      const far = screenToFloor(cam, view, t.x, view.height * 0.95);
      if (!far) continue;
      p = { x: cam.x + (far.x - cam.x) * 4, y: cam.y + (far.y - cam.y) * 4 };
    }
    const clampM = t.kind === 'look' ? 0 : m;
    out.push({
      kind: t.kind,
      x: Math.min(layout.room.width - clampM, Math.max(clampM, p.x)),
      y: Math.min(layout.room.depth - clampM, Math.max(clampM, p.y)),
    });
  }
  return out;
}
