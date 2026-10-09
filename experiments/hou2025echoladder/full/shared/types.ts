// Shared types. Names follow the design's identifiers (without version suffix).

export type Vec3 = [number, number, number];

export const MATERIALS = ['matte', 'glossy', 'metal', 'wood', 'fabric', 'glass'] as const;
export type MaterialKind = (typeof MATERIALS)[number];

/** One object in `scene`. Position is the centre of the object's footprint on the floor (metres, y up). Rotation is in degrees. */
export interface SceneObject {
  id: string;
  assetId: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color: string; // #rrggbb, applied to the asset's tintable parts
  material: MaterialKind;
}

/** `scene`: the VR scene being authored. */
export interface SceneState {
  room: { width: number; depth: number; height: number };
  objects: SceneObject[];
}

/** `object_parameters`: position, rotation, scale and appearance of each scene object (plus its footprint size, for spatial reasoning). */
export interface ObjectParameters extends SceneObject {
  size: Vec3; // world-space bounding box size in metres
}

/** `asset_labels`: name, category and descriptive labels for each 3D model. */
export interface AssetLabel {
  assetId: string;
  name: string;
  category: string;
  labels: string[];
}

/** `suggestions`: alternative design suggestions answering the request. */
export interface Suggestion {
  id: string;
  title: string;
  description: string;
}

/** `actions`: executable scene-editing operations for a suggestion. */
export interface AddAction {
  type: 'add';
  description: string; // what object is desired (model_1 output of translate)
  name: string;
  position: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  color?: string;
  material?: MaterialKind;
  // filled in by process 3 (Retrieve Assets for Add Actions)
  assetQuery?: AssetQuery;
  assetId?: string;
  matchScore?: number;
}
export interface ModifyAction {
  type: 'modify';
  objectId: string;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  color?: string;
  material?: MaterialKind;
}
export interface DeleteAction {
  type: 'delete';
  objectId: string;
}
export type Action = AddAction | ModifyAction | DeleteAction;

/** `asset_query`: the desired object's category and description. */
export interface AssetQuery {
  category: string;
  description: string;
}

export interface SuggestResponse {
  sceneViewId: string;
  suggestions: Suggestion[];
}
export interface ActionsResponse {
  actions: Action[];
  warnings: string[];
}
