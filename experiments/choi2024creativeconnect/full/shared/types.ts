// Types named after the design's representation identifiers (without versions).

/** A normalized bounding box: x, y, w, h in [0, 1] relative to the canvas. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** reference_image: a reference image the designer imports. */
export interface ReferenceImage {
  id: string;
  url: string;
  name: string;
  width: number;
  height: number;
}

/** image_patches: the reference image split into a grid of regions. */
export interface ImagePatch {
  region: string; // e.g. "top-left"
  row: number;
  col: number;
  path: string; // absolute path on the server
  url: string;
}

/** captions: generated captions for the whole image and each region. */
export interface Caption {
  region: string; // "whole" or a patch region
  text: string;
}

/** segments: segmented regions of prominent objects in the image. */
export interface Segment {
  label: string;
  box: Box;
  prominence: number; // 0..1, as judged by the segmentation step
}

/** arrangement: the bounding-box layout of main elements in the reference. */
export interface Arrangement {
  referenceId: string;
  aspect: number; // width / height of the reference
  boxes: (Box & { sourceLabel: string })[];
}

/** Result of process 1 up to tool_2 (before the designer selects keywords). */
export interface ReferenceAnalysis {
  reference: ReferenceImage;
  patches: ImagePatch[];
  captions: Caption[];
  keywords: string[];
  segments: Segment[];
  arrangement: Arrangement;
}

/** descriptions + object_lists: one idea = one description with its object list. */
export interface Idea {
  description: string;
  objects: string[];
}

/** layout_variants / alternate_layouts: a varied bounding-box layout with similarity rank. */
export interface Layout {
  index: number; // rank in the variant list
  similarity: number; // to the selected arrangement, 0..1
  boxes: Box[];
}

/** placed_objects / generated_layouts: an object assigned to a position. */
export interface PlacedObject extends Box {
  label: string;
}

/** One rendered draft: images + sketches entries for one idea/layout. */
export interface Draft {
  placed: PlacedObject[];
  imageSvg: string; // images (model_5)
  sketchSvg: string; // sketches (model_6)
  layoutIndex?: number;
}

export interface IdeaResult extends Idea {
  draft: Draft;
  moreSketches: Draft[]; // process 6
}

/** A merge round (process 4 or 5). */
export interface MergeResult {
  id: string;
  mode: 'with-arrangement' | 'without-arrangement';
  mergeKeywords: string[];
  aspect: number;
  arrangement?: Arrangement;
  layoutVariants?: Layout[]; // only for process 4
  usedLayoutIndices: number[];
  ideas: IdeaResult[];
  createdAt: number;
}

export interface JobStep {
  name: string; // e.g. "model_1 translate"
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

export interface Job<T = unknown> {
  id: string;
  status: 'running' | 'done' | 'error';
  steps: JobStep[];
  result?: T;
  error?: string;
}

/** Response of process 6. */
export interface MoreSketchesResult {
  drafts: Draft[];
  usedLayoutIndices: number[];
}
