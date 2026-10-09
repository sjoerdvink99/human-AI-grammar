// Representations from design.json, named after their identifiers.

/** r1 item / r5 / r24 — (artifact visual) */
export interface CollectionImage {
  id: string;
  name: string;
  /** data URL */
  src: string;
  width: number;
  height: number;
}

/** r2 — (artifact spatial): a rectangle marking a region of interest, coords normalised to 0..1 */
export interface Annotation {
  id: string;
  imageId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r3 / r6 item — (artifact record) */
export interface PatchFeature {
  imageId: string;
  col: number;
  row: number;
  /** normalised patch rectangle */
  x: number;
  y: number;
  w: number;
  h: number;
  f: number[];
  /** r3 only: 1 when the patch lies inside an annotation */
  label?: 0 | 1;
  /** r6 only: detector probability from r4 */
  score?: number;
}

/** r4 — (artifact record) */
export interface DetectorModel {
  featureNames: string[];
  weights: number[];
  bias: number;
  mean: number[];
  std: number[];
  trainedOn: { images: number; patches: number; positives: number };
  metrics: { accuracy: number; precision: number; recall: number };
  threshold: number;
}

/** r7 item — (selection spatial) */
export interface RegionSelection {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  areaFraction: number;
  meanScore: number;
  maxScore: number;
  position: string;
}

/** r8 — (artifact visual): overlay rendering of r5 with r7 drawn on it */
export interface Overlay {
  imageId: string;
  src: string;
  regions: RegionSelection[];
}

/** r9, r12, r18, r21 — (instruction record) */
export interface PromptRecord {
  step: "r9" | "r12" | "r18" | "r21";
  task: string;
  system: string;
  context: Record<string, unknown>;
  json?: boolean;
}

/** a turn of r17 — (artifact language) dialogue transcript */
export interface Turn {
  speaker: "tutor" | "learner";
  text: string;
  /** id of the representation version the turn came from, e.g. r13_1, r16_2 */
  source: string;
  /** learner turns keep their recorded audio (r15 version) */
  audioUrl?: string;
}

/** r22 parsed */
export interface SessionSummary {
  summary: string;
  nextImageId: string;
  reason: string;
}
