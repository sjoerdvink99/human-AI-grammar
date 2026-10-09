// Representations of the design, named after their identifiers (see PLAN.md).

export const STYLES = ['modern', 'scandinavian', 'industrial', 'bohemian', 'traditional'] as const;
export type Style = (typeof STYLES)[number];

export const CATEGORIES = [
  'bed', 'sofa', 'armchair', 'coffee-table', 'dining-table', 'chair',
  'desk', 'shelf', 'wardrobe', 'rug', 'plant', 'lamp',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ZONES = ['sleeping', 'seating', 'dining', 'work', 'storage', 'decor'] as const;
export type Zone = (typeof ZONES)[number];

/** r3 / r6 / r14 / r19 item: a furniture image with its physical size (cm). */
export interface Asset {
  id: string;
  name: string;
  category: Category;
  style: Style;
  width: number; // x extent, cm
  depth: number; // y extent, cm
  height: number; // cm, for the 3D view
  color: string; // dominant colour
  svg: string; // top-down drawing, viewBox 0 0 width depth
}

export interface PlacedItem {
  id: string;
  assetId: string;
  x: number; // centre, cm
  y: number; // centre, cm
  rotation: number; // degrees, clockwise
}

/** r2 / r18: the spatial layout of a room. */
export interface Layout {
  room: { width: number; depth: number };
  items: PlacedItem[];
}

/** A room as the three representations r1 + r2 + r3. */
export interface Room {
  render: string; // r1: PNG data URL
  layout: Layout; // r2
  assets: Asset[]; // r3
}

export interface Point { x: number; y: number }

/** r4 item: footprint of one placed piece. */
export interface Footprint {
  itemId: string;
  assetId: string;
  category: Category;
  corners: Point[]; // 4 rotated corners, cm
  bbox: { x: number; y: number; w: number; h: number };
}

/** r8: spatial instruction for tool_3 modify. */
export interface Placement { x: number; y: number; rotation: number }

/** r10: scene record of the walkthrough. */
export interface Camera { x: number; y: number; yaw: number; eye: number } // cm, radians
export interface SceneObject {
  id: string;
  name: string;
  category: Category;
  screenBox: { x: number; y: number; w: number; h: number } | null; // px in the view
}
export interface SceneRecord {
  camera: Camera;
  view: { width: number; height: number };
  objects: SceneObject[];
  log: string[];
}

/** r11: a sketch over the 3D view. */
export interface Sketch { points: (Point & { t: number })[] }

/** r12 item: target in screen space (model output). */
export interface ScreenTarget { x: number; y: number; kind: 'waypoint' | 'look'; objectId?: string }

/** r13 item: target in floor space. */
export interface FloorTarget { x: number; y: number; kind: 'waypoint' | 'look' }
