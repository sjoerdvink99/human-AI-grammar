// Typed application state, named after the design's identifiers (without version).

/** video_metadata: the video's title, description and other metadata */
export interface VideoMetadata {
  title: string;
  description: string;
  tags: string[];
  category: string;
  /** the creator's channel name, shown on their own replies */
  channelName: string;
  durationSec: number;
}

/** personas: a pool of predefined audience persona descriptions */
export interface Persona {
  id: string;
  name: string; // display handle
  description: string;
}

/** frames: frames sampled from the video */
export interface Frame {
  index: number;
  timeSec: number;
  file: string; // file name inside the project folder
}

/** transcript: time-stamped transcription of the audio */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

/** panel_dialogues: panels of frames paired with the speech spoken at that time */
export interface PanelDialogue {
  index: number;
  start: number;
  end: number;
  imageFile: string;
  frameIndices: number[];
  dialogue: string;
}

/** persona_scores: how relevant each persona is to the video */
export interface PersonaScore {
  personaId: string;
  score: number;
}

/** primary_comments / thread_comments item */
export interface GeneratedComment {
  personaId: string;
  parentId?: string;
  text: string;
}

/** selected_primary_comments + thread_personas */
export interface ThreadPlan {
  commentId: string;
  personaIds: string[];
}

/** comments: the threaded comment section shown to the creator (graph: tree) */
export interface CommentNode {
  id: string;
  author: string;
  personaId?: string;
  /** persona description for comments written by a persona (custom or pooled) */
  persona?: string;
  isCreator: boolean;
  isCustomPersona?: boolean;
  text: string;
  createdAt: string;
  replies: CommentNode[];
}

export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';

export interface PipelineStep {
  key: string;
  actor: string; // e.g. "tool_1", "model_2"
  operation: string; // e.g. "decompose"
  label: string;
  status: StepStatus;
  detail?: string;
}

export interface Project {
  id: string;
  createdAt: string;
  videoFile: string;
  thumbnailFile: string;
  video_metadata: VideoMetadata;
  status: 'processing' | 'ready' | 'error';
  error?: string;
  steps: PipelineStep[];
  // process 1 intermediates (kept for inspection)
  frames?: Frame[];
  transcript?: TranscriptSegment[];
  panel_dialogues?: PanelDialogue[];
  captions?: string[];
  summary?: string;
  keywords?: string[];
  persona_scores?: PersonaScore[];
  selected_personas?: Persona[];
  // the comment graph and its version counter (comments_1, comments_2, ...)
  comments?: CommentNode[];
  commentsVersion: number;
  /** personas the creator crafted in process 3 */
  customPersonas: Persona[];
  simulationRound: number;
}
