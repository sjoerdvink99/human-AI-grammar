// Shared types, JSON schemas, and validators for every record-medium representation in design.json.
// Used by the server (model output schemas + validation) and the client (typing).

export const CATEGORIES = [
  'bed', 'sofa', 'armchair', 'chair', 'office_chair', 'dining_table', 'coffee_table', 'side_table',
  'desk', 'wardrobe', 'dresser', 'bookshelf', 'cabinet', 'tv_stand', 'nightstand', 'bench',
  'rug', 'plant', 'lamp',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const SHAPES = ['rect', 'round'] as const;
export type Shape = (typeof SHAPES)[number];

/** generated_types / wireframe_types / drawn_type: label categorical */
export const ZONE_TYPES = ['sleeping', 'lounge', 'dining', 'work', 'reading', 'storage', 'play', 'entry'] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

/** conversion_request: instruction categorical */
export const DENSITIES = ['minimal', 'standard', 'full'] as const;
export type Density = (typeof DENSITIES)[number];

/** object_candidates / furniture_choice / catalog entries: one piece of furniture, unplaced. cm units. */
export interface FurnitureSpec {
  name: string;
  category: Category;
  width: number; // cm, along x before rotation
  depth: number; // cm, along y before rotation
  color: string; // #rrggbb
  style: string;
  shape: Shape;
}

/** furniture_attributes: a furniture record with a position in the room (center, cm) and rotation (deg). */
export interface FurnitureAttributes extends FurnitureSpec {
  x: number;
  y: number;
  rotation: number;
}

/** object_request: what the user asked to place at a location. */
export interface ObjectRequest {
  category: Category;
  color: string | null;
  style: string | null;
  size: 'small' | 'medium' | 'large' | null;
  material: string | null;
  notes: string;
}

/** room_request: what the user wants in the whole room. */
export interface RoomRequest {
  purpose: string;
  occupants: number | null;
  style: string | null;
  mustHave: Category[];
  avoid: Category[];
  notes: string;
}

/** wireframe_request: which functional zones the user wants. */
export interface WireframeRequest {
  zones: { type: ZoneType; notes: string }[];
  notes: string;
}

/** type_request: the type of a zone the user just drew. */
export interface TypeRequest {
  type: ZoneType;
  label: string;
}

/** wireframe_attributes: a zone rectangle produced by the model (top-left corner, cm). */
export interface ZoneSpec {
  type: ZoneType;
  x: number;
  y: number;
  width: number;
  depth: number;
}

/** furniture_constraints: one per zone, composed by a tool from wireframes + conversion_request. */
export interface FurnitureConstraint {
  zoneId: string;
  zoneType: ZoneType;
  bounds: { x: number; y: number; width: number; depth: number };
  density: Density;
  room: { width: number; depth: number };
}

// ---------- JSON schemas for model structured output ----------

const furnitureSpecProps = {
  name: { type: 'string', description: 'short descriptive name, e.g. "Red velvet armchair"' },
  category: { type: 'string', enum: [...CATEGORIES] },
  width: { type: 'number', description: 'cm, footprint along x' },
  depth: { type: 'number', description: 'cm, footprint along y' },
  color: { type: 'string', description: 'hex color #rrggbb' },
  style: { type: 'string' },
  shape: { type: 'string', enum: [...SHAPES] },
};
const furnitureSpecRequired = ['name', 'category', 'width', 'depth', 'color', 'style', 'shape'];

export const objectRequestSchema = {
  type: 'object',
  properties: {
    category: { type: 'string', enum: [...CATEGORIES] },
    color: { type: ['string', 'null'] },
    style: { type: ['string', 'null'] },
    size: { type: ['string', 'null'], enum: ['small', 'medium', 'large', null] },
    material: { type: ['string', 'null'] },
    notes: { type: 'string' },
  },
  required: ['category', 'color', 'style', 'size', 'material', 'notes'],
};

export const roomRequestSchema = {
  type: 'object',
  properties: {
    purpose: { type: 'string' },
    occupants: { type: ['number', 'null'] },
    style: { type: ['string', 'null'] },
    mustHave: { type: 'array', items: { type: 'string', enum: [...CATEGORIES] } },
    avoid: { type: 'array', items: { type: 'string', enum: [...CATEGORIES] } },
    notes: { type: 'string' },
  },
  required: ['purpose', 'occupants', 'style', 'mustHave', 'avoid', 'notes'],
};

export const wireframeRequestSchema = {
  type: 'object',
  properties: {
    zones: {
      type: 'array',
      items: {
        type: 'object',
        properties: { type: { type: 'string', enum: [...ZONE_TYPES] }, notes: { type: 'string' } },
        required: ['type', 'notes'],
      },
    },
    notes: { type: 'string' },
  },
  required: ['zones', 'notes'],
};

export const typeRequestSchema = {
  type: 'object',
  properties: { type: { type: 'string', enum: [...ZONE_TYPES] }, label: { type: 'string' } },
  required: ['type', 'label'],
};

export const candidatesSchema = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      minItems: 1,
      items: { type: 'object', properties: furnitureSpecProps, required: furnitureSpecRequired },
    },
  },
  required: ['candidates'],
};

export const furnitureAttributesSchema = {
  type: 'object',
  properties: {
    furniture: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ...furnitureSpecProps,
          x: { type: 'number', description: 'center x in cm from the left wall' },
          y: { type: 'number', description: 'center y in cm from the top wall' },
          rotation: { type: 'number', enum: [0, 90, 180, 270] },
        },
        required: [...furnitureSpecRequired, 'x', 'y', 'rotation'],
      },
    },
  },
  required: ['furniture'],
};

export const wireframeAttributesSchema = {
  type: 'object',
  properties: {
    zones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...ZONE_TYPES] },
          x: { type: 'number', description: 'top-left x in cm' },
          y: { type: 'number', description: 'top-left y in cm' },
          width: { type: 'number' },
          depth: { type: 'number' },
        },
        required: ['type', 'x', 'y', 'width', 'depth'],
      },
    },
  },
  required: ['zones'],
};

// ---------- validators (enforce constraints where the representation is produced) ----------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v.trim() : d);

export function isCategory(v: unknown): v is Category {
  return typeof v === 'string' && (CATEGORIES as readonly string[]).includes(v);
}
export function isZoneType(v: unknown): v is ZoneType {
  return typeof v === 'string' && (ZONE_TYPES as readonly string[]).includes(v);
}
export function normalizeColor(v: unknown, fallback = '#a0896b'): string {
  const s = str(v);
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + s.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  return fallback;
}

export function validateFurnitureSpec(raw: any): FurnitureSpec | null {
  if (!raw || !isCategory(raw.category)) return null;
  return {
    name: str(raw.name, raw.category) || raw.category,
    category: raw.category,
    width: Math.round(clamp(num(raw.width, 80), 20, 400)),
    depth: Math.round(clamp(num(raw.depth, 80), 20, 400)),
    color: normalizeColor(raw.color),
    style: str(raw.style, 'modern') || 'modern',
    shape: raw.shape === 'round' ? 'round' : 'rect',
  };
}

export function validateFurnitureAttributes(raw: any, room: { width: number; depth: number }): FurnitureAttributes | null {
  const spec = validateFurnitureSpec(raw);
  if (!spec) return null;
  const rot = ((Math.round(num(raw.rotation, 0) / 90) * 90) % 360 + 360) % 360;
  const [w, d] = rot % 180 === 0 ? [spec.width, spec.depth] : [spec.depth, spec.width];
  // keep the footprint inside the room
  spec.width = Math.min(spec.width, rot % 180 === 0 ? room.width : room.depth);
  spec.depth = Math.min(spec.depth, rot % 180 === 0 ? room.depth : room.width);
  const hw = Math.min(w, room.width) / 2;
  const hd = Math.min(d, room.depth) / 2;
  return {
    ...spec,
    x: Math.round(clamp(num(raw.x, room.width / 2), hw, room.width - hw)),
    y: Math.round(clamp(num(raw.y, room.depth / 2), hd, room.depth - hd)),
    rotation: rot,
  };
}

export function validateZoneSpec(raw: any, room: { width: number; depth: number }): ZoneSpec | null {
  if (!raw || !isZoneType(raw.type)) return null;
  const x = clamp(num(raw.x, 0), 0, room.width - 30);
  const y = clamp(num(raw.y, 0), 0, room.depth - 30);
  return {
    type: raw.type,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(clamp(num(raw.width, 100), 30, room.width - x)),
    depth: Math.round(clamp(num(raw.depth, 100), 30, room.depth - y)),
  };
}

export function validateObjectRequest(raw: any): ObjectRequest | null {
  if (!raw || !isCategory(raw.category)) return null;
  const size = ['small', 'medium', 'large'].includes(raw.size) ? raw.size : null;
  return {
    category: raw.category,
    color: str(raw.color) || null,
    style: str(raw.style) || null,
    size,
    material: str(raw.material) || null,
    notes: str(raw.notes),
  };
}

export function validateRoomRequest(raw: any): RoomRequest | null {
  if (!raw) return null;
  const cats = (a: unknown) => (Array.isArray(a) ? a.filter(isCategory) : []);
  return {
    purpose: str(raw.purpose, 'living room') || 'living room',
    occupants: typeof raw.occupants === 'number' ? Math.max(1, Math.round(raw.occupants)) : null,
    style: str(raw.style) || null,
    mustHave: cats(raw.mustHave),
    avoid: cats(raw.avoid),
    notes: str(raw.notes),
  };
}

export function validateWireframeRequest(raw: any): WireframeRequest | null {
  if (!raw || !Array.isArray(raw.zones)) return null;
  const zones = raw.zones
    .filter((z: any) => z && isZoneType(z.type))
    .map((z: any) => ({ type: z.type as ZoneType, notes: str(z.notes) }));
  return { zones, notes: str(raw.notes) };
}

export function validateTypeRequest(raw: any): TypeRequest | null {
  if (!raw || !isZoneType(raw.type)) return null;
  return { type: raw.type, label: str(raw.label) || raw.type };
}
