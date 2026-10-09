// Scene construction and the deterministic spatial tool steps that write r1 / r2.
import type { Camera, ObjKind, Rect, Scene, SceneObject, Vec3 } from './types';
import { svgSize } from './svg';

let counter = 0;
export const newId = (p = 'obj') => `${p}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export const DEFAULT_CAMERA: Camera = { azimuth: 30, elevation: 28, distance: 11, target: [0, 0.8, 0], fov: 45 };

export function makeObject(kind: ObjKind, at: Vec3 = [0, 0, 0], name?: string): SceneObject {
  const size: Vec3 = kind === 'box' ? [1.5, 1.5, 1.5] : kind === 'sphere' ? [1.2, 1.2, 1.2] : kind === 'cylinder' ? [1, 2, 1] : [1.5, 1.5, 0.02];
  const color = kind === 'box' ? '#c8a27a' : kind === 'sphere' ? '#6fae6a' : kind === 'cylinder' ? '#8c6b4f' : '#ffffff';
  return { id: newId(kind), name: name ?? kind, kind, position: at, size, rotationY: 0, color };
}

export function defaultScene(): Scene {
  const house = { ...makeObject('box', [-1.5, 0, 0], 'house'), size: [3, 2.2, 2.4] as Vec3, color: '#d9b99b' };
  const roof = { ...makeObject('box', [-1.5, 2.2, 0], 'roof'), size: [3.2, 0.5, 2.6] as Vec3, color: '#a0522d' };
  const trunk = { ...makeObject('cylinder', [2.2, 0, 0.5], 'tree trunk'), size: [0.4, 1.4, 0.4] as Vec3, color: '#7a5230' };
  const crown = { ...makeObject('sphere', [2.2, 1.2, 0.5], 'tree crown'), size: [1.8, 1.8, 1.8] as Vec3, color: '#4f9a4a' };
  const rock = { ...makeObject('sphere', [0.9, 0, 2.2], 'rock'), size: [0.8, 0.8, 0.8] as Vec3, color: '#8d929b' };
  return { objects: [house, roof, trunk, crown, rock] };
}

const snap = (v: number, step = 0.25) => Math.round(v / step) * step;

function footprint(o: SceneObject): Rect {
  const r = Math.max(o.size[0], o.kind === 'billboard' ? 0.1 : o.size[2]) / 2;
  return { x: o.position[0] - r, y: o.position[2] - r, w: 2 * r, h: 2 * r };
}

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Process 1 [tool translate]: r1_2 + r2_1 + r3 (selected ids) + r4 (ground point) -> r1_3 + r2_2.
 * Moves the selected objects so their group centre lands on the picked point (grid-snapped,
 * stacked objects keep their relative offsets), nudges them off objects they would collide
 * with, and re-targets the camera at the new location.
 */
export function placeObjects(scene: Scene, camera: Camera, selected: string[], point: Vec3): { scene: Scene; camera: Camera } {
  const sel = scene.objects.filter((o) => selected.includes(o.id));
  if (!sel.length) return { scene, camera: { ...camera, target: [snap(point[0]), camera.target[1], snap(point[2])] } };
  const cx = sel.reduce((a, o) => a + o.position[0], 0) / sel.length;
  const cz = sel.reduce((a, o) => a + o.position[2], 0) / sel.length;
  let dx = snap(point[0]) - cx;
  let dz = snap(point[2]) - cz;
  const others = scene.objects.filter((o) => !selected.includes(o.id));
  for (let i = 0; i < 40; i++) {
    const hit = sel.some((o) => others.some((p) => overlaps(footprint({ ...o, position: [o.position[0] + dx, 0, o.position[2] + dz] }), footprint(p))));
    if (!hit) break;
    dx += 0.25;
  }
  const objects = scene.objects.map((o) =>
    selected.includes(o.id) ? { ...o, position: [snap(o.position[0] + dx), o.position[1], snap(o.position[2] + dz)] as Vec3 } : o,
  );
  const ty = Math.max(...sel.map((o) => o.position[1] + o.size[1] / 2));
  return { scene: { objects }, camera: { ...camera, target: [snap(cx + dx), ty, snap(cz + dz)] } };
}

/** Process 6 / 7 / 8 [tool translate]: put a texture on one object (-> r1_5, r1_6, r1_7). */
export function applyTexture(scene: Scene, objectId: string, texture: string): Scene {
  return { objects: scene.objects.map((o) => (o.id === objectId ? { ...o, texture } : o)) };
}

/**
 * Process 18 [tool translate]: r1_3 + r40 -> r1_8. Adds the generated object image as a
 * textured upright plane at the camera target, facing the camera, sized by its aspect ratio.
 */
export function addGeneratedObject(scene: Scene, camera: Camera, svg: string, name: string): { scene: Scene; id: string } {
  const { width, height } = svgSize(svg);
  const h = 2;
  const w = Math.max(0.3, Math.min(6, (h * width) / Math.max(1, height)));
  const o: SceneObject = {
    id: newId('billboard'),
    name: name.slice(0, 40) || 'generated object',
    kind: 'billboard',
    position: [snap(camera.target[0]), 0, snap(camera.target[2])],
    size: [w, h, 0.02],
    rotationY: camera.azimuth,
    color: '#ffffff',
    texture: svg,
  };
  return { scene: { objects: [...scene.objects, o] }, id: o.id };
}
