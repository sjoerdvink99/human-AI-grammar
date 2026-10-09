// tool_4: the scene runtime.
//   [tool_4 translate] r2 layout + r1 render -> r9 3D view + r10 scene record     (process 3)
//   [tool_4 execute]   r13 floor targets -> updated r9 + r10 (camera path)        (process 3)
//   [tool_4 compose]   r15 picks + r16 zones + r17 brief -> r18 layout + r19 sprites (process 4)
import * as THREE from 'three';
import type { Asset, Camera, FloorTarget, Layout, PlacedItem, Point, SceneRecord, Zone } from '../types';
import { bboxOf, boxAt, extractFootprints, findFreeSpot, gridPoints, itemCorners, projectPoint } from './geometry';

// ---------------------------------------------------------------- translate

export function defaultCamera(layout: Layout): Camera {
  // stand near the south wall, looking north
  return { x: layout.room.width / 2, y: layout.room.depth - 40, yaw: -Math.PI / 2, eye: 160 };
}

/** r10: what the walkthrough shows, including where each object appears on screen. */
export function sceneRecord(layout: Layout, assets: Asset[], camera: Camera, view: { width: number; height: number }, log: string[] = []): SceneRecord {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const objects = layout.items.flatMap((it) => {
    const a = byId.get(it.assetId);
    if (!a) return [];
    const corners = itemCorners(it, a);
    const pts = corners.flatMap((c) => [projectPoint(camera, view, [c.x, 0, c.y]), projectPoint(camera, view, [c.x, a.height, c.y])])
      .filter((p): p is Point => !!p);
    let screenBox = pts.length ? bboxOf(pts) : null;
    if (screenBox) {
      const x0 = Math.max(0, screenBox.x), y0 = Math.max(0, screenBox.y);
      const x1 = Math.min(view.width, screenBox.x + screenBox.w), y1 = Math.min(view.height, screenBox.y + screenBox.h);
      screenBox = x1 > x0 && y1 > y0 ? { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } : null;
    }
    return [{ id: it.id, name: a.name, category: a.category, screenBox }];
  });
  return { camera, view, objects, log };
}

/** r9: build the three.js scene for the room. The plan render (r1) is used as the floor texture. */
export function buildScene(layout: Layout, assets: Asset[], planRender: string): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe6ec');
  const W = layout.room.width, D = layout.room.depth;
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7f70', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.2);
  sun.position.set(W * 0.3, 400, D * 0.2);
  scene.add(sun);

  const tex = new THREE.TextureLoader().load(planRender);
  tex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, 0, D / 2);
  scene.add(floor);

  const wallMat = new THREE.MeshLambertMaterial({ color: '#f4f1ec', side: THREE.DoubleSide });
  const H = 260;
  const walls: [number, number, number, number][] = [[W / 2, 0, W, 0], [W / 2, D, W, 0], [0, D / 2, D, Math.PI / 2], [W, D / 2, D, Math.PI / 2]];
  for (const [x, z, len, rot] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), wallMat);
    m.position.set(x, H / 2, z);
    m.rotation.y = rot;
    scene.add(m);
  }

  const byId = new Map(assets.map((a) => [a.id, a]));
  for (const it of layout.items) {
    const a = byId.get(it.assetId);
    if (!a || a.category === 'rug') continue; // rugs are already visible in the floor texture
    scene.add(furnitureMesh(a, it));
  }
  return scene;
}

function furnitureMesh(a: Asset, it: PlacedItem): THREE.Object3D {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: a.color });
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, m = mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  const W = a.width, D = a.depth, H = a.height;
  switch (a.category) {
    case 'sofa': case 'armchair':
      add(W, H * 0.5, D, 0, H * 0.25, 0); add(W, H * 0.5, D * 0.25, 0, H * 0.75, -D * 0.375); break;
    case 'chair':
      add(W, 6, D, 0, 45, 0); add(W, H - 45, 5, 0, 45 + (H - 45) / 2, -D / 2 + 2.5);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(4, 45, 4, sx * (W / 2 - 3), 22, sz * (D / 2 - 3));
      break;
    case 'dining-table': case 'desk': case 'coffee-table':
      add(W, 4, D, 0, H - 2, 0);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(5, H - 4, 5, sx * (W / 2 - 5), (H - 4) / 2, sz * (D / 2 - 5));
      break;
    case 'bed':
      add(W, H * 0.6, D, 0, H * 0.3, 0); add(W, 100, 6, 0, 50, -D / 2 + 3);
      add(W - 10, 8, D * 0.55, 0, H * 0.6 + 4, D * 0.2, new THREE.MeshLambertMaterial({ color: '#f3efe6' }));
      break;
    case 'plant':
      add(W * 0.6, 40, D * 0.6, 0, 20, 0);
      { const s = new THREE.Mesh(new THREE.SphereGeometry(W * 0.7, 12, 10), new THREE.MeshLambertMaterial({ color: '#3f8f4a' })); s.position.y = H - W * 0.5; g.add(s); }
      break;
    case 'lamp':
      add(4, H, 4, 0, H / 2, 0); add(W, 30, D, 0, H - 15, 0, new THREE.MeshLambertMaterial({ color: '#fff4d6', emissive: '#6b5a2a' }));
      break;
    default:
      add(W, H, D, 0, H / 2, 0);
  }
  g.position.set(it.x, 0, it.y);
  g.rotation.y = (-it.rotation * Math.PI) / 180;
  return g;
}

// ---------------------------------------------------------------- execute

/** [tool_4 execute]: turn floor targets into camera keyframes; walk to each waypoint, then face the look target. */
export function executeCameraPath(start: Camera, targets: FloorTarget[]): { frames: Camera[]; summary: string } {
  const frames: Camera[] = [];
  let cam = { ...start };
  const ways = targets.filter((t) => t.kind === 'waypoint');
  const look = targets.find((t) => t.kind === 'look');
  const turnTo = (yaw: number) => {
    let d = yaw - cam.yaw;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(d) / 0.06));
    for (let i = 1; i <= n; i++) frames.push({ ...cam, yaw: cam.yaw + (d * i) / n });
    cam = { ...cam, yaw: cam.yaw + d };
  };
  for (const w of ways) {
    const dist = Math.hypot(w.x - cam.x, w.y - cam.y);
    if (dist < 5) continue;
    turnTo(Math.atan2(w.y - cam.y, w.x - cam.x));
    const n = Math.max(1, Math.ceil(dist / 8));
    const from = { ...cam };
    for (let i = 1; i <= n; i++) frames.push({ ...cam, x: from.x + ((w.x - from.x) * i) / n, y: from.y + ((w.y - from.y) * i) / n });
    cam = { ...cam, x: w.x, y: w.y };
  }
  if (look) turnTo(Math.atan2(look.y - cam.y, look.x - cam.x));
  if (!frames.length) frames.push(cam);
  const summary = `walked ${ways.length} waypoint(s)${look ? ', turned to look target' : ''} → (${Math.round(cam.x)}, ${Math.round(cam.y)})`;
  return { frames, summary };
}

// ---------------------------------------------------------------- compose

type Wall = 'north' | 'south' | 'east' | 'west';
const WALL_ROT: Record<Wall, number> = { north: 0, east: 90, south: 180, west: 270 };
const DEFAULT_WALL: Record<Zone, Wall> = { sleeping: 'north', seating: 'south', dining: 'east', work: 'west', storage: 'east', decor: 'north' };
const WALL_WORDS: Record<string, Wall> = { north: 'north', top: 'north', back: 'north', south: 'south', bottom: 'south', front: 'south', east: 'east', right: 'east', west: 'west', left: 'west' };
const CENTRE = new Set(['rug', 'coffee-table', 'dining-table']);

export interface ComposeResult { layout: Layout; assets: Asset[]; notes: string[] }

/** Parse "5 x 4 m", "500 by 400 cm", "5m x 4m". Returns cm. */
export function parseRoomSize(brief: string): { width: number; depth: number } | null {
  const m = brief.match(/(\d+(?:[.,]\d+)?)\s*(cm|m)?\s*(?:x|by|×|\*)\s*(\d+(?:[.,]\d+)?)\s*(cm|m)?/i);
  if (!m) return null;
  const unit = (m[4] || m[2] || '').toLowerCase();
  let a = parseFloat(m[1].replace(',', '.')), b = parseFloat(m[3].replace(',', '.'));
  const toCm = (v: number) => (unit === 'cm' ? v : unit === 'm' ? v * 100 : v < 30 ? v * 100 : v);
  a = toCm(a); b = toCm(b);
  if (a < 150 || b < 150 || a > 3000 || b > 3000) return null;
  return { width: Math.round(a), depth: Math.round(b) };
}

/** Parse "bed against the north wall", "sleeping on the left wall", "desk by the window (east)". */
export function parseWallPrefs(brief: string, keys: string[]): Record<string, Wall> {
  const out: Record<string, Wall> = {};
  const text = brief.toLowerCase();
  for (const key of keys) {
    const k = key.replace('-', '[ -]?');
    const re = new RegExp(`${k}s?\\b[^.,;]*?\\b(north|south|east|west|top|bottom|left|right|back|front)\\b`);
    const m = text.match(re);
    if (m) out[key] = WALL_WORDS[m[1]];
  }
  return out;
}

/** [tool_4 compose]: deterministic layout of the picks, grouped by zone, following the brief. */
export function compose(picks: Asset[], zones: Zone[], brief: string): ComposeResult {
  const notes: string[] = [];
  const area = picks.reduce((s, a) => s + (a.category === 'rug' ? 0 : a.width * a.depth), 0);
  const parsed = parseRoomSize(brief);
  const side = Math.max(300, Math.ceil(Math.sqrt(area * 3.2) / 10) * 10);
  const room = parsed ?? { width: Math.round(side * 1.2 / 10) * 10, depth: side };
  notes.push(parsed ? `Room size from brief: ${room.width} × ${room.depth} cm` : `No size in brief; sized to fit the picks: ${room.width} × ${room.depth} cm`);

  const prefs = parseWallPrefs(brief, [...new Set([...zones, ...picks.map((p) => p.category)])]);
  const layout: Layout = { room, items: [] };
  const used: Asset[] = [];
  let n = 0;
  const put = (a: Asset, p: Point, rot: number) => {
    const item = { id: `c${n++}`, assetId: a.id, x: Math.round(p.x), y: Math.round(p.y), rotation: rot };
    if (a.category === 'rug') layout.items.unshift(item); else layout.items.push(item);
    if (!used.some((u) => u.id === a.id)) used.push(a);
  };
  const fp = () => extractFootprints(layout, used.length ? used : picks);

  const groups = new Map<Zone, Asset[]>();
  picks.forEach((a, i) => groups.set(zones[i], [...(groups.get(zones[i]) ?? []), a]));

  for (const [zone, items] of groups) {
    const wall = prefs[zone] ?? DEFAULT_WALL[zone];
    notes.push(`${zone}: ${items.length} piece(s) on the ${wall} wall${prefs[zone] ? ' (from brief)' : ''}`);
    const wallItems = items.filter((a) => !CENTRE.has(a.category) && a.category !== 'chair');
    const centreItems = items.filter((a) => CENTRE.has(a.category));
    const chairs = items.filter((a) => a.category === 'chair');
    const anchors: Point[] = [];

    for (const a of wallItems) {
      const w = prefs[a.category] ?? wall;
      const rot = WALL_ROT[w];
      const p = findFreeSpot(a, rot, layout, fp(), wallLine(a, w, room, rot)) ?? findFreeSpot(a, rot, layout, fp());
      if (!p) { notes.push(`No room for ${a.name}; skipped`); continue; }
      put(a, p, rot); anchors.push(p);
    }
    const inward = wallInward(wall, room);
    const base = anchors.length ? centroid(anchors) : wallMid(wall, room);
    const anchor = { x: base.x + inward.x * (anchors.length ? 150 : 170), y: base.y + inward.y * (anchors.length ? 150 : 170) };
    let table: { a: Asset; p: Point; rot: number } | null = null;
    for (const a of centreItems.sort((x) => (x.category === 'rug' ? -1 : 1))) {
      const rot = wall === 'east' || wall === 'west' ? 90 : 0;
      const p = findFreeSpot(a, rot, layout, fp(), gridPoints(room.width, room.depth, 10, anchor));
      if (!p) { notes.push(`No room for ${a.name}; skipped`); continue; }
      put(a, p, rot);
      if (a.category !== 'rug') table = { a, p, rot };
    }
    chairs.forEach((a, i) => {
      let p: Point | null = null, rot = WALL_ROT[wall];
      if (table) {
        const tb = boxAt(table.a, table.p.x, table.p.y, table.rot);
        const sides: [Point, number][] = [
          // chair backs face away from the table: north side -> 0, south -> 180, west -> 270, east -> 90
          [{ x: tb.x + tb.w / 2, y: tb.y - a.depth / 2 - 5 }, 0], [{ x: tb.x + tb.w / 2, y: tb.y + tb.h + a.depth / 2 + 5 }, 180],
          [{ x: tb.x - a.depth / 2 - 5, y: tb.y + tb.h / 2 }, 270], [{ x: tb.x + tb.w + a.depth / 2 + 5, y: tb.y + tb.h / 2 }, 90],
          [{ x: tb.x + tb.w / 4, y: tb.y - a.depth / 2 - 5 }, 0], [{ x: tb.x + (3 * tb.w) / 4, y: tb.y - a.depth / 2 - 5 }, 0],
          [{ x: tb.x + tb.w / 4, y: tb.y + tb.h + a.depth / 2 + 5 }, 180], [{ x: tb.x + (3 * tb.w) / 4, y: tb.y + tb.h + a.depth / 2 + 5 }, 180],
        ];
        for (const [sp, r] of sides.slice(i % 2).concat(sides)) {
          const q = findFreeSpot(a, r, layout, fp(), [sp]);
          if (q) { p = q; rot = r; break; }
        }
      }
      if (!p) p = findFreeSpot(a, rot, layout, fp(), gridPoints(room.width, room.depth, 10, anchor));
      if (!p) { notes.push(`No room for ${a.name}; skipped`); return; }
      put(a, p, rot);
    });
  }
  return { layout, assets: used, notes };
}

function wallLine(a: Asset, wall: Wall, room: { width: number; depth: number }, rot: number): Point[] {
  const b = boxAt(a, 0, 0, rot);
  const pts: Point[] = [];
  const horizontal = wall === 'north' || wall === 'south';
  const len = horizontal ? room.width : room.depth;
  const off = (horizontal ? b.h : b.w) / 2 + 2;
  for (let s = 0; s <= len; s += 10) {
    if (wall === 'north') pts.push({ x: s, y: off });
    if (wall === 'south') pts.push({ x: s, y: room.depth - off });
    if (wall === 'west') pts.push({ x: off, y: s });
    if (wall === 'east') pts.push({ x: room.width - off, y: s });
  }
  const mid = len / 2;
  return pts.sort((p, q) => Math.abs((horizontal ? p.x : p.y) - mid) - Math.abs((horizontal ? q.x : q.y) - mid));
}
const wallMid = (w: Wall, r: { width: number; depth: number }): Point =>
  ({ north: { x: r.width / 2, y: 0 }, south: { x: r.width / 2, y: r.depth }, west: { x: 0, y: r.depth / 2 }, east: { x: r.width, y: r.depth / 2 } })[w];
const wallInward = (w: Wall, _r: unknown): Point => ({ north: { x: 0, y: 1 }, south: { x: 0, y: -1 }, west: { x: 1, y: 0 }, east: { x: -1, y: 0 } })[w];
const centroid = (ps: Point[]): Point => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
