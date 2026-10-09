// Typed application state, named after the design's identifiers (without version suffix).

export const VIEWPOINTS = ['front', 'front_right', 'right', 'back', 'left', 'top'] as const;
export type Viewpoint = (typeof VIEWPOINTS)[number];

export const VIEWPOINT_SPECS: Record<Viewpoint, { label: string; azimuth: number; elevation: number; hint: string }> = {
  front: { label: 'Front', azimuth: 0, elevation: 10, hint: 'camera in front of the object, looking at its front face, slightly above' },
  front_right: { label: 'Front-right', azimuth: 45, elevation: 20, hint: 'camera rotated 45° to the right of front, slightly above, showing front and right side' },
  right: { label: 'Right', azimuth: 90, elevation: 10, hint: "camera at the object's right side (object's own right), profile view" },
  back: { label: 'Back', azimuth: 180, elevation: 10, hint: 'camera behind the object, looking at its back face' },
  left: { label: 'Left', azimuth: 270, elevation: 10, hint: "camera at the object's left side, profile view" },
  top: { label: 'Top', azimuth: 0, elevation: 90, hint: 'camera straight above, looking down at the top of the object (front of object points down in the image)' },
};

/** A PNG/JPEG data URL. */
export type ImageDataUrl = string;

/** views: six generated images of the object from fixed viewpoints */
export interface View {
  viewpoint: Viewpoint;
  png: ImageDataUrl;
}

/** view_prompts: a description of what should be visible from each viewpoint */
export interface ViewPrompt {
  viewpoint: Viewpoint;
  prompt: string;
}

/** question_graphs: yes/no questions per view with dependencies (DSG) */
export interface Question {
  id: string;
  question: string;
  dependsOn: string[];
}
export interface QuestionGraph {
  viewpoint: Viewpoint;
  questions: Question[];
}

/** answers: the answers to each question for each view */
export type Answer = 'yes' | 'no';
export interface ViewAnswers {
  viewpoint: Viewpoint;
  answers: Record<string, Answer>;
}

/** scores: a consistency score per view computed from the answers */
export interface Score {
  viewpoint: Viewpoint;
  score: number; // 0..1
  passed: string[];
  failed: string[]; // answered "no"
  skipped: string[]; // "yes" but a parent failed → not counted
}

/** meta_prompts: instructions asking the language model to improve the prompt of a weak view */
export interface MetaPrompt {
  viewpoint: Viewpoint;
  text: string;
}

/** optimized_prompts: improved prompts for views with missing or wrong details */
export interface OptimizedPrompt {
  viewpoint: Viewpoint;
  prompt: string;
}

/** settings: inpainting parameters */
export interface InpaintSettings {
  strength: number; // 0..1 opacity of the edit inside the mask
  steps: number; // 1..3 model passes, each sees the previous result
  feather: number; // px of mask edge softening
}
export const DEFAULT_SETTINGS: InpaintSettings = { strength: 0.9, steps: 1, feather: 4 };

/** decision: whether the user accepts the refined views */
export type Decision = 'accept' | 'reject';

/** object_3d: reconstructed object as primitives (built into a mesh in the viewer) */
export type PrimitiveKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'capsule';
export interface Primitive {
  kind: PrimitiveKind;
  name: string;
  position: [number, number, number];
  rotation: [number, number, number]; // degrees, XYZ euler
  scale: [number, number, number]; // box: size; sphere: radii; cylinder/cone/capsule: [radius, height, radius]; torus: [radius, tube, _]
  color: string; // #rrggbb
  roughness: number;
  metalness: number;
}
export interface Object3D {
  name: string;
  primitives: Primitive[];
}

/** Grid layout shared by tool_2 compose/decompose. */
export interface GridLayout {
  tile: number;
  cols: number;
  rows: number;
  cells: { viewpoint: Viewpoint; x: number; y: number }[];
}
