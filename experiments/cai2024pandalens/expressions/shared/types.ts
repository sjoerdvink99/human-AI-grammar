// Representations of the design, named after their identifiers without version.

export interface LabeledText {
  label: string;
  text: string;
}

/** Process 1 and 2 state (onboarding). */
export interface Profile {
  // P1
  travelPreferences: string; // travel_preferences
  interestQuestions: string[]; // interest_questions*
  interestAnswers: string; // interest_answers
  interestOptions: string[]; // interest_options*
  interestCategories: string[]; // interest_categories*  (subset of interestOptions)
  // P2
  stylePreferences: string; // style_preferences
  writingExamples: LabeledText[]; // writing_examples*
  writingChoice: number | null; // writing_choice
  writingStyle: string; // writing_style
  questionExamples: LabeledText[]; // question_examples*
  questionChoice: number | null; // question_choice
  questionStyle: string; // question_style
}

export const emptyProfile = (): Profile => ({
  travelPreferences: '',
  interestQuestions: [],
  interestAnswers: '',
  interestOptions: [],
  interestCategories: [],
  stylePreferences: '',
  writingExamples: [],
  writingChoice: null,
  writingStyle: '',
  questionExamples: [],
  questionChoice: null,
  questionStyle: '',
});

/** ambient_audio: acoustic summary computed from the microphone in the browser. */
export interface AudioFeatures {
  windowMs: number;
  meanRms: number; // 0..1
  maxRms: number;
  rmsStd: number;
  meanCentroidHz: number;
  lowBand: number; // energy share < 300 Hz
  midBand: number; // 300–3000 Hz
  highBand: number; // > 3000 Hz
  zeroCrossingRate: number;
  activeFraction: number; // share of frames above a loudness floor
}

/** gaze: pointer position over the viewfinder, normalised to 0..1. */
export interface Gaze {
  x: number;
  y: number;
  dwellMs: number;
}

/** speech: what was said in the last sensing window. */
export interface Speech {
  transcript: string;
  meanRms: number;
}

export const EMOTIONS = ['none', 'neutral', 'happy', 'excited', 'surprised', 'curious', 'calm', 'negative'] as const;
export type Emotion = (typeof EMOTIONS)[number]; // speech_emotion

export const AUDIO_TYPES = [
  'silence', 'speech', 'music', 'traffic', 'crowd', 'nature', 'birds', 'water', 'wind', 'animals', 'bells', 'machinery', 'indoor_ambience', 'other',
] as const;
export type AudioType = (typeof AUDIO_TYPES)[number]; // audio_types*, ambient_category

/** detected_objects* item. */
export interface DetectedObject {
  name: string;
  matchesInterest: string | null; // one of interest_categories or null
  atGaze: boolean;
}

export type SceneTransition = 'new_scene' | 'same_scene'; // scene_transition
export type Interest = 'interesting' | 'not_interesting'; // interest

export interface SenseRequest {
  fpv: string; // base64 JPEG (no data: prefix)
  gaze: Gaze | null;
  ambientAudio: AudioFeatures | null;
  speech: Speech | null;
  sceneTransition: SceneTransition;
}

export interface SenseResult {
  detectedObjects: DetectedObject[];
  speechEmotion: Emotion;
  audioTypes: AudioType[];
  sceneTransition: SceneTransition;
  interest: Interest;
  score: number;
  reasons: string[];
}

export interface Location {
  lat: number;
  lon: number;
  accuracy?: number;
}

export interface PhotoLabel {
  description: string;
  score: number;
}

/** moment_context: composed by tool_1 for model_6. */
export interface MomentContext {
  timestamp: number;
  timeText: string;
  location: Location | null;
  voiceTranscript: string;
  photoLabels: PhotoLabel[];
  ocrText: string;
  photoCaption: string;
  ambientCategory: AudioType | null;
}

export interface QA {
  question: string;
  answer: string;
  answerAudioUrl?: string;
  at: number;
}

/** moment_records* item. */
export interface MomentRecord {
  id: string;
  trigger: 'auto' | 'manual';
  photoUrl: string;
  voiceCommentUrl: string | null;
  ambientAudio: AudioFeatures | null;
  context: MomentContext;
  summary: string; // moment_summary (current version)
  question: string; // question (current version); '' when finished
  summaryHistory: string[]; // earlier versions of moment_summary
  qa: QA[];
  createdAt: number;
}

/** Process 5 progress for a moment that has not been expanded into the records yet. */
export interface PendingMoment {
  id: string;
  photoUrl: string;
  step: string;
  error?: string;
  createdAt: number;
}

export interface NewMomentRequest {
  trigger: 'auto' | 'manual';
  photo: string; // base64 JPEG
  voiceComment: string | null; // base64 audio
  voiceCommentMime: string | null;
  voiceTranscript: string; // model_4 output
  ambientAudio: AudioFeatures | null;
  location: Location | null;
  timestamp: number;
}

/** moment_options* item. */
export interface MomentOption {
  momentId: string;
  text: string;
}

export interface BlogVersion {
  markdown: string;
  revision: string | null; // the revision instruction that produced it
  createdAt: number;
}

export interface BlogState {
  options: MomentOption[]; // moment_options*
  selectedMoments: string[]; // selected_moments*
  versions: BlogVersion[]; // blog versions (loop rounds of P8)
  current: number;
}

export const emptyBlog = (): BlogState => ({ options: [], selectedMoments: [], versions: [], current: -1 });
