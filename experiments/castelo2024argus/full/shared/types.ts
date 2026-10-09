// Shared types. Names follow the design's identifiers (without version suffix).

export type Vec3 = [number, number, number];

/** task_description: the steps of the physical task the performer is following */
export interface TaskDescription {
  id: string;
  title: string;
  steps: string[];
  /** objects that may appear in the scene (vocabulary for the detector) */
  objects: string[];
}

export interface HeadPose {
  position: Vec3;
  yaw: number; // radians, 0 = looking along -z
  pitch: number; // radians, positive = up
}

/** One depth sample: pixel location (normalised) + metric depth + world point it hit. */
export interface DepthSample {
  u: number;
  v: number;
  depth: number; // metres, -1 if no hit
  world: Vec3;
  color: string;
}

/** sensor_stream: live camera, depth, gaze and position data from the AR headset (one sample) */
export interface SensorSample {
  t: number; // ms since stream start
  frameId: string; // file name of the camera frame PNG
  head: HeadPose;
  gaze: { origin: Vec3; direction: Vec3; hit: Vec3 | null };
  depth: DepthSample[];
  imu: { accel: Vec3; gyro: Vec3 };
  /** Simulator ground truth: never shown to models, only used for evaluation displays. */
  truth?: { step: number; action: string; error: string | null };
}

/** object_detections: detected objects with locations and confidence scores */
export interface ObjectDetection {
  label: string;
  confidence: number; // 0..1
  /** normalised [x, y, w, h] in the camera frame */
  bbox: [number, number, number, number];
  /** 3D location (world coords) derived from depth at the box centre, if available */
  position?: Vec3 | null;
}

/** action_detections: recognized actions with confidence scores */
export interface ActionDetection {
  action: string;
  confidence: number;
}

/** task_state: the predicted current task step and any detected errors */
export interface TaskState {
  step: number; // 0-based index into task.steps, -1 = not started
  stepConfidences: number[]; // one per step
  error: { detected: boolean; message: string | null };
  reasoning: string;
}

/** One complete model inference cycle (process 1) on one sensor sample. */
export interface InferenceResult {
  t: number; // timestamp of the sensor sample that was analysed
  frameId: string;
  objects: ObjectDetection[];
  actions: ActionDetection[];
  taskState: TaskState;
  latencyMs: { model_1: number; model_2: number; model_3: number };
  provider: string;
  failures: string[];
}

/** sessions: stored recorded session metadata (used for histograms in process 3) */
export interface SessionMeta {
  id: string;
  name: string;
  task: string;
  createdAt: string;
  durationSec: number;
  frameCount: number;
  inferenceCount: number;
  meanObjectConfidence: number;
  meanActionConfidence: number;
  errorCount: number;
  stepsReached: number;
  provider: string;
}

/** session: a full recorded session */
export interface Session {
  meta: SessionMeta;
  task: TaskDescription;
  samples: SensorSample[];
  inferences: InferenceResult[];
}

/** session_filters: histogram filter ranges brushed over session metadata */
export type SessionFilters = Partial<Record<NumericMetaField, [number, number]>>;

export const NUMERIC_META_FIELDS = [
  "durationSec",
  "frameCount",
  "inferenceCount",
  "meanObjectConfidence",
  "meanActionConfidence",
  "errorCount",
  "stepsReached",
] as const;
export type NumericMetaField = (typeof NUMERIC_META_FIELDS)[number];

export const META_FIELD_LABELS: Record<NumericMetaField, string> = {
  durationSec: "Duration (s)",
  frameCount: "Frames",
  inferenceCount: "Model cycles",
  meanObjectConfidence: "Mean object conf.",
  meanActionConfidence: "Mean action conf.",
  errorCount: "Errors flagged",
  stepsReached: "Steps reached",
};

/** Messages pushed over the live WebSocket. */
export type LiveMessage =
  | { type: "hello"; task: TaskDescription; recording: RecordingStatus; provider: string; model: string }
  | { type: "sample"; sample: SensorSample }
  | { type: "inference"; result: InferenceResult }
  | { type: "model_busy"; stage: "model_1" | "model_2" | "model_3" | "idle"; t: number }
  | { type: "recording"; status: RecordingStatus }
  | { type: "session_saved"; meta: SessionMeta };

export interface RecordingStatus {
  active: boolean;
  startedAt: number | null;
  samples: number;
  inferences: number;
}
