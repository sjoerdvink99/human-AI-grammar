// Process 3 — 3D reconstruction.
import type { Object3D, Primitive, PrimitiveKind, View } from '../shared/types';
import { VIEWPOINTS, VIEWPOINT_SPECS } from '../shared/types';
import { dataUrlToBuffer } from './images';
import { callModel } from './model';

const KINDS: PrimitiveKind[] = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'capsule'];
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };

/** Validate and clamp the model's scene so the viewer always receives a well-formed object. */
export function validateObject(o: Object3D): Object3D {
  const fin = (n: unknown, d = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : d);
  const v3 = (a: unknown, d: number, lo: number, hi: number): [number, number, number] => {
    const arr = Array.isArray(a) ? a : [];
    return [0, 1, 2].map((i) => Math.min(hi, Math.max(lo, fin(arr[i], d)))) as [number, number, number];
  };
  const primitives: Primitive[] = (o.primitives ?? [])
    .filter((p) => KINDS.includes(p.kind))
    .slice(0, 200)
    .map((p, i) => ({
      kind: p.kind,
      name: String(p.name || `${p.kind}_${i}`),
      position: v3(p.position, 0, -5, 5),
      rotation: v3(p.rotation, 0, -360, 360),
      scale: v3(p.scale, 0.2, 0.001, 5),
      color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#bbbbbb',
      roughness: Math.min(1, Math.max(0, fin(p.roughness, 0.6))),
      metalness: Math.min(1, Math.max(0, fin(p.metalness, 0))),
    }));
  if (!primitives.length) throw new Error('model_5 translate: reconstruction contained no valid parts');
  return { name: String(o.name || 'object'), primitives };
}

/**
 * [model_5 translate] : views_2 → object_3d.
 * Stand-in for neural surface reconstruction: the model reads the six views and fits a primitive-based 3D model,
 * which the viewer turns into a mesh (and exports as GLB/OBJ).
 */
export async function reconstruct3D(views: View[]): Promise<Object3D> {
  const images = VIEWPOINTS.map((vp) => {
    const v = views.find((x) => x.viewpoint === vp);
    if (!v) throw new Error(`missing view ${vp}`);
    return { name: `${vp}.png`, data: dataUrlToBuffer(v.png).data };
  });
  const out = await callModel<Object3D>({
    role: 'model_5 translate',
    system: 'You are a 3D reconstruction model. From calibrated multi-view images you recover the 3D shape of the object as a set of solid primitives.',
    prompt: `The six images are views of one object from fixed cameras:
${VIEWPOINTS.map((v) => `- ${v}.png: azimuth ${VIEWPOINT_SPECS[v].azimuth}°, elevation ${VIEWPOINT_SPECS[v].elevation}° — ${VIEWPOINT_SPECS[v].hint}`).join('\n')}

Reconstruct the object as 5–80 primitives in a right-handed Y-up coordinate frame: the object's front faces +Z, its right side is +X, it fits inside a cube from -1 to 1 and rests on y = -1.
Primitive kinds and scale meaning:
- box: scale = [width, height, depth]
- sphere: scale = [radiusX, radiusY, radiusZ]
- cylinder / cone / capsule: scale = [radius, height, radius] (axis along local Y)
- torus: scale = [majorRadius, tubeRadius, 1] (ring in local XY plane)
rotation is XYZ Euler in degrees; position is the primitive's centre. color is #rrggbb sampled from the images; roughness and metalness 0–1.
Reproduce silhouettes from every view, proportions, colours and distinctive parts.`,
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        primitives: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: KINDS },
              name: { type: 'string' },
              position: vec3,
              rotation: vec3,
              scale: vec3,
              color: { type: 'string' },
              roughness: { type: 'number' },
              metalness: { type: 'number' },
            },
            required: ['kind', 'name', 'position', 'rotation', 'scale', 'color', 'roughness', 'metalness'],
          },
        },
      },
      required: ['name', 'primitives'],
    },
    images,
    timeoutMs: 600_000,
  });
  return validateObject(out);
}
