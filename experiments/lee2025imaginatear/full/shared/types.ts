// Shared types. Names follow the design's identifiers (without version suffix).

export type Vec3 = [number, number, number];

export type Mode = 'manual' | 'assisted' | 'decided';

/** camera_poses / user_pose: position (eye) plus yaw/pitch in radians. y is up. */
export interface Pose {
  position: Vec3;
  yaw: number; // rotation about +y; yaw 0 looks toward -z
  pitch: number;
}

export interface CameraPose extends Pose {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

/** One part of a primitive-composition mesh, in object-local meters (origin = bottom center). */
export interface MeshPart {
  shape: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus';
  size: Vec3; // box: w,h,d ; sphere: diameter x,y,z ; cylinder/cone: diameter, height, diameter ; torus: outer diameter, tube diameter, -
  position: Vec3;
  rotation?: Vec3; // euler radians
  color: string; // #rrggbb
}

/** preset_models, generated_mesh, retrieved_mesh … */
export interface Asset {
  id: string;
  name: string;
  description: string;
  source: 'preset' | 'generated';
  parts: MeshPart[];
  /** extents of the unscaled mesh, meters */
  size: Vec3;
  referenceImage?: string; // url
  foregroundImage?: string; // url
  createdAt?: string;
}

/** Node in scene_graph. Real objects come from the offline scan, virtual ones are placed by tool_9. */
export interface SceneNode {
  id: string;
  label: string;
  kind: 'real' | 'virtual';
  bbox: AABB;
  // virtual objects only:
  assetId?: string;
  position?: Vec3; // bottom center
  rotationY?: number;
  scale?: number;
}

export interface SceneEdge {
  from: string;
  to: string;
  relation: string; // near, left_of, on_top_of, …
}

export interface SceneGraph {
  version: number;
  location: string;
  bounds: AABB;
  nodes: SceneNode[];
  edges: SceneEdge[];
}

/** action_plan, existing_asset_plan, edit_action_plan, removal_action_plan */
export interface ActionPlan {
  action: 'create' | 'retrieve' | 'update' | 'remove';
  summary: string;
  /** create: description of what to generate; retrieve: name of library asset */
  object_description: string;
  library_asset_id: string | null;
  quantity: number;
  /** update/remove: ids of virtual scene nodes the request refers to */
  target_ids: string[];
  placement_hint: string;
}

/** placement_plan, placement_options, chosen_placement, retrieved_* */
export interface Placement {
  position: Vec3;
  rotationY: number;
  scale: number;
  rationale: string;
}

/** pose_update, pose_update_options, selected_pose_update */
export interface PoseUpdate {
  target_id: string;
  position: Vec3;
  rotationY: number;
  scale: number;
  rationale: string;
}

/** removal_targets, removal_options, selected_removal */
export interface RemovalSet {
  target_ids: string[];
  rationale: string;
}

export interface Suggestion {
  id: string;
  title: string;
  detail: string;
}

export interface Idea {
  id: string;
  text: string;
  source: 'manual' | 'ai-decided' | 'ai-selected';
  color: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  suggestions?: Suggestion[];
}

/** Scene operations executed by tool_9. */
export type SceneOp =
  | { op: 'add'; assetId: string; placement: Placement; label?: string }
  | { op: 'update'; id: string; position: Vec3; rotationY: number; scale: number }
  | { op: 'remove'; ids: string[] };

export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';

export interface JobStep {
  key: string; // e.g. "model_7 assign"
  title: string;
  status: StepStatus;
  output?: unknown;
  error?: string;
}

export interface Job {
  id: string;
  kind: string;
  mode: Mode;
  status: 'running' | 'awaiting' | 'done' | 'error';
  steps: JobStep[];
  /** what the human must choose when status = awaiting */
  awaiting?: { kind: 'mesh' | 'placement' | 'pose' | 'removal'; options: unknown[] };
  result?: unknown;
  error?: string;
  request?: string;
}
