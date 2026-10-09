// Typed application state, named after the design's identifiers (without version).

export const SCENE_W = 1280;
export const SCENE_H = 720;
export const FEED_W = 640;
export const FEED_H = 480;

/** video_feeds: one live source per participant */
export interface Feed {
  id: string;
  name: string;
  kind: 'webcam' | 'video' | 'image' | 'demo';
  /** element that can be drawn to a canvas */
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  /** demo feeds carry a ground-truth matte instead of running segmentation */
  matte?: HTMLCanvasElement;
  stop?: () => void;
}

/** participants: live person cut-out per feed (alpha = person mask) */
export interface Participant {
  id: string; // same as feed id
  name: string;
  cutout: HTMLCanvasElement; // FEED_W x FEED_H RGBA, refreshed every frame
  /** bounding box of the person in the cut-out, normalised 0..1 */
  bbox: { x: number; y: number; w: number; h: number };
}

/** video_backgrounds (_1: with hole, _2: filled by model_2) */
export interface Background {
  participantId: string;
  image: string; // PNG data URL, FEED_W x FEED_H
  version: 1 | 2;
}

/** composition_settings */
export interface CompositionSettings {
  /** how strongly participants' own backgrounds are kept in the blend (0..1) */
  preserveBackgrounds: number;
  /** feather radius of background masks, px */
  feather: number;
  /** visual style keyword passed to model_1 */
  style: string;
  /** img2img strength used by model_3 when transforming an uploaded environment (P3) */
  strength: number;
}

/** restyle_settings */
export interface RestyleSettings {
  /** img2img strength, 0..1 */
  strength: number;
  style: string;
}

/** video_layout: one slot per participant, normalised scene coordinates (0..1) */
export interface Slot {
  participantId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export type VideoLayout = Slot[];

/** prompt_details */
export interface PromptDetails {
  setting: string;
  objects: string[];
  lighting: string;
  colors: string;
  style: string;
  mood: string;
}

/** foreground_objects: cut-outs of the environment drawn above participants */
export interface FgObject {
  label: string;
  polygon: [number, number][]; // normalised
  image: HTMLCanvasElement; // SCENE_W x SCENE_H, transparent except the object
}

/** edit_region */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** scene_history item / saved_design */
export interface SavedDesign {
  id: string;
  createdAt: string;
  activity: string;
  theme: string;
  prompt: string;
  environment: string;
  layout: VideoLayout;
}

/** The environment currently shown, with its design identifier and version. */
export interface EnvironmentState {
  id: 'blended_environment' | 'uploaded_environment' | 'recalled_environment';
  version: number;
  image: string; // data URL or URL
}

export type SceneId =
  | 'blended_scene'
  | 'uploaded_scene'
  | 'recalled_scene';
