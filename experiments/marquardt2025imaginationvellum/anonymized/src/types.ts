// Shared types. Names trace back to design.json identifiers (rN).

export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
export type Stroke = Point[];

/** r5: instruction categorical — the kind of element to generate. */
export const ELEMENT_KINDS = ['illustration', 'icon', 'background', 'pattern', 'photo-like scene'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** Which process produced an image element (used to find r7 and r12 on the board). */
export type ImageOrigin = 'upload' | 'p2-region' | 'p3-layout' | 'p4-sketch-edit' | 'p5-move' | 'p6-resize'
  | 'p7-sketch' | 'p8-restyle' | 'p9-collage';

interface ElementBase { id: string; x: number; y: number; w: number; h: number }
export interface TextElement extends ElementBase { kind: 'text'; text: string; color: string; fontSize: number }
export interface ShapeElement extends ElementBase { kind: 'shape'; shape: 'rect' | 'ellipse'; fill: string }
export interface ImageElement extends ElementBase {
  kind: 'image';
  origin: ImageOrigin;
  /** SVG source (model images) or a data URL (uploaded raster). */
  versions: string[];
  /** index into versions of the shown version (r7_1 / r7_2 history for process 10). */
  current: number;
  format: 'svg' | 'raster';
  caption?: string; // r51
  prompt?: string;
}
export type BoardElement = TextElement | ShapeElement | ImageElement;

/** r1 / r8 / r13 / r18 / r23 / r28 / r32 / r36 / r41 / r46 — artifact multimodal: the design board. */
export interface Board { width: number; height: number; background: string; elements: BoardElement[] }

export interface BoardVersion { board: Board; label: string; at: number }

/** r6 / r11 (as record) / r30 — request handed to model_1 generate. */
export interface GenerateRequest {
  prompt: string;
  width: number;
  height: number;
  kind?: ElementKind;
  context?: string[];
  sketch?: { strokes: Stroke[] }; // r29 in local coords
}

export type ModifyOperation = 'sketch-edit' | 'move' | 'resize' | 'restyle' | 'blend' | 'refine';

/** r16 / r21 / r26 / r34 / r39 / r42 — request handed to model_1 modify. */
export interface ModifyRequest {
  operation: ModifyOperation;
  svg: string;
  width: number;
  height: number;
  region?: Rect;        // selection in local coords
  target?: Rect;        // move/resize target in local coords
  strokes?: Stroke[];   // sketch or annotations in local coords
  notes?: { at: Point; text: string }[]; // text annotations (process 10)
  contentPrompts?: string[];
  stylePrompts?: string[];
}

/** r43 — palette record. */
export interface PaletteEntry { color: string; count: number }

/** r48 — scene graph. */
export interface GraphNode { id: string; label: string; children: GraphNode[] }
