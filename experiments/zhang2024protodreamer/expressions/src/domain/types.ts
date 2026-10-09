// Typed application state named after the design's identifiers (without versions).
// Shared by the browser app and the backend.

export const BOARD_COLS = 12;
export const BOARD_ROWS = 8;
export const CELL_PX = 50;
export const IMAGE_W = BOARD_COLS * CELL_PX; // 600
export const IMAGE_H = BOARD_ROWS * CELL_PX; // 400
export const MASK_COLS = 30;
export const MASK_ROWS = 20;

export type Category = "building" | "greenery" | "water" | "road" | "plaza";

/** materials_1* — one kind of physical block in the tray (artifact spatial). */
export interface Material {
  id: string;
  category: Category;
  label: string;
  w: number; // cells
  h: number; // cells
}

/** A block placed on the board. */
export interface PlacedBlock {
  uid: string;
  materialId: string;
  category: Category;
  col: number;
  row: number;
  w: number;
  h: number;
}

/** physical_model_N — the composed block layout (artifact spatial). */
export interface PhysicalModel {
  version: number;
  blocks: PlacedBlock[];
}

/** captured_image_N — top-down capture of the physical model (artifact visual). */
export interface CapturedImage {
  version: number; // equals the physical_model version it was captured from
  dataUrl: string; // PNG, IMAGE_W × IMAGE_H
  source: "board" | "photo";
}

/** spoken_requirements_1 — recorded speech (instruction audio). */
export interface SpokenRequirements {
  audioUrl: string; // object URL of the recorded blob
  mimeType: string;
  durationMs: number;
}

export type StyleId =
  | "masterplan"
  | "watercolor"
  | "blueprint"
  | "night"
  | "scandinavian"
  | "tropical";

/** color_masks_1* — one binary mask per colour region (selection spatial). */
export interface ColorMask {
  category: Category;
  /** MASK_ROWS strings of MASK_COLS chars, '1' = inside. */
  grid: string[];
  areaFraction: number;
  bbox: { x: number; y: number; w: number; h: number }; // image px
}

/** local_prompts_1* — region prompt bound to one colour mask (instruction language). */
export interface LocalPrompt {
  category: Category;
  text: string;
}

/** control_weights_1 — conditioning strengths (instruction numeric). */
export interface ControlWeights {
  layout: number; // 0..1 how strictly the generator follows the captured layout
  style: number; // 0..1 how strongly the style is applied
  regions: Record<Category, number>; // 0..1 per-region prompt weight
}

/** A design scheme (artifact visual). Rendered as SVG since no image model is available. */
export interface Scheme {
  id: string;
  svg: string;
  origin: "initial" | "candidate" | "inpaint" | "drag";
  note?: string;
  createdAt: number;
}

/** masked_region_1 — painted region on the scheme (selection spatial). */
export interface MaskedRegion {
  /** Brush stamps as circles in image px. */
  stamps: { x: number; y: number; r: number }[];
  bbox: { x: number; y: number; w: number; h: number };
}

/** anchors_1* — selected points (selection spatial). */
export interface Anchor {
  x: number;
  y: number;
}

/** displacements_1* — drag vector per anchor (instruction spatial). */
export interface Displacement {
  dx: number;
  dy: number;
}

// ---- API payloads (typed model-step inputs/outputs) ----

export interface GenerateRequest {
  styledPrompt: string;
  layoutMap: string[]; // text encoding of captured_image (category letters)
  colorMasks: ColorMask[];
  controlWeights: ControlWeights;
  style: StyleId;
}

export interface RefineRequest {
  initialScheme: string;
  localPrompts: LocalPrompt[];
  colorMasks: ColorMask[];
  controlWeights: ControlWeights;
  count: number;
}

export interface InpaintRequest {
  scheme: string;
  maskedRegion: MaskedRegion;
  localEdit: string;
}

export interface DragRequest {
  scheme: string;
  anchors: Anchor[];
  displacements: Displacement[];
}

export interface SchemeResponse {
  svg: string;
}
export interface SchemesResponse {
  svgs: string[];
}
