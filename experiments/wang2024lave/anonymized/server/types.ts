// Application state, named after the design's identifiers (version suffix dropped).

/** r2 item: one keyframe; r3 item: its caption. */
export interface Frame {
  file: string; // r2: file name under data/frames
  time: number; // seconds into the source video
  caption: string; // r3
}

/** r1 item (source video) together with what process 1 derives from it. */
export interface Video {
  id: number; // r5 (assigned by tool_1 assign)
  file: string; // r1: file name under data/videos
  originalName: string;
  duration: number;
  hasAudio: boolean;
  frames: Frame[]; // r2 + r3
  title: string; // r4
  summary: string; // r4
  status: "uploaded" | "extracting" | "captioning" | "summarizing" | "indexing" | "ready" | "error";
  error?: string;
}

/** r28 item */
export interface SearchMatch {
  id: number;
  score: number;
}

/** r6: footage gallery */
export interface Gallery {
  order: number[]; // video ids in display order
  inTimeline: number[]; // ids that have been added to the timeline (r6_3)
  query?: string; // r26 of the last search
  results?: SearchMatch[]; // r28 (r6_2)
}

/** r8: vector index (r7 vectors keyed by r5 ids) */
export interface IndexEntry {
  id: number;
  vector: number[];
}

/** r29 item */
export interface Clip {
  clipId: number;
  videoId: number;
  start: number; // r45[0]
  end: number; // r45[1]
  trimReason?: string; // r46
}

/** r29: timeline */
export interface Timeline {
  clips: Clip[];
  narrative?: string; // r36
  version: number;
}

/** r10 item */
export interface ChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  /** For tool messages: the function call (r18) that produced this result (r19). */
  call?: FunctionCall;
  ideas?: string[]; // r25 when the function was brainstorm
}

/** r14: action plan, with per-step status driven by r17 */
export interface PlanStep {
  text: string;
  status: "pending" | "done" | "skipped" | "error";
}

/** r18: function call */
export type FunctionCall =
  | { fn: "footage_overview"; args: { direction?: undefined; query?: undefined } }
  | { fn: "brainstorm"; args: { direction?: string } }
  | { fn: "search_footage"; args: { query: string } }
  | { fn: "storyboard"; args: { direction?: string } };

export interface Export {
  file: string; // r50
  resolution: Resolution; // r49
  createdAt: string;
}

export type Resolution = "480p" | "720p" | "1080p";

export interface State {
  videos: Video[];
  gallery: Gallery;
  index: IndexEntry[];
  chat: ChatMessage[];
  plan: PlanStep[];
  timeline: Timeline;
  /** earlier r29 versions, newest last; used by P14 (keep / undo) */
  timelineHistory: Timeline[];
  /** set after P13 deletion until the user picks keep/undo (r48) */
  pendingDeletion?: { before: Timeline; removed: number };
  exports: Export[];
  nextVideoId: number;
  nextClipId: number;
}
