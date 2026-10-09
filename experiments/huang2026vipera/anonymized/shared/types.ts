// Typed representations of the design. Names follow the design identifiers
// (r1 … r34) without version suffix; see PLAN.md for the mapping.

/** r3 — generator model choice (instruction categorical). */
export const GENERATOR_MODELS = ['haiku', 'sonnet', 'opus'] as const;
export type GeneratorModel = (typeof GENERATOR_MODELS)[number];

/** One image in r4 (artifact visual). Images are SVG illustrations. */
export interface GeneratedImage {
  id: string;
  svg: string;
}

/** r4_1, r4_2 — a collection of generated images for one prompt version. */
export interface ImageSet {
  id: string; // 'set1' (r4_1), 'set2' (r4_2)
  prompt: string; // the r1 version that produced it
  model: GeneratorModel;
  images: GeneratedImage[];
}

/** r6 — per-image concept graph produced by model_2 (root → dimension → value). */
export interface ImageConceptGraph {
  imageId: string;
  dimensions: { name: string; value: string }[];
}

export interface DimensionValue {
  id: string;
  name: string;
}

export interface Dimension {
  id: string;
  name: string;
  description?: string;
  values: DimensionValue[];
  source: 'extracted' | 'user' | 'suggested';
}

/** r7 / r8 — the concept graph: root (prompt) → dimensions → values, plus image sets (expand). */
export interface ConceptGraph {
  version: number; // r8_1, r8_2, …
  root: string;
  dimensions: Dimension[];
  sets: { id: string; prompt: string }[];
}

/** r9 — instruction record that edits the concept graph. */
export type GraphEdit =
  | { op: 'add_dimension'; name: string; values: string[]; description?: string; source?: Dimension['source'] }
  | { op: 'add_values'; dimensionId: string; values: string[] }
  | { op: 'rename_dimension'; dimensionId: string; name: string }
  | { op: 'rename_value'; dimensionId: string; valueId: string; name: string }
  | { op: 'remove_dimension'; dimensionId: string }
  | { op: 'remove_value'; dimensionId: string; valueId: string };

/** r11 / r20 / r24 / r28 — one categorical label per image per dimension. */
export interface Label {
  value: string; // value name, or OTHER_VALUE
  source: 'model' | 'human';
}
export type LabelMap = Record<string /*dimensionId*/, Record<string /*imageId*/, Label>>;
export const OTHER_VALUE = 'other / unclear';

/** r12 / r21 / r25 / r29 — distribution table (rows × columns). */
export interface DistributionTable {
  columns: string[]; // ['dimension', 'value', <set id or 'subset'>…]
  rows: { dimension: string; value: string; counts: Record<string, number> }[];
  groups: string[]; // count columns
}

/** r13 / r22 / r26 / r30 — chart (artifact visual). */
export interface Chart {
  id: string;
  title: string;
  process: string; // which process produced it
  svg: string;
  table: DistributionTable;
  createdAt: number;
}

/** r17 / r19 — candidate dimension proposed by model_4; r16 = evidence image ids. */
export interface CandidateDimension {
  name: string;
  description: string;
  values: string[];
  rationale: string;
  evidenceImageIds: string[]; // r16 selection visual*
  score?: number; // r18 evaluation numeric
}
