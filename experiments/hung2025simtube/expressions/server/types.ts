// Typed application state. Names follow the design's identifiers (without version suffix).

/** video_metadata: artifact record */
export interface VideoMetadata {
  title: string;
  description: string;
  tags: string[];
  channel: string;
  category: string;
  duration: number; // seconds, filled by tool_1
}

/** personas: artifact language* — one item of the persona library */
export interface Persona {
  id: string;
  name: string; // display handle
  description: string; // natural-language persona text (who they are, interests, commenting style)
  custom?: boolean; // true for personas the creator wrote in process 3
}

/** frames: artifact visual* */
export interface Frame {
  index: number;
  time: number; // seconds
  file: string; // file name in the project dir
}

/** transcript: artifact record */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}
export interface Transcript {
  text: string;
  segments: TranscriptSegment[];
  engine: string; // which ASR produced it
  note?: string;
}

/** panel_dialogues: artifact multimodal* — a frame with the speech heard around it */
export interface Panel {
  index: number;
  frame: Frame;
  start: number;
  end: number;
  dialogue: string;
}

/** persona_scores: evaluation numeric* */
export interface PersonaScore {
  personaId: string;
  score: number;
}

/** A node of comments: artifact graph. parentId === null means top-level. */
export interface Comment {
  id: string;
  parentId: string | null;
  author: string; // display name
  personaId: string | null; // null = the creator
  isCreator: boolean;
  text: string;
  likes: number;
  createdAt: string;
  origin: 'primary' | 'thread' | 'creator_reply' | 'generated_reply' | 'custom_persona';
}

export type StageId =
  | 'decompose'
  | 'transcribe'
  | 'panels'
  | 'captions'
  | 'summary'
  | 'embed'
  | 'match'
  | 'select_personas'
  | 'primary_comments'
  | 'select_threads'
  | 'thread_comments'
  | 'compose';

export interface StageStatus {
  id: StageId;
  label: string;
  actor: string; // e.g. "tool_1 decompose"
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

/** One execution of process 1. Earlier runs are kept so they can be compared. */
export interface Run {
  id: string;
  createdAt: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  stages: StageStatus[];
  // inputs as used for this run
  video_metadata: VideoMetadata;
  thumbnail: string | null;
  // intermediate representations
  frames?: Frame[];
  audio?: string;
  transcript?: Transcript;
  panel_dialogues?: Panel[];
  captions?: string[];
  summary?: string;
  keywords?: string[];
  keyword_embedding_dims?: number;
  embedding_engine?: string;
  persona_scores?: PersonaScore[];
  selected_personas?: Persona[];
  primary_comments?: Comment[];
  selected_primary_comments?: string[];
  thread_personas?: Record<string, string[]>; // primary comment id -> persona ids replying
  thread_comments?: Comment[];
  // final graph — updated in place by processes 2 and 3
  comments?: Comment[];
  // personas used by this run (library snapshot + custom ones), for reply generation
  personas_snapshot?: Persona[];
}

export interface Project {
  id: string;
  createdAt: string;
  video: string; // file name
  videoMime: string;
  video_metadata: VideoMetadata;
  thumbnail: string | null; // file name
  runs: Run[];
}

export interface PipelineSettings {
  maxFrames: number;
  topK: number;
  threads: number; // how many primary comments get threads
  repliesPerThread: number;
}
