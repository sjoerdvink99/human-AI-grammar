// Typed application state. Each type is named after the design identifier it implements
// (r1 … r59, without version). Shared by server and web (web imports types only).

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w (three.js order)

/** r1: scan photo (r1_1 raw, r1_2 enhanced by model_1). */
export interface ScanImage {
  id: string;
  file: string; // absolute path on server
  url: string; // served under /files
  width: number;
  height: number;
  version: 1 | 2;
  enhancement?: Enhancement;
}

/** Parameters model_1 chooses; applied deterministically with sharp. */
export interface Enhancement {
  brightness: number;
  saturation: number;
  contrast: number;
  gamma: number;
  sharpen: boolean;
  rationale: string;
}

/** r2: camera pose of one scan image (r2_2 = floor-aligned by tool_1). */
export interface CameraPose {
  imageId: string;
  position: Vec3;
  quaternion: Quat;
  fovY: number; // degrees, vertical
  width: number;
  height: number;
  version?: 1 | 2;
}

/** r3: sparse metric depth (z-depth along camera forward) for one image. */
export interface SparseDepth {
  imageId: string;
  points: { u: number; v: number; z: number }[]; // pixel coords
}

/** r4: model-estimated relative depth grid (0 = near, 1 = far). */
export interface DenseDepth {
  imageId: string;
  gridW: number;
  gridH: number;
  values: number[]; // row-major gridH x gridW
}

/** One fused 3D point. */
export interface MapPoint {
  p: Vec3;
  c: [number, number, number]; // rgb 0-255
  imageId: string;
  u: number;
  v: number;
  z: number;
  maskId?: string; // set in r5_2
  label?: string; // set in r5_2
}

/** r5: fused point map (r5_1 unlabeled, r5_2 labeled). */
export interface PointMap {
  version: 1 | 2;
  points: MapPoint[];
}

/** r6_1 / r6_2: 2D object mask (bounding region) in one image, from model_3. */
export interface ObjectMask {
  maskId: string;
  imageId: string;
  bbox: [number, number, number, number]; // normalized x0,y0,x1,y1
  confidence: number;
  hint: string;
}

/** r6_3: clustered 3D object instance. */
export interface ObjectSegment3D {
  id: string;
  label: string;
  description: string;
  maskIds: string[];
  pointIdx: number[];
  min: Vec3;
  max: Vec3;
  centroid: Vec3;
  color: [number, number, number];
}

/** r7: tight crop, r8: context crop. */
export interface ObjectCrop {
  maskId: string;
  file: string;
  url: string;
}

/** r9: label assigned by model_4. */
export interface ObjectLabel {
  maskId: string;
  label: string;
  description: string;
}

/** Primitive part of a 3D asset (r30/r34/r35). Offsets are relative to the asset's floor-center origin. */
export interface AssetPart {
  shape: 'box' | 'cylinder' | 'sphere' | 'cone';
  size: Vec3; // box: w,h,d; cylinder/cone: radius,height,radius; sphere: radius,radius,radius
  offset: Vec3;
  rotationDeg: Vec3;
  color: string; // #rrggbb
}

/** r30 / r34 / r35: primitive-based 3D asset (image → 3D by model_11). */
export interface Asset3D {
  id: string;
  name: string;
  dimensions: Vec3; // w,h,d in meters
  parts: AssetPart[];
  sourceImageUrl?: string;
}

/** Node of the scene graph. */
export interface ObjectNode {
  id: string;
  label: string;
  description: string;
  source: 'scan' | 'generated';
  position: Vec3; // floor-center (x, bottom y, z)
  size: Vec3; // w,h,d (axis-aligned before yaw)
  yawDeg: number;
  scale: number;
  color: string;
  points?: { p: Vec3; c: [number, number, number] }[]; // local (relative to position, unrotated)
  asset?: Asset3D;
  hidden?: boolean;
}

export interface ViewNode {
  id: string; // image id
  pose: CameraPose;
}

export interface RelationEdge {
  from: string;
  to: string;
  relation: 'on' | 'near' | 'next_to' | 'above';
}

/** r10: the 3D scene graph. */
export interface SceneGraph {
  version: number;
  room: { min: Vec3; max: Vec3 };
  structure: { p: Vec3; c: [number, number, number] }[]; // background points (walls, floor)
  objects: ObjectNode[];
  views: ViewNode[];
  edges: RelationEdge[];
}

/** r11: query photo for localization. */
export interface QueryImage {
  file: string;
  url: string;
}

/** r12: localized user pose. */
export interface UserPose {
  position: Vec3;
  yawDeg: number;
  fovY: number;
  matchScore: number;
  matchedViewId: string;
}

/** r13: user-written note. */
export interface SceneNote {
  id: string;
  text: string;
  createdAt: string;
}

/** r16 answer and r17 idea rounds. */
export interface QAEntry {
  id: string;
  question: string; // r15
  answer: string; // r16
}
export interface IdeaRound {
  id: string;
  request: string; // r15_2
  ideas: string[]; // r17
}

/** r21: target placement specified by dragging/clicking. */
export interface TargetPlacement {
  position: [number, number]; // x, z
  yawDeg: number;
}

/** r25 / r40 / r46 / r52: command record from model_7 assign. */
export interface CommandRecord {
  transcript: string;
  intent: 'add' | 'move' | 'modify' | 'act_on_set';
  objectDescription: string; // the new or targeted object, in words
  targetObjectIds: string[]; // graph ids the command refers to (may be empty)
  referenceObjectIds: string[]; // anchors such as "next to the sofa"
  relation: string; // e.g. "next to", "on", "in front of", "" if none
  change: string; // for modify / act_on_set: what to do, in words
}

/** r31 / r36 / r37 / r42 / r43: placement record from model_12. */
export interface Placement {
  position: [number, number]; // x, z
  elevation: number; // y of the bottom (0 = floor, or top of an anchor)
  yawDeg: number;
  scale: number;
  anchorObjectId: string;
  rationale: string;
}

/** r47 / r48 / r49: edit op from model_12. */
export interface EditOp {
  objectId: string;
  translate: [number, number, number]; // meters dx, dy, dz
  rotateDeg: number; // yaw delta
  scaleFactor: number; // multiplicative
  color: string; // "" = unchanged
  rationale: string;
}

/** r59 categorical action set. */
export const ACTIONS = ['remove', 'duplicate', 'rotate90', 'drop_to_floor'] as const;
export type ActionCategory = (typeof ACTIONS)[number];

/** r53 / r54 / r55: selection record from model_12 select. */
export interface SelectionRecord {
  objectId: string;
  action: ActionCategory | 'edit';
  edit?: EditOp;
  rationale: string;
}

/** r57: property instruction record (form). */
export interface PropertyInstruction {
  position: [number, number];
  elevation: number;
  yawDeg: number;
  scale: number;
  color: string;
}

/** Operation accepted by tool_9 execute. */
export type SceneOp =
  | { kind: 'add'; asset: Asset3D; placement: Placement; label: string; description: string }
  | { kind: 'move'; objectId: string; placement: Placement | (TargetPlacement & { elevation?: number }) }
  | { kind: 'edit'; edit: EditOp }
  | { kind: 'properties'; objectId: string; props: PropertyInstruction }
  | { kind: 'action'; objectId: string; action: ActionCategory };

export interface JobStep {
  id: string; // design step, e.g. "P1 model_2 extract"
  status: 'running' | 'done' | 'error';
  detail?: string;
  at: string;
}

export interface Job {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'error';
  steps: JobStep[];
  result?: unknown;
  error?: string;
}

export interface AppState {
  scan?: {
    r1: ScanImage[];
    r2: CameraPose[];
    r4?: DenseDepth[];
    r6?: ObjectMask[];
    r7?: ObjectCrop[];
    r8?: ObjectCrop[];
    r9?: ObjectLabel[];
  };
  graph?: SceneGraph; // r10 (current version)
  graphHistory: number[]; // versions seen
  userPose?: UserPose; // r12
  notes: SceneNote[]; // r13
  qa: QAEntry[]; // r15/r16
  ideaRounds: IdeaRound[]; // r17 rounds
  pinnedIdea?: string; // r18
}
