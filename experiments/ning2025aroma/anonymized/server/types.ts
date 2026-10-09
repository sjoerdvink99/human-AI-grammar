// Representations from design.json. Names follow the design identifiers (version suffix dropped).
import { z } from "zod";

/** r1: artifact multimodal — the how-to video. */
export interface VideoAsset {
  id: string;
  filename: string;
  path: string; // absolute path on disk
  url: string; // served at /media/...
  title: string;
  duration: number; // seconds
  createdAt: string;
}

/** r2: artifact language — text carried by the container (subtitle track + title/comment tags). */
export type ContainerText = string;

/** r3: artifact audio — 16 kHz mono wav of the soundtrack. */
export interface AudioTrack {
  path: string;
  hasAudio: boolean;
}

/** r4: artifact visual (collection) — keyframes. */
export interface Keyframe {
  t: number;
  path: string;
  url: string;
}

/** r5: artifact language (collection) — one caption per keyframe. */
export const FrameCaptionSchema = z.object({ t: z.number(), caption: z.string().min(1) });
export type FrameCaption = z.infer<typeof FrameCaptionSchema>;

/** r6: artifact language (collection) — timestamped speech segments. */
export interface SpeechSegment {
  start: number;
  end: number;
  text: string;
}

/** r7: artifact record — the video index. */
export interface IndexSegment {
  index: number;
  start: number;
  end: number;
  speech: string;
  visual: string;
  subtitles: string;
}
export interface VideoIndex {
  videoId: string;
  title: string;
  duration: number;
  containerText: string;
  segments: IndexSegment[];
}

/** r10: artifact language — description of the user's workspace snapshot (r8). */
export type SceneDescription = string;

/** r11: evaluation record — progress judged against the video index. */
export const ProgressStatus = ["not_started", "in_progress", "completed", "off_track"] as const;
export const EvaluationSchema = z.object({
  segmentIndex: z.number().int(),
  status: z.enum(ProgressStatus),
  matches: z.string(),
  issues: z.array(z.string()),
  suggestion: z.string(),
});
export type Evaluation = z.infer<typeof EvaluationSchema>;

/** r16: label categorical — question type. */
export const QuestionTypes = ["video_content", "visual_detail", "my_progress", "next_step", "general"] as const;
export type QuestionType = (typeof QuestionTypes)[number];

/** r23: label categorical — refinement type. */
export const RefinementTypes = ["shorter", "more_detail", "simpler", "rephrase", "repeat", "correct"] as const;
export type RefinementType = (typeof RefinementTypes)[number];

/** r17: artifact record — context matched for a question. */
export interface MatchedContext {
  questionType: QuestionType;
  segments: IndexSegment[];
  currentSegment: IndexSegment | null;
  latestScene: { description: string; evaluation: Evaluation | null; at: string } | null;
  progressSummary: string;
}

/** r32: selection record — a clip of the video. */
export const ClipSelectionSchema = z.object({
  start: z.number(),
  end: z.number(),
  segmentIndices: z.array(z.number().int()),
  reason: z.string(),
});
export type ClipSelection = z.infer<typeof ClipSelectionSchema>;

/** r9: artifact record — the session. Versions r9_1 → r9_2 → r9_3 are appends to these logs. */
export interface ProgressEntry {
  at: string;
  snapshotUrl: string;
  sceneDescription: string; // r10
  evaluation: Evaluation; // r11
  feedback: string; // r12
}
export interface AnswerVersion {
  at: string;
  text: string; // r19_n
  instruction?: string; // r22 that produced this version
  refinement?: RefinementType; // r23
}
export interface DialogueEntry {
  id: string;
  at: string;
  kind: "question" | "history";
  question: string; // r15 / r26
  questionType?: QuestionType; // r16
  prompt?: string; // r18
  versions: AnswerVersion[]; // r19_1, r19_2, ...
}
export interface Session {
  id: string;
  videoId: string;
  createdAt: string;
  version: number; // increments on every tool_6 compose
  currentSegment: number | null;
  progress: ProgressEntry[];
  dialogue: DialogueEntry[];
}

export interface PipelineStatus {
  videoId: string;
  step: "uploaded" | "tool_1 extract" | "tool_2 extract" | "model_1 extract" | "model_2 extract" | "tool_1 compose" | "done" | "error";
  message: string;
  updatedAt: string;
}
