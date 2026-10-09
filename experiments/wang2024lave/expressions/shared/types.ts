// Representations shared by client and server. Names follow design.json identifiers.

/** sampled_frames_1 item: one frame sampled from a footage file. */
export interface Frame {
  index: number;
  time: number; // seconds into the source video
  url: string; // served image
  caption?: string; // frame_captions_1 item
}

/** visual_narrations_1 item */
export interface VisualNarration {
  title: string;
  summary: string;
}

/** footage_1 item plus everything process 1 derives from it. */
export interface Video {
  videoId: number; // video_ids_1 item
  filename: string;
  url: string; // footage_1
  duration: number;
  frames: Frame[]; // sampled_frames_1 + frame_captions_1
  narration?: VisualNarration; // visual_narrations_1
  status: "uploaded" | "captioning" | "narrating" | "embedding" | "ready" | "error";
  error?: string;
}

/** gallery_1 / gallery_2 / gallery_3 */
export interface GalleryItem {
  videoId: number;
  score?: number; // from ranked_videos_1 when a retrieval has been applied
  inTimeline: boolean;
}
export interface Gallery {
  items: GalleryItem[];
  query?: string; // retrieval_query_1 that produced the current ranking
}

/** timeline_1..8 */
export interface TimelineClip {
  clipId: string;
  videoId: number;
  start: number; // trim bounds, seconds
  end: number;
}
export interface Timeline {
  clips: TimelineClip[];
}

/** editing_goal_1 + action_plan_1 */
export interface Plan {
  goal: string;
  actions: PlanAction[];
}
export interface PlanAction {
  text: string;
  status: "pending" | "done" | "skipped";
}

/** conversation_history_1 item */
export interface ChatMessage {
  role: "user" | "assistant" | "action";
  text: string;
  ideas?: string[]; // video_ideas_1 when the message reports a brainstorm
}

export const FUNCTION_NAMES = ["footage_overview", "brainstorm_ideas", "retrieve_videos", "storyboard"] as const;
export type FunctionName = (typeof FUNCTION_NAMES)[number];

/** function_call_1 */
export interface FunctionCall {
  name: FunctionName;
  arguments: { query?: string; topic?: string; instructions?: string };
}

/** action_approval_1 */
export type ActionApproval = "approve" | "skip";

/** ranked_videos_1 item */
export interface RankedVideo {
  videoId: number;
  score: number;
}

/** storyboard_response_1 after extraction */
export interface StoryboardResult {
  storyboard: string; // storyboard_1
  order: number[]; // storyboard_video_order_1
}

/** trimming_response_1 after extraction */
export interface TrimResult {
  start: number; // trim_bounds_1
  end: number;
  rationale: string; // trimming_rationale_1
}
