// Representations from design.json. Names follow the identifiers without their version suffix.

/** object_class: label categorical — the fixed set the model may assign to a plane. */
export const OBJECT_CLASSES = [
  'table',
  'chair',
  'sofa',
  'bed',
  'floor',
  'wall',
  'shelf',
  'box',
  'door',
  'window',
  'screen',
  'other',
] as const;
export type ObjectClass = (typeof OBJECT_CLASSES)[number];

export function isObjectClass(v: unknown): v is ObjectClass {
  return typeof v === 'string' && (OBJECT_CLASSES as readonly string[]).includes(v);
}

/** Normalised rectangle in frame coordinates (0..1). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** camera_feed: artifact visual */
export interface CameraFeed {
  dataUrl: string; // JPEG data URL of the current frame
  width: number;
  height: number;
  source: 'webcam' | 'upload' | 'sample';
  capturedAt: number;
}

/** planes: artifact spatial (collection) */
export interface Plane {
  id: string;
  bbox: Rect;
  area: number; // fraction of the frame
  color: string; // mean colour, hex
  orientation: 'horizontal' | 'vertical';
  /** label-mask cells of the region, for outline drawing (grid coords) */
  cells: number[];
  grid: { cols: number; rows: number };
}

export type Behaviour = 'collect' | 'hazard' | 'goal' | 'decor';

/** proxy_library item / poly_assets item: artifact visual */
export interface ProxyAsset {
  id: string;
  name: string;
  svg: string; // inline SVG markup, viewBox 0 0 100 100
  fits: ObjectClass[]; // physical object classes this proxy can stand in for
  behaviour: Behaviour;
  points: number;
}

/** placement: instruction spatial */
export interface Placement {
  planeId: string;
  x: number; // centre, normalised frame coords
  y: number;
  scale: number; // fraction of frame width
  rotation: number; // degrees
}

/** One entry of virtual_scene: artifact spatial */
export interface PlacedProxy extends Placement {
  uid: string;
  assetId: string;
}

export interface VirtualScene {
  placements: PlacedProxy[];
  version: number;
}

/** object_boxes: artifact spatial (collection) — model_2 output */
export interface ObjectBox extends Rect {
  label: string;
}

/** object_poses: artifact spatial (collection) — tool_1 translate output */
export interface ObjectPose {
  trackId: string; // stable across turns (IoU association)
  label: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  dx: number; // motion since the previous turn
  dy: number;
}

/** player_action: artifact spatial */
export interface PlayerAction {
  x: number;
  y: number;
  t: number;
}

/** game_state: artifact record */
/** A proxy as a game entity, produced by tool_4 translate from virtual_scene. */
export interface GameEntity {
  uid: string;
  assetId: string;
  name: string;
  behaviour: Behaviour;
  points: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  alive: boolean;
  anchorTrackId: string | null; // physical object the proxy is riding on
}

export interface GameState {
  entities: GameEntity[];
  tracks: ObjectPose[]; // last known object_poses
  turn: number;
  score: number;
  lives: number;
  collected: string[]; // placement uids
  reachedGoal: boolean;
  status: 'playing' | 'won' | 'lost';
  events: string[];
}
