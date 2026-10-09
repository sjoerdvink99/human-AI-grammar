// Shared types. Names follow the design's identifiers (without version suffix).
import { z } from 'zod';

/** Fixed set of furniture categories (labels for wireframes, categories for furniture). */
export const CATEGORIES = [
  'bed', 'nightstand', 'wardrobe', 'dresser', 'desk', 'chair', 'armchair', 'sofa',
  'coffee_table', 'dining_table', 'tv_stand', 'bookshelf', 'cabinet', 'lamp', 'plant', 'rug',
] as const;
export type Category = (typeof CATEGORIES)[number];
export const CategorySchema = z.enum(CATEGORIES);

export const STYLES = ['modern', 'classic', 'scandinavian', 'industrial', 'rustic', 'minimal'] as const;
export type Style = (typeof STYLES)[number];
export const StyleSchema = z.enum(STYLES);

/** Typical sizes in metres [width, depth, height] used for defaults and sanity clamping. */
export const DEFAULT_SIZE: Record<Category, [number, number, number]> = {
  bed: [1.6, 2.1, 0.9], nightstand: [0.5, 0.4, 0.55], wardrobe: [1.2, 0.6, 2.0], dresser: [1.2, 0.5, 0.85],
  desk: [1.3, 0.65, 0.75], chair: [0.5, 0.5, 0.9], armchair: [0.85, 0.85, 0.9], sofa: [2.1, 0.9, 0.85],
  coffee_table: [1.1, 0.6, 0.42], dining_table: [1.6, 0.9, 0.75], tv_stand: [1.6, 0.45, 0.55],
  bookshelf: [0.9, 0.35, 1.9], cabinet: [0.9, 0.45, 1.0], lamp: [0.4, 0.4, 1.6], plant: [0.5, 0.5, 1.1],
  rug: [2.0, 1.4, 0.01],
};

export interface Vec2 { x: number; z: number }
export interface Size3 { w: number; d: number; h: number }

/** Room shell (room). Floor centred on the origin. */
export interface RoomSpec { width: number; depth: number; height: number; room_type: string }

/** A furniture model description (catalog entries, object_candidates, furniture_choice). */
export const FurnitureSpecSchema = z.object({
  name: z.string().min(1).max(60),
  category: CategorySchema,
  style: StyleSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  size: z.object({ w: z.number(), d: z.number(), h: z.number() }),
});
export type FurnitureSpec = z.infer<typeof FurnitureSpecSchema>;

/** A placed furniture object in a layout. */
export interface FurnitureItem extends FurnitureSpec { id: string; position: Vec2; rotation: number /* degrees */ }

/** furniture_attributes: generated categories, positions, sizes and orientations. */
export const FurnitureAttrSchema = FurnitureSpecSchema.extend({
  position: z.object({ x: z.number(), z: z.number() }),
  rotation: z.number(),
});
export type FurnitureAttr = z.infer<typeof FurnitureAttrSchema>;

/** wireframe_attributes: generated furniture placements for a wireframe layout. */
export const WireframeAttrSchema = z.object({
  type: CategorySchema,
  x: z.number(), z: z.number(), w: z.number(), d: z.number(), rotation: z.number(),
});
export type WireframeAttr = z.infer<typeof WireframeAttrSchema>;

/** A labeled floor rectangle (generated_wireframes / drawn_wireframe / wireframes + their type labels). */
export interface Wireframe { id: string; type: Category; x: number; z: number; w: number; d: number; rotation: number }

/** object_request: structured furniture attributes parsed from a spoken request. */
export const ObjectRequestSchema = z.object({
  category: CategorySchema,
  style: StyleSchema.nullable(),
  color: z.string().nullable(),
  material: z.string().nullable(),
  size_hint: z.enum(['small', 'medium', 'large']).nullable(),
  details: z.string().nullable(),
});
export type ObjectRequest = z.infer<typeof ObjectRequestSchema>;

/** room_request: structured room parameters parsed from a spoken request. */
export const RoomRequestSchema = z.object({
  room_type: z.string(),
  style: StyleSchema.nullable(),
  palette: z.string().nullable(),
  must_include: z.array(CategorySchema),
  object_count: z.number().int().min(2).max(16).nullable(),
});
export type RoomRequest = z.infer<typeof RoomRequestSchema>;

/** wireframe_request: structured parameters parsed from a layout request. */
export const WireframeRequestSchema = z.object({
  room_type: z.string(),
  must_include: z.array(CategorySchema),
  object_count: z.number().int().min(2).max(16).nullable(),
});
export type WireframeRequest = z.infer<typeof WireframeRequestSchema>;

/** type_request: the furniture type parsed from speech. */
export const TypeRequestSchema = z.object({ type: CategorySchema });
export type TypeRequest = z.infer<typeof TypeRequestSchema>;

/** furniture_constraints: types, positions and sizes the furniture must fit. */
export interface FurnitureConstraint { type: Category; x: number; z: number; w: number; d: number; rotation: number }

/** conversion_request */
export type ConversionRequest = 'to_furniture' | 'to_wireframes';

/** One workspace (miniature room variant). */
export interface Workspace {
  id: string;
  name: string;
  room: RoomSpec;
  view: 'furnished' | 'wireframe';
  furniture: FurnitureItem[];
  wireframes: Wireframe[];
}

export const uid = () => Math.random().toString(36).slice(2, 10);
