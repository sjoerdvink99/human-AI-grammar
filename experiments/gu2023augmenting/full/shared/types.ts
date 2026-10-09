// Representations from design.json, named after their identifiers (without version).

/** scan: a high-resolution whole-slide pathology scan */
export interface Scan {
  id: string;
  name: string;
  width: number;
  height: number;
  tileSize: number;
  url: string;
}

/** tiles: small image tiles the scan is divided into */
export interface Tile {
  id: string; // "c{col}r{row}"
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** mitosis_scores: detection probabilities of mitotic cells (scan pixel coordinates) */
export interface MitosisDetection {
  id: string;
  tileId: string;
  x: number;
  y: number;
  probability: number;
  note?: string;
}

/** Per-tile model outputs: cell_counts (model_1), proliferation_scores (model_2). */
export interface TileAnalysis {
  tileId: string;
  cellCount: number; // cell_counts
  proliferation: number; // proliferation_scores, 0..1
  tissue: boolean;
}

/** criteria: one row per tile; the quantities combined (with settings weights) to rank regions */
export interface CriteriaRow {
  tileId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cellCount: number;
  proliferation: number;
  mitosisProbabilities: number[];
  tissue: boolean;
}

/** recommendation_settings: slider weights for the criteria and detection sensitivity */
export interface RecommendationSettings {
  wCells: number; // 0..1 importance of cellular count
  wProlif: number; // 0..1 importance of proliferation probability
  wMitosis: number; // 0..1 importance of mitosis count
  sensitivity: number; // 0..1; higher = more detections shown (threshold = 1 - sensitivity)
}

export const DEFAULT_SETTINGS: RecommendationSettings = {
  wCells: 0.5,
  wProlif: 0.5,
  wMitosis: 1,
  sensitivity: 0.5,
};

/** local_recommendations / hpf_recommendations (selection spatial), with recommendation_ranks + verbal_explanations attached */
export interface Region {
  id: string;
  kind: 'local' | 'hpf';
  x: number;
  y: number;
  w: number;
  h: number;
  tileIds: string[];
  score: number;
  rank: number; // recommendation_ranks: 1 = highest priority
  cellCount: number;
  proliferation: number;
  mitosisCount: number;
  localId?: string; // for HPFs inside a recommended Local region
  explanation: string; // verbal_explanations
}

export interface Recommendations {
  local: Region[];
  hpf: Region[];
  cells: MitosisDetection[]; // cell_recommendations
  threshold: number;
}

/** Output of process 1 persisted per scan. */
export interface Analysis {
  scanId: string;
  tiles: Tile[];
  tileAnalyses: TileAnalysis[];
  mitosisScores: MitosisDetection[];
  criteria: CriteriaRow[];
  createdAt: string;
}

export type StepName = 'decompose' | 'extract' | 'evaluate_proliferation' | 'evaluate_mitosis' | 'compose' | 'select' | 'rank' | 'translate';

export interface PipelineStatus {
  scanId: string;
  state: 'idle' | 'running' | 'done' | 'error';
  step?: StepName;
  progress: Record<string, { done: number; total: number }>;
  error?: string;
  log: string[];
}

/** mitosis_judgment */
export type MitosisJudgment = 'mitotic' | 'non_mitotic';

/** evidence_card */
export interface EvidenceCard {
  cellId: string;
  probability: number;
  confidence: 'high' | 'medium' | 'low';
  cropUrl: string;
  saliencyUrl: string;
  modelNote?: string;
}
