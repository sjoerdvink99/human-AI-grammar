// Primitive-composition meshes: validation, bounds, normalisation.
import type { Asset, MeshPart, Vec3, AABB, SceneNode } from './types.js';

const SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'torus'] as const;

export function partHalfExtents(p: MeshPart): Vec3 {
  const [a, b, c] = p.size;
  let h: Vec3;
  if (p.shape === 'torus') h = [a / 2, b / 2, a / 2];
  else h = [a / 2, b / 2, c / 2];
  if (p.rotation && p.rotation.some((r) => Math.abs(r) > 1e-3)) {
    // exact AABB of a rotated box: |R| · h, with R from XYZ Euler angles (three.js convention)
    const [x, y, z] = p.rotation;
    const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
    const R = [
      [c * e, -c * f, d],
      [a * f + b * e * d, a * e - b * f * d, -b * c],
      [b * f - a * e * d, b * e + a * f * d, a * c],
    ];
    h = R.map((row) => Math.abs(row[0]) * h[0] + Math.abs(row[1]) * h[1] + Math.abs(row[2]) * h[2]) as Vec3;
  }
  return h;
}

export function meshBounds(parts: MeshPart[]): AABB {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const h = partHalfExtents(p);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p.position[i] - h[i]); max[i] = Math.max(max[i], p.position[i] + h[i]); }
  }
  return { min, max };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length >= 3 ? [num(v[0], d[0]), num(v[1], d[1]), num(v[2], d[2])] : d);

/** Validate model output into parts; drops malformed parts; recentres so the bottom sits at y=0, centred in x/z. */
export function sanitizeParts(raw: unknown, maxSize = 8): MeshPart[] {
  if (!Array.isArray(raw)) throw new Error('mesh has no parts array');
  let parts: MeshPart[] = raw.slice(0, 60).flatMap((r): MeshPart[] => {
    const o = r as Record<string, unknown>;
    if (!SHAPES.includes(o.shape as (typeof SHAPES)[number])) return [];
    const size = vec(o.size, [0.2, 0.2, 0.2]).map((s) => Math.min(maxSize, Math.max(0.005, Math.abs(s)))) as Vec3;
    const color = typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : '#999999';
    return [{ shape: o.shape as MeshPart['shape'], size, position: vec(o.position, [0, 0, 0]), rotation: vec(o.rotation, [0, 0, 0]), color }];
  });
  if (!parts.length) throw new Error('mesh has no valid parts');
  const b = meshBounds(parts);
  const off: Vec3 = [-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2];
  const extent = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  const k = extent > maxSize ? maxSize / extent : 1;
  parts = parts.map((p) => ({ ...p, size: p.size.map((s) => s * k) as Vec3, position: p.position.map((v, i) => (v + off[i]) * k) as Vec3 }));
  return parts;
}

export function assetSize(parts: MeshPart[]): Vec3 {
  const b = meshBounds(parts);
  return [0, 1, 2].map((i) => +(b.max[i] - b.min[i]).toFixed(2)) as Vec3;
}

/** World AABB of a placed virtual object (rotation about y, uniform scale, origin at bottom centre). */
export function placedBBox(size: Vec3, position: Vec3, rotationY: number, scale: number): AABB {
  const c = Math.abs(Math.cos(rotationY)), s = Math.abs(Math.sin(rotationY));
  const hx = ((size[0] * c + size[2] * s) / 2) * scale, hz = ((size[0] * s + size[2] * c) / 2) * scale;
  const r = (v: number) => +v.toFixed(2);
  return {
    min: [r(position[0] - hx), r(position[1]), r(position[2] - hz)],
    max: [r(position[0] + hx), r(position[1] + size[1] * scale), r(position[2] + hz)],
  };
}

export function nodeFootprintOverlap(a: AABB, b: AABB, margin = 0): boolean {
  return a.min[0] < b.max[0] + margin && a.max[0] > b.min[0] - margin && a.min[2] < b.max[2] + margin && a.max[2] > b.min[2] - margin;
}

export function describeNode(n: SceneNode): string {
  const c = [0, 1, 2].map((i) => ((n.bbox.min[i] + n.bbox.max[i]) / 2).toFixed(1));
  const s = [0, 1, 2].map((i) => (n.bbox.max[i] - n.bbox.min[i]).toFixed(1));
  return `${n.id} [${n.kind}] "${n.label}" center(x=${c[0]}, z=${c[2]}) size(w=${s[0]}, h=${s[1]}, d=${s[2]}) base_y=${n.bbox.min[1].toFixed(1)}` +
    (n.kind === 'virtual' ? ` rotationY=${(n.rotationY ?? 0).toFixed(2)} scale=${(n.scale ?? 1).toFixed(2)}` : '');
}

export type { Asset };
