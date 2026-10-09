// Typed representations, named after the design identifiers (without version).

export const CLASSES = ['button', 'text_input', 'checkbox', 'image', 'text'] as const;
export type ComponentClass = (typeof CLASSES)[number];

export const FEATURE_NAMES = ['aspect', 'fill', 'holes', 'children', 'relW', 'relH'] as const;
export type FeatureVector = number[]; // length FEATURE_NAMES.length

/** Working resolution of the sketch canvas and of every raster in the pipeline. */
export const WIDTH = 640;
export const HEIGHT = 440;

/** r1 — one row of the training table (artifact tabular). */
export interface TrainingRow {
  features: FeatureVector;
  label: ComponentClass;
}

/** r2 — trained model parameters (artifact numeric). */
export interface ModelParams {
  classes: ComponentClass[];
  features: string[];
  means: Record<ComponentClass, number[]>;
  stds: Record<ComponentClass, number[]>;
  priors: Record<ComponentClass, number>;
  trainedAt: string;
  rows: number;
}

/** r5 — which layer(s) to recognize (instruction categorical). */
export const SOURCES = ['drawing', 'photo', 'both'] as const;
export type Source = (typeof SOURCES)[number];

/** r6 — rasterized composite (artifact visual), RGBA like ImageData. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** r7 — binary ink mask (artifact visual), 1 = ink. */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r8 — one connected ink component (artifact spatial). */
export interface Component {
  id: number;
  box: Box;
  area: number; // ink pixel count
  holes: number;
}

/** r10 — one composed element region (artifact spatial). */
export interface Element {
  id: number;
  box: Box;
  memberIds: number[]; // ids of r8 components composing the element
}

/** r11 — per-element class scores (artifact numeric). */
export interface MatchScores {
  elementId: number;
  scores: Record<ComponentClass, number>;
}

/** r12 — per-element selected class + confidence (artifact numeric). */
export interface SelectedMatch {
  elementId: number;
  cls: ComponentClass;
  confidence: number;
}

/** r13 / r16 / r18 / r19 — a component tile (artifact visual). */
export interface Tile {
  id: string;
  elementId: number;
  cls: ComponentClass;
  confidence: number;
  box: Box; // position in the sketch
  crop: Mask; // the sketch crop (from r7) inside box
}

/** r15 — chosen element + replacement class (selection categorical). */
export interface TypeSelection {
  tileId: string;
  cls: ComponentClass;
}

/** r17 — region selected on a tile (selection record). Box is in sketch coordinates. */
export interface RegionSelection {
  tileId: string;
  box: Box;
}

/** r14 — executed prototype (artifact visual): HTML document run in an iframe. */
export interface Prototype {
  version: number;
  label: string;
  html: string;
  createdAt: string;
}
