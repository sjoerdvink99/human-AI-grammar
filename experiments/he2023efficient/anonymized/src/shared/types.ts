// Representations of the design, named after their identifiers (see PLAN.md / README.md).

/** r1 — artifact tabular: the dataset being labelled. */
export interface Dataset {
  name: string;
  features: string[]; // numeric feature columns
  rows: DataRow[];
}
export interface DataRow {
  id: string;
  values: Record<string, number>;
  label: string | null; // human-assigned class, null if unlabelled
}

/** r2 — artifact numeric: classifier output, one probability vector per row (ordered like `classes`). */
export interface Predictions {
  classes: string[];
  probs: Record<string, number[]>; // row id -> probabilities
  version: number; // increments with each model_1 train
}

/** r3 — instruction record: what views the human wants to see. */
export type ViewFocus = "uncertainty" | "class-separation" | "unlabelled-coverage" | "outliers";
export interface ViewSpec {
  features: string[];
  focus: ViewFocus;
  targetClass: string | null;
  maxViews: number;
  note: string;
}

/** Numeric descriptors of a view, computed by tool_1 together with the view. */
export const DESCRIPTOR_NAMES = [
  "correlation",
  "classSeparation",
  "uncertaintyClustering",
  "unlabelledCoverage",
  "outlierShare",
  "targetClassConcentration",
] as const;
export type DescriptorName = (typeof DESCRIPTOR_NAMES)[number];
export type Descriptors = Record<DescriptorName, number>;

/** r4 / r7 — artifact visual: a scatterplot view of two features. */
export interface View {
  id: string; // "x|y"
  x: string;
  y: string;
  descriptors: Descriptors;
}

/** r5 — artifact numeric: view-quality model learned by model_2. */
export interface ViewModel {
  weights: Descriptors;
  rationale: string;
}

/** r6 — evaluation numeric: one score per candidate view. */
export interface ViewScore {
  viewId: string;
  score: number; // 0..1
  reason: string;
}

/** r8 — selection spatial: rectangle in data coordinates of one view. */
export interface Region {
  id: string;
  viewId: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** r9 — selection spatial: a single point picked in a view. */
export interface PointPick {
  viewId: string;
  rowId: string;
}

/** r10 — selection spatial: a resolved selected point. */
export interface SelectedPoint {
  rowId: string;
  viaRegion: boolean;
  viaPick: boolean;
}

/** r11 — evaluation numeric: summary of the selection. */
export interface SelectionStats {
  count: number;
  unlabelled: number;
  predictedDistribution: Record<string, number>; // class -> share among selected
  meanEntropy: number; // 0..1 normalised
  purity: number; // share of the majority predicted class
  existingLabels: Record<string, number>;
}

/** r12 — instruction categorical: the class the human assigns. */
export type LabelChoice = string;

/** One completed round of the loop (kept for comparison and to train model_2). */
export interface Round {
  index: number;
  spec: ViewSpec;
  shownViews: string[];
  usedViews: string[]; // views in which the human selected something
  label: LabelChoice;
  labelledCount: number;
  predictionsVersion: number;
  changedPredictions: number; // rows whose argmax changed after retraining
}
