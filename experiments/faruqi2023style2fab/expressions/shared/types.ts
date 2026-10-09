// Types shared by server and web. Names follow the design identifiers (without version).

/** Category set for functionality_labels / resegmented_labels (label categorical). */
export const LABELS = ['functional', 'aesthetic'] as const;
export type Label = (typeof LABELS)[number];

/** Indexed triangle mesh as transferred over the API (spatial). */
export interface MeshData {
  positions: number[]; // xyz per vertex
  indices: number[]; // 3 per face
  colors?: number[]; // rgb 0..1 per vertex (mesh_3 only)
}

/** labeled_examples (artifact record)* */
export interface LabeledExample {
  id: string;
  source: string; // object the part came from
  part: string; // part name
  features: number[];
  label: Label;
}

/** One item of segments (artifact spatial)*: geometry is the per-face segment id in faceSegments. */
export interface SegmentInfo {
  id: number;
  faceCount: number;
  areaFraction: number;
  centroid: [number, number, number];
  features: number[];
}

export interface ExampleMatch {
  exampleId: string;
  source: string;
  part: string;
  label: Label;
  distance: number;
}

/** One item of matches (artifact record)* */
export interface SegmentMatch {
  segmentId: number;
  neighbors: ExampleMatch[];
}

/** One item of functionality_labels / resegmented_labels (label categorical)* */
export interface SegmentLabel {
  segmentId: number;
  label: Label;
  confidence: number; // 0..1 from the vote; 1 when set by the human
  source: 'auto' | 'human';
}

/** Result of the segmentation pipeline (extract/decompose/match/assign). */
export interface SegmentationResult {
  segmentCount: number; // segment_count
  suggestedSegmentCount: number; // eigengap estimate (tool_2 extract)
  eigenvalues: number[];
  faceSegments: number[]; // segments: per face id
  segments: SegmentInfo[];
  matches: SegmentMatch[];
  labels: SegmentLabel[];
}

export const PATTERNS = ['noise', 'ridged', 'waves', 'spiral', 'stripes', 'bumps', 'cells', 'knurl'] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface StyleLayer {
  pattern: Pattern;
  amplitude: number; // 0..1, relative to the max allowed displacement
  frequency: number; // 1..60
  axis: 'x' | 'y' | 'z';
  sharpness: number; // 0..1
}

export interface SegmentStyle {
  segmentId: number;
  layers: StyleLayer[];
  color: string; // #rrggbb
}

/** Style program the model returns inside [model modify]~. */
export interface StyleProgram {
  summary: string;
  segments: SegmentStyle[];
  smoothing: number; // 0..3
}

export interface StylizeResult {
  version: number; // mesh_3 version index in the session history
  stylePrompt: string;
  program: StyleProgram;
  mesh: MeshData; // mesh_3
  maxDisplacement: number;
  warnings: string[];
}

export interface SessionCreated {
  sessionId: string;
  name: string;
  mesh: MeshData; // mesh_2
  scale: number; // multiply normalised coords by this to get original units
  stats: { inputFaces: number; faces: number; vertices: number; operations: string[] };
  segmentation: SegmentationResult;
}
