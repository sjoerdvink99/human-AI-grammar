// Typed application state, one type per representation in design.json.
import type { JointName } from './cmas';

export type Point = [number, number]; // normalized image coords, x right, y down, 0..1

export interface Keyframe {
  index: number;
  time: number; // seconds into the video
  file: string; // file name inside the video's frame directory
}

/** patient_video_1 / training_videos_1 / exemplar_videos_1: artifact visual */
export interface VideoAsset {
  id: string;
  fileName: string; // stored video file under data/videos
  originalName: string;
  duration: number;
  width: number;
  height: number;
  keyframes: Keyframe[];
  createdAt: string;
}

/** training_videos_1 item. `exemplar` is the human_1 selection (exemplar_videos_1). */
export interface TrainingVideo extends VideoAsset {
  actionId: string;
  knownGrade: number;
  exemplar: boolean;
  /** exemplar_features_1, cached per video since the same video yields the same features */
  features?: MotionFeatures;
}

/** patient_features_1 / exemplar_features_1: artifact numeric */
export const FEATURE_NAMES = [
  'range_of_motion',
  'movement_completion',
  'speed',
  'smoothness',
  'stability',
  'symmetry',
  'trunk_compensation',
  'external_support',
] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];
export type MotionFeatures = Record<FeatureName, number>;

export const FEATURE_HELP: Record<FeatureName, string> = {
  range_of_motion: 'fraction of the full normal range of the target movement achieved (0 none, 1 full)',
  movement_completion: 'how completely the task goal is achieved (0 not at all, 1 fully)',
  speed: 'movement speed relative to a healthy child (0 extremely slow, 1 normal or fast)',
  smoothness: 'fluency of the movement (0 jerky/halting, 1 smooth)',
  stability: 'postural control and balance during the movement (0 unstable, 1 stable)',
  symmetry: 'left/right symmetry where applicable (0 strongly asymmetric, 1 symmetric)',
  trunk_compensation: 'use of trunk lean, momentum or trick movements (0 none, 1 heavy)',
  external_support: 'use of hands, furniture or another person for support (0 none, 1 heavy)',
};

/** feature_heatmap_1: artifact spatial — weighted regions per keyframe */
export interface HeatRegion {
  frame: number;
  box: [number, number, number, number]; // x, y, w, h normalized
  weight: number; // 0..1
}

/** patient_mask_1: selection spatial — silhouette polygon per keyframe */
export interface MaskPolygon {
  frame: number;
  polygon: Point[];
}

/** scene_surfaces_1: artifact spatial */
export type SurfaceKind = 'floor' | 'wall' | 'table' | 'bed' | 'chair' | 'other';
export interface SceneSurface {
  kind: SurfaceKind;
  polygon: Point[];
}

/** patient_pose_1: artifact spatial — keypoints per keyframe */
export interface PoseFrame {
  frame: number;
  keypoints: Partial<Record<JointName, Point>>;
}

/** ar_placement_1: selection spatial */
export interface ArPlacement {
  anchor: Point; // where the virtual figure's feet/ground point goes (normalized)
  height: number; // figure height as fraction of frame height
  side: 'left' | 'right';
  facing: 1 | -1;
}

/** joint_highlights_1: selection spatial */
export interface JointHighlight {
  joint: JointName;
  weight: number; // 0..1
  positions: { frame: number; point: Point }[];
}

export type StepId =
  | 'model_1_extract'
  | 'model_2_evaluate'
  | 'tool_1_match'
  | 'model_2_extract'
  | 'model_3_extract'
  | 'model_4_extract'
  | 'model_5_extract'
  | 'tool_2_select';

export const PIPELINE_STEPS: { id: StepId; label: string }[] = [
  { id: 'model_1_extract', label: 'model_1 extract — motion features' },
  { id: 'model_2_evaluate', label: 'model_2 evaluate — machine grade' },
  { id: 'tool_1_match', label: 'tool_1 match — virtual motion' },
  { id: 'model_2_extract', label: 'model_2 extract — feature heatmap' },
  { id: 'model_3_extract', label: 'model_3 extract — patient mask' },
  { id: 'model_4_extract', label: 'model_4 extract — scene surfaces' },
  { id: 'model_5_extract', label: 'model_5 extract — patient pose' },
  { id: 'tool_2_select', label: 'tool_2 select — AR placement & joints' },
];

export interface StepStatus {
  state: 'pending' | 'running' | 'done' | 'error';
  startedAt?: string;
  finishedAt?: string;
  error?: string;
}

export interface Assessment {
  id: string;
  createdAt: string;
  status: 'running' | 'review' | 'error' | 'final';
  cmasAction: string; // cmas_action_1
  patientVideo: VideoAsset; // patient_video_1
  exemplarIds: string[]; // exemplar_videos_1 used
  steps: Record<StepId, StepStatus>;
  // intermediate representations
  patientFeatures?: MotionFeatures;
  exemplarFeatures?: { videoId: string; knownGrade: number; features: MotionFeatures }[];
  machineGrade?: number;
  virtualMotionId?: string;
  featureHeatmap?: HeatRegion[];
  patientMask?: MaskPolygon[];
  sceneSurfaces?: SceneSurface[];
  patientPose?: PoseFrame[];
  arPlacement?: ArPlacement;
  jointHighlights?: JointHighlight[];
  finalGrade?: number; // final_grade_1
  finalizedAt?: string;
}
