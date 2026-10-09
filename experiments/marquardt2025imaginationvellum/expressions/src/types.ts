// Shared types. Names follow the design identifiers (without version suffix).

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** A human-drawn stroke on the canvas (P1 human compose). */
export interface Stroke { id: string; points: Point[]; color: string; width: number }

/** local_tags*: text pinned at a canvas position (P1 human specify). */
export interface LocalTag { id: string; x: number; y: number; text: string }

/** style_choice: categorical style for P2. */
export const STYLES = ['line art', 'ink sketch', 'cartoon', 'technical drawing', 'soft color', 'geometric'] as const;
export type Style = (typeof STYLES)[number];

/** Which process / operation produced a sketch. Used for regenerate and provenance (P12). */
export type GenerateKind = 'region' | 'semantic' | 'stamp';
export type ModifyKind = 'transform' | 'variation' | 'style' | 'lens' | 'remix' | 'redraw';

export interface Provenance {
  process: string; // e.g. "P3 semantic path"
  endpoint: 'generate' | 'modify';
  kind: GenerateKind | ModifyKind;
  request: AnyRequest;
  parents: string[]; // ids of sketches this one was derived from
  inputs: string[]; // human-readable inputs (tags, styles, weights)
  createdAt: number;
}

/** A generated sketch (visual artifact) placed on the canvas. SVG text is kept in a pool by svgId. */
export interface Sketch {
  id: string;
  x: number; y: number; w: number; h: number;
  svgId: string | null;
  versions: string[]; // earlier svgIds (generated_sketch_1 → _2 → _1 loop keeps rounds)
  provenance: Provenance;
  pending?: boolean;
  error?: string;
  analysis?: string; // sketch_analysis (P14)
}

/** canvas: the multimodal artifact. */
export interface Board {
  strokes: Stroke[];
  sketches: Sketch[];
  localTags: LocalTag[];
  globalTags: string[];
}

// ---- Requests (instruction records composed by tool steps) ----

/** generation_request (P2) */
export interface GenerationRequest { style: Style; strokesSvg: string; aspect: number }
/** stroke_prompts* item (P3) and stamp_prompt (P7) are plain language prompts. */
export interface PromptRequest { prompt: string }
export interface TagWeight { tag: string; weight: number }
/** transform_requests* item (P4) */
export interface TransformRequest { sourceSvg: string; targets: TagWeight[]; globalTags: string[]; progress: number }
/** variation_requests* item (P5) */
export interface VariationRequest { sourceSvg: string; degree: number; index: number }
/** style_requests* item (P6) */
export interface StyleRequest { sourceSvg: string; angularity: number; density: number; intensity: number }
/** lens_request (P8) */
export interface LensRequest { regionSvg: string; globalTags: string[]; localTags: { text: string; where: string }[] }
/** remix_request (P9) */
export interface RemixRequest { compositeSvg: string; partCount: number }
/** redraw_request (P10) */
export interface RedrawRequest { editedSvg: string }

export type AnyRequest =
  | GenerationRequest | PromptRequest | TransformRequest | VariationRequest
  | StyleRequest | LensRequest | RemixRequest | RedrawRequest;

export interface SvgResponse { svg: string }
