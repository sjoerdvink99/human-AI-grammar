// Representations from design.json. Names follow the identifiers without version suffix.

export type Vec3 = [number, number, number];

/** One primitive part of a procedural asset. */
export interface AssetPart {
  shape: 'box' | 'cylinder' | 'sphere' | 'cone';
  pos: Vec3; // center, metres, relative to asset origin (floor at y=0)
  size: Vec3; // box: w,h,d; cylinder/cone: radius,h,radius; sphere: r,r,r
  color: string;
}

/** (assets: artifact spatial)* and (manual_assets: artifact spatial)* */
export interface Asset {
  id: string; // opaque id; the model never sees a name, only the thumbnail
  catalogCategory: string; // built-in category used for manual browsing (process 8)
  parts: AssetPart[];
}

/** (asset_labels: label record)* — produced by model_1 extract from thumbnails */
export interface AssetLabel {
  assetId: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  colors: string[];
}

/** Object placed in the scene. */
export interface SceneObject {
  id: string;
  assetId: string;
  name: string;
  position: Vec3;
  rotationY: number; // degrees
  scale: number;
  color?: string; // optional tint overriding part colors
}

/** (scene: artifact spatial) */
export interface Scene {
  objects: SceneObject[];
}

/** (object_parameters: artifact record)* — extracted from the scene by a tool */
export interface ObjectParameters {
  id: string;
  name: string;
  position: Vec3;
  rotationY: number;
  scale: number;
  color?: string;
  bboxSize: Vec3;
}

/** (suggestions: artifact record)* — model_1 generate */
export interface Suggestion {
  id: string;
  title: string;
  description: string;
}

/** Operations that make up an action. */
export type ActionOp =
  | { op: 'add'; description: string; position: Vec3; rotationY?: number; scale?: number; assetId?: string; name?: string }
  | { op: 'move'; target: string; position: Vec3 }
  | { op: 'rotate'; target: string; rotationY: number }
  | { op: 'scale'; target: string; scale: number }
  | { op: 'recolor'; target: string; color: string }
  | { op: 'remove'; target: string };

export type AddOp = Extract<ActionOp, { op: 'add' }>;

/** (actions: artifact record)* — one executable action set per suggestion */
export interface ActionSet {
  suggestionId: string;
  ops: ActionOp[];
  version: number; // actions_1, actions_2 … after regeneration
}

/** (asset_query: instruction record) — model_1 generate from an add action */
export interface AssetQuery {
  category: string;
  description: string;
  tags: string[];
}
