// Deterministic [tool …] steps from design.json.
import {
  validateFurnitureAttributes,
  type Density, type FurnitureAttributes, type FurnitureConstraint, type FurnitureSpec,
  type ObjectRequest, type TypeRequest, type ZoneSpec,
} from '../shared/schemas';
import type { FurnitureItem, Layout, Point, Rect, Room, Zone } from './types';

let counter = 0;
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/** P1 tool compose / P2 human compose: furniture_choice (or catalog_choice) + location → added to manual_layout */
export function placeAt(spec: FurnitureSpec, location: Point, room: Room, rotation = 0): FurnitureItem {
  const placed = validateFurnitureAttributes({ ...spec, x: location.x, y: location.y, rotation }, room)!;
  return { ...placed, id: uid('f') };
}

/** P3 / P6 tool translate: furniture_attributes* → a layout (validated, inside the room, with ids) */
export function attributesToLayout(attrs: FurnitureAttributes[], room: Room): Layout {
  return attrs
    .map((a) => validateFurnitureAttributes(a, room))
    .filter((a): a is FurnitureAttributes => !!a)
    .map((a) => ({ ...a, id: uid('f') }));
}

/** P4 tool translate: wireframe_attributes* → generated_wireframes* + generated_types* */
export function zoneSpecsToZones(specs: ZoneSpec[]): Zone[] {
  return specs.map((s) => ({ ...s, id: uid('z'), label: s.type, source: 'generated' as const }));
}

/** P5 tool translate: drawn_area + type_request → drawn_wireframe + drawn_type */
export function areaToZone(area: Rect, type: TypeRequest): Zone {
  return {
    id: uid('z'),
    type: type.type,
    label: type.label || type.type,
    x: Math.round(area.x),
    y: Math.round(area.y),
    width: Math.round(area.width),
    depth: Math.round(area.depth),
    source: 'drawn',
  };
}

/** P6 tool compose: wireframes_2* + wireframe_types_1* + conversion_request → furniture_constraints* */
export function zonesToConstraints(zones: Zone[], density: Density, room: Room): FurnitureConstraint[] {
  return zones.map((z) => ({
    zoneId: z.id,
    zoneType: z.type,
    bounds: { x: z.x, y: z.y, width: z.width, depth: z.depth },
    density,
    room: { width: room.width, depth: room.depth },
  }));
}

/** P7 tool translate: object_request → confirmation_text */
export function confirmationText(r: ObjectRequest): string {
  const words = [r.size, r.color, r.material, r.style, r.category.replace(/_/g, ' ')].filter(Boolean).join(' ');
  const article = /^[aeiou]/i.test(words) ? 'an' : 'a';
  return `Okay, looking for ${article} ${words}${r.notes ? `, ${r.notes}` : ''}.`;
}

/** P8 human compose helper: copied_furniture* pasted into a workspace layout with fresh ids, kept inside the room */
export function pasteItems(items: FurnitureItem[], room: Room, offset = 0): Layout {
  return items
    .map((i) => validateFurnitureAttributes({ ...i, x: i.x + offset, y: i.y + offset }, room))
    .filter((a): a is FurnitureAttributes => !!a)
    .map((a) => ({ ...a, id: uid('f') }));
}

/** footprint of a rotated item, for hit-testing and clamping */
export function footprint(i: { width: number; depth: number; rotation: number }) {
  return i.rotation % 180 === 0 ? { w: i.width, d: i.depth } : { w: i.depth, d: i.width };
}

export function clampItem<T extends FurnitureItem>(i: T, room: Room): T {
  const { w, d } = footprint(i);
  return {
    ...i,
    x: Math.round(Math.min(room.width - w / 2, Math.max(w / 2, i.x))),
    y: Math.round(Math.min(room.depth - d / 2, Math.max(d / 2, i.y))),
  };
}

export function clampZone(z: Zone, room: Room): Zone {
  const width = Math.max(30, Math.min(z.width, room.width));
  const depth = Math.max(30, Math.min(z.depth, room.depth));
  return {
    ...z,
    width: Math.round(width),
    depth: Math.round(depth),
    x: Math.round(Math.min(room.width - width, Math.max(0, z.x))),
    y: Math.round(Math.min(room.depth - depth, Math.max(0, z.y))),
  };
}
