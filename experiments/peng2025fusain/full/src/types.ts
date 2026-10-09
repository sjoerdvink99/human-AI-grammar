/** Typed state named after the design's representation identifiers. */

export type Point = { x: number; y: number };

/** object_region / color_region / texture_region / generation_regions: polygons (selection spatial). */
export type Region = Point[];

/** source_images: artifact visual (collection). */
export interface SourceImage {
  id: string;
  title: string;
  thumb: string;
  full: string;
  credit?: string;
}

/** object: cut-out transferred onto the canvas. */
export interface ObjectItem {
  kind: 'object';
  id: string;
  src: string; // transparent PNG data URL
  x: number;
  y: number;
  w: number;
  h: number;
}

/** texture: extracted pattern loaded into the texture pen. */
export interface TextureBrush {
  src: string; // PNG data URL of the pattern tile
  size: number; // rendered tile size (px)
  gap: number; // spacing between repetitions (px)
}

export type StrokeStyle =
  | { pen: 'basic'; color: string }
  | { pen: 'color'; color: string }
  | { pen: 'texture'; texture: TextureBrush };

export interface StrokeItem {
  kind: 'stroke';
  id: string;
  style: StrokeStyle;
  width: number;
  points: Point[];
}

export type CanvasItem = ObjectItem | StrokeItem;

/** canvas: artifact visual — an editable list of layered items. */
export interface CanvasDoc {
  items: CanvasItem[];
}

export type GenerationMode = 'global' | 'local' | 'text';

/** image_input, color_control, edge_control, softedge_control, mask — PNG data URLs. */
export interface Controls {
  image_input?: string;
  color_control?: string;
  edge_control?: string;
  softedge_control?: string;
  mask?: string;
  canvas?: string;
}

/** generated_image: artifact visual. */
export interface GeneratedImage {
  id: string;
  mode: GenerationMode;
  status: 'pending' | 'done' | 'error';
  error?: string;
  png?: string;
  svg?: string;
  controls: Controls;
  text_prompt?: string;
  createdAt: number;
}

export type Pen = 'object' | 'color' | 'texture' | 'basic' | 'move' | 'area';

export const CANVAS_SIZE = 512;
