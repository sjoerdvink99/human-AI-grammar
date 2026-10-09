// Typed representations from design.json. Names follow the design identifiers
// without their version suffix.
import { z } from "zod";

export type Vec3 = [number, number, number];

/** Head pose of the wearer: camera position (m) and orientation (rad). */
export interface Pose {
  position: Vec3;
  yaw: number;
  pitch: number;
}

/** Eye-gaze sample: pixel in the frame plus a world-space ray. */
export interface Gaze {
  pixel: [number, number];
  origin: Vec3;
  direction: Vec3;
}

/** sensor_stream: one multimodal sample (RGB + pose + gaze + depth points). */
export interface SensorFrame {
  seq: number;
  t: number; // seconds since stream start
  pose: Pose;
  gaze: Gaze;
  /** Sparse depth samples in world coordinates with RGB colour (0-255). */
  depthPoints: { p: Vec3; c: [number, number, number] }[];
}

export const FRAME_WIDTH = 640;
export const FRAME_HEIGHT = 360;
export const FOCAL_PX = 480;

// ---- object_detections: label record * ---------------------------------------
export const ObjectDetectionSchema = z.object({
  label: z.string().min(1).max(40),
  confidence: z.number().min(0).max(1),
  /** normalized [x, y, w, h], origin top-left */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});
export type ObjectDetection = z.infer<typeof ObjectDetectionSchema>;
export const ObjectDetectionsSchema = z.object({ objects: z.array(ObjectDetectionSchema).max(20) });

// ---- action_detections: label record * ---------------------------------------
export const ActionDetectionSchema = z.object({
  verb: z.string().min(1).max(30),
  noun: z.string().min(1).max(30),
  confidence: z.number().min(0).max(1),
});
export type ActionDetection = z.infer<typeof ActionDetectionSchema> & { label: string };
export const ActionDetectionsSchema = z.object({ actions: z.array(ActionDetectionSchema).max(5) });

// ---- task_state: label record -----------------------------------------------
export const TaskStateSchema = z.object({
  currentStep: z.number().int().min(0),
  stepText: z.string(),
  completedSteps: z.array(z.number().int().min(0)),
  status: z.enum(["not_started", "in_progress", "completed", "error"]),
  error: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type TaskState = z.infer<typeof TaskStateSchema>;

/** One perception cycle: the three model outputs for one analysed frame. */
export interface PerceptionEntry {
  frameSeq: number;
  t: number; // timestamp of the analysed frame
  objects: ObjectDetection[];
  actions: ActionDetection[];
  taskState: TaskState | null;
  latencyMs: { objects: number; actions: number; taskState: number };
  errors: string[];
}

// ---- sessions: artifact record * ---------------------------------------------
export interface FrameMeta {
  i: number;
  t: number;
  pose: Pose;
  gaze: Gaze;
}

export interface SessionSummary {
  id: string;
  name: string;
  taskDescription: string;
  startedAt: string; // ISO
  duration: number; // s
  frameCount: number;
  perceptionCount: number;
  objectLabels: string[];
  actionLabels: string[];
  maxStepReached: number;
  errorCount: number;
}

export interface Session extends SessionSummary {
  fps: number;
  frames: FrameMeta[];
  perception: PerceptionEntry[];
}

// ---- session_filters: selection record ---------------------------------------
export const SessionFiltersSchema = z.object({
  text: z.string().optional(),
  from: z.string().optional(), // ISO date
  to: z.string().optional(),
  minDuration: z.number().optional(),
  maxDuration: z.number().optional(),
  objects: z.array(z.string()).optional(),
  actions: z.array(z.string()).optional(),
  hasErrors: z.boolean().optional(),
});
export type SessionFilters = z.infer<typeof SessionFiltersSchema>;

// ---- model_timeline ----------------------------------------------------------
export interface TimelineSegment {
  start: number;
  end: number;
  confidence: number;
}
export interface TimelineTrack {
  group: "object" | "action" | "step";
  label: string;
  segments: TimelineSegment[];
}

// ---- panorama ----------------------------------------------------------------
export const PanoramaModeSchema = z.enum(["whole", "per_step", "window"]);
export type PanoramaMode = z.infer<typeof PanoramaModeSchema>;
export interface PanoramicMosaic {
  index: number;
  label: string;
  start: number;
  end: number;
  url: string;
  width: number;
  height: number;
  /** equirectangular mapping: x = (azimuth - yawOrigin) * pxPerRad, y = (elevTop - elevation) * pxPerRad */
  yawOrigin: number;
  elevTop: number;
  pxPerRad: number;
}

// ---- spatial -----------------------------------------------------------------
export interface SpatialData {
  worldCloud: { positions: number[]; colors: number[] };
  gazePoints: { t: number; p: Vec3 }[];
  objectPositions: { label: string; t: number; p: Vec3; confidence: number }[];
  gazeHeatmap: { cellSize: number; cells: { p: Vec3; count: number }[]; max: number };
}

export interface MatchedFrame {
  t: number;
  frameIndex: number;
  frameUrl: string;
  gaze: [number, number];
  predictions: PerceptionEntry | null;
}
