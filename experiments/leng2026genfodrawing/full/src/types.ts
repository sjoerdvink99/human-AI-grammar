// Shared types. Names follow the design identifiers (without version suffix).

/** Drawing canvas (the "paper") aspect: all spatial units are normalized 0..1 on this canvas. */
export const CANVAS_W = 800;
export const CANVAS_H = 600;

export interface Point { x: number; y: number }

/** association_settings: the user's creative preferences (instruction record). */
export interface AssociationSettings {
  categories: string[]; // e.g. animals, people, food …
  interpretation: 'whole' | 'part' | 'either'; // object becomes the whole subject, or a part of it
  count: number;
  interests: string; // free text
}

/** association: a subject + component pair (artifact record). */
export interface Association {
  subject: string; // what the drawing depicts, e.g. "owl"
  component: string; // which part the found object becomes, e.g. "owl's body"
  rationale: string; // why the shape fits
  fit?: number; // 0..1 suitability assigned by model_2 select
}

/** association_variant_settings (instruction record). */
export interface AssociationVariantSettings {
  vary: 'subject' | 'component';
  count: number;
}

export const MOODS = ['cheerful', 'calm', 'whimsical', 'mysterious', 'dramatic', 'cozy'] as const;
export const COMPOSITIONS = ['single subject', 'subject in a scene', 'story moment'] as const;

/** visual_settings: mood + composition mode (instruction record). */
export interface VisualSettings {
  mood: (typeof MOODS)[number];
  composition: (typeof COMPOSITIONS)[number];
}

/** One visual description with its extracted and suggested elements. */
export interface VisualDescription {
  text: string; // visual_descriptions_1 item
  elements: string[]; // elements_1 item
  suggested: string[]; // suggested_elements_1 item
}

/** layout: bounding boxes in normalized canvas units. */
export interface Box {
  id: string;
  label: string;
  kind: 'object' | 'element';
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Layout = Box[];

/** A freehand stroke on the sketch layer (normalized coordinates). */
export interface Stroke {
  points: Point[];
  width: number;
  erase?: boolean;
  source?: 'hand' | 'contour';
}

export const STYLES = ['clean line art', "children's book", 'cartoon', 'realistic shading', 'ink doodle'] as const;
/** style: the drawing style (instruction record). */
export interface Style {
  style: (typeof STYLES)[number];
  detail: 'simple' | 'medium' | 'detailed';
}

/** One filtered reference image (SVG) from a generation round. */
export interface ReferenceImage {
  id: string;
  svg: string;
  round: number;
  prompt: string;
}

/** API payloads */
export interface FoundObjectPayload {
  image: string; // PNG data URL of the cut-out object
}
