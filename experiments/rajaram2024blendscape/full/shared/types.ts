// Shared types. Names follow the design's identifiers (without version suffixes).

export const STAGE_W = 1024;
export const STAGE_H = 576;

/** Normalised rectangle (0..1 of stage). */
export interface Rect { x: number; y: number; w: number; h: number }

/** One participant's placement: centre-bottom anchor (x,y in 0..1) and height as fraction of stage. */
export interface Placement { x: number; y: number; scale: number }

/** video_layout: where each participant's video is placed in the scene. */
export type VideoLayout = Record<string, Placement>;

/** composition_settings: how much of each background to preserve (0 = none, 1 = whole slot). */
export interface CompositionSettings {
  preserve: Record<string, number>;
}

/** restyle_settings: how much of the scene structure is kept (also used as structural conditioning in process 3). */
export interface RestyleSettings { structure: number }

/** prompt_details: suggested objects and stylistic qualities (model_1 expand output). */
export interface PromptDetails {
  objects: string[];
  style: string[];
  lighting: string;
  palette: string[];
}

/** A polygon in normalised coordinates plus a semantic label (model_5 extract output). */
export interface SegmentPolygon { label: string; points: [number, number][] }

/** foreground_objects: segmented objects in front of where participants sit. */
export interface ForegroundObject extends SegmentPolygon { png: string }

export interface ParticipantInfo { id: string; name: string; color: string }

/** video_backgrounds_2: each participant's background with the person region filled. */
export interface VideoBackground { participantId: string; png: string }

/** One entry of scene_history (saved_design when picked). */
export interface SavedDesign {
  id: string;
  time: number;
  label: string;
  process: string;
  environment: string; // PNG data URL (blended_environment / uploaded_environment)
  svg?: string;
  layout: VideoLayout;
  foreground: ForegroundObject[];
  thumbnail: string; // snapshot of the composed scene
}

/** Shared room state broadcast to all participants. */
export interface RoomState {
  participants: ParticipantInfo[];
  backgrounds: Record<string, VideoBackground>;
  environment: { png: string; svg?: string; historyId?: string } | null;
  foreground: ForegroundObject[];
  layout: VideoLayout;
  history: SavedDesign[];
  busy: string | null;
}

export type ClientMsg =
  | { type: 'join'; id: string; name: string }
  | { type: 'frame'; id: string; data: string }
  | { type: 'background'; bg: VideoBackground }
  | { type: 'layout'; layout: VideoLayout }
  | { type: 'scene'; environment: RoomState['environment']; foreground: ForegroundObject[]; layout?: VideoLayout }
  | { type: 'history-add'; design: SavedDesign }
  | { type: 'history-remove'; id: string }
  | { type: 'busy'; label: string | null };

export type ServerMsg =
  | { type: 'state'; state: RoomState }
  | { type: 'frame'; id: string; data: string };
