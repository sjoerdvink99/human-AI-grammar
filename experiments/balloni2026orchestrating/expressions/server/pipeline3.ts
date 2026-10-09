// Process 3: lift the accepted multi-view set (views_2) to a 3D object.
import type { Object3D, Primitive, Project, View } from '../shared/types.ts';
import { callModel } from './model.ts';
import { viewPng } from './pipeline1.ts';
import { save } from './store.ts';

const TYPES: Primitive['type'][] = ['box', 'sphere', 'cylinder', 'cone', 'torus'];

function vec3(v: unknown, fallback: [number, number, number], what: string): [number, number, number] {
  if (v === undefined) return fallback;
  if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new Error(`${what} must be [x,y,z] numbers`);
  return v as [number, number, number];
}

export function validateObject3D(v: unknown): Object3D {
  const prims = (v as { primitives?: unknown })?.primitives;
  if (!Array.isArray(prims) || prims.length < 1 || prims.length > 200) throw new Error('primitives must be an array of 1-200 items');
  return {
    primitives: prims.map((r, i) => {
      const o = r as Record<string, unknown>;
      const type = String(o.type) as Primitive['type'];
      if (!TYPES.includes(type)) throw new Error(`primitive ${i}: unknown type ${o.type}`);
      const color = String(o.color ?? '#999999');
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error(`primitive ${i}: color must be #rrggbb`);
      const scale = vec3(o.scale, [1, 1, 1], 'scale');
      if (scale.some((x) => x <= 0 || x > 10)) throw new Error(`primitive ${i}: scale out of range`);
      return { type, name: o.name ? String(o.name) : undefined, position: vec3(o.position, [0, 0, 0], 'position'), rotation: vec3(o.rotation, [0, 0, 0], 'rotation'), scale, color };
    }),
  };
}

// ---- model_5 translate : views_2* -> object_3d ----
export async function reconstruct3D(projectId: string, views: View[]): Promise<Object3D> {
  const pngs = views.map((v) => viewPng(projectId, v, 'v2'));
  return callModel({
    role: 'model_5 translate',
    model: 'sonnet',
    images: pngs,
    system:
      'You reconstruct a 3D object from multiple views as a composition of coloured primitives (box, sphere, cylinder, cone, torus). ' +
      'Unit primitives: box is 1x1x1, sphere has diameter 1, cylinder and cone have diameter 1 and height 1 along Y, torus has major diameter 1 and tube diameter 0.3 in the XY plane. ' +
      'Coordinates: Y is up, the object stands on y=0, it fits within about 2 units, the front faces +Z. Rotation is Euler XYZ in radians. Use enough primitives (typically 5-60) to capture the silhouette and main parts.',
    prompt:
      `The images are views of one object from these camera azimuths (0 = front, looking at the object from +Z; 90 = from the object's right, +X):\n` +
      views.map((v, i) => `Image ${i + 1}: azimuth ${v.azimuth}° (${v.label})`).join('\n') +
      `\n\nReturn JSON: {"primitives":[{"name":"...","type":"box|sphere|cylinder|cone|torus","position":[x,y,z],"rotation":[rx,ry,rz],"scale":[sx,sy,sz],"color":"#rrggbb"}]}`,
    validate: validateObject3D,
  });
}

export async function runProcess3(p: Project): Promise<void> {
  const round = p.rounds.find((r) => r.id === p.acceptedRound);
  const views = round?.views2;
  if (!views) throw new Error('no accepted views');
  p.p3 = { status: 'running', fromRound: round!.id };
  save(p);
  try {
    p.p3.object3d = await reconstruct3D(p.id, views);
    p.p3.status = 'done';
  } catch (e) {
    p.p3.status = 'error';
    p.p3.error = (e as Error).message;
  }
  save(p);
}
