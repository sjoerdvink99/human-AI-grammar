// Shared types. Names follow design.json identifiers (without version suffix).
import { z } from "zod";

/** fixed-length numeric array (JSON-schema friendly: no prefixItems) */
export const vec3 = z.array(z.number().finite()).length(3).transform((v) => v as [number, number, number]);

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** camera_poses: camera-to-world pose (three.js convention: camera looks down -Z) + intrinsics */
export interface CameraPose {
  position: Vec3;
  quaternion: Quat;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/** One captured frame as uploaded by the (simulated) device. */
export interface CaptureFrame {
  index: number;
  /** rgb_frames_1: PNG base64 (no data: prefix) */
  rgbPng: string;
  /** depth_maps_1: Float32Array (metres, view-space z, 0 = missing) base64 */
  depth: string;
  pose: CameraPose;
}

/** masks_1/2: 2D object polygon in normalised image coordinates of one frame */
export interface Mask2D {
  id: string;
  frame: number;
  polygon: [number, number][];
  bbox: [number, number, number, number]; // x0,y0,x1,y1 normalised
  area: number; // normalised polygon area
  label?: string; // semantic_labels_1 attached after model_4
}

/** point_cloud_1/2 */
export interface PointCloud {
  positions: number[]; // xyz flat
  colors: number[]; // rgb 0..1 flat
  labels?: number[]; // index into labelNames, -1 = none (point_cloud_2)
  instances?: number[]; // instance id from tool_5, -1 = none
  labelNames?: string[];
}

/** masks_3: 3D instance produced by tool_5 cluster */
export interface Instance3D {
  id: number;
  label: string;
  pointCount: number;
  centroid: Vec3;
  min: Vec3;
  max: Vec3;
}

// ---------- meshes (preset_models, generated_mesh, chosen_mesh, retrieved_mesh) ----------
export const PartSchema = z.object({
  shape: z.enum(["box", "sphere", "cylinder", "cone", "torus", "capsule"]),
  // box: [w,h,d]; sphere: [r]; cylinder: [rTop,rBottom,h]; cone: [r,h]; torus: [R,tube]; capsule: [r,len]
  size: z.array(z.number().finite().positive().max(20)).min(1).max(3),
  position: vec3,
  rotation: vec3.default([0, 0, 0]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type Part = z.infer<typeof PartSchema>;

export const MeshSchema = z.object({
  name: z.string().min(1).max(80),
  parts: z.array(PartSchema).min(1).max(40),
});
export interface Mesh extends z.infer<typeof MeshSchema> {
  id: string;
  source: "preset" | "generated";
  description?: string;
  /** bounding box in local coordinates (metres), base at y=0 */
  min: Vec3;
  max: Vec3;
  /** foreground image (SVG) the mesh was lifted from, if generated */
  imageSvg?: string;
}

// ---------- scene graph ----------
export interface SceneNode {
  id: string;
  kind: "physical" | "virtual";
  label: string;
  centroid: Vec3;
  min: Vec3;
  max: Vec3;
  // virtual-only
  meshId?: string;
  position?: Vec3;
  yawDeg?: number;
  scale?: number;
  hidden?: boolean;
}
export interface SceneEdge {
  from: string;
  to: string;
  relation: "near" | "on" | "above" | "below" | "next_to";
}
export interface SceneGraph {
  version: number;
  groundY: number;
  bounds: { min: Vec3; max: Vec3 };
  nodes: SceneNode[];
  edges: SceneEdge[];
}

export interface Pose {
  position: Vec3;
  yawDeg: number;
}

// ---------- model_7 action plan ----------
export const ActionPlanSchema = z.object({
  intent: z.enum(["create_new", "use_existing", "edit", "remove", "unknown"]),
  assetDescription: z.string().max(300).default(""),
  targetDescription: z.string().max(200).default(""),
  placementHint: z.string().max(300).default(""),
  editDescription: z.string().max(300).default(""),
  summary: z.string().max(300),
});
export type ActionPlan = z.infer<typeof ActionPlanSchema>;

// ---------- model_12 placement / pose update ----------
export const PlacementSchema = z.object({
  position: vec3,
  yawDeg: z.number().finite(),
  scale: z.number().finite().positive().max(10),
  anchorNodeId: z.string().default(""),
  relation: z.string().max(60).default(""),
  rationale: z.string().max(300),
});
export type Placement = z.infer<typeof PlacementSchema>;

export const PoseUpdateSchema = PlacementSchema.extend({ objectId: z.string() });
export type PoseUpdate = z.infer<typeof PoseUpdateSchema>;

export interface RemovalTarget {
  nodeId: string;
  reason: string;
}

export type RemoveInstruction = "delete" | "hide";

export interface BrainstormIdea {
  title: string;
  description: string;
}

/** server → client progress event for long-running processes */
export interface ProgressEvent {
  step: string; // e.g. "model_1 modify"
  status: "start" | "done" | "error" | "info";
  detail?: string;
  data?: unknown;
}
