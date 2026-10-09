// Typed application state named after the design's representations (without version suffix).

/** Normalised box: x, y, w, h in [0, 1] relative to the frame. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** video: the input video with its image track and sound. */
export interface VideoMeta {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number; // sampling rate used to decompose into frames
  frameCount: number;
  url: string; // original video, served for playback review
}

/** frames: the individual image frames of the video (one entry per sampled frame). */
export interface FrameRef {
  index: number;
  time: number;
  url: string; // served by the backend
  /** 64x36 grayscale thumbnail (row-major 0-255) used by deterministic tools. */
  gray: number[];
}

/** audio_clips: short audio segments aligned with each frame. */
export interface AudioFeatures {
  rms: number; // 0..1
  zcr: number; // zero crossings per sample
  centroidHz: number;
  bands: { low: number; mid: number; high: number }; // fraction of energy <500Hz, 500-4000Hz, >4000Hz
  pitchHz: number | null; // autocorrelation-based fundamental, null if aperiodic
  onset: number; // energy flux vs previous clip, 0..1
}
export interface AudioClip {
  index: number;
  start: number;
  end: number;
  features: AudioFeatures;
  spectrogramUrl: string;
}

/** candidate_boxes + object_types (model_1 extract). */
export interface Detection {
  id: string;
  box: Box;
  objectType: string;
  confidence: number;
}

/** sound_predictions (model_2 assign). */
export interface SoundPrediction {
  sound: string;
  probability: number;
}

/** sound_scores (model_3 evaluate): aligned with detection ids. */
export interface SoundScore {
  detectionId: string;
  score: number;
  likelySound: string | null;
}

export type AnnotationSource = 'keyframe' | 'manual' | 'predicted' | 'interpolated' | 'next-frame' | 'edited';

/** frame_annotation: one frame's label linking a sound type to a bounding box. */
export interface FrameAnnotation {
  frameIndex: number;
  sound: string;
  box: Box | null; // null only for sound = "silence" (no sounding object)
  objectType?: string;
  source: AnnotationSource;
  confirmed: boolean;
}

/** grounding_parameters: adapted weights of the audio-visual grounding model. */
export interface GroundingParams {
  version: number;
  trainedOn: number; // number of keyframe annotations used
  /** objectType -> sound -> weight in [0,1] (how strongly this object type emits this sound here). */
  pairWeights: Record<string, Record<string, number>>;
  /** sound -> typical box (domain prior learned from keyframes). */
  soundRegions: Record<string, Box>;
  notes: string;
}

/** Everything persisted for one video. */
export interface Project {
  video: VideoMeta;
  frames: FrameRef[];
  audioClips: AudioClip[];
  vocabulary: string[];
  keyframeAnnotations: FrameAnnotation[];
  /** frame_annotations, versioned: history[last] is current. */
  frameAnnotationsHistory: FrameAnnotation[][];
  grounding: GroundingParams | null;
}

/** Fixed sound-type vocabulary (categorical). Annotators may add further types (manual_sound). */
export const SOUND_TYPES = [
  'speech', 'singing', 'laughter', 'crying baby', 'footsteps', 'clapping',
  'dog barking', 'cat meowing', 'bird chirping', 'horse', 'cow mooing', 'rooster',
  'car engine', 'car horn', 'motorcycle', 'train', 'helicopter', 'siren',
  'guitar', 'piano', 'drum', 'violin', 'water', 'wind',
];
export const SILENCE = 'silence';
