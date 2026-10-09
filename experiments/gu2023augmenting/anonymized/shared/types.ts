// Typed representations of the System X design. Names follow the design identifiers (rN).

/** r1 — artifact visual: the uploaded source image. */
export interface SourceImage {
  url: string;
  width: number;
  height: number;
  name: string;
}

/** r2 — artifact visual*: one grid tile produced by [tool decompose]. */
export interface Tile {
  id: string; // t_<row>_<col>
  row: number;
  col: number;
  bbox: BBox; // pixel coordinates in r1
  url: string;
}

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FEATURE_NAMES = [
  'content_density',
  'structural_detail',
  'color_variation',
  'irregularity',
  'clarity',
] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];

export const FEATURE_LABELS: Record<FeatureName, string> = {
  content_density: 'content density',
  structural_detail: 'structural detail',
  color_variation: 'color variation',
  irregularity: 'irregularity',
  clarity: 'clarity',
};

/** r3 — artifact numeric*: features extracted per tile by model_1. */
export interface TileFeatures {
  tileId: string;
  values: Record<FeatureName, number>; // each in [0,1]
}

/** r4 — evaluation numeric*: interest score per tile by model_2. */
export interface TileScore {
  tileId: string;
  interest: number; // [0,1]
  reason: string;
}

/** r5 — evaluation numeric*: calibrated priority per tile by model_3. */
export interface TilePriority {
  tileId: string;
  priority: number; // [0,1]
}

/** r6 — artifact tabular: one row per tile. */
export interface TableRow {
  tileId: string;
  row: number;
  col: number;
  features: Record<FeatureName, number>;
  interest: number;
  reason: string;
  priority: number;
}
export type TileTable = TableRow[];

export type Level = 'coarse' | 'medium' | 'fine';
export const LEVEL_SPAN: Record<Level, number> = { coarse: 3, medium: 2, fine: 1 };

/** r7 / r8 / r9 (and r12, r14, r16, r22 when picked) — selection spatial. A window of tiles. */
export interface Region {
  id: string; // <level>_<row>_<col>
  level: Level;
  row: number; // top-left tile row
  col: number; // top-left tile col
  span: number; // tiles per side
  score: number; // mean priority (r5) of the contained tiles
  parentId: string | null;
}

/** r10 — artifact numeric*: rank of a region within its level. */
export interface RegionRank {
  regionId: string;
  level: Level;
  rank: number; // 1 = highest priority
  score: number;
}

/** r11 — artifact language*: templated description per region (keyed by region id). */
export interface RegionDescription {
  regionId: string;
  text: string;
}

/** r7, r8, r9 together, with their version number. */
export interface RegionSet {
  version: number;
  coarse: Region[]; // r7
  medium: Region[]; // r8
  fine: Region[]; // r9
}

/** r21 — instruction record: the human's selection criteria. */
export interface Criteria {
  minScore: number; // [0,1]
  topK: number; // per level (per parent for medium and fine)
  minFeature: { feature: FeatureName; value: number } | null;
}

export const DEFAULT_CRITERIA: Criteria = { minScore: 0.35, topK: 3, minFeature: null };

/** r18 — evaluation categorical. */
export type Judgement = 'agree' | 'disagree' | 'unsure';

/** r19 — selection categorical. */
export type SnapshotLayer = 'heatmap' | 'outline' | 'both';

/** r20 — artifact multimodal: annotated image + caption. */
export interface Snapshot {
  id: string;
  regionId: string;
  layer: SnapshotLayer;
  dataUrl: string;
  caption: string;
  createdAt: string;
}

export type StepStatus = 'pending' | 'running' | 'done' | 'error';
export interface StepInfo {
  key: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

/** Everything process 1 produces. */
export interface AnalysisResult {
  image: SourceImage; // r1
  grid: number;
  tiles: Tile[]; // r2
  features: TileFeatures[]; // r3
  tileScores: TileScore[]; // r4
  priorities: TilePriority[]; // r5
  table: TileTable; // r6
  regions: RegionSet; // r7, r8, r9
  ranks: RegionRank[]; // r10
  descriptions: RegionDescription[]; // r11
}

export interface SessionStatus {
  id: string;
  steps: StepInfo[];
  status: 'running' | 'done' | 'error';
  error?: string;
  result?: AnalysisResult;
  image?: SourceImage;
  provider: string;
}
