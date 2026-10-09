// Validation of generative outputs: enforce the fixed category set, realistic sizes, room bounds,
// and (process 6) that generated furniture fits its wireframe constraint.
import { DEFAULT_SIZE, type Category, type FurnitureAttr, type FurnitureConstraint, type FurnitureSpec, type RoomSpec, type WireframeAttr } from '../shared/types.ts';
import { clampToRoom, normDeg } from '../shared/geometry.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const round = (v: number) => Math.round(v * 100) / 100;

export function sanitizeSize(category: Category, s: { w: number; d: number; h: number }) {
  const [w, d, h] = DEFAULT_SIZE[category];
  return {
    w: round(clamp(s.w, w * 0.4, w * 2.2)),
    d: round(clamp(s.d, d * 0.4, d * 2.2)),
    h: category === 'rug' ? 0.01 : round(clamp(s.h, h * 0.4, h * 1.8)),
  };
}

export function sanitizeSpec(spec: FurnitureSpec): FurnitureSpec {
  return { ...spec, size: sanitizeSize(spec.category, spec.size) };
}

export function sanitizeAttr(a: FurnitureAttr, room: RoomSpec): FurnitureAttr {
  const size = sanitizeSize(a.category, a.size);
  const rotation = normDeg(a.rotation);
  return { ...a, size, rotation, position: clampToRoom(a.position, size.w, size.d, rotation, room) };
}

export function sanitizeWireframe(w: WireframeAttr, room: RoomSpec): WireframeAttr {
  const size = sanitizeSize(w.type, { w: w.w, d: w.d, h: 1 });
  const rotation = normDeg(w.rotation);
  const p = clampToRoom({ x: w.x, z: w.z }, size.w, size.d, rotation, room);
  return { type: w.type, x: p.x, z: p.z, w: size.w, d: size.d, rotation };
}

/** Furniture generated for a constraint keeps its category, position and footprint bounds. */
export function fitToConstraint(a: FurnitureAttr | undefined, c: FurnitureConstraint, room: RoomSpec): FurnitureAttr {
  const [, , dh] = DEFAULT_SIZE[c.type];
  const base: FurnitureAttr = a ?? { name: c.type.replace('_', ' '), category: c.type, style: 'modern', color: '#9a8f80', size: { w: c.w, d: c.d, h: dh }, position: { x: c.x, z: c.z }, rotation: c.rotation };
  const rot = normDeg(base.rotation);
  // Keep the rectangle's orientation, flipped by 180 if the model's choice is closer to that.
  const rotation = Math.abs(normDeg(rot - c.rotation) - 180) < 90 ? normDeg(c.rotation + 180) : normDeg(c.rotation);
  const h = c.type === 'rug' ? 0.01 : round(clamp(base.size.h, dh * 0.4, dh * 1.8));
  return {
    name: base.name,
    category: c.type,
    style: base.style,
    color: base.color,
    size: { w: round(clamp(base.size.w, c.w * 0.75, c.w)), d: round(clamp(base.size.d, c.d * 0.75, c.d)), h },
    position: clampToRoom({ x: c.x, z: c.z }, c.w, c.d, c.rotation, room),
    rotation,
  };
}
