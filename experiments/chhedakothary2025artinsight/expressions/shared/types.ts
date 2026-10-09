// Representations from design.json. Names follow the design identifiers without their versions.

/** (artwork_photo: artifact visual) */
export interface ArtworkPhoto {
  fileName: string; // stored under data/uploads
  url: string; // served at /files/<fileName>
  mime: string;
}

/** description_style: selection categorical */
export const DESCRIPTION_STYLES = ['descriptive', 'creative'] as const;
export type DescriptionStyle = (typeof DESCRIPTION_STYLES)[number];

/** recording_request: instruction categorical */
export const RECORDING_REQUESTS = {
  intent: 'What you meant to express (artist intent)',
  technique: 'How it was made (materials and technique)',
  story: 'The story behind the work',
  feelings: 'What you feel when you look at it',
} as const;
export type RecordingRequest = keyof typeof RECORDING_REQUESTS;

/** use_recording: selection categorical */
export const USE_RECORDING = ['use', 'ignore'] as const;
export type UseRecording = (typeof USE_RECORDING)[number];

/** (audio_recording: artifact audio) */
export interface AudioRecording {
  fileName: string;
  url: string;
  durationSec: number;
  recordedAt: string;
}

/**
 * One version of the generated text artifacts.
 * kind 'generated' = title_1 / descriptive_description_1 / creative_description_1 / questions_1 (process 1)
 * kind 'revised'   = descriptive_description_2 / creative_description_2 / questions_2 (process 4)
 */
export interface DescriptionVersion {
  kind: 'generated' | 'revised';
  title: string; // title is carried forward unchanged by a revision
  descriptive_description: string;
  creative_description: string;
  questions: string[];
  createdAt: string;
}

/** Output of [model generate]~ in process 1. */
export interface GenerateOutput {
  title: string;
  descriptive_description: string;
  creative_description: string;
  questions: string[];
}

/** Output of [model modify]~ in process 4. */
export interface ModifyOutput {
  descriptive_description: string;
  creative_description: string;
  questions: string[];
}

export interface Artwork {
  id: string;
  createdAt: string;
  artwork_photo: ArtworkPhoto;
  artwork_prompt: string;
  /** Every round; the last one is current. Earlier rounds stay so they can be compared. */
  versions: DescriptionVersion[];
  description_style: DescriptionStyle | null;
  recording_request: RecordingRequest | null;
  audio_recording: AudioRecording | null;
  transcript: string | null;
  use_recording: UseRecording | null;
  /** Long-running step status, so every view can show loading and error states. */
  busy: null | 'generate' | 'transcribe' | 'modify';
  error: string | null;
}
