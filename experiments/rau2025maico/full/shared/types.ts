// Shared types. Time is measured in sixteenth-note steps (4 steps = 1 beat, 16 steps = one 4/4 bar).

export interface Note {
  pitch: number; // MIDI pitch 0–127
  start: number; // onset in 16th steps
  duration: number; // length in 16th steps (>= 1)
}

/** primer: a short seed melody given to the generative models */
export interface Melody {
  name: string;
  notes: Note[];
  length: number; // total length in 16th steps
}

/** The "pretrained music models" of the design, realised as distinct model configurations. */
export type ModelId = 'variation' | 'continuation' | 'improvisation' | 'rhythmic';

export const MODEL_IDS: ModelId[] = ['variation', 'continuation', 'improvisation', 'rhythmic'];

export const MODEL_LABELS: Record<ModelId, string> = {
  variation: 'Variation',
  continuation: 'Continuation',
  improvisation: 'Improvisation',
  rhythmic: 'Rhythmic',
};

/** Pitch-range and pitch-class constraints (part of sampling_settings, and revised_filters in process 5). */
export interface PitchConstraints {
  minPitch: number;
  maxPitch: number;
  allowedPitchClasses: number[]; // 0 = C … 11 = B; all 12 = no chroma constraint
}

/** sampling_settings: chosen models, temperatures, and pitch-range and pitch-class constraints */
export interface SamplingSettings {
  models: ModelId[];
  temperatures: number[];
  samplesPerRun: number;
  constraintsEnabled: boolean;
  constraints: PitchConstraints;
}

/** One item of monophonic_samples: a generated single-voice melody variation */
export interface MonoSample {
  id: string;
  session: number;
  model: ModelId;
  temperature: number;
  notes: Note[];
  length: number;
  /** version of the samples collection this item belongs to (2 = generated+constrained, 3+ = adjusted) */
  version: number;
  /** number of notes moved by constraint enforcement */
  movedNotes: number;
}

/** One item of polyphonic_samples: multi-voice snippet combined from non-overlapping melodies */
export interface PolySample {
  id: string;
  voiceIds: string[]; // monophonic sample ids, lowest voice first
  voices: Note[][];
  length: number;
}

export interface GenerateRequest {
  primer: Melody;
  settings: SamplingSettings;
  session: number;
}

/** Streamed (NDJSON) events of POST /api/generate */
export type GenerateEvent =
  | { type: 'start'; runs: number }
  | { type: 'run'; model: ModelId; temperature: number; samples: MonoSample[]; dropped: number }
  | { type: 'error'; model: ModelId; temperature: number; message: string }
  | { type: 'done' };

export interface ExportItem {
  id: string;
  kind: 'mono' | 'poly';
  voices: Note[][];
  length: number;
  meta: Record<string, string | number>;
}

/** exported_samples: marked samples saved as symbolic music files */
export interface ExportedFile extends ExportItem {
  filename: string;
  url: string;
  exportedAt: string;
}

export const PITCH_CLASS_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function pitchName(p: number): string {
  return `${PITCH_CLASS_NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
}
