// Types named after the design's representation identifiers (without version suffix).

// ---------- notebook (artifact multimodal) ----------
export type CellOutput =
  | { kind: 'image'; mime: string; data: string } // data: base64 (png/jpeg) or raw svg markup
  | { kind: 'table'; html: string }
  | { kind: 'text'; text: string };

export interface Cell {
  id: string;
  type: 'code' | 'markdown';
  source: string;
  outputs: CellOutput[];
  executionCount?: number | null;
}

export interface Notebook {
  name: string;
  cells: Cell[];
}

// ---------- cell_features (artifact record)* ----------
export interface CellFeatures {
  cellId: string;
  index: number;
  defined: string[];
  used: string[];
  imports: string[];
  calls: string[];
}

// ---------- cell_relevance (artifact graph) ----------
export interface RelevanceEdge {
  source: string; // defining cell
  target: string; // using cell
  identifiers: string[];
  weight: number;
  kind: 'dataflow' | 'describes'; // def-use dependency, or a markdown cell describing the next code cell
}
export interface CellRelevance {
  nodes: { cellId: string; index: number; type: Cell['type'] }[];
  edges: RelevanceEdge[];
}

// ---------- cell_selection (selection record) ----------
export interface CellSelection {
  cellIds: string[];
}

// ---------- slide_settings (instruction record) ----------
export type DetailLevel = 'brief' | 'standard' | 'detailed';
export interface SlideSettings {
  topic: string;
  mergeCells: boolean;
  detail: DetailLevel;
}

// ---------- selected_outputs (artifact record)* ----------
export interface CellOutputRecord {
  id: string; // `${cellId}:${n}`
  cellId: string;
  output: CellOutput;
}

// ---------- title_candidates (artifact language)* ----------
export type TitleSource = 'template' | 'markdown' | 'gnn' | 't5';
export interface TitleCandidate {
  text: string;
  source: TitleSource;
}

// ---------- code_groups (artifact formal)* ----------
export interface CodeGroup {
  id: string;
  cellIds: string[];
  code: string;
  bulletBudget: number; // derived from slide_settings.detail during composition
}

// ---------- bullet_points (artifact language)* ----------
export interface BulletGroup {
  groupId: string;
  cellIds: string[];
  bullets: string[];
}

// ---------- cell_groups (label categorical)* ----------
export type SlidePart = 'explanation' | 'evidence' | 'conclusion';
export interface CellGroupLabel {
  itemId: string; // bullet group id or output record id
  itemKind: 'bullets' | 'output';
  groupId: string;
  part: SlidePart;
}

// ---------- narrative_backbone (artifact graph) ----------
export interface BackboneNode {
  id: string;
  kind: 'bullets' | 'output';
  groupId: string;
  part: SlidePart;
  order: number;
}
export interface NarrativeBackbone {
  nodes: BackboneNode[];
  edges: { from: string; to: string; relation: 'next' | 'illustrates' }[];
}

// ---------- slide (artifact visual) / manual_slide ----------
export type SlideElement =
  | ElementBase & { type: 'title'; text: string }
  | ElementBase & { type: 'bullets'; bullets: string[] }
  | ElementBase & { type: 'text'; text: string }
  | ElementBase & { type: 'output'; output: CellOutput; outputId?: string };

export interface ElementBase {
  id: string;
  x: number; // percentages of slide width / height (0-100)
  y: number;
  w: number;
  h: number;
  sourceCellIds?: string[];
}

export interface Slide {
  id: string;
  kind: 'generated' | 'manual';
  version: number; // slide_1, slide_2, slide_3 ...
  layout: string;
  elements: SlideElement[];
  // association with source cells (cell_selection_1) for linked updating
  link?: {
    cellSelection: CellSelection;
    settings: SlideSettings;
    snapshot: Record<string, string>; // cellId -> source at generation/refresh time
    outputSnapshot: Record<string, string[]>; // cellId -> serialized outputs at generation/refresh time
  };
  titleCandidates?: TitleCandidate[];
  draft?: boolean; // generated and not yet reviewed by the user
}

// ---------- slide_templates (artifact spatial)* ----------
export interface TemplateRegion {
  role: 'title' | 'bullets' | 'text' | 'output';
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface SlideTemplate {
  id: string;
  name: string;
  regions: TemplateRegion[];
}

// ---------- pipeline streaming events ----------
export interface PipelineEvent {
  step: string; // e.g. "model_1 generate"
  status: 'start' | 'done' | 'error';
  detail?: unknown;
  message?: string;
}
