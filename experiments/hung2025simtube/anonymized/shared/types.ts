// Typed application state. Each type is named after the design identifier it implements.

/** r2 — artifact record: the video's metadata. */
export interface Metadata {
  title: string;
  channel: string;
  url: string;
  description: string;
  publishedAt: string;
}

/** r4 — artifact language*: one viewer comment. */
export interface Comment {
  id: string;
  author: string;
  text: string;
  likes: number;
}

/** r5 — artifact visual*: one sampled keyframe. */
export interface Frame {
  index: number;
  time: number; // seconds
  file: string; // URL path under /data
}

/** r7 — artifact record: the transcript. */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}
export interface Transcript {
  source: 'whisper' | 'subtitles' | 'none';
  language: string;
  segments: TranscriptSegment[];
}

/** r8 — artifact multimodal*: frame + aligned speech for one time window. r9 adds `description`. */
export interface Segment {
  index: number;
  start: number;
  end: number;
  frame: Frame;
  speech: string;
  /** r9 — artifact language*: model_2 description of the segment. */
  description?: string;
}

/** r16..r19 — one viewer question with its evidence and answer. */
export interface QuestionItem {
  id: string;
  /** r16 */
  question: string;
  /** r17 — selection of topics (r11) relevant to this question. */
  topics: string[];
  /** r18 — selection of comments (r15) supporting this question. */
  commentIds: string[];
  /** r19 */
  answer?: string;
}

/** r20 — artifact graph: question/answer map of the video. */
export interface GraphNode {
  id: string;
  parentId: string | null;
  kind: 'video' | 'question' | 'followup';
  /** The question (or the video title for the root). */
  label: string;
  /** The answer (or the summary for the root). */
  body: string;
  /** Timestamps in seconds that the body refers to. */
  times: number[];
  topics: string[];
  commentIds: string[];
  origin: 'pipeline' | 'followup' | 'ask';
  createdAt: string;
}
export interface QAGraph {
  version: number;
  nodes: GraphNode[];
}

export type StageKey =
  | 'decompose'
  | 'transcribe'
  | 'composeSegments'
  | 'describeSegments'
  | 'summarize'
  | 'embed'
  | 'match'
  | 'selectComments'
  | 'generateQuestions'
  | 'selectEvidence'
  | 'answerQuestions'
  | 'composeGraph';

export interface StageStatus {
  key: StageKey;
  actor: string; // e.g. "model_2 generate~"
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
  ms?: number;
}

export interface Project {
  id: string;
  createdAt: string;
  /** r1 — artifact multimodal: URL of the stored video. */
  videoFile: string;
  duration: number;
  metadata: Metadata; // r2
  thumbnail: string; // r3 (URL)
  comments: Comment[]; // r4
  frames: Frame[]; // r5
  audioFile: string | null; // r6 (URL)
  transcript?: Transcript; // r7
  segments?: Segment[]; // r8 / r9
  summary?: string; // r10
  topics?: string[]; // r11
  summaryVector?: number[]; // r12
  commentVectors?: Record<string, number[]>; // r13
  relevance?: Record<string, number>; // r14
  relevantCommentIds?: string[]; // r15
  questions?: QuestionItem[]; // r16 / r17 / r18 / r19
  graph?: QAGraph; // r20
  graphVersions?: QAGraph[]; // earlier versions of r20
  stages: StageStatus[];
  status: 'created' | 'running' | 'ready' | 'error';
  error?: string;
}

export const STAGES: Omit<StageStatus, 'status'>[] = [
  { key: 'decompose', actor: 'tool_1 decompose', label: 'Split video into keyframes and audio' },
  { key: 'transcribe', actor: 'model_1 translate', label: 'Transcribe audio' },
  { key: 'composeSegments', actor: 'tool_1 compose', label: 'Align frames with speech into segments' },
  { key: 'describeSegments', actor: 'model_2 generate~', label: 'Describe each segment' },
  { key: 'summarize', actor: 'model_3 generate~', label: 'Summarize video and extract topics' },
  { key: 'embed', actor: 'model_4 translate', label: 'Embed summary and comments' },
  { key: 'match', actor: 'tool_2 match', label: 'Score comment relevance' },
  { key: 'selectComments', actor: 'tool_2 select', label: 'Keep relevant comments' },
  { key: 'generateQuestions', actor: 'model_5 generate~', label: 'Derive viewer questions' },
  { key: 'selectEvidence', actor: 'tool_3 select', label: 'Select topics and comments per question' },
  { key: 'answerQuestions', actor: 'model_5 generate~', label: 'Answer each question' },
  { key: 'composeGraph', actor: 'tool_3 compose', label: 'Compose question map' },
];
