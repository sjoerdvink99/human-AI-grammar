// Typed application state. Names follow the design identifiers (without version).

/** video_1: artifact multimodal */
export interface Video {
  file: File;
  url: string;
  name: string;
  duration: number;
  /** key for persistence */
  key: string;
}

/** audio_1: artifact audio — decoded stereo PCM */
export interface StereoAudio {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

/** voice_track_1, instrument_track_1, recording_1: artifact audio */
export interface Track {
  samples: Float32Array;
  sampleRate: number;
}

/** regions_1 / query_region_1 / selected_region_1 / matched_regions_1: selection spatial (time intervals) */
export interface Region {
  id: string;
  name: string;
  start: number; // seconds
  end: number;
}

/** pitch_estimates_1, detected_pitches_1: artifact numeric (one per frame) */
export interface PitchFrame {
  t: number; // seconds
  f0: number; // Hz, 0 = unvoiced
  conf: number; // 0..1
}

/** reference_notes_1, target_notes_1, performed_notes_1: artifact numeric */
export interface Note {
  start: number;
  end: number;
  midi: number; // fractional allowed for performed notes (mean pitch)
}

/** tutorial_1 / tutorial_2: artifact multimodal */
export interface Tutorial {
  version: number;
  video: Video;
  voice: Track;
  instrument: Track;
  regions: Region[];
  notes: Note[];
  pitch: PitchFrame[];
}

/** matched_regions_1 element */
export interface Match {
  regionId: string;
  similarity: number; // 0..1
  transpose: number; // semitones relative to query
}

/** error_intervals_1: evaluation spatial */
export interface ErrorInterval {
  start: number; // seconds relative to region start
  end: number;
  kind: 'sharp' | 'flat' | 'missed' | 'extra';
  cents: number; // mean deviation (0 for missed/extra)
}

/** region_stages_1: label categorical */
export type Stage = 'new' | 'learning' | 'practicing' | 'mastered';
export const STAGES: Stage[] = ['new', 'learning', 'practicing', 'mastered'];

/** One practice attempt: holds score_1 (computed) and score_2 (human-modified). */
export interface Attempt {
  id: string;
  regionId: string;
  at: number;
  score: number; // score_1
  selfScore?: number; // score_2 (P5 human modify)
  errors: ErrorInterval[];
  performed: Note[];
  pitchProvider: string;
}

/** feedback_1: artifact multimodal — composed for the view */
export interface Feedback {
  attempt: Attempt;
  region: Region;
  target: Note[];
  detected: PitchFrame[];
  recording: Track;
  offset: number; // alignment offset (s) applied to the recording
}

export interface ProjectFile {
  key: string;
  name: string;
  version: number;
  regions: Region[];
  notes: Note[];
  pitch: PitchFrame[];
  attempts: Attempt[];
}

export type ProgressFn = (msg: string, frac?: number) => void;
