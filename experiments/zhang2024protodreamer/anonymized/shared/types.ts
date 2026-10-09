// Representations of the System X design. Names follow the design identifiers (rN) without version.

/** r1: one entry of the object palette (collection r1*) — artifact spatial */
export interface ObjectTemplate {
  kind: string; // e.g. "tree"
  label: string; // display label
  w: number; // default width in layout units
  h: number; // default height
  color: string; // colour used in the layout preview
}

/** One placed object inside the layout r2 */
export interface PlacedObject {
  id: string;
  kind: string;
  label: string; // editable, used for the per-object prompt
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

/** r2: the composed spatial layout — artifact spatial */
export interface Layout {
  width: number;
  height: number;
  objects: PlacedObject[];
}

/** r6: style — selection categorical (fixed set) */
export const STYLES = [
  'flat vector',
  'watercolor',
  'pixel art',
  'line drawing',
  'night scene',
  'retro poster',
] as const;
export type Style = (typeof STYLES)[number];

/** r9: a region for one object — selection spatial */
export interface Region {
  objectId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r8: per-object prompt — instruction language (with the object it belongs to) */
export interface ObjectPrompt {
  objectId: string;
  text: string;
}

/** Output of tool_3 extract: r7 + r8* + r9* */
export interface Extracted {
  globalPrompt: string; // r7
  objectPrompts: ObjectPrompt[]; // r8*
  regions: Region[]; // r9*
}

/** r11: numeric generation parameters — instruction numeric */
export interface GenParams {
  width: number;
  height: number;
  seed: number;
  layoutAdherence: number; // 0..1
  detail: number; // 1..5
  variantCount: number;
}

/** Output of tool_3 compose: r10 + r11 (r8*, r9* carried forward) */
export interface Composed {
  finalPrompt: string; // r10
  params: GenParams; // r11
}

/** A visual artifact produced by a model (r12, r13, r14, r17, r20): SVG markup */
export interface SvgImage {
  id: string;
  svg: string;
  note?: string;
}

/** r15: a rectangular selection on the chosen image — selection spatial */
export interface RectSelection {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r18 (handle) and r19 (target): points on the chosen image */
export interface Point {
  x: number;
  y: number;
}

// ---- API payloads ----
export interface GenerateRequest {
  layout: Layout; // r2
  finalPrompt: string; // r10
  objectPrompts: ObjectPrompt[]; // r8*
  regions: Region[]; // r9*
  params: GenParams; // r11
}
export interface VariantsRequest {
  base: SvgImage; // r12
  objectPrompts: ObjectPrompt[]; // r8*
  regions: Region[]; // r9*
  params: GenParams; // r11
}
export interface RegionEditRequest {
  image: SvgImage; // r14
  region: RectSelection; // r15
  instruction: string; // r16
}
export interface DragEditRequest {
  image: SvgImage; // r14
  handles: Point[]; // r18*
  targets: Point[]; // r19*
}
