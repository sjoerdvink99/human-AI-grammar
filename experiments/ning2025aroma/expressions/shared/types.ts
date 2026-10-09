// Representations of the design, named after their identifiers without version.

/** transcript: timestamped speech of the recipe video */
export interface TranscriptChunk {
  start: number;
  end: number;
  text: string;
}

/** keyframes*: one still per visually distinct moment */
export interface Keyframe {
  index: number;
  time: number;
  url: string;
}

/** visual_descriptions*: model_1 output, one per keyframe */
export interface VisualDescription {
  keyframe: number;
  time: number;
  description: string;
}

/** acoustic features per window, computed by code from recipe_audio (input to model_2) */
export interface AudioWindowFeatures {
  window: number;
  start: number;
  end: number;
  rmsDb: number;
  zeroCrossingRate: number;
  spectralCentroidHz: number;
  spectralFlatness: number;
  highBandRatio: number;
  onsetsPerSecond: number;
  hasSpeech: boolean;
}

/** sound_descriptions*: model_2 output, one per audio window */
export interface SoundDescription {
  window: number;
  start: number;
  end: number;
  description: string;
}

/** recipe_knowledge: time-aligned composition of transcript, visual and sound descriptions */
export interface RecipeSegment {
  id: number;
  start: number;
  end: number;
  transcript: string;
  visual: string[];
  sound: string[];
}

export interface RecipeKnowledge {
  recipeId: string;
  title: string;
  duration: number;
  videoUrl: string;
  segments: RecipeSegment[];
  createdAt: string;
}

export type IngestStage =
  | 'uploaded'
  | 'transcribing'
  | 'waiting_for_keyframes'
  | 'describing_visuals'
  | 'describing_sounds'
  | 'composing'
  | 'ready'
  | 'error';

export interface IngestStatus {
  recipeId: string;
  title: string;
  videoUrl: string;
  stage: IngestStage;
  message?: string;
  progress?: { done: number; total: number };
  transcript?: TranscriptChunk[];
  keyframes?: Keyframe[];
  visualDescriptions?: VisualDescription[];
  audioFeatures?: AudioWindowFeatures[];
  soundDescriptions?: SoundDescription[];
  knowledge?: RecipeKnowledge;
  error?: string;
}

/** alignment: model_3 evaluation of the scene against the recipe */
export const ALIGNMENT_STATUSES = ['on_track', 'deviation', 'ahead', 'behind', 'unclear'] as const;
export type AlignmentStatus = (typeof ALIGNMENT_STATUSES)[number];

export interface Alignment {
  matched_segment_id: number | null;
  status: AlignmentStatus;
  issues: string[];
  needs_alert: boolean;
  rationale: string;
}

/** session_memory: append-only log of what happened in the cooking session */
export type MemoryEventKind =
  | 'observation'
  | 'question'
  | 'answer'
  | 'followup'
  | 'revised_answer';

export interface MemoryEvent {
  id: number;
  t: string;
  kind: MemoryEventKind;
  text: string;
  data?: Record<string, unknown>;
}

export interface SessionMemory {
  sessionId: string;
  recipeId: string;
  /** version of session_memory: increases with every tool_6 compose */
  version: number;
  events: MemoryEvent[];
}

/** event: model_4 assign label for a query (process 3) */
export const QUERY_EVENTS = [
  'step_navigation',
  'ingredient',
  'technique',
  'timing',
  'troubleshooting',
  'progress',
  'other',
] as const;
export type QueryEvent = (typeof QUERY_EVENTS)[number];

/** followup_event: model_4 assign label for a follow-up (process 4) */
export const FOLLOWUP_EVENTS = ['elaborate', 'simplify', 'shorten', 'repeat', 'clarify', 'correct'] as const;
export type FollowupEvent = (typeof FOLLOWUP_EVENTS)[number];

/** retrieved_context: tool_6 match output */
export interface RetrievedContext {
  current_scene: string | null;
  current_segment_id: number | null;
  segments: (RecipeSegment & { score: number })[];
  memory: (MemoryEvent & { score: number })[];
}

export interface ObserveResult {
  scene_observation: string;
  alignment: Alignment;
  alert: string | null;
  memory: SessionMemory;
}

export interface AskResult {
  query: string;
  event: QueryEvent;
  retrieved_context: RetrievedContext;
  grounded_prompt: string;
  answer: string;
  memory: SessionMemory;
}

export interface FollowupResult {
  followup_text: string;
  followup_event: FollowupEvent;
  previous_answer: string;
  answer: string;
  memory: SessionMemory;
}

export interface MemoryQueryResult {
  memory_query: string;
  memory_evidence: (MemoryEvent & { score: number })[];
  memory_answer: string;
}

/** clip_selection: model_4 match output, a reference into video_recipe */
export interface ClipSelection {
  segment_id: number;
  start: number;
  end: number;
  reason: string;
}

export interface ClipResult {
  clip_query: string;
  clip_selection: ClipSelection;
}

/** playback_state */
export const PLAYBACK_STATES = ['playing', 'paused', 'ended'] as const;
export type PlaybackState = (typeof PLAYBACK_STATES)[number];
